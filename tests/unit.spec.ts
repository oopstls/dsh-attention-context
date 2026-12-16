import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { load } from 'js-yaml'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import AttentionContext, {
  applyEvent, briefArguments, callKind, commandEffects, DEFAULTS,
  incrementObjection, initialState, parseCompactionAnswer, parseTidyAnswer,
  pathMatches, toolEffects, unmarkedStepAnchors,
} from '../src/index.ts'
import type { AttentionContextState, StepFact } from '../src/index.ts'

const event = (seq: number, type: string, data: unknown, extra: Record<string, unknown> = {}): SessionEvent =>
  ({ type, seq: SessionSeq(seq), time: 0, data, ignorable: true, ...extra }) as unknown as SessionEvent

describe('projection', () => {
  it('skips malformed records instead of throwing', () => {
    const state = initialState()
    expect(applyEvent(state, event(0, 'plugin:attention-context/block', { blockId: 'B1' }))).toBe(state)
    expect(applyEvent(state, event(0, 'plugin:attention-context/decide', { blockId: 'nope', decision: 'unfolded' }))).toBe(state)
    expect(applyEvent(state, event(0, 'plugin:other/thing', {}))).toBe(state)
  })

  it('tracks unified block statuses (unfolded, folded, absorbed) and organizedThroughStep', () => {
    let state = initialState()
    state = applyEvent(state, event(1, 'plugin:attention-context/block', {
      blockId: 'B1', from: 1, to: 2, title: 'spec', by: 'tidy', decision: 'unfolded',
    }))
    expect(state.nextBlock).toBe(2)
    expect(state.blocks['B1']).toMatchObject({ status: 'unfolded', from: 1, to: 2 })
    expect(state.organizedThroughStep).toBe(2)

    // User/manual decide can turn an unfolded block into fold-requested with a summary.
    state = applyEvent(state, event(2, 'plugin:attention-context/decide', {
      blockId: 'B1', decision: 'fold', summary: 'read spec', by: 'user',
    }))
    expect(state.blocks['B1']!.request).toMatchObject({ summary: 'read spec', by: 'user' })

    // Landing the fold marks it folded and indexes placeholder -> blockId.
    state = applyEvent(state, event(3, 'plugin:attention-context/folded', {
      blockId: 'B1', shadowedSeqs: [10, 11], placeholderSeqs: [12],
      shadowedTokens: 1200, placeholderTokens: 120, trigger: 'manual',
    }))
    expect(state.blocks['B1']!.status).toBe('folded')
    expect(state.placeholders['12']).toBe('B1')

    // Absorbing B1 into B2 marks B1 absorbed while preserving its own original seqs for layered recall.
    state = applyEvent(state, event(4, 'plugin:attention-context/block', {
      blockId: 'B2', from: 1, to: 4, title: 'compacted', by: 'harness', decision: 'fold', summary: 'all', auto: 'global',
    }))
    state = applyEvent(state, event(5, 'plugin:attention-context/folded', {
      blockId: 'B2', shadowedSeqs: [12, 13], placeholderSeqs: [14],
      shadowedTokens: 2000, placeholderTokens: 200, trigger: 'global',
      absorbed: [{ blockId: 'B1', seqs: [12] }],
    }))
    expect(state.blocks['B1']).toMatchObject({ status: 'absorbed', absorbedBy: 'B2' })
    expect(state.blocks['B1']!.folded?.shadowedSeqs).toEqual([10, 11])
    expect(state.blocks['B2']!.status).toBe('folded')
    expect(state.organizedThroughStep).toBe(4)
  })

  it('tracks lastStepCallId from assistant/message so parallel tool calls tag only the last result', () => {
    let state = initialState()
    state = applyEvent(state, event(1, 'step/start', {}))
    state = applyEvent(state, event(2, 'assistant/message', {
      message: {
        role: 'assistant',
        id: 'a1',
        content: [
          { type: 'tool-call', id: 'call-1', name: 'bash', arguments: '{"command":"ls"}' },
          { type: 'tool-call', id: 'call-2', name: 'bash', arguments: '{"command":"pwd"}' },
        ],
      },
    }, { surfaceOp: 'append' }))
    expect(state.lastStepCallId).toBe('call-2')
    expect(state.steps[0]!.hasTools).toBe(true)

    // Next step with text only clears lastStepCallId and leaves hasTools false.
    state = applyEvent(state, event(3, 'step/start', {}))
    state = applyEvent(state, event(4, 'assistant/message', {
      message: {
        role: 'assistant',
        id: 'a2',
        content: [{ type: 'text', text: 'all done' }],
      },
    }, { surfaceOp: 'append' }))
    expect(state.lastStepCallId).toBe(null)
    expect(state.steps[1]!.hasTools).toBe(false)
  })

  it('moves the tidy watermark only when a tidy call answers, and tracks retry attempts on failures', () => {
    let state = initialState()
    state = applyEvent(state, event(5, 'plugin:attention-context/tidy', { fromStep: 1, snapshotStep: 3, surfaceTokens: 9000, threshold: 4000 }))
    expect(state.tidySeq).toBe(0)
    state = applyEvent(state, event(9, 'plugin:attention-context/tidy-result', {
      tidySeq: 5, fromStep: 1, snapshotStep: 3, error: 'timeout',
    }))
    expect(state).toMatchObject({ tidySeq: 0, pendingTidy: null, tidyRetry: { threshold: 4000, attempts: 1, seq: 5 } })

    state = applyEvent(state, event(12, 'plugin:attention-context/tidy', { fromStep: 1, snapshotStep: 4, surfaceTokens: 10_000, threshold: 4000 }))
    state = applyEvent(state, event(14, 'plugin:attention-context/tidy-result', {
      tidySeq: 12, fromStep: 1, snapshotStep: 4,
      proposals: [{ from: 1, to: 2, title: 't', decision: 'fold', summary: 's' }],
    }))
    expect(state.tidySeq).toBe(12)
    expect(state.pendingTidy).toMatchObject({ tidySeq: 12, fromStep: 1, snapshotStep: 4, proposals: [{ from: 1, to: 2 }] })
    expect(state.tidyRetry).toBe(null)

    state = applyEvent(state, event(15, 'plugin:attention-context/tidy-harvested', { tidySeq: 12, throughStep: 4 }))
    expect(state.pendingTidy).toBe(null)
    expect(state.organizedThroughStep).toBe(4)
  })

  it('clears open compactions on compaction/end and session/end-seed', () => {
    let state = initialState()
    state = applyEvent(state, event(1, 'compaction/start', { compactionId: 'c1', turn: 1 }))
    state = applyEvent(state, event(2, 'compaction/start', { compactionId: 'c2', turn: 1 }))
    expect(state.openCompactions).toEqual(['c1', 'c2'])
    state = applyEvent(state, event(3, 'compaction/end', { compactionId: 'c2', turn: 1 }))
    expect(state.openCompactions).toEqual(['c1'])
    state = applyEvent(state, event(4, 'session/end-seed', {}))
    expect(state.openCompactions).toEqual([])
  })

  it('computes total prompt input from disjoint DSH TokenUsage counts', () => {
    let state = initialState()
    state = applyEvent(state, event(5, 'assistant/message', {
      message: {
        role: 'assistant',
        id: 'a1',
        content: [{ type: 'text', text: 'ok' }],
      },
      usage: { inputTokens: 240, cacheReadTokens: 13_300, cacheWriteTokens: 100, outputTokens: 50 },
    }, { surfaceOp: 'append' }))
    expect(state.cache).toEqual({ reported: 1, hits: 1, lastInput: 13_640, lastRead: 13_300 })
  })

  it('briefs tool arguments including batch recall and deep flag', () => {
    expect(briefArguments('{"command":"npm   test"}')).toBe('npm test')
    expect(briefArguments('{"file_path":"/a/b.ts","content":"..."}')).toBe('/a/b.ts')
    expect(briefArguments('not json')).toBe('not json')
    expect(briefArguments('{"block":"B1","query":"Risk"}')).toBe('B1 "Risk"')
    expect(briefArguments('{"block":"B2","from":3,"to":4}')).toBe('B2 steps 3–4')
    expect(briefArguments('{"blocks":["B1","B3"],"deep":true}')).toBe('B1,B3 deep')
  })

  it('detects DSH bash non-zero exit codes and killed signals even when isError is false', () => {
    let state = initialState()
    let seq = 0
    const step = (command: string, text: string) => {
      const callId = `c${seq}`
      state = applyEvent(state, event(seq += 1, 'step/start', {}))
      state = applyEvent(state, event(seq += 1, 'tool/call', { callId, name: 'bash', arguments: JSON.stringify({ command }) }))
      state = applyEvent(state, event(seq += 1, 'tool/result', {
        turn: 1, step: 1,
        message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text }, { type: 'text', text: `[step ${seq}]` }], isError: false, source: { kind: 'tool', callId }, id: 'x' },
      }, { surfaceOp: 'append' }))
    }
    step('git log --oneline', '[stderr]\nfatal: not a git repository\n[exit code: 128]')
    step('git init', '(no output)')
    step('sleep 100', 'partial\n[killed by signal: SIGTERM]')
    step('cat a.md', 'the line [exit code: 0] is fine')
    expect(state.steps[0]!.calls[0]!.failed).toBe('exit code 128: fatal: not a git repository')
    expect(state.steps[1]!.calls[0]!.failed).toBe(undefined)
    expect(state.steps[2]!.calls[0]!.failed).toBe('killed by signal SIGTERM: partial')
    expect(state.steps[3]!.calls[0]!.failed).toBe(undefined)
  })
})

describe('unmarkedStepAnchors (dual-track step anchoring)', () => {
  it('generates concise natural anchors ONLY for text-only steps without tool calls', () => {
    const state: AttentionContextState = {
      ...initialState(),
      steps: [
        { seq: 2, hasTools: true, calls: [{ name: 'bash', brief: 'ls' }] },
        { seq: 5, hasTools: false, calls: [] },
        { seq: 8, hasTools: true, calls: [{ name: 'bash', brief: 'cat a' }], userPreview: 'now check the invoice parser' },
        { seq: 11, hasTools: false, calls: [] },
      ],
    }
    const anchors = unmarkedStepAnchors(state, 1, 4)
    expect(anchors).toHaveLength(2)
    expect(anchors[0]).toContain('step 2')
    expect(anchors[0]).toContain('now check the invoice parser')
    expect(anchors[1]).toContain('step 4')
    expect(anchors[1]).toContain('final text-only assistant reply')
  })
})

describe('parseTidyAnswer & parseCompactionAnswer', () => {
  it('reads fenced JSON with fold and unfolded decisions (accepting legacy keep as unfolded)', () => {
    const text = 'Here:\n```json\n{"blocks":[{"from":1,"to":2,"title":"  setup ","decision":"fold","summary":" did setup ","keep":"k"},{"from":3,"to":4,"title":"core spec","decision":"unfolded"},{"from":5,"to":5,"decision":"keep"}]}\n```'
    expect(parseTidyAnswer(text)).toEqual([
      { from: 1, to: 2, title: 'setup', decision: 'fold', summary: 'did setup', keep: 'k' },
      { from: 3, to: 4, title: 'core spec', decision: 'unfolded' },
      { from: 5, to: 5, title: 'steps 5–5', decision: 'unfolded' },
    ])
  })

  it('recovers when a model breaks off and restarts its JSON answer', () => {
    const answer = '{"blocks":[{"from":1,"to":3,"title":"Read reports","decision":"fold","summary":"Budge'
      + '\n\n{"blocks":[{"from":1,"to":3,"title":"Read reports","decision":"fold","summary":"Read three reports.","keep":"ARD-4100 {x}","open":""}]}'
    expect(parseTidyAnswer(answer)).toEqual([{
      from: 1, to: 3, title: 'Read reports', decision: 'fold',
      summary: 'Read three reports.', keep: 'ARD-4100 {x}',
    }])
  })

  it('drops malformed entries, enforces strict mode, and caps at 12 proposals', () => {
    const answer = JSON.stringify({
      blocks: [
        { from: 1, to: 2, decision: 'fold', summary: 'ok' },
        { from: 0, to: 2, decision: 'fold', summary: 'bad from' },
        { from: 5, to: 3, decision: 'fold', summary: 'bad order' },
        { from: 1, to: 3, decision: 'fold', summary: '   ' },
        null,
        { from: 3, to: 3, decision: 'unfolded', title: 'keep me' },
      ],
    })
    expect(parseTidyAnswer(answer).map(p => [p.from, p.to, p.decision])).toEqual([
      [1, 2, 'fold'],
      [3, 3, 'unfolded'],
    ])
    expect(() => parseTidyAnswer('{"blocks":[{"from":1,"to":2,"summ', true)).toThrow(/no complete/u)
    expect(parseTidyAnswer('{"blocks":[]}', true)).toEqual([])

    const many = Array.from({ length: 16 }, (_, i) => ({ from: i + 1, to: i + 1, decision: 'fold', summary: `s${i}` }))
    expect(parseTidyAnswer(JSON.stringify({ blocks: many }))).toHaveLength(12)
  })

  it('parses multi-block compaction JSON and falls back cleanly when given plain-text summary', () => {
    const multi = parseCompactionAnswer('{"blocks":[{"from":1,"to":4,"title":"early","decision":"fold","summary":"done"},{"from":5,"to":6,"title":"active spec","decision":"unfolded"}]}')
    expect(multi?.kind).toBe('blocks')
    if (multi?.kind === 'blocks') {
      expect(multi.proposals).toHaveLength(2)
      expect(multi.proposals[1]!.decision).toBe('unfolded')
    }

    const plain = parseCompactionAnswer('Summary of earlier work: fixed parser and verified tests.')
    expect(plain?.kind).toBe('single')
    if (plain?.kind === 'single') {
      expect(plain.summary).toContain('fixed parser')
    }
  })
})

describe('environment effects & path validation', () => {
  it('classifies state-changing commands and tool calls while ignoring reads', () => {
    expect(commandEffects('pip install x')).toEqual([{ kind: 'packages', what: 'pip install x' }])
    expect(commandEffects('git checkout -b f')).toEqual([{ kind: 'vcs', what: 'git checkout -b f' }])
    expect(commandEffects('export A=1')).toEqual([{ kind: 'env', what: 'export A=1' }])
    expect(commandEffects('rm -rf build')).toEqual([{ kind: 'file', what: 'rm -rf build' }])
    expect(commandEffects('cat a')).toEqual([])
    // `>` and separators inside quoted code or a heredoc body are not shell syntax.
    expect(commandEffects('node -e "const a = [1]; if (a.length > 0) console.log(a)"')).toEqual([])
    expect(commandEffects("node --input-type=module - <<'EOF'\nif (x > 1) console.log(x)\nfor (const k of o) { y >> 2 }\nEOF")).toEqual([])
    expect(commandEffects("cat > src/a.js <<'EOF'\nif (x > 1) rm(x)\nEOF\nnode src/a.js")).toEqual([{ kind: 'file', what: "cat > src/a.js <<'EOF'" }])
    expect(commandEffects('echo "a; b > c" > out.txt')).toEqual([{ kind: 'file', what: 'echo "a; b > c" > out.txt' }])
    expect(commandEffects("sed -i 's/a > b/c/' f.ts && A=1 npm install x")).toEqual([
      { kind: 'file', what: "sed -i 's/a > b/c/' f.ts" },
      { kind: 'packages', what: 'npm install x' },
    ])
    expect(toolEffects('write', JSON.stringify({ file_path: '/a/b.txt', content: 'x' }))).toEqual([{ kind: 'file', what: 'write /a/b.txt' }])
    expect(toolEffects('read', JSON.stringify({ file_path: '/a' }))).toEqual([])
    expect(toolEffects('todo_write', JSON.stringify({ todos: [{ content: 'x', status: 'pending' }] }))).toEqual([])
    expect(toolEffects('apply_patch', JSON.stringify({ input: '*** Update File: a.ts' }))).toEqual([{ kind: 'file', what: 'apply_patch' }])
    expect(callKind({ name: 'bash', brief: 'cd /repo && npm test' })).toBe('bash npm test')
  })

  it('matches normalized absolute vs relative paths and detects increment objections', () => {
    expect(pathMatches('/tmp/ws/src/billing.ts', 'pytest src/billing.ts')).toBe(true)
    expect(pathMatches('/tmp/ws/src/billing.ts', 'cat billing.ts')).toBe(true)
    expect(pathMatches('/tmp/ws/src/index.ts', 'cat index.ts')).toBe(false)
    expect(pathMatches('/tmp/ws/src/index.ts', 'cat src/index.ts')).toBe(true)

    const steps: StepFact[] = [
      { seq: 1, calls: [{ name: 'bash', brief: 'npm test', failed: 'x' }] },
      { seq: 2, calls: [{ name: 'write_file', brief: '/tmp/ws/src/billing.ts', effects: [{ kind: 'file', what: 'write_file /tmp/ws/src/billing.ts' }] }] },
      { seq: 3, calls: [{ name: 'bash', brief: 'python3 src/billing.ts' }] },
    ]
    const state: AttentionContextState = { ...initialState(), steps }
    // Running or reading the file the block changed is not an objection; changing it again is.
    expect(incrementObjection(state, { from: 1, to: 2 })).toBeUndefined()
    const edited: StepFact[] = [...steps, { seq: 4, calls: [{ name: 'edit_file', brief: 'src/billing.ts', effects: [{ kind: 'file', what: 'edit_file src/billing.ts' }] }] }]
    expect(incrementObjection({ ...state, steps: edited }, { from: 1, to: 2 })).toContain('billing.ts')
    const failedAgain: StepFact[] = [...steps, { seq: 4, calls: [{ name: 'bash', brief: 'npm test', failed: 'y' }] }]
    expect(incrementObjection({ ...state, steps: failedAgain }, { from: 1, to: 2 })).toContain('failed the same way')
  })
})

describe('install patches & Config metadata', () => {
  it('cordis.patch.yml disables compaction-basic and matches DEFAULTS 1:1', () => {
    const patch = load(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')) as {
      id?: string
      disabled?: boolean
      insert?: { id: string; config: Record<string, unknown> }[]
    }[]
    const disableBasic = patch.find(entry => entry.id === 'compaction-basic')
    expect(disableBasic?.disabled).toBe(true)

    const pluginEntry = patch.flatMap(entry => entry.insert ?? []).find(entry => entry.id === 'attention-context')
    expect(pluginEntry).toBeDefined()
    const config = pluginEntry!.config
    expect(Object.keys(config).sort()).toEqual(Object.keys(DEFAULTS).sort())
    for (const [key, value] of Object.entries(config)) {
      expect([key, value]).toEqual([key, (DEFAULTS as Record<string, unknown>)[key]])
    }
  })

  it('cordis.source.patch.yml disables compaction-basic and loads attention-context from source', () => {
    const patch = load(readFileSync(new URL('../cordis.source.patch.yml', import.meta.url), 'utf8')) as {
      id?: string
      disabled?: boolean
      insert?: { id: string; name: string }[]
    }[]
    expect(patch.find(entry => entry.id === 'compaction-basic')?.disabled).toBe(true)
    const entry = patch.flatMap(e => e.insert ?? []).find(e => e.id === 'attention-context')
    expect(entry?.name).toContain('src/index.ts')
  })

  it('attaches human descriptions to every Config field for DSH Settings UI', () => {
    const dict = (AttentionContext.Config as unknown as { dict: Record<string, { meta?: { description?: string } }> }).dict
    const keys = Object.keys(dict)
    expect(keys.sort()).toEqual(Object.keys(DEFAULTS).sort())
    const missing = keys.filter(k => !dict[k]?.meta?.description || dict[k]!.meta!.description!.trim().length < 8)
    expect(missing).toEqual([])
  })
})
