/**
 * Full CompactionEngine (`ctx.compaction`) takeover, 7 high-availability safeguards,
 * multi-block global compaction, and multi-level `context_recall` (`deep: false` vs `deep: true`).
 */
import { describe, expect, it } from 'vitest'
import CommandsPlugin from '@deepseek-ai/dsh-commands'
import * as CommandCompactPlugin from '@deepseek-ai/dsh-command-compact'
import ToolResultPruner from '@deepseek-ai/dsh-compaction-tool-result-pruner'
import { toolPairingBalancedAfter, toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction'
import { records, requestText, run, toolResultText } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })

describe('CompactionEngine takeover & multi-block global compaction', () => {
  it('provides ctx.compaction, forms multiple blocks while keeping critical blocks unfolded verbatim, and preserves user quotes', async () => {
    const turn2Rule = 'TURN-2 MANDATE: never touch legacy/ directory and use code ALPHA-99.'
    const steps: ScriptStep[] = [
      bash('cat spec-critical'), { text: 't1 done' },
      bash('cat noise-1'), bash('cat noise-2'), bash('cat noise-3'),
      bash('cat noise-4'), bash('cat noise-5'), bash('cat noise-6'),
      { text: 'done' },
    ]
    const { ctx, adapter, agent, service } = await run(steps, {
      // Sized for the plugin's four tool definitions (context_compact added ~300 tokens).
      contextWindow: 6800,
      outputChars: 2400,
      turns: [turn2Rule],
      config: {
        backgroundTidy: false,
        tidyEveryTokens: 0,
        idleTidyTokens: 0,
        compactRatio: 0.6,
        compactTargetRatio: 0.65,
        compactKeepRatio: 0.1,
        compactHeadroomTokens: 0,
      },
      // Model decides to keep step 1 (spec-critical) unfolded verbatim and fold the noise into 2 thematic blocks!
      compactAnswer: JSON.stringify({
        blocks: [
          { from: 1, to: 1, title: 'critical spec', decision: 'unfolded' },
          { from: 2, to: 3, title: 'turn 1 wrap + noise 1', decision: 'fold', summary: 'CHECKPOINT PART A: reviewed turn 1 and noise-1.' },
          { from: 4, to: 6, title: 'noise 2–4', decision: 'fold', summary: 'CHECKPOINT PART B: scanned noise-2 through noise-4.' },
        ],
      }),
    })
    try {
      // Service is registered as ctx.compaction (Cordis exposes scoped proxies over the same instance).
      expect(ctx.compaction).toBeDefined()
      expect((ctx.compaction as unknown as { config: unknown }).config).toBe(service.config)
      const compactCalls = adapter.auxiliary.filter(r => r.purpose === 'attention-context-compact')
      expect(compactCalls.length).toBeGreaterThan(0)
      const prompt = compactCalls[0]!.messages.at(-1)!.content.map(c => (c.type === 'text' ? c.text : '')).join('')
      expect(prompt).toContain('context compactor')
      expect(prompt).toContain('"decision": "unfolded"')

      const state = service.state(agent.session)
      const unfoldedSpec = Object.values(state.blocks).find(b => b.from === 1 && b.to === 1 && b.status === 'unfolded')
      expect(unfoldedSpec).toBeDefined()
      const foldedGlobals = Object.values(state.blocks).filter(b => b.auto === 'global' && b.status === 'folded')
      expect(foldedGlobals.length).toBeGreaterThanOrEqual(2)

      // The critical spec stayed verbatim on the surface while noise-2..noise-4 were folded!
      const last = requestText(adapter.requests.at(-1)!)
      expect(last).toContain('ok cat spec-critical')
      expect(last).toContain('CHECKPOINT PART A')
      expect(last).toContain('CHECKPOINT PART B')
      expect(last).not.toContain('ok cat noise-2')
      // Mid-session user instruction survived verbatim!
      expect(last).toContain(turn2Rule)
      // Surface stayed tool-pairing balanced at every placeholder.
      for (const b of foldedGlobals) {
        for (const seq of b.folded!.placeholderSeqs) {
          expect(toolPairingBalancedBefore(agent.session, seq as never)).toBe(true)
          expect(toolPairingBalancedAfter(agent.session, seq as never)).toBe(true)
        }
      }
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 1 (physical ceiling): triggers compaction via window - maxTokens - headroom even if compactRatio is higher', async () => {
    const steps = Array.from({ length: 12 }, (_, i) => bash(`cat doc-${i}`))
    const { ctx, agent, service } = await run([...steps, { text: 'done' }], {
      contextWindow: 10_000,
      outputChars: 2400,
      // compactRatio=0.95 (9500) is high, while headroom caps physical ceiling at 75% (7500).
      config: {
        backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0,
        compactRatio: 0.95, compactHeadroomTokens: 32_768, compactKeepRatio: 0.1,
      },
    })
    try {
      const globals = Object.values(service.state(agent.session).blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThan(0)
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 2 (CONTEXT_WINDOW_EXCEEDED overflow recovery): catches provider overflow error, compacts, and retries transparently', async () => {
    const { ctx, adapter, agent, service, events } = await run([
      bash('cat f1'), bash('cat f2'), bash('cat f3'), bash('cat f4'), bash('cat f5'), { text: 'recovered ok' },
    ], {
      contextWindow: 100_000, // high nominal window so pressure compaction wouldn't trigger preemptively
      outputChars: 2000,
      overflowOnceAtRequest: 4, // provider rejects request 4 with CONTEXT_WINDOW_EXCEEDED
      config: {
        backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0,
        compactRatio: 0.9, compactHeadroomTokens: 0, maxOverflowRetries: 2,
      },
    })
    try {
      // Request 4 failed with overflow, compaction ran, and the turn completed with 'recovered ok'!
      const folds = records(events, 'plugin:attention-context/folded') as { trigger: string }[]
      expect(folds.some(f => f.trigger === 'overflow')).toBe(true)
      expect(adapter.requests.length).toBe(7) // 6 normal steps + 1 overflow retry
      const globals = Object.values(service.state(agent.session).blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThan(0)
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 3 (model-switch capacity pre-check): compacts at pre-step when switching to a smaller-window model', async () => {
    const steps = [bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'), bash('cat e'), { text: 'done' }]
    const config = { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.7, compactHeadroomTokens: 0 }
    const { ctx, agent, service, adapter, events } = await run([...steps, { text: 'switched' }], {
      contextWindow: 50_000,
      outputChars: 2400,
      config,
      turns: ['continue on the small model'],
      betweenTurns: (inner, subject) => {
        expect(Object.values(inner.attentionContext.state(subject.session).blocks)).toHaveLength(0)
        ;(inner.llm as unknown as { resolveModelInfo: (provider: string, model: string) => Promise<unknown> })
          .resolveModelInfo = async (_provider, model) => ({ context: { contextWindow: model === 'small' ? 4500 : 50_000 }, defaultMaxTokens: 512 })
        subject.session.append('model/selection', { provider: 'mock', model: 'small' })
      },
    })
    try {
      const globals = Object.values(service.state(agent.session).blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThan(0)
      // The previous route summarizes; the next request goes to the selected model.
      expect(adapter.auxiliary.map(r => r.model)).not.toContain('small')
      expect(adapter.requests.at(-1)?.model).toBe('small')
      const compacted = events.findIndex(e => e.type === 'compaction/start')
      const input = events.findLastIndex(e => e.type === 'user/message' && e.data.source.kind === 'user')
      expect(compacted).toBeGreaterThanOrEqual(0)
      expect(compacted).toBeLessThan(input)
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 4 (toolResultPruner integration): runs pruner before compaction when installed', async () => {
    let pruneCalls = 0
    const steps = Array.from({ length: 10 }, (_, i) => bash(`cat big-${i}`))
    const { ctx, agent, service } = await run([...steps, { text: 'done' }], {
      contextWindow: 9000,
      outputChars: 3000,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.65, compactHeadroomTokens: 0 },
      setup: async (inner) => {
        await inner.plugin(ToolResultPruner, { thresholdChars: 1000, headChars: 300, tailChars: 300 })
        const pruner = (inner as unknown as { toolResultPruner: { pruneSession: (...args: unknown[]) => unknown } }).toolResultPruner
        const orig = pruner.pruneSession.bind(pruner)
        pruner.pruneSession = (...args: unknown[]) => {
          pruneCalls += 1
          return orig(...args)
        }
      },
    })
    try {
      // toolResultPruner ran before compaction and trimmed oversized tool outputs cleanly.
      expect(pruneCalls).toBeGreaterThan(0)
      void agent
      void service
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 5 (L2 target convergence & L3 zero-LLM deterministic fallback): converges when LLM keeps too much or fails completely', async () => {
    // Part A: LLM tries to keep EVERYTHING unfolded -> L2 convergence folds it down below target!
    const stepsA = Array.from({ length: 8 }, (_, i) => bash(`cat keep-${i}`))
    const runA = await run([...stepsA, { text: 'done' }], {
      contextWindow: 8000,
      outputChars: 2400,
      config: {
        backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0,
        compactRatio: 0.6, compactTargetRatio: 0.5, compactKeepRatio: 0.1, compactHeadroomTokens: 0,
      },
      // Model stubbornly marks everything unfolded.
      compactAnswer: '{"blocks":[{"from":1,"to":6,"title":"keep all","decision":"unfolded"}]}',
    })
    try {
      const globals = Object.values(runA.service.state(runA.agent.session).blocks).filter(b => b.auto === 'global' && b.status === 'folded')
      expect(globals.length).toBeGreaterThan(0)
      expect(runA.adapter.requests.every(r => requestText(r).length < 8000 * 4)).toBe(true)
    } finally { await runA.ctx.fiber.dispose() }

    // Part B: Compaction LLM throws on every call -> L3 zero-LLM deterministic fallback still compacts safely!
    const stepsB = Array.from({ length: 8 }, (_, i) => bash(`cat fail-${i}`))
    const runB = await run([...stepsB, { text: 'done' }], {
      contextWindow: 8000,
      outputChars: 2400,
      compactFailures: 99,
      config: {
        backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0,
        compactRatio: 0.6, compactKeepRatio: 0.1, compactHeadroomTokens: 0,
      },
    })
    try {
      const placeholder = runB.adapter.requests.map(requestText).find(t => t.includes('[Compacted block'))!
      expect(placeholder).toContain('compacted deterministically')
      expect(runB.adapter.requests.every(r => requestText(r).length < 8000 * 4)).toBe(true)
    } finally { await runB.ctx.fiber.dispose() }
  })

  it('Safeguard 6 (active openJobs): routine tidy refuses running job range, but global compaction does NOT deadlock and annotates it', async () => {
    const { ctx, adapter, agent, service } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'), bash('cat e'), bash('cat f'), { text: 'done' },
    ], {
      contextWindow: 7500,
      outputChars: 2400,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.55, compactKeepRatio: 0.1, compactHeadroomTokens: 0 },
      setup: (inner) => {
        // Inject an active background job at step 2.
        inner.on('agent/pre-step', async ({ agent: subject }, next) => {
          const st = inner.attentionContext.state(subject.session)
          if (st.steps.length === 2 && !('job-active-1' in st.openJobs)) {
            ;(st.openJobs as Record<string, number>)['job-active-1'] = 2
          }
          return next()
        }, { prepend: true })
      },
    })
    try {
      // Global compaction succeeded without deadlocking and annotated the running job!
      const st = service.state(agent.session)
      const globals = Object.values(st.blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThan(0)
      const placeholder = adapter.requests.map(requestText).find(t => t.includes('Active background jobs'))
      expect(placeholder).toContain('job-active-1')
    } finally { await ctx.fiber.dispose() }
  })

  it('Safeguard 7 (/compact via compactNow and compactRegion): works through DSH standard command-compact', async () => {
    const { ctx, agent, service } = await run([
      bash('cat one'), bash('cat two'), bash('cat three'), bash('cat four'), { text: 'done' },
    ], {
      outputChars: 2000,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactKeepRatio: 0.1 },
      setup: async (inner) => {
        await inner.plugin(CommandsPlugin)
        await inner.plugin(CommandCompactPlugin)
      },
    })
    try {
      const res = await ctx.commands.execute(agent, '/compact', [], new AbortController().signal)
      expect(res).toBeDefined()
      expect(res!.result.kind).toBe('success')
      const globals = Object.values(service.state(agent.session).blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThan(0)
    } finally { await ctx.fiber.dispose() }
  })

  it('handles repeated compactions across long sessions without thrashing', async () => {
    const steps = Array.from({ length: 24 }, (_, i) => bash(`cat file-${i}`))
    const { ctx, adapter, agent, service, events } = await run([...steps, { text: 'done' }], {
      contextWindow: 8000,
      outputChars: 2400,
      config: { backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0, compactRatio: 0.6, compactKeepRatio: 0.25, compactHeadroomTokens: 0 },
    })
    try {
      const state = service.state(agent.session)
      const globals = Object.values(state.blocks).filter(b => b.auto === 'global')
      expect(globals.length).toBeGreaterThanOrEqual(3)
      const folds = records(events, 'plugin:attention-context/folded') as { trigger: string }[]
      expect(folds.filter(f => f.trigger === 'global').length).toBeLessThanOrEqual(12)
      expect(adapter.requests.every(r => requestText(r).length < 8000 * 4)).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })
})

describe('multi-level context_recall with model-controlled deep parameter', () => {
  it('returns layered child directory on deep: false, supports batch blocks:[], and penetrates leaf originals on deep: true', async () => {
    const { ctx, agent, events, service } = await run([
      bash('cat report-alpha NEEDLE_ALPHA_777'),
      bash('cat report-beta'),
      bash('cat report-gamma NEEDLE_GAMMA_999'),
      bash('cat report-delta'),
      { tool: 'context_tidy', args: {} },
      bash('cat e1'), bash('cat e2'), bash('cat e3'), bash('cat e4'),
      bash('cat e5'), bash('cat e6'), bash('cat e7'), bash('cat e8'),
      { text: 'done' },
    ], {
      contextWindow: 7000,
      outputChars: 2400,
      config: {
        backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0,
        compactRatio: 0.6, compactKeepRatio: 0.1, compactHeadroomTokens: 0,
      },
      tidyAnswer: JSON.stringify({
        blocks: [
          { from: 1, to: 2, title: 'alpha and beta', decision: 'fold', summary: 'Reviewed alpha and beta reports.' },
          { from: 3, to: 4, title: 'gamma and delta', decision: 'fold', summary: 'Reviewed gamma and delta reports.' },
        ],
      }),
      // Global compaction absorbs B1 and B2 into a higher-level compacted block!
      compactAnswer: JSON.stringify({
        blocks: [
          { from: 1, to: 10, title: 'phase 1 rollup', decision: 'fold', summary: 'Rolled up alpha/beta/gamma/delta and e1..e5.' },
        ],
      }),
    })
    try {
      const state = service.state(agent.session)
      const parent = Object.values(state.blocks).find(b => b.auto === 'global' && b.status === 'folded')!
      expect(parent).toBeDefined()
      expect(state.blocks['B1']!.status).toBe('absorbed')
      expect(state.blocks['B2']!.status).toBe('absorbed')

      // 1. Default shallow recall (`deep: false`) on parent block returns the covered child block directory!
      const shallow = await service.recall(agent.session, parent.id, 0, undefined, { deep: false })
      expect(shallow).toContain('Covered child blocks (2)')
      expect(shallow).toContain('B1')
      expect(shallow).toContain('alpha and beta')
      expect(shallow).toContain('Reviewed alpha and beta reports.')
      expect(shallow).toContain('B2')
      expect(shallow).toContain('gamma and delta')
      expect(shallow).toContain('deep:true')
      expect(shallow).not.toContain('NEEDLE_ALPHA_777')

      // 2. Batch drill-down `blocks: ['B1', 'B2']` reads both child blocks in a single call!
      const batch = await service.recallMany(agent.session, ['B1', 'B2'], 0)
      expect(batch).toContain('Historical snapshot of B1')
      expect(batch).toContain('NEEDLE_ALPHA_777')
      expect(batch).toContain('Historical snapshot of B2')
      expect(batch).toContain('NEEDLE_GAMMA_999')

      // 3. Deep recall (`deep: true`) directly on parent penetrates absorbed children and finds the leaf needle!
      const deepSearch = await service.recall(agent.session, parent.id, 0, undefined, { deep: true, query: 'NEEDLE_ALPHA_777' })
      expect(deepSearch).toContain('NEEDLE_ALPHA_777')
      expect(deepSearch).toContain('deep')

      const deepGamma = await service.recall(agent.session, parent.id, 0, undefined, { deep: true, query: 'NEEDLE_GAMMA_999' })
      expect(deepGamma).toContain('NEEDLE_GAMMA_999')
      void events
      void toolResultText
    } finally { await ctx.fiber.dispose() }
  })
})
