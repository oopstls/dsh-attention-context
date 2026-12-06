/**
 * A direct DeepSeek adapter for evaluation runs: the OpenAI-compatible
 * chat-completions endpoint with tool calling, non-streaming. It reports the
 * provider's own usage, including `prompt_cache_hit_tokens`, so costs come
 * from what DeepSeek billed instead of an estimate.
 *
 * The key is read from the environment variable named by `apiKeyEnv`
 * (default `DEEPSEEK_API_KEY`) and never logged.
 */
import { appendFileSync } from 'node:fs'
import type { GenerateOptions, TokenUsage } from '@deepseek-ai/dsh-llm'
import { EvalAdapter } from './adapters.ts'
import type { Turn } from './adapters.ts'
import { priceAll } from './accounting.ts'

interface WireMessage {
  role: string
  content: string | null
  reasoning_content?: string
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}

/** Options of {@link DeepSeekAdapter}. */
export interface DeepSeekOptions {
  model: string
  baseUrl?: string
  apiKeyEnv?: string
  contextWindow?: number
  maxRequests?: number
  maxTokens?: number
  /** Append one JSON line per answered request here, to follow a long run. */
  progressFile?: string
}

/** Usage one response reported. */
export interface ReportedUsage { input: number; cacheHit: number; output: number }

/** Convert DSH request messages to chat-completions messages. */
export function toWire(options: GenerateOptions): WireMessage[] {
  const wire: WireMessage[] = []
  if (typeof options.system === 'string' && options.system.length > 0) wire.push({ role: 'system', content: options.system })
  for (const message of options.messages) {
    const text = message.content.map(block => (block.type === 'text' ? block.text : '')).join('')
    if (message.role === 'assistant') {
      const calls = message.content.flatMap(block => (block.type === 'tool-call'
        ? [{ id: String(block.id), type: 'function' as const, function: { name: block.name, arguments: block.arguments } }]
        : []))
      // Thinking-mode models (deepseek-flash) reject a follow-up whose assistant turns lack their reasoning.
      const reasoning = message.content.map(block => (block.type === 'reasoning' ? block.text : '')).join('')
      wire.push({ role: 'assistant', content: text.length > 0 ? text : null, reasoning_content: reasoning, ...calls.length > 0 ? { tool_calls: calls } : {} })
    } else if (message.role === 'tool') {
      wire.push({ role: 'tool', content: text, tool_call_id: String((message as { toolCallId: unknown }).toolCallId) })
    } else {
      wire.push({ role: message.role === 'developer' ? 'system' : message.role, content: text })
    }
  }
  return wire
}

/** Evaluation adapter backed by the DeepSeek API. */
export class DeepSeekAdapter extends EvalAdapter {
  /** Provider-reported usage of every request, in order. */
  readonly reported: (ReportedUsage & { purpose: string })[] = []
  /** Requests that failed after every retry, with the provider's message. */
  readonly failures: { purpose: string; error: string }[] = []
  private pending: ReportedUsage | undefined

  constructor(private readonly options: DeepSeekOptions) {
    super(options.contextWindow ?? 1_000_000, options.maxRequests ?? 80)
  }

  protected override usageOf(): TokenUsage | undefined {
    const usage = this.pending
    this.pending = undefined
    return usage === undefined
      ? undefined
      : { inputTokens: Math.max(0, usage.input - usage.cacheHit), outputTokens: usage.output, cacheReadTokens: usage.cacheHit }
  }

  protected async answer(options: GenerateOptions): Promise<Turn> {
    const key = process.env[this.options.apiKeyEnv ?? 'DEEPSEEK_API_KEY']
    if (key === undefined || key.length === 0) throw new Error(`${this.options.apiKeyEnv ?? 'DEEPSEEK_API_KEY'} is not set`)
    // Background requests (tidy, compaction) carry the conversation's tools like DSH's own adapter does:
    // dropping them changes the prefix and every such request misses the provider's cache.
    const tools = options.tools ?? []
    const body = {
      model: this.options.model,
      messages: toWire(options),
      ...tools.length > 0 ? { tools: tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })) } : {},
      max_tokens: options.maxTokens ?? this.options.maxTokens ?? 4096,
      stream: false,
    }
    let lastError = ''
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await fetch(`${this.options.baseUrl ?? 'https://api.deepseek.com'}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        ...options.signal === undefined ? {} : { signal: options.signal },
      })
      if (!response.ok) {
        lastError = `HTTP ${response.status}: ${(await response.text()).slice(0, 400)}`
        if (response.status === 429 || response.status >= 500) {
          await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)))
          continue
        }
        break
      }
      const json = await response.json() as {
        choices: { message: { content: string | null; reasoning_content?: string | null; tool_calls?: { function: { name: string; arguments: string } }[] } }[]
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }
      }
      const usage: ReportedUsage = {
        input: json.usage?.prompt_tokens ?? 0,
        cacheHit: json.usage?.prompt_cache_hit_tokens ?? json.usage?.prompt_tokens_details?.cached_tokens ?? 0,
        output: json.usage?.completion_tokens ?? 0,
      }
      this.pending = usage
      this.reported.push({ ...usage, purpose: options.purpose ?? 'conversation' })
      if (this.options.progressFile !== undefined) appendFileSync(this.options.progressFile, `${JSON.stringify({ n: this.reported.length, ...usage, purpose: options.purpose ?? 'conversation' })}\n`)
      const message = json.choices[0]?.message
      const calls = (message?.tool_calls ?? []).map((call) => {
        let args: Record<string, unknown> = {}
        try { args = JSON.parse(call.function.arguments) as Record<string, unknown> } catch { args = { _raw: call.function.arguments } }
        return { name: call.function.name, arguments: args }
      })
      return { text: message?.content ?? '', reasoning: message?.reasoning_content ?? '', tool_calls: calls }
    }
    this.failures.push({ purpose: options.purpose ?? 'conversation', error: lastError })
    throw new Error(`DeepSeek request failed: ${lastError}`)
  }

  /** Token totals as the provider reported them, and their price for every listed model. */
  reportedSummary() {
    const input = this.reported.reduce((sum, entry) => sum + entry.input, 0)
    const hit = this.reported.reduce((sum, entry) => sum + entry.cacheHit, 0)
    const output = this.reported.reduce((sum, entry) => sum + entry.output, 0)
    const conversation = this.reported.filter(entry => entry.purpose === 'conversation')
    return {
      requests: this.reported.length,
      failures: this.failures,
      inputTokens: input,
      cachedTokens: hit,
      uncachedTokens: input - hit,
      outputTokens: output,
      cacheHitRate: input === 0 ? 0 : Math.round(hit / input * 1000) / 1000,
      peakContextTokens: Math.max(0, ...conversation.map(entry => entry.input)),
      finalContextTokens: conversation.at(-1)?.input ?? 0,
      usd: priceAll({ uncachedTokens: input - hit, cachedTokens: hit, outputTokens: output }),
    }
  }
}
