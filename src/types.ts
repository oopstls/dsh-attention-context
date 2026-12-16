/**
 * Vocabulary of the attention-context plugin: configuration, durable plugin
 * records, wire projection view types, and message/LLM augmentations.
 *
 * @module dsh-attention-context/types
 */

import type { ContextFormed } from '@deepseek-ai/dsh-llm'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

/** Who drew a block's boundary or decided it. */
export type BlockAuthor = 'model' | 'harness' | 'tidy' | 'user'

/**
 * Active form of a block:
 * - `'fold'` / `'folded'`: replaced on the surface with its summary placeholder (originals stay recallable).
 * - `'unfolded'`: kept verbatim on the surface (untouched by routine tidy; eligible for global compaction or manual fold).
 */
export type BlockDecision = 'fold' | 'unfolded'

/** Lifecycle status of a block. */
export type BlockStatus = 'unfolded' | 'folded' | 'absorbed'

/** What whoever folds a block writes about it; deliberately not tied to one kind of work. */
export interface SummaryFields {
  /** What this stretch of work produced or concluded. */
  readonly summary: string
  /** Exact things later work needs: names, numbers, paths, decisions, wording. */
  readonly keep?: string | undefined
  /** What is unfinished or undecided. */
  readonly open?: string | undefined
}

/** Plugin configuration; every field has a default. */
export interface AttentionContextConfig {
  /** Tag the last root tool result of each step with `[step N]` so background tidy and compaction can anchor boundaries. Defaults to `true`. */
  stepFooter?: boolean
  /** Run a cache-sharing background model call over newly added steps to partition and fold finished work. Defaults to `true`. */
  backgroundTidy?: boolean
  /** Surface growth in tokens since the last tidy/fold that starts a background tidy (a reminder when `backgroundTidy` is off); `0` disables. Defaults to `50000`. */
  tidyEveryTokens?: number
  /** Surface growth in tokens that starts a tidy when a turn ends; `0` disables. Defaults to `4000`. */
  idleTidyTokens?: number
  /** Output cap of one tidy call (thinking models count reasoning tokens against this cap). Defaults to `8000`. */
  tidyMaxTokens?: number
  /** Window fraction at which global multi-block compaction triggers (`0` disables automatic pressure compaction). Defaults to `0.7`. */
  compactRatio?: number
  /** Target surface size after global compaction, as a fraction of the compaction threshold. Defaults to `0.55`. */
  compactTargetRatio?: number
  /** Fraction of the compaction threshold kept verbatim as the most recent work. Defaults to `0.1`. */
  compactKeepRatio?: number
  /** Absolute cap on the automatic compaction trigger, whatever the window (`0` = no cap). Defaults to `400000`. */
  compactCapTokens?: number
  /** Re-organize history early (a global compaction pass) when the agent shows signs of losing track. Defaults to `false`. */
  rotRetidy?: boolean
  /** Smallest surface (tokens) at which an early re-organization, by rot signal or by `context_compact`, runs. Defaults to `120000`. */
  rotMinTokens?: number
  /** Physical safety headroom tokens reserved below `contextWindow - maxTokens` when computing the effective compaction trigger. Defaults to `32768`. */
  compactHeadroomTokens?: number
  /** Output cap of one global compaction model call (reasoning included). Defaults to `12000`. */
  compactMaxTokens?: number
  /** Maximum automatic overflow-recovery retries per assistant turn when a provider reports `CONTEXT_WINDOW_EXCEEDED`. Defaults to `2`. */
  maxOverflowRetries?: number
  /** Token budget of one `context_recall` page. Defaults to `20000`. */
  recallMaxTokens?: number
  /** A step that only called this plugin's own tools is collapsed to one line once it is this many steps old; `0` disables. Defaults to `10`. */
  recallCollapseSteps?: number
  /**
   * User-message source kinds never rewritten by a model. Built-in quotable kinds (`user`,
   * `user-question-reply`, `compact-checkpoint`) are folded with the block and quoted verbatim
   * at the top of its placeholder (surviving nested folds and compactions); any additional kinds
   * act as split barriers. Defaults to `['user', 'user-question-reply', 'compact-checkpoint']`.
   */
  preserveSourceKinds?: string[]
  /** Environment probes run before every step; `git` is built in. Defaults to `['git']`. */
  envProbes?: string[]
  /** Emit structured single-line debug traces for tidy, compaction, and recall (also enabled by `DSH_ATTENTION_CONTEXT_DEBUG=1`). Defaults to `false`. */
  debug?: boolean
}

/** Fully resolved configuration. */
export type ResolvedConfig = Required<AttentionContextConfig>

/** `plugin:attention-context/block` — a block was formed over a step range. */
export interface BlockRecord extends Partial<SummaryFields> {
  readonly blockId: string
  /** First global step, inclusive. */
  readonly from: number
  /** Last global step, inclusive. */
  readonly to: number
  readonly title: string
  readonly by: BlockAuthor
  readonly decision: BlockDecision
  /** Why this block was formed. */
  readonly evidence?: string
  /** Harness housekeeping: a collapsed recall/bookkeeping step, or a block formed by global compaction. */
  readonly auto?: 'recall' | 'global'
}

/** `plugin:attention-context/decide` — an existing unfolded block was decided (e.g. manually folded). */
export interface DecideRecord extends Partial<SummaryFields> {
  readonly blockId: string
  readonly decision: BlockDecision
  readonly by?: BlockAuthor
  readonly reason?: string
}

/** Why a fold landed on the surface. */
export type FoldTrigger = 'tidy' | 'global' | 'overflow' | 'manual' | 'forced' | 'recall'

/** `plugin:attention-context/folded` — a fold landed on the surface. */
export interface FoldedRecord {
  readonly blockId: string
  /** Every shadowed surface node, in surface order across segments. */
  readonly shadowedSeqs: number[]
  /** Placeholder nodes that replaced the segments, in surface order. */
  readonly placeholderSeqs: number[]
  /** Route-priced tokens of the shadowed nodes. */
  readonly shadowedTokens: number
  /** Heuristic tokens of the placeholders. */
  readonly placeholderTokens: number
  readonly trigger: FoldTrigger
  /** Blocks this fold took in whole, with the surface nodes each still had, so they stay recallable by id. */
  readonly absorbed?: { blockId: string; seqs: number[] }[]
}

/** `plugin:attention-context/tidy` — a background tidy call started over `fromStep..snapshotStep`. */
export interface TidyRecord {
  readonly snapshotStep: number
  readonly fromStep: number
  readonly surfaceTokens: number
  /** Surface growth that warranted the call; an unanswered call is retried once growth is past it again. */
  readonly threshold?: number
}

/** One block a tidy or compaction call formed. */
export interface TidyProposalRecord {
  readonly from: number
  readonly to: number
  readonly title: string
  readonly decision: BlockDecision
  readonly summary?: string | undefined
  readonly keep?: string | undefined
  readonly open?: string | undefined
}

/**
 * `plugin:attention-context/tidy-result` — the tidy call started at seq `tidySeq` answered (or failed).
 * Recorded the moment it answers, so its decisions survive the process ending before the next step.
 */
export interface TidyResultRecord {
  readonly tidySeq: number
  readonly snapshotStep: number
  readonly fromStep: number
  readonly proposals?: TidyProposalRecord[]
  readonly error?: string
}

/** `plugin:attention-context/tidy-harvested` — the result of the tidy call started at `tidySeq` was applied. */
export interface TidyHarvestedRecord {
  readonly tidySeq: number
  readonly throughStep: number
}

/** `plugin:attention-context/env` — an environment probe's snapshot changed. */
export interface EnvRecord {
  readonly snapshot: Record<string, string[]>
}

/** `plugin:attention-context/aux-usage` — token usage of one auxiliary plugin LLM call (tidy or compaction). */
export interface AuxUsageRecord {
  readonly kind: 'tidy' | 'compact'
  /** Prompt tokens served from the provider's prompt cache (cheap). */
  readonly inputCached: number
  /** Prompt tokens not served from cache (uncached input + cache write). */
  readonly inputUncached: number
  /** Completion tokens (including reasoning) — never cached. */
  readonly output: number
  /** True when the adapter did not report exact provider usage and local estimation was used. */
  readonly estimated?: true | undefined
}

/** Cumulative extra token spend of this plugin's auxiliary LLM calls in this session. */
export interface OverheadStats {
  readonly tidyCalls: number
  readonly compactCalls: number
  readonly inputCached: number
  readonly inputUncached: number
  readonly output: number
  readonly estimatedCalls: number
}

/** `plugin:attention-context/recalled` — a block's original was read back. */
export interface RecalledRecord {
  readonly blockId: string
  readonly offset: number
  readonly returned: number
}

/** Fork inheritance summary exposed to UI clients. */
export interface WireInheritanceView {
  readonly mode: 'fork'
  readonly parentSession?: string | undefined
  readonly throughStep: number
  readonly inheritedBlockCount: number
}

/** Client-visible summary of one block, projected over the session-projection wire. */
export interface WireBlockView {
  readonly id: string
  readonly from: number
  readonly to: number
  readonly title: string
  readonly by: BlockAuthor
  readonly status: BlockStatus
  readonly auto?: 'recall' | 'global' | undefined
  readonly evidence?: string | undefined
  readonly summary?: string | undefined
  readonly keep?: string | undefined
  readonly open?: string | undefined
  readonly decidedBy?: BlockAuthor | undefined
  readonly note?: string | undefined
  readonly trigger?: string | undefined
  readonly shadowedTokens?: number | undefined
  readonly placeholderTokens?: number | undefined
  readonly savedTokens?: number | undefined
  /** Estimated tokens currently occupying the live surface (placeholder tokens when folded, verbatim tokens when unfolded). */
  readonly currentTokens?: number | undefined
  readonly foldedStep?: number | undefined
  readonly absorbedBy?: string | undefined
  readonly recalls: number
  readonly toolCount?: number | undefined
  readonly failedTools?: number | undefined
  readonly changes?: string[] | undefined
  readonly userQuotes?: number | undefined
  /** True when this block was inherited from the parent session via fork. */
  readonly inherited?: true | undefined
}

/** Active chunking and compaction strategy exposed to UI clients. */
export interface WireStrategyView {
  readonly stepFooter: boolean
  readonly backgroundTidy: boolean
  readonly tidyEveryTokens: number
  readonly idleTidyTokens: number
  readonly compactRatio: number
  readonly compactTargetRatio: number
  readonly compactKeepRatio: number
  readonly compactHeadroomTokens: number
  readonly maxOverflowRetries: number
  readonly recallMaxTokens: number
  readonly recallCollapseSteps: number
}

/** Client-visible projection view for one session's attention context (`useProjection('attentionContext')`). */
export interface AttentionContextWireView {
  readonly version: 2
  readonly currentStep: number
  readonly organizedThroughStep: number
  readonly compactedThroughStep: number
  readonly lastRequestTime: number | null
  readonly cache: {
    readonly reported: number
    readonly hits: number
    readonly lastInput: number
    readonly lastRead: number
  }
  readonly tidy: {
    readonly pendingProposals: number
    readonly retryAttempts: number
    readonly lastTidySeq: number
  }
  readonly totals: {
    readonly blocks: number
    readonly folded: number
    readonly unfolded: number
    readonly absorbed: number
    readonly savedTokens: number
    readonly tailTokens?: number | undefined
    readonly recalls: number
  }
  readonly overhead: OverheadStats
  readonly inheritance?: WireInheritanceView | undefined
  readonly blocks: readonly WireBlockView[]
  readonly strategy: WireStrategyView
}

/** `plugin:attention-context/reorganized` — an early re-organization pass ran. */
export interface ReorganizedRecord {
  readonly step: number
  readonly reason: string
  readonly before: number
  readonly after: number
  readonly compacted: boolean
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    /** A block was formed over a range of global steps (folded or unfolded). */
    'plugin:attention-context/block': BlockRecord
    /** An unfolded block received an updated decision. */
    'plugin:attention-context/decide': DecideRecord
    /** A fold landed: the listed surface nodes were replaced by the listed placeholders. */
    'plugin:attention-context/folded': FoldedRecord
    /** A background tidy call started. */
    'plugin:attention-context/tidy': TidyRecord
    /** A background tidy call answered; surface growth is measured from its start from now on. */
    'plugin:attention-context/tidy-result': TidyResultRecord
    /** A tidy result was applied and materialized into blocks. */
    'plugin:attention-context/tidy-harvested': TidyHarvestedRecord
    /** Token usage of one auxiliary plugin LLM call (background tidy or global compaction). */
    'plugin:attention-context/aux-usage': AuxUsageRecord
    /** An early re-organization ran (model request or rot signal), with surface size before and after. */
    'plugin:attention-context/reorganized': ReorganizedRecord
    /** An environment probe reported a changed snapshot before a step. */
    'plugin:attention-context/env': EnvRecord
    /** A block's original messages were read back by the model. */
    'plugin:attention-context/recalled': RecalledRecord
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Live attention-context block state and strategy view for opened Sessions (excluded from Session list summaries). */
    attentionContext: SessionProjectionSummaryExcluded<AttentionContextWireView>
  }
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /**
     * A message this plugin put on the surface: a folded/compacted block's placeholder
     * (with its block and segment) or a lightweight reminder notice.
     * @persistenceAttribution
     */
    'attention-context': {
      kind: 'attention-context'
      role: 'placeholder' | 'notice'
      blockId?: string
      segment?: number
      reminder?: true
    } & ContextFormed
  }
}

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    /** The background tidy call partitioning and deciding blocks over newly added steps. */
    'attention-context-tidy': true
    /** The global multi-block compaction call. */
    'attention-context-compact': true
  }
}
