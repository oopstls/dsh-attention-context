import { describe, expect, it } from 'vitest'
import { initialState, rotSignal } from '../src/index.ts'
import type { AttentionContextState, StepFact } from '../src/projection.ts'
import { records, run } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })
const step = (seq: number, calls: StepFact['calls']): StepFact => ({ seq, calls })

describe('rot signals (point 4)', () => {
  const at = (steps: StepFact[]): AttentionContextState => ({ ...initialState(), steps })

  it('flags the same failure three times in recent steps', () => {
    const steps = [1, 2, 3].map(i => step(i, [{ name: 'bash', brief: 'cd /ws && npm test', failed: 'exit 1' }]))
    expect(rotSignal(at(steps))).toContain('same failure 3 times')
    expect(rotSignal(at(steps.slice(0, 2)))).toBeUndefined()
  })

  it('flags a file looked at four times without a change, but not when it was edited in between', () => {
    const look = (i: number) => step(i, [{ name: 'bash', brief: 'cat src/pricing.js' }])
    expect(rotSignal(at([look(1), look(2), look(3), look(4)]))).toContain('src/pricing.js looked at 4 times')
    const edit = step(3, [{ name: 'edit', brief: 'src/pricing.js', effects: [{ kind: 'file', what: 'edit src/pricing.js' }] }])
    expect(rotSignal(at([look(1), look(2), edit, look(4), look(5)]))).toBeUndefined()
  })

  it('only looks at the most recent window and ignores its own tools', () => {
    const old = [1, 2, 3].map(i => step(i, [{ name: 'bash', brief: 'npm test', failed: 'x' }]))
    const quiet = Array.from({ length: 12 }, (_, i) => step(10 + i, [{ name: 'bash', brief: `echo ${i}` }]))
    expect(rotSignal(at([...old, ...quiet]))).toBeUndefined()
    const recalls = [1, 2, 3, 4].map(i => step(i, [{ name: 'context_recall', brief: 'B1 src/a.js' }]))
    expect(rotSignal(at(recalls))).toBeUndefined()
  })
})

describe('early re-organization (points 3 and 4)', () => {
  const compactAnswer = JSON.stringify({ blocks: [{ from: 1, to: 3, title: 'early reads', decision: 'fold', summary: 'read the first files' }] })

  it('context_compact re-organizes before the next step when the context is large enough', async () => {
    const { ctx, agent, events, service } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'),
      { tool: 'context_compact', args: { reason: 'losing track of the spec' } },
      bash('cat e'), { text: 'done' },
    ], {
      outputChars: 3000,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, rotMinTokens: 1000 },
      compactAnswer,
    })
    try {
      const done = records(events, 'plugin:attention-context/reorganized') as { reason: string; before: number; after: number; compacted: boolean }[]
      expect(done).toHaveLength(1)
      expect(done[0]!.reason).toBe('losing track of the spec')
      expect(done[0]!.compacted).toBe(true)
      expect(done[0]!.after).toBeLessThan(done[0]!.before)
      const state = service.state(agent.session)
      expect(Object.values(state.blocks).some(b => b.auto === 'global' && b.status === 'folded')).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('context_compact does nothing below rotMinTokens', async () => {
    const { ctx, events } = await run([
      bash('cat a'), { tool: 'context_compact', args: {} }, bash('cat b'), { text: 'done' },
    ], { outputChars: 200, config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0 }, compactAnswer })
    try {
      expect(records(events, 'plugin:attention-context/reorganized')).toHaveLength(0)
    } finally { await ctx.fiber.dispose() }
  })

  it('rotRetidy re-organizes when the same failure repeats', async () => {
    const { ctx, events } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'),
      bash('npm test FAIL'), bash('npm test FAIL'), bash('npm test FAIL'),
      bash('cat d'), { text: 'done' },
    ], {
      outputChars: 3000,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, rotRetidy: true, rotMinTokens: 1000 },
      compactAnswer,
    })
    try {
      const done = records(events, 'plugin:attention-context/reorganized') as { reason: string }[]
      expect(done).toHaveLength(1)
      expect(done[0]!.reason).toContain('same failure 3 times')
    } finally { await ctx.fiber.dispose() }
  })
})
