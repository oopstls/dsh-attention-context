/**
 * Cache-aware usage accounting for evaluation runs.
 *
 * What is measured is tokens, in three kinds, for every request the runtime
 * sends (conversation, background tidy, compaction summary):
 *
 * - cache-read input: tokens that repeat a prefix sent before,
 * - uncached input: the rest of the input, which is also what gets written
 *   to the cache,
 * - output.
 *
 * Money is derived from those counts and a price list (`prices.json`), one
 * column per model, so the same run can be priced for any provider. Token
 * counts use one fixed estimator (JSON characters / 4) in every arm, so arms
 * are comparable with each other; they are not provider-exact.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'

/** One model's prices, USD per 1M tokens. */
export interface ModelPrice {
  readonly id: string
  readonly provider: string
  readonly input: number
  readonly cacheRead: number
  /** Price of an input token that misses the cache and is written to it. */
  readonly cacheWrite: number
  readonly output: number
  readonly cacheTtlMinutes: number
  readonly source: string
  readonly read: string
}

/** The price list shipped with the evaluation. */
export const PRICES: ModelPrice[] = (JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'prices.json'), 'utf8')) as { models: ModelPrice[] }).models

/** Token usage in the three billed kinds. */
export interface Usage { readonly uncachedTokens: number; readonly cachedTokens: number; readonly outputTokens: number }

/**
 * Price a usage for one model.
 * @param usage - token counts.
 * @param price - the model's prices.
 * @returns USD.
 */
export function priceOf(usage: Usage, price: ModelPrice): number {
  return (usage.uncachedTokens * price.cacheWrite + usage.cachedTokens * price.cacheRead + usage.outputTokens * price.output) / 1_000_000
}

/**
 * Price a usage for every listed model.
 * @param usage - token counts.
 * @returns USD by model id, rounded to a hundredth of a cent.
 */
export function priceAll(usage: Usage): Record<string, number> {
  return Object.fromEntries(PRICES.map(price => [price.id, Math.round(priceOf(usage, price) * 10_000) / 10_000]))
}

/** One priced request. */
export interface RequestRecord {
  readonly index: number
  readonly purpose: string
  readonly inputTokens: number
  readonly cachedTokens: number
  outputTokens: number
  readonly messages: number
  /** First request after a human turn began. */
  readonly turnStart: boolean
}

const estimate = (text: string): number => Math.ceil(text.length / 4)

/** Prefix cache shared by every request of one episode. */
export class Accounting {
  readonly requests: RequestRecord[] = []
  private sent: string[][] = []
  private turnPending = false

  /** Mark that a human turn begins with the next conversation request. */
  markTurn(): void { this.turnPending = true }

  /**
   * Price one outgoing request and remember its prefix.
   * @param options - the request.
   * @returns its record; set `outputTokens` when the response is known.
   */
  record(options: GenerateOptions): RequestRecord {
    const segments = [
      JSON.stringify({ system: options.system ?? null, tools: options.tools ?? [] }),
      ...options.messages.map(message => JSON.stringify({ role: message.role, content: message.content })),
    ]
    let best = 0
    for (const earlier of this.sent) {
      let shared = 0
      while (shared < earlier.length && shared < segments.length && earlier[shared] === segments[shared]) shared += 1
      if (shared > best) best = shared
    }
    this.sent.push(segments)
    const tokens = segments.map(estimate)
    const record: RequestRecord = {
      index: this.requests.length,
      purpose: options.purpose ?? 'conversation',
      inputTokens: tokens.reduce((sum, value) => sum + value, 0),
      cachedTokens: tokens.slice(0, best).reduce((sum, value) => sum + value, 0),
      outputTokens: 0,
      messages: options.messages.length,
      turnStart: options.purpose === undefined && this.turnPending,
    }
    if (options.purpose === undefined) this.turnPending = false
    this.requests.push(record)
    return record
  }

  /** Forget every cached prefix: the session sat idle past the cache lifetime. */
  coolDown(): void { this.sent = [] }

  /** Output tokens of a response body. */
  static outputTokens(body: unknown): number { return estimate(JSON.stringify(body)) }

  /** Token totals, and their price for every listed model. */
  summary() {
    const input = this.requests.reduce((sum, request) => sum + request.inputTokens, 0)
    const cached = this.requests.reduce((sum, request) => sum + request.cachedTokens, 0)
    const output = this.requests.reduce((sum, request) => sum + request.outputTokens, 0)
    const conversation = this.requests.filter(request => request.purpose === 'conversation')
    const auxiliary = this.requests.filter(request => request.purpose !== 'conversation')
    return {
      requests: this.requests.length,
      conversationRequests: conversation.length,
      auxiliaryRequests: auxiliary.length,
      inputTokens: input,
      cachedTokens: cached,
      uncachedTokens: input - cached,
      outputTokens: output,
      cacheHitRate: input === 0 ? 0 : Math.round(cached / input * 1000) / 1000,
      auxiliaryInputTokens: auxiliary.reduce((sum, request) => sum + request.inputTokens, 0),
      auxiliaryUncachedTokens: auxiliary.reduce((sum, request) => sum + request.inputTokens - request.cachedTokens, 0),
      peakContextTokens: Math.max(0, ...conversation.map(request => request.inputTokens)),
      finalContextTokens: conversation.at(-1)?.inputTokens ?? 0,
      usd: priceAll({ uncachedTokens: input - cached, cachedTokens: cached, outputTokens: output }),
    }
  }
}
