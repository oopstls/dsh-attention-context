/**
 * Background tidy and multi-block global compaction prompts & parsers.
 *
 * Dual-track step anchoring:
 * - Every step that executes tools carries a single `[step N]` tag on its last root tool result.
 * - Steps without tool calls only occur as turn-closing text-only assistant replies; `unmarkedStepAnchors`
 *   provides concise natural anchors (position relative to end-of-conversation or next user message)
 *   only for unmarked steps inside the target range — zero prompt bloat, zero `tool_call_id` dependency.
 *
 * Routine background tidy works on the OPEN steps: every finished step not inside a folded block.
 * It only proposes folds; whatever it does not fold stays open, verbatim, and is offered again in a
 * later pass, so unfinished work is never frozen. Folded blocks are never touched again by a tidy. Global compaction operates
 * across all active blocks up to the kept tail, forming multiple compacted blocks while allowing
 * critical blocks to stay unfolded verbatim.
 *
 * @module dsh-attention-context/tidy
 */

import type { AttentionContextState } from './projection.ts'
import { blockLines } from './render.ts'
import type { BlockDecision } from './types.ts'
import { MAX_QUOTES, MAX_QUOTE_LINES, parseQuotes } from './quotes.ts'
import type { QuoteLocator } from './quotes.ts'

/** One block proposed by a tidy or multi-block compaction call. */
export interface TidyProposal {
  readonly from: number
  readonly to: number
  readonly title: string
  readonly decision: BlockDecision
  readonly summary?: string | undefined
  readonly keep?: string | undefined
  readonly open?: string | undefined
  /** Verbatim excerpts to keep, by locator; resolved by the harness before the fold lands. */
  readonly quotes?: readonly QuoteLocator[] | undefined
}

/** A contiguous run of open steps (not inside any folded block). */
export interface StepRange {
  readonly from: number
  readonly to: number
}

/**
 * Open steps through `through`: finished steps after the last global compaction that no active block
 * covers (recall collapses do not count). Only folds close a step; nothing a tidy leaves open is frozen.
 */
export function openRanges(state: AttentionContextState, through: number): StepRange[] {
  const start = Math.max(1, state.compactedThroughStep + 1)
  const end = Math.min(through, state.steps.length)
  if (end < start) return []
  const covered = new Uint8Array(end + 1)
  for (const id of state.order) {
    const b = state.blocks[id]!
    if (b.status === 'absorbed' || b.auto === 'recall') continue
    for (let step = Math.max(start, b.from); step <= Math.min(end, b.to); step += 1) covered[step] = 1
  }
  const ranges: StepRange[] = []
  for (let step = start; step <= end; step += 1) {
    if (covered[step] === 1) continue
    const last = ranges.at(-1)
    if (last !== undefined && last.to === step - 1) ranges[ranges.length - 1] = { from: last.from, to: step }
    else ranges.push({ from: step, to: step })
  }
  return ranges
}

export const rangesText = (ranges: readonly StepRange[]): string => ranges.map(r => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`)).join(', ')

/** Most proposals accepted from one tidy or compaction call. */
export const MAX_PROPOSALS = 12

/**
 * Concise natural anchors for text-only steps (no tool calls, hence no `[step N]` footer)
 * inside `[fromStep, throughStep]`.
 */
export function unmarkedStepAnchors(state: AttentionContextState, fromStep: number, throughStep: number): string[] {
  const notes: string[] = []
  for (let step = Math.max(1, fromStep); step <= Math.min(throughStep, state.steps.length); step += 1) {
    const fact = state.steps[step - 1]!
    if (fact.hasTools === true || fact.calls.length > 0) continue
    if (step === throughStep) {
      notes.push(`step ${step} is the final text-only assistant reply at the end of the conversation above`)
      continue
    }
    const nextUser = state.steps[step]?.userPreview
    if (nextUser !== undefined) {
      notes.push(`step ${step} is the text-only assistant reply right before user message "${nextUser}"`)
    } else if (fact.assistantPreview !== undefined) {
      notes.push(`step ${step} is the text-only assistant reply starting "${fact.assistantPreview}"`)
    } else {
      notes.push(`step ${step} is a text-only assistant reply`)
    }
  }
  return notes
}

/**
 * Instruction appended to the conversation prefix for a background tidy call over the open steps.
 */
export function tidyInstruction(
  state: AttentionContextState,
  ranges: readonly StepRange[],
  sizes?: Map<number, number>,
): string {
  const inRanges = (step: number) => ranges.some(r => step >= r.from && step <= r.to)
  const big = [...sizes ?? []]
    .filter(([step, tokens]) => inRanges(step) && tokens >= 500)
    .sort((a, b) => a[0] - b[0])
  const rangeText = ranges.map(r => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`)).join(', ')
  const sizeLine = big.length === 0
    ? []
    : [`Token size of notable open steps: ${big.map(([s, t]) => `${s}:${(t / 1000).toFixed(1)}K`).join(' ')}.`]
  const unmarked = ranges.flatMap(r => unmarkedStepAnchors(state, r.from, r.to))
  const anchorLine = unmarked.length === 0
    ? []
    : [`Text-only steps without a [step N] tag: ${unmarked.join('; ')}.`]
  const activeBlocks = state.order.filter((id) => {
    const b = state.blocks[id]!
    return b.auto !== 'recall' && b.status !== 'absorbed'
  })
  return [
    'You are now acting as the attention-context tidier for this agent session. Do not continue the task and do not call any tool.',
    `Open steps (verbatim, not yet folded): ${rangeText}. Decide which of them to fold now. Everything else is already folded; do not touch it.`,
    'In the conversation above, each step that called tools ends with a single [step N] tag on its last tool result.',
    ...anchorLine,
    'Fold a stretch of open steps when its work is finished and what follows needs only its outcome and exact facts. Write "summary" (what came of it), "keep" (every exact name, number, code, path, decision, or wording later work may need), and optional "open" (unfinished items).',
    'Steps you do not fold stay open and verbatim, and are offered to you again in a later pass. You need not cover every step: leave work that is still in progress, or text the agent still needs word for word right now, open.',
    `A fold may also keep verbatim excerpts the harness copies from the originals, so you need not write them out: "quotes":[{"step":N,"call":K,"lines":"A-B"}] or [{"step":N,"call":K,"start":"<exact text the excerpt begins with>","end":"<exact text it ends with>"}]. K is the K-th tool result of step N (default 1); lines are as numbered in that result, or counted from 1 when it has no numbers. Use quotes for text later work will need exactly (code it will edit again, an exact spec, a key log line), at most ${MAX_QUOTES} per fold and ${MAX_QUOTE_LINES} lines each; a quote that does not match exactly one place is dropped.`,
    'Rules:',
    '- Each fold covers contiguous steps inside ONE open range above, and folds must not overlap.',
    '- State only what the conversation above established; draw no new conclusions. Only claim an action succeeded when tool output confirmed it; report failed or unverified attempts accurately.',
    '- Do not fold a tiny stretch whose summary would not meaningfully save space.',
    `- At most ${MAX_PROPOSALS} folds; merge adjacent finished stretches.`,
    ...sizeLine,
    activeBlocks.length === 0 ? 'Earlier blocks: none.' : `Earlier blocks (read-only, do not modify):\n${blockLines(state, activeBlocks).join('\n')}`,
    'Answer with JSON only, no prose and no code fence:',
    '{"blocks":[{"from":<first step>,"to":<last step>,"title":"<short name>","decision":"fold","summary":"<what came of it>","keep":"<exact facts to preserve>","open":"<optional>","quotes":[<optional locators>]}]}',
    'Use {"blocks":[]} if nothing should be folded yet.',
  ].join('\n')
}

/**
 * Instruction appended to the conversation prefix for multi-block global compaction.
 * The model may produce multiple folded/compacted blocks AND preserve critical blocks as unfolded verbatim.
 */
export function compactInstruction(
  state: AttentionContextState,
  from: number,
  through: number,
  targetTokens: number,
  blockTokens?: Map<string, number>,
): string {
  const inside = state.order.filter((id) => {
    const block = state.blocks[id]!
    return block.from >= from && block.to <= through && block.status !== 'absorbed' && block.auto !== 'recall'
  })
  const blockList = inside.map((id) => {
    const b = state.blocks[id]!
    const tok = blockTokens?.get(id)
    const size = tok !== undefined && tok > 0 ? ` (~${(tok / 1000).toFixed(1)}K tokens)` : ''
    return `- ${b.id} steps ${b.from}–${b.to} [${b.status}]${size} — ${b.title}`
  })
  const unmarked = unmarkedStepAnchors(state, from, through)
  const anchorLine = unmarked.length === 0
    ? []
    : [`Text-only steps without a [step N] tag: ${unmarked.join('; ')}.`]
  return [
    'You are now acting as the attention-context compactor for this agent session. Do not continue the task and do not call any tool.',
    `The context window reached its compaction threshold. Reorganize steps ${from}–${through} of the conversation ABOVE to bring total context well below ~${Math.max(1000, Math.round(targetTokens / 1000))}K tokens; steps after ${through} stay untouched verbatim.`,
    'The user\'s own messages inside folded ranges are quoted verbatim by the harness, so do not copy them. All originals remain readable through context_recall.',
    ...anchorLine,
    'You may form MULTIPLE blocks over steps ' + `${from}–${through}` + ':',
    '- Use "decision": "fold" to compress old unfolded blocks or merge several adjacent older blocks into concise topic checkpoints. Write a thorough "summary" (what is done, only when confirmed by tool output; exact data/identifiers/numbers/paths in compact lists/tables; what is still open), plus "keep" and optional "open".',
    '- Use "decision": "unfolded" ONLY for critical blocks whose exact verbatim text is still actively needed right now (keep total unfolded volume small so context drops well below the target).',
    'Rules:',
    `- Every range must lie within ${from}–${through}, must not partially cut through an existing folded block, and must not overlap.`,
    `- At most ${MAX_PROPOSALS} blocks in total; merge adjacent older stretches into one topic block rather than exceeding it. Steps you leave out are folded deterministically without your summary.`,
    '- Never mark a failed command as succeeded. Preserve exact names, numbers, paths, and standing decisions.',
    blockList.length === 0 ? 'Existing blocks in this range: none.' : `Existing active blocks in steps ${from}–${through}:\n${blockList.join('\n')}`,
    'Answer with JSON only, no prose and no code fence:',
    '{"blocks":[{"from":<n>,"to":<m>,"title":"<short topic>","decision":"fold","summary":"<comprehensive summary>","keep":"<exact values>","open":"<optional>"},{"from":<a>,"to":<b>,"title":"<critical reference>","decision":"unfolded"}]}',
  ].join('\n')
}

function jsonObjects(text: string): string[] {
  const spans: string[] = []
  for (const match of text.matchAll(/\{\s*"blocks"\s*:/gu)) {
    let depth = 0
    let inString = false
    for (let i = match.index; i < text.length; i += 1) {
      const c = text[i]
      if (inString) {
        if (c === '\\') i += 1
        else if (c === '"') inString = false
        continue
      }
      if (c === '"') inString = true
      else if (c === '{') depth += 1
      else if (c === '}') {
        depth -= 1
        if (depth === 0) {
          spans.push(text.slice(match.index, i + 1))
          break
        }
      }
    }
  }
  return spans
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined)

/**
 * Parse a tidy or multi-block compaction JSON answer.
 * Tolerates surrounding prose, code fences, broken leading JSON (uses the last complete object),
 * and `"keep"` as a legacy alias for `"unfolded"`.
 */
export function parseTidyAnswer(answer: string, strict = false): TidyProposal[] {
  let blocks: unknown[] | undefined
  for (const candidate of jsonObjects(answer)) {
    let parsed: unknown
    try { parsed = JSON.parse(candidate) } catch { continue }
    const found = (parsed as { blocks?: unknown } | null)?.blocks
    if (Array.isArray(found)) blocks = found
  }
  if (blocks === undefined) {
    if (strict) throw new Error('the answer holds no complete {"blocks": [...]} object')
    return []
  }
  const proposals: TidyProposal[] = []
  for (const entry of blocks) {
    if (entry === null || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const { from, to } = record
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isInteger(from) || !Number.isInteger(to)) continue
    if (from < 1 || to < from) continue
    const summary = text(record['summary'])
    const rawDecision = record['decision']
    const decision: BlockDecision = rawDecision === 'unfolded' || rawDecision === 'keep' ? 'unfolded' : 'fold'
    if (decision === 'fold' && summary === undefined) continue
    const keep = text(record['keep'])
    const open = text(record['open'])
    const quotes = decision === 'fold' ? parseQuotes(record['quotes']) : []
    proposals.push({
      from,
      to,
      title: text(record['title']) ?? `steps ${from}–${to}`,
      decision,
      ...decision === 'fold' ? { summary: summary! } : {},
      ...decision === 'fold' && keep !== undefined ? { keep } : {},
      ...decision === 'fold' && open !== undefined ? { open } : {},
      ...quotes.length > 0 ? { quotes } : {},
    })
    if (proposals.length >= MAX_PROPOSALS) break
  }
  return proposals
}

/**
 * Parse a compaction model response: prefers structured multi-block JSON (`{"blocks": [...]}`),
 * and gracefully falls back to a single whole-range prose summary when the model replies with plain text.
 */
export function parseCompactionAnswer(
  answer: string,
): { kind: 'blocks'; proposals: TidyProposal[] } | { kind: 'single'; summary: string } | null {
  const trimmed = answer.trim()
  if (trimmed.length === 0) return null
  const proposals = parseTidyAnswer(trimmed, false)
  if (proposals.length > 0) return { kind: 'blocks', proposals }
  // If the model emitted `{"blocks":[]}` explicitly, treat as empty rather than raw JSON prose.
  if (jsonObjects(trimmed).length > 0) return null
  // An unparseable JSON attempt (cut off, or malformed) is not a prose summary.
  if (/^(```|\{)/u.test(trimmed) || /"blocks"\s*:/u.test(trimmed)) return null
  return { kind: 'single', summary: trimmed }
}

/**
 * Deterministic zero-LLM fallback summary when no compaction model call succeeds:
 * combines every covered block's existing summary or title so compaction never deadlocks.
 */
export function fallbackCompactSummary(state: AttentionContextState, through: number, from = 1): string {
  const covered: { from: number; to: number; line: string }[] = []
  for (const id of state.order) {
    const block = state.blocks[id]!
    if (block.from < from || block.to > through || block.status === 'absorbed' || block.auto === 'recall') continue
    const fields = block.request
    const body = fields?.summary ?? '(was verbatim; recall this block to read the originals)'
    covered.push({
      from: block.from,
      to: block.to,
      line: `- ${id} steps ${block.from}–${block.to} ${block.title}: ${body}${fields?.keep === undefined ? '' : ` Keep: ${fields.keep}`}${fields?.open === undefined ? '' : ` Open: ${fields.open}`}`,
    })
  }
  // Steps no block covers yet (never organized): what the user asked and what was called there.
  covered.sort((a, b) => a.from - b.from)
  const lines: string[] = []
  let next = from
  const gap = (lo: number, hi: number) => {
    if (lo > hi) return
    const asked = state.steps.slice(lo - 1, hi).map(s => s.userPreview).filter((p): p is string => p !== undefined)
    const tools = new Map<string, number>()
    for (const s of state.steps.slice(lo - 1, hi)) for (const c of s.calls) tools.set(c.name, (tools.get(c.name) ?? 0) + 1)
    const toolText = [...tools].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, k]) => `${n}×${k}`).join(', ')
    lines.push(`- steps ${lo}–${hi} (not organized into a block)${asked.length === 0 ? '' : `: user asked "${asked.join('" / "')}"`}${toolText === '' ? '' : `; tools ${toolText}`}`)
  }
  for (const c of covered) {
    gap(next, c.from - 1)
    lines.push(c.line)
    next = Math.max(next, c.to + 1)
  }
  gap(next, through)
  return [
    `Steps ${from}–${through} were compacted deterministically (fallback without model summary); recall a block id, or this block, to read originals. Earlier blocks:`,
    ...lines.length === 0 ? ['(no prior blocks formed; use context_recall to read the originals)'] : lines,
  ].join('\n')
}
