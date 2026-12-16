/**
 * Tests for wire projection (`attentionContext`), `/attention` slash command,
 * Web Client UI (`client.js`), fork inheritance, auxiliary spend ledger, and `inspect-session.mjs`.
 */
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import CommandsPlugin from '@deepseek-ai/dsh-commands'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentTool from '@deepseek-ai/dsh-tool-subagent'
import { SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-data'
import {
  applyEvent, createAttentionContextProjection, formatStatus, formatStrategy, initialState, PROJECTION_KEY,
} from '../src/index.ts'
import type { AttentionContextWireView } from '../src/index.ts'
import { run } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })

describe('wire projection (attentionContext)', () => {
  it('publishes summary-excluded wire view with Object.is reference stability across internal-only events', async () => {
    const def = createAttentionContextProjection()
    expect(PROJECTION_KEY).toBe('attentionContext')
    expect(def.wire.summary).toBe(false)

    let state = initialState()
    const v0 = def.wire.view(state)
    expect(def.wire.viewSchema.parse(v0)).toEqual(v0)

    state = applyEvent(state, { type: 'step/start', seq: SessionSeq(1), time: 1, data: {} } as unknown as SessionEvent)
    const v1 = def.wire.view(state)
    expect(v1).not.toBe(v0)
    expect(v1.currentStep).toBe(1)

    // Internal-only tool/call only mutates pendingCalls -> MUST reuse exact same reference!
    state = applyEvent(state, {
      type: 'tool/call', seq: SessionSeq(2), time: 2,
      data: { callId: 'c1', name: 'bash', arguments: '{"command":"ls"}' },
    } as unknown as SessionEvent)
    const v2 = def.wire.view(state)
    expect(v2).toBe(v1)

    const { ctx, agent } = await run([
      bash('cat a'),
      bash('cat b'),
      { tool: 'context_tidy', args: {} },
      bash('cat c'),
      { text: 'done' },
    ], {
      outputChars: 1500,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":1,"title":"read a","decision":"unfolded"},{"from":2,"to":2,"title":"read b","decision":"fold","summary":"Read file b."}]}',
    })
    try {
      expect(ctx.sessionProjections.summaryKeys().has('attentionContext')).toBe(false)
      const snap = ctx.sessionProjections.snapshot(agent.session)
      const wire = snap.values.attentionContext!
      expect(wire).toBeDefined()
      expect(wire.currentStep).toBe(5)
      expect(wire.strategy.compactRatio).toBe(0.7)
      const b1 = wire.blocks.find(b => b.id === 'B1')!
      expect(b1).toMatchObject({ from: 2, to: 2 })
      expect(b1.toolCount).toBe(1)
      expect(b1.status).toBe('folded')
      expect(b1.currentTokens).toBe(b1.placeholderTokens)
      // Step 1 was kept verbatim: it stays open, not a block.
      expect(wire.blocks.some(b => b.from === 1)).toBe(false)
      expect(wire.totals.tailTokens).toBeGreaterThan(200)
      expect(def.wire.viewSchema.parse(wire)).toEqual(wire)
    } finally { await ctx.fiber.dispose() }
  })
})

describe('human /attention slash command', () => {
  it('supports status, strategy, show, fold (unfolded -> folded), recall (with --deep, non-recording), tidy, and error help', async () => {
    const { ctx, agent, service } = await run([
      bash('cat alpha'), bash('cat beta'), bash('cat gamma'), bash('cat epsilon'),
      { tool: 'context_tidy', args: {} },
      bash('cat delta'),
      { text: 'done' },
    ], {
      outputChars: 1500,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"early reads","decision":"fold","summary":"read alpha and beta","keep":"alpha=1, beta=2"},{"from":3,"to":3,"title":"gamma check","decision":"unfolded"},{"from":4,"to":4,"title":"epsilon","decision":"fold","summary":"read epsilon"}]}',
      setup: async (inner) => { await inner.plugin(CommandsPlugin) },
    })
    try {
      const exec = async (line: string) => {
        const res = await ctx.commands.execute(agent, line, [], new AbortController().signal)
        expect(res).toBeDefined()
        return res!.result
      }

      const status = await exec('/attention')
      expect(status.kind).toBe('success')
      expect(status.text).toContain('B1')
      expect(status.text).toContain('B2')
      expect(status.text).toContain('open steps 3')

      const strat = await exec('/attention strategy')
      expect(strat.kind).toBe('success')
      expect(strat.text).toContain('Active Strategy')
      expect(strat.text).toContain('Compaction')

      const detail = await exec('/attention B1')
      expect(detail.kind).toBe('success')
      expect(detail.text).toContain('Keep: alpha=1, beta=2')

      // Recall B1 originals without incrementing model recall count (supports --deep and --offset=N).
      const recalled = await exec('/attention recall B1 --deep alpha')
      expect(recalled.kind).toBe('success')
      expect(recalled.text).toContain('ok cat alpha')
      const paged = await exec('/attention recall B1 --offset=2')
      expect(paged.kind).toBe('success')
      expect(paged.text).toContain('Messages 3–')
      expect(service.state(agent.session).blocks['B1']!.recalls).toBe(0)

      // Force-fold open step 3 immediately (it becomes block B3).
      const folded = await exec('/attention fold 3')
      expect(folded.kind).toBe('success')
      expect(folded.text).toContain('folded immediately')
      expect(service.state(agent.session).blocks['B3']!).toMatchObject({ from: 3, to: 3, status: 'folded', by: 'user' })
      expect(service.state(agent.session).blocks['B3']!.folded?.trigger).toBe('forced')
      const notOpen = await exec('/attention fold 1-2')
      expect(notOpen.kind).toBe('error')

      // Unknown subcommand returns usage error.
      const bad = await exec('/attention bogus')
      expect(bad.kind).toBe('error')
      expect(bad.text).toContain('Usage: /attention')

      expect(formatStatus(service.inspect(agent.session))).toContain('B1')
      expect(formatStrategy(service.inspect(agent.session))).toContain('natural anchoring')
    } finally { await ctx.fiber.dispose() }
  })
})

describe('Web Client UI bundle (client.js)', () => {
  it('registers conversation.view under dsh-attention-context, renders unified unfolded/folded views & fork banner, and invokes /attention', async () => {
    const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
    let registeredModule: { id: string; factory: (req: (name: string) => unknown) => { inject: string[]; apply: (ctx: unknown) => void } } | undefined
    const sandbox = {
      window: {
        __ModuleLoader__: {
          load(mod: typeof registeredModule) { registeredModule = mod },
        },
      },
    }
    vm.runInNewContext(src, sandbox)
    expect(registeredModule?.id).toBe('dsh-attention-context')

    const fakeReact = {
      Fragment: 'Fragment',
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({ type, props, children }),
      useState: <T,>(init: T | (() => T)) => [typeof init === 'function' ? (init as () => T)() : init, () => {}],
      useMemo: <T,>(fn: () => T) => fn(),
    }
    const plugin = registeredModule!.factory((name) => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require: ${name}`)
    })
    expect(plugin.inject).toEqual(['slots', 'locale'])

    const locales: Record<string, { en: Record<string, string>; zh: Record<string, string> }> = {}
    const slotEntries: { name: string; options: Record<string, unknown>; component: (props: Record<string, unknown>) => unknown }[] = []
    const executed: string[] = []
    const mockCtx = {
      effect: (fn: () => unknown) => fn(),
      locale: {
        register: (ns: string, dicts: { en: Record<string, string>; zh: Record<string, string> }) => { locales[ns] = dicts },
        bind: (ns: string) => (key: string) => locales[ns]?.en?.[key] ?? key,
      },
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown) => {
          slotEntries.push({ name: String(options['name']), options, component })
        },
      },
      get: (name: string) => (name === 'remote.commands'
        ? { execute: async (_sid: string, line: string) => { executed.push(line); return { ok: true, value: { result: { kind: 'success', text: 'ok' } } } } }
        : undefined),
    }

    plugin.apply(mockCtx)
    expect(slotEntries.map(e => e.name)).toEqual(['conversation.view'])

    const viewEntry = slotEntries[0]!
    const viewInjected = (viewEntry.options['inject'] as (sid: string) => { runCommand: (cmd: string) => Promise<{ ok: boolean; text: string }> })('s1')
    const cmdRes = await viewInjected.runCommand('/attention status')
    expect(cmdRes).toEqual({ ok: true, text: 'ok' })
    expect(executed).toEqual(['/attention status'])

    const emptyWire = createAttentionContextProjection().wire.view(initialState())
    const renderedEmptyEn = JSON.stringify(viewEntry.component({
      useProjection: (key: string) => (key === 'attentionContext' ? emptyWire : undefined),
      t: (k: string) => locales['attentionContext']?.en?.[k] ?? k,
      runCommand: viewInjected.runCommand,
    }))
    // Dynamically tracks DSH conversation width handle & container queries (never hardcoded 900px).
    expect(renderedEmptyEn).toContain('--dsh-chat-content-width')
    expect(renderedEmptyEn).toContain('--dsh-composer-side-clearance')
    expect(renderedEmptyEn).toContain('container-type: inline-size')
    expect(renderedEmptyEn).toContain('@container (max-width: 620px)')
    expect(renderedEmptyEn).toContain('--dsw-alias-bg-base')
    expect(renderedEmptyEn).not.toContain('max-width: 900px')
    // Clean empty state without flooding screen with auto-opened strategy sheet.
    expect(renderedEmptyEn).toContain('No blocks partitioned yet')
    expect(renderedEmptyEn).not.toContain('Active attention & compaction strategy')

    const renderedEmptyZh = JSON.stringify(viewEntry.component({
      useProjection: (key: string) => (key === 'attentionContext' ? emptyWire : undefined),
      t: (k: string) => locales['attentionContext']?.zh?.[k] ?? k,
      runCommand: viewInjected.runCommand,
    }))
    expect(renderedEmptyZh).toContain('当前会话尚未完成首轮分块')
    expect(renderedEmptyZh).toContain('立即整理')
    expect(renderedEmptyZh).toContain('策略')

    const richWire: AttentionContextWireView = {
      ...emptyWire,
      currentStep: 20,
      organizedThroughStep: 15,
      cache: { reported: 18, hits: 17, lastInput: 20_000, lastRead: 19_200 },
      totals: { blocks: 3, folded: 1, unfolded: 1, absorbed: 1, savedTokens: 12_000, tailTokens: 3_400, recalls: 1 },
      overhead: { tidyCalls: 2, compactCalls: 1, inputCached: 26_400, inputUncached: 1_400, output: 3_200, estimatedCalls: 0 },
      inheritance: { mode: 'fork', throughStep: 10, inheritedBlockCount: 2 },
      blocks: [
        {
          id: 'B1', from: 1, to: 5, title: 'Early setup', by: 'tidy', status: 'absorbed', inherited: true,
          absorbedBy: 'B2', trigger: 'tidy', shadowedTokens: 4000, placeholderTokens: 400, savedTokens: 3600, currentTokens: 400, recalls: 0,
        },
        {
          id: 'B2', from: 1, to: 10, title: 'phase 1 rollup', by: 'harness', auto: 'global', status: 'folded', inherited: true,
          summary: 'Compacted early work.', trigger: 'global', shadowedTokens: 9600, placeholderTokens: 1200, savedTokens: 8400, currentTokens: 1200,
          recalls: 1, toolCount: 9, changes: ['edit inv.py'], userQuotes: 2,
        },
        {
          id: 'B3', from: 11, to: 15, title: 'Active parser spec', by: 'tidy', status: 'unfolded',
          currentTokens: 2800, recalls: 0, toolCount: 4,
        },
      ],
    }
    const renderedRichZh = JSON.stringify(viewEntry.component({
      useProjection: (key: string) => {
        if (key === 'attentionContext') return richWire
        if (key === 'contextPressure') return { usedTokens: 42_000, projectedTokens: 42_000, contextWindow: 128_000 }
        return undefined
      },
      t: (k: string) => locales['attentionContext']?.zh?.[k] ?? k,
      runCommand: viewInjected.runCommand,
    }))
    // Context occupancy gauge & global compaction trigger line.
    expect(renderedRichZh).toContain('上下文水位与全局压缩线')
    expect(renderedRichZh).toContain('42.0K / 128.0K')
    expect(renderedRichZh).toContain('全局压缩线')
    // Attention map with token-share vs step-order toggle.
    expect(renderedRichZh).toContain('注意力分块分布')
    expect(renderedRichZh).toContain('按 Token 占比')
    expect(renderedRichZh).toContain('按步骤')
    // Transparent Token ROI & Spend Ledger: saved, main cache, cached input, uncached input, output, real total.
    expect(renderedRichZh).toContain('折叠净节省上下文')
    expect(renderedRichZh).toContain('−12.0K')
    expect(renderedRichZh).toContain('主会话缓存命中：96%')
    expect(renderedRichZh).toContain('为了折叠/压缩额外花费')
    expect(renderedRichZh).toContain('26.4K')
    expect(renderedRichZh).toContain('占额外输入 95%')
    expect(renderedRichZh).toContain('真实未缓存消耗合计：4.6K（未命中输入 1.4K + 输出 3.2K）')
    // Top bar actions including /compact.
    expect(renderedRichZh).toContain('立即整理')
    expect(renderedRichZh).toContain('全局压缩')
    // Fork inheritance & decluttered cards with unfolded verbatim token count.
    expect(renderedRichZh).toContain('Fork 子会话')
    expect(renderedRichZh).toContain('继承自主会话')
    expect(renderedRichZh).toContain('原话 ×2')
    expect(renderedRichZh).toContain('占 ~2.8K 原文')
    expect(renderedRichZh).toContain('Active parser spec')
    expect(renderedRichZh).toContain('新增展开区（待下次整理）')
    expect(renderedRichZh).toContain('约 3.4K 原文')
    // Multi-level explicit action labels exist in Chinese locale.
    expect(locales['attentionContext']?.zh?.['action.foldNow']).toBe('手动折叠')
    expect(locales['attentionContext']?.zh?.['action.childDir']).toBe('查看子块目录')
    expect(locales['attentionContext']?.zh?.['action.deepOriginals']).toBe('穿透查底层原文')
    // Absorbed B1 hidden under default 'active' filter.
    expect(renderedRichZh).not.toContain('Early setup')
    // No legacy spawn handoff labels or importance badges.
    expect(renderedRichZh).not.toContain('摘要交接')
    expect(renderedRichZh).not.toContain('高重要度')
  })
})

describe('Auxiliary spend ledger & fork inheritance', () => {
  it('tracks auxiliary tidy and compaction token spend end-to-end', async () => {
    let state = initialState()
    state = applyEvent(state, {
      type: 'plugin:attention-context/aux-usage', ignorable: true, seq: SessionSeq(1), time: 1,
      data: { kind: 'tidy', inputCached: 18_000, inputUncached: 650, output: 1_200 },
    } as unknown as SessionEvent)
    state = applyEvent(state, {
      type: 'plugin:attention-context/aux-usage', ignorable: true, seq: SessionSeq(2), time: 2,
      data: { kind: 'compact', inputCached: 24_000, inputUncached: 900, output: 3_100 },
    } as unknown as SessionEvent)
    expect(state.overhead).toEqual({
      tidyCalls: 1, compactCalls: 1, inputCached: 42_000, inputUncached: 1_550, output: 4_300, estimatedCalls: 0,
    })

    const { ctx, agent, service } = await run([
      bash('cat a'), bash('cat b'), bash('cat c'), bash('cat d'),
      bash('cat e'), bash('cat f'), bash('cat g'), bash('cat h'), { text: 'done' },
    ], {
      outputChars: 4500,
      contextWindow: 7000,
      config: { backgroundTidy: true, tidyEveryTokens: 1500, compactRatio: 0.7, compactKeepRatio: 0.1, compactHeadroomTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"read ab","decision":"fold","summary":"Read a and b."}]}',
    })
    try {
      await service.tidySettled(agent.session)
      const st = service.state(agent.session)
      expect(st.overhead.tidyCalls).toBeGreaterThanOrEqual(1)
      expect(st.overhead.compactCalls).toBeGreaterThanOrEqual(1)
      expect(st.overhead.inputCached + st.overhead.inputUncached).toBeGreaterThan(0)
      expect(st.overhead.output).toBeGreaterThan(0)
      const snap = ctx.sessionProjections.snapshot(agent.session)
      expect(snap.values.attentionContext!.overhead).toEqual(st.overhead)
    } finally { await ctx.fiber.dispose() }
  })

  it('marks forked session blocks as inherited and resets child overhead at fork boundary', async () => {
    const { ctx, agent, service } = await run([
      bash('cat a'), bash('cat b'),
      { tool: 'context_tidy', args: {} },
      bash('cat c'),
      { text: 'done' },
    ], {
      outputChars: 2000,
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"parent block","decision":"fold","summary":"Parent work."}]}',
    })
    try {
      await service.tidySettled(agent.session)
      const parentState = service.state(agent.session)
      expect(parentState.blocks['B1']?.status).toBe('folded')
      expect(parentState.overhead.tidyCalls).toBeGreaterThanOrEqual(1)
      const source = agent.session.readonlyView()
      const data = await source.fork(SessionId('attention-context-fork'), { at: SessionSeq(source.seq - 1) })
      const forked = ctx.sessions.prepare(data, { mode: 'create' })
      const childSnap = ctx.sessionProjections.snapshot(forked)
      const wire = childSnap.values.attentionContext!
      expect(wire.inheritance).toMatchObject({ mode: 'fork', throughStep: parentState.steps.length, inheritedBlockCount: 1 })
      expect(wire.blocks.find(b => b.id === 'B1')?.inherited).toBe(true)
      expect(wire.overhead).toEqual({ tidyCalls: 0, compactCalls: 0, inputCached: 0, inputUncached: 0, output: 0, estimatedCalls: 0 })
    } finally { await ctx.fiber.dispose() }
  })

  it('marks subagent-fork-in-process inherited blocks via inheritedEventCount (without session/end-seed)', async () => {
    const childSnapshots = new Map<string, AttentionContextWireView>()
    const { ctx, agent } = await run([
      bash('cat a'), bash('cat b'),
      { tool: 'context_tidy', args: {} },
      bash('cat c'),
      { text: 'turn 1 complete' },
      { tool: 'subagent', args: { description: 'fork-worker', prompt: 'Continue from inherited context.' } },
      { text: 'fork child done' },
      { text: 'turn 2 complete' },
    ], {
      outputChars: 2000,
      turns: ['now spawn a forked worker'],
      config: { backgroundTidy: true, tidyEveryTokens: 0, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"parent work","decision":"fold","summary":"Parent setup complete."}]}',
      workingDirectory: true,
      persist: true,
      setup: async (inner) => {
        await inner.plugin(SubagentRuntime)
        await inner.plugin(SubagentFork, { providerName: 'fork' })
        await inner.plugin(SubagentTool, { provider: 'fork' })
        inner.on('session/event', (session) => {
          if (session.header.parentSession !== undefined) {
            const view = inner.sessionProjections.snapshot(session).values.attentionContext
            if (view !== undefined) childSnapshots.set(session.id, view)
          }
        })
      },
    })
    try {
      const views = [...childSnapshots.values()]
      expect(views.length).toBeGreaterThanOrEqual(1)
      const forkView = views.find(v => v.inheritance?.mode === 'fork')
      expect(forkView).toBeDefined()
      expect(forkView!.inheritance!.parentSession).toBe(agent.session.id)
      expect(forkView!.inheritance!.inheritedBlockCount).toBe(1)
      expect(forkView!.blocks.find(b => b.id === 'B1')?.inherited).toBe(true)
      expect(forkView!.overhead).toEqual({ tidyCalls: 0, compactCalls: 0, inputCached: 0, inputUncached: 0, output: 0, estimatedCalls: 0 })
    } finally { await ctx.fiber.dispose() }
  })
})

describe('CLI inspect-session.mjs', () => {
  it('replays an attention-context JSONL session log and outputs structured JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ac-inspect-'))
    const logPath = join(dir, 'session.jsonl')
    const scriptPath = fileURLToPath(new URL('../scripts/inspect-session.mjs', import.meta.url))
    try {
      const events = [
        { seq: 1, type: 'step/start', data: {}, timestamp: 1000 },
        {
          seq: 2,
          type: 'assistant/message',
          data: {
            message: { role: 'assistant', content: [{ type: 'text', text: 'Ran pytest.' }] },
            usage: { inputTokens: 100, cacheReadTokens: 900, cacheWriteTokens: 0, outputTokens: 40 },
          },
          timestamp: 1100,
        },
        { seq: 3, type: 'plugin:attention-context/block', ignorable: true, data: { blockId: 'B1', from: 1, to: 1, title: 'pytest run', by: 'tidy', decision: 'fold', summary: 'Ran pytest.' }, timestamp: 1400 },
        { seq: 4, type: 'plugin:attention-context/folded', ignorable: true, data: { blockId: 'B1', shadowedSeqs: [2], placeholderSeqs: [5], trigger: 'tidy', shadowedTokens: 600, placeholderTokens: 90 }, timestamp: 1500 },
      ]
      writeFileSync(logPath, events.map(e => JSON.stringify(e)).join('\n') + '\n')
      const out = execFileSync(process.execPath, [scriptPath, logPath, '--json'], { encoding: 'utf8' })
      const parsed = JSON.parse(out) as {
        steps: number
        organizedThroughStep: number
        totalSavedTokens: number
        cache: { hits: number; reported: number; lastInput: number; lastRead: number }
        blocks: { id: string; status: string }[]
      }
      expect(parsed.steps).toBe(1)
      expect(parsed.organizedThroughStep).toBe(1)
      expect(parsed.totalSavedTokens).toBe(510)
      expect(parsed.cache.hits).toBe(1)
      expect(parsed.cache.reported).toBe(1)
      expect(parsed.cache.lastInput).toBe(1000)
      expect(parsed.cache.lastRead).toBe(900)
      expect(parsed.blocks).toHaveLength(1)
      expect(parsed.blocks[0]).toMatchObject({ id: 'B1', status: 'folded' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
