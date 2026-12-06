/** Model adapters for evaluation: a deterministic policy, and a file bridge answered by an external model. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LlmAdapter, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm'
import { Accounting } from './accounting.ts'

/** One assistant turn in the bridge's wire form. */
export interface Turn { text?: string; reasoning?: string; tool_calls?: { name: string; arguments: Record<string, unknown> }[] }

/** Shared plumbing: accounting, the context window, and turning a {@link Turn} into stream chunks. */
export abstract class EvalAdapter extends LlmAdapter {
  readonly accounting = new Accounting()
  /** Conversation requests answered so far. */
  conversationRequests = 0
  constructor(readonly contextWindow: number, readonly maxConversationRequests: number) { super() }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, context: { contextWindow: this.contextWindow } })
  }

  protected abstract answer(options: GenerateOptions, index: number): Promise<Turn>

  /** Provider-reported usage of the answer just produced, when the adapter has one. */
  protected usageOf(): TokenUsage | undefined { return undefined }

  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const record = this.accounting.record(options)
    let turn: Turn
    if (options.purpose === undefined && this.conversationRequests >= this.maxConversationRequests) {
      turn = { text: 'STOPPED: the evaluation step budget is exhausted.' }
    } else {
      turn = await this.answer(options, record.index)
    }
    if (options.purpose === undefined) this.conversationRequests += 1
    record.outputTokens = Accounting.outputTokens(turn)
    let index = 0
    if (turn.reasoning !== undefined && turn.reasoning.length > 0) {
      yield { type: 'block-start', index, blockType: 'reasoning' }
      yield { type: 'block-end', index, block: { type: 'reasoning', text: turn.reasoning } }
      index += 1
    }
    if (turn.text !== undefined && turn.text.length > 0) {
      yield { type: 'block-start', index, blockType: 'text' }
      yield { type: 'block-end', index, block: { type: 'text', text: turn.text } }
      index += 1
    }
    const calls = options.purpose === undefined ? turn.tool_calls ?? [] : []
    for (const [n, call] of calls.entries()) {
      yield { type: 'block-start', index, blockType: 'tool-call' }
      yield { type: 'block-end', index, block: { type: 'tool-call', id: ToolCallId(`call-${record.index}-${n}`), name: call.name, arguments: JSON.stringify(call.arguments ?? {}) } }
      index += 1
    }
    const usage = this.usageOf()
    if (usage !== undefined) yield { type: 'usage', usage }
    yield { type: 'finish', reason: calls.length > 0 ? { kind: 'tool-calls' } : { kind: 'stop' } }
  }
}

/** A deterministic policy: a function of the request. */
export class PolicyAdapter extends EvalAdapter {
  constructor(contextWindow: number, maxRequests: number, private readonly policy: (options: GenerateOptions, conversationIndex: number) => Turn) {
    super(contextWindow, maxRequests)
  }

  protected answer(options: GenerateOptions): Promise<Turn> {
    return Promise.resolve(this.policy(options, this.conversationRequests))
  }
}

/** Render a request as plain text for an external model to read. */
export function renderRequest(options: GenerateOptions): string {
  const lines: string[] = []
  const blockText = (block: { type: string } & Record<string, unknown>): string => {
    if (block.type === 'text') return String(block['text'])
    if (block.type === 'tool-call') return `<tool_call name="${String(block['name'])}">${String(block['arguments'])}</tool_call>`
    if (block.type === 'reasoning') return ''
    return `[${block.type}]`
  }
  const tools = options.tools ?? []
  lines.push('===== TOOLS YOU CAN CALL =====')
  for (const tool of tools) {
    lines.push(`- ${tool.name}: ${tool.description}\n  parameters (JSON Schema): ${JSON.stringify(tool.parameters)}`)
  }
  lines.push('', '===== CONVERSATION =====')
  for (const message of options.messages) {
    const body = message.content.map(block => blockText(block as never)).filter(text => text.length > 0).join('\n')
    lines.push(`----- ${message.role.toUpperCase()} -----`, body)
  }
  return lines.join('\n')
}

/**
 * Every request is written to `<dir>/req-<n>.txt`; the episode waits until
 * `<dir>/resp-<n>.json` (a {@link Turn}) appears.
 */
export class BridgeAdapter extends EvalAdapter {
  constructor(private readonly dir: string, contextWindow: number, maxRequests: number, private readonly timeoutMs = 20 * 60_000) {
    super(contextWindow, maxRequests)
    mkdirSync(dir, { recursive: true })
  }

  protected async answer(options: GenerateOptions, index: number): Promise<Turn> {
    const purpose = options.purpose ?? 'conversation'
    writeFileSync(join(this.dir, `req-${index}.txt`), renderRequest(options))
    writeFileSync(join(this.dir, `req-${index}.meta.json`), JSON.stringify({ index, purpose }))
    const responsePath = join(this.dir, `resp-${index}.json`)
    const deadline = Date.now() + this.timeoutMs
    while (!existsSync(responsePath)) {
      options.signal?.throwIfAborted()
      if (Date.now() > deadline) throw new Error(`bridge: no response for request ${index} within ${this.timeoutMs} ms`)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    return JSON.parse(readFileSync(responsePath, 'utf8')) as Turn
  }
}
