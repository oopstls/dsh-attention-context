/**
 * Regressions found by the adversarial review of v0.8.0 (each test names the defect it pins down).
 */
import { describe, expect, it } from 'vitest'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { applyEvent, fallbackCompactSummary, initialState, parseCompactionAnswer, snapToFolded } from '../src/index.ts'
import { records, requestText, run } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })
const event = (seq: number, type: string, data: unknown): SessionEvent =>
  ({ type, seq: SessionSeq(seq), time: 0, data, ignorable: true }) as unknown as SessionEvent

describe('compaction answers and the deterministic fallback', () => {
  it('never turns a cut-off or malformed JSON answer into a whole-range prose summary', () => {
    expect(parseCompactionAnswer('{"blocks":[{"from":1,"to":4,"title":"early","decision":"fold","summary":"read the sp')).toBeNull()
    expect(parseCompactionAnswer('```json\n{"blocks": [ {"from": 1, "to": 2')).toBeNull()
    expect(parseCompactionAnswer('Here you go: "blocks": [ {"from": 1')).toBeNull()
    expect(parseCompactionAnswer('Summary of earlier work: fixed the parser.')).toEqual({ kind: 'single', summary: 'Summary of earlier work: fixed the parser.' })
  })

  it('keeps open items and lists steps no block covers', () => {
    let state = initialState()
    for (let i = 1; i <= 5; i += 1) state = applyEvent(state, event(i * 10, 'step/start', {}))
    state = applyEvent(state, event(60, 'plugin:attention-context/block', {
      blockId: 'B1', from: 1, to: 2, title: 'parser', by: 'tidy', decision: 'fold',
      summary: 'fixed the parser', keep: 'src/parse.ts', open: 'error messages still terse',
    }))
    const text = fallbackCompactSummary(state, 5, 1)
    expect(text).toContain('Keep: src/parse.ts')
    expect(text).toContain('Open: error messages still terse')
    expect(text).toContain('steps 3–5 (not organized into a block)')
  })

  it('snaps a proposed range to whole folded blocks', () => {
    let state = initialState()
    state = applyEvent(state, event(1, 'plugin:attention-context/block', { blockId: 'B1', from: 5, to: 10, title: 'b1', by: 'tidy', decision: 'fold', summary: 's' }))
    state = applyEvent(state, event(2, 'plugin:attention-context/folded', {
      blockId: 'B1', shadowedSeqs: [1], placeholderSeqs: [2], shadowedTokens: 10, placeholderTokens: 1, trigger: 'tidy',
    }))
    expect(snapToFolded(state, { from: 8, to: 15 }, 1, 20)).toEqual({ from: 5, to: 15 })
    // Widening would leave the compaction range: the folded block is cut off instead.
    expect(snapToFolded(state, { from: 8, to: 15 }, 6, 20)).toEqual({ from: 11, to: 15 })
    expect(snapToFolded(state, { from: 1, to: 7 }, 1, 8)).toEqual({ from: 1, to: 4 })
    expect(snapToFolded(state, { from: 11, to: 12 }, 1, 20)).toEqual({ from: 11, to: 12 })
  })

  it('falls back deterministically when the compaction answer hit the output cap', async () => {
    const { ctx, adapter, events } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'), bash('cat e'), bash('cat f'), { text: 'done' },
    ], {
      contextWindow: 6500,
      outputChars: 2400,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.6, compactTargetRatio: 0.65, compactKeepRatio: 0.1, compactHeadroomTokens: 0 },
      compactAnswer: '{"blocks":[{"from":1,"to":3,"title":"early","decision":"fold","summary":"read a, b',
      compactTruncated: true,
    })
    try {
      expect((records(events, 'plugin:attention-context/folded') as { trigger: string }[]).some(f => f.trigger === 'global')).toBe(true)
      const last = requestText(adapter.requests.at(-1)!)
      expect(last).toContain('compacted deterministically')
      expect(last).not.toContain('{\\"blocks\\"')
    } finally { await ctx.fiber.dispose() }
  })
})

describe('context_tidy and the tidy watermark', () => {
  it('leaves the stretch after the last landed fold undecided, so the next tidy can fold it', async () => {
    const { ctx, agent, events, service } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'),
      { tool: 'context_tidy', args: {} },
      bash('cat e'), { text: 'first turn done' },
      bash('cat f'), { text: 'second turn done' },
    ], {
      outputChars: 2000,
      turns: ['next task'],
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 1 },
      tidyAnswer: (_options, count) => count === 0
        ? '{"blocks":[{"from":1,"to":2,"title":"a and b","decision":"fold","summary":"read a and b"},{"from":3,"to":5,"title":"c and d","decision":"unfolded"}]}'
        : '{"blocks":[]}',
    })
    try {
      await service.tidySettled(agent.session)
      const starts = records(events, 'plugin:attention-context/tidy') as { fromStep: number; snapshotStep: number }[]
      expect(starts[0]).toMatchObject({ fromStep: 1, snapshotStep: 5 })
      // Steps 3–5 were kept for now, not frozen: the next tidy starts at step 3 again.
      expect(starts[1]!.fromStep).toBe(3)
      const state = service.state(agent.session)
      expect(state.order.map(id => state.blocks[id]!).some(b => b.from >= 3 && b.from <= 5)).toBe(false)
    } finally { await ctx.fiber.dispose() }
  })

  it('collapses an old recall step inside steps a tidy left open', async () => {
    const { ctx, agent, service } = await run([
      bash('cat a'), bash('cat b'),
      { tool: 'context_tidy', args: {} },
      bash('cat x'),
      { tool: 'context_recall', args: { block: 'B1' } },
      bash('cat c'), bash('cat d'),
      { tool: 'context_tidy', args: {} },
      bash('cat e'), bash('cat f'), bash('cat g'), bash('cat h'), bash('cat i'), bash('cat j'),
      { text: 'done' },
    ], {
      outputChars: 2000,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0, recallCollapseSteps: 6 },
      tidyAnswer: (_options, count) => count === 0
        ? '{"blocks":[{"from":1,"to":1,"title":"a","decision":"fold","summary":"read a"}]}'
        : '{"blocks":[{"from":2,"to":6,"title":"b to c","decision":"unfolded"},{"from":7,"to":7,"title":"d","decision":"fold","summary":"read d"}]}',
    })
    try {
      const state = service.state(agent.session)
      // Steps 2–6 were kept verbatim: they stay open rather than becoming an unfolded block.
      expect(state.order.map(id => state.blocks[id]!).some(b => b.status === 'unfolded' && b.from <= 5 && b.to >= 5)).toBe(false)
      const collapsed = state.order.map(id => state.blocks[id]!).find(b => b.auto === 'recall' && b.from === 5)
      expect(collapsed?.status).toBe('folded')
    } finally { await ctx.fiber.dispose() }
  })
})

describe('the running turn keeps its instructions verbatim', () => {
  it('does not fold the in-progress step or quote the open turn\'s instruction as archived history on overflow', async () => {
    const task = 'SECOND TASK: rename every invoice field to snake_case and keep the old names as aliases.'
    const { ctx, adapter, events } = await run([
      bash('cat f1'), bash('cat f2'), bash('cat f3'), { text: 'one done' },
      bash('cat g1'), bash('cat g2'), bash('cat g3'), { text: 'two done' },
    ], {
      contextWindow: 100_000,
      outputChars: 2000,
      turns: [task],
      overflowOnceAtRequest: 6,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.9, compactHeadroomTokens: 0, maxOverflowRetries: 2 },
    })
    try {
      const folds = records(events, 'plugin:attention-context/folded') as { trigger: string; placeholderSeqs: number[] }[]
      expect(folds.some(f => f.trigger === 'overflow')).toBe(true)
      const retry = requestText(adapter.requests[7]!)
      // The fold stops before the step in progress (step 7), and the instruction is still its own user
      // message, once, between the fold's two parts.
      expect(retry).toContain('steps 1–6')
      expect(retry.split(task)).toHaveLength(2)
      expect(retry).toContain(`${task}"}],"source":{"kind":"user"}`)
    } finally { await ctx.fiber.dispose() }
  })
})

describe('partial covers of unfolded blocks', () => {
  it('absorbs an unfolded block a global fold only partly covers and re-forms the rest', async () => {
    const { ctx, agent, service } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'), bash('cat e'), bash('cat f'), { text: 'done' },
    ], {
      outputChars: 2000,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0 },
      compactAnswer: '{"blocks":[{"from":1,"to":3,"title":"first three","decision":"fold","summary":"read a, b and c"}]}',
    })
    try {
      const mid = service.formBlock(agent.session, { from: 2, to: 5, title: 'middle', by: 'user', decision: 'unfolded' })
      const result = await ctx.compaction.compactNow(agent as never, new AbortController().signal)
      expect(result).not.toBeNull()
      const state = service.state(agent.session)
      expect(state.blocks[mid.id]).toMatchObject({ status: 'absorbed' })
      const folded = state.order.map(id => state.blocks[id]!).find(b => b.auto === 'global' && b.status === 'folded')!
      expect(folded).toMatchObject({ from: 1, to: 3 })
      // The uncovered rest of "middle" is an unfolded block again; nothing unfolded claims a folded step.
      expect(state.order.map(id => state.blocks[id]!).find(b => b.status === 'unfolded' && b.title === 'middle')).toMatchObject({ from: 4, to: 5 })
      expect(state.order.map(id => state.blocks[id]!).some(b => b.status === 'unfolded' && b.from <= 3)).toBe(false)
    } finally { await ctx.fiber.dispose() }
  })
})

describe('recall after a global compaction, with the session persisted', () => {
  it('reads a compacted block back from the persisted log', async () => {
    const { ctx, events } = await run([
      bash('cat report NEEDLE_REPORTER_marlow'), bash('cat noise-1'), bash('cat noise-2'),
      bash('cat noise-3'), bash('cat noise-4'), bash('cat noise-5'),
      { tool: 'context_recall', args: { block: 'B1', query: 'NEEDLE' } },
      { text: 'done' },
    ], {
      persist: true,
      contextWindow: 7000,
      outputChars: 2400,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.6, compactKeepRatio: 0.1, compactHeadroomTokens: 0 },
      compactAnswer: JSON.stringify({ blocks: [{ from: 1, to: 3, title: 'reports', decision: 'fold', summary: 'Read the report and two noise files.' }] }),
    })
    try {
      const results = events.filter(e => e.type === 'tool/result').map(e => JSON.stringify(e.data))
      const recall = results.find(r => r.includes('Historical snapshot of B1') || r.includes('cannot be read'))
      expect(recall).toBeDefined()
      expect(recall).toContain('NEEDLE_REPORTER_marlow')
      // The successful compaction holds exactly one summary, which meters the replacement right after it.
      const types = events.map(e => e.type)
      const start = types.indexOf('compaction/start')
      const end = types.indexOf('compaction/end')
      expect(types.slice(start, end).filter(t => t === 'compaction/summary').length).toBe(1)
      const summaryAt = types.indexOf('compaction/summary')
      expect(types[summaryAt + 1]).toBe('user/message')
    } finally { await ctx.fiber.dispose() }
  })

  it('keeps the log readable when a global compaction absorbs a tidy-folded block', async () => {
    const { ctx, events } = await run([
      bash('cat report-alpha NEEDLE_ALPHA_777'), bash('cat report-beta'),
      { tool: 'context_tidy', args: {} },
      bash('cat e1'), bash('cat e2'), bash('cat e3'), bash('cat e4'), bash('cat e5'), bash('cat e6'),
      { tool: 'context_recall', args: { block: 'B2', deep: true, query: 'NEEDLE' } },
      { text: 'done' },
    ], {
      persist: true,
      contextWindow: 7000,
      outputChars: 2400,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.6, compactKeepRatio: 0.1, compactHeadroomTokens: 0 },
      tidyAnswer: JSON.stringify({ blocks: [{ from: 1, to: 2, title: 'alpha and beta', decision: 'fold', summary: 'Reviewed alpha and beta.' }] }),
      compactAnswer: JSON.stringify({ blocks: [{ from: 1, to: 6, title: 'rollup', decision: 'fold', summary: 'Rolled up the reports and e1–e3.' }] }),
    })
    try {
      const results = events.filter(e => e.type === 'tool/result').map(e => JSON.stringify(e.data))
      const recall = results.find(r => r.includes('Historical snapshot of B2') || r.includes('cannot be read') || r.includes('B2 is'))
      expect(recall).toBeDefined()
      expect(recall).toContain('NEEDLE_ALPHA_777')
    } finally { await ctx.fiber.dispose() }
  })
})
