import test from 'node:test'
import assert from 'node:assert/strict'
import cp from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

const pluginPath = new URL('../index.js', import.meta.url).href
const mediaDir = join(process.env.SystemRoot || 'C:\\Windows', 'Media')
const realSpawn = cp.spawn
const spawned = []

cp.spawn = function mockSpawn(command, args, options) {
  // Unit tests must never launch PowerShell or make noise. The mock worker
  // accepts task lines on stdin and lets each test emit JSON events on stdout.
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stdin = new EventEmitter()
  const record = { command, args, options, child, commands: [], killed: false, exited: false }
  child.stdin.write = (data, callback) => {
    record.commands.push(String(data))
    if (typeof callback === 'function') callback()
    return true
  }
  child.stdin.end = () => {}
  child.kill = () => { record.killed = true; return true }
  child.unref = () => {}
  child.record = record
  spawned.push(record)
  return child
}
syncBuiltinESMExports()

const plugin = await import(pluginPath)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test.after(() => {
  cp.spawn = realSpawn
})

test.beforeEach(() => {
  spawned.length = 0
})

function makeContext({ config = {}, agents, goals, goalDriverActive = false, fiberConfig } = {}) {
  const handlers = {}
  const effects = []
  const routes = {}
  const edits = []
  const warnings = []
  let loaderEntries = goalDriverActive
    ? [{ options: { id: 'goal-round-driver', name: '@deepseek-ai/dsh-goal-round-driver' }, disabled: false, fiber: { state: 2 } }]
    : []
  const context = {
    logger: {
      warn(message) { warnings.push(String(message)) },
      info() {},
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') effects.push(dispose)
      return dispose
    },
    on(name, handler) {
      (handlers[name] ??= []).push(handler)
      return () => {
        const list = handlers[name] ?? []
        const index = list.indexOf(handler)
        if (index >= 0) list.splice(index, 1)
      }
    },
    get(name) {
      if (name === 'agents') return agents
      if (name === 'goals') return goals
      return undefined
    },
    inject(services, callback) {
      if (services.includes('loader')) {
        callback({ loader: { entries: () => loaderEntries } })
      }
      if (services.includes('connection')) {
        callback({
          connection: {
            fetch: {
              register(route) {
                routes[route.path] = route
                return async () => { delete routes[route.path] }
              },
            },
          },
        })
      }
      if (services.includes('configEditor')) {
        callback({
          configEditor: {
            async edit(entry, change) {
              const next = change(entry.options.config, {})
              edits.push(next)
              entry.options.config = next
            },
          },
        })
      }
    },
  }
  const cfg = {
    enabled: true,
    onlyWhenUnfocused: false,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    approvalSoundEnabled: true,
    approvalWindowsSound: 'Windows Unlock.wav',
    approvalStrongReminder: false,
    approvalReminderDurationSeconds: 60,
    questionSoundEnabled: true,
    questionWindowsSound: 'Windows Ringout.wav',
    questionStrongReminder: false,
    questionReminderDurationSeconds: 60,
    doneSoundEnabled: true,
    doneWindowsSound: 'tada.wav',
    doneStrongReminder: false,
    doneReminderDurationSeconds: 60,
    workerIdleSeconds: 180,
    ...config,
  }
  context.fiber = { entry: { options: { config: fiberConfig ?? cfg } } }
  plugin.apply(context, cfg)
  const post = async (body) => {
    const route = routes['/api/approval-sound.command']
    assert.ok(route, 'command route should be registered')
    const response = await route.fetch({ json: async () => body })
    return { status: response.status, body: await response.json() }
  }
  return {
    cfg,
    context,
    routes,
    edits,
    handlers,
    warnings,
    post,
    volatile() {
      for (const handler of handlers['loader/volatile-update'] ?? []) handler()
    },
    prompt: async (kind) => post({ type: 'prompt', kind }),
    setGoalDriverActive(active) {
      loaderEntries = active
        ? [{ options: { id: 'goal-round-driver', name: '@deepseek-ai/dsh-goal-round-driver' }, disabled: false, fiber: { state: 2 } }]
        : []
    },
    dispose() {
      for (const dispose of effects.reverse()) {
        try { dispose() } catch {}
      }
    },
  }
}

function parseTask(record, raw) {
  const parts = raw.trimEnd().split('\t')
  assert.equal(parts[0], 'play')
  return {
    record,
    id: parts[1],
    mode: parts[2],
    file: Buffer.from(parts[3], 'base64').toString('utf8'),
    soundMs: Number(parts[4]),
    durationMs: Number(parts[5]),
    intervalMs: Number(parts[6]),
    parentPid: Number(parts[7]),
    exe: Buffer.from(parts[8], 'base64').toString('utf8'),
    title: Buffer.from(parts[9], 'base64').toString('utf8'),
    skipWhenFocused: parts[10] === '1',
    stateFile: parts[11] ? Buffer.from(parts[11], 'base64').toString('utf8') : undefined,
    raw,
  }
}

function tasks() {
  const out = []
  for (const record of spawned) {
    for (const raw of record.commands) out.push(parseTask(record, raw))
  }
  return out
}

function tasksSince(start) {
  return tasks().slice(start)
}

function emit(record, event, id) {
  assert.equal(record.killed, false, 'the worker should still be alive for this event')
  record.child.stdout.emit('data', Buffer.from(`${JSON.stringify({ event, id })}\n`))
}

function emitAny(record, event, id) {
  record.child.stdout.emit('data', Buffer.from(`${JSON.stringify({ event, id })}\n`))
}

function emitChunk(record, events) {
  const lines = events.map(([event, id]) => JSON.stringify({ event, id })).join('\n') + '\n'
  record.child.stdout.emit('data', Buffer.from(lines))
}

function emitFirst(task) {
  emit(task.record, 'first', task.id)
}

function finishTask(task) {
  emit(task.record, 'done', task.id)
}

function exitWorker(record, code = 0) {
  assert.equal(record.exited, false)
  record.exited = true
  record.child.emit('exit', code, null)
}

function assertOneShot(task, expectedName) {
  assert.equal(task.mode, 'once')
  assert.equal(task.file, join(mediaDir, expectedName))
}

function assertStrong(task, expectedName) {
  assert.equal(task.mode, 'strong')
  assert.equal(task.file, join(mediaDir, expectedName))
  assert.ok(task.soundMs > 0)
}

function complete(harness, session, event = { type: 'turn/end', data: { reason: { kind: 'completed' } } }) {
  for (const handler of harness.handlers['session/event'] ?? []) handler(session, event)
}

const mainSession = { id: 'sess-main', header: { origin: 'main', delegationDepth: 0 } }

test('Web routes expose the live Windows catalog, defaults, and reject invalid commands', async () => {
  const harness = makeContext()
  try {
    const route = harness.routes['/api/approval-sound.sounds']
    assert.ok(route, 'sound catalog route should be registered')
    const response = await route.fetch()
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.ok(Array.isArray(payload.sounds))
    assert.ok(payload.sounds.includes('Windows Unlock.wav'))
    assert.equal(payload.defaults.doneStrongReminder, false)
    assert.equal(payload.defaults.doneReminderDurationSeconds, 60)
    assert.equal(payload.defaults.enabled, true)
    assert.equal(payload.defaults.onlyWhenUnfocused, false)
    assert.equal(payload.defaults.quietHoursEnabled, false)
    assert.equal(payload.defaults.approvalSoundEnabled, true)
    assert.equal(payload.defaults.questionReminderDurationSeconds, 60)
    assert.equal(payload.defaults.approvalStrongReminder, true)

    assert.equal((await harness.post(null)).status, 400)
    assert.equal((await harness.post({ type: 'nope' })).status, 400)
    assert.equal((await harness.post({ type: 'prompt', kind: 'done' })).status, 400)
    assert.equal((await harness.post({ type: 'preview', kind: 'nope' })).status, 400)
    const missingSound = await harness.post({ type: 'preview', kind: 'done', windowsSound: 'definitely-not-a-real.wav' })
    assert.equal(missingSound.status, 400)
    assert.equal(missingSound.body.error, 'sound-unavailable')
    assert.equal((await harness.post({ type: 'preview', kind: 'done', windowsSound: 'Windows Notify.wav' })).status, 200)
    assert.equal(harness.handlers['approval/request'], undefined, 'user-facing prompt detection must come from the client')
    assert.equal(harness.handlers['user-questions/request'], undefined)
    const tasksAfterPreview = tasks()
    assert.equal(tasksAfterPreview.length, 1)
    assertOneShot(tasksAfterPreview[0], 'Windows Notify.wav')
  } finally {
    harness.dispose()
  }
})

test('repeated triggers of one kind are aggregated into one playback and reuse one warm worker', async () => {
  const harness = makeContext()
  try {
    await harness.prompt('approval')
    await harness.prompt('approval')
    await harness.prompt('approval')
    await wait(50)
    assert.equal(tasks().length, 0, 'a burst waits for its short collection window')
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1)
    assertOneShot(current[0], 'Windows Unlock.wav')
    assert.equal(spawned.length, 1, 'the first task starts a single worker')
    const firstRecord = current[0].record
    finishTask(current[0])
    await wait(20)
    assert.equal(tasks().length, 1)
    assert.equal(spawned.length, 1)

    await harness.prompt('question')
    await wait(380)
    current = tasks()
    assert.equal(current.length, 2)
    assertOneShot(current[1], 'Windows Ringout.wav')
    assert.equal(current[1].record, firstRecord, 'a naturally completed worker stays warm for the next task')
    finishTask(current[1])
  } finally {
    harness.dispose()
  }
})

test('pending actions take priority over a completion in the same burst and both action kinds sound in order', async () => {
  const harness = makeContext()
  try {
    complete(harness, mainSession)
    await wait(40)
    await harness.prompt('approval')
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1, 'a completion in a burst with an action is visual-only')
    assertOneShot(current[0], 'Windows Unlock.wav')
    finishTask(current[0])
    await wait(20)

    await harness.prompt('approval')
    await wait(40)
    await harness.prompt('question')
    await wait(380)
    current = tasks()
    assert.equal(current.length, 2)
    assertOneShot(current[1], 'Windows Unlock.wav')
    finishTask(current[1])
    await wait(20)
    current = tasks()
    assert.equal(current.length, 3)
    assertOneShot(current[2], 'Windows Ringout.wav')
    finishTask(current[2])
  } finally {
    harness.dispose()
  }
})

test('a completion-only burst plays the completion sound once', async () => {
  const harness = makeContext()
  const start = tasks().length
  try {
    complete(harness, mainSession)
    await wait(380)
    const current = tasksSince(start)
    assert.equal(current.length, 1)
    assertOneShot(current[0], 'tada.wav')
    finishTask(current[0])
  } finally {
    harness.dispose()
  }
})

test('a strong reminder completes its first playback before preempting the worker and starting the queued sound', async () => {
  const harness = makeContext({
    config: { approvalStrongReminder: true, questionStrongReminder: true },
  })
  try {
    await harness.prompt('approval')
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1)
    assertStrong(current[0], 'Windows Unlock.wav')
    assert.equal(current[0].durationMs, 60000)
    const firstRecord = current[0].record

    await harness.prompt('question')
    await wait(380)
    assert.equal(tasks().length, 1, 'a queued trigger must wait for the protected first playback')
    assert.equal(firstRecord.killed, false)

    emitFirst(current[0])
    assert.equal(firstRecord.killed, true, 'the queue preempts only after the first full playback')
    assert.equal(tasks().length, 1, 'the next sound starts only after the worker exits')

    exitWorker(firstRecord)
    await wait(20)
    current = tasks()
    assert.equal(current.length, 2)
    assertStrong(current[1], 'Windows Ringout.wav')
    assert.notEqual(current[1].record, firstRecord, 'a preempted worker is replaced for the queued sound')
    finishTask(current[1])
  } finally {
    harness.dispose()
  }
})

test('a queued task reads the latest sound and strong-reminder settings when playback starts', async () => {
  const harness = makeContext()
  try {
    await harness.prompt('approval')
    await wait(100)
    harness.cfg.approvalStrongReminder = true
    harness.cfg.approvalWindowsSound = 'Windows Notify.wav'
    await wait(330)
    const current = tasks()
    assert.equal(current.length, 1)
    assertStrong(current[0], 'Windows Notify.wav')
    finishTask(current[0])
  } finally {
    harness.dispose()
  }
})

test('a worker that does not exit after being stopped cannot stall the queue forever', async () => {
  const harness = makeContext({
    config: { approvalStrongReminder: true, questionStrongReminder: false },
  })
  try {
    await harness.prompt('approval')
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1)
    const firstRecord = current[0].record
    await harness.prompt('question')
    await wait(380)
    emitFirst(current[0])
    assert.equal(firstRecord.killed, true)
    assert.equal(tasks().length, 1)
    // The mock never emits exit. The bounded cleanup should still let the queue proceed.
    await wait(1600)
    current = tasks()
    assert.equal(current.length, 2, 'the queue should resume after the exit timeout')
    assertOneShot(current[1], 'Windows Ringout.wav')
    assert.notEqual(current[1].record, firstRecord)
    finishTask(current[1])
  } finally {
    harness.dispose()
  }
})

test('previews bypass the burst window and play an explicit choice', async () => {
  const harness = makeContext()
  try {
    const result = await harness.post({ type: 'preview', kind: 'done', windowsSound: 'Windows Notify.wav' })
    assert.equal(result.status, 200)
    assert.equal(result.body.ok, true)
    const current = tasks()
    assert.equal(current.length, 1)
    assertOneShot(current[0], 'Windows Notify.wav')
    finishTask(current[0])
  } finally {
    harness.dispose()
  }
})

test('completion filtering ignores subagents, other end reasons, queued work, and active goal rounds only while the round driver is active', async () => {
  const agent = { id: 'sess-main', inbox: { nextTurn: [], nextStep: [] } }
  let goal
  const harness = makeContext({
    agents: { get: (id) => id === agent.id ? agent : undefined },
    goals: { get: (candidate) => candidate === agent ? goal : undefined },
    goalDriverActive: true,
  })
  const start = tasks().length
  try {
    complete(harness, { id: 'sub', header: { origin: 'subagent', delegationDepth: 0 } })
    complete(harness, mainSession, { type: 'turn/end', data: { reason: { kind: 'aborted' } } })
    agent.inbox.nextTurn.push('queued work')
    complete(harness, mainSession)
    agent.inbox.nextTurn.length = 0
    goal = { phase: 'active', activation: 'armed', roundsStarted: 0, maxGoalRounds: 2 }
    complete(harness, mainSession)
    await wait(380)
    assert.equal(tasksSince(start).length, 0, 'none of the filtered completions should ring')

    // A goal can stay armed while its round driver is absent or unloaded; a
    // genuinely finished turn must still ring in that case.
    harness.setGoalDriverActive(false)
    goal = { phase: 'active', activation: 'armed', roundsStarted: 0, maxGoalRounds: 2 }
    complete(harness, mainSession)
    await wait(380)
    const current = tasksSince(start)
    assert.equal(current.length, 1)
    assertOneShot(current[0], 'tada.wav')
    finishTask(current[0])
  } finally {
    harness.dispose()
  }
})

test('a prompt reported by two clients is deduplicated by session, kind, and key', async () => {
  const harness = makeContext()
  try {
    const first = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(first.status, 200)
    assert.equal(first.body.accepted, true)
    assert.equal(first.body.duplicate, false)

    const second = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(second.status, 200)
    assert.equal(second.body.duplicate, true)
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1, 'the same pending prompt must ring only once across clients')
    finishTask(current[0])
    await wait(20)

    const next = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k2' })
    assert.equal(next.body.duplicate, false)
    await wait(380)
    current = tasks()
    assert.equal(current.length, 2, 'a new request key must be allowed to ring again')
    finishTask(current[1])
  } finally {
    harness.dispose()
  }
})

test('a suppressed prompt does not consume its dedupe key', async () => {
  const harness = makeContext({ config: { enabled: false } })
  try {
    const first = await harness.post({ type: 'prompt', kind: 'question', sessionId: 's1', key: 'k1' })
    assert.equal(first.body.accepted, false)
    assert.equal(first.body.duplicate, false)
    harness.cfg.enabled = true
    const second = await harness.post({ type: 'prompt', kind: 'question', sessionId: 's1', key: 'k1' })
    assert.equal(second.body.accepted, true)
    assert.equal(second.body.duplicate, false)
    await wait(380)
    assert.equal(tasks().length, 1)
    finishTask(tasks()[0])
  } finally {
    harness.dispose()
  }
})

test('master, category, and quiet-hours switches suppress automatic sounds while previews still play', async () => {
  const harness = makeContext()
  const start = tasks().length
  const clock = (minutes) => {
    const normalized = (minutes + 1440) % 1440
    return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`
  }
  try {
    harness.cfg.enabled = false
    complete(harness, mainSession)
    await wait(380)
    assert.equal(tasksSince(start).length, 0, 'the master switch must silence automatic playback')
    assert.equal((await harness.post({ type: 'preview', kind: 'done', windowsSound: 'Windows Notify.wav' })).status, 200)
    assert.equal(tasksSince(start).length, 1, 'previews remain available while automatic sounds are disabled')
    finishTask(tasks().at(-1))
    await wait(20)

    harness.cfg.enabled = true
    harness.cfg.doneSoundEnabled = false
    complete(harness, mainSession)
    await wait(380)
    assert.equal(tasksSince(start).length, 1, 'a disabled category must stay silent')

    harness.cfg.doneSoundEnabled = true
    const now = new Date()
    const current = now.getHours() * 60 + now.getMinutes()
    harness.cfg.quietHoursEnabled = true
    harness.cfg.quietHoursStart = clock(current - 60)
    harness.cfg.quietHoursEnd = clock(current + 60)
    complete(harness, mainSession)
    await wait(380)
    assert.equal(tasksSince(start).length, 1, 'the active quiet-hours window must stay silent')

    harness.cfg.quietHoursEnabled = false
    complete(harness, mainSession)
    await wait(380)
    assert.equal(tasksSince(start).length, 2)
    finishTask(tasks().at(-1))
  } finally {
    harness.dispose()
  }
})

test('per-category durations and the background-only flag are applied when playback starts', async () => {
  const harness = makeContext({
    config: {
      onlyWhenUnfocused: true,
      doneStrongReminder: true,
      doneReminderDurationSeconds: 120,
      questionStrongReminder: true,
      questionReminderDurationSeconds: 45,
    },
  })
  try {
    complete(harness, mainSession)
    await wait(380)
    let current = tasks()
    assert.equal(current.length, 1)
    assertStrong(current[0], 'tada.wav')
    assert.equal(current[0].durationMs, 120_000)
    assert.equal(current[0].skipWhenFocused, true)
    emitFirst(current[0])
    finishTask(current[0])
    await wait(20)

    await harness.prompt('question')
    await wait(380)
    current = tasks()
    assert.equal(current.length, 2)
    assertStrong(current[1], 'Windows Ringout.wav')
    assert.equal(current[1].durationMs, 45_000)
    assert.equal(current[1].skipWhenFocused, true)
    finishTask(current[1])
    await wait(20)

    await harness.post({ type: 'preview', kind: 'done', windowsSound: 'Windows Notify.wav' })
    current = tasks()
    assert.equal(current.length, 3)
    assertOneShot(current[2], 'Windows Notify.wav')
    assert.equal(current[2].skipWhenFocused, false, 'previews must play even while DSH is in front')
    finishTask(current[2])
  } finally {
    harness.dispose()
  }
})

test('a skipped worker event completes the active task and lets the queue proceed', async () => {
  const harness = makeContext()
  try {
    await harness.prompt('approval')
    await wait(380)
    const first = tasks()[0]
    await harness.prompt('question')
    await wait(380)
    assert.equal(tasks().length, 1)
    emit(first.record, 'skipped', first.id)
    assert.equal(tasks().length, 2)
    assertOneShot(tasks()[1], 'Windows Ringout.wav')
    finishTask(tasks()[1])
  } finally {
    harness.dispose()
  }
})

test('a warm worker exits after the idle window and a later sound spawns a fresh one', async () => {
  const harness = makeContext({ config: { workerIdleSeconds: 0.08 } })
  try {
    await harness.prompt('approval')
    await wait(380)
    const first = tasks()[0]
    assert.equal(spawned.length, 1)
    finishTask(first)
    await wait(160)
    assert.equal(first.record.killed, true, 'the idle worker should be recycled')

    await harness.prompt('question')
    await wait(380)
    assert.equal(tasks().length, 2)
    assert.equal(spawned.length, 2)
    assert.notEqual(tasks()[1].record, first.record)
    finishTask(tasks()[1])
  } finally {
    harness.dispose()
  }
})

test('a late done from a preempted worker does not consume the queued task', async () => {
  const harness = makeContext({
    config: { approvalStrongReminder: true, questionStrongReminder: false },
  })
  try {
    await harness.prompt('approval')
    await wait(380)
    const first = tasks()[0]
    assertStrong(first, 'Windows Unlock.wav')
    await harness.prompt('question')
    await wait(380)
    assert.equal(tasks().length, 1)
    assert.equal(first.record.killed, false)

    // The old worker can write first and done before exiting. Handling first
    // starts preemption; handling the stale done in the same chunk must not
    // start the queued task on the dying worker or lose it.
    emitChunk(first.record, [['first', first.id], ['done', first.id]])
    assert.equal(first.record.killed, true)
    await wait(20)
    assert.equal(tasks().length, 1, 'the queued sound must wait until the old worker exits')

    exitWorker(first.record)
    await wait(20)
    assert.equal(tasks().length, 2, 'the queued sound must start on a replacement worker')
    assert.equal(spawned.length, 2)
    assert.notEqual(tasks()[1].record, first.record)
    assert.equal(tasks()[1].record.killed, false)
    assertOneShot(tasks()[1], 'Windows Ringout.wav')
    finishTask(tasks()[1])
  } finally {
    harness.dispose()
  }
})

test('an accepted preview survives a volatile update that turns automatic sounds off', async () => {
  const harness = makeContext()
  try {
    assert.equal((await harness.post({ type: 'preview', kind: 'question', windowsSound: 'Windows Ringout.wav' })).status, 200)
    assert.equal((await harness.post({ type: 'preview', kind: 'done', windowsSound: 'Windows Notify.wav' })).status, 200)
    assert.equal(tasks().length, 1)

    harness.cfg.enabled = false
    harness.cfg.onlyWhenUnfocused = true
    harness.volatile()
    finishTask(tasks()[0])
    await wait(20)
    assert.equal(tasks().length, 2, 'the queued preview must not be cleared with automatic sounds')
    assertOneShot(tasks()[1], 'Windows Notify.wav')
    assert.equal(tasks()[1].skipWhenFocused, false)
    finishTask(tasks()[1])
  } finally {
    harness.dispose()
  }
})

test('a volatile update stops an active strong reminder after its first playback', async () => {
  const harness = makeContext({ config: { approvalStrongReminder: true } })
  try {
    await harness.prompt('approval')
    await wait(380)
    const active = tasks()[0]
    assertStrong(active, 'Windows Unlock.wav')
    emitFirst(active)
    harness.cfg.approvalStrongReminder = false
    harness.volatile()
    assert.equal(active.record.killed, true, 'disabling the reminder should preempt it after the first sound')
    await wait(20)
    assert.equal(tasks().length, 1)
    exitWorker(active.record)
    await wait(20)
    assert.equal(tasks().length, 1)
  } finally {
    harness.dispose()
  }
})

test('prompt keys are released when a burst is dropped by configuration', async () => {
  const harness = makeContext()
  try {
    const first = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(first.body.accepted, true)
    harness.cfg.enabled = false
    await wait(380)
    assert.equal(tasks().length, 0)

    harness.cfg.enabled = true
    const second = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(second.body.accepted, true)
    assert.equal(second.body.duplicate, false, 'a prompt dropped before playback must remain retryable')
    await wait(380)
    assert.equal(tasks().length, 1)
    finishTask(tasks()[0])
    await wait(20)
  } finally {
    harness.dispose()
  }
})

test('a prompt skipped because DSH is in front releases its dedupe key', async () => {
  const harness = makeContext({ config: { onlyWhenUnfocused: true } })
  try {
    const first = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(first.body.accepted, true)
    await wait(380)
    const skippedTask = tasks()[0]
    assert.equal(skippedTask.skipWhenFocused, true)
    emit(skippedTask.record, 'skipped', skippedTask.id)
    const second = await harness.post({ type: 'prompt', kind: 'approval', sessionId: 's1', key: 'k1' })
    assert.equal(second.body.accepted, true)
    assert.equal(second.body.duplicate, false)
    await wait(380)
    assert.equal(tasks().length, 2)
    finishTask(tasks()[1])
  } finally {
    harness.dispose()
  }
})

test('legacy raw configuration keys are removed once on startup', async () => {
  const harness = makeContext({
    fiberConfig: {
      enabled: true,
      approvalWindowsSound: 'Windows Unlock.wav',
      reminderDurationSeconds: 90,
      reminderEnabled: false,
      approvalSound: 'windows',
      questionWav: '',
      previewRequest: '{"serial":4}',
    },
  })
  try {
    await wait(20)
    assert.equal(harness.edits.length, 1)
    assert.deepEqual(harness.edits[0], {
      enabled: true,
      approvalWindowsSound: 'Windows Unlock.wav',
    })
  } finally {
    harness.dispose()
  }
})

test('work-page state is shared with the worker and removed on dispose', async () => {
  const harness = makeContext()
  let stateFile
  try {
    await harness.prompt('approval')
    await wait(380)
    const task = tasks()[0]
    stateFile = task.stateFile
    assert.ok(typeof stateFile === 'string' && stateFile.endsWith('.json'), 'the task carries a state-file path')
    assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), { workPageActive: false })

    const route = harness.routes['/api/approval-sound.page']
    assert.ok(route, 'the work-page route should be registered')
    const on = await route.fetch({ json: async () => ({ workPage: true }) })
    assert.equal(on.status, 200)
    assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), { workPageActive: true })
    const off = await route.fetch({ json: async () => ({ workPage: false }) })
    assert.equal(off.status, 200)
    assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), { workPageActive: false })
    const bad = await route.fetch({ json: async () => ({ workPage: 'yes' }) })
    assert.equal(bad.status, 400)
    finishTask(task)
  } finally {
    harness.dispose()
    if (stateFile !== undefined) {
      assert.equal(existsSync(stateFile), false, 'disposing the Host removes its work-page state file')
    }
  }
})
