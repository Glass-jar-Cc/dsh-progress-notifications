import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')
const CATALOG = ['Windows Notify System Generic.wav', 'Windows Unlock.wav', 'Windows Ringout.wav', 'tada.wav', 'chord.wav']
const DEFAULTS = {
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
}
const SNAPSHOT_VALUE = {
  ...DEFAULTS,
  approvalStrongReminder: false,
  questionStrongReminder: false,
  doneSoundEnabled: false,
  quietHoursStart: '21:30',
  quietHoursEnd: '07:15',
  approvalReminderDurationSeconds: 45,
  questionReminderDurationSeconds: 60,
  doneReminderDurationSeconds: 90,
  workerIdleSeconds: 240,
}
const CONFIG_FIELDS = [
  'enabled',
  'onlyWhenUnfocused',
  'quietHoursEnabled',
  'quietHoursStart',
  'quietHoursEnd',
  'approvalSoundEnabled',
  'approvalWindowsSound',
  'approvalStrongReminder',
  'approvalReminderDurationSeconds',
  'questionSoundEnabled',
  'questionWindowsSound',
  'questionStrongReminder',
  'questionReminderDurationSeconds',
  'doneSoundEnabled',
  'doneWindowsSound',
  'doneStrongReminder',
  'doneReminderDurationSeconds',
  'workerIdleSeconds',
]
const EXISTING_KEYS = [
  'language', 'summary', 'sectionLabel', 'settingsHeading', 'intro', 'scopeSummary', 'rulesTitle', 'ringRule',
  'loading', 'unavailable', 'readOnly', 'approval', 'approvalHint', 'question', 'questionHint', 'done', 'doneHint',
  'preview', 'previewing', 'previewingNamed', 'previewNamed', 'previewFailed', 'previewQueued', 'reminder',
  'reminderSettings', 'reminderHint', 'reminderDuration', 'reminderDurationHint', 'saving', 'saved', 'saveFailed',
  'invalidDuration', 'restoreDefaults', 'strongReminderFor', 'commonSounds', 'otherSounds', 'catalogUnavailable',
  'soundMissing', 'notifications', 'notificationsIntro', 'pendingActions', 'pendingApproval', 'pendingQuestion',
  'pendingPlanReview', 'unreadCompletion', 'noNotifications', 'openSession',
]
const REQUIRED_V2_KEYS = [
  'enabled', 'enabledHint', 'onlyWhenUnfocused', 'onlyWhenUnfocusedHint', 'quietHours', 'quietHoursStart',
  'quietHoursEnd', 'quietHoursHint', 'soundEnabled', 'soundEnabledFor', 'approvalDuration', 'approvalDurationHint',
  'questionDuration', 'questionDurationHint', 'doneDuration', 'doneDurationHint', 'searchSounds', 'searchSoundsFor',
  'noMatchingSounds', 'markAllRead', 'markingRead',
  'markReadFailed', 'markedRead', 'activityNow', 'activityMinutes', 'activityHours', 'activityDays', 'allWorkspaces',
  'ungroupedWorkspace', 'workspaceFilter', 'badgeLabel', 'noNotificationsInFilter',
]

let idCounter = 0
function depsChanged(previous, next) {
  if (previous === undefined || next === undefined) return true
  if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return true
  for (let index = 0; index < previous.length; index += 1) {
    if (!Object.is(previous[index], next[index])) return true
  }
  return false
}

/**
 * Minimal hooks-capable test renderer. Components are plain functions; render()
 * executes one component, persists hook cells per component function, and runs
 * its effects after the render. State setters mutate the cells; tests call
 * rerender() to render the component again.
 */
function createReact() {
  const stores = new Map()
  const allStores = new Set()
  let current = null
  let effectQueue = []

  function getStore(fn) {
    let store = stores.get(fn)
    if (store === undefined) {
      store = { hooks: [] }
      stores.set(fn, store)
      allStores.add(store)
    }
    return store
  }

  function render(element) {
    assert.ok(element && typeof element === 'object' && typeof element.type === 'function', 'render() expects a function component element')
    effectQueue = []
    current = { store: getStore(element.type), index: 0 }
    let output
    try {
      output = element.type(element.props)
    } finally {
      current = null
    }
    const queued = effectQueue
    effectQueue = []
    for (const job of queued) job()
    return output
  }

  function dispose() {
    for (const store of allStores) {
      for (const cell of store.hooks) {
        if (cell && cell.kind === 'effect' && typeof cell.cleanup === 'function') {
          try { cell.cleanup() } catch {}
          cell.cleanup = undefined
        }
      }
    }
  }

  return {
    createElement(type, props, ...children) {
      const flat = []
      const append = (item) => {
        if (Array.isArray(item)) for (const child of item) append(child)
        else if (item !== null && item !== undefined && item !== false) flat.push(item)
      }
      for (const child of children) append(child)
      return { type, key: props && props.key, props: props || {}, children: flat }
    },
    useState(initial) {
      const store = current.store
      const index = current.index++
      let cell = store.hooks[index]
      if (cell === undefined) {
        const state = { kind: 'state', value: typeof initial === 'function' ? initial() : initial, set: null }
        state.set = (next) => {
          const value = typeof next === 'function' ? next(state.value) : next
          if (!Object.is(value, state.value)) state.value = value
        }
        store.hooks[index] = state
        cell = state
      }
      return [cell.value, cell.set]
    },
    useMemo(fn, deps) {
      const store = current.store
      const index = current.index++
      const existing = store.hooks[index]
      if (existing !== undefined && deps !== undefined && !depsChanged(existing.deps, deps)) return existing.value
      const value = fn()
      store.hooks[index] = { kind: 'memo', value, deps }
      return value
    },
    useRef(initial) {
      const store = current.store
      const index = current.index++
      if (store.hooks[index] === undefined) store.hooks[index] = { kind: 'ref', current: initial }
      return store.hooks[index]
    },
    useId() {
      const store = current.store
      const index = current.index++
      if (store.hooks[index] === undefined) store.hooks[index] = { kind: 'id', value: `test-id-${++idCounter}` }
      return store.hooks[index].value
    },
    useEffect(effect, deps) {
      const store = current.store
      const index = current.index++
      const existing = store.hooks[index]
      if (existing !== undefined && !depsChanged(existing.deps, deps)) return
      effectQueue.push(() => {
        if (existing !== undefined && typeof existing.cleanup === 'function') {
          try { existing.cleanup() } catch {}
        }
        const cleanup = effect()
        store.hooks[index] = { kind: 'effect', deps, cleanup }
      })
    },
    useLayoutEffect(effect, deps) {
      return this.useEffect(effect, deps)
    },
    render,
    dispose,
  }
}

function createHarness({
  pending: initialPending = new Map(),
  locale = 'zh',
  snapshotValue = SNAPSHOT_VALUE,
  snapshotStatus = 'ready',
  writable = true,
  command,
  onMark,
} = {}) {
  const react = createReact()
  let spec
  const fetches = []
  const pageFetches = []
  const browserWindow = {
    __ModuleLoader__: { load(value) { spec = value } },
    async fetch(url, init) {
      if (url === '/api/approval-sound.sounds') {
        return { ok: true, status: 200, json: async () => ({ sounds: CATALOG, defaults: DEFAULTS }) }
      }
      if (url === '/api/approval-sound.command') {
        const body = JSON.parse(init.body)
        fetches.push({ url, body })
        const response = typeof command === 'function' ? command(body) : { status: 200, body: { ok: true } }
        if (response && response.networkError) throw new Error('network unavailable')
        const status = response && response.status !== undefined ? response.status : 200
        const payload = response && response.body !== undefined ? response.body : { ok: true }
        return { ok: status >= 200 && status < 300, status, json: async () => payload }
      }
      if (url === '/api/approval-sound.page') {
        const body = JSON.parse(init.body)
        pageFetches.push(body)
        return { ok: true, status: 200, json: async () => ({ ok: true }) }
      }
      throw new Error(`unexpected fetch ${url}`)
    },
  }
  new Function('window', source)(browserWindow)
  assert.ok(spec && typeof spec.factory === 'function')
  const plugin = spec.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected require ${name}`)
  })
  const dictionaries = {}
  let activeLocale = locale
  const registrations = []
  const mutations = []
  const opened = []
  const marks = []
  let pending = new Map(initialPending)
  const pendingListeners = new Set()
  const pendingInteractions = {
    getSnapshot: () => pending,
    subscribe(listener) {
      pendingListeners.add(listener)
      return () => { pendingListeners.delete(listener) }
    },
  }
  let activePanelId = null
  const panelListeners = new Set()
  const layout = {
    panelInfo: {
      getSnapshot: () => ({ activePanelId }),
      subscribe(listener) {
        panelListeners.add(listener)
        return () => { panelListeners.delete(listener) }
      },
    },
  }
  const form = {
    getSnapshot: () => ({
      status: snapshotStatus,
      writable,
      value: snapshotValue,
    }),
    subscribe: () => () => {},
    async mutate(ops) {
      mutations.push(ops)
      return true
    },
  }
  const effectDisposers = []
  const scope = {
    configForms: {
      get(id) {
        assert.equal(id, 'approval-sound')
        return form
      },
      whileServed(names, register) {
        assert.deepEqual(names, ['approval-sound'])
        return register(new Set(names))
      },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') effectDisposers.push(dispose)
      return dispose
    },
  }
  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') effectDisposers.push(dispose)
      return dispose
    },
    inject(names, callback) {
      if (names.includes('configForms')) callback(scope)
      if (names.includes('layout')) callback({ layout })
    },
    locale: {
      register(_namespace, entries) { Object.assign(dictionaries, entries); return () => {} },
      bind() {
        return (key, params) => {
          let text = dictionaries[activeLocale]?.[key] ?? key
          if (params) for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value))
          return text
        }
      },
    },
    uiSession: {
      pendingInteractions,
      sessionStatus: {
        async mark(id, unread) {
          marks.push({ id, unread })
          if (typeof onMark === 'function') await onMark(id, unread)
        },
      },
    },
    uiWorkspace: {
      openSession(id) { opened.push(id) },
    },
  }
  plugin.apply(ctx)
  const setPending = (map) => {
    pending = map
    for (const listener of pendingListeners) listener()
  }
  const registration = (name) => registrations.find((entry) => entry.options.name === name)
  return {
    plugin,
    ctx,
    react,
    registrations,
    registration,
    mutations,
    fetches,
    pageFetches,
    opened,
    marks,
    effectDisposers,
    dictionaries,
    setLocale(value) { activeLocale = value },
    setPending,
    setPanel(value) {
      activePanelId = value
      for (const listener of panelListeners) listener()
    },
    dispose() {
      react.dispose()
      for (const dispose of effectDisposers.splice(0)) {
        try { dispose() } catch {}
      }
    },
  }
}

function walk(node, visit) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  if (Array.isArray(node.children)) for (const child of node.children) walk(child, visit)
}

function texts(node) {
  const out = []
  const collectText = (item) => {
    if (typeof item === 'string' || typeof item === 'number') {
      out.push(String(item))
      return
    }
    if (Array.isArray(item)) {
      for (const child of item) collectText(child)
      return
    }
    if (item && typeof item === 'object' && Array.isArray(item.children)) {
      for (const child of item.children) collectText(child)
    }
  }
  collectText(node)
  return out
}

function collect(root, predicate) {
  const out = []
  walk(root, (node) => { if (predicate(node)) out.push(node) })
  return out
}

function hasClass(node, name) {
  return typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(name)
}

function byClass(root, className) {
  return collect(root, (node) => hasClass(node, className))
}

function switchByLabel(tree, label) {
  const matches = collect(tree, (node) => node.type === 'input' && node.props.role === 'switch' && node.props['aria-label'] === label)
  assert.equal(matches.length, 1, `expected one switch labelled ${label}`)
  return matches[0]
}

function controlForLabel(tree, labelText) {
  const labels = collect(tree, (node) => node.type === 'label' && typeof node.props.htmlFor === 'string' && texts(node).join('') === labelText)
  assert.equal(labels.length, 1, `expected one label ${labelText}`)
  const controls = collect(tree, (node) => node.props && node.props.id === labels[0].props.htmlFor)
  assert.equal(controls.length, 1, `expected one control for label ${labelText}`)
  return controls[0]
}

function optionValues(select) {
  return collect(select, (node) => node.type === 'option').map((node) => node.props.value)
}

function buttonByClassAndText(tree, className, label) {
  const matches = collect(tree, (node) => node.type === 'button' && hasClass(node, className) && texts(node).join(' ') === label)
  assert.equal(matches.length, 1, `expected one ${className} button labelled ${label}`)
  return matches[0]
}

function notificationProps(harness, fixture, now) {
  return {
    view: 'page',
    now,
    useSessionStatus: (selector) => selector(fixture.statuses),
    useSessions: (selector) => selector(fixture.sessions),
    useWorkspaces: (selector) => selector(fixture.workspaces),
    t: harness.ctx.locale.bind('approvalSound'),
  }
}

function fixtureWith(now) {
  const MINUTE = 60 * 1000
  const HOUR = 60 * MINUTE
  const DAY = 24 * HOUR
  const sessions = {
    ids: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'],
    byId: {
      s1: { id: 's1', displayTitle: 'Alpha', origin: 'main', updatedAt: now - 5 * HOUR },
      s2: { id: 's2', displayTitle: 'Bravo', origin: 'main', updatedAt: now - 2 * HOUR },
      s3: { id: 's3', displayTitle: 'Charlie', origin: 'main', updatedAt: now - 20 * 1000 },
      s4: { id: 's4', displayTitle: 'Delta', origin: 'main', updatedAt: now - 10 * MINUTE },
      s5: { id: 's5', displayTitle: 'Echo', origin: 'main', updatedAt: now - 3 * DAY },
      s6: { id: 's6', displayTitle: 'Foxtrot', origin: 'main', updatedAt: now - HOUR },
      s7: { id: 's7', displayTitle: 'Golf', origin: 'main', updatedAt: now - 20 * MINUTE },
      s8: { id: 's8', displayTitle: 'Archived', origin: 'main', updatedAt: now - MINUTE },
      s9: { id: 's9', displayTitle: 'Child', origin: 'subagent', updatedAt: now - MINUTE },
      s10: { id: 's10', displayTitle: 'Blank', origin: 'main', blank: true, updatedAt: now - MINUTE },
      s11: { id: 's11', displayTitle: 'Quiet', origin: 'main', updatedAt: now - MINUTE },
    },
  }
  const statuses = new Map([
    ['s1', { pendingInteraction: { kind: 'approval' }, completionUnread: false }],
    ['s2', { pendingInteraction: { kind: 'approval' }, completionUnread: false }],
    ['s3', { pendingInteraction: { kind: 'question' }, completionUnread: false }],
    ['s4', { pendingInteraction: undefined, completionUnread: true }],
    ['s5', { pendingInteraction: undefined, completionUnread: true }],
    ['s6', { pendingInteraction: { kind: 'plan-review' }, completionUnread: false }],
    ['s7', { pendingInteraction: undefined, completionUnread: true }],
    ['s8', { pendingInteraction: { kind: 'approval' }, completionUnread: true }],
    ['s9', { pendingInteraction: { kind: 'approval' }, completionUnread: true }],
    ['s10', { pendingInteraction: { kind: 'question' }, completionUnread: true }],
  ])
  const workspaces = {
    items: [
      { workspaceId: 'w1', title: 'Work', path: 'D:\\work', sessionIds: ['s1', 's4'] },
      { workspaceId: 'w2', title: 'Home', path: 'D:\\home', sessionIds: ['s2', 's3', 's6', 's7'] },
      { workspaceId: 'w3', title: 'Empty', path: 'D:\\empty', sessionIds: [] },
    ],
    archivedSessionIds: ['s8'],
  }
  return { statuses, sessions, workspaces }
}

function mountSettings(harness) {
  const section = harness.registration('settings.section')
  assert.ok(section, 'settings.section registration missing')
  const settingsElement = harness.react.render({ type: section.component, props: { view: 'page', close() {} } })
  let tree = harness.react.render(settingsElement)
  return {
    get tree() { return tree },
    rerender() {
      tree = harness.react.render(settingsElement)
      return tree
    },
  }
}

async function settleSettings(harness, view) {
  await frame()
  await frame()
  view.rerender()
  return view.tree
}

function mountNotifications(harness, props) {
  const main = harness.registration('main')
  assert.ok(main, 'main registration missing')
  const centerElement = harness.react.render({ type: main.component, props })
  let tree = harness.react.render(centerElement)
  return {
    get tree() { return tree },
    rerender() {
      tree = harness.react.render(centerElement)
      return tree
    },
  }
}

function badgeProps(harness, fixture) {
  return {
    wide: true,
    active: false,
    useSessionStatus: (selector) => selector(fixture.statuses),
    useSessions: (selector) => selector(fixture.sessions),
    useWorkspaces: (selector) => selector(fixture.workspaces),
  }
}

function renderBadge(harness, fixture) {
  const trailing = harness.registration('sidebar.panellist.trailing')
  assert.ok(trailing, 'sidebar.panellist.trailing registration missing')
  return harness.react.render({ type: trailing.component, props: badgeProps(harness, fixture) })
}

const frame = () => new Promise((resolve) => setImmediate(resolve))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('client registers settings, notifications, badge, and complete en/zh dictionaries', (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  for (const service of ['slots', 'locale', 'uiSession', 'uiSession.sessionStatus', 'uiWorkspace']) {
    assert.ok(harness.plugin.inject.includes(service), `missing injected service ${service}`)
  }
  const section = harness.registration('settings.section')
  assert.ok(section)
  assert.equal(section.options.id, 'approval-sound')
  assert.equal(section.options.order, -5)
  assert.equal(section.options.label(), '进度通知设置')
  harness.setLocale('en')
  assert.equal(section.options.label(), 'Progress notification settings')
  harness.setLocale('zh')

  const main = harness.registration('main')
  assert.ok(main)
  assert.equal(main.options.key, 'progress-notifications')
  const panellist = harness.registration('sidebar.panellist')
  assert.ok(panellist)
  assert.equal(panellist.options.id, 'progress-notifications')
  assert.equal(panellist.options.label(), '通知')
  harness.setLocale('en')
  assert.equal(panellist.options.label(), 'Notifications')
  harness.setLocale('zh')

  const trailing = harness.registration('sidebar.panellist.trailing')
  assert.ok(trailing, 'the numeric sidebar badge must use the sidebar.panellist.trailing slot')
  assert.equal(trailing.options.id, 'progress-notifications')
  assert.equal(typeof trailing.component, 'function')
  assert.equal(harness.registration('plugins.bundle.config').options.key, 'dsh-progress-notifications')
  assert.ok(harness.registration('settings.section.icon'))

  const en = harness.dictionaries.en
  const zh = harness.dictionaries.zh
  assert.ok(en && zh)
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'en and zh must define the same keys')
  for (const key of [...EXISTING_KEYS, ...REQUIRED_V2_KEYS]) {
    assert.equal(typeof en[key], 'string', `en.${key} missing`)
    assert.equal(typeof zh[key], 'string', `zh.${key} missing`)
    assert.ok(en[key].length > 0 && zh[key].length > 0)
  }
  const usedKeys = new Set([...source.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)].map((match) => match[1]))
  assert.ok(usedKeys.size > 40)
  for (const key of usedKeys) {
    assert.ok(key in en, `t('${key}') has no en string`)
    assert.ok(key in zh, `t('${key}') has no zh string`)
  }
})

test('every initially visible pending interaction is reported on startup, then newly appearing ones once', async () => {
  const initial = new Map([
    ['s0', { kind: 'approval', key: 'a-initial', callId: 'call-0', sessionId: 's0' }],
    ['s2', { kind: 'plan-review', key: 'plan:call-2', callId: 'call-2', sessionId: 's2' }],
  ])
  const harness = createHarness({ pending: initial })
  await frame()
  await frame()
  assert.equal(harness.fetches.length, 2, 'startup reports every visible pending prompt, including plan reviews')
  assert.deepEqual(harness.fetches.map((entry) => entry.url), ['/api/approval-sound.command', '/api/approval-sound.command'])
  assert.deepEqual(harness.fetches[0].body, { type: 'prompt', kind: 'approval', sessionId: 's0', key: 'call:call-0' })
  assert.deepEqual(harness.fetches[1].body, { type: 'prompt', kind: 'question', sessionId: 's2', key: 'call:call-2' })

  harness.setPending(new Map(initial))
  await frame()
  assert.equal(harness.fetches.length, 2, 'the same pending interactions are reported only once')

  const withS1 = new Map([
    ...initial,
    ['s1', { kind: 'question', key: 'q:session:s1:call-1', callId: 'call-1', sessionId: 's1' }],
  ])
  harness.setPending(withS1)
  await frame()
  await frame()
  assert.equal(harness.fetches.length, 3)
  assert.deepEqual(harness.fetches[2].body, {
    type: 'prompt', kind: 'question', sessionId: 's1', key: 'call:call-1',
  })

  const withS3 = new Map([...withS1, ['s3', { kind: 'approval', key: 'a-new', callId: 'call-3', sessionId: 's3' }]])
  harness.setPending(withS3)
  await frame()
  await frame()
  assert.equal(harness.fetches.length, 4)
  assert.deepEqual(harness.fetches[3].body, { type: 'prompt', kind: 'approval', sessionId: 's3', key: 'call:call-3' })

  harness.setPending(withS1)
  await frame()
  assert.equal(harness.fetches.length, 4, 'a removed prompt is not reported again while it stays gone')
  harness.setPending(withS3)
  await frame()
  await frame()
  assert.equal(harness.fetches.length, 5, 'a prompt that appears again is reported; Host dedupe suppresses repeats')
  assert.deepEqual(harness.fetches[4].body, { type: 'prompt', kind: 'approval', sessionId: 's3', key: 'call:call-3' })
})

test('approval identity prefers the stable callId and read-only review cards are ignored', async () => {
  const first = createHarness({
    pending: new Map([
      ['s0', { kind: 'approval', key: 'approval:1', callId: 'call-A', sessionId: 's0' }],
      ['s1', { kind: 'question', key: 'question:s1:review', callId: 'review', sessionId: 's1', review: [] }],
    ]),
  })
  try {
    await frame()
    await frame()
    assert.equal(first.fetches.length, 1, 'the review card must not be reported as a pending prompt')
    assert.deepEqual(first.fetches[0].body, {
      type: 'prompt', kind: 'approval', sessionId: 's0', key: 'call:call-A',
    })
  } finally {
    first.dispose()
  }

  const second = createHarness({
    pending: new Map([
      ['s0', { kind: 'approval', key: 'approval:1', callId: 'call-B', sessionId: 's0' }],
    ]),
  })
  try {
    await frame()
    await frame()
    assert.equal(second.fetches.length, 1)
    assert.equal(second.fetches[0].body.key, 'call:call-B',
      'a recycled page-local approval:1 must not collide with a different tool call')
  } finally {
    second.dispose()
  }
})

test('a failed prompt report is retried until acknowledged', async (t) => {
  let failed = true
  const harness = createHarness({
    pending: new Map([['s0', { kind: 'approval', key: 'approval:1', callId: 'call-retry', sessionId: 's0' }]]),
    command: (body) => body.type === 'prompt' && failed
      ? { networkError: true }
      : { status: 200, body: { ok: true } },
  })
  t.after(() => harness.dispose())
  await frame()
  await frame()
  assert.equal(harness.fetches.length, 1)
  failed = false
  await wait(1350)
  await frame()
  assert.equal(harness.fetches.length, 2, 'the pending prompt must be re-reported after a failed delivery')
  assert.equal(harness.fetches[1].body.key, 'call:call-retry')
})

test('work-page state follows the selected main panel', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  await frame()
  assert.deepEqual(harness.pageFetches.at(-1), { workPage: true }, 'the conversation is the work page')
  harness.setPanel('plugins')
  await frame()
  assert.deepEqual(harness.pageFetches.at(-1), { workPage: false }, 'the plugins panel is not the work page')
  harness.setPanel('progress-notifications')
  await frame()
  assert.deepEqual(harness.pageFetches.at(-1), { workPage: false }, 'the notifications panel is not the work page')
  harness.setPanel(null)
  await frame()
  assert.deepEqual(harness.pageFetches.at(-1), { workPage: true }, 'returning to the conversation restores the work page')
})

test('settings render global switches, quiet hours, per-sound controls, search, preview and restore defaults', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  const tree = await settleSettings(harness, view)

  const selects = collect(tree, (node) => node.type === 'select')
  const switches = collect(tree, (node) => node.type === 'input' && node.props.role === 'switch')
  const searchInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'search')
  const numberInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'number')
  const timeInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'time')
  const buttons = collect(tree, (node) => node.type === 'button')
  assert.equal(selects.length, 3)
  assert.equal(switches.length, 9, 'three global switches, three sound switches and three strong reminders')
  assert.equal(searchInputs.length, 3)
  assert.equal(numberInputs.length, 3, 'one per-category duration input, no global duration')
  assert.equal(timeInputs.length, 2)
  assert.equal(buttons.filter((button) => hasClass(button, 'asnd-preview')).length, 3)
  assert.equal(buttons.filter((button) => hasClass(button, 'asnd-stop')).length, 0, 'the stop button is removed')
  assert.equal(buttons.filter((button) => hasClass(button, 'asnd-reset')).length, 1)
  assert.equal(buttons.some((button) => texts(button).includes('保存')), false, 'the old Save button must stay removed')

  assert.deepEqual(switches.map((input) => input.props['aria-label']), [
    '启用自动提示音',
    '仅在 DSH 不在前台时提醒',
    '安静时段',
    '启用审批提示音',
    '审批提示音的强提醒',
    '启用提问提示音',
    '提问提示音的强提醒',
    '启用完成提示音',
    '完成提示音的强提醒',
  ])
  const checkedByLabel = (label) => switchByLabel(tree, label).props.checked
  assert.equal(checkedByLabel('启用自动提示音'), true)
  assert.equal(checkedByLabel('仅在 DSH 不在前台时提醒'), false)
  assert.equal(checkedByLabel('安静时段'), false)
  assert.equal(checkedByLabel('启用审批提示音'), true)
  assert.equal(checkedByLabel('启用提问提示音'), true)
  assert.equal(checkedByLabel('启用完成提示音'), false)
  assert.equal(checkedByLabel('审批提示音的强提醒'), false)
  assert.equal(checkedByLabel('提问提示音的强提醒'), false)
  assert.equal(checkedByLabel('完成提示音的强提醒'), false)
  for (const label of ['启用自动提示音', '仅在 DSH 不在前台时提醒', '安静时段', '启用审批提示音', '审批提示音的强提醒',
    '启用提问提示音', '提问提示音的强提醒', '启用完成提示音']) {
    assert.equal(switchByLabel(tree, label).props.disabled, false, `${label} should be editable`)
  }
  assert.equal(switchByLabel(tree, '完成提示音的强提醒').props.disabled, true,
    'a disabled category disables its strong reminder switch')

  assert.equal(selects.every((select) => Boolean(select.props['aria-describedby'])), true)
  assert.deepEqual(selects.map((select) => select.props.value), ['Windows Unlock.wav', 'Windows Ringout.wav', 'tada.wav'])
  assert.deepEqual(timeInputs.map((input) => input.props.value), ['21:30', '07:15'])
  assert.equal(timeInputs.every((input) => input.props.disabled === true), true,
    'quiet-hour times are disabled until quiet hours are enabled')
  assert.deepEqual(numberInputs.map((input) => input.props.value), ['45', '60', '90'])
  assert.deepEqual(numberInputs.map((input) => input.props.disabled), [false, false, true],
    'a category duration follows its sound-enabled switch')
  for (const input of numberInputs) {
    assert.equal(input.props.min, 10)
    assert.equal(input.props.max, 600)
    assert.equal(input.props.step, 1)
  }

  assert.equal(searchInputs.every((input) => input.props.placeholder === '搜索本地提示音'), true)
  assert.equal(searchInputs.every((input) => input.props.value === ''), true)
  assert.deepEqual(searchInputs.map((input) => input.props['aria-label']), [
    '搜索审批提示音',
    '搜索提问提示音',
    '搜索完成提示音',
  ])

  const cards = byClass(tree, 'asnd-sound-card')
  assert.equal(cards.length, 3)
  for (const card of cards) {
    assert.equal(collect(card, (node) => node.type === 'select').length, 1)
    assert.equal(collect(card, (node) => node.type === 'input' && node.props.role === 'switch').length, 2)
    assert.equal(collect(card, (node) => node.type === 'input' && node.props.type === 'number').length, 1)
    assert.equal(collect(card, (node) => node.type === 'input' && node.props.type === 'search').length, 1)
    assert.equal(collect(card, (node) => node.type === 'button' && hasClass(node, 'asnd-preview')).length, 1)
    const kindHint = collect(card, (node) => node.type === 'p' && hasClass(node, 'asnd-kind-hint'))
    assert.equal(kindHint.length, 1, 'each card has a fixed-height category hint so the controls align')
  }

  const treeText = texts(tree).join(' | ')
  for (const label of [
    '启用自动提示音', '仅在 DSH 不在前台时提醒', '安静时段', '安静时段开始', '安静时段结束',
    '审批强提醒持续时长（秒）', '提问强提醒持续时长（秒）', '完成强提醒持续时长（秒）',
    '恢复默认', '响铃规则',
  ]) {
    assert.ok(treeText.includes(label), `settings text missing ${label}`)
  }
  const ruleText = texts(byClass(tree, 'asnd-rules')[0]).join(' ')
  assert.ok(ruleText.includes('安静时段'), 'the ringing rules must describe the new automatic-sound switches')
  assert.ok(ruleText.includes('试听'), 'the ringing rules must describe previews')

  assert.equal(controlForLabel(tree, '审批强提醒持续时长（秒）').props.id.endsWith('-duration'), true)
  assert.equal(controlForLabel(tree, '安静时段开始').props.type, 'time')
  assert.equal(controlForLabel(tree, '安静时段结束').props.type, 'time')
  assert.equal(controlForLabel(tree, '审批提示音').props.value, 'Windows Unlock.wav')

  const reset = buttons.find((button) => hasClass(button, 'asnd-reset'))
  assert.equal(reset.props.disabled, false, 'restore defaults becomes available once the catalog defaults load')
  const preview = buttons.find((button) => hasClass(button, 'asnd-preview'))
  assert.equal(preview.props['aria-label'], '试听审批提示音')

  const previewBefore = harness.fetches.length
  await preview.props.onClick()
  await frame()
  assert.equal(harness.mutations.length, 0, 'preview never writes configuration')
  assert.equal(harness.fetches.length, previewBefore + 1)
  assert.deepEqual(harness.fetches.at(-1).body, { type: 'preview', kind: 'approval', windowsSound: 'Windows Unlock.wav' })
  view.rerender()
  assert.ok(texts(byClass(view.tree, 'asnd-sound-card')[0]).join(' ').includes('已加入试听队列。'),
    'preview queued feedback is shown inside the affected sound card')
})

test('settings auto-save sends only the changed field for each control', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  await settleSettings(harness, view)
  const expectLastOps = (ops) => {
    assert.equal(harness.mutations.length >= 1, true)
    assert.deepEqual(harness.mutations.at(-1), ops)
  }
  const step = async (mutate) => {
    mutate(view.tree)
    await frame()
    view.rerender()
  }

  await step((tree) => switchByLabel(tree, '启用自动提示音').props.onChange({ target: { checked: false } }))
  expectLastOps([{ op: 'set', path: ['enabled'], value: false }])
  assert.equal(harness.mutations.length, 1)

  await step((tree) => switchByLabel(tree, '仅在 DSH 不在前台时提醒').props.onChange({ target: { checked: true } }))
  expectLastOps([{ op: 'set', path: ['onlyWhenUnfocused'], value: true }])
  assert.equal(harness.mutations.length, 2)

  await step((tree) => switchByLabel(tree, '安静时段').props.onChange({ target: { checked: true } }))
  expectLastOps([{ op: 'set', path: ['quietHoursEnabled'], value: true }])
  assert.equal(harness.mutations.length, 3)

  await step((tree) => controlForLabel(tree, '安静时段开始').props.onChange({ target: { value: '23:15' } }))
  expectLastOps([{ op: 'set', path: ['quietHoursStart'], value: '23:15' }])
  assert.equal(harness.mutations.length, 4)

  await step((tree) => controlForLabel(tree, '安静时段结束').props.onChange({ target: { value: '06:45' } }))
  expectLastOps([{ op: 'set', path: ['quietHoursEnd'], value: '06:45' }])
  assert.equal(harness.mutations.length, 5)

  await step((tree) => controlForLabel(tree, '审批提示音').props.onChange({ target: { value: 'Windows Ringout.wav' } }))
  expectLastOps([{ op: 'set', path: ['approvalWindowsSound'], value: 'Windows Ringout.wav' }])
  assert.equal(harness.mutations.length, 6)

  await step((tree) => switchByLabel(tree, '审批提示音的强提醒').props.onChange({ target: { checked: true } }))
  expectLastOps([{ op: 'set', path: ['approvalStrongReminder'], value: true }])
  assert.equal(harness.mutations.length, 7)

  await step((tree) => switchByLabel(tree, '启用完成提示音').props.onChange({ target: { checked: true } }))
  expectLastOps([{ op: 'set', path: ['doneSoundEnabled'], value: true }])
  assert.equal(harness.mutations.length, 8)

  await step((tree) => controlForLabel(tree, '完成提示音').props.onChange({ target: { value: 'chord.wav' } }))
  expectLastOps([{ op: 'set', path: ['doneWindowsSound'], value: 'chord.wav' }])
  assert.equal(harness.mutations.length, 9)

  await step((tree) => switchByLabel(tree, '启用审批提示音').props.onChange({ target: { checked: false } }))
  expectLastOps([{ op: 'set', path: ['approvalSoundEnabled'], value: false }])
  assert.equal(harness.mutations.length, 10)

  for (const mutation of harness.mutations) {
    assert.equal(mutation.length, 1, 'each immediate auto-save carries exactly one field op')
    assert.equal(mutation[0].op, 'set')
  }
  assert.equal(harness.mutations.some((ops) => ops.some((op) => op.path[0] === 'reminderDurationSeconds')), false, 'the retired global duration field must never be written')
})

test('per-category duration edits are validated and debounced independently before saving', async (t) => {
  const harness = createHarness({ snapshotValue: { ...SNAPSHOT_VALUE, doneSoundEnabled: true } })
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  await settleSettings(harness, view)
  const durations = (tree) => collect(tree, (node) => node.type === 'input' && node.props.type === 'number')

  durations(view.tree)[0].props.onChange({ target: { value: '100' } })
  durations(view.tree)[1].props.onChange({ target: { value: '120' } })
  durations(view.tree)[0].props.onChange({ target: { value: '110' } })
  await frame()
  assert.equal(harness.mutations.length, 0, 'half-typed durations do not save immediately')
  await wait(430)
  assert.equal(harness.mutations.length, 2, 'only the two latest per-field timers fire')
  const flattened = harness.mutations.flat()
  assert.equal(flattened.every((op) => op.op === 'set' && op.path.length === 1), true)
  const byPath = Object.fromEntries(flattened.map((op) => [op.path[0], op.value]))
  assert.deepEqual(byPath, { approvalReminderDurationSeconds: 110, questionReminderDurationSeconds: 120 })
  assert.equal(flattened.length, 2, 'each debounced save carries only its own duration field')
  assert.equal(flattened.some((op) => op.value === 100), false, 'a superseded intermediate duration is not saved')

  view.rerender()
  durations(view.tree)[2].props.onChange({ target: { value: '5' } })
  view.rerender()
  assert.equal(durations(view.tree)[2].props['aria-invalid'], true)
  assert.ok(texts(view.tree).join(' ').includes('请输入 10–600 之间的整数秒数。'))
  await wait(430)
  assert.equal(harness.mutations.length, 2, 'an invalid duration never saves')

  durations(view.tree)[2].props.onChange({ target: { value: '601' } })
  view.rerender()
  assert.equal(durations(view.tree)[2].props['aria-invalid'], true)
  await wait(430)
  assert.equal(harness.mutations.length, 2)

  durations(view.tree)[2].props.onChange({ target: { value: '300' } })
  view.rerender()
  assert.equal(durations(view.tree)[2].props['aria-invalid'], undefined)
  await wait(430)
  assert.equal(harness.mutations.length, 3)
  assert.deepEqual(harness.mutations.at(-1), [{ op: 'set', path: ['doneReminderDurationSeconds'], value: 300 }])
})

test('a valid debounced duration is flushed when the settings view closes early', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  await settleSettings(harness, view)
  const duration = collect(view.tree, (node) => node.type === 'input' && node.props.type === 'number')[0]
  duration.props.onChange({ target: { value: '180' } })
  await frame()
  assert.equal(harness.mutations.length, 0, 'the debounce has not fired yet')
  harness.react.dispose()
  await frame()
  assert.deepEqual(harness.mutations, [[{ op: 'set', path: ['approvalReminderDurationSeconds'], value: 180 }]],
    'closing the settings view must flush a valid pending duration')
})

test('restore defaults writes every config field and resets the draft', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  await settleSettings(harness, view)
  const reset = byClass(view.tree, 'asnd-reset')[0]
  assert.equal(reset.props.disabled, false)
  reset.props.onClick()
  await frame()
  const ops = harness.mutations.at(-1)
  assert.ok(ops, 'restore defaults must call mutate')
  assert.equal(ops.length, CONFIG_FIELDS.length, 'restore writes every config field, including host-only workerIdleSeconds')
  assert.equal(ops.every((op) => op.op === 'set' && op.path.length === 1), true)
  assert.deepEqual(ops.map((op) => op.path[0]).sort(), [...CONFIG_FIELDS].sort())
  const byField = Object.fromEntries(ops.map((op) => [op.path[0], op.value]))
  for (const [field, value] of Object.entries(DEFAULTS)) {
    assert.deepEqual(byField[field], value, `restored value for ${field}`)
  }
  assert.equal(typeof byField.approvalReminderDurationSeconds, 'number')
  assert.equal(typeof byField.questionReminderDurationSeconds, 'number')
  assert.equal(typeof byField.doneReminderDurationSeconds, 'number')
  assert.equal(typeof byField.workerIdleSeconds, 'number')
  assert.equal(byField.enabled, true)
  assert.equal(byField.quietHoursStart, '22:00')
  assert.equal(byField.quietHoursEnd, '08:00')

  view.rerender()
  assert.deepEqual(collect(view.tree, (node) => node.type === 'input' && node.props.type === 'number').map((input) => input.props.value), ['60', '60', '60'])
  assert.deepEqual(collect(view.tree, (node) => node.type === 'input' && node.props.type === 'time').map((input) => input.props.value), ['22:00', '08:00'])
  assert.equal(switchByLabel(view.tree, '启用完成提示音').props.checked, true)
  assert.equal(switchByLabel(view.tree, '审批提示音的强提醒').props.checked, true)
  assert.equal(switchByLabel(view.tree, '完成提示音的强提醒').props.checked, false)
  assert.equal(controlForLabel(view.tree, '审批提示音').props.value, 'Windows Unlock.wav')
})

test('read-only settings disable mutation controls but keep preview working', async (t) => {
  const harness = createHarness({ writable: false })
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  const tree = await settleSettings(harness, view)

  assert.ok(texts(tree).join(' ').includes('当前配置为只读，无法保存设置；仍可试听。'))
  const switches = collect(tree, (node) => node.type === 'input' && node.props.role === 'switch')
  const selects = collect(tree, (node) => node.type === 'select')
  const numberInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'number')
  const timeInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'time')
  const searchInputs = collect(tree, (node) => node.type === 'input' && node.props.type === 'search')
  assert.equal(switches.every((input) => input.props.disabled === true), true)
  assert.equal(selects.every((input) => input.props.disabled === true), true)
  assert.equal(numberInputs.every((input) => input.props.disabled === true), true)
  assert.equal(timeInputs.every((input) => input.props.disabled === true), true)
  assert.equal(searchInputs.every((input) => input.props.disabled === true), true, 'sound search cannot change a disabled select')
  const previews = byClass(tree, 'asnd-preview')
  assert.equal(previews.every((button) => button.props.disabled === false), true, 'previews work in read-only profiles')
  assert.equal(byClass(tree, 'asnd-reset')[0].props.disabled, true)

  await previews[0].props.onClick()
  await frame()
  view.rerender()
  assert.deepEqual(harness.fetches.at(-1).body, { type: 'preview', kind: 'approval', windowsSound: 'Windows Unlock.wav' })
  assert.ok(texts(view.tree).join(' ').includes('试听已加入队列，当前声音播完后会播放。'))
  assert.equal(harness.mutations.length, 0, 'preview must not try to write a read-only profile')
})

test('per-card sound search filters by filename and localized label while keeping the selection', async (t) => {
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  await settleSettings(harness, view)
  const searches = (tree) => collect(tree, (node) => node.type === 'input' && node.props.type === 'search')
  const selects = (tree) => collect(tree, (node) => node.type === 'select')
  const typeSearch = (index, value) => {
    searches(view.tree)[index].props.onChange({ target: { value } })
    view.rerender()
  }
  const FULL = ['Windows Unlock.wav', 'Windows Ringout.wav', 'Windows Notify System Generic.wav', 'tada.wav', 'chord.wav']
  assert.deepEqual(optionValues(selects(view.tree)[0]), FULL)

  typeSearch(0, '响铃')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav', 'Windows Ringout.wav'], 'localized label match keeps the current selection')
  assert.deepEqual(optionValues(selects(view.tree)[1]), FULL, 'search is per card and leaves other cards untouched')
  assert.equal(harness.mutations.length, 0, 'search is local and never saves')

  typeSearch(0, 'ring')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav', 'Windows Ringout.wav'], 'filename matching is case-insensitive')

  typeSearch(0, 'zzzz')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav'], 'the selected option always remains available')
  assert.ok(texts(view.tree).join(' ').includes('没有匹配的声音，已保留当前选择。'))
  assert.ok(optionValues(selects(view.tree)[2]).includes('tada.wav'), 'other card select is still rendered and unfiltered')

  typeSearch(0, '解锁')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav'])
  assert.equal(texts(view.tree).join(' ').includes('没有匹配的声音，已保留当前选择。'), false)

  typeSearch(0, '')
  assert.deepEqual(optionValues(selects(view.tree)[0]), FULL)

  harness.setLocale('en')
  view.rerender()
  assert.equal(searches(view.tree)[0].props.placeholder, 'Search local sounds')
  assert.equal(searches(view.tree)[0].props['aria-label'], 'Search Approval sound')
  typeSearch(0, 'notification')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav', 'Windows Notify System Generic.wav'], 'English localized labels are searchable too')
  typeSearch(0, '响铃')
  assert.deepEqual(optionValues(selects(view.tree)[0]), ['Windows Unlock.wav', 'Windows Ringout.wav'],
    'search matches both localized labels regardless of the active interface language')
})

test('notification center filters by workspace and sorts groups and items by recent activity', async (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountNotifications(harness, notificationProps(harness, fixture, now))
  const tree = view.tree

  const filterSelect = byClass(tree, 'pnot-select')[0]
  assert.deepEqual(optionValues(filterSelect), ['all', 'workspace:w1', 'workspace:w2', 'workspace:w3', 'ungrouped'])
  assert.deepEqual(collect(filterSelect, (node) => node.type === 'option').map((node) => texts(node).join('')), ['全部工作区', 'Work', 'Home', 'Empty', '未分组'])
  assert.equal(filterSelect.props['aria-label'], '按工作区筛选')

  const groupTitles = (root) => byClass(root, 'pnot-group-title').map((node) => texts(node).join(''))
  assert.deepEqual(groupTitles(tree), ['待回答 · 1', '已完成未读 · 3', '待计划评审 · 1', '待审批 · 2'], 'groups are ordered by their most recent session activity')
  const itemTexts = (root) => byClass(root, 'pnot-item').map((node) => texts(node).join(' '))
  assert.deepEqual(itemTexts(tree), [
    'Charlie 刚刚活跃 打开',
    'Delta 10 分钟前活跃 打开',
    'Golf 20 分钟前活跃 打开',
    'Echo 3 天前活跃 打开',
    'Foxtrot 1 小时前活跃 打开',
    'Bravo 2 小时前活跃 打开',
    'Alpha 5 小时前活跃 打开',
  ], 'items inside each group are newest first, with a localized activity line')
  assert.equal(texts(tree).join(' ').includes('Archived'), false, 'archived sessions are hidden')
  assert.equal(texts(tree).join(' ').includes('Child'), false, 'subagent sessions are hidden')
  assert.equal(texts(tree).join(' ').includes('Blank'), false, 'blank sessions are hidden')
  assert.equal(byClass(tree, 'pnot-chip').map((node) => texts(node).join(' ')).join(' | '), '待处理 4 | 已完成未读 3')

  const charlie = byClass(tree, 'pnot-item').find((node) => texts(node).join(' ').includes('Charlie'))
  charlie.props.onClick()
  assert.deepEqual(harness.opened, ['s3'])

  filterSelect.props.onChange({ target: { value: 'workspace:w2' } })
  view.rerender()
  assert.deepEqual(groupTitles(view.tree), ['待回答 · 1', '已完成未读 · 1', '待计划评审 · 1', '待审批 · 1'])
  assert.deepEqual(itemTexts(view.tree), [
    'Charlie 刚刚活跃 打开',
    'Golf 20 分钟前活跃 打开',
    'Foxtrot 1 小时前活跃 打开',
    'Bravo 2 小时前活跃 打开',
  ])
  assert.equal(byClass(view.tree, 'pnot-chip').map((node) => texts(node).join(' ')).join(' | '), '待处理 3 | 已完成未读 1')

  byClass(view.tree, 'pnot-select')[0].props.onChange({ target: { value: 'ungrouped' } })
  view.rerender()
  assert.deepEqual(groupTitles(view.tree), ['已完成未读 · 1'])
  assert.deepEqual(itemTexts(view.tree), ['Echo 3 天前活跃 打开'])

  byClass(view.tree, 'pnot-select')[0].props.onChange({ target: { value: 'workspace:w3' } })
  view.rerender()
  assert.equal(byClass(view.tree, 'pnot-item').length, 0)
  assert.ok(texts(view.tree).join(' ').includes('该工作区内没有待处理或未读的通知。'))
  assert.equal(byClass(view.tree, 'pnot-select').length, 1, 'the workspace filter stays available from an empty result')
  assert.equal(byClass(view.tree, 'pnot-empty').length, 1)

  byClass(view.tree, 'pnot-select')[0].props.onChange({ target: { value: 'all' } })
  view.rerender()
  assert.equal(byClass(view.tree, 'pnot-item').length, 7)
})

test('notification center mark-all-read calls the sessionStatus route and exposes no stop button', async (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountNotifications(harness, notificationProps(harness, fixture, now))
  assert.equal(byClass(view.tree, 'pnot-stop').length, 0, 'the stop button is removed from notifications')
  const mark = byClass(view.tree, 'pnot-mark-read')[0]
  assert.equal(mark.props.disabled, false)
  assert.equal(texts(mark).join(''), '全部标为已读')
  assert.equal(harness.marks.length, 0)

  byClass(view.tree, 'pnot-mark-read')[0].props.onClick()
  await frame()
  await frame()
  view.rerender()
  assert.deepEqual(harness.marks, [
    { id: 's4', unread: false },
    { id: 's7', unread: false },
    { id: 's5', unread: false },
  ], 'only unread completions are marked read, never pending approvals/questions/plan reviews, and every unread completion is included')
  assert.ok(texts(view.tree).join(' ').includes('已将 3 项未读完成标为已读。'))
  assert.equal(texts(byClass(view.tree, 'pnot-mark-read')[0]).join(''), '全部标为已读')

  byClass(view.tree, 'pnot-select')[0].props.onChange({ target: { value: 'workspace:w2' } })
  view.rerender()
  assert.equal(texts(byClass(view.tree, 'pnot-mark-read')[0]).join(''), '将当前 1 项未读完成标为已读',
    'a filtered view must name its narrower mark-read scope')
  byClass(view.tree, 'pnot-mark-read')[0].props.onClick()
  await frame()
  await frame()
  view.rerender()
  assert.deepEqual(harness.marks.slice(3), [{ id: 's7', unread: false }], 'mark all read targets the unread completions in the active workspace filter')
  assert.ok(texts(view.tree).join(' ').includes('已将当前筛选的 1 项未读完成标为已读。'))
})

test('mark all read shows busy feedback and reports failures', async (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const busyHarness = createHarness({ onMark: () => gate })
  t.after(() => busyHarness.dispose())
  const busyView = mountNotifications(busyHarness, notificationProps(busyHarness, fixture, now))
  byClass(busyView.tree, 'pnot-mark-read')[0].props.onClick()
  await frame()
  busyView.rerender()
  const busyButton = byClass(busyView.tree, 'pnot-mark-read')[0]
  assert.equal(texts(busyButton).join(''), '正在标为已读…')
  assert.equal(busyButton.props.disabled, true)
  assert.equal(busyButton.props['aria-busy'], true)
  assert.equal(busyHarness.marks.length, 3, 'all targets are attempted while the button is busy')
  release()
  await frame()
  await frame()
  busyView.rerender()
  assert.equal(texts(byClass(busyView.tree, 'pnot-mark-read')[0]).join(''), '全部标为已读')
  assert.ok(texts(busyView.tree).join(' ').includes('已将 3 项未读完成标为已读。'))

  const failHarness = createHarness({ onMark: (id) => id === 's7' ? Promise.reject(new Error('rejected')) : Promise.resolve() })
  t.after(() => failHarness.dispose())
  const failView = mountNotifications(failHarness, notificationProps(failHarness, fixture, now))
  byClass(failView.tree, 'pnot-mark-read')[0].props.onClick()
  await frame()
  await frame()
  failView.rerender()
  assert.deepEqual(failHarness.marks.map((entry) => entry.id), ['s4', 's7', 's5'], 'one failure does not stop the other marks')
  const errors = collect(failView.tree, (node) => node.type === 'p' && texts(node).join('') === '未能将未读完成通知标为已读，请重试。')
  assert.equal(errors.length, 1)
  assert.equal(errors[0].props.role, 'alert')
  assert.equal(texts(byClass(failView.tree, 'pnot-mark-read')[0]).join(''), '全部标为已读')
  assert.equal(byClass(failView.tree, 'pnot-mark-read')[0].props.disabled, false)
})

test('mark all read is disabled when there are no unread completions', async (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const statuses = new Map([...fixture.statuses].map(([id, status]) => [id, { ...status, completionUnread: false }]))
  const harness = createHarness()
  t.after(() => harness.dispose())
  const view = mountNotifications(harness, notificationProps(harness, { ...fixture, statuses }, now))
  const mark = byClass(view.tree, 'pnot-mark-read')[0]
  assert.equal(mark.props.disabled, true)
  mark.props.onClick()
  await frame()
  assert.equal(harness.marks.length, 0)
})

test('sidebar badge shows the numeric pending + unread total, localizes its label, and hides at zero', async (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const harness = createHarness()
  t.after(() => harness.dispose())
  const badge = renderBadge(harness, fixture)
  assert.ok(badge)
  assert.equal(badge.type, 'span')
  assert.equal(hasClass(badge, 'asnd-badge'), true)
  assert.deepEqual(texts(badge), ['7'], 'pending approvals/questions/plan reviews plus unread completions on visible sessions')
  assert.equal(badge.props['aria-label'], '7 项待处理或未读')
  assert.equal(badge.props.title, '7 项待处理或未读')
  assert.equal(badge.props.style.background, 'var(--dsw-alias-brand-primary)')
  assert.equal(badge.props.style.color, 'var(--dsw-alias-bg-layer-1)')

  const trailing = harness.registration('sidebar.panellist.trailing')
  const collapsed = harness.react.render({
    type: trailing.component,
    props: { ...badgeProps(harness, fixture), wide: false },
  })
  assert.equal(hasClass(collapsed, 'asnd-badge-dot'), true)
  assert.deepEqual(texts(collapsed), [], 'the collapsed rail shows a compact dot rather than a wide number pill')
  assert.equal(collapsed.props['aria-label'], '7 项待处理或未读')
  assert.equal(collapsed.props.style.width, '8px')

  const manyStatuses = new Map()
  const manySessions = { ids: [], byId: {} }
  for (let index = 0; index < 100; index += 1) {
    const id = `many-${index}`
    manySessions.ids.push(id)
    manySessions.byId[id] = { id, displayTitle: id, origin: 'main', updatedAt: now }
    manyStatuses.set(id, { pendingInteraction: { kind: 'approval' }, completionUnread: false })
  }
  const large = renderBadge(harness, {
    statuses: manyStatuses,
    sessions: manySessions,
    workspaces: { items: [], archivedSessionIds: [] },
  })
  assert.deepEqual(texts(large), ['99+'], 'three-digit totals are capped')

  harness.setLocale('en')
  const english = renderBadge(harness, fixture)
  assert.equal(english.props['aria-label'], '7 pending or unread')

  const empty = {
    statuses: new Map(),
    sessions: { ids: [], byId: {} },
    workspaces: { items: [], archivedSessionIds: [] },
  }
  assert.equal(renderBadge(harness, empty), null, 'the badge is hidden at zero')

  const onlyArchived = {
    statuses: fixture.statuses,
    sessions: { ids: ['s8', 's9', 's10'], byId: { s8: fixture.sessions.byId.s8, s9: fixture.sessions.byId.s9, s10: fixture.sessions.byId.s10 } },
    workspaces: fixture.workspaces,
  }
  assert.equal(renderBadge(harness, onlyArchived), null, 'archived, subagent and blank sessions never contribute to the badge')
})

test('read-only review cards are not counted as pending notifications or badge entries', (t) => {
  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const statuses = new Map(fixture.statuses)
  statuses.set('s1', {
    pendingInteraction: { kind: 'question', key: 'question:s1:review', callId: 'review', sessionId: 's1', review: [] },
    completionUnread: false,
  })
  const withReview = { ...fixture, statuses }
  const harness = createHarness()
  t.after(() => harness.dispose())

  const badge = renderBadge(harness, withReview)
  assert.deepEqual(texts(badge), ['6'], 'the review card must not add to the pending count')
  const view = mountNotifications(harness, notificationProps(harness, withReview, now))
  assert.deepEqual(byClass(view.tree, 'pnot-group-title').map((node) => texts(node).join('')),
    ['待回答 · 1', '已完成未读 · 3', '待计划评审 · 1', '待审批 · 1'])
  assert.equal(byClass(view.tree, 'pnot-item').map((node) => texts(node).join(' ')).some((text) => text.startsWith('Alpha ')), false,
    'the read-only review card must not appear as an actionable notification')
})

test('English interface exposes the new settings and notification copy', async (t) => {
  const harness = createHarness({ locale: 'en' })
  t.after(() => harness.dispose())
  const view = mountSettings(harness)
  const tree = await settleSettings(harness, view)
  const settingsText = texts(tree).join(' | ')
  for (const label of [
    'Enable automatic sounds', 'Only when DSH is in the background', 'Quiet hours', 'Quiet hours start', 'Quiet hours end',
    'Approval strong reminder duration (seconds)', 'Question strong reminder duration (seconds)', 'Completion strong reminder duration (seconds)',
    'Restore defaults',
  ]) {
    assert.ok(settingsText.includes(label), `English settings text missing ${label}`)
  }
  assert.equal(collect(tree, (node) => node.type === 'input' && node.props.type === 'search')[0].props.placeholder, 'Search local sounds')
  assert.deepEqual(collect(tree, (node) => node.type === 'input' && node.props.role === 'switch').map((input) => input.props['aria-label']), [
    'Enable automatic sounds',
    'Only when DSH is in the background',
    'Quiet hours',
    'Sound enabled for Approval sound',
    'Strong reminder for Approval sound',
    'Sound enabled for Question sound',
    'Strong reminder for Question sound',
    'Sound enabled for Completion sound',
    'Strong reminder for Completion sound',
  ])

  const now = 1_800_000_000_000
  const fixture = fixtureWith(now)
  const notifications = mountNotifications(harness, notificationProps(harness, fixture, now))
  const notificationText = texts(notifications.tree).join(' | ')
  for (const label of [
    'Filter by workspace', 'All workspaces', 'Mark all read',
    'Pending questions · 1', 'Unread completions · 3', 'Pending plan reviews · 1', 'Pending approvals · 2',
    'Active just now', 'Active 10 min ago', 'Active 20 min ago', 'Active 1 h ago', 'Active 2 h ago', 'Active 5 h ago', 'Active 3 d ago',
  ]) {
    assert.ok(notificationText.includes(label), `English notification text missing ${label}`)
  }
  assert.equal(texts(byClass(notifications.tree, 'pnot-item')[0]).join(' '), 'Charlie Active just now Open')
})
