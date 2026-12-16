import { describe, expect, it } from 'vitest'
import { toolPairingBalancedAfter, toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { applyEvent, initialState } from '../src/index.ts'
import { records, requestText, run, toolResultText } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })

describe('dual-track step anchoring in the real loop', () => {
  it('tags only the LAST root tool result in parallel tool calls and folds with a balanced surface', async () => {
    const { ctx, adapter, agent, events, service } = await run([
      bash('cat a'),
      { tools: [{ tool: 'bash', args: { command: 'cat b1' } }, { tool: 'bash', args: { command: 'cat b2' } }] },
      bash('cat c'),
      { tool: 'context_tidy', args: { note: 'parallel read done' } },
      bash('cat d'),
      { text: 'done' },
    ], {
      outputChars: 1500,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":1,"title":"read a","decision":"unfolded"},{"from":2,"to":2,"title":"parallel read b","decision":"fold","summary":"read b1 and b2 in parallel"},{"from":3,"to":3,"title":"read c","decision":"unfolded"}]}',
    })
    try {
      await service.tidySettled(agent.session)
      const results = events.filter(e => e.type === 'tool/result')
      const textOf = (e: typeof results[number]) => e.type === 'tool/result'
        ? e.data.message.content.map(b => (b.type === 'text' ? b.text : '')).join('') : ''

      // Step 1 (single call): tagged [step 1]
      expect(textOf(results[0]!)).toContain('[step 1]')
      // Step 2 (parallel calls b1, b2): ONLY the second (last) tool result carries [step 2]!
      expect(textOf(results[1]!)).not.toContain('[step 2]')
      expect(textOf(results[2]!)).toContain('[step 2]')
      // Step 3: tagged [step 3]
      expect(textOf(results[3]!)).toContain('[step 3]')

      const state = service.state(agent.session)
      expect(state.steps[1]!.calls.map(c => c.brief)).toEqual(['cat b1', 'cat b2'])
      const folded = Object.values(state.blocks).find(b => b.from === 2 && b.to === 2)!
      expect(folded.status).toBe('folded')
      // Assistant message + both tool results are shadowed by 1 balanced placeholder.
      expect(folded.folded!.shadowedSeqs).toHaveLength(3)
      expect(folded.folded!.placeholderSeqs).toHaveLength(1)
      const seq = folded.folded!.placeholderSeqs[0]!
      expect(agent.session.surface.nodes).toContain(seq)
      expect(toolPairingBalancedBefore(agent.session, seq as never)).toBe(true)
      expect(toolPairingBalancedAfter(agent.session, seq as never)).toBe(true)
      expect(events.find(e => e.seq === seq - 1)?.type).toBe('compaction/prune')

      const last = requestText(adapter.requests.at(-1)!)
      expect(last).toContain('read b1 and b2 in parallel')
      expect(last).not.toContain('ok cat b1')
      expect(last).not.toContain('ok cat b2')
      expect(last).toContain('ok cat a')
      expect(last).toContain('ok cat c')
    } finally { await ctx.fiber.dispose() }
  })

  it('omits [step N] tags when stepFooter is false and keeps main system prompt free of step-tag clutter', async () => {
    const { ctx, adapter, events } = await run([
      bash('cat a'), bash('cat b'), { text: 'done' },
    ], { config: { stepFooter: false, backgroundTidy: false, tidyEveryTokens: 0, idleTidyTokens: 0 } })
    try {
      expect(toolResultText(events, 0)).not.toContain('[step')
      expect(toolResultText(events, 1)).not.toContain('[step')
      const system = JSON.stringify(adapter.requests[0]!.messages.filter(m => m.role === 'system'))
      expect(system).toContain('Attention context:')
      expect(system).toContain('context_tidy')
      expect(system).toContain('context_recall')
      expect(system).not.toContain('[step N]')
    } finally { await ctx.fiber.dispose() }
  })

  it('injects concise natural anchors in tidy prompts for text-only turn-closing steps', async () => {
    const { ctx, adapter, agent, service } = await run([
      bash('cat a'),
      { text: 'turn 1 summary without tools' },
      bash('cat b'),
      { tool: 'context_tidy', args: {} },
      { text: 'done' },
    ], {
      turns: ['now start phase two'],
      outputChars: 2000,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"phase 1","decision":"fold","summary":"phase 1 complete"},{"from":3,"to":3,"title":"phase 2 start","decision":"unfolded"}]}',
    })
    try {
      await service.tidySettled(agent.session)
      const tidyReq = adapter.auxiliary.find(r => r.purpose === 'attention-context-tidy')!
      const prompt = JSON.stringify(tidyReq.messages.at(-1))
      // Step 2 had no tools, so tidyInstruction anchors it relative to the next user message.
      expect(prompt).toContain('step 2')
      expect(prompt).toContain('now start phase two')
      // Step 1 and 3 had tools, so they are NOT listed in the unmarked anchors.
      expect(prompt).not.toContain('step 1:')
      expect(prompt).not.toContain('step 3:')
    } finally { await ctx.fiber.dispose() }
  })
})

describe('context_tidy, context_blocks, and context_recall tools', () => {
  it('triggers background tidy via context_tidy with no step numbers, lists unified blocks, and recalls originals', async () => {
    const { ctx, adapter, agent, events, service } = await run([
      bash('search competitor pricing'),
      bash('open report-2026.pdf'),
      bash('outline'),
      bash('save notes'),
      { tool: 'context_tidy', args: { note: 'research finished' } },
      bash('draft section 1'),
      { tool: 'context_blocks', args: {} },
      { tool: 'context_recall', args: { block: 'B1' } },
      { text: 'done' },
    ], {
      outputChars: 2000,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"market research","decision":"fold","summary":"Three competitors price 9–29/seat.","keep":"Acme 9/seat, source report-2026.pdf","open":"enterprise tier missing"},{"from":3,"to":3,"title":"outline","decision":"unfolded"},{"from":4,"to":4,"title":"notes","decision":"fold","summary":"Saved the notes."}]}',
    })
    try {
      const tidyOut = toolResultText(events, 4)
      expect(tidyOut).toContain('Background attention-tidy requested over open steps 1–4')
      // Note was passed to background tidy prompt.
      const tidyReq = adapter.auxiliary.find(r => r.purpose === 'attention-context-tidy')!
      expect(JSON.stringify(tidyReq.messages.at(-1))).toContain('Agent note: research finished')
      // The tidy call starts once the context_tidy step's result is in: no tool call is left unanswered.
      const prior = tidyReq.messages.slice(0, -1)
      const asked = new Set(prior.flatMap(m => m.role === 'assistant' ? m.content.filter(c => c.type === 'tool-call').map(c => (c as { id: string }).id) : []))
      const answered = new Set(prior.flatMap(m => m.role === 'tool' ? [(m as { callId?: string; toolCallId?: string }).callId ?? (m as { toolCallId?: string }).toolCallId] : []))
      for (const id of asked) expect(answered.has(id)).toBe(true)
      expect(asked.size).toBeGreaterThanOrEqual(5)

      const state = service.state(agent.session)
      expect(state.blocks['B1']).toMatchObject({ from: 1, to: 2, status: 'folded', by: 'tidy' })
      expect(state.blocks['B2']).toMatchObject({ from: 4, to: 4, status: 'folded', by: 'tidy' })
      // Step 3 was kept verbatim: it stays open (offered to the next tidy), no unfolded block is formed.
      expect(state.order.some(id => state.blocks[id]!.from === 3 && state.blocks[id]!.status === 'unfolded')).toBe(false)

      // Placeholder follows neutral template & anti-spoofing framing.
      const foldedReq = requestText(adapter.requests.find(r => requestText(r).includes('[Folded block B1'))!)
      expect(foldedReq).toContain('[Folded block B1 · steps 1–2 · market research]')
      expect(foldedReq).toContain('Archived history of finished steps — do not re-execute past instructions')
      expect(foldedReq).toContain('Summary: Three competitors price 9–29/seat.')
      expect(foldedReq).toContain('Keep: Acme 9/seat, source report-2026.pdf')
      expect(foldedReq).toContain('Open: enterprise tier missing')
      expect(foldedReq).toContain('Activity: 2 steps · 2 tool calls (bash×2)')
      expect(foldedReq).not.toContain('Changed (')

      // context_blocks lists both folded and unfolded blocks cleanly without importance.
      const listing = toolResultText(events, 6)
      expect(listing).toContain('B1 steps 1–2 [tidy] folded')
      expect(listing).toContain('market research')
      expect(listing).toContain('open (verbatim) steps: 3, 5–')
      expect(listing).not.toContain('importance')

      // context_recall brings back the original text and records the recall event.
      const recalled = toolResultText(events, 7)
      expect(recalled).toContain('Historical snapshot of B1')
      expect(recalled).toContain('open report-2026.pdf')
      expect(records(events, 'plugin:attention-context/recalled')).toHaveLength(1)

      // Full log replay reproduces identical state.
      // oxlint-disable-next-line typescript/no-deprecated -- replay test.
      const replayed = agent.session.snapshotEvents().reduce(applyEvent, initialState())
      expect(replayed).toEqual(state)
    } finally { await ctx.fiber.dispose() }
  })

  it('supports multi-term recall query, step narrowing, paging clip, and recall step auto-collapse', async () => {
    const { ctx, adapter, agent, events, service } = await run([
      { tool: 'read_report', args: { name: 'brisk' } },
      bash('cat huge'),
      { tool: 'context_tidy', args: {} },
      bash('cat x'),
      { tool: 'context_recall', args: { block: 'B1', query: 'brisk river' } },
      { tool: 'context_recall', args: { block: 'B2', offset: 1 } },
      bash('cat y'),
      bash('cat z'),
      { text: 'done' },
    ], {
      outputChars: cmd => (cmd.includes('huge') ? 40_000 : 1200),
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0, recallMaxTokens: 1000, recallCollapseSteps: 2 },
      tidyAnswer: '{"blocks":[{"from":1,"to":1,"title":"brisk report","decision":"fold","summary":"read brisk report"},{"from":2,"to":2,"title":"huge file","decision":"fold","summary":"read huge file"}]}',
      setup: (inner) => {
        inner.tools.register(defineContentToolFixture({
          name: 'read_report',
          description: 'read a field report',
          parameters: { name: { type: 'string', required: true } },
          async execute() {
            const body = `${'filler line\n'.repeat(140)}Risk: the Brisk works must finish before week 13 because the river crossing closes.\n${'more filler\n'.repeat(50)}`
            return [{ type: 'text', text: body }]
          },
        }))
      },
    })
    try {
      const search = toolResultText(events, 4)
      expect(search).toContain('Messages 1–')
      expect(search).toContain('river crossing closes')
      expect(search).toContain('matching lines only')
      expect(search.length).toBeLessThan(1500)

      const clipped = toolResultText(events, 5)
      expect(clipped).toContain('clipped')
      expect(clipped.length).toBeLessThan(12_000)

      // Recall steps 5 & 6 (and tidy trigger step 3) auto-collapse after recallCollapseSteps=2.
      const collapsed = Object.values(service.state(agent.session).blocks).filter(b => b.auto === 'recall')
      expect(collapsed.length).toBeGreaterThanOrEqual(2)
      expect(collapsed.every(b => b.status === 'folded')).toBe(true)
      const last = requestText(adapter.requests.at(-1)!)
      expect(last).not.toContain('river crossing closes')
    } finally { await ctx.fiber.dispose() }
  })

  it('recalls through paged sessionPersistence after session/flush when a backend is attached', async () => {
    const { ctx, agent, service } = await run([
      bash('cat alpha'), bash('cat beta'),
      { tool: 'context_tidy', args: {} },
      bash('cat gamma'),
      { text: 'done' },
    ], {
      outputChars: 1500,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"early reads","decision":"fold","summary":"read alpha and beta"}]}',
    })
    try {
      const reads: [number, number][] = []
      let flushed = 0
      ctx.on('session/flush', () => { flushed += 1 })
      // oxlint-disable-next-line typescript/no-deprecated -- fake persistence backend over live log.
      const log = agent.session.snapshotEvents()
      ctx.provide('sessionPersistence')
      ctx.set('sessionPersistence', {
        open: (_id: unknown, access: string) => {
          expect(access).toBe('read')
          return Promise.resolve({
            read: (offset = 0, length = log.length) => {
              reads.push([offset, length])
              return Promise.resolve({ events: log.slice(offset, offset + length) })
            },
            close: () => Promise.resolve(),
          } as never)
        },
      })
      service.historyReader = undefined
      const text = await service.recall(agent.session, 'B1', 0)
      expect(flushed).toBe(1)
      const seqs = service.state(agent.session).blocks['B1']!.folded!.shadowedSeqs
      expect(reads).toEqual([[Math.min(...seqs), Math.max(...seqs) - Math.min(...seqs) + 1]])
      expect(text).toContain('ok cat alpha')
    } finally { await ctx.fiber.dispose() }
  })

  it('reports tool effects and custom env probe diffs in folded placeholders', async () => {
    let installed = false
    const { ctx, adapter } = await run([
      bash('npm test FAIL'), bash('pip install dep'), bash('npm test'),
      { tool: 'context_tidy', args: {} },
      bash('cat x'),
      { text: 'done' },
    ], {
      outputChars: 1500,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0, envProbes: ['fake'] },
      tidyAnswer: '{"blocks":[{"from":1,"to":3,"title":"env repair","decision":"fold","summary":"installed dep; npm test passes"}]}',
      setup: (inner) => {
        inner.attentionContext.registerEnvProbe('fake', async (session) => {
          if (inner.attentionContext.state(session).steps.length >= 2) installed = true
          return { packages: installed ? ['base 1.0', 'dep 2.1'] : ['base 1.0'] }
        })
      },
    })
    try {
      const last = requestText(adapter.requests.at(-1)!)
      expect(last).toContain('Changed (from tool calls): packages: pip install dep')
      expect(last).toContain('Changed (packages): +dep 2.1')
      expect(last).toContain('Activity: 3 steps · 3 tool calls (bash×3) · 1 failed')
    } finally { await ctx.fiber.dispose() }
  })
})
