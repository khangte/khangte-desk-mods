import { expect, test } from 'claude-code/testing'
import { iconless } from '../hooks/panes'

import { cleanQuick } from '../hooks/band/register'
import { ALL_ON } from './all-on'

const PANE = {
  plugin: 'khangte-desk-mods', component: 'Pane', requestId: 'control-center',
  props: { title: '🎛 제어센터', isFocused: true, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const SETTINGS = { ...PANE, requestId: 'mods-settings', props: { ...PANE.props, title: '⚙ 모즈 설정' } } as const
const BAND = {
  plugin: 'khangte-desk-mods', component: 'AbovePrompt', requestId: 'above',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 } },
} as const

/** In-memory state and store; `others` stands for another mod's state (today-tasks). */
const wire = (on: any, others: Record<string, unknown> = {}) => {
  const mem = new Map<string, { value: unknown; version: number }>([['settings', { value: ALL_ON, version: 1 }]])
  const kept = new Map<string, unknown>([['mods-settings', ALL_ON]])
  on('clock.now', () => ({ value: new Date(2026, 10, 6, 10).getTime() }))
  on('state.get', (_: unknown, e: { plugin: string; key: string }) =>
    // one plugin now: what a test seeds stands until the mod writes its own
    mem.has(e.key) || !(e.key in others)
      ? { value: mem.get(e.key) ?? { value: undefined, version: 0 } }
      : { value: { value: others[e.key], version: 1 } },
  )
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    const version = (mem.get(e.key)?.version ?? 0) + 1
    mem.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('store.get', (_: unknown, e: { key: string }) => ({ value: kept.get(e.key) }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => (kept.set(e.key, e.value), { value: undefined }))
  return { kept }
}

test('request list cleaning: trimmed, no blanks or repeats, at most 8', () => {
  expect(cleanQuick(['  a ', '', 'a', 'b', 3])).toEqual(['a', 'b'])
  expect(cleanQuick(Array.from({ length: 10 }, (_, i) => `q${i}`))).toHaveLength(8)
  expect(cleanQuick(undefined)).toEqual([])
})

for (const surface of ['desktop', 'terminal'] as const) {
  const ic = (t: string) => (surface === 'terminal' ? iconless(t) : t) // the terminal drops label icons
  test(`🎛 Claude 도구: 🤖 모델 · 📝 다음 요청 메모; ⚡ 원터치 요청 버튼 is edited in ⚙ 모즈 설정 (${surface})`, async ($, on) => {
    // a list set earlier carries over until it is edited
    const { kept } = wire(on, { quick: ['/ponytail-audit'] })
    const control = await $.ui.mount({ ...PANE, surface })
    const texts = (await control.findAll({ type: 'Text' })).map(t => t.text)
    const rules = texts.map((t, i) => (/^─{10,}$/.test(t) ? i : -1)).filter(i => i >= 0)
    expect(rules).toHaveLength(2)
    const at = (s: string) => texts.findIndex(t => t.startsWith(s))
    expect(at('이번 작업')).toBe(-1) // it stays above the prompt only
    expect(at('⚡ 원터치 요청')).toBe(-1) // requests are set in ⚙
    expect(texts).toContain(ic('🎛 Claude 도구'))
    const order = [at(ic('📊 사용량')), at('컨텍스트'), rules[0]!, at(ic('🤖 모델')), at('Model'), rules[1]!, at(ic('📝 다음 요청 메모'))]
    expect(order.every(i => i >= 0)).toBe(true)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
    expect(await control.find({ key: 'memo-input' })).toBeDefined()
    // the terminal draws a field with no frame: brackets mark it; the desktop's has its own
    expect(texts.filter(t => t === '[' || t === ']')).toEqual(surface === 'terminal' ? ['[', ']'] : [])
    expect((await control.findAll({ type: 'Input' })).some((b: { key?: string }) => b.key?.startsWith('quick-add-'))).toBe(false)
    await control.unmount()

    const pane = () => $.ui.mount({ ...SETTINGS, surface })
    const addKey = async (u: any) => ((await u.findAll({ type: 'Input' })) as { key?: string }[]).find(b => b.key?.startsWith('quick-add-'))!.key!
    let ui = await pane()
    const set = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    expect(set).toContain('여기 적은 요청이 입력창 위 ⚡ 버튼이 돼요. 누르면 입력창에 채워지고, 보내는 건 직접 해야 돼요.')
    expect((await ui.find({ key: await addKey(ui) }))?.props.placeholder).toBe('다음 진행해')
    expect(set).toContain('1. /ponytail-audit')

    // editing here takes the list over and keeps it in this mod's store
    await ui.input({ key: await addKey(ui), text: '  방금 고친 것 검토해 줘  ' })
    expect(kept.get('quick')).toEqual(['/ponytail-audit', '방금 고친 것 검토해 줘'])
    await ui.input({ key: await addKey(ui), text: '/ponytail-audit' }) // no repeats
    expect(kept.get('quick')).toEqual(['/ponytail-audit', '방금 고친 것 검토해 줘'])
    await ui.unmount()

    ui = await pane()
    await ui.press({ key: 'quick-up-1' })
    expect(kept.get('quick')).toEqual(['방금 고친 것 검토해 줘', '/ponytail-audit'])
    await ui.unmount()
    ui = await pane()
    await ui.press({ key: 'quick-del-0' })
    expect(kept.get('quick')).toEqual(['/ponytail-audit'])
    await ui.unmount()

    // the band's 다음 할 일 buttons follow the list kept here
    const bar = await $.ui.mount({ ...BAND, surface })
    expect((await bar.findAll({ type: 'Button' })).map(b => b.text).filter(t => t.startsWith('▶'))).toEqual(['▶ /ponytail-audit'])
    await bar.unmount()
  })
}

test('⚡ ▲ and ✕ act on the request pressed, even when another window changed the stored list since', async ($, on) => {
  const { kept } = wire(on, { quick: ['a', 'b', 'c'] })
  const ui = await $.ui.mount({ ...SETTINGS, surface: 'desktop' })
  kept.set('quick', ['b', 'c']) // another window deleted 'a'
  await ui.press({ key: 'quick-del-2' }) // drawn as 'c'
  expect(kept.get('quick')).toEqual(['b'])
  kept.set('quick', ['x', 'b'])
  await ui.press({ key: 'quick-up-1' }) // drawn as 'b'
  expect(kept.get('quick')).toEqual(['b', 'x'])
  await ui.unmount()
})
