/**
 * Pure replay fold of every attention-context fact in a Session log:
 * - global step index (including tool facts, `hasTools`, and short user/assistant previews for
 *   anchoring unmarked text-only turn-closing replies),
 * - `lastStepCallId` so `[step N]` is tagged only once on the last root tool result of a step,
 * - surface node ownership + verbatim user quotes carried across nested folds & compactions (`qs`),
 * - unified all-blocks model (`unfolded` | `folded` | `absorbed`) and `organizedThroughStep` watermark,
 * - environment snapshots, tidy lifecycle, auxiliary LLM spend ledger, and fork inheritance.
 *
 * @module dsh-attention-context/projection
 */
import { z } from 'zod';
import { pluginRecordOf } from '@deepseek-ai/dsh-session-store';
import { toolEffects } from "./env.js";
/** Projection key exposed to host services and opened Session clients (`useProjection('attentionContext')`). */
export const PROJECTION_KEY = 'attentionContext';
const authorEnum = z.enum(['model', 'harness', 'tidy', 'user']);
const effectSchema = z.object({ kind: z.enum(['file', 'packages', 'vcs', 'env', 'process']), what: z.string() });
const callFactSchema = z.object({
    name: z.string(),
    brief: z.string(),
    failed: z.string().optional(),
    /** State-changing effects of a successful call, read off its arguments. */
    effects: z.array(effectSchema).optional(),
});
const stepFactSchema = z.object({
    /** Seq of the step's `step/start`. */
    seq: z.number().int().nonnegative(),
    calls: z.array(callFactSchema),
    /** True when the step's assistant message emitted at least one tool call. */
    hasTools: z.boolean().optional(),
    /** Short snippet of the human user message that opened this step, if any. */
    userPreview: z.string().optional(),
    /** Short snippet of the assistant text reply when this step made no tool calls. */
    assistantPreview: z.string().optional(),
});
/** One verbatim user message carried inside a folded placeholder so nested folds/compactions never lose it. */
const carriedQuoteSchema = z.object({
    s: z.number().int().nonnegative(),
    q: z.string(),
    n: z.number().int().nonnegative().optional(),
});
/**
 * Owner of one surface node: the inclusive step range it stands for (`f`, `t`; `0` before the first step),
 * the source kind of a user message (`k`), and whether it entered by replacement (`r`).
 */
const nodeSchema = z.object({
    f: z.number().int().nonnegative(),
    t: z.number().int().nonnegative(),
    k: z.string().optional(),
    r: z.literal(true).optional(),
    q: z.string().optional(),
    n: z.number().int().nonnegative().optional(),
    qs: z.array(carriedQuoteSchema).optional(),
    /** Heuristic token estimate of this live surface node for UI display. */
    tk: z.number().int().nonnegative().optional(),
});
/**
 * Source kinds of user messages whose words a fold quotes verbatim in its placeholder instead of
 * splitting around them: what a person wrote or answered, and another backend's checkpoint.
 */
export const QUOTABLE_KINDS = new Set(['user', 'user-question-reply', 'compact-checkpoint']);
/** Most characters of one message kept for quoting; longer messages are quoted head-first with a recall pointer. */
export const QUOTE_CHARS = 6000;
const summarySchema = {
    summary: z.string().optional(),
    keep: z.string().optional(),
    open: z.string().optional(),
};
const requestSchema = z.object({
    summary: z.string(),
    keep: z.string().optional(),
    open: z.string().optional(),
    requestedAtStep: z.number().int().nonnegative(),
    by: authorEnum,
});
const foldedSchema = z.object({
    shadowedSeqs: z.array(z.number().int().nonnegative()),
    placeholderSeqs: z.array(z.number().int().nonnegative()),
    shadowedTokens: z.number().nonnegative(),
    placeholderTokens: z.number().nonnegative(),
    step: z.number().int().nonnegative(),
    trigger: z.string(),
});
/**
 * A block in the unified all-blocks model:
 * - `unfolded`: kept verbatim on the surface (untouched by routine tidy; eligible for global compaction or manual fold).
 * - `folded`: replaced by its summary placeholder on the surface.
 * - `absorbed`: taken in whole by an outer compaction/fold block (originals remain recallable by block id).
 */
const blockSchema = z.object({
    id: z.string(),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
    title: z.string(),
    by: authorEnum,
    evidence: z.string().optional(),
    auto: z.enum(['recall', 'global']).optional(),
    status: z.enum(['unfolded', 'folded', 'absorbed']),
    request: requestSchema.optional(),
    folded: foldedSchema.optional(),
    absorbedBy: z.string().optional(),
    /** Surface nodes an unfolded block held when absorbed, so it stays recallable. */
    originals: z.array(z.number().int().nonnegative()).optional(),
    note: z.string().optional(),
    recalls: z.number().int().nonnegative(),
});
const envEntrySchema = z.object({
    step: z.number().int().nonnegative(),
    snapshot: z.record(z.string(), z.array(z.string())),
});
const stateSchema = z.object({
    steps: z.array(stepFactSchema),
    /** Tool call id of the last tool-call in the current step's assistant/message (for single-tag `[step N]`). */
    lastStepCallId: z.string().nullable(),
    pendingCalls: z.record(z.string(), z.object({
        step: z.number().int().positive(),
        name: z.string(),
        brief: z.string(),
        effects: z.array(effectSchema).optional(),
    })),
    nodes: z.record(z.string(), nodeSchema),
    blocks: z.record(z.string(), blockSchema),
    order: z.array(z.string()),
    nextBlock: z.number().int().positive(),
    placeholders: z.record(z.string(), z.string()),
    /** Highest step already partitioned by tidy or global compaction; routine tidy only inspects steps after this. */
    organizedThroughStep: z.number().int().nonnegative(),
    /** Seq watermark for measuring newly grown surface tokens since the last tidy/fold. */
    tidySeq: z.number().int().nonnegative(),
    tidyRetry: z.object({
        threshold: z.number().nonnegative(),
        attempts: z.number().int().positive(),
        seq: z.number().int().nonnegative(),
    }).nullable(),
    pendingTidy: z.object({
        tidySeq: z.number().int().nonnegative(),
        fromStep: z.number().int().positive(),
        snapshotStep: z.number().int().nonnegative(),
        proposals: z.array(z.object({
            from: z.number().int().positive(),
            to: z.number().int().positive(),
            title: z.string(),
            decision: z.enum(['fold', 'unfolded']),
            summary: z.string().optional(),
            keep: z.string().optional(),
            open: z.string().optional(),
        })),
    }).nullable(),
    openCompactions: z.array(z.string()),
    openTurn: z.number().int().nonnegative().nullable(),
    /**
     * First global step of the open turn (`null` between turns). User messages owned by steps from here on
     * are the live instructions of the running turn: they stay verbatim on the surface (fold barriers)
     * instead of being quoted into a placeholder under the "archived history" disclaimer.
     */
    openTurnFrom: z.number().int().positive().nullable().optional(),
    lastRequestSeq: z.number().int().nonnegative().nullable(),
    lastRequestTime: z.number().nullable(),
    env: z.array(envEntrySchema),
    compactedThroughStep: z.number().int().nonnegative(),
    openJobs: z.record(z.string(), z.number().int().nonnegative()),
    cache: z.object({
        reported: z.number().int().nonnegative(),
        hits: z.number().int().nonnegative(),
        lastInput: z.number().nonnegative(),
        lastRead: z.number().nonnegative(),
    }),
    overhead: z.object({
        tidyCalls: z.number().int().nonnegative(),
        compactCalls: z.number().int().nonnegative(),
        inputCached: z.number().nonnegative(),
        inputUncached: z.number().nonnegative(),
        output: z.number().nonnegative(),
        estimatedCalls: z.number().int().nonnegative(),
    }),
    inheritedEventCount: z.number().int().nonnegative(),
    parentSession: z.string().optional(),
    inherited: z.object({
        mode: z.literal('fork'),
        parentSession: z.string().optional(),
        throughStep: z.number().int().nonnegative(),
        blockIds: z.array(z.string()),
    }).nullable(),
});
const wireBlockSchema = z.object({
    id: z.string(),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
    title: z.string(),
    by: authorEnum,
    status: z.enum(['unfolded', 'folded', 'absorbed']),
    auto: z.enum(['recall', 'global']).optional(),
    evidence: z.string().optional(),
    summary: z.string().optional(),
    keep: z.string().optional(),
    open: z.string().optional(),
    decidedBy: authorEnum.optional(),
    note: z.string().optional(),
    trigger: z.string().optional(),
    shadowedTokens: z.number().nonnegative().optional(),
    placeholderTokens: z.number().nonnegative().optional(),
    savedTokens: z.number().nonnegative().optional(),
    currentTokens: z.number().nonnegative().optional(),
    foldedStep: z.number().int().nonnegative().optional(),
    absorbedBy: z.string().optional(),
    recalls: z.number().int().nonnegative(),
    toolCount: z.number().int().nonnegative().optional(),
    failedTools: z.number().int().nonnegative().optional(),
    changes: z.array(z.string()).optional(),
    userQuotes: z.number().int().nonnegative().optional(),
    inherited: z.literal(true).optional(),
});
const wireStrategySchema = z.object({
    stepFooter: z.boolean(),
    backgroundTidy: z.boolean(),
    tidyEveryTokens: z.number().nonnegative(),
    idleTidyTokens: z.number().nonnegative(),
    compactRatio: z.number().min(0).max(1),
    compactTargetRatio: z.number().min(0.1).max(0.95),
    compactKeepRatio: z.number().min(0).max(0.9),
    compactHeadroomTokens: z.number().int().nonnegative(),
    maxOverflowRetries: z.number().int().nonnegative(),
    recallMaxTokens: z.number().int().positive(),
    recallCollapseSteps: z.number().int().nonnegative(),
});
export const wireViewSchema = z.object({
    version: z.literal(2),
    currentStep: z.number().int().nonnegative(),
    organizedThroughStep: z.number().int().nonnegative(),
    compactedThroughStep: z.number().int().nonnegative(),
    lastRequestTime: z.number().nullable(),
    cache: z.object({
        reported: z.number().int().nonnegative(),
        hits: z.number().int().nonnegative(),
        lastInput: z.number().nonnegative(),
        lastRead: z.number().nonnegative(),
    }),
    tidy: z.object({
        pendingProposals: z.number().int().nonnegative(),
        retryAttempts: z.number().int().nonnegative(),
        lastTidySeq: z.number().int().nonnegative(),
    }),
    totals: z.object({
        blocks: z.number().int().nonnegative(),
        folded: z.number().int().nonnegative(),
        unfolded: z.number().int().nonnegative(),
        absorbed: z.number().int().nonnegative(),
        savedTokens: z.number().nonnegative(),
        tailTokens: z.number().nonnegative().optional(),
        recalls: z.number().int().nonnegative(),
    }),
    overhead: z.object({
        tidyCalls: z.number().int().nonnegative(),
        compactCalls: z.number().int().nonnegative(),
        inputCached: z.number().nonnegative(),
        inputUncached: z.number().nonnegative(),
        output: z.number().nonnegative(),
        estimatedCalls: z.number().int().nonnegative(),
    }),
    inheritance: z.object({
        mode: z.literal('fork'),
        parentSession: z.string().optional(),
        throughStep: z.number().int().nonnegative(),
        inheritedBlockCount: z.number().int().nonnegative(),
    }).optional(),
    blocks: z.array(wireBlockSchema),
    strategy: wireStrategySchema,
});
const BRIEF_CHARS = 96;
const FAILURE_CHARS = 160;
const PREVIEW_CHARS = 60;
const MAX_ENV_ENTRIES = 200;
/** The plugin's own `[step N]` footer, stripped from recorded failure lines. */
export const STEP_TAG = /\s*\[step \d+\]\s*$/u;
const EXIT_FAILURE = /(?:^|\n)\s*\[?\s*(?:exit(?:ed)?(?: with)?(?: status| code)?|exit_code|returncode|return code)\s*[:=]?\s*([1-9]\d*)\b/iu;
const SIGNAL_FAILURE = /(?:^|\n)\s*\[killed by signal: ([^\]\n]+)\]/u;
function firstMessageLine(text) {
    return text.split('\n').map(line => line.trim()).find(line => line.length > 0 && !/^\[[a-z ]+(?::[^\]]*)?\]$/iu.test(line) && !EXIT_FAILURE.test(line));
}
const BRIEF_KEYS = ['command', 'cmd', 'file_path', 'path', 'pattern', 'url', 'query', 'name'];
/** One-line description of a tool call's arguments. */
export function briefArguments(raw) {
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        return clip(raw.replace(/\s+/gu, ' '), BRIEF_CHARS);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
        return clip(raw, BRIEF_CHARS);
    const record = parsed;
    if (typeof record['block'] === 'string' && record['block'].length > 0) {
        const query = typeof record['query'] === 'string' && record['query'].length > 0 ? ` "${record['query']}"` : '';
        const range = typeof record['from'] === 'number' || typeof record['to'] === 'number' ? ` steps ${String(record['from'] ?? '…')}–${String(record['to'] ?? '…')}` : '';
        const deep = record['deep'] === true ? ' deep' : '';
        return clip(`${record['block']}${range}${query}${deep}`.replace(/\s+/gu, ' '), BRIEF_CHARS);
    }
    if (Array.isArray(record['blocks']) && record['blocks'].length > 0) {
        const deep = record['deep'] === true ? ' deep' : '';
        return clip(`${record['blocks'].map(String).join(',')}${deep}`, BRIEF_CHARS);
    }
    for (const key of BRIEF_KEYS) {
        const value = record[key];
        if (typeof value === 'string' && value.length > 0)
            return clip(value.replace(/\s+/gu, ' '), BRIEF_CHARS);
    }
    const first = Object.values(record).find((value) => typeof value === 'string');
    return clip((first ?? raw).replace(/\s+/gu, ' '), BRIEF_CHARS);
}
/** Truncate by code point with an ellipsis. */
export function clip(text, max) {
    const points = Array.from(text);
    return points.length <= max ? text : `${points.slice(0, max - 1).join('')}…`;
}
function failureLine(event) {
    const text = event.data.message.content
        .map(block => (block.type === 'text' ? block.text.replace(STEP_TAG, '') : ''))
        .join(' ')
        .trim();
    if (event.data.message.isError !== true) {
        const exit = EXIT_FAILURE.exec(text);
        const signal = exit === null ? SIGNAL_FAILURE.exec(text) : null;
        if (exit === null && signal === null)
            return undefined;
        const status = exit !== null ? `exit code ${exit[1]}` : `killed by signal ${signal[1]}`;
        const detail = firstMessageLine(text);
        return clip(detail === undefined ? status : `${status}: ${detail}`, FAILURE_CHARS);
    }
    const line = text.split('\n').find(candidate => candidate.trim().length > 0) ?? 'failed';
    return clip(line.trim(), FAILURE_CHARS);
}
function estimateContentTokens(blocks) {
    if (blocks === undefined || blocks.length === 0)
        return 0;
    let chars = 0;
    for (const b of blocks) {
        if (typeof b.text === 'string')
            chars += b.text.length;
        else if (typeof b.thinking === 'string')
            chars += b.thinking.length;
        else if (typeof b.arguments === 'string')
            chars += b.arguments.length + 24;
        else
            chars += 64;
    }
    return Math.max(1, Math.ceil(chars / 4));
}
function estimateEventTokens(event) {
    if (event.type === 'user/message')
        return estimateContentTokens(event.data.content);
    if (event.type === 'assistant/message')
        return estimateContentTokens(event.data.message?.content);
    if (event.type === 'tool/result')
        return estimateContentTokens(event.data.message?.content);
    return 0;
}
function quoteOf(event) {
    if (event.type !== 'user/message' || !QUOTABLE_KINDS.has(event.data.source.kind))
        return {};
    const text = event.data.content
        .map(block => (block.type === 'text' ? block.text : `[${block.type}]`))
        .join('\n')
        .trim();
    return text.length <= QUOTE_CHARS ? { q: text } : { q: text.slice(0, QUOTE_CHARS), n: text.length };
}
function withBlock(state, id, patch) {
    const block = Object.hasOwn(state.blocks, id) ? state.blocks[id] : undefined;
    if (block === undefined)
        return state;
    const next = patch(block);
    if (next === undefined || next === block)
        return state;
    return { ...state, blocks: { ...state.blocks, [id]: next } };
}
const blockRecordSchema = z.object({
    blockId: z.string().min(1),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
    title: z.string(),
    by: authorEnum,
    decision: z.enum(['fold', 'unfolded']),
    evidence: z.string().optional(),
    auto: z.enum(['recall', 'global']).optional(),
    ...summarySchema,
});
const decideRecordSchema = z.object({
    blockId: z.string().min(1),
    decision: z.enum(['fold', 'unfolded']),
    by: authorEnum.optional(),
    reason: z.string().optional(),
    ...summarySchema,
});
const foldedRecordSchema = z.object({
    blockId: z.string().min(1),
    shadowedSeqs: z.array(z.number().int().nonnegative()),
    placeholderSeqs: z.array(z.number().int().nonnegative()),
    shadowedTokens: z.number().nonnegative(),
    placeholderTokens: z.number().nonnegative(),
    trigger: z.string(),
    absorbed: z.array(z.object({ blockId: z.string(), seqs: z.array(z.number().int().nonnegative()) })).optional(),
});
const tidyResultSchema = z.object({
    tidySeq: z.number().int().nonnegative(),
    fromStep: z.number().int().positive(),
    snapshotStep: z.number().int().nonnegative(),
    proposals: stateSchema.shape.pendingTidy.unwrap().shape.proposals.optional(),
    error: z.string().optional(),
});
const tidyRecordSchema = z.object({ threshold: z.number().nonnegative().optional() });
const tidyHarvestedSchema = z.object({
    tidySeq: z.number().int().nonnegative(),
    throughStep: z.number().int().nonnegative(),
});
const recalledSchema = z.object({ blockId: z.string().min(1), offset: z.number(), returned: z.number() });
const envRecordSchema = z.object({ snapshot: z.record(z.string(), z.array(z.string())) });
const auxUsageSchema = z.object({
    kind: z.enum(['tidy', 'compact']),
    inputCached: z.number().nonnegative(),
    inputUncached: z.number().nonnegative(),
    output: z.number().nonnegative(),
    estimated: z.literal(true).optional(),
});
const noticeSourceSchema = z.object({
    kind: z.literal('attention-context'),
    role: z.string(),
    blockId: z.string().optional(),
    reminder: z.literal(true).optional(),
});
function applyRecord(state, event) {
    const record = pluginRecordOf(event);
    if (record === undefined || !record.type.startsWith('plugin:attention-context/'))
        return state;
    const step = state.steps.length;
    switch (record.type) {
        case 'plugin:attention-context/block': {
            const parsed = blockRecordSchema.safeParse(record.data);
            if (!parsed.success || Object.hasOwn(state.blocks, parsed.data.blockId))
                return state;
            const { blockId, from, to, title, by, evidence, auto, decision, summary, keep, open } = parsed.data;
            const numeric = Number(/^B(\d+)$/u.exec(blockId)?.[1] ?? 0);
            const block = {
                id: blockId,
                from,
                to,
                title,
                by,
                status: 'unfolded',
                recalls: 0,
                ...evidence === undefined ? {} : { evidence },
                ...auto === undefined ? {} : { auto },
                ...decision === 'fold' && summary !== undefined ? {
                    request: {
                        summary,
                        ...keep === undefined ? {} : { keep },
                        ...open === undefined ? {} : { open },
                        requestedAtStep: step,
                        by,
                    },
                } : {},
            };
            return {
                ...state,
                blocks: { ...state.blocks, [blockId]: block },
                order: [...state.order, blockId],
                nextBlock: Math.max(state.nextBlock, numeric + 1),
                organizedThroughStep: auto === 'recall' ? state.organizedThroughStep : Math.max(state.organizedThroughStep, to),
            };
        }
        case 'plugin:attention-context/decide': {
            const parsed = decideRecordSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            const { blockId, decision, summary, keep, open, by, reason } = parsed.data;
            return withBlock(state, blockId, (block) => {
                if (block.status !== 'unfolded')
                    return undefined;
                if (decision === 'fold' && summary !== undefined) {
                    return {
                        ...block,
                        request: {
                            summary,
                            ...keep === undefined ? {} : { keep },
                            ...open === undefined ? {} : { open },
                            requestedAtStep: step,
                            by: by ?? block.by,
                        },
                        ...reason === undefined ? {} : { note: reason },
                    };
                }
                const { request: _request, ...rest } = block;
                return { ...rest, status: 'unfolded', ...reason === undefined ? {} : { note: reason } };
            });
        }
        case 'plugin:attention-context/folded': {
            const parsed = foldedRecordSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            const { blockId, absorbed, ...folded } = parsed.data;
            let next = withBlock(state, blockId, block => ({ ...block, status: 'folded', folded: { ...folded, step } }));
            if (next === state)
                return state;
            for (const inner of absorbed ?? []) {
                next = withBlock(next, inner.blockId, (block) => {
                    const { request: _request, ...rest } = block;
                    return {
                        ...rest,
                        status: 'absorbed',
                        absorbedBy: blockId,
                        ...block.folded === undefined ? { originals: inner.seqs } : {},
                    };
                });
            }
            const placeholders = { ...next.placeholders };
            for (const seq of folded.placeholderSeqs)
                placeholders[String(seq)] = blockId;
            const own = next.blocks[blockId];
            return {
                ...next,
                placeholders,
                tidySeq: event.seq,
                organizedThroughStep: own.auto === 'recall' ? next.organizedThroughStep : Math.max(next.organizedThroughStep, own.to),
            };
        }
        case 'plugin:attention-context/tidy': {
            const parsed = tidyRecordSchema.safeParse(record.data);
            const threshold = state.tidyRetry?.threshold ?? (parsed.success ? parsed.data.threshold ?? 1 : 1);
            return { ...state, tidyRetry: { threshold, attempts: (state.tidyRetry?.attempts ?? 0) + 1, seq: event.seq } };
        }
        case 'plugin:attention-context/tidy-result': {
            const parsed = tidyResultSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            const { tidySeq, fromStep, snapshotStep, proposals, error } = parsed.data;
            if (error !== undefined)
                return state;
            return {
                ...state,
                tidySeq: Math.max(state.tidySeq, tidySeq),
                tidyRetry: state.tidyRetry !== null && state.tidyRetry.seq > tidySeq ? state.tidyRetry : null,
                pendingTidy: { tidySeq, fromStep, snapshotStep, proposals: proposals ?? [] },
            };
        }
        case 'plugin:attention-context/tidy-harvested': {
            const parsed = tidyHarvestedSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            const nextPending = state.pendingTidy?.tidySeq === parsed.data.tidySeq ? null : state.pendingTidy;
            return {
                ...state,
                pendingTidy: nextPending,
                organizedThroughStep: Math.max(state.organizedThroughStep, parsed.data.throughStep),
            };
        }
        case 'plugin:attention-context/recalled': {
            const parsed = recalledSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            return withBlock(state, parsed.data.blockId, block => ({ ...block, recalls: block.recalls + 1 }));
        }
        case 'plugin:attention-context/env': {
            const parsed = envRecordSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            return { ...state, env: [...state.env, { step, snapshot: parsed.data.snapshot }].slice(-MAX_ENV_ENTRIES) };
        }
        case 'plugin:attention-context/aux-usage': {
            if (event.seq < state.inheritedEventCount)
                return state;
            const parsed = auxUsageSchema.safeParse(record.data);
            if (!parsed.success)
                return state;
            const u = parsed.data;
            return {
                ...state,
                overhead: {
                    tidyCalls: state.overhead.tidyCalls + (u.kind === 'tidy' ? 1 : 0),
                    compactCalls: state.overhead.compactCalls + (u.kind === 'compact' ? 1 : 0),
                    inputCached: state.overhead.inputCached + u.inputCached,
                    inputUncached: state.overhead.inputUncached + u.inputUncached,
                    output: state.overhead.output + u.output,
                    estimatedCalls: state.overhead.estimatedCalls + (u.estimated === true ? 1 : 0),
                },
            };
        }
        default:
            return state;
    }
}
function surfaceIntent(event) {
    const op = event.surfaceOp;
    if (op === undefined)
        return undefined;
    const replace = typeof op === 'object' && op !== null && op.op === 'replace';
    return { replace, sources: replace ? event.sourceEventSeqs ?? [] : [] };
}
function applySurface(state, event) {
    const intent = surfaceIntent(event);
    if (intent === undefined)
        return state;
    const source = event.type === 'user/message' ? noticeSourceSchema.safeParse(event.data.source) : undefined;
    const own = source?.success === true ? source.data : undefined;
    const kind = event.type === 'user/message' ? event.data.source.kind : undefined;
    const barrier = event.type === 'system/message' || event.type === 'developer/message';
    const nodes = { ...state.nodes };
    let next = state;
    if (!intent.replace) {
        if (!barrier) {
            const step = state.steps.length;
            const quote = quoteOf(event);
            const tk = estimateEventTokens(event);
            nodes[String(event.seq)] = { f: step, t: step, ...kind === undefined ? {} : { k: kind }, ...quote, ...tk > 0 ? { tk } : {} };
            // Record short human prompt preview on the step it opened (for anchoring preceding no-tool steps).
            if (quote.q !== undefined && quote.q.length > 0 && step >= 1 && state.steps[step - 1].userPreview === undefined) {
                const steps = next.steps.slice();
                steps[step - 1] = { ...steps[step - 1], userPreview: clip(quote.q.replace(/\s+/gu, ' '), PREVIEW_CHARS) };
                next = { ...next, steps };
            }
        }
        next = { ...next, nodes };
    }
    else {
        const shadowed = intent.sources.filter(seq => Object.hasOwn(nodes, String(seq)));
        let from = Number.POSITIVE_INFINITY;
        let to = 0;
        const carriedQuotes = [];
        const seenQuotes = new Set();
        const addQuote = (entry) => {
            const key = `${entry.s}\0${entry.q}`;
            if (seenQuotes.has(key))
                return;
            seenQuotes.add(key);
            carriedQuotes.push(entry.n === undefined ? { s: entry.s, q: entry.q } : { s: entry.s, q: entry.q, n: entry.n });
        };
        for (const seq of shadowed) {
            const owner = nodes[String(seq)];
            from = Math.min(from, owner.f);
            to = Math.max(to, owner.t);
            if (owner.q !== undefined)
                addQuote({ s: owner.f, q: owner.q, ...owner.n === undefined ? {} : { n: owner.n } });
            if (owner.qs !== undefined)
                for (const item of owner.qs)
                    addQuote(item);
        }
        const ownBlock = own?.blockId === undefined ? undefined : state.blocks[own.blockId];
        if (ownBlock !== undefined && own?.role === 'placeholder') {
            from = ownBlock.from;
            to = ownBlock.to;
        }
        const by = own?.role === 'placeholder' && own.blockId !== undefined ? own.blockId : 'compaction';
        const placeholders = { ...next.placeholders };
        for (const seq of shadowed) {
            const id = placeholders[String(seq)];
            if (id === undefined)
                continue;
            delete placeholders[String(seq)];
            if (id !== by)
                next = withBlock(next, id, block => ({ ...block, status: 'absorbed', absorbedBy: by }));
        }
        if (own === undefined && shadowed.length > 1) {
            for (const id of state.order) {
                const block = next.blocks[id];
                if (block.status !== 'unfolded')
                    continue;
                const lost = shadowed.filter((seq) => {
                    const owner = nodes[String(seq)];
                    return owner.f >= block.from && owner.t <= block.to;
                });
                if (lost.length === 0)
                    continue;
                next = withBlock(next, id, (current) => {
                    const { request: _request, ...rest } = current;
                    return { ...rest, status: 'absorbed', absorbedBy: 'compaction', originals: [...current.originals ?? [], ...lost] };
                });
            }
            if (to > next.compactedThroughStep) {
                next = { ...next, compactedThroughStep: to, organizedThroughStep: Math.max(next.organizedThroughStep, to) };
            }
        }
        for (const seq of shadowed)
            delete nodes[String(seq)];
        const keepQuotes = (own?.role === 'placeholder' || kind === 'compact-checkpoint') && carriedQuotes.length > 0 ? { qs: carriedQuotes } : {};
        const tk = estimateEventTokens(event);
        if (!barrier && to > 0) {
            nodes[String(event.seq)] = { f: from, t: to, ...kind === undefined ? {} : { k: kind }, r: true, ...keepQuotes, ...tk > 0 ? { tk } : {} };
        }
        else if (!barrier && shadowed.length === 0) {
            const step = state.steps.length;
            nodes[String(event.seq)] = { f: step, t: step, ...kind === undefined ? {} : { k: kind }, r: true, ...keepQuotes, ...tk > 0 ? { tk } : {} };
        }
        next = { ...next, nodes, placeholders };
    }
    if (own?.role === 'notice' && own.reminder === true) {
        next = { ...next, tidySeq: event.seq };
    }
    return next;
}
function applyEventInner(state, event) {
    switch (event.type) {
        case 'turn/start':
            return { ...state, openTurn: event.data.turn, openTurnFrom: state.steps.length + 1 };
        case 'step/start':
            return { ...state, steps: [...state.steps, { seq: event.seq, calls: [] }], lastStepCallId: null };
        case 'tool/call': {
            if (state.steps.length === 0)
                return state;
            const effects = toolEffects(event.data.name, event.data.arguments);
            return {
                ...state,
                pendingCalls: {
                    ...state.pendingCalls,
                    [event.data.callId]: {
                        step: state.steps.length,
                        name: event.data.name,
                        brief: briefArguments(event.data.arguments),
                        ...effects.length === 0 ? {} : { effects },
                    },
                },
            };
        }
        case 'tool/result': {
            const tracked = applySurface(state, event);
            const callId = event.data.message.toolCallId;
            const call = Object.hasOwn(tracked.pendingCalls, callId) ? tracked.pendingCalls[callId] : undefined;
            if (call === undefined)
                return tracked;
            const pendingCalls = { ...tracked.pendingCalls };
            delete pendingCalls[callId];
            const failed = failureLine(event);
            const fact = {
                name: call.name,
                brief: call.brief,
                ...failed === undefined ? {} : { failed },
                ...failed === undefined && call.effects !== undefined ? { effects: call.effects } : {},
            };
            const steps = tracked.steps.slice();
            const owner = steps[call.step - 1];
            if (owner !== undefined)
                steps[call.step - 1] = { ...owner, calls: [...owner.calls, fact], hasTools: true };
            return { ...tracked, pendingCalls, steps };
        }
        case 'assistant/message': {
            const tracked = applySurface(state, event);
            const content = event.data.message?.content ?? [];
            const toolCalls = content.filter(block => block.type === 'tool-call');
            const lastStepCallId = toolCalls.length > 0 ? toolCalls.at(-1).id : null;
            let steps = tracked.steps;
            if (steps.length > 0) {
                const cur = steps[steps.length - 1];
                const hasTools = toolCalls.length > 0;
                const text = hasTools
                    ? undefined
                    : content
                        .filter(block => block.type === 'text')
                        .map(block => block.text)
                        .join(' ')
                        .replace(/\s+/gu, ' ')
                        .trim();
                steps = steps.slice();
                steps[steps.length - 1] = {
                    ...cur,
                    hasTools,
                    ...text !== undefined && text.length > 0 ? { assistantPreview: clip(text, PREVIEW_CHARS) } : {},
                };
            }
            const usage = event.data.usage;
            const cache = usage === undefined ? tracked.cache : {
                reported: tracked.cache.reported + 1,
                hits: tracked.cache.hits + ((usage.cacheReadTokens ?? 0) > 0 ? 1 : 0),
                lastInput: usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0),
                lastRead: usage.cacheReadTokens ?? 0,
            };
            return { ...tracked, steps, lastStepCallId, cache, lastRequestSeq: event.seq, lastRequestTime: event.time };
        }
        case 'compaction/start':
            return { ...state, openCompactions: [...state.openCompactions, event.data.compactionId] };
        case 'compaction/end':
            return { ...state, openCompactions: state.openCompactions.filter(id => id !== event.data.compactionId) };
        case 'session/end-seed': {
            const isFork = event.data?.inherited === true;
            if (isFork) {
                return {
                    ...state,
                    openCompactions: [],
                    openJobs: {},
                    openTurn: null,
                    openTurnFrom: null,
                    overhead: { tidyCalls: 0, compactCalls: 0, inputCached: 0, inputUncached: 0, output: 0, estimatedCalls: 0 },
                    inherited: {
                        mode: 'fork',
                        ...state.parentSession === undefined ? {} : { parentSession: state.parentSession },
                        throughStep: state.steps.length,
                        blockIds: state.order.slice(),
                    },
                };
            }
            return state.openCompactions.length === 0 && Object.keys(state.openJobs).length === 0 && state.openTurn === null && (state.openTurnFrom ?? null) === null
                ? state
                : { ...state, openCompactions: [], openJobs: {}, openTurn: null, openTurnFrom: null };
        }
        case 'turn/end':
            return {
                ...state,
                openTurn: null,
                openTurnFrom: null,
                lastStepCallId: null,
                ...Object.keys(state.pendingCalls).length === 0 ? {} : { pendingCalls: {} },
            };
        case 'user/message':
        case 'system/message':
        case 'developer/message':
            return applySurface(state, event);
        default: {
            const type = event.type;
            if (type === 'job/registered' || type === 'job/settled') {
                const jobId = event.data.jobId;
                if (typeof jobId !== 'string')
                    return state;
                const openJobs = { ...state.openJobs };
                if (type === 'job/registered')
                    openJobs[jobId] = state.steps.length;
                else
                    delete openJobs[jobId];
                return { ...state, openJobs };
            }
            return applyRecord(state, event);
        }
    }
}
/** Pure transition over one committed event, including fork-inherited prefix tracking. */
export function applyEvent(state, event) {
    const next = applyEventInner(state, event);
    if (next.inheritedEventCount > 0 && event.seq < next.inheritedEventCount && next !== state) {
        const prev = next.inherited;
        const steps = next.steps.length;
        const orderChanged = next.order !== state.order;
        const stepsChanged = steps !== state.steps.length;
        if (prev === null || orderChanged || stepsChanged) {
            return {
                ...next,
                inherited: {
                    mode: 'fork',
                    ...next.parentSession === undefined ? {} : { parentSession: next.parentSession },
                    throughStep: steps,
                    blockIds: orderChanged || prev === null ? next.order.slice() : prev.blockIds,
                },
            };
        }
    }
    return next;
}
/** Initial state for an empty log (optionally seeded with session metadata & fork-inherited prefix length). */
export function initialState(header, inheritedEventCount) {
    const inheritedCount = typeof inheritedEventCount === 'number' && inheritedEventCount > 0 ? inheritedEventCount : 0;
    const parentSession = header?.parentSession;
    return {
        steps: [],
        lastStepCallId: null,
        pendingCalls: {},
        nodes: {},
        blocks: {},
        order: [],
        nextBlock: 1,
        placeholders: {},
        organizedThroughStep: 0,
        tidySeq: 0,
        tidyRetry: null,
        pendingTidy: null,
        openCompactions: [],
        openTurn: null,
        openTurnFrom: null,
        lastRequestSeq: null,
        lastRequestTime: null,
        env: [],
        compactedThroughStep: 0,
        openJobs: {},
        cache: { reported: 0, hits: 0, lastInput: 0, lastRead: 0 },
        overhead: { tidyCalls: 0, compactCalls: 0, inputCached: 0, inputUncached: 0, output: 0, estimatedCalls: 0 },
        inheritedEventCount: inheritedCount,
        ...parentSession === undefined ? {} : { parentSession },
        inherited: inheritedCount > 0
            ? { mode: 'fork', ...parentSession === undefined ? {} : { parentSession }, throughStep: 0, blockIds: [] }
            : null,
    };
}
/** Default strategy snapshot used when building the standalone projection without custom config. */
export const DEFAULT_WIRE_STRATEGY = Object.freeze({
    stepFooter: true,
    backgroundTidy: true,
    tidyEveryTokens: 50_000,
    idleTidyTokens: 4000,
    compactRatio: 0.7,
    compactTargetRatio: 0.55,
    compactKeepRatio: 0.1,
    compactHeadroomTokens: 32_768,
    maxOverflowRetries: 2,
    recallMaxTokens: 20_000,
    recallCollapseSteps: 10,
});
/** Build a compact, JSON-safe wire view for the Web Client from one projection state. */
export function projectWireView(state, strategy) {
    let folded = 0;
    let unfolded = 0;
    let absorbed = 0;
    let savedTokens = 0;
    let recalls = 0;
    const blocks = [];
    const quoteSteps = new Set();
    const quoteStepList = [];
    const recordQuote = (step, text) => {
        const key = `${step}\0${text}`;
        if (quoteSteps.has(key))
            return;
        quoteSteps.add(key);
        quoteStepList.push(step);
    };
    for (const owner of Object.values(state.nodes)) {
        if (owner.q !== undefined)
            recordQuote(owner.f, owner.q);
        if (owner.qs !== undefined)
            for (const item of owner.qs)
                recordQuote(item.s, item.q);
    }
    const liveNodes = Object.values(state.nodes);
    const inheritedIds = new Set(state.inherited?.blockIds ?? []);
    let highestActiveTo = 0;
    for (const id of state.order) {
        const block = state.blocks[id];
        const saved = block.folded === undefined ? undefined : Math.max(0, block.folded.shadowedTokens - block.folded.placeholderTokens);
        if (block.auto !== 'recall') {
            if (block.status === 'folded') {
                folded += 1;
                highestActiveTo = Math.max(highestActiveTo, block.to);
            }
            else if (block.status === 'unfolded') {
                unfolded += 1;
                highestActiveTo = Math.max(highestActiveTo, block.to);
            }
            else if (block.status === 'absorbed')
                absorbed += 1;
        }
        let currentTokens;
        if (block.status === 'folded' && block.folded !== undefined) {
            currentTokens = block.folded.placeholderTokens;
        }
        else if (block.status === 'unfolded') {
            let sum = 0;
            for (const node of liveNodes) {
                if (node.f >= block.from && node.t <= block.to && node.tk !== undefined)
                    sum += node.tk;
            }
            if (sum > 0)
                currentTokens = sum;
        }
        if (saved !== undefined)
            savedTokens += saved;
        recalls += block.recalls;
        let toolCount = 0;
        let failedTools = 0;
        const changeSet = new Set();
        for (let s = Math.max(1, block.from); s <= Math.min(state.steps.length, block.to); s += 1) {
            const stepFact = state.steps[s - 1];
            if (stepFact === undefined)
                continue;
            for (const call of stepFact.calls) {
                toolCount += 1;
                if (call.failed !== undefined)
                    failedTools += 1;
                if (call.effects !== undefined) {
                    for (const eff of call.effects) {
                        if (changeSet.size < 6)
                            changeSet.add(eff.what);
                    }
                }
            }
        }
        const changes = [...changeSet];
        const userQuotes = quoteStepList.filter(s => s >= block.from && s <= block.to).length;
        blocks.push({
            id: block.id,
            from: block.from,
            to: block.to,
            title: block.title,
            by: block.by,
            status: block.status,
            ...block.auto === undefined ? {} : { auto: block.auto },
            ...block.evidence === undefined ? {} : { evidence: block.evidence },
            ...block.request?.summary === undefined ? {} : { summary: block.request.summary },
            ...block.request?.keep === undefined ? {} : { keep: block.request.keep },
            ...block.request?.open === undefined ? {} : { open: block.request.open },
            ...block.request?.by === undefined ? {} : { decidedBy: block.request.by },
            ...block.note === undefined ? {} : { note: block.note },
            ...block.folded === undefined ? {} : {
                trigger: block.folded.trigger,
                shadowedTokens: block.folded.shadowedTokens,
                placeholderTokens: block.folded.placeholderTokens,
                savedTokens: saved,
                foldedStep: block.folded.step,
            },
            ...currentTokens === undefined ? {} : { currentTokens },
            ...block.absorbedBy === undefined ? {} : { absorbedBy: block.absorbedBy },
            recalls: block.recalls,
            ...toolCount > 0 ? { toolCount } : {},
            ...failedTools > 0 ? { failedTools } : {},
            ...changes.length > 0 ? { changes } : {},
            ...userQuotes > 0 ? { userQuotes } : {},
            ...inheritedIds.has(block.id) ? { inherited: true } : {},
        });
    }
    const inheritance = state.inherited === null ? undefined : {
        mode: state.inherited.mode,
        ...state.inherited.parentSession === undefined ? {} : { parentSession: state.inherited.parentSession },
        throughStep: state.inherited.throughStep,
        inheritedBlockCount: state.inherited.blockIds.filter(id => state.blocks[id]?.auto !== 'recall').length,
    };
    let tailTokens = 0;
    if (state.steps.length > highestActiveTo) {
        for (const node of liveNodes) {
            if (node.f > highestActiveTo && node.tk !== undefined)
                tailTokens += node.tk;
        }
    }
    return {
        version: 2,
        currentStep: state.steps.length,
        organizedThroughStep: state.organizedThroughStep,
        compactedThroughStep: state.compactedThroughStep,
        lastRequestTime: state.lastRequestTime,
        cache: { ...state.cache },
        tidy: {
            pendingProposals: state.pendingTidy?.proposals.length ?? 0,
            retryAttempts: state.tidyRetry?.attempts ?? 0,
            lastTidySeq: state.tidySeq,
        },
        totals: {
            blocks: folded + unfolded + absorbed,
            folded,
            unfolded,
            absorbed,
            savedTokens,
            ...tailTokens > 0 ? { tailTokens } : {},
            recalls,
        },
        overhead: { ...state.overhead },
        ...inheritance === undefined ? {} : { inheritance },
        blocks,
        strategy,
    };
}
/** Create the session projection unit with reference-stable client `wire` view. */
export function createAttentionContextProjection(strategy = DEFAULT_WIRE_STRATEGY) {
    const cacheByBlocks = new WeakMap();
    return {
        key: PROJECTION_KEY,
        stateVersion: 1,
        stateSchema,
        init: (header, inheritedEventCount) => initialState(header, inheritedEventCount),
        apply: applyEvent,
        wire: {
            summary: false,
            viewSchema: wireViewSchema,
            view: (state) => {
                const inh = state.inherited;
                const ov = state.overhead;
                const sig = `${state.steps.length}|${Object.keys(state.nodes).length}|${state.organizedThroughStep}|${state.compactedThroughStep}|${String(state.lastRequestTime)}|${state.cache.reported}|${state.cache.hits}|${state.cache.lastInput}|${state.cache.lastRead}|${state.tidySeq}|${state.tidyRetry?.attempts ?? 0}|${state.pendingTidy?.proposals.length ?? 0}|${ov.tidyCalls}|${ov.compactCalls}|${ov.inputCached}|${ov.inputUncached}|${ov.output}|${ov.estimatedCalls}|${inh === null ? '' : `${inh.mode}:${inh.throughStep}:${inh.blockIds.length}`}`;
                const cached = cacheByBlocks.get(state.blocks);
                if (cached !== undefined && cached.sig === sig)
                    return cached.view;
                const view = projectWireView(state, strategy);
                cacheByBlocks.set(state.blocks, { sig, view });
                return view;
            },
        },
    };
}
/** Default projection unit of the plugin. */
export const attentionContextProjection = createAttentionContextProjection();
