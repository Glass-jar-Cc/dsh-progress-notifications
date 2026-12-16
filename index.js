/** Host half: per-sound notifications, previews, and strong reminders. */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'

const SOUND_FIELDS = {
  approval: {
    windows: 'approvalWindowsSound',
    enabled: 'approvalSoundEnabled',
    strong: 'approvalStrongReminder',
    duration: 'approvalReminderDurationSeconds',
  },
  question: {
    windows: 'questionWindowsSound',
    enabled: 'questionSoundEnabled',
    strong: 'questionStrongReminder',
    duration: 'questionReminderDurationSeconds',
  },
  done: {
    windows: 'doneWindowsSound',
    enabled: 'doneSoundEnabled',
    strong: 'doneStrongReminder',
    duration: 'doneReminderDurationSeconds',
  },
}
const FALLBACK_WINDOWS_SOUND = 'Windows Notify System Generic.wav'
const BURST_WINDOW_MS = 350
const REMINDER_INTERVAL_MS = 1000
const REMINDER_FAILSAFE_EXTRA_MS = 5000
const REMINDER_STOP_EXIT_TIMEOUT_MS = 1500
const ONE_SHOT_FAILSAFE_MS = 30_000
const PROMPT_DEDUPE_TTL_MS = 30 * 60_000
const PROMPT_DEDUPE_CAP = 2000
const LEGACY_CONFIG_FIELDS = [
  'reminderDurationSeconds',
  'reminderEnabled',
  'reminderIntervalSeconds',
  'approvalSound',
  'approvalWav',
  'questionSound',
  'questionWav',
  'doneSound',
  'doneWav',
  'previewRequest',
]
const DSH_TITLE_MARKER = 'DeepSeek Harness'
const DEFAULTS = Object.freeze({
  enabled: true,
  onlyWhenUnfocused: false,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  approvalSoundEnabled: true,
  approvalWindowsSound: 'Windows Unlock.wav',
  approvalStrongReminder: true,
  approvalReminderDurationSeconds: 60,
  questionSoundEnabled: true,
  questionWindowsSound: 'Windows Ringout.wav',
  questionStrongReminder: true,
  questionReminderDurationSeconds: 60,
  doneSoundEnabled: true,
  doneWindowsSound: 'tada.wav',
  doneStrongReminder: false,
  doneReminderDurationSeconds: 60,
  workerIdleSeconds: 180,
})

export const Config = z.object({
  enabled: z.boolean().default(DEFAULTS.enabled).volatile(),
  onlyWhenUnfocused: z.boolean().default(DEFAULTS.onlyWhenUnfocused).volatile(),
  quietHoursEnabled: z.boolean().default(DEFAULTS.quietHoursEnabled).volatile(),
  quietHoursStart: z.string().default(DEFAULTS.quietHoursStart).volatile(),
  quietHoursEnd: z.string().default(DEFAULTS.quietHoursEnd).volatile(),
  approvalSoundEnabled: z.boolean().default(DEFAULTS.approvalSoundEnabled).volatile(),
  approvalWindowsSound: z.string().default(DEFAULTS.approvalWindowsSound).volatile(),
  approvalStrongReminder: z.boolean().default(DEFAULTS.approvalStrongReminder).volatile(),
  approvalReminderDurationSeconds: z.number().min(10).max(600).step(1)
    .default(DEFAULTS.approvalReminderDurationSeconds).volatile(),
  questionSoundEnabled: z.boolean().default(DEFAULTS.questionSoundEnabled).volatile(),
  questionWindowsSound: z.string().default(DEFAULTS.questionWindowsSound).volatile(),
  questionStrongReminder: z.boolean().default(DEFAULTS.questionStrongReminder).volatile(),
  questionReminderDurationSeconds: z.number().min(10).max(600).step(1)
    .default(DEFAULTS.questionReminderDurationSeconds).volatile(),
  doneSoundEnabled: z.boolean().default(DEFAULTS.doneSoundEnabled).volatile(),
  doneWindowsSound: z.string().default(DEFAULTS.doneWindowsSound).volatile(),
  doneStrongReminder: z.boolean().default(DEFAULTS.doneStrongReminder).volatile(),
  doneReminderDurationSeconds: z.number().min(10).max(600).step(1)
    .default(DEFAULTS.doneReminderDurationSeconds).volatile(),
  workerIdleSeconds: z.number().min(1).max(3600).step(1).default(DEFAULTS.workerIdleSeconds).volatile(),
})

const here = fileURLToPath(new URL('.', import.meta.url))
const WORKER_SCRIPT = join(here, 'playback-worker.ps1')

function read(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function'
    ? value.get()
    : value
}

function clockMinutes(text) {
  if (typeof text !== 'string') return undefined
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (match === null) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return undefined
  return hours * 60 + minutes
}

function playableFile(file) {
  if (typeof file !== 'string' || file.trim() === '') return undefined
  let trimmed = file.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    trimmed = trimmed.slice(1, -1).trim()
  }
  if (!isAbsolute(trimmed) || !/\.wav$/i.test(trimmed)) return undefined
  try {
    if (!statSync(trimmed).isFile()) return undefined
  } catch {
    return undefined
  }
  let descriptor
  try {
    descriptor = openSync(trimmed, 'r')
    const header = Buffer.alloc(12)
    if (readSync(descriptor, header, 0, 12, 0) < 12) return undefined
    return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WAVE'
      ? trimmed
      : undefined
  } catch {
    return undefined
  } finally {
    if (descriptor !== undefined) {
      try { closeSync(descriptor) } catch {}
    }
  }
}

function windowsMediaFile(name) {
  if (typeof name !== 'string') return undefined
  const trimmed = name.trim()
  if (trimmed === '' || basename(trimmed) !== trimmed) return undefined
  const mediaDir = join(process.env.SystemRoot || 'C:\\Windows', 'Media')
  return playableFile(join(mediaDir, trimmed))
}

function discoverWindowsSounds() {
  try {
    const mediaDir = join(process.env.SystemRoot || 'C:\\Windows', 'Media')
    return readdirSync(mediaDir)
      .filter((name) => /\.wav$/i.test(name) && windowsMediaFile(name) !== undefined)
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

function powershellPath() {
  const root = process.env.SystemRoot || 'C:\\Windows'
  const full = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return existsSync(full) ? full : 'powershell.exe'
}

function wavDurationMs(file) {
  let buffer
  try {
    buffer = readFileSync(file)
  } catch {
    return undefined
  }
  if (buffer.length < 12
    || buffer.toString('ascii', 0, 4) !== 'RIFF'
    || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return undefined
  }
  let byteRate
  let dataSize
  let offset = 12
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const dataStart = offset + 8
    if (id === 'fmt ' && dataStart + 12 <= buffer.length) {
      const rate = buffer.readUInt32LE(dataStart + 8)
      if (rate > 0) byteRate = rate
    } else if (id === 'data') {
      const available = Math.min(size, Math.max(0, buffer.length - dataStart))
      if (available > 0) dataSize = available
    }
    if (byteRate !== undefined && dataSize !== undefined) break
    const step = 8 + size + (size % 2)
    if (size > buffer.length || step <= 8) break
    offset += step
  }
  if (!(byteRate > 0) || !(dataSize > 0)) return undefined
  return Math.max(1, Math.round((dataSize / byteRate) * 1000))
}

function isSubagentHeader(header) {
  return header !== undefined && header !== null
    && (header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0)
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof Config>} config
 */
export function apply(ctx, config) {
  const warned = new Set()
  const reportedPromptKeys = new Map()
  const playbackQueue = []
  let activePlayback
  let audioWorker
  let idleTimer
  let playbackSequence = 0
  let burst
  let burstSequence = 0
  let disposed = false
  let goalRoundDriverActive = () => false
  let cleanupLegacyFields
  let workPageActive = false
  const workPageStateFile = join(
    tmpdir(),
    `dsh-approval-sound-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.state.json`,
  )

  const maybeCleanupLegacy = () => {
    const cleanup = cleanupLegacyFields
    if (cleanup === undefined) return
    cleanupLegacyFields = undefined
    void cleanup().catch((error) => {
      if (/HMR transactions cannot be nested/i.test(String(error?.message ?? ''))) {
        // A startup recomposition still owns HMR's transaction. Try again from
        // the next out-of-band request/event rather than scheduling a timer
        // that would inherit the same async context.
        cleanupLegacyFields = cleanup
        return
      }
      ctx.logger?.warn?.(`[approval-sound] Could not remove legacy configuration fields: ${error?.message ?? error}`)
    })
  }

  const value = (field) => read(config[field])
  const warnOnce = (key, message) => {
    if (warned.has(key)) return
    warned.add(key)
    ctx.logger?.warn?.(message)
  }

  const writeWorkPageState = () => {
    try {
      writeFileSync(workPageStateFile, JSON.stringify({ workPageActive }), 'utf8')
    } catch (error) {
      warnOnce('state-file', `[approval-sound] Could not write the work-page state file: ${error?.message ?? error}`)
    }
  }

  writeWorkPageState()

  const clearIdleTimer = () => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer)
      idleTimer = undefined
    }
  }

  const scheduleIdleShutdown = () => {
    if (disposed
      || audioWorker === undefined
      || activePlayback !== undefined
      || playbackQueue.length > 0
      || idleTimer !== undefined) return
    const configured = Number(value('workerIdleSeconds'))
    const seconds = Number.isFinite(configured)
      ? Math.min(3600, Math.max(0.01, configured))
      : DEFAULTS.workerIdleSeconds
    const timer = setTimeout(() => {
      idleTimer = undefined
      if (disposed
        || activePlayback !== undefined
        || playbackQueue.length > 0) return
      const worker = audioWorker
      if (worker === undefined) return
      audioWorker = undefined
      worker.expectedExit = true
      try { worker.child.kill() } catch {}
    }, Math.round(seconds * 1000))
    timer.unref?.()
    idleTimer = timer
  }

  const quietNow = (date = new Date()) => {
    if (value('quietHoursEnabled') !== true) return false
    const start = clockMinutes(value('quietHoursStart'))
    const end = clockMinutes(value('quietHoursEnd'))
    if (start === undefined || end === undefined || start === end) return false
    const now = date.getHours() * 60 + date.getMinutes()
    return start < end
      ? now >= start && now < end
      : now >= start || now < end
  }

  const shouldAutoPlay = (kind) => {
    const fields = SOUND_FIELDS[kind]
    if (fields === undefined) return false
    if (value('enabled') === false) return false
    if (value(fields.enabled) === false) return false
    return !quietNow()
  }

  const isDuplicatePrompt = (key) => {
    const expiresAt = reportedPromptKeys.get(key)
    if (expiresAt === undefined) return false
    if (expiresAt > Date.now()) return true
    reportedPromptKeys.delete(key)
    return false
  }

  const rememberPrompt = (key) => {
    const now = Date.now()
    reportedPromptKeys.set(key, now + PROMPT_DEDUPE_TTL_MS)
    if (reportedPromptKeys.size <= PROMPT_DEDUPE_CAP) return
    for (const [candidate, expiresAt] of reportedPromptKeys) {
      if (expiresAt <= now) reportedPromptKeys.delete(candidate)
    }
    while (reportedPromptKeys.size > PROMPT_DEDUPE_CAP) {
      const oldest = reportedPromptKeys.keys().next().value
      if (oldest === undefined) break
      reportedPromptKeys.delete(oldest)
    }
  }

  const forgetTaskPromptKeys = (task) => {
    if (!Array.isArray(task?.promptKeys)) return
    for (const key of task.promptKeys) reportedPromptKeys.delete(key)
  }

  const clearPlaybackTimers = (state) => {
    if (state.timer !== undefined) {
      clearTimeout(state.timer)
      state.timer = undefined
    }
    if (state.exitTimer !== undefined) {
      clearTimeout(state.exitTimer)
      state.exitTimer = undefined
    }
  }

  const terminateAudioWorker = () => {
    const worker = audioWorker
    if (worker === undefined) return
    clearIdleTimer()
    worker.expectedExit = true
    try {
      worker.child.kill()
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not stop the sound worker: ${error?.message ?? error}`)
    }
  }

  const armPlaybackExitTimeout = (state) => {
    if (state.exitTimer !== undefined) return
    const timer = setTimeout(() => {
      if (activePlayback !== state) return
      state.exitTimer = undefined
      if (state.timer !== undefined) {
        clearTimeout(state.timer)
        state.timer = undefined
      }
      ctx.logger?.warn?.('[approval-sound] The sound worker did not exit after being stopped; restarting it.')
      const worker = audioWorker
      audioWorker = undefined
      if (worker !== undefined) {
        worker.expectedExit = true
        try { worker.child.kill() } catch {}
      }
      activePlayback = undefined
      pumpPlayback()
    }, REMINDER_STOP_EXIT_TIMEOUT_MS)
    timer.unref?.()
    state.exitTimer = timer
  }

  const handleWorkerEvent = (worker, line) => {
    if (audioWorker !== worker) return
    let event
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    if (event === null || typeof event !== 'object') return
    // Once a worker is marked for termination (queue preemption, stop, idle),
    // its late stdout must not complete a task that may already belong to the
    // next worker. The exit handler owns teardown from that point on.
    if (worker.expectedExit === true) return
    if (event.event === 'first') {
      if (activePlayback !== undefined
        && activePlayback.id === event.id
        && activePlayback.firstComplete !== true) {
        activePlayback.firstComplete = true
        pumpPlayback()
      }
      return
    }
    if (event.event !== 'done' && event.event !== 'error' && event.event !== 'skipped') return
    if (event.event === 'error') {
      const detail = typeof event.message === 'string' && event.message !== '' ? `: ${event.message}` : ''
      ctx.logger?.warn?.(`[approval-sound] The sound worker reported an error${detail}`)
    }
    const state = activePlayback
    if (state === undefined) return
    if (typeof event.id === 'string' && event.id !== '' && state.id !== event.id) return
    if (event.event === 'error' || event.event === 'skipped') {
      forgetTaskPromptKeys(state.task)
    }
    clearPlaybackTimers(state)
    activePlayback = undefined
    pumpPlayback()
  }

  const ensureAudioWorker = () => {
    if (audioWorker !== undefined) {
      if (audioWorker.expectedExit !== true) return true
      const stale = audioWorker
      audioWorker = undefined
      try { stale.child.kill() } catch {}
    }
    clearIdleTimer()
    const child = spawn(powershellPath(), [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle',
      'Hidden',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      WORKER_SCRIPT,
    ], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const worker = { child, buffer: '', expectedExit: false }
    audioWorker = worker
    child.stdout?.on('data', (chunk) => {
      if (audioWorker !== worker) return
      worker.buffer += chunk.toString('utf8')
      let newline
      while ((newline = worker.buffer.indexOf('\n')) >= 0) {
        const line = worker.buffer.slice(0, newline).trim()
        worker.buffer = worker.buffer.slice(newline + 1)
        if (line !== '') handleWorkerEvent(worker, line)
      }
    })
    child.stdin?.on('error', (error) => {
      if (audioWorker !== worker) return
      ctx.logger?.warn?.(`[approval-sound] Could not write to the sound worker: ${error?.message ?? error}`)
      try { worker.child.kill() } catch {}
    })
    child.once('error', (error) => {
      if (audioWorker !== worker) return
      audioWorker = undefined
      ctx.logger?.warn?.(`[approval-sound] Could not start the sound worker: ${error?.message ?? error}`)
      const state = activePlayback
      if (state !== undefined) {
        if (worker.expectedExit !== true) forgetTaskPromptKeys(state.task)
        clearPlaybackTimers(state)
        activePlayback = undefined
        pumpPlayback()
      }
    })
    child.once('exit', (code) => {
      if (audioWorker !== worker) return
      clearIdleTimer()
      audioWorker = undefined
      if (!worker.expectedExit && code !== 0 && code !== null && !disposed) {
        ctx.logger?.warn?.(`[approval-sound] The sound worker exited with code ${code}.`)
      }
      const state = activePlayback
      if (state !== undefined) {
        if (worker.expectedExit !== true) forgetTaskPromptKeys(state.task)
        clearPlaybackTimers(state)
        activePlayback = undefined
        pumpPlayback()
      }
    })
    child.unref()
    return true
  }

  const resolveFile = (kind, windowsValue, allowFallback = true) => {
    const selected = windowsMediaFile(windowsValue)
    if (selected !== undefined) return selected
    if (!allowFallback) return undefined
    warnOnce(`windows:${kind}`, `[approval-sound] The selected Windows sound is missing or invalid; falling back to ${FALLBACK_WINDOWS_SOUND}.`)
    const fallback = windowsMediaFile(FALLBACK_WINDOWS_SOUND)
    if (fallback === undefined) warnOnce('windows:fallback', '[approval-sound] No fallback Windows sound is available.')
    return fallback
  }

  const startWorkerTask = (task) => {
    let state
    try {
      clearIdleTimer()
      if (process.platform !== 'win32') {
        warnOnce('platform', '[approval-sound] Sound playback is currently implemented for Windows only.')
        return false
      }
      if (!existsSync(WORKER_SCRIPT)) {
        warnOnce('worker', `[approval-sound] The audio worker script is unavailable: ${WORKER_SCRIPT}`)
        return false
      }
      if (!ensureAudioWorker()) return false
      const strong = task.strong === true
      const soundMs = strong ? Math.max(0, Math.round(Number(task.soundMs) || 0)) : 0
      const durationMs = strong ? Math.max(0, Math.round(Number(task.durationMs) || 0)) : 0
      const skipWhenFocused = task.type !== 'preview' && value('onlyWhenUnfocused') === true
      state = {
        id: String(++playbackSequence),
        family: strong ? 'strong' : 'single',
        task,
        timer: undefined,
        exitTimer: undefined,
        firstComplete: false,
        stopRequested: false,
        stopping: false,
      }
      activePlayback = state
      const file = Buffer.from(task.file, 'utf8').toString('base64')
      const exe = Buffer.from(process.env.DSH_NODE_EXECUTABLE || process.execPath, 'utf8').toString('base64')
      const title = Buffer.from(DSH_TITLE_MARKER, 'utf8').toString('base64')
      const stateFile = Buffer.from(workPageStateFile, 'utf8').toString('base64')
      const line = [
        'play',
        state.id,
        strong ? 'strong' : 'once',
        file,
        String(soundMs),
        String(durationMs),
        String(REMINDER_INTERVAL_MS),
        String(process.pid),
        exe,
        title,
        skipWhenFocused ? '1' : '0',
        stateFile,
      ].join('\t') + '\n'
      const worker = audioWorker
      try {
        worker.child.stdin.write(line)
      } catch (error) {
        ctx.logger?.warn?.(`[approval-sound] Could not send the ${task.kind} sound to the worker: ${error?.message ?? error}`)
        armPlaybackExitTimeout(state)
        terminateAudioWorker()
        return true
      }
      const timer = setTimeout(() => {
        if (activePlayback !== state || state.stopping) return
        if (strong) {
          if (state.firstComplete) {
            ctx.logger?.warn?.('[approval-sound] Strong reminder exceeded its configured duration; stopping.')
            stopStrongPlayback(state)
          } else {
            state.stopRequested = true
            state.stopping = true
            ctx.logger?.warn?.('[approval-sound] Strong reminder did not complete its first playback in time; stopping it.')
            armPlaybackExitTimeout(state)
            terminateAudioWorker()
          }
        } else {
          state.timer = undefined
          ctx.logger?.warn?.('[approval-sound] The sound worker did not finish the one-shot in time; restarting it.')
          armPlaybackExitTimeout(state)
          terminateAudioWorker()
        }
      }, strong ? durationMs + soundMs + REMINDER_FAILSAFE_EXTRA_MS : ONE_SHOT_FAILSAFE_MS)
      timer.unref?.()
      state.timer = timer
      return true
    } catch (error) {
      if (state !== undefined && activePlayback === state) {
        clearPlaybackTimers(state)
        activePlayback = undefined
      }
      ctx.logger?.warn?.(`[approval-sound] Could not play the ${task.kind} sound: ${error?.message ?? error}`)
      return false
    }
  }

  const startOneShotPlayback = (task) => startWorkerTask({ ...task, strong: false })

  const stopStrongPlayback = (state) => {
    if (activePlayback !== state || state.family !== 'strong' || state.stopping) return
    if (state.firstComplete !== true) return
    state.stopping = true
    if (state.timer !== undefined) {
      clearTimeout(state.timer)
      state.timer = undefined
    }
    armPlaybackExitTimeout(state)
    terminateAudioWorker()
  }

  const startStrongPlayback = (task) => {
    try {
      return startWorkerTask({
        ...task,
        strong: true,
      })
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not start the strong reminder: ${error?.message ?? error}`)
      return false
    }
  }

  const startAutoPlayback = (task) => {
    const fields = SOUND_FIELDS[task.kind]
    if (fields === undefined || !shouldAutoPlay(task.kind)) return false
    const file = resolveFile(task.kind, value(fields.windows))
    if (file === undefined) return false
    if (value(fields.strong) === true) {
      const soundMs = wavDurationMs(file)
      if (soundMs === undefined) {
        warnOnce(`duration:${task.kind}`, `[approval-sound] Could not read the ${task.kind} WAV duration; playing a single sound instead of a strong reminder.`)
        return startOneShotPlayback({ ...task, file })
      }
      const configured = Number(value(fields.duration))
      const seconds = Number.isFinite(configured)
        ? Math.min(600, Math.max(10, configured))
        : DEFAULTS[fields.duration]
      return startStrongPlayback({ ...task, file, soundMs, durationMs: Math.round(seconds * 1000) })
    }
    return startOneShotPlayback({ ...task, file })
  }

  const pumpPlayback = () => {
    if (disposed) return
    if (activePlayback !== undefined) {
      if (activePlayback.family === 'strong'
        && activePlayback.firstComplete
        && !activePlayback.stopping
        && (activePlayback.stopRequested || playbackQueue.length > 0)) {
        stopStrongPlayback(activePlayback)
      }
      return
    }
    while (playbackQueue.length > 0) {
      const task = playbackQueue.shift()
      const started = task.type === 'preview' ? startOneShotPlayback(task) : startAutoPlayback(task)
      if (started) return
      forgetTaskPromptKeys(task)
    }
    scheduleIdleShutdown()
  }

  const enqueuePlayback = (task) => {
    if (disposed) return false
    clearIdleTimer()
    playbackQueue.push(task)
    pumpPlayback()
    return true
  }

  const playChoice = (kind, windowsValue) => {
    if (process.platform !== 'win32' || !existsSync(WORKER_SCRIPT)) return false
    const file = resolveFile(kind, windowsValue, false)
    if (file === undefined) return false
    return enqueuePlayback({ type: 'preview', kind, file })
  }

  const flushSoundBurst = () => {
    const current = burst
    if (current === undefined) return
    burst = undefined
    const entries = []
    for (const entry of current.entries.values()) {
      if (shouldAutoPlay(entry.kind)) {
        entries.push(entry)
      } else {
        // A burst dropped by the current switches must not consume its prompt
        // keys: a later reload/reconnect may legitimately ring again.
        for (const key of entry.keys) reportedPromptKeys.delete(key)
      }
    }
    const actions = entries.filter((entry) => entry.kind === 'approval' || entry.kind === 'question')
    const playable = actions.length > 0 ? actions : entries.filter((entry) => entry.kind === 'done')
    playable.sort((a, b) => a.sequence - b.sequence)
    for (const entry of playable) {
      enqueuePlayback({ type: 'auto', kind: entry.kind, promptKeys: entry.keys.slice() })
    }
  }

  const triggerSound = (kind, dedupeKey) => {
    try {
      const fields = SOUND_FIELDS[kind]
      if (fields === undefined || !shouldAutoPlay(kind)) return false
      if (burst === undefined) {
        burst = { entries: new Map(), timer: undefined }
        burst.timer = setTimeout(flushSoundBurst, BURST_WINDOW_MS)
      }
      let entry = burst.entries.get(kind)
      if (entry === undefined) {
        entry = { kind, sequence: ++burstSequence, keys: [] }
        burst.entries.set(kind, entry)
      }
      if (dedupeKey !== undefined && !entry.keys.includes(dedupeKey)) {
        entry.keys.push(dedupeKey)
      }
      return true
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not queue the ${kind} sound: ${error?.message ?? error}`)
      return false
    }
  }

  ctx.effect(() => () => {
    disposed = true
    clearIdleTimer()
    reportedPromptKeys.clear()
    try { unlinkSync(workPageStateFile) } catch {}
    if (burst !== undefined) clearTimeout(burst.timer)
    burst = undefined
    playbackQueue.length = 0
    if (activePlayback !== undefined) {
      clearPlaybackTimers(activePlayback)
      activePlayback = undefined
    }
    const worker = audioWorker
    audioWorker = undefined
    if (worker !== undefined) {
      worker.expectedExit = true
      try { worker.child.kill() } catch {}
    }
  }, 'approval-sound: stop playback and clear queued sounds')

  // An armed goal only suppresses the completion sound while the package that
  // actually schedules continuation rounds is active. Without the driver, an
  // armed goal would otherwise silence a genuinely finished turn.
  ctx.inject(['loader'], (loaderCtx) => {
    try {
      const loader = loaderCtx.loader
      goalRoundDriverActive = () => {
        try {
          for (const entry of loader.entries()) {
            const name = entry?.options?.name
            const isDriver = name === '@deepseek-ai/dsh-goal-round-driver'
              || (typeof name === 'string' && name.endsWith('/dsh-goal-round-driver'))
              || entry?.options?.id === 'goal-round-driver'
            if (!isDriver || entry.disabled === true) continue
            // FiberState.ACTIVE = 2 in the Cordis loader entry projection.
            if (entry.fiber !== undefined && entry.fiber.state === 2) return true
          }
        } catch {}
        return false
      }
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not inspect the goal-round driver: ${error?.message ?? error}`)
    }
  })

  ctx.on('session/event', function (session, event) {
    try {
      maybeCleanupLegacy()
      if (event?.type !== 'turn/end') return
      if (isSubagentHeader(session?.header)) return
      if (event.data?.reason?.kind !== 'completed') return
      const agent = ctx.get?.('agents')?.get?.(session.id)
      if (agent !== undefined) {
        const inbox = agent.inbox
        if (inbox !== undefined
          && ((inbox.nextTurn?.length ?? 0) > 0 || (inbox.nextStep?.length ?? 0) > 0)) return
        const goals = ctx.get?.('goals')
        if (goals !== undefined) {
          try {
            const goal = goals.get(agent)
            if (goal !== undefined
              && goal.phase === 'active'
              && goal.activation === 'armed'
              && goal.roundsStarted < goal.maxGoalRounds
              && goalRoundDriverActive()) return
          } catch (error) {
            ctx.logger?.warn?.(`[approval-sound] Could not read the current goal: ${error?.message ?? error}`)
          }
        }
      }
      triggerSound('done')
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not handle session events: ${error?.message ?? error}`)
    }
  }, { global: true })

  ctx.on('loader/volatile-update', function () {
    try {
      maybeCleanupLegacy()
      if (value('enabled') === false) {
        if (burst !== undefined) {
          for (const entry of burst.entries.values()) {
            for (const key of entry.keys) reportedPromptKeys.delete(key)
          }
          clearTimeout(burst.timer)
          burst = undefined
        }
        for (let index = playbackQueue.length - 1; index >= 0; index -= 1) {
          const task = playbackQueue[index]
          if (task.type === 'preview') continue
          forgetTaskPromptKeys(task)
          playbackQueue.splice(index, 1)
        }
      }
      if (activePlayback !== undefined && activePlayback.family === 'strong') {
        const fields = SOUND_FIELDS[activePlayback.task.kind]
        activePlayback.stopRequested = value(fields.strong) !== true
          || value('enabled') === false
          || value(fields.enabled) === false
          || quietNow()
        pumpPlayback()
      }
      if (activePlayback === undefined && playbackQueue.length === 0) {
        clearIdleTimer()
        scheduleIdleShutdown()
      }
    } catch (error) {
      ctx.logger?.warn?.(`[approval-sound] Could not apply the configuration update: ${error?.message ?? error}`)
    }
  })

  // The first-generation plugin stored these keys in the same row. They are
  // outside the v2 schema, so only the raw configuration editor can remove
  // them. HMR forbids config edits inside its own startup transaction, so the
  // edit is deferred until the next out-of-band request/event. A failed cleanup
  // stays harmless: the v2 runtime simply ignores unknown legacy fields.
  ctx.inject(['configEditor'], (editorCtx) => {
    const entry = ctx.fiber?.entry
    const configEditor = editorCtx?.configEditor
    const rawConfig = entry?.options?.config
    if (entry === undefined || configEditor === undefined
      || rawConfig === null || typeof rawConfig !== 'object') return
    const legacyFields = LEGACY_CONFIG_FIELDS.filter((field) => Object.hasOwn(rawConfig, field))
    if (legacyFields.length === 0) return
    cleanupLegacyFields = () => configEditor.edit(entry, (current) => {
      const next = { ...current }
      for (const field of legacyFields) delete next[field]
      return next
    })
    maybeCleanupLegacy()
  })

  ctx.inject(['connection'], (connectionCtx) => {
    try {
      connectionCtx.connection.fetch.register({
        path: '/api/approval-sound.sounds',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async () => {
          maybeCleanupLegacy()
          return Response.json({ sounds: discoverWindowsSounds(), defaults: DEFAULTS })
        },
      })
      connectionCtx.connection.fetch.register({
        path: '/api/approval-sound.page',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            maybeCleanupLegacy()
            const body = await request.json().catch(() => null)
            if (body === null || typeof body !== 'object' || typeof body.workPage !== 'boolean') {
              return Response.json({ ok: false, error: 'bad-request' }, { status: 400 })
            }
            if (body.workPage !== workPageActive) {
              workPageActive = body.workPage
              writeWorkPageState()
            }
            return Response.json({ ok: true })
          } catch (error) {
            ctx.logger?.warn?.(`[approval-sound] Could not handle a work-page report: ${error?.message ?? error}`)
            return Response.json({ ok: false, error: 'internal' }, { status: 500 })
          }
        },
      })
      connectionCtx.connection.fetch.register({
        path: '/api/approval-sound.command',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            maybeCleanupLegacy()
            const body = await request.json().catch(() => null)
            if (body === null || typeof body !== 'object') {
              return Response.json({ ok: false, error: 'bad-request' }, { status: 400 })
            }
            if (body.type === 'preview') {
              if (typeof body.kind !== 'string' || !Object.hasOwn(SOUND_FIELDS, body.kind)) {
                return Response.json({ ok: false, error: 'unknown-kind' }, { status: 400 })
              }
              const accepted = playChoice(body.kind, typeof body.windowsSound === 'string' ? body.windowsSound : '')
              if (!accepted) {
                return Response.json({ ok: false, error: 'sound-unavailable' }, { status: 400 })
              }
              return Response.json({ ok: true })
            }
            if (body.type === 'prompt') {
              if (body.kind !== 'approval' && body.kind !== 'question') {
                return Response.json({ ok: false, error: 'unknown-kind' }, { status: 400 })
              }
              const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
              const key = typeof body.key === 'string' ? body.key : ''
              const dedupeKey = sessionId !== '' && key !== ''
                ? `${sessionId}\u001f${body.kind}\u001f${key}`
                : undefined
              if (dedupeKey !== undefined && isDuplicatePrompt(dedupeKey)) {
                return Response.json({ ok: true, accepted: false, duplicate: true })
              }
              const accepted = triggerSound(body.kind, dedupeKey)
              if (dedupeKey !== undefined && accepted) rememberPrompt(dedupeKey)
              return Response.json({ ok: true, accepted, duplicate: false })
            }
            return Response.json({ ok: false, error: 'unknown-command' }, { status: 400 })
          } catch (error) {
            ctx.logger?.warn?.(`[approval-sound] Could not handle a client command: ${error?.message ?? error}`)
            return Response.json({ ok: false, error: 'internal' }, { status: 500 })
          }
        },
      })
    } catch (error) {
      warnOnce('transport', `[approval-sound] Could not register the Web routes: ${error?.message ?? error}`)
    }
  })
}
