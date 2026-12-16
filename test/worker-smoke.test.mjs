// Real PowerShell worker smoke test for the approval-sound plugin.
//
// Unlike test/host.test.mjs, this suite does not mock child_process: it launches
// the actual playback-worker.ps1, feeds it a generated all-zero (digitally
// silent) 44.1kHz/16-bit/mono WAV file, and checks the JSON event protocol,
// the strong-reminder duration, and clean shutdown.
//
// Windows only. When powershell.exe or playback-worker.ps1 is missing the tests
// are skipped. Nothing depends on DSH home, npm, or the network.
//
// Transport: by default the worker is driven over the same anonymous-pipe stdio
// the Host uses. Some confined environments (for example the DSH sandbox this
// test was developed in) deny pipe creation for child processes with EPERM. In
// exactly that case the suite falls back to file-backed stdio (a pre-written
// stdin file plus stdout/stderr log files) for the very same real worker and
// the same assertions. Any other spawn or protocol failure is a test failure,
// never hidden. A `transport=` diagnostic states which path ran.

import test from 'node:test'
import assert from 'node:assert/strict'
import cp from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKER_SCRIPT = resolve(HERE, '..', 'playback-worker.ps1')

// Foreground identity that can never match the real desktop. A strong reminder
// stops repeating when the user types/clicks while DSH is in front; using real
// DSH identity here would make this timing test depend on unrelated user input.
const SMOKE_EXE = 'C:\\__dsh_approval_sound_smoke_no_such_exe__.exe'
const SMOKE_TITLE = '__dsh_approval_sound_smoke_sentinel__'
const WAV_SAMPLE_RATE = 44_100
const WAV_DURATION_MS = 80 // 60-100ms, all-zero PCM: never audible.
const STRONG_DURATION_MS = 1_200
const STRONG_INTERVAL_MS = 400 // contract: 300-500ms
// The worker's own clock starts before the first playback, so send -> done must
// be at least the requested duration (minus a small clock/poll allowance).
const STRONG_MIN_ELAPSED_MS = 1_100

const POLL_MS = 15
const PROBE_TIMEOUT_MS = 3_000
const STARTUP_TIMEOUT_MS = 4_000
const EVENT_TIMEOUT_MS = 4_000
const STRONG_DONE_TIMEOUT_MS = 4_000
const EXIT_TIMEOUT_MS = 2_500
const CLOSE_GRACE_MS = 750
const KILL_GRACE_MS = 2_000
const FORCE_KILL_GRACE_MS = 1_000
const MAX_STDERR_LENGTH = 32_000

const ONCE_BUDGET_MS = 5_000
const STRONG_BUDGET_MS = 7_000
const ONCE_TEST_TIMEOUT_MS = 10_000
const STRONG_TEST_TIMEOUT_MS = 12_000

const WORKER_ARGS = [
  '-NoLogo',
  '-NoProfile',
  '-NonInteractive',
  '-WindowStyle',
  'Hidden',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  WORKER_SCRIPT,
]

const delay = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

// ---------------------------------------------------------------------------
// Skip conditions: non-Windows, missing worker script, or missing powershell.exe.
// ---------------------------------------------------------------------------

function locatePowerShell() {
  if (process.platform !== 'win32') {
    return { skip: `Windows only (current platform: ${process.platform})` }
  }
  if (!existsSync(WORKER_SCRIPT)) {
    return { skip: `worker script not found: ${WORKER_SCRIPT}` }
  }
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  const systemPowerShell = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  if (existsSync(systemPowerShell)) return { exe: systemPowerShell }
  const pathEntries = String(process.env.PATH ?? '').split(';')
  for (const entry of pathEntries) {
    const dir = entry.trim().replace(/^"(.*)"$/, '$1')
    if (dir === '') continue
    const candidate = join(dir, 'powershell.exe')
    if (existsSync(candidate)) return { exe: candidate }
  }
  return { skip: 'powershell.exe not found (Windows PowerShell 5.1 is required)' }
}

const powerShell = locatePowerShell()
const skipReason = powerShell.skip

function testOptions(timeout) {
  return skipReason === undefined ? { timeout } : { timeout, skip: skipReason }
}

// ---------------------------------------------------------------------------
// Transport selection: pipes like the Host; files only when pipes are denied.
// ---------------------------------------------------------------------------

let transportMode
let transportNote = ''

function getTransportMode() {
  if (transportMode !== undefined) return transportMode
  let probe
  try {
    // The probe only checks whether this process may create child pipes at all.
    // It writes no files and plays no sound.
    probe = cp.spawnSync(process.execPath, ['-e', 'process.stdout.write("pipe-ok")'], {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    const code = error?.code
    if (code === 'EPERM') {
      transportMode = 'file'
      transportNote = 'pipe stdio probe threw EPERM; using file-backed stdin/stdout for the real worker'
      return transportMode
    }
    throw new Error(`pipe stdio probe threw an unexpected error (${code ?? error?.message ?? error})`)
  }
  if (probe.status === 0 && probe.error === undefined && probe.stdout === 'pipe-ok') {
    transportMode = 'pipe'
    transportNote = 'anonymous pipe stdio available (same as Host)'
    return transportMode
  }
  if (probe.error?.code === 'EPERM') {
    transportMode = 'file'
    transportNote = 'child-process pipes are denied here (probe EPERM); using file-backed stdin/stdout for the real worker'
    return transportMode
  }
  throw new Error(
    `pipe stdio probe failed unexpectedly (status=${probe.status}, signal=${probe.signal}, `
    + `error=${probe.error?.code ?? 'none'}, stderr=${JSON.stringify(probe.stderr ?? '')})`,
  )
}

// ---------------------------------------------------------------------------
// Silent WAV + v2 task line (11 columns; skipWhenFocused is the optional 11th).
// ---------------------------------------------------------------------------

function writeSilentWav(filePath, durationMs) {
  const channels = 1
  const bitsPerSample = 16
  const blockAlign = (channels * bitsPerSample) / 8
  const sampleCount = Math.round((WAV_SAMPLE_RATE * durationMs) / 1000)
  const dataSize = sampleCount * blockAlign
  // Buffer.alloc zero-fills every byte, so every PCM sample is 0: digital silence.
  const wav = Buffer.alloc(44 + dataSize)
  wav.write('RIFF', 0, 'ascii')
  wav.writeUInt32LE(36 + dataSize, 4)
  wav.write('WAVE', 8, 'ascii')
  wav.write('fmt ', 12, 'ascii')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(channels, 22)
  wav.writeUInt32LE(WAV_SAMPLE_RATE, 24)
  wav.writeUInt32LE(WAV_SAMPLE_RATE * blockAlign, 28)
  wav.writeUInt16LE(blockAlign, 32)
  wav.writeUInt16LE(bitsPerSample, 34)
  wav.write('data', 36, 'ascii')
  wav.writeUInt32LE(dataSize, 40)
  for (let offset = 44; offset < wav.length; offset += 1) {
    if (wav[offset] !== 0) throw new Error('generated WAV must contain only zero PCM samples')
  }
  writeFileSync(filePath, wav)
  const actualMs = (sampleCount / WAV_SAMPLE_RATE) * 1000
  assert.ok(actualMs >= 60 && actualMs <= 100, `silent WAV duration must be 60-100ms, got ${actualMs}ms`)
  return {
    path: filePath,
    byteLength: wav.length,
    dataSize,
    sampleCount,
    actualMs,
    soundMs: Math.round(actualMs),
  }
}

function base64(value) {
  return Buffer.from(value, 'utf8').toString('base64')
}

function taskLine({ id, mode, file, soundMs, durationMs, intervalMs, skipWhenFocused = '0' }) {
  // play <id> <once|strong> <file> <soundMs> <durationMs> <intervalMs> <parentPid>
  //      <exe> <title> <skipWhenFocused>
  // `file`, `exe`, and `title` are base64-encoded UTF-8, exactly like the Host.
  // The worker accepts the 11th column optionally, so this line also works
  // against a 10-column worker. `skipWhenFocused` stays 0, and the executable /
  // title sentinel cannot match a real window, so the strong reminder cannot be
  // skipped or stopped early by unrelated desktop activity during the test.
  return [
    'play',
    id,
    mode,
    base64(file),
    String(soundMs),
    String(durationMs),
    String(intervalMs),
    String(process.pid),
    base64(SMOKE_EXE),
    base64(SMOKE_TITLE),
    String(skipWhenFocused),
  ].join('\t')
}

// ---------------------------------------------------------------------------
// Worker session: one real powershell.exe running playback-worker.ps1.
// ---------------------------------------------------------------------------

const activeSessions = new Set()
const activeDirs = new Set()

class WorkerSession {
  constructor({ transport, dir, label, lines, terminator }) {
    this.transport = transport
    this.label = label
    this.dir = dir
    this.lines = lines
    this.terminator = terminator
    this.events = []
    this.invalidStdout = []
    this.stderr = ''
    this.stdoutBuffer = ''
    this.stdinError = undefined
    this.spawnError = undefined
    this.exitInfo = undefined
    this.closeInfo = undefined
    this.pid = undefined
    this.sentAt = undefined
    this.child = undefined
    this._sent = false
    this._disposed = false
    this._finalized = false
    this._stdoutConsumed = 0
    this._stdoutPath = undefined
    this._stderrPath = undefined
    if (transport === 'pipe') this._spawnPipe()
    else this._spawnFiles()
    activeSessions.add(this)
  }

  _spawnPipe() {
    let child
    try {
      child = cp.spawn(powerShell.exe, WORKER_ARGS, {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: process.env,
      })
    } catch (error) {
      throw new Error(`spawn(powershell.exe) with pipe stdio failed: ${error?.message ?? error}`)
    }
    if (typeof child.pid !== 'number') {
      throw new Error(
        'spawn(powershell.exe) did not return a PID; child_process.spawn was probably replaced by '
        + 'another test file sharing this process under --test-isolation=none',
      )
    }
    this.child = child
    this.pid = child.pid
    child.stdin.on('error', (error) => { this.stdinError ??= error })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => this._ingestText(chunk))
    child.stderr.on('data', (chunk) => {
      if (this.stderr.length < MAX_STDERR_LENGTH) {
        this.stderr += chunk.slice(0, MAX_STDERR_LENGTH - this.stderr.length)
      }
    })
    child.once('error', (error) => { this.spawnError ??= error })
    child.once('exit', (code, signal) => { this.exitInfo = { code, signal } })
    child.once('close', (code, signal) => {
      this._finalizeOutput()
      this.closeInfo = { code, signal }
    })
  }

  _spawnFiles() {
    const base = join(this.dir, `worker-${this.label}`)
    const stdinPath = `${base}-stdin.txt`
    this._stdoutPath = `${base}-stdout.log`
    this._stderrPath = `${base}-stderr.log`
    const scripted = [...this.lines, ...(this.terminator === 'quit' ? ['quit'] : [])]
    writeFileSync(stdinPath, `${scripted.join('\n')}\n`, 'utf8')
    let inFd
    let outFd
    let errFd
    try {
      inFd = openSync(stdinPath, 'r')
      outFd = openSync(this._stdoutPath, 'w')
      errFd = openSync(this._stderrPath, 'w')
      this.child = cp.spawn(powerShell.exe, WORKER_ARGS, {
        windowsHide: true,
        stdio: [inFd, outFd, errFd],
        env: process.env,
      })
    } finally {
      for (const fd of [inFd, outFd, errFd]) {
        if (fd !== undefined) {
          try { closeSync(fd) } catch {}
        }
      }
    }
    if (typeof this.child.pid !== 'number') {
      throw new Error('spawn(powershell.exe) with file-backed stdio did not return a PID')
    }
    this.pid = this.child.pid
    // With file-backed stdin the worker can read every scripted line immediately,
    // so spawning is the moment the task is sent.
    this.sentAt = Date.now()
    this.child.once('error', (error) => { this.spawnError ??= error })
    this.child.once('exit', (code, signal) => { this.exitInfo = { code, signal } })
    this.child.once('close', (code, signal) => {
      this._poll()
      this._finalizeOutput()
      this.closeInfo = { code, signal }
    })
  }

  // Writes the scripted task line(s) once `ready` has been observed (pipe mode).
  // File mode already wrote them before spawning the worker, so this is a no-op.
  send() {
    if (this._sent) return
    this._sent = true
    if (this.transport !== 'pipe') return
    this.sentAt = Date.now()
    this.child.stdin.write(`${this.lines.join('\n')}\n`)
  }

  // pipe mode: closes stdin for an `eof` test or sends the literal `quit` line
  // for a `quit` test. File mode already scripted EOF / `quit`.
  endInput() {
    if (this.transport !== 'pipe') return
    try {
      if (this.terminator === 'quit') this.child.stdin.write('quit\n')
      else this.child.stdin.end()
    } catch (error) {
      this.stdinError ??= error
      throw error
    }
  }

  _ingestText(text) {
    if (text === '') return
    this.stdoutBuffer += text
    let newline
    while ((newline = this.stdoutBuffer.indexOf('\n')) !== -1) {
      const rawLine = this.stdoutBuffer.slice(0, newline)
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1)
      this._acceptLine(rawLine)
    }
  }

  _acceptLine(rawLine) {
    const line = rawLine.replace(/\r$/, '').trim()
    if (line === '') return
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      this.invalidStdout.push(line)
      return
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.event !== 'string') {
      this.invalidStdout.push(line)
      return
    }
    this.events.push({ ...parsed, at: Date.now() })
  }

  _flushStdoutBuffer() {
    const rest = this.stdoutBuffer.trim()
    this.stdoutBuffer = ''
    if (rest !== '') this.invalidStdout.push(rest)
  }

  // File transport only: pull complete, already-flushed JSON lines from stdout
  // and refresh the captured stderr. Only complete lines advance the read
  // offset, so a line cut mid-write (or mid UTF-8 sequence) is re-read later.
  _poll() {
    if (this.transport !== 'file' || this._stdoutPath === undefined) return
    let text
    try {
      text = readFileSync(this._stdoutPath, 'utf8')
    } catch {
      text = undefined
    }
    if (text !== undefined && text.length > this._stdoutConsumed) {
      const fresh = text.slice(this._stdoutConsumed)
      const lastNewline = fresh.lastIndexOf('\n')
      if (lastNewline !== -1) {
        const complete = fresh.slice(0, lastNewline + 1)
        this._stdoutConsumed += complete.length
        this._ingestText(complete)
      }
    }
    try {
      const errText = readFileSync(this._stderrPath, 'utf8')
      this.stderr = errText.length > MAX_STDERR_LENGTH ? errText.slice(0, MAX_STDERR_LENGTH) : errText
    } catch {}
  }

  _finalizeOutput() {
    if (this._finalized) return
    this._finalized = true
    if (this.transport === 'file') {
      this._poll()
      let text = ''
      try { text = readFileSync(this._stdoutPath, 'utf8') } catch {}
      const residual = text.slice(this._stdoutConsumed).replace(/\r$/, '').trim()
      if (residual !== '') this.invalidStdout.push(residual)
      this._stdoutConsumed = text.length
      this._flushStdoutBuffer()
    } else {
      this._flushStdoutBuffer()
    }
  }

  // Wait for a parsed worker event. `reject` lets an unexpected terminal event
  // (error, skipped, early done) fail fast instead of waiting for the timeout.
  async waitForEvent(match, label, timeoutMs, { deadline = Infinity, reject } = {}) {
    const startedAt = Date.now()
    while (true) {
      this._poll()
      if (this.spawnError !== undefined) {
        throw new Error(`${label}: PowerShell worker failed to start: ${this.spawnError.message}`)
      }
      const found = this.events.find(match)
      if (found !== undefined) return found
      if (reject !== undefined) {
        const bad = this.events.find(reject)
        if (bad !== undefined) {
          const detail = typeof bad.message === 'string' && bad.message !== '' ? ` (${bad.message})` : ''
          throw new Error(`${label}: received unexpected ${bad.event} event${detail}`)
        }
      }
      if (this.closeInfo !== undefined) {
        throw new Error(
          `${label}: worker exited (code ${this.exitInfo?.code ?? 'unknown'}) before the expected event arrived`,
        )
      }
      const remaining = Math.min(timeoutMs - (Date.now() - startedAt), deadline - Date.now())
      if (remaining <= 0) {
        throw new Error(`${label}: timed out after ${timeoutMs}ms waiting for a worker event`)
      }
      await delay(Math.min(POLL_MS, remaining))
    }
  }

  // Resolves only after the worker process has really exited ('exit') and its
  // stdio has been flushed/closed (or a short close grace elapsed). The exit
  // info is what tests assert on.
  async waitForExit(label, timeoutMs, { deadline = Infinity } = {}) {
    const startedAt = Date.now()
    let exitedAt
    while (true) {
      this._poll()
      if (this.spawnError !== undefined) {
        throw new Error(`${label}: PowerShell worker failed to start: ${this.spawnError.message}`)
      }
      if (this.exitInfo !== undefined) {
        exitedAt ??= Date.now()
        if (this.closeInfo !== undefined || Date.now() - exitedAt >= CLOSE_GRACE_MS) {
          this._poll()
          this._finalizeOutput()
          return this.exitInfo
        }
      }
      const remaining = Math.min(timeoutMs - (Date.now() - startedAt), deadline - Date.now())
      if (remaining <= 0) {
        throw new Error(`${label}: timed out after ${timeoutMs}ms waiting for the worker to exit`)
      }
      await delay(Math.min(POLL_MS, remaining))
    }
  }

  async _waitForExitInfo(timeoutMs) {
    const startedAt = Date.now()
    while (this.exitInfo === undefined && this.spawnError === undefined && Date.now() - startedAt < timeoutMs) {
      this._poll()
      await delay(POLL_MS)
    }
  }

  // Safety-net cleanup used after a failed test (or by the after hook): terminate
  // a worker that is still running and wait until it has actually exited. With
  // normal shutdown (stdin EOF / quit) this is a no-op besides waiting for
  // stdio close, because the test already awaited the exit event.
  async dispose() {
    if (this._disposed) return
    try { this.child?.stdin?.destroy() } catch {}
    if (this.spawnError === undefined && this.exitInfo === undefined && this.pid !== undefined) {
      try { this.child?.kill() } catch {}
      await this._waitForExitInfo(KILL_GRACE_MS)
    }
    if (this.spawnError === undefined && this.exitInfo === undefined && this.pid !== undefined) {
      try {
        cp.spawnSync('taskkill', ['/PID', String(this.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 3_000,
        })
      } catch {}
      await this._waitForExitInfo(FORCE_KILL_GRACE_MS)
    }
    const closeDeadline = Date.now() + CLOSE_GRACE_MS
    while (this.closeInfo === undefined && Date.now() < closeDeadline) {
      this._poll()
      await delay(POLL_MS)
    }
    this._poll()
    if (this.spawnError !== undefined || this.exitInfo !== undefined || this.pid === undefined) {
      this._disposed = true
      activeSessions.delete(this)
      return
    }
    throw new Error(`worker pid ${this.pid} did not exit during cleanup`)
  }

  describe() {
    this._poll()
    return [
      `transport: ${this.transport} (${transportNote})`,
      `worker pid: ${this.pid ?? '(none)'}`,
      `events: ${JSON.stringify(this.events)}`,
      `unparsed stdout: ${JSON.stringify(this.invalidStdout)}`,
      `stderr: ${JSON.stringify(this.stderr)}`,
      `stdin error: ${this.stdinError === undefined ? 'none' : `${this.stdinError.code ?? ''} ${this.stdinError.message}`}`,
      `exit: ${JSON.stringify(this.exitInfo ?? '(still running)')}`,
    ].join('\n')
  }
}

// ---------------------------------------------------------------------------
// Assertions and per-test scaffold (temp dir, silent WAV, cleanup on failure).
// ---------------------------------------------------------------------------

const isReady = (event) => event.event === 'ready'
const isEvent = (name, id) => (event) => event.event === name && String(event.id ?? '') === id
const sameId = (event, id) => String(event.id ?? '') === id
const isFailureEvent = (event) => event.event === 'error' || event.event === 'skipped'

function assertNoFailureEvents(session) {
  const failures = session.events.filter(isFailureEvent)
  assert.deepEqual(
    failures,
    [],
    `worker must not emit error/skipped for a task with skipWhenFocused=0; got ${JSON.stringify(failures)}`,
  )
  assert.deepEqual(
    session.invalidStdout,
    [],
    `worker stdout must contain only JSON event lines; unexpected lines: ${JSON.stringify(session.invalidStdout)}`,
  )
  assert.equal(session.stdinError, undefined, `worker stdin should not fail: ${session.stdinError?.message ?? ''}`)
}

function appendText(error, text) {
  if (error instanceof Error) {
    error.message = `${error.message}${text}`
    if (typeof error.stack === 'string') error.stack = `${error.stack}${text}`
    return error
  }
  return new Error(`${String(error)}${text}`)
}

async function runWorkerTest(t, { label, budgetMs, terminator, buildLines }, body) {
  const dir = mkdtempSync(join(tmpdir(), `dsh-approval-sound-worker-smoke-${label}-`))
  activeDirs.add(dir)
  const wavPath = join(dir, 'silence-80ms.wav')
  const wav = writeSilentWav(wavPath, WAV_DURATION_MS)
  const deadline = Date.now() + budgetMs
  let session
  let testError
  try {
    const lines = buildLines({ wavPath, wav })
    session = new WorkerSession({ transport: getTransportMode(), dir, label, lines, terminator })
    t.diagnostic(
      `transport=${session.transport} (${transportNote}); wav=${wavPath} `
      + `(${wav.byteLength} bytes, ${wav.actualMs}ms, ${WAV_SAMPLE_RATE}Hz, 16-bit, mono, all-zero PCM); `
      + `worker pid=${session.pid}`,
    )
    await body({ session, wavPath, wav, deadline })
  } catch (error) {
    testError = error
  }
  let cleanupError
  if (session !== undefined) {
    try {
      await session.dispose()
    } catch (error) {
      cleanupError = error
    }
  }
  try {
    rmSync(dir, { recursive: true, force: true })
    activeDirs.delete(dir)
    if (existsSync(dir)) throw new Error(`temporary directory still exists after cleanup: ${dir}`)
  } catch (error) {
    cleanupError ??= error
  }
  if (testError !== undefined) {
    if (session !== undefined) appendText(testError, `\n--- worker diagnostics ---\n${session.describe()}`)
    if (cleanupError !== undefined) appendText(testError, `\ncleanup also failed: ${cleanupError.message}`)
    throw testError
  }
  if (cleanupError !== undefined) {
    if (session !== undefined) appendText(cleanupError, `\n--- worker diagnostics ---\n${session.describe()}`)
    throw cleanupError
  }
  t.diagnostic(
    `cleanup: worker pid ${session.pid} exited (${JSON.stringify(session.exitInfo)}); `
    + `temp dir removed (${dir})`,
  )
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test(
  'once: real PowerShell worker emits ready then done (no error) and exits 0 on stdin EOF',
  testOptions(ONCE_TEST_TIMEOUT_MS),
  async (t) => {
    const ONCE_ID = 'once-1'
    await runWorkerTest(t, {
      label: 'once',
      budgetMs: ONCE_BUDGET_MS,
      terminator: 'eof',
      buildLines: ({ wavPath }) => [
        // once follows the Host: soundMs/durationMs are 0, intervalMs is 1000.
        taskLine({ id: ONCE_ID, mode: 'once', file: wavPath, soundMs: 0, durationMs: 0, intervalMs: 1000 }),
      ],
    }, async ({ session, deadline }) => {
      const ready = await session.waitForEvent(isReady, 'ready event', STARTUP_TIMEOUT_MS, { deadline })
      assert.equal(ready.event, 'ready')
      session.send()
      // Current protocol: once mode emits only `done` (no `first`), so `done`
      // and the absence of `error` are what get asserted here.
      const done = await session.waitForEvent(
        isEvent('done', ONCE_ID),
        `done event for once task '${ONCE_ID}'`,
        EVENT_TIMEOUT_MS,
        { deadline, reject: isFailureEvent },
      )
      assert.equal(done.event, 'done')
      assert.equal(done.id, ONCE_ID)
      session.endInput() // pipe: closes stdin; file: input already ends here (EOF)
      const exit = await session.waitForExit('exit after stdin EOF', EXIT_TIMEOUT_MS, { deadline })
      assert.equal(exit.code, 0, `worker should exit 0 after stdin EOF; got ${JSON.stringify(exit)}`)
      assert.equal(exit.signal, null, `worker should not be signalled; got ${JSON.stringify(exit)}`)
      assertNoFailureEvents(session)
      assert.equal(session.events[0]?.event, 'ready', `first worker event should be ready; got ${JSON.stringify(session.events)}`)
      assert.ok(session.events.indexOf(ready) < session.events.indexOf(done), 'ready should be emitted before done')
      t.diagnostic(
        `once events=${JSON.stringify(session.events.map(({ at, ...rest }) => rest))}; exit=${JSON.stringify(exit)}`,
      )
    })
  },
)

test(
  'strong: real PowerShell worker emits first and a final done for a 1200ms/400ms reminder, then exits 0 on quit',
  testOptions(STRONG_TEST_TIMEOUT_MS),
  async (t) => {
    const STRONG_ID = 'strong-1'
    await runWorkerTest(t, {
      label: 'strong',
      budgetMs: STRONG_BUDGET_MS,
      terminator: 'quit',
      buildLines: ({ wavPath, wav }) => [
        taskLine({
          id: STRONG_ID,
          mode: 'strong',
          file: wavPath,
          soundMs: wav.soundMs,
          durationMs: STRONG_DURATION_MS,
          intervalMs: STRONG_INTERVAL_MS,
        }),
      ],
    }, async ({ session, deadline }) => {
      await session.waitForEvent(isReady, 'ready event', STARTUP_TIMEOUT_MS, { deadline })
      session.send()
      const first = await session.waitForEvent(
        isEvent('first', STRONG_ID),
        `first event for strong task '${STRONG_ID}'`,
        EVENT_TIMEOUT_MS,
        {
          deadline,
          reject: (event) => event.event === 'error'
            || (sameId(event, STRONG_ID) && (event.event === 'skipped' || event.event === 'done')),
        },
      )
      assert.equal(first.id, STRONG_ID)
      const done = await session.waitForEvent(
        isEvent('done', STRONG_ID),
        `final done event for strong task '${STRONG_ID}'`,
        STRONG_DONE_TIMEOUT_MS,
        {
          deadline,
          reject: (event) => event.event === 'error' || (sameId(event, STRONG_ID) && event.event === 'skipped'),
        },
      )
      assert.equal(done.id, STRONG_ID)
      session.endInput() // pipe: sends `quit`; file: `quit` was scripted after the task
      const exit = await session.waitForExit('exit after quit', EXIT_TIMEOUT_MS, { deadline })
      assert.equal(exit.code, 0, `worker should exit 0 after quit; got ${JSON.stringify(exit)}`)
      assert.equal(exit.signal, null, `worker should not be signalled; got ${JSON.stringify(exit)}`)
      assertNoFailureEvents(session)
      const taskEvents = session.events.filter((event) => sameId(event, STRONG_ID))
      assert.ok(
        taskEvents.filter((event) => event.event === 'first').length >= 1,
        `expected at least one first event; got ${JSON.stringify(taskEvents)}`,
      )
      assert.equal(
        taskEvents.at(-1)?.event,
        'done',
        `final event for the strong task should be done; got ${JSON.stringify(taskEvents)}`,
      )
      assert.ok(session.events.indexOf(first) < session.events.indexOf(done), 'first should be emitted before done')
      const elapsedMs = done.at - session.sentAt
      assert.ok(
        elapsedMs >= STRONG_MIN_ELAPSED_MS,
        `strong reminder should keep running for about ${STRONG_DURATION_MS}ms; `
        + `done arrived ${elapsedMs}ms after the task was sent`,
      )
      t.diagnostic(
        `strong events=${JSON.stringify(session.events.map(({ at, ...rest }) => rest))}; `
        + `first->done=${done.at - first.at}ms; send->done=${elapsedMs}ms; exit=${JSON.stringify(exit)}`,
      )
    })
  },
)

// Last-resort cleanup if a test was cancelled or the runner force-exits before
// the per-test scaffold finished.
test.after(async () => {
  for (const session of [...activeSessions]) {
    try { await session.dispose() } catch {}
  }
  for (const dir of [...activeDirs]) {
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
    activeDirs.delete(dir)
  }
})

process.once('exit', () => {
  for (const session of activeSessions) {
    if (typeof session.pid !== 'number') continue
    try {
      cp.spawnSync('taskkill', ['/PID', String(session.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 2_000,
      })
    } catch {}
  }
  for (const dir of activeDirs) {
    try { rmSync(dir, { recursive: true, force: true }) } catch {}
  }
})
