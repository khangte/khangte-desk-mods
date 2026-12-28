import { expect, test } from 'claude-code/testing'
import { ALL_ON } from './all-on'

const UP = 'mcp__ccd_turn__update_plan'
const BAND = {
  plugin: 'khangte-desk-mods', component: 'AbovePrompt', requestId: 'above',
  props: { hasSurvey: false, isWorking: true, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 } },
} as const
const ITEMS = ['자료 모으기', '표 만들기', '그래프 그리기', '요약 쓰기', '검토하기'].map((content, i) => ({
  content,
  status: i === 0 ? 'in_progress' : 'pending',
}))

const wire = (on: any) => {
  const mem = new Map<string, { value: unknown; version: number }>([['settings', { value: ALL_ON, version: 1 }]])
  on('clock.now', () => ({ value: new Date(2026, 10, 6, 10).getTime() }))
  on('state.get', (_: unknown, e: { key: string }) => ({ value: mem.get(e.key) ?? { value: undefined, version: 0 } }))
  on('state.set', (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    const was = mem.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== was) return { value: { isSet: false, version: was } } // as the engine: a stale write misses
    const version = was + 1
    mem.set(e.key, { value: e.value, version })
    return { value: { isSet: true, version } }
  })
  on('tool.call', (_: unknown, e: any) => ({ result: e.tool === 'TaskCreate' ? { task: { id: e.subject, subject: e.subject } } : {} }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('store.get', (_: unknown, e: { key: string }) => ({ value: e.key === 'mods-settings' ? ALL_ON : undefined }))
  return mem
}
const END = { turnId: 't1', reason: 'answer', answer: '', durationMs: 1, isAborted: false } as const

for (const surface of ['desktop', 'terminal'] as const) {
  test(`work bar: hidden with no checklist, fills a step at a time, names the step, hides again on a new request (${surface})`, async ($, on) => {
    wire(on)
    const look = async () => {
      const ui = await $.ui.mount({ ...BAND, surface })
      const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
      const bar = surface === 'desktop' ? (await ui.findAll({ type: 'Svg' })).map(s => String(s.props.alt)).find(a => a.startsWith('이번 작업')) : texts.join('').match(/▰*▱*/g)?.join('')
      await ui.unmount()
      return { texts, bar: String(bar ?? ''), hasBand: texts.some(t => t.includes('이번 작업')) }
    }

    expect((await look()).hasBand).toBe(false) // a short chat: no checklist, no bar

    await $.turn.start({ text: '보고서 써 줘', turnId: 't1' }) // the request that starts the work
    await $.tool.call({ tool: UP, items: ITEMS, scope: 'first_task' })
    let v = await look()
    expect(v.hasBand).toBe(true)
    expect(v.texts).toContain('0/5 · 자료 모으기 중')

    await $.tool.call({ tool: UP, advance: true })
    await $.tool.call({ tool: UP, advance: true })
    await $.tool.call({ tool: UP, advance: true })
    v = await look()
    expect(v.texts).toContain('3/5 · 요약 쓰기 중')
    if (surface === 'desktop') expect(v.bar).toBe('이번 작업 3/5')
    else expect(v.texts.join('')).toContain('▰'.repeat(12) + '▱'.repeat(8)) // 3/5 of 20

    await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' })
    expect((await look()).texts).toContain('5/5 · 완료 ✓')

    await $.prompt.submit({ text: '/todo 견적서 15:00' }) // a slash command keeps it
    expect((await look()).hasBand).toBe(true)
    await $.prompt.submit({ text: '그 김에 이것도' }) // sent while Claude works: it joins the work, the bar stays
    expect((await look()).hasBand).toBe(true)
    await $.turn.complete(END) // the answer is in
    await $.turn.start({ text: '', turnId: 't2' }) // no typed prompt: the same work goes on
    expect((await look()).hasBand).toBe(true)
    await $.turn.start({ text: '/code-review', turnId: 't3' }) // a skill is a new request too: hidden until a new checklist
    expect((await look()).hasBand).toBe(false)
  })
}

const stepsOf = (mem: Map<string, { value: unknown }>) => (mem.get('plan')?.value as { items: { status: string }[] } | null)?.items.map(i => i.status)

test('the answer ends: a last step left under way is done; waiting steps or an interrupt leave it', async ($, on) => {
  const mem = wire(on)
  await $.tool.call({ tool: UP, items: ITEMS.slice(0, 2) })
  await $.turn.complete(END)
  expect(stepsOf(mem)).toEqual(['in_progress', 'pending'])
  await $.tool.call({ tool: UP, advance: true })
  await $.turn.complete({ ...END, reason: 'aborted', isAborted: true })
  expect(stepsOf(mem)).toEqual(['completed', 'in_progress'])
  await $.turn.complete(END)
  expect(stepsOf(mem)).toEqual(['completed', 'completed'])
})

test('the note stays lit over a /todo, and goes out when a turn starts', async ($, on) => {
  const mem = wire(on)
  mem.set('memo', { value: '다음 일', version: 1 })
  await $.turn.complete(END)
  await $.prompt.submit({ text: '/todo 견적서' })
  expect(mem.get('memoReady')?.value).toBe(true)
  await $.turn.start({ text: '고마워', turnId: 't2' })
  expect(mem.get('memoReady')?.value).toBe(false)
})

test("the CLI's TaskCreate and TaskUpdate fill the bar, calls made side by side included", async ($, on) => {
  const mem = wire(on)
  await Promise.all(['1', '2', '3'].map(subject => $.tool.call({ tool: 'TaskCreate', subject, description: '' })))
  expect(stepsOf(mem)).toEqual(['pending', 'pending', 'pending'])
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '2', status: 'in_progress' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'deleted' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '9', status: 'completed' }) // not one of these
  expect(stepsOf(mem)).toEqual(['completed', 'in_progress'])
})
