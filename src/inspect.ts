/**
 * Session inspection and human-readable formatting for `/attention`, model listings,
 * and developer diagnostics.
 *
 * @module dsh-attention-context/inspect
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { TokenMeter } from '@deepseek-ai/dsh-token-meter'
import type { AttentionContextState, BlockState } from './projection.ts'
import { activityLine, changeLines, stepSpan } from './render.ts'
import { openRanges, rangesText } from './tidy.ts'
import type { OverheadStats, ResolvedConfig, WireInheritanceView } from './types.ts'

/** Per-block diagnostic snapshot. */
export interface BlockInspection {
  readonly block: BlockState
  readonly savedTokens: number
}

/** Complete inspection snapshot for one live session. */
export interface SessionInspection {
  readonly sessionId: string
  readonly currentStep: number
  readonly organizedThroughStep: number
  /** Finished steps no block covers: verbatim, offered to every tidy. */
  readonly openSteps: string
  readonly surfaceTokens: number
  readonly contextWindow: number | undefined
  readonly compactThreshold: number | undefined
  readonly compactedThroughStep: number
  readonly grownSinceTidy: number
  readonly tidyInFlight: boolean
  readonly tidyPendingProposals: number
  readonly tidyRetryAttempts: number
  readonly cache: {
    readonly provider: string | undefined
    readonly model: string | undefined
    readonly reported: number
    readonly hits: number
    readonly lastInput: number
    readonly lastRead: number
  }
  readonly config: ResolvedConfig
  readonly blocks: readonly BlockInspection[]
  readonly totals: {
    readonly blocks: number
    readonly folded: number
    readonly unfolded: number
    readonly absorbed: number
    readonly savedTokens: number
    readonly recalls: number
  }
  readonly overhead: OverheadStats
  readonly inheritance?: WireInheritanceView | undefined
}

/** Inputs needed to compute a live {@link SessionInspection}. */
export interface InspectInput {
  readonly session: Session
  readonly state: AttentionContextState
  readonly config: ResolvedConfig
  readonly meter: TokenMeter
  readonly compactThreshold: number | undefined
  readonly grownSinceTidy: number
  readonly tidyInFlight: boolean
}

function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}K` : String(Math.round(tokens))
}

/** Build a complete structured inspection snapshot of a session's attention-context state and strategy. */
export function inspectSession(input: InspectInput): SessionInspection {
  const { session, state, config, meter } = input
  const measurement = meter.measure(session)
  const pressure = meter.contextPressure(session)
  const route = session.requestHeader()?.config

  let folded = 0
  let unfolded = 0
  let absorbed = 0
  let savedTokens = 0
  let recalls = 0
  const blocks: BlockInspection[] = []

  for (const id of state.order) {
    const block = state.blocks[id]!
    const saved = block.folded === undefined ? 0 : Math.max(0, block.folded.shadowedTokens - block.folded.placeholderTokens)
    if (block.auto !== 'recall') {
      if (block.status === 'folded') folded += 1
      else if (block.status === 'unfolded') unfolded += 1
      else if (block.status === 'absorbed') absorbed += 1
    }
    savedTokens += saved
    recalls += block.recalls
    blocks.push({ block, savedTokens: saved })
  }

  return {
    sessionId: session.id,
    currentStep: state.steps.length,
    organizedThroughStep: state.organizedThroughStep,
    openSteps: rangesText(openRanges(state, state.steps.length)),
    surfaceTokens: measurement.totalTokens,
    contextWindow: pressure.contextWindow,
    compactThreshold: input.compactThreshold,
    compactedThroughStep: state.compactedThroughStep,
    grownSinceTidy: input.grownSinceTidy,
    tidyInFlight: input.tidyInFlight,
    tidyPendingProposals: state.pendingTidy?.proposals.length ?? 0,
    tidyRetryAttempts: state.tidyRetry?.attempts ?? 0,
    cache: {
      provider: route?.provider,
      model: route?.model,
      ...state.cache,
    },
    config,
    blocks,
    totals: {
      blocks: folded + unfolded + absorbed,
      folded,
      unfolded,
      absorbed,
      savedTokens,
      recalls,
    },
    overhead: { ...state.overhead },
    ...state.inherited === null ? {} : {
      inheritance: {
        mode: state.inherited.mode,
        ...state.inherited.parentSession === undefined ? {} : { parentSession: state.inherited.parentSession },
        throughStep: state.inherited.throughStep,
        inheritedBlockCount: state.inherited.blockIds.filter(id => state.blocks[id]?.auto !== 'recall').length,
      },
    },
  }
}

/** Format a concise, user-friendly status overview for `/attention` or `/attention status`. */
export function formatStatus(info: SessionInspection): string {
  const win = info.contextWindow === undefined ? '' : ` / ${formatTokens(info.contextWindow)} window`
  const comp = info.compactThreshold === undefined ? 'off' : `${formatTokens(info.compactThreshold)} (${Math.round(info.config.compactRatio * 100)}%)`
  const cacheHit = info.cache.reported === 0
    ? 'no usage reported yet'
    : `${info.cache.hits}/${info.cache.reported} hits (last read ${formatTokens(info.cache.lastRead)} / ${formatTokens(info.cache.lastInput)})`
  const auxCalls = info.overhead.tidyCalls + info.overhead.compactCalls
  const lines = [
    `Attention Context — step ${info.currentStep} (organized through step ${info.organizedThroughStep}) · surface ~${formatTokens(info.surfaceTokens)} tokens${win}`,
    `Totals: ${info.totals.blocks} blocks (${info.totals.folded} folded, ${info.totals.unfolded} unfolded, ${info.totals.absorbed} absorbed) · ~${formatTokens(info.totals.savedTokens)} tokens saved · ${info.totals.recalls} recall${info.totals.recalls === 1 ? '' : 's'}`,
    ...auxCalls === 0 ? [] : [
      `Extra spend (${info.overhead.tidyCalls} tidy, ${info.overhead.compactCalls} compact): cached input ${formatTokens(info.overhead.inputCached)} · uncached input ${formatTokens(info.overhead.inputUncached)} · output ${formatTokens(info.overhead.output)} (uncached)${info.overhead.estimatedCalls > 0 ? ' [estimated]' : ''}`,
    ],
    ...info.inheritance === undefined ? [] : [
      `Inherited: forked from parent (through step ${info.inheritance.throughStep}, ${info.inheritance.inheritedBlockCount} block${info.inheritance.inheritedBlockCount === 1 ? '' : 's'})`,
    ],
    `Strategy: tidy growth ${formatTokens(info.grownSinceTidy)}/${info.config.tidyEveryTokens > 0 ? formatTokens(info.config.tidyEveryTokens) : 'off'} (turn-end ${info.config.idleTidyTokens > 0 ? formatTokens(info.config.idleTidyTokens) : 'off'}) · compact at ${comp} (target ${Math.round(info.config.compactTargetRatio * 100)}%)`,
    `Cache telemetry: ${cacheHit}${info.tidyInFlight ? ' · background tidy running' : ''}${info.tidyRetryAttempts > 0 ? ` · tidy retries ${info.tidyRetryAttempts}` : ''}`,
  ]

  const visible = info.blocks.filter(item => item.block.auto !== 'recall')
  if (visible.length === 0) {
    lines.push('', 'No blocks formed yet. Run `/attention strategy` to see rules or `/attention help` for commands.')
    return lines.join('\n')
  }

  lines.push('', 'Blocks:')
  for (const item of visible) {
    const b = item.block
    const tag = b.auto === 'global' ? 'compacted' : b.by
    let detail: string = b.status
    if (b.status === 'folded' && b.folded !== undefined) {
      detail = `folded (${b.folded.trigger}, -${formatTokens(item.savedTokens)} tokens${b.recalls > 0 ? `, recalled ×${b.recalls}` : ''})`
    } else if (b.status === 'unfolded') {
      detail = 'unfolded (verbatim)'
    } else if (b.status === 'absorbed') {
      detail = `absorbed into ${b.absorbedBy ?? '?'}${b.recalls > 0 ? `, recalled ×${b.recalls}` : ''}`
    }
    lines.push(`- ${b.id} (${stepSpan(b)}) [${tag}] ${detail} — ${b.title}`)
  }
  if (info.openSteps.length > 0) {
    lines.push(`- open steps ${info.openSteps} (verbatim; the next tidy may fold them)`)
  }
  lines.push('', 'Tip: `/attention show <B#>` for details · `/attention strategy` for rules · `/attention recall <B#> [--deep] [query]` · `/attention fold <B#>` · `/attention tidy`')
  return lines.join('\n')
}

/** Format a clear explanation of the active attention-context strategy. */
export function formatStrategy(info: SessionInspection): string {
  const c = info.config
  const routeLabel = info.cache.provider === undefined && info.cache.model === undefined
    ? 'not started yet'
    : `${info.cache.provider ?? '?'} / ${info.cache.model ?? '?'}`
  return [
    'Attention Context — Active Strategy',
    '',
    '1. Unified all-blocks partitioning (unfolded vs folded):',
    `   - Step anchoring: single \`[step N]\` on each step's last root tool result (${c.stepFooter ? 'ON' : 'OFF'}), plus natural anchoring for text-only closing replies.`,
    `   - Background tidy: ${c.backgroundTidy ? 'ON' : 'OFF (reminder mode)'} · works on the open steps (${info.openSteps.length > 0 ? info.openSteps : 'none now'}); it only folds, and whatever it leaves open is offered again later. Folded blocks stay untouched to preserve the prefix cache.`,
    `   - Tidy triggers: in-turn growth ${c.tidyEveryTokens > 0 ? formatTokens(c.tidyEveryTokens) : 'off'} (currently ${formatTokens(info.grownSinceTidy)}) · turn-end ${c.idleTidyTokens > 0 ? formatTokens(c.idleTidyTokens) : 'off'} · model trigger tool \`context_tidy\` · output cap ${c.tidyMaxTokens}.`,
    '   - Immediate landing: no payback guessing or veto delay — folds produced by tidy land before the next step.',
    '',
    '2. Owned CompactionEngine (ctx.compaction) with 7 high-availability safeguards:',
    `   - Route: ${routeLabel} · Trigger: ${c.compactRatio > 0 ? `${Math.round(c.compactRatio * 100)}% of window capped below (window − maxTokens − ${formatTokens(c.compactHeadroomTokens)} headroom)${info.compactThreshold === undefined ? '' : ` ≈ ${formatTokens(info.compactThreshold)} tokens`}` : 'automatic pressure OFF (overflow & /compact active)'}.`,
    `   - Multi-block compaction: model may produce multiple compacted blocks while keeping critical blocks unfolded verbatim, converging below ${Math.round(c.compactTargetRatio * 100)}% of threshold with deterministic L2/L3 fallback.`,
    `   - Preserved recent tail: ${Math.round(c.compactKeepRatio * 100)}% of threshold · overflow auto-retries: ${c.maxOverflowRetries} · model-switch pre-check & /compact enabled.`,
    '',
    '3. Safety & multi-level recall:',
    `   - Verbatim preserved user kinds: ${c.preserveSourceKinds.join(', ')} (carried across nested folds & compactions).`,
    `   - Multi-level recall: default lists covered child blocks for drill-down; pass \`deep: true\` to penetrate leaf originals. Page budget: ${formatTokens(c.recallMaxTokens)} tokens · bookkeeping collapse after ${c.recallCollapseSteps > 0 ? `${c.recallCollapseSteps} steps` : 'off'}.`,
    `   - Environment probes: ${c.envProbes.length > 0 ? c.envProbes.join(', ') : 'none'}.`,
  ].join('\n')
}

/** Format full details of one block for `/attention show <B#>`. */
export function formatBlockDetail(state: AttentionContextState, info: SessionInspection, blockId: string): string {
  const item = info.blocks.find(entry => entry.block.id === blockId)
  if (item === undefined) throw new Error(`unknown block "${blockId}"; run /attention to list available blocks`)
  const b = item.block
  const lines = [
    `${b.id} (${stepSpan(b)}) — ${b.title}`,
    `Status: ${b.status}${b.absorbedBy === undefined ? '' : ` · inside ${b.absorbedBy}`} · Author: ${b.by}${b.request?.by !== undefined && b.request.by !== b.by ? ` · Decided by: ${b.request.by}` : ''}${b.auto === undefined ? '' : ` · Auto: ${b.auto}`}`,
  ]
  if (b.evidence !== undefined) lines.push(`Evidence: ${b.evidence}`)
  if (b.note !== undefined) lines.push(`Note: ${b.note}`)
  if (b.folded !== undefined) {
    lines.push(`Folded: step ${b.folded.step} · trigger=${b.folded.trigger} · ~${formatTokens(b.folded.shadowedTokens)} → ~${formatTokens(b.folded.placeholderTokens)} tokens (saved ~${formatTokens(item.savedTokens)}) · recalls=${b.recalls}`)
  }
  if (b.request !== undefined) {
    lines.push(`Summary: ${b.request.summary}`)
    if (b.request.keep !== undefined) lines.push(`Keep: ${b.request.keep}`)
    if (b.request.open !== undefined) lines.push(`Open: ${b.request.open}`)
  }
  lines.push(activityLine(state, b, {}))
  lines.push(...changeLines(state, b))
  return lines.join('\n')
}
