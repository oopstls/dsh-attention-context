/** Real agent loop, tools, token meter, and projections with a scripted model. */
import { Context } from '@deepseek-ai/cordis'
import { CONTEXT_WINDOW_EXCEEDED_CODE, createUserMessage, LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQuerySqlite from '@deepseek-ai/dsh-session-query-sqlite'
import AttentionContext from '../src/index.ts'
import type { AttentionContextConfig } from '../src/index.ts'

/** One scripted model step: single tool call, parallel tool calls, or final text. */
export type ScriptStep =
  | { readonly tool: string; readonly args: Record<string, unknown> }
  | { readonly tools: readonly { readonly tool: string; readonly args: Record<string, unknown> }[] }
  | { readonly text: string }

/** Plays a fixed script, one entry per model request, and records every request. */
export class ScriptedAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  readonly auxiliary: GenerateOptions[] = []
  tidyAnswer: string | ((options: GenerateOptions, count: number) => string) = '{"blocks":[]}'
  compactAnswer: string | ((options: GenerateOptions, count: number) => string) = 'CHECKPOINT SUMMARY of earlier work'
  /** Compaction answers end as if cut off by the output cap. */
  compactTruncated = false
  tidyFailures = 0
  tidyHangs = 0
  compactFailures = 0
  /** Emit a CONTEXT_WINDOW_EXCEEDED failure on the specified 0-based main request index (once). */
  overflowOnceAtRequest: number | undefined
  private overflowFired = false
  private tidyCount = 0
  private compactCount = 0
  private callSeq = 0

  constructor(private readonly script: readonly ScriptStep[], private readonly contextWindow: number) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, context: { contextWindow: this.contextWindow } })
  }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.purpose !== undefined) {
      this.auxiliary.push(options)
      if (options.purpose === 'attention-context-tidy') {
        if (this.tidyFailures > 0) {
          this.tidyFailures -= 1
          throw new Error('upstream 503')
        }
        if (this.tidyHangs > 0) {
          this.tidyHangs -= 1
          await new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
          })
        }
        const idx = this.tidyCount++
        const text = typeof this.tidyAnswer === 'function' ? this.tidyAnswer(options, idx) : this.tidyAnswer
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      if (this.compactFailures > 0) {
        this.compactFailures -= 1
        throw new Error('compaction llm 500')
      }
      const idx = this.compactCount++
      const text = typeof this.compactAnswer === 'function' ? this.compactAnswer(options, idx) : this.compactAnswer
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'finish', reason: this.compactTruncated ? { kind: 'max-tokens' } : { kind: 'stop' } }
      return
    }
    const n = this.requests.length
    this.requests.push(options)
    if (this.overflowOnceAtRequest === n && !this.overflowFired) {
      this.overflowFired = true
      yield { type: 'finish', reason: { kind: 'error', failure: { code: CONTEXT_WINDOW_EXCEEDED_CODE, message: 'context window exceeded' } } }
      return
    }
    const step = this.script[this.overflowFired && this.overflowOnceAtRequest !== undefined ? n - 1 : n] ?? { text: 'done' }
    if ('text' in step) {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: step.text } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    const list = 'tools' in step ? step.tools : [step]
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i]!
      const id = ToolCallId(`call-${this.callSeq++}`)
      yield { type: 'block-start', index: i, blockType: 'tool-call' }
      yield { type: 'block-end', index: i, block: { type: 'tool-call', id, name: item.tool, arguments: JSON.stringify(item.args) } }
    }
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
  }
}

export function requestText(options: GenerateOptions): string {
  return JSON.stringify(options.messages)
}

export function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

export interface RunOptions {
  readonly config?: AttentionContextConfig
  readonly contextWindow?: number
  readonly outputChars?: number | ((command: string) => number)
  readonly now?: () => number
  readonly tidyAnswer?: string | ((options: GenerateOptions, count: number) => string)
  readonly compactAnswer?: string | ((options: GenerateOptions, count: number) => string)
  readonly tidyFailures?: number
  readonly tidyHangs?: number
  readonly compactFailures?: number
  readonly compactTruncated?: boolean
  readonly overflowOnceAtRequest?: number
  readonly workingDirectory?: boolean
  readonly persist?: boolean
  readonly setup?: (ctx: Context) => Promise<void> | void
  readonly turns?: readonly string[]
  readonly betweenTurns?: (ctx: Context, agent: Agent, completedTurn: number) => Promise<void> | void
}

export async function run(script: readonly ScriptStep[], options: RunOptions = {}) {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx, options.workingDirectory === true ? { workingDirectory: true } : {})
  if (options.persist === true) {
    await ctx.plugin(JsonlSessionPersistence, { root: mkdtempSync(join(tmpdir(), 'attention-context-sessions-')) })
  }
  await ctx.plugin(AgentLoop, { agents: [] })
  if (options.persist === true) await ctx.plugin(SessionQuerySqlite, { path: ':memory:' })
  await ctx.plugin(TokenMeter)
  const adapter = new ScriptedAdapter(script, options.contextWindow ?? 1_000_000)
  ctx.llm.registerAdapter(['mock'], adapter)
  ctx.tools.register(defineContentToolFixture({
    name: 'bash',
    description: 'run a command',
    parameters: { command: { type: 'string', required: true } },
    isConcurrencySafe: () => true,
    async execute(args) {
      const command = String((args as { command: string }).command)
      if (command.includes('FAIL')) throw new Error(`command failed: ${command}`)
      const chars = typeof options.outputChars === 'function' ? options.outputChars(command) : options.outputChars ?? 600
      return [{ type: 'text', text: `ok ${command} ${'x'.repeat(chars)}` }]
    },
  }))
  if (options.tidyAnswer !== undefined) adapter.tidyAnswer = options.tidyAnswer
  if (options.compactAnswer !== undefined) adapter.compactAnswer = options.compactAnswer
  adapter.tidyFailures = options.tidyFailures ?? 0
  adapter.tidyHangs = options.tidyHangs ?? 0
  adapter.compactFailures = options.compactFailures ?? 0
  adapter.compactTruncated = options.compactTruncated ?? false
  adapter.overflowOnceAtRequest = options.overflowOnceAtRequest
  const plugin = await ctx.plugin(AttentionContext, { envProbes: [], backgroundTidy: false, ...options.config })
  if (options.now !== undefined) ctx.attentionContext.now = options.now
  const history = new Map<string, SessionEvent[]>()
  ctx.on('session/event', (session, event) => {
    const log = history.get(session.id) ?? []
    history.set(session.id, log)
    log[event.seq] = event
  })
  if (options.persist !== true) {
    ctx.attentionContext.historyReader = (session, seqs) => Promise.resolve(
      seqs.flatMap((seq) => { const event = history.get(session.id)?.[seq]; return event === undefined ? [] : [event] }))
  }
  await options.setup?.(ctx)
  const agent = options.persist === true
    ? (await ctx.agents.create({ sessionId: SessionId('attention-context'), agentOptions: { provider: 'mock', model: 'mock' } })).agent
    : await ctx.agentLoop.create(SessionId('attention-context'), { provider: 'mock', model: 'mock' })
  const events: SessionEvent[] = []
  ctx.on('session/event', (session, event) => { if (session === agent.session) events.push(event) })
  const allTurns = ['please do the task', ...options.turns ?? []]
  for (let i = 0; i < allTurns.length; i += 1) {
    const idle = waitForIdle(ctx, agent)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: allTurns[i]! }], source: { kind: 'user' } }))
    await idle
    if (i < allTurns.length - 1) await options.betweenTurns?.(ctx, agent, i)
  }
  return { ctx, adapter, agent, events, blocks: plugin, service: ctx.attentionContext }
}

export function records(events: readonly SessionEvent[], type: string): unknown[] {
  return events.filter(event => event.type === type).map(event => event.data)
}

export function toolResultText(events: readonly SessionEvent[], n: number): string {
  const event = events.find(candidate => candidate.type === 'tool/result'
    && candidate.data.message.toolCallId === `call-${n}`)
  if (event?.type !== 'tool/result') return ''
  return event.data.message.content.map(block => (block.type === 'text' ? block.text : '')).join('')
}
