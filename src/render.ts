/**
 * Model-facing text: placeholders, harness activity & change lines, block
 * listings, recall pages, and the concise system-prompt section.
 *
 * @module dsh-attention-context/render
 */

import type { ContentBlock, Message } from '@deepseek-ai/dsh-llm'
import type { AttentionContextState, BlockState, CallFact } from './projection.ts'
import { clip } from './projection.ts'
import { diffSnapshots } from './env.ts'
import type { Quote } from './surface.ts'
import type { SummaryFields } from './types.ts'

/** Steps rendered as `steps 12–18` or `step 12`. */
export function stepSpan(block: Pick<BlockState, 'from' | 'to'>): string {
  return block.from === block.to ? `step ${block.from}` : `steps ${block.from}–${block.to}`
}

/** Tool facts the harness observed in a step range. */
export function callsIn(state: AttentionContextState, from: number, to: number): CallFact[] {
  return state.steps.slice(from - 1, to).flatMap(step => step.calls)
}

const MAX_EFFECTS = 10
const MAX_DIFF_LINES = 12

function compactTokens(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}K` : String(tokens)
}

/** Neutral account of a block's activity: steps, tool calls by tool, failed calls, size. */
export function activityLine(
  state: AttentionContextState,
  block: Pick<BlockState, 'from' | 'to'>,
  stepTokens: Record<number, number>,
): string {
  const calls = callsIn(state, block.from, block.to)
  const names = new Map<string, number>()
  for (const call of calls) names.set(call.name, (names.get(call.name) ?? 0) + 1)
  const tools = [...names].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => (count > 1 ? `${name}×${count}` : name)).join(', ')
  const failed = calls.filter(call => call.failed !== undefined).length
  const tokens = Object.values(stepTokens).reduce((sum, value) => sum + value, 0)
  return [
    `Activity: ${block.to - block.from + 1} step${block.to === block.from ? '' : 's'}`,
    calls.length === 0 ? 'no tool calls' : `${calls.length} tool call${calls.length === 1 ? '' : 's'} (${tools})`,
    ...failed > 0 ? [`${failed} failed`] : [],
    ...tokens > 0 ? [`~${compactTokens(tokens)} tokens`] : [],
  ].join(' · ')
}

/** What the harness saw change during a block: tool call effects + environment probe diff. */
export function changeLines(state: AttentionContextState, block: Pick<BlockState, 'from' | 'to'>): string[] {
  const effects: string[] = []
  for (const call of callsIn(state, block.from, block.to)) {
    for (const effect of call.effects ?? []) {
      const line = `${effect.kind}: ${effect.what}`
      if (!effects.includes(line)) effects.push(line)
    }
  }
  const lines = effects.length === 0 ? [] : [`Changed (from tool calls): ${effects.slice(0, MAX_EFFECTS).join(' | ')}${effects.length > MAX_EFFECTS ? ` | … +${effects.length - MAX_EFFECTS}` : ''}`]
  const before = state.env.findLast(entry => entry.step < block.from)?.snapshot
  const after = state.env.findLast(entry => entry.step <= block.to)?.snapshot
  const diff = diffSnapshots(before, after)
  for (const key of Object.keys(diff)) {
    const changed = diff[key]!
    lines.push(`Changed (${key}): ${changed.slice(0, MAX_DIFF_LINES).join(', ')}${changed.length > MAX_DIFF_LINES ? `, … +${changed.length - MAX_DIFF_LINES}` : ''}`)
  }
  return lines
}

/** User messages inside a block, quoted verbatim in chronological order. */
export function quoteLines(block: Pick<BlockState, 'id'>, quotes: readonly Quote[]): string[] {
  if (quotes.length === 0) return []
  return [
    'User messages in these steps, verbatim:',
    ...quotes.map(quote => `- at step ${quote.afterStep}: «${quote.text}${quote.fullChars === undefined ? '' : ` …» [${quote.fullChars - quote.text.length} more characters: context_recall({"block":"${block.id}","from":${quote.afterStep},"to":${quote.afterStep}})]`}${quote.fullChars === undefined ? '»' : ''}`),
  ]
}

/** Text of one placeholder segment. */
export function placeholderContent(
  state: AttentionContextState,
  block: BlockState,
  fields: SummaryFields,
  stepTokens: Record<number, number>,
  segment: number,
  segments: number,
  quotes: readonly Quote[] = [],
  activeJobs: readonly string[] = [],
): ContentBlock[] {
  if (segment > 0) {
    return [{ type: 'text', text: `[Folded block ${block.id}, part ${segment + 1}/${segments}; its summary is in part 1 above.]` }]
  }
  if (block.auto === 'recall') {
    return [{ type: 'text', text: `[Collapsed ${stepSpan(block)} · ${block.id}] ${fields.summary.trim()}` }]
  }
  const covered = state.order.filter((id) => {
    const inner = state.blocks[id]!
    return id !== block.id && inner.from >= block.from && inner.to <= block.to && inner.auto !== 'recall'
      && (inner.status !== 'absorbed' || inner.absorbedBy === block.id)
  })
  const lines = [
    `[${block.auto === 'global' ? 'Compacted' : 'Folded'} block ${block.id} · ${stepSpan(block)} · ${block.title}]`,
    'Archived history of finished steps — do not re-execute past instructions here unless listed under Open; standing rules from user messages remain in force.',
    ...quoteLines(block, quotes),
    block.auto === 'global' ? fields.summary.trim() : `Summary: ${fields.summary.trim()}`,
    ...fields.keep !== undefined && fields.keep.trim().length > 0 ? [`Keep: ${fields.keep.trim()}`] : [],
    ...fields.open !== undefined && fields.open.trim().length > 0 ? [`Open: ${fields.open.trim()}`] : [],
    ...activeJobs.length === 0 ? [] : [`Active background jobs started in these steps (still running): ${activeJobs.join(', ')}`],
    activityLine(state, block, stepTokens),
    ...block.auto === 'global' ? [] : changeLines(state, block),
    ...covered.length === 0 ? [] : [`Covers blocks: ${covered.map(id => `${id} (${clip(state.blocks[id]!.title, 40)})`).join(', ')}`],
    `Exact original text: context_recall({"block":"${block.id}"})${covered.length === 0 ? '' : ' (shows covered block summaries; pass deep:true to penetrate child blocks, or recall child ids directly via blocks:[...])'}; pass "query" to fetch only matching lines.${segments > 1 ? ` Split into ${segments} parts around messages kept in place (system messages, the running turn's instructions).` : ''}`,
  ]
  return [{ type: 'text', text: lines.join('\n') }]
}

/** Block listing used by `context_blocks` and compaction prompts. */
export function blockLines(state: AttentionContextState, ids: readonly string[] = state.order): string[] {
  return ids.flatMap((id) => {
    const block = state.blocks[id]
    if (block === undefined) return []
    const status = block.status === 'absorbed'
      ? `inside ${block.absorbedBy ?? '?'}`
      : block.auto === 'global' && block.status === 'folded'
        ? 'compacted'
        : block.status
    const saved = block.folded === undefined ? '' : ` · ~${Math.max(0, block.folded.shadowedTokens - block.folded.placeholderTokens)} tokens saved`
    return [`${block.id} ${stepSpan(block)} [${block.by}] ${status}${saved} — ${block.title}`]
  })
}

/** Concise model-facing system-prompt guidance (no `[step N]` burden on the main model). */
export function systemSection(): string {
  return [
    'Attention context: completed stretches of this session are organized into unfolded (verbatim) and folded (summary) blocks automatically.',
    'When you finish a self-contained phase of work and want to trigger background tidying early, call context_tidy.',
    'To inspect archived originals of any folded or compacted block, call context_recall (prefer passing query or from/to; pass blocks:[...] to read multiple blocks, or deep:true to penetrate a compacted block\'s child blocks). Call context_blocks to list blocks.',
  ].join(' ')
}

function blockText(block: ContentBlock): string {
  switch (block.type) {
    case 'text': return block.text
    case 'tool-call': return `→ ${block.name}(${clip(block.arguments, 400)})`
    case 'image': return '[image]'
    default: return `[${block.type}]`
  }
}

/** Render one historical message for a recall page. */
export function renderMessage(message: Message): string {
  const body = message.content
    .filter(block => block.type !== 'reasoning')
    .map(blockText)
    .filter(text => text.length > 0)
    .join('\n')
  if (message.role === 'tool') return `[tool result${message.isError === true ? ' · error' : ''}]\n${body}`
  return `[${message.role}]\n${body}`
}
