/**
 * Multi-level historical reads and recall rendering:
 * - Default (`deep: false`): recalling a compacted/outer block that absorbed child blocks
 *   returns a structured directory of its child blocks (id, step range, title, summary)
 *   plus any direct non-child messages, enabling progressive drill-down via `blocks: [...]`.
 * - Deep (`deep: true`): recursively penetrates all absorbed child blocks to search or read
 *   the underlying leaf original events directly, annotating each section with its leaf block id.
 * - Supports batch recall (`blocks: string[]`), step filtering (`from`/`to`), smart query
 *   (exact phrase first, then multi-term AND fallback with matching-line excerpts), paging,
 *   and stale-file modification warnings.
 *
 * @module dsh-attention-context/recall
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Message } from '@deepseek-ai/dsh-llm'
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { TokenMeter } from '@deepseek-ai/dsh-token-meter'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type { AttentionContextState, BlockState } from './projection.ts'
import { renderMessage, stepSpan } from './render.ts'
import { nodesIn, stepAt } from './surface.ts'
import type { SurfaceMap } from './surface.ts'
import { changedFiles, pathMatches } from './validate.ts'

const SNIPPET_MIN_CHARS = 1500
const SNIPPET_SIDE_CHARS = 300

/** Optional filter on a recall read. */
export interface RecallFilter {
  readonly from?: number | undefined
  readonly to?: number | undefined
  readonly query?: string | undefined
  /** When true, penetrate absorbed child blocks and search/read their underlying leaf originals. */
  readonly deep?: boolean | undefined
}

/** One rendered page of original messages. */
export interface OriginalsPage {
  readonly text: string
  readonly next: number
  readonly total: number
  readonly tokens: number
}

/** History reader callback for hosts without `sessionPersistence`. */
export type HistoryReader = (session: Session, seqs: readonly number[], signal?: AbortSignal) => Promise<SessionEvent[] | undefined>

function queryTerms(query: string): string[] {
  return [...new Set(query.split(/\s+/u).map(term => term.trim()).filter(term => term.length >= 2))]
}

function lineMatchSpan(lower: string, needles: readonly string[]): [number, number] | null {
  let first = Number.POSITIVE_INFINITY
  let last = -1
  for (const needle of needles) {
    const at = lower.indexOf(needle)
    if (at < 0) continue
    first = Math.min(first, at)
    last = Math.max(last, lower.lastIndexOf(needle) + needle.length)
  }
  return last < 0 ? null : [first, last]
}

/** The lines of a long recalled message that match the query, with the message's header line. */
export function matchingLines(text: string, query: string, mode: 'exact' | 'terms' = 'exact'): string {
  const needles = mode === 'terms' ? queryTerms(query) : [query]
  const lines = text.split('\n')
  const kept: string[] = [lines[0]!]
  let gap = false
  for (const line of lines.slice(1)) {
    const span = lineMatchSpan(line.toLowerCase(), needles)
    if (span === null) { gap = true; continue }
    if (gap && kept.length > 1) kept.push('…')
    gap = false
    const [at, last] = span
    kept.push(line.length <= 2 * SNIPPET_SIDE_CHARS + (last - at)
      ? line
      : `${at > SNIPPET_SIDE_CHARS ? '…' : ''}${line.slice(Math.max(0, at - SNIPPET_SIDE_CHARS), last + SNIPPET_SIDE_CHARS)}${last + SNIPPET_SIDE_CHARS < line.length ? '…' : ''}`)
  }
  return `${kept.join('\n')}\n[matching lines only, of a ${text.length}-character message; recall without query to read all of it]`
}

function pageLine(offset: number, next: number, total: number, filter: RecallFilter): string {
  const filtered = filter.query !== undefined || filter.from !== undefined || filter.to !== undefined
  if (total === 0) return filtered ? 'No message matches the filter.' : 'No messages.'
  return `Messages ${offset + 1}–${next} of ${total}${filtered ? ' matching the filter' : ''}.`
}

/** Read events back from storage with one bounded, asynchronous read over their seq span. */
export async function readOriginals(
  ctx: Context,
  historyReader: HistoryReader | undefined,
  session: Session,
  seqs: readonly number[],
  signal?: AbortSignal,
): Promise<SessionEvent[] | undefined> {
  if (historyReader !== undefined) return historyReader(session, seqs, signal)
  const persistence = ctx.get('sessionPersistence')
  const store = ctx.get('sessions')
  if (persistence === undefined || store === undefined) return undefined
  if (seqs.length === 0) return []
  try {
    if (!await store.flush(session)) return undefined
    const handle = await persistence.open(session.id, 'read')
    try {
      const min = Math.min(...seqs)
      const max = Math.max(...seqs)
      const { events } = await handle.read(min, max - min + 1, signal === undefined ? undefined : { signal })
      const found = new Map(events.map(event => [event.seq as number, event]))
      return seqs.flatMap(seq => (found.has(seq) ? [found.get(seq)!] : []))
    } finally {
      await handle.close()
    }
  } catch (error: unknown) {
    signal?.throwIfAborted()
    ctx.logger.warn(`attention-context: history read failed: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
}

/** Direct child blocks absorbed by `parentId` (excluding recall bookkeeping). */
export function absorbedChildren(state: AttentionContextState, parentId: string): BlockState[] {
  return state.order
    .map(id => state.blocks[id]!)
    .filter(block => block.absorbedBy === parentId && block.auto !== 'recall')
}

/**
 * Recursively expand a block's shadowed seqs into underlying leaf original seqs,
 * replacing any inner placeholder seq with that child block's own leaf seqs.
 * Also maps each leaf seq back to the leaf block id that owns it (for labeling).
 */
export function expandDeepSeqs(
  state: AttentionContextState,
  block: BlockState,
  baseSeqs: readonly number[],
): { seqs: number[]; leafOwner: Map<number, string> } {
  const placeholderToBlock = new Map<number, BlockState>()
  for (const id of state.order) {
    const b = state.blocks[id]!
    if (b.folded === undefined) continue
    for (const seq of b.folded.placeholderSeqs) placeholderToBlock.set(seq, b)
  }
  const seenBlocks = new Set<string>([block.id])
  const seenSeqs = new Set<number>()
  const out: number[] = []
  const leafOwner = new Map<number, string>()

  const visit = (ownerId: string, seqs: readonly number[]) => {
    for (const seq of seqs) {
      const child = placeholderToBlock.get(seq)
      if (child !== undefined && !seenBlocks.has(child.id)) {
        seenBlocks.add(child.id)
        const childSeqs = child.folded?.shadowedSeqs ?? child.originals ?? []
        visit(child.id, childSeqs)
        continue
      }
      if (seenSeqs.has(seq)) continue
      seenSeqs.add(seq)
      out.push(seq)
      if (ownerId !== block.id) leafOwner.set(seq, ownerId)
    }
  }
  visit(block.id, baseSeqs)
  out.sort((a, b) => a - b)
  return { seqs: out, leafOwner }
}

/** Render a concise directory of absorbed child blocks for layered drill-down (`deep: false`). */
function childDirectory(children: readonly BlockState[]): string {
  const lines = [
    `Covered child blocks (${children.length}) — recall any child directly with context_recall({"blocks":[...]}), or pass deep:true to search/read all leaf originals at once:`,
  ]
  for (const child of children) {
    const summary = child.request?.summary ?? '(unfolded verbatim before compaction)'
    const keep = child.request?.keep === undefined ? '' : ` | Keep: ${child.request.keep}`
    lines.push(`- ${child.id} (${stepSpan(child)}) — ${child.title}: ${summary}${keep}`)
  }
  return lines.join('\n')
}

/** Render historical events as one page of step-grouped messages. */
export function renderOriginals(
  meter: TokenMeter,
  session: Session,
  state: AttentionContextState,
  events: readonly SessionEvent[],
  offset: number,
  budget: number,
  filter: RecallFilter = {},
  leafOwner?: ReadonlyMap<number, string>,
): OriginalsPage {
  const query = filter.query?.trim().toLowerCase() ?? ''
  const derived: { label: string; message: Message; rendered: string; lower: string }[] = []
  for (const event of events) {
    const message = session.deriveEventMessage(event)
    if (message === null) continue
    const op = (event as { surfaceOp?: unknown }).surfaceOp
    const replaced = typeof op === 'object' && op !== null
    const blockId = event.type === 'user/message' && event.data.source.kind === 'attention-context' ? event.data.source.blockId : undefined
    const step = stepAt(state, event.seq)
    const leaf = leafOwner?.get(event.seq)
    const label = blockId !== undefined
      ? `--- ${blockId} (${stepSpan(state.blocks[blockId] ?? { from: 0, to: 0 })}), folded earlier ---`
      : replaced
        ? '--- replaced content ---'
        : leaf !== undefined
          ? `--- step ${step} (in ${leaf}) ---`
          : `--- step ${step} ---`
    if (blockId === undefined && !replaced && ((filter.from !== undefined && step < filter.from) || (filter.to !== undefined && step > filter.to))) continue
    const rendered = renderMessage(message)
    derived.push({ label, message, rendered, lower: rendered.toLowerCase() })
  }

  let matchMode: 'exact' | 'terms' = 'exact'
  let messages = derived
  if (query.length > 0) {
    const exact = derived.filter(entry => entry.lower.includes(query))
    if (exact.length > 0) {
      messages = exact
    } else {
      const terms = queryTerms(query)
      if (terms.length >= 2) {
        const byTerms = derived.filter(entry => terms.every(term => entry.lower.includes(term)))
        if (byTerms.length > 0) {
          messages = byTerms
          matchMode = 'terms'
        } else {
          messages = []
        }
      } else {
        messages = []
      }
    }
  }

  const parts: string[] = []
  let used = 0
  let index = Math.min(offset, messages.length)
  let lastLabel = ''
  for (; index < messages.length; index += 1) {
    const { label, message, rendered } = messages[index]!
    const fullCost = meter.estimateMessage(message)
    let text = rendered
    const full = text.length
    if (query.length > 0 && full > SNIPPET_MIN_CHARS) text = matchingLines(text, query, matchMode)
    const cost = Math.ceil(fullCost * text.length / Math.max(1, full))
    if (parts.length > 0 && used + cost > budget) break
    if (label !== lastLabel) parts.push(label)
    lastLabel = label
    if (cost > budget) {
      const keep = Math.max(200, Math.floor(text.length * budget / cost))
      text = `${text.slice(0, keep)}\n[… clipped: this message alone exceeds the page budget]`
    }
    parts.push(text)
    used += Math.min(cost, budget)
  }
  return { text: parts.join('\n'), next: index, total: messages.length, tokens: used }
}

/** Dependencies required to execute a recall. */
export interface RecallContext {
  readonly ctx: Context
  readonly meter: TokenMeter
  readonly recallMaxTokens: number
  readonly historyReader: HistoryReader | undefined
  readonly stateOf: (session: Session) => AttentionContextState
  readonly surfaceMapOf: (state: AttentionContextState) => SurfaceMap
  readonly blockById: (state: AttentionContextState, id: string) => BlockState
}

/** Read the original messages (or layered child directory) of one block back from the log. */
export async function recallBlock(
  env: RecallContext,
  session: Session,
  blockId: string,
  offset: number,
  signal?: AbortSignal,
  filter: RecallFilter = {},
  record = true,
  budgetOverride?: number,
): Promise<{ text: string; tokens: number }> {
  if (filter.from !== undefined && filter.to !== undefined && filter.to < filter.from) {
    throw new Error(`invalid filter range ${filter.from}–${filter.to}: "to" must be >= "from"`)
  }
  const state = env.stateOf(session)
  const block = env.blockById(state, blockId)
  const baseSeqs = block.folded?.shadowedSeqs ?? block.originals
    ?? (record ? undefined : nodesIn(session, env.surfaceMapOf(state), block.from, block.to))
  if (baseSeqs === undefined) {
    throw new Error(`${block.id} is ${block.status}, not folded: its messages are still verbatim in the context above`)
  }

  const children = absorbedChildren(state, block.id)
  const deep = filter.deep === true
  const expanded = deep ? expandDeepSeqs(state, block, baseSeqs) : { seqs: [...baseSeqs], leafOwner: new Map<number, string>() }

  const events = await readOriginals(env.ctx, env.historyReader, session, expanded.seqs, signal)
  if (events === undefined) {
    throw new Error(`the original of ${block.id} cannot be read: this session has no persistence backend to read history from`)
  }
  const budget = Math.max(1000, budgetOverride ?? env.recallMaxTokens)
  const page = renderOriginals(env.meter, session, state, events, offset, budget, filter, expanded.leafOwner)
  const more = page.next < page.total
    ? `\n[${page.total - page.next} more messages: context_recall({"block":"${block.id}","offset":${page.next}${deep ? ',"deep":true' : ''}})]`
    : ''
  if (record) {
    appendPluginRecord(session, 'plugin:attention-context/recalled', {
      blockId: block.id,
      offset,
      returned: page.next - Math.min(offset, page.total),
    })
  }
  const files = changedFiles(state, block)
  const later: string[] = []
  for (let step = block.to + 1; step <= state.steps.length && later.length < 6; step += 1) {
    for (const call of state.steps[step - 1]!.calls) {
      const hasFileEffect = (call.effects ?? []).some(effect => effect.kind === 'file')
      if (!hasFileEffect) continue
      const file = files.find(candidate => pathMatches(candidate, call.brief)
        || (call.effects ?? []).some(effect => pathMatches(candidate, effect.what)))
      if (file !== undefined) later.push(`${file} (step ${step})`)
    }
  }
  const header = [
    `Historical snapshot of ${block.id} (${stepSpan(block)}${block.folded === undefined ? '' : `, folded after step ${block.folded.step}`}${block.absorbedBy === undefined ? '' : `, inside ${block.absorbedBy}`}${deep ? ', deep' : ''}) — ${block.title}.`,
    'It shows the state at that time; files and the environment may have changed since. Reading it changes nothing: the block stays as it is.',
    ...later.length === 0 ? [] : [`Changed again later: ${later.join(', ')}.`],
    pageLine(Math.min(offset, page.total), page.next, page.total, filter),
  ].join(' ')
  const dir = !deep && children.length > 0 && offset === 0 ? `\n${childDirectory(children)}\n` : '\n'
  const body = `${header}${dir}${page.text}${more}`
  return { text: body, tokens: page.tokens }
}

/** Batch recall one or more blocks within a shared page budget. */
export async function recallBlocks(
  env: RecallContext,
  session: Session,
  ids: readonly string[],
  offset: number,
  signal?: AbortSignal,
  filter: RecallFilter = {},
  record = true,
): Promise<string> {
  const unique = [...new Set(ids.map(id => id.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) throw new Error('provide block or blocks (e.g. "B1" or ["B1", "B2"])')
  if (unique.length === 1) {
    return (await recallBlock(env, session, unique[0]!, offset, signal, filter, record)).text
  }
  const sections: string[] = []
  let remaining = env.recallMaxTokens
  for (let i = 0; i < unique.length; i += 1) {
    const id = unique[i]!
    const share = Math.max(1500, Math.floor(remaining / (unique.length - i)))
    try {
      const res = await recallBlock(env, session, id, i === 0 ? offset : 0, signal, filter, record, share)
      sections.push(res.text)
      remaining = Math.max(1500, remaining - res.tokens)
    } catch (error: unknown) {
      sections.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return sections.join('\n\n')
}
