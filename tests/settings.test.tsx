import { expect, test } from 'claude-code/testing'
import { iconless } from '../hooks/panes'

import { BANDS, DEFAULT_SETTINGS, normalize, shift, toggle, visible } from '../hooks/band/layout'
import { ALL_ON } from './all-on'

const PANE = {
  plugin: 'khangte-desk-mods', component: 'Pane', requestId: 'mods-settings',
  props: { title: '⚙ 모즈 설정', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const
const BAND = {
  plugin: 'khangte-desk-mods', component: 'AbovePrompt', requestId: 'above',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 } },
} as const
const NOW = new Date(2026, 10, 5, 12, 0, 0).getTime()
const DEFAULT_ORDER = ['leave', 'todo', 'usage', 'sys', 'plan', 'chips']

test('layout: usage and computer on by default, one column, saved order kept, bad or old values fall back, new ids join at the end', () => {
  expect(Object.keys(DEFAULT_SETTINGS.enabled).filter(id => DEFAULT_SETTINGS.enabled[id])).toEqual(['usage', 'sys'])
  expect(DEFAULT_SETTINGS.order).toEqual(DEFAULT_ORDER)
  expect(Object.keys(DEFAULT_SETTINGS.enabled)).toEqual([...DEFAULT_ORDER, 'spinner', 'shield', 'tasks', 'control'])

  const saved = normalize({ version: 4, enabled: { sys: false, leave: 'no', dog: false }, order: ['chips', 'chips', 'nope', 7, 'dog', 'sys'] })
  expect(saved.enabled.sys).toBe(false)
  expect(saved.enabled.leave).toBe(false) // not a boolean: the default
  expect('dog' in saved.enabled).toBe(false) // the retired dog band is forgotten
  // duplicates and unknown ids dropped; a band the file never had (a new mod) joins beside its registry neighbour
  expect(saved.order).toEqual(['leave', 'todo', 'usage', 'chips', 'sys', 'plan'])
  // a band the saved order lacks joins below its registry neighbour; the rest keeps its order
  expect(normalize({ version: 4, order: ['chips', 'leave', 'usage', 'sys', 'plan'] }).order)
    .toEqual(['chips', 'leave', 'todo', 'usage', 'sys', 'plan'])
  // an order saved while 모자이크 was a band row: the new default order, its switch kept
  const v3 = normalize({ version: 3, enabled: { shield: false }, order: ['todo', 'leave', 'usage', 'sys', 'shield', 'chips', 'plan'] })
  expect(v3.order).toEqual(DEFAULT_ORDER)
  expect(v3.enabled.shield).toBe(false)
  expect(normalize(null)).toEqual(DEFAULT_SETTINGS)

  // the 3x3 layout saved before: its cells give way to the default order, its switches stay
  const old = normalize({ version: 2, enabled: { sys: false }, cell: { chips: 0, dog: 3 } })
  expect(old.order).toEqual(DEFAULT_ORDER)
  expect(old.enabled.sys).toBe(false)
  expect(BANDS.length).toBe(6)
})

test('layout: shift moves one place, stays put at the ends; visible skips switched-off bands', () => {
  expect(shift(DEFAULT_SETTINGS, 'todo', -1).order.slice(0, 2)).toEqual(['todo', 'leave'])
  expect(shift(DEFAULT_SETTINGS, 'leave', -1)).toBe(DEFAULT_SETTINGS) // already on top
  expect(shift(DEFAULT_SETTINGS, 'chips', 1)).toBe(DEFAULT_SETTINGS) // already at the bottom
  expect(shift(DEFAULT_SETTINGS, 'usage', 1).order).toEqual(['leave', 'todo', 'sys', 'usage', 'plan', 'chips'])
  expect(visible(toggle(ALL_ON, 'sys'))).toEqual(['leave', 'todo', 'usage', 'plan', 'chips'])
})

/** An in-memory $.state and $.store for a test. */
const wire = (on: any, seed: Record<string, unknown> = {}, shown?: unknown) => {
  const mem = new Map<string, { value: unknown; version: number }>(shown ? [['settings', { value: shown, version: 1 }]] : [])
  const kept = new Map<string, unknown>(Object.entries(seed))
  on('clock.now', () => ({ value: NOW }))
  on('state.get', (_: unknown, e: { key: string }) => ({ value: mem.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    const version = (mem.get(e.key)?.version ?? 0) + 1
    mem.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('store.get', (_: unknown, e: { key: string }) => ({ value: kept.get(e.key) }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => (kept.set(e.key, e.value), { value: undefined }))
  return { mem, kept }
}

for (const surface of ['desktop', 'terminal'] as const) {
  const ic = (t: string) => (surface === 'terminal' ? iconless(t) : t) // the terminal drops label icons
  test(`panel: switches and ▲▼ apply at once and are saved; no reset button (${surface})`, async ($, on) => {
    const { kept } = wire(on, { 'mods-settings': ALL_ON }, ALL_ON)
    const saved = () => kept.get('mods-settings') as { enabled: Record<string, boolean>; order: string[] }
    // the host redraws on every state write; a fresh mount stands for that redraw here
    const panel = () => $.ui.mount({ ...PANE, surface })

    let ui = await panel()
    expect(await ui.findAll({ type: 'Button', text: /^● 켜짐$/ })).toHaveLength(10) // six bands, 모자이크, the spinner, the tasks pane and the control centre (no memo switch)
    expect(await ui.find({ key: 'cell-0' })).toBeUndefined() // no 3x3 board any more
    const names = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    expect(names.some(t => t.endsWith(ic('⚡ 원터치 요청 버튼')))).toBe(true) // the names match the panes and buttons
    expect(names).toContain(ic('🗓 오늘 할 일 버튼'))
    expect(names).toContain(ic('🎛 Claude 도구 버튼'))
    // two groups: what a switch does is in its heading
    const at = (t: string) => names.indexOf(t)
    expect(at(ic('🎨 색상'))).toBeLessThan(at(ic('⏰ 근무 시간'))) // 색상, then 근무 시간, then 원터치, above 기능
    expect(at(ic('⏰ 근무 시간'))).toBeLessThan(at(ic('⚡ 원터치 요청 버튼')))
    expect(at(ic('⚡ 원터치 요청 버튼'))).toBeLessThan(at('기능'))
    expect(at('기능')).toBeLessThan(at(ic('💬 동기부여 스피너')))
    expect(at(ic('💬 동기부여 스피너'))).toBeLessThan(at('버튼 줄'))
    expect(at('버튼 줄')).toBeLessThan(at(ic('🙈 모자이크 (이메일·전화번호) 버튼'))) // 모자이크 switches from its button: ⚙ only shows it
    expect(at(ic('🙈 모자이크 (이메일·전화번호) 버튼'))).toBeLessThan(at(ic('🗓 오늘 할 일 버튼')))
    expect(names).not.toContain('그 밖의 모드')
    expect(names.some(t => /다음 할 일 버튼 \(|오늘의 작업 \(/.test(t))).toBe(false)
    await ui.press({ key: 'sw-sys' })
    expect(saved().enabled.sys).toBe(false)
    await ui.unmount()

    ui = await panel()
    await ui.press({ key: 'up-chips' })
    expect(saved().order).toEqual(['leave', 'todo', 'usage', 'sys', 'chips', 'plan'])
    await ui.unmount()

    ui = await panel()
    await ui.press({ key: 'down-leave' })
    expect(saved().order.slice(0, 3)).toEqual(['todo', 'leave', 'usage'])
    await ui.press({ key: 'sw-spinner' })
    expect(saved().enabled.spinner).toBe(false)
    await ui.unmount()

    ui = await panel()
    expect((await ui.find({ type: 'Text', text: /^1\./ }))?.text).toBe(`1. ${ic('☑ 오늘 할 일 게이지')}`) // 🏃 moved down a place; no (/todo), and the icon only off the terminal
    expect(await ui.find({ key: 'reset' })).toBeUndefined() // 처음 배치로 되돌리기 is gone
    expect((await ui.findAll({ type: 'Button' })).map(b => b.text)).not.toContain('처음 배치로 되돌리기')
    await ui.unmount()
  })

  test(`bar: one column in the saved order, a switched-off band gone, ⚙ beside the last (${surface})`, async ($, on) => {
    wire(on, { 'mods-settings': { version: 4, enabled: { ...ALL_ON.enabled, sys: false }, order: ['chips', 'leave', 'usage', 'sys'] } })
    on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
    on('command.register', () => ({ value: { command: 'x' } }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
    on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
    on('fs.exists', () => ({ value: true }))
    on('fs.read', () => ({ value: '- [ ] a\n- [x] b' }))
    await $.session.start({ cwd: '/', surface, isInteractive: true }) // loads the saved settings

    const ui = await $.ui.mount({ ...BAND, surface })
    const all = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    const at = (re: RegExp) => all.findIndex(t => re.test(t))
    expect(at(/CPU/)).toBe(-1) // the computer row is off
    expect(at(/다음 할 일/)).toBeLessThan(at(/퇴근/))
    expect(at(/퇴근/)).toBeLessThan(at(/SESSION/))
    const buttons = (await ui.findAll({ type: 'Button' })).map(b => b.key)
    expect(buttons).not.toContain('toggle-spinner') // the spinner switches in ⚙ only
    expect(buttons.at(-4)).toBe('toggle-shield') // the bottom row: 모자이크 switch…
    expect(buttons.at(-3)).toBe('open-tasks') // …📋 오늘의 작업
    expect(buttons.at(-2)).toBe('open-control') // …🎛 제어센터
    expect(buttons).not.toContain('open-memo') // the 📝 메모 button is gone
    expect(buttons.at(-1)).toBe('open-settings') // …and ⚙, bottom right
    await ui.unmount()
  })
}

test('two windows: a switch here keeps the colour another window chose since this one started', async ($, on) => {
  const { kept } = wire(on, { 'mods-settings': ALL_ON }, ALL_ON)
  await $.ui.mount({ ...PANE, surface: 'desktop' }).then(ui => ui.unmount()) // this window has drawn its settings
  kept.set('mods-settings', { ...ALL_ON, scheme: 'light' }) // another window picked 밝게
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'sw-spinner' })
  await ui.unmount()
  const saved = kept.get('mods-settings') as { scheme: string; enabled: Record<string, boolean> }
  expect(saved.scheme).toBe('light')
  expect(saved.enabled.spinner).toBe(false)
})

for (const surface of ['desktop', 'terminal'] as const) {
  const ic = (t: string) => (surface === 'terminal' ? iconless(t) : t) // the terminal drops label icons
  test(`⚙ field: work hours are set here, a bad time changes nothing; no name or minute fields (${surface})`, async ($, on) => {
    const { mem, kept } = wire(on)
    const toasts: string[] = []
    on('ui.toast', (_: unknown, e: { text: string }) => (toasts.push(e.text), { value: undefined }))
    let ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ key: 'hours-start' }))?.props.value).toBe('09:00')
    expect((await ui.find({ key: 'hours-end' }))?.props.value).toBe('18:00')
    await ui.input({ key: 'hours-end', text: '08:00' }) // the end before the start
    expect(kept.get('workhours')).toBeUndefined()
    await ui.input({ key: 'hours-start', text: '8:30' }) // one field alone: the end stays
    expect(kept.get('workhours')).toBe('08:30 18:00')
    await ui.input({ key: 'hours-end', text: '17:30' })
    expect(kept.get('workhours')).toBe('08:30 17:30')
    expect(mem.get('hours')?.value).toEqual({ start: '08:30', end: '17:30' })
    expect(toasts).toEqual(['예: 09:00 (24시간제, 퇴근이 출근보다 늦게)', '출근 08:30 · 퇴근 18:00', '출근 08:30 · 퇴근 17:30'])
    for (const key of ['name-input', 'pomo-focus', 'pomo-rest']) expect(await ui.find({ key })).toBeUndefined()
    await ui.unmount()
    ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ key: 'hours-start' }))?.props.value).toBe('08:30')
    expect((await ui.find({ key: 'hours-end' }))?.props.value).toBe('17:30')
    await ui.unmount()
  })
}
