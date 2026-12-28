import { expect, test } from 'claude-code/testing'
import { usageAt } from '../hooks/band/register'
import { maskText } from '../hooks/band/shield'
import { ALL_ON } from './all-on'

const NOW = new Date(2026, 10, 6, 10).getTime()
const pane = (requestId: string) => ({
  plugin: 'khangte-desk-mods', component: 'Pane', requestId, surface: 'desktop',
  props: { title: 'x', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
}) as const

/** `mem` is this window's state, `store` what every window shares. */
const wire = (on: any, state: Record<string, unknown>, saved: Record<string, unknown>) => {
  const mem = new Map<string, { value: unknown; version: number }>(Object.entries({ settings: ALL_ON, ...state }).map(([k, value]) => [k, { value, version: 1 }]))
  const store = new Map<string, unknown>(Object.entries({ 'mods-settings': ALL_ON, ...saved }))
  on('clock.now', () => ({ value: NOW }))
  on('state.get', (_: unknown, e: { key: string }) => ({ value: mem.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    const version = (mem.get(e.key)?.version ?? 0) + 1
    mem.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('store.get', (_: unknown, e: { key: string }) => ({ value: store.get(e.key) }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => (store.set(e.key, e.value), { value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  return store
}

test('two windows: one hours field keeps the other time another window set', async ($, on) => {
  const store = wire(on, { hours: { start: '09:00', end: '18:00' } }, { workhours: '08:00 18:00' })
  const ui = await $.ui.mount(pane('mods-settings'))
  await ui.input({ key: 'hours-end', text: '17:00' })
  expect(store.get('workhours')).toBe('08:00 17:00')
  await ui.unmount()
})

test('two windows: one minutes field, or /pomodoro with focus alone, keeps the rest another window set', async ($, on) => {
  const store = wire(on, { minutes: { focus: 25, rest: 5 } }, { 'pomo-minutes': '25 10' })
  const ui = await $.ui.mount(pane('today-tasks'))
  await ui.input({ key: 'pomo-focus', text: '40' })
  expect(store.get('pomo-minutes')).toBe('40 10')
  await ui.unmount()
  await $.command.run({ command: 'pomodoro', args: '50' })
  expect(store.get('pomo-minutes')).toBe('50 10')
})

test('two quick presses both land', async ($, on) => {
  const list = ['a', 'b'].map(id => ({ id, title: id, tag: '업무', day: '2026-11-06', done: false }))
  const store = wire(on, { tasks: list }, { tasks: list })
  const ui = await $.ui.mount(pane('today-tasks'))
  await Promise.all([ui.press({ key: 'done-a' }), ui.press({ key: 'done-b' })])
  expect((store.get('tasks') as { done: boolean }[]).map(t => t.done)).toEqual([true, true])
  await ui.unmount()
})

test('a limit whose window has reset reads as unknown, the other stays', () => {
  const at = (ms: number) => new Date(NOW + ms).toISOString()
  const u = usageAt({ session: 95, sessionReset: at(-1000), week: 40, weekReset: at(1000), context: 10 }, NOW)
  expect([u.session, u.sessionReset, u.week, u.context]).toEqual([undefined, undefined, 40, 10])
  expect(usageAt(null, NOW)).toEqual({})
})

test('clone addresses stay readable; a person called git is still masked', () => {
  for (const t of ['git clone git@github.com:khangte/x.git', 'ssh://git@github.com/khangte/x.git']) expect(maskText(t)).toBe(t)
  expect(maskText('git@example.com: 문의')).toBe('●●@가림: 문의')
  expect(maskText('legit@example.com')).toBe('●●@가림')
})
