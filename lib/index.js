/**
 * Attention Context: model-driven context block manager and DSH `CompactionEngine` (`ctx.compaction`).
 *
 * Architecture:
 * - Unified all-blocks model: finished stretches are partitioned seamlessly into contiguous
 *   `unfolded` (verbatim) and `folded` (summary placeholder) blocks; absorbed blocks remain
 *   recallable by id (`absorbed`).
 * - Dual-track step anchoring: each step that runs tools gets a single `[step N]` tag on its
 *   last root tool result; text-only turn-closing steps are naturally anchored in tidy/compaction prompts.
 * - Routine background tidy (`attention-context-tidy`): runs over the exact conversation prefix
 *   (reusing prompt cache), operates strictly on newly added steps after `organizedThroughStep`
 *   (never re-folding earlier unfolded blocks), and lands folds immediately without payback guessing.
 * - Owned `CompactionEngine` (`ctx.compaction`) with 7 high-availability safeguards:
 *   1. Physical window threshold (`min(compactRatio * window, window - maxTokens - headroom)`).
 *   2. Automatic `CONTEXT_WINDOW_EXCEEDED` overflow recovery & retry via `agent/request-error`.
 *   3. Model-switch capacity pre-check via `agent/pre-step`, before the claimed input is committed.
 *   4. `toolResultPruner` integration before compaction to trim oversized single tool outputs.
 *   5. Multi-block global compaction (forming multiple blocks while keeping critical blocks unfolded)
 *      with 3-tier graceful fallback (L1 multi-block LLM → L2 target convergence → L3 deterministic fallback).
 *   6. Active background jobs (`openJobs`) never deadlock global compaction (annotated in placeholder).
 *   7. Full `CompactionEngine` contract (`compactIfNeeded`, `compactNow` for `/compact`, `compactRegion`).
 *
 * @module dsh-attention-context
 */
import { randomUUID } from 'node:crypto';
import { Service } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { CompactionEngine, CompactionId, ManualCompactionError, compactCheckpointSource, toolPairingBalancedAfter, toolPairingBalancedBefore, } from '@deepseek-ai/dsh-compaction';
import { BlockAssembler, boundContextSummary, CONTEXT_WINDOW_EXCEEDED_CODE, createUserMessage, errorChain, LlmError, } from '@deepseek-ai/dsh-llm';
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { registerCommands } from "./commands.js";
import { debugTrace, isDebugEnabled } from "./debug.js";
import { boundSnapshot, gitProbe } from "./env.js";
import { inspectSession } from "./inspect.js";
import { createAttentionContextProjection } from "./projection.js";
import { readOriginals, recallBlock, recallBlocks } from "./recall.js";
import { stepSpan, systemSection } from "./render.js";
import { FoldRangeError, landFold, nodesIn, placeholderMessages, planFold, stepAt, SurfaceMap } from "./surface.js";
import { compactInstruction, fallbackCompactSummary, openRanges, parseCompactionAnswer, parseTidyAnswer, rangesText, tidyInstruction } from "./tidy.js";
import { resolveQuote, withExcerpts } from "./quotes.js";
import { registerTools } from "./tools.js";
import { incrementObjection, rotSignal } from "./validate.js";
export { applyEvent, attentionContextProjection, briefArguments, createAttentionContextProjection, initialState, projectWireView, PROJECTION_KEY } from "./projection.js";
export { commandEffects, diffSnapshots, gitProbe, toolEffects } from "./env.js";
export { formatBlockDetail, formatStatus, formatStrategy, inspectSession } from "./inspect.js";
export { absorbedChildren, expandDeepSeqs, matchingLines, recallBlock, recallBlocks } from "./recall.js";
export { blockLines } from "./render.js";
export { FoldRangeError, stepAt, SurfaceMap, resolveSegments } from "./surface.js";
export { compactInstruction, fallbackCompactSummary, parseCompactionAnswer, parseTidyAnswer, tidyInstruction, unmarkedStepAnchors } from "./tidy.js";
export { callKind, changedFiles, incrementObjection, pathMatches, rotSignal } from "./validate.js";
/** Defaults of every configuration field. */
export const DEFAULTS = Object.freeze({
    stepFooter: true,
    backgroundTidy: true,
    tidyEveryTokens: 50_000,
    idleTidyTokens: 4000,
    tidyMaxTokens: 16_000,
    compactRatio: 0.7,
    compactTargetRatio: 0.55,
    compactKeepRatio: 0.1,
    compactCapTokens: 400_000,
    rotRetidy: false,
    rotMinTokens: 120_000,
    compactHeadroomTokens: 32_768,
    compactMaxTokens: 32_000,
    maxOverflowRetries: 2,
    recallMaxTokens: 20_000,
    recallCollapseSteps: 10,
    preserveSourceKinds: ['user', 'user-question-reply', 'compact-checkpoint'],
    envProbes: ['git'],
    debug: false,
});
/** Minimum shadowed tokens before making an LLM compaction summary call. */
const MIN_SUMMARY_CALL_TOKENS = 1500;
/** Smallest share of threshold that justifies a routine pressure compaction pass. */
const MIN_COMPACT_GAIN = 0.12;
/** This plugin's own tools: a step that called nothing else is bookkeeping. */
const BOOKKEEPING = new Set(['context_recall', 'context_tidy', 'context_blocks', 'context_compact']);
/** A background tidy call that has not answered by then is abandoned. */
const TIDY_TIMEOUT_MS = 180_000;
/** Maximum unanswered tidy calls in a row before waiting for a full growth threshold. */
const MAX_TIDY_ATTEMPTS = 3;
/** Prompt-section order: after session query, before goal tools. */
const SECTION_ORDER = 2350;
/**
 * Widen a compaction proposal so it never cuts through a folded block (a fold cannot split another
 * fold's placeholder); where widening would leave `[from, through]`, narrow it to exclude that block.
 */
export function snapToFolded(state, range, from, through) {
    let lo = range.from;
    let hi = range.to;
    for (let changed = true; changed && lo <= hi;) {
        changed = false;
        for (const id of state.order) {
            const b = state.blocks[id];
            if (b.status !== 'folded' || b.to < lo || b.from > hi || (b.from >= lo && b.to <= hi))
                continue;
            const wideLo = Math.min(lo, b.from);
            const wideHi = Math.max(hi, b.to);
            if (wideLo >= from && wideHi <= through) {
                lo = wideLo;
                hi = wideHi;
            }
            else if (b.from < lo) {
                lo = b.to + 1;
            }
            else {
                hi = b.from - 1;
            }
            changed = true;
        }
    }
    return { from: lo, to: hi };
}
/** The previous request header re-routed to the selected model, or `undefined` when the route is unchanged. */
function switchedHeader(previous, selection) {
    if (previous === undefined || previous.config.provider === '' || previous.config.model === '')
        return undefined;
    if (previous.config.provider === selection.provider && previous.config.model === selection.model)
        return undefined;
    const config = { ...previous.config, ...selection };
    if (selection.reasoningEffort === undefined)
        delete config.reasoningEffort;
    if (previous.adapterDefaults?.maxTokens === true)
        delete config.maxTokens;
    const header = { ...previous, config };
    delete header.adapterDefaults;
    return header;
}
/** Attention-context service & owned `CompactionEngine` (`ctx.compaction`). */
export class AttentionContext extends CompactionEngine {
    static inject = ['tools', 'sessionProjections', 'tokenMeter'];
    static Config = z.object({
        stepFooter: z.boolean().default(DEFAULTS.stepFooter)
            .description('Append [step N] to the last root tool result of each step for tidy/compaction anchoring.'),
        backgroundTidy: z.boolean().default(DEFAULTS.backgroundTidy)
            .description('Run a cache-sharing background model call over newly added steps to partition and fold finished work.'),
        tidyEveryTokens: z.number().min(0).default(DEFAULTS.tidyEveryTokens)
            .description('Context growth in tokens since the last fold/tidy that triggers a background tidy (or reminder if off); 0 disables.'),
        idleTidyTokens: z.number().min(0).default(DEFAULTS.idleTidyTokens)
            .description('Context growth in tokens that starts a tidy when a turn ends; 0 disables.'),
        tidyMaxTokens: z.number().step(1).min(100).default(DEFAULTS.tidyMaxTokens)
            .description('Output token cap of one tidy call (thinking models count reasoning tokens against this cap).'),
        compactRatio: z.number().min(0).max(1).default(DEFAULTS.compactRatio)
            .description('Fraction of the context window triggering automatic multi-block global compaction; 0 disables automatic pressure trigger.'),
        compactTargetRatio: z.number().min(0.1).max(0.95).default(DEFAULTS.compactTargetRatio)
            .description('Target surface size after global compaction, as a fraction of the compaction threshold.'),
        compactKeepRatio: z.number().min(0).max(0.9).default(DEFAULTS.compactKeepRatio)
            .description('Share of the compaction threshold kept verbatim as recent work.'),
        compactCapTokens: z.number().step(1).min(0).default(DEFAULTS.compactCapTokens)
            .description('Absolute cap on the automatic compaction trigger in tokens, whatever the window; 0 = no cap.'),
        rotRetidy: z.boolean().default(DEFAULTS.rotRetidy)
            .description('Re-organize history early (a global compaction pass) when the agent shows signs of losing track (re-reading the same file, the same failure repeating).'),
        rotMinTokens: z.number().step(1).min(0).default(DEFAULTS.rotMinTokens)
            .description('Smallest surface in tokens at which an early re-organization (rot signal or context_compact) runs.'),
        compactHeadroomTokens: z.number().step(1).min(0).default(DEFAULTS.compactHeadroomTokens)
            .description('Safety headroom tokens reserved below (contextWindow - maxTokens) when computing physical compaction trigger.'),
        compactMaxTokens: z.number().step(1).min(200).default(DEFAULTS.compactMaxTokens)
            .description('Output token cap of one global compaction model call (reasoning included).'),
        maxOverflowRetries: z.number().step(1).min(0).default(DEFAULTS.maxOverflowRetries)
            .description('Maximum automatic overflow-recovery compaction retries per turn on CONTEXT_WINDOW_EXCEEDED.'),
        recallMaxTokens: z.number().step(1).min(1000).default(DEFAULTS.recallMaxTokens)
            .description('Token budget of one context_recall page.'),
        recallCollapseSteps: z.number().step(1).min(0).default(DEFAULTS.recallCollapseSteps)
            .description('Collapse bookkeeping-only steps (recall/tidy/list) to one line after this many steps; 0 disables.'),
        preserveSourceKinds: z.array(z.string()).default([...DEFAULTS.preserveSourceKinds])
            .description('User-message source kinds never rewritten by a model (built-in kinds are quoted verbatim in placeholders).'),
        envProbes: z.array(z.string()).default([...DEFAULTS.envProbes])
            .description('Environment probes run before each step; "git" is built in.'),
        debug: z.boolean().default(DEFAULTS.debug)
            .description('Emit structured single-line debug traces for tidy, compaction, and recall (or set DSH_ATTENTION_CONTEXT_DEBUG=1).'),
    });
    config;
    projection;
    preserve;
    probes = new Map([['git', gitProbe]]);
    probeFailed = new WeakSet();
    tidyJobs = new Map();
    /** `context_tidy` requests waiting for the next pre-step (the calling step's tool result must land first). */
    tidyRequests = new WeakMap();
    compactRequests = new WeakMap();
    lastReorganized = new WeakMap();
    overflowRetries = new WeakMap();
    overflowAgents = new WeakMap();
    /** Optional custom history reader for hosts without `sessionPersistence`. */
    historyReader;
    /** Wall clock, replaceable in tests. */
    now = Date.now;
    constructor(ctx, config = {}) {
        super(ctx);
        this.ctx.provide('attentionContext', this);
        this.config = { ...DEFAULTS, ...Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined)) };
        this.preserve = new Set(this.config.preserveSourceKinds);
    }
    trace(event, fields) {
        debugTrace(this.ctx.logger, isDebugEnabled(this.config.debug), event, fields);
    }
    wireStrategy() {
        return {
            stepFooter: this.config.stepFooter,
            backgroundTidy: this.config.backgroundTidy,
            tidyEveryTokens: this.config.tidyEveryTokens,
            idleTidyTokens: this.config.idleTidyTokens,
            compactRatio: this.config.compactRatio,
            compactTargetRatio: this.config.compactTargetRatio,
            compactKeepRatio: this.config.compactKeepRatio,
            compactHeadroomTokens: this.config.compactHeadroomTokens,
            maxOverflowRetries: this.config.maxOverflowRetries,
            recallMaxTokens: this.config.recallMaxTokens,
            recallCollapseSteps: this.config.recallCollapseSteps,
        };
    }
    async [Service.init]() {
        this.projection = await this.ctx.sessionProjections.register(createAttentionContextProjection(this.wireStrategy()));
        registerTools(this.ctx, this);
        registerCommands(this.ctx, this);
        this.ctx.inject(['systemPrompt'], (inner) => {
            inner.systemPrompt.section({ name: 'tool:attention-context', order: SECTION_ORDER, text: systemSection() });
        });
        // Single `[step N]` tag per step on the LAST root tool result (no parallel duplication, separate content block).
        this.ctx.on('tools/post-execute', async (exec, result, next) => {
            const decision = await next();
            if (!this.config.stepFooter || exec.agent === undefined || exec.parent !== undefined)
                return decision;
            if (decision.kind !== 'accept' || decision.value !== undefined)
                return decision;
            const state = this.state(exec.agent.session);
            const step = state.steps.length;
            if (step === 0)
                return decision;
            if (state.lastStepCallId !== null && exec.callId !== state.lastStepCallId)
                return decision;
            return { ...decision, content: [...(decision.content ?? result.content), { type: 'text', text: `[step ${step}]` }] };
        });
        // Pre-step pipeline: env probe → harvest finished tidy & collapse old bookkeeping → pressure compaction → start next tidy.
        this.ctx.on('agent/pre-step', async ({ agent, signal, modelSelection }, next) => {
            const session = agent.session;
            if (!signal.aborted) {
                await this.guard('environment probe', () => this.probeEnvironment(session, signal));
                await this.guard('tidy harvest & housekeeping', () => { this.runPass(session); });
                // Defense 3: a switched model is priced here, before the claimed input is committed to the step, so a
                // failure (not guarded: it rejects the step) returns that input to the queue.
                const switched = switchedHeader(session.requestHeader(), modelSelection);
                if (switched !== undefined) {
                    await this.compactForModelSwitch(agent, switched, signal);
                }
                else {
                    await this.guard('global compaction', async () => { await this.compactIfNeeded(agent, 'pressure', signal); });
                    await this.guard('early re-organization', async () => { await this.maybeReorganize(agent, signal); });
                }
            }
            const decision = await next();
            if (decision.kind === 'reject' || signal.aborted)
                return decision;
            const extra = [];
            if (decision.messages.length > 0 || this.toolLoopContinues(session)) {
                await this.guard('tidy', () => {
                    if (!this.startRequestedTidy(agent))
                        this.maybeStartTidy(agent, this.config.tidyEveryTokens);
                });
                await this.guard('notice', () => {
                    const notice = this.notice(session);
                    if (notice !== undefined)
                        extra.push(notice);
                });
            }
            return extra.length === 0 ? decision : { ...decision, messages: [...decision.messages, ...extra] };
        }, { prepend: true });
        // Turn ending: tidy newly added steps while user is away.
        this.ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
            if (signal.aborted)
                return;
            await this.guard('idle tidy', () => {
                if (this.startRequestedTidy(agent) || this.config.idleTidyTokens <= 0)
                    return;
                this.maybeStartTidy(agent, this.config.idleTidyTokens);
            });
        });
        // Defense 2: automatic CONTEXT_WINDOW_EXCEEDED overflow recovery & retry.
        this.ctx.on('agent/status', ({ agent, status }) => {
            if (status === 'idle')
                this.overflowRetries.delete(agent);
        });
        this.ctx.on('session/event', (session, event) => {
            if (event.type !== 'assistant/message')
                return;
            const agent = this.overflowAgents.get(session);
            if (agent !== undefined)
                this.overflowRetries.delete(agent);
        });
        this.ctx.on('agent/request-error', async ({ agent, failure, signal }, next) => {
            if (failure.code !== CONTEXT_WINDOW_EXCEEDED_CODE || signal.aborted)
                return next();
            this.overflowAgents.set(agent.session, agent);
            const retries = this.overflowRetries.get(agent) ?? 0;
            if (retries >= this.config.maxOverflowRetries)
                return next();
            const generation = agent.session.surface.replaceGeneration;
            try {
                await this.compactIfNeeded(agent, 'context-overflow', signal);
            }
            catch (error) {
                if (!signal.aborted && agent.session.surface.replaceGeneration > generation) {
                    this.overflowRetries.set(agent, retries + 1);
                    return { kind: 'retry' };
                }
                this.ctx.logger.warn(`attention-context: overflow recovery failed: ${error instanceof Error ? error.message : String(error)}`);
                return next();
            }
            if (signal.aborted || agent.session.surface.replaceGeneration <= generation)
                return next();
            this.overflowRetries.set(agent, retries + 1);
            return { kind: 'retry' };
        });
        this.ctx.on('agent/disposed', ({ agent }) => {
            this.tidyJobs.get(agent.session)?.abort.abort();
            this.tidyJobs.delete(agent.session);
        });
        this.ctx.effect(() => () => {
            for (const job of this.tidyJobs.values())
                job.abort.abort();
            this.tidyJobs.clear();
        }, 'attention-context: abort background tidy calls');
    }
    /** Compact below the selected model's threshold, summarizing with the previous route, or reject the step. */
    async compactForModelSwitch(agent, header, signal) {
        const { provider, model, maxTokens } = header.config;
        try {
            const threshold = await this.resolveThresholdForTarget(agent.session, provider, model, maxTokens, signal);
            if (threshold === undefined)
                return;
            const meter = this.ctx.tokenMeter;
            if (meter.measure(agent.session, header).totalTokens < threshold)
                return;
            await this.runGlobalCompaction(agent, 'pressure', threshold, signal);
            const after = meter.measure(agent.session, header).totalTokens;
            if (after >= threshold)
                throw new Error(`context still exceeds target model threshold (${after} >= ${threshold})`);
        }
        catch (error) {
            signal.throwIfAborted();
            const message = error instanceof Error ? error.message : String(error);
            throw new LlmError(`Cannot switch to ${provider}/${model}: context compaction failed: ${message}. The previous request model is preserved; retry or select a model with a larger context window.`, 'MODEL_SWITCH_COMPACTION_FAILED', { cause: error });
        }
    }
    async guard(what, run) {
        try {
            await run();
        }
        catch (error) {
            this.ctx.logger.warn(`attention-context: ${what} failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /** Current attention-context projection state of a session. */
    state(session) {
        return this.projection.stateOf(session);
    }
    /** Owner classifier for a state under this plugin's preserved kinds. */
    surfaceMap(state) {
        return new SurfaceMap(state, this.preserve);
    }
    /** Tokens each step holds on the current surface inside `[fromStep, toStep]`. */
    stepSizes(session, state, fromStep = 1, toStep = state.steps.length) {
        const map = this.surfaceMap(state);
        const sizes = new Map();
        for (const node of this.ctx.tokenMeter.measure(session).nodes) {
            const owner = map.ownerOf(node.seq);
            if (owner === null || owner.from < fromStep || owner.to > toStep)
                continue;
            sizes.set(owner.from, (sizes.get(owner.from) ?? 0) + node.tokens);
        }
        return sizes;
    }
    /** Complete live inspection snapshot of a session. */
    inspect(session) {
        const state = this.state(session);
        return inspectSession({
            session,
            state,
            config: this.config,
            meter: this.ctx.tokenMeter,
            compactThreshold: this.syncCompactThreshold(session),
            grownSinceTidy: this.grownTokens(session, state),
            tidyInFlight: this.tidyJobs.has(session),
        });
    }
    /** Register a named environment probe; list its name in `envProbes` to run it. */
    registerEnvProbe(name, probe) {
        this.probes.set(name, probe);
        return () => { if (this.probes.get(name) === probe)
            this.probes.delete(name); };
    }
    toolLoopContinues(session) {
        const state = this.state(session);
        return (state.steps.at(-1)?.calls.length ?? 0) > 0 || Object.keys(state.pendingCalls).length > 0;
    }
    // --------------------------------------------------- model & user controls
    /** Model trigger tool (`context_tidy`): request background tidying over newly added finished steps. */
    modelTriggerTidy(agent, note) {
        const session = agent.session;
        if (!this.config.backgroundTidy) {
            return 'Background tidy is disabled (`backgroundTidy: false`).';
        }
        if (this.tidyJobs.has(session)) {
            return 'A background tidy pass is already running for this session.';
        }
        const state = this.state(session);
        // Snapshot stops at the last finished step (exclude the currently executing step calling context_tidy).
        const finished = state.steps.length - 1;
        const ranges = openRanges(state, finished);
        if (ranges.length === 0) {
            return `No open finished steps to organize yet (current step ${state.steps.length} is in progress).`;
        }
        // The call runs once this step's tool results are in: a request that ends in this step's
        // unanswered tool call is malformed (DeepSeek's serializer rejects it before sending).
        this.tidyRequests.set(session, note === undefined ? {} : { note });
        return `Background attention-tidy requested over open steps ${rangesText(ranges)} (and this one); it starts before your next step and its folds land after it answers.`;
    }
    /** Start a tidy that `context_tidy` asked for, now that the calling step has finished. */
    startRequestedTidy(agent) {
        const request = this.tidyRequests.get(agent.session);
        if (request === undefined)
            return false;
        if (this.tidyJobs.has(agent.session))
            return false;
        this.tidyRequests.delete(agent.session);
        return this.maybeStartTidy(agent, 1, undefined, request.note);
    }
    /** User-initiated manual fold of an unfolded block (`/attention fold <B#>`). */
    userFoldBlock(session, blockId, customSummary) {
        const state = this.state(session);
        const block = this.blockById(state, blockId);
        if (block.auto !== undefined)
            throw new Error(`${block.id} is managed by the harness`);
        if (block.status === 'folded')
            return `${block.id} (${stepSpan(block)}) is already folded.`;
        if (block.status !== 'unfolded') {
            throw new Error(`${block.id} is ${block.status}, not an active unfolded block`);
        }
        if (block.to > state.steps.length) {
            throw new Error(`${block.id} ends at step ${block.to}, which has not finished yet`);
        }
        const meter = this.ctx.tokenMeter;
        const measurement = meter.measure(session);
        const plan = planFold(session, this.surfaceMap(state), measurement, block);
        const summary = customSummary ?? `Manually folded ${block.title} (${stepSpan(block)}). Recall ${block.id} to inspect originals.`;
        const placeholderTokens = placeholderMessages({ state, block, plan, summary })
            .reduce((sum, message) => sum + meter.estimateMessage(message), 0);
        if (placeholderTokens >= plan.shadowedTokens) {
            throw new Error(`${block.id} cannot be folded: placeholder (~${placeholderTokens} tokens) is not smaller than block (~${plan.shadowedTokens} tokens)`);
        }
        appendPluginRecord(session, 'plugin:attention-context/decide', {
            blockId: block.id,
            decision: 'fold',
            summary,
            by: 'user',
        });
        const latest = this.state(session);
        landFold({
            session,
            meter,
            state: latest,
            block: latest.blocks[block.id],
            plan,
            summary,
            absorbed: this.absorbedBy(session, latest, block),
            trigger: 'forced',
        });
        const saved = Math.max(0, plan.shadowedTokens - placeholderTokens);
        this.trace('user.fold', { session: session.id, block: block.id, saved });
        return `${block.id} (${stepSpan(block)}) folded immediately (saved ~${saved} tokens).`;
    }
    /**
     * Model trigger (`context_compact`): re-organize the history (fold, merge, rewrite older blocks)
     * before the next step, without waiting for the size threshold.
     */
    modelRequestCompaction(agent, reason) {
        const session = agent.session;
        const total = this.ctx.tokenMeter.measure(session).totalTokens;
        if (total < this.config.rotMinTokens) {
            return `The context is ~${Math.round(total / 1000)}K tokens, below the ${Math.round(this.config.rotMinTokens / 1000)}K minimum for an early re-organization; nothing to do.`;
        }
        this.compactRequests.set(session, reason ?? 'requested by the model');
        return 'History re-organization requested: older stretches will be folded, merged and re-summarized before your next step. Recall any block to read its originals.';
    }
    /**
     * Early re-organization (points 3 and 4): a global compaction pass below the size threshold when the
     * model asked for one (`context_compact`) or, with `rotRetidy`, when recent steps show the agent
     * losing track. Folded blocks are never unfolded; at most one rot-triggered pass per 30 steps.
     */
    async maybeReorganize(agent, signal) {
        const session = agent.session;
        const state = this.state(session);
        if (state.openCompactions.length > 0 || state.steps.length === 0)
            return;
        const requested = this.compactRequests.get(session);
        this.compactRequests.delete(session);
        let reason = requested;
        if (reason === undefined && this.config.rotRetidy) {
            const last = this.lastReorganized.get(session) ?? Number.NEGATIVE_INFINITY;
            if (state.steps.length - last < 30)
                return;
            reason = rotSignal(state);
        }
        if (reason === undefined)
            return;
        const total = this.ctx.tokenMeter.measure(session).totalTokens;
        if (total < this.config.rotMinTokens)
            return;
        this.lastReorganized.set(session, state.steps.length);
        this.trace('reorganize.start', { session: session.id, reason, total, step: state.steps.length });
        const result = await this.runGlobalCompaction(agent, 'pressure', total, signal);
        appendPluginRecord(session, 'plugin:attention-context/reorganized', { step: state.steps.length, reason, before: total, after: this.ctx.tokenMeter.measure(session).totalTokens, compacted: result !== null });
    }
    /** User-initiated manual fold of open steps `from`–`to` (`/attention fold N-M`). */
    userFoldSteps(session, from, to, customSummary) {
        const state = this.state(session);
        if (!openRanges(state, state.steps.length).some(r => from >= r.from && to <= r.to && from <= to)) {
            throw new Error(`steps ${from}–${to} are not all open (open steps: ${rangesText(openRanges(state, state.steps.length)) || 'none'})`);
        }
        const block = this.formBlock(session, { from, to, title: this.defaultTitle(state, from, to), by: 'user', decision: 'unfolded' });
        return this.userFoldBlock(session, block.id, customSummary);
    }
    /** User-initiated trigger: start a background tidy pass over open steps immediately. */
    userTriggerTidy(agent) {
        if (!this.config.backgroundTidy) {
            return 'Background tidy is disabled in configuration (`backgroundTidy: false`).';
        }
        const session = agent.session;
        if (this.tidyJobs.has(session)) {
            return 'A background tidy call is already running for this session.';
        }
        const state = this.state(session);
        const ranges = openRanges(state, state.steps.length);
        if (ranges.length === 0) {
            return `All ${state.steps.length} steps are already folded or in blocks.`;
        }
        const started = this.maybeStartTidy(agent, 1);
        return started
            ? `Started background tidy over open steps ${rangesText(ranges)}. Results will apply before the next step.`
            : 'Tidy did not start (no active LLM route, compaction in progress, or zero surface growth since the last tidy).';
    }
    // ------------------------------------------------------------- environment
    async probeEnvironment(session, signal) {
        if (this.config.envProbes.length === 0 || this.probeFailed.has(session))
            return;
        const merged = {};
        try {
            for (const name of this.config.envProbes) {
                const snapshot = await this.probes.get(name)?.(session, signal);
                if (snapshot !== undefined)
                    Object.assign(merged, snapshot);
            }
        }
        catch (error) {
            this.probeFailed.add(session);
            throw error;
        }
        if (signal.aborted || Object.keys(merged).length === 0)
            return;
        const snapshot = boundSnapshot(merged);
        const last = this.state(session).env.at(-1)?.snapshot;
        if (last !== undefined && JSON.stringify(last) === JSON.stringify(snapshot))
            return;
        appendPluginRecord(session, 'plugin:attention-context/env', { snapshot });
    }
    // ------------------------------------------------ physical window threshold
    /** Synchronous physical threshold estimate for inspection & UI. */
    syncCompactThreshold(session) {
        if (this.config.compactRatio <= 0)
            return undefined;
        const window = this.ctx.tokenMeter.contextPressure(session).contextWindow;
        if (window === undefined || window <= 0)
            return undefined;
        const reserved = session.requestHeader()?.config.maxTokens ?? 0;
        return this.computePhysicalThreshold(window, reserved);
    }
    /** Defense 1: physical threshold respecting both `compactRatio` and `window - maxTokens - headroom`. */
    computePhysicalThreshold(window, reservedMaxTokens) {
        const ratioCap = Math.floor(this.config.compactRatio * window);
        const available = Math.max(1, window - Math.max(0, reservedMaxTokens));
        // Clamp headroom to at most 25% of available capacity so small test windows stay viable.
        const headroom = Math.min(this.config.compactHeadroomTokens, Math.floor(available * 0.25));
        const physicalCap = Math.max(1000, available - headroom);
        const absoluteCap = this.config.compactCapTokens > 0 ? this.config.compactCapTokens : Number.POSITIVE_INFINITY;
        return Math.max(1000, Math.min(ratioCap, physicalCap, absoluteCap));
    }
    async resolveThresholdForTarget(session, provider, model, maxTokens, signal) {
        if (this.config.compactRatio <= 0)
            return undefined;
        let window = this.ctx.tokenMeter.contextPressure(session).contextWindow;
        let defaultMaxTokens;
        const llm = this.ctx.get('llm');
        if (llm !== undefined && provider.length > 0 && model.length > 0) {
            try {
                const info = await llm.resolveModelInfo(provider, model, signal);
                if (info.context?.contextWindow !== undefined && info.context.contextWindow > 0) {
                    window = info.context.contextWindow;
                }
                defaultMaxTokens = info.defaultMaxTokens;
            }
            catch (error) {
                signal.throwIfAborted();
            }
        }
        if (window === undefined || window <= 0)
            return undefined;
        return this.computePhysicalThreshold(window, maxTokens ?? defaultMaxTokens ?? 0);
    }
    async resolveThreshold(agent, signal) {
        const header = agent.session.requestHeader();
        const provider = header?.config.provider ?? agent.options.provider ?? '';
        const model = header?.config.model ?? agent.options.model ?? '';
        return this.resolveThresholdForTarget(agent.session, provider, model, header?.config.maxTokens, signal);
    }
    // ------------------------------------------------ pre-step tidy & collapse
    /** Run one synchronous pre-step housekeeping pass: harvest finished tidy & collapse old bookkeeping steps. */
    runPass(session) {
        const result = { landed: [], materialized: [] };
        const state = this.state(session);
        if (state.openCompactions.length > 0)
            return result;
        this.harvestTidy(session, result);
        this.collapseBookkeeping(session, result);
        return result;
    }
    /** Collapse old bookkeeping-only steps (`context_recall` / `context_tidy` / `context_blocks`) to one line. */
    collapseBookkeeping(session, result) {
        const age = this.config.recallCollapseSteps;
        if (age <= 0)
            return;
        const state = this.state(session);
        const completed = state.steps.length;
        const meter = this.ctx.tokenMeter;
        for (let step = Math.max(1, state.compactedThroughStep + 1); step <= completed - age; step += 1) {
            const current = this.state(session);
            const calls = current.steps[step - 1].calls;
            if (calls.length === 0 || !calls.every(call => BOOKKEEPING.has(call.name) && call.failed === undefined))
                continue;
            if (current.order.some((id) => {
                const b = current.blocks[id];
                return b.status === 'folded' && b.from <= step && step <= b.to;
            }))
                continue;
            // Steps inside a folded block are already off the surface; inside an unfolded block (a label over
            // verbatim steps) the bookkeeping step itself is still verbatim and collapses like a standalone one.
            const enclosing = current.order.map(id => current.blocks[id]).find(b => b.status !== 'absorbed' && b.from <= step && step <= b.to);
            if (enclosing !== undefined && enclosing.status !== 'unfolded')
                continue;
            const recalls = calls.filter(call => call.name === 'context_recall');
            const title = recalls.length > 0 ? `recall of ${recalls.map(call => call.brief).join(', ')}` : 'attention bookkeeping';
            const summary = recalls.length > 0
                ? 'Recalled originals, collapsed after use; recall the block again if needed.'
                : 'Attention bookkeeping calls, collapsed.';
            try {
                const measurement = meter.measure(session);
                const plan = planFold(session, this.surfaceMap(current), measurement, { from: step, to: step });
                const draft = { id: `B${current.nextBlock}`, from: step, to: step, title, by: 'harness', auto: 'recall', status: 'unfolded', recalls: 0 };
                const placeholderTokens = placeholderMessages({ state: current, block: draft, plan, summary })
                    .reduce((sum, message) => sum + meter.estimateMessage(message), 0);
                if (placeholderTokens >= plan.shadowedTokens)
                    continue;
                const formed = this.formBlock(session, { from: step, to: step, title, by: 'harness', auto: 'recall', decision: 'fold', summary });
                const afterForm = this.state(session);
                landFold({
                    session,
                    meter,
                    state: afterForm,
                    block: afterForm.blocks[formed.id],
                    plan,
                    summary,
                    absorbed: this.absorbedBy(session, afterForm, formed),
                    trigger: 'recall',
                });
                result.landed.push({ blockId: formed.id, trigger: 'recall' });
            }
            catch {
                // Non-contiguous or already shadowed: skip silently.
            }
        }
    }
    /** Unfolded/folded active blocks an outer fold takes in whole, with the surface nodes unfolded ones still hold. */
    absorbedBy(session, state, outer) {
        const map = this.surfaceMap(state);
        return state.order.map(id => state.blocks[id])
            .filter(block => block.id !== outer.id && block.from >= outer.from && block.to <= outer.to && block.status === 'unfolded')
            .map(block => ({ blockId: block.id, seqs: nodesIn(session, map, block.from, block.to) }));
    }
    /** Default concise title for an auto-materialized unfolded block covering `[from, to]`. */
    defaultTitle(state, from, to) {
        for (let s = from; s <= to; s += 1) {
            const fact = state.steps[s - 1];
            if (fact?.userPreview !== undefined)
                return fact.userPreview;
            if (fact !== undefined && fact.calls.length > 0)
                return `${fact.calls[0].name}: ${fact.calls[0].brief}`.slice(0, 60);
            if (fact?.assistantPreview !== undefined)
                return fact.assistantPreview;
        }
        return stepSpan({ from, to });
    }
    /**
     * Harvest a finished tidy call over `[fromStep, snapshotStep]`:
     * - Lands valid `fold` proposals immediately (no payback delay or veto buffer).
     * - Materializes every remaining gap in `[fromStep, snapshotStep]` as contiguous `unfolded` blocks
     *   so `1..snapshotStep` is 100% seamlessly partitioned into blocks!
     */
    harvestTidy(session, result) {
        const pending = this.state(session).pendingTidy;
        if (pending === null)
            return [];
        if (this.tidyJobs.get(session)?.settled === true)
            this.tidyJobs.delete(session);
        const { tidySeq, snapshotStep, proposals } = pending;
        const meter = this.ctx.tokenMeter;
        const state0 = this.state(session);
        const boundTo = Math.min(snapshotStep, state0.steps.length);
        const ranges = openRanges(state0, boundTo);
        if (ranges.length === 0) {
            appendPluginRecord(session, 'plugin:attention-context/tidy-harvested', { tidySeq, throughStep: state0.organizedThroughStep });
            return [];
        }
        // Folds only, each inside one open range, without overlap. Anything not folded stays open.
        const sorted = proposals
            .filter(p => p.decision === 'fold' && p.summary !== undefined && ranges.some(r => p.from >= r.from && p.to <= r.to))
            .sort((a, b) => a.from - b.from || a.to - b.to);
        const chosen = [];
        let prevEnd = 0;
        for (const p of sorted) {
            if (p.from <= prevEnd)
                continue;
            chosen.push(p);
            prevEnd = p.to;
        }
        const landedIds = [];
        for (const proposal of chosen) {
            if (proposal.summary === undefined)
                continue;
            const state = this.state(session);
            // Steps that ran after the tidy's snapshot can show the work is not finished: then the stretch
            // stays open and the next tidy, which sees those steps, decides again. Nothing is frozen.
            const hasOpenJob = Object.values(state.openJobs).some(step => step >= proposal.from && step <= proposal.to);
            const objection = hasOpenJob
                ? 'a background job started in this range is still running'
                : incrementObjection(state, proposal, snapshotStep);
            if (objection !== undefined) {
                this.trace('tidy.keep-open', { session: session.id, from: proposal.from, to: proposal.to, reason: objection });
                continue;
            }
            try {
                const measurement = meter.measure(session);
                const plan = planFold(session, this.surfaceMap(state), measurement, proposal);
                const draft = {
                    id: `B${state.nextBlock}`,
                    from: proposal.from,
                    to: proposal.to,
                    title: proposal.title,
                    by: 'tidy',
                    status: 'unfolded',
                    recalls: 0,
                };
                const placeholderTokens = placeholderMessages({
                    state,
                    block: draft,
                    plan,
                    summary: proposal.summary,
                    keep: proposal.keep,
                    open: proposal.open,
                }).reduce((sum, message) => sum + meter.estimateMessage(message), 0);
                if (placeholderTokens >= plan.shadowedTokens) {
                    this.trace('tidy.skip-no-shrink', { session: session.id, from: proposal.from, to: proposal.to, shadowed: plan.shadowedTokens, placeholder: placeholderTokens });
                    continue;
                }
                const block = this.formBlock(session, {
                    from: proposal.from,
                    to: proposal.to,
                    title: proposal.title,
                    by: 'tidy',
                    decision: 'fold',
                    summary: proposal.summary,
                    keep: proposal.keep,
                    open: proposal.open,
                    evidence: `attention tidy over open steps ${rangesText(ranges)}`,
                });
                const formed = this.state(session);
                landFold({
                    session,
                    meter,
                    state: formed,
                    block: formed.blocks[block.id],
                    plan,
                    summary: proposal.summary,
                    keep: proposal.keep,
                    open: proposal.open,
                    absorbed: this.absorbedBy(session, formed, block),
                    trigger: 'tidy',
                });
                landedIds.push(block.id);
                result?.landed.push({ blockId: block.id, trigger: 'tidy' });
                this.trace('fold.land', {
                    session: session.id,
                    block: block.id,
                    trigger: 'tidy',
                    shadowed: plan.shadowedTokens,
                    placeholder: placeholderTokens,
                    saved: plan.shadowedTokens - placeholderTokens,
                });
            }
            catch (error) {
                this.trace('tidy.drop', { session: session.id, from: proposal.from, to: proposal.to, reason: error instanceof Error ? error.message : String(error) });
            }
        }
        const decided = this.state(session).order.map(id => this.state(session).blocks[id])
            .filter(b => landedIds.includes(b.id))
            .reduce((max, b) => Math.max(max, b.to), this.state(session).organizedThroughStep);
        appendPluginRecord(session, 'plugin:attention-context/tidy-harvested', { tidySeq, throughStep: decided });
        this.trace('tidy.harvest', { session: session.id, tidySeq, open: rangesText(ranges), landed: landedIds.length });
        return landedIds;
    }
    /**
     * Ensure every step in `[fromStep, toStep]` not already covered by an active `folded` or `unfolded`
     * block is materialized into contiguous `unfolded` blocks.
     */
    materializeUnfoldedGaps(session, fromStep, toStep, namedHints, by, result) {
        const state = this.state(session);
        const active = state.order
            .map(id => state.blocks[id])
            .filter(b => b.status !== 'absorbed' && b.auto !== 'recall' && b.to >= fromStep && b.from <= toStep)
            .sort((a, b) => a.from - b.from);
        let cursor = fromStep;
        const emitGap = (start, end) => {
            if (start > end)
                return;
            // Split gap along any explicit unfolded hints inside `[start, end]`.
            const hints = namedHints
                .filter(h => h.from >= start && h.to <= end)
                .sort((a, b) => a.from - b.from);
            let pos = start;
            for (const hint of hints) {
                if (hint.from > pos) {
                    const cur = this.state(session);
                    const b = this.formBlock(session, {
                        from: pos,
                        to: hint.from - 1,
                        title: this.defaultTitle(cur, pos, hint.from - 1),
                        by,
                        decision: 'unfolded',
                    });
                    result?.materialized.push(b.id);
                }
                const cur = this.state(session);
                const b = this.formBlock(session, {
                    from: hint.from,
                    to: hint.to,
                    title: hint.title ?? this.defaultTitle(cur, hint.from, hint.to),
                    by,
                    decision: 'unfolded',
                });
                result?.materialized.push(b.id);
                pos = hint.to + 1;
            }
            if (pos <= end) {
                const cur = this.state(session);
                const b = this.formBlock(session, {
                    from: pos,
                    to: end,
                    title: this.defaultTitle(cur, pos, end),
                    by,
                    decision: 'unfolded',
                });
                result?.materialized.push(b.id);
            }
        };
        for (const block of active) {
            if (block.from > cursor)
                emitGap(cursor, block.from - 1);
            cursor = Math.max(cursor, block.to + 1);
        }
        if (cursor <= toStep)
            emitGap(cursor, toStep);
    }
    // ---------------------------------------- CompactionEngine implementation
    /** Helper: active background jobs started inside `[from, to]`. */
    activeJobsInRange(state, from, to) {
        return Object.entries(state.openJobs)
            .filter(([, step]) => step >= from && step <= to)
            .map(([jobId, step]) => `${jobId} (step ${step})`);
    }
    /** Run optional `toolResultPruner` sibling service if loaded (Defense 4). */
    pruneOversizedToolResults(session) {
        const pruner = this.ctx.get('toolResultPruner');
        if (pruner !== undefined && typeof pruner.pruneSession === 'function') {
            try {
                pruner.pruneSession(session);
            }
            catch (error) {
                this.ctx.logger.warn(`attention-context: toolResultPruner failed: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
    async compactIfNeeded(agent, trigger, signal) {
        const session = agent.session;
        const state = this.state(session);
        if (state.openCompactions.length > 0 || state.steps.length === 0)
            return null;
        if (trigger === 'pressure') {
            const threshold = await this.resolveThreshold(agent, signal);
            if (threshold === undefined)
                return null;
            let measurement = this.ctx.tokenMeter.measure(session);
            if (measurement.totalTokens < threshold)
                return null;
            this.pruneOversizedToolResults(session);
            measurement = this.ctx.tokenMeter.measure(session);
            if (measurement.totalTokens < threshold)
                return null;
            return this.runGlobalCompaction(agent, 'pressure', threshold, signal);
        }
        // `context-overflow`: always prune first and force compaction even below normal threshold.
        this.pruneOversizedToolResults(session);
        const measurement = this.ctx.tokenMeter.measure(session);
        const threshold = (await this.resolveThreshold(agent, signal)) ?? Math.max(1000, Math.floor(measurement.totalTokens * 0.7));
        return this.runGlobalCompaction(agent, 'overflow', threshold, signal);
    }
    compactNow(agent, signal, sourceCommandId) {
        signal.throwIfAborted();
        try {
            return agent.runMaintenance(async (agentSignal) => {
                const operationSignal = AbortSignal.any([agentSignal, signal]);
                try {
                    operationSignal.throwIfAborted();
                    const session = agent.session;
                    const state = this.state(session);
                    if (state.openCompactions.length > 0) {
                        throw new ManualCompactionError('busy', 'compaction already in progress');
                    }
                    if (state.openTurn !== null) {
                        throw new ManualCompactionError('busy', 'manual compaction: the session already has an open turn');
                    }
                    if (state.steps.length === 0)
                        return null;
                    this.pruneOversizedToolResults(session);
                    const measurement = this.ctx.tokenMeter.measure(session);
                    const threshold = (await this.resolveThreshold(agent, operationSignal)) ?? Math.max(1000, measurement.totalTokens);
                    const result = await this.runGlobalCompaction(agent, 'manual', threshold, operationSignal, sourceCommandId);
                    if (result !== null) {
                        const sessions = this.ctx.get('sessions');
                        if (sessions !== undefined) {
                            try {
                                await sessions.flush(session);
                            }
                            catch (flushError) {
                                throw new ManualCompactionError('persistence', 'manual compaction durability checkpoint failed', { cause: flushError });
                            }
                        }
                    }
                    return result;
                }
                catch (error) {
                    if (error instanceof ManualCompactionError)
                        throw error;
                    if (agentSignal.aborted && operationSignal.reason === agentSignal.reason) {
                        throw new ManualCompactionError('cancelled', 'manual compaction was cancelled', { cause: error });
                    }
                    operationSignal.throwIfAborted();
                    throw new ManualCompactionError('summary', error instanceof Error ? error.message : String(error), { cause: error });
                }
            });
        }
        catch (error) {
            if (error instanceof ManualCompactionError)
                return Promise.reject(error);
            return Promise.reject(new ManualCompactionError('busy', 'manual compaction requires an idle agent with no waking queued work', { cause: error }));
        }
    }
    async compactRegion(start, end, agent, signal) {
        const session = agent.session;
        const state = this.state(session);
        if (state.openCompactions.length > 0) {
            throw new ManualCompactionError('busy', 'compactRegion: compaction already in progress');
        }
        const nodes = session.surface.nodes;
        const startIdx = nodes.indexOf(start);
        const endIdx = nodes.indexOf(end);
        if (startIdx === -1)
            throw new Error(`compactRegion: start seq ${start} not found in surface`);
        if (endIdx === -1)
            throw new Error(`compactRegion: end seq ${end} not found in surface`);
        if (startIdx > endIdx)
            throw new Error(`compactRegion: start seq ${start} is after end seq ${end}`);
        if (startIdx === 0 && session.eventAt(nodes[0])?.type === 'system/message') {
            throw new Error('compactRegion: the selected range includes the protected initial system message');
        }
        if (!toolPairingBalancedBefore(session, nodes[startIdx])) {
            throw new Error(`compactRegion: start seq ${start} is not a balanced boundary`);
        }
        if (!toolPairingBalancedAfter(session, nodes[endIdx])) {
            throw new Error(`compactRegion: end seq ${end} is not a balanced boundary`);
        }
        const shadowedSeqs = nodes.slice(startIdx, endIdx + 1);
        const owner = state.openTurn;
        const compactionId = CompactionId(randomUUID());
        const startEvent = session.append('compaction/start', { compactionId, turn: owner });
        try {
            const meter = this.ctx.tokenMeter;
            const measurement = meter.measure(session);
            const selected = measurement.nodes.slice(startIdx, endIdx + 1);
            const shadowedTokenCount = selected.reduce((sum, node) => sum + node.heuristicTokens, 0);
            const shadowedRouteTokens = selected.reduce((sum, node) => sum + node.tokens, 0);
            const fromStep = Math.max(1, stepAt(state, start));
            const toStep = Math.max(fromStep, stepAt(state, end));
            let summaryText = fallbackCompactSummary(state, toStep, fromStep);
            const route = session.requestHeader()?.config;
            const llm = this.ctx.get('llm');
            if (llm !== undefined && route !== undefined && shadowedRouteTokens > MIN_SUMMARY_CALL_TOKENS) {
                const promptText = `Summarize steps ${fromStep}–${toStep} concisely for the continuing agent, preserving exact names, numbers, paths, decisions, and open items. Answer with summary text only.`;
                const assembler = new BlockAssembler();
                try {
                    const messages = [...session.deriveMessages(), { role: 'user', content: [{ type: 'text', text: promptText }] }];
                    for await (const chunk of llm.stream({
                        provider: route.provider,
                        model: route.model,
                        messages,
                        toolHistory: session.toolHistory(),
                        ...session.requestHeader()?.tools === undefined ? {} : { tools: [...session.requestHeader().tools] },
                        maxTokens: this.config.compactMaxTokens,
                        sessionId: session.id,
                        purpose: 'attention-context-compact',
                        ...signal === undefined ? {} : { signal },
                    }))
                        assembler.push(chunk);
                    const text = assembler.blocks().map(b => (b.type === 'text' ? b.text : '')).join('').trim();
                    if (text.length > 0)
                        summaryText = text;
                    this.recordAuxUsage(session, 'compact', assembler, route, measurement.totalTokens, promptText);
                }
                catch (error) {
                    signal?.throwIfAborted();
                }
            }
            const summaryBlocks = [{ type: 'text', text: summaryText }];
            const checkpoint = createUserMessage({
                content: summaryBlocks,
                source: compactCheckpointSource(compactionId),
            });
            const summaryEvent = session.append('compaction/summary', {
                compactionId,
                summary: summaryBlocks,
                shadowedRange: { start, end },
                shadowedSeqs: [...shadowedSeqs],
                shadowedTokenCount,
                provider: route?.provider ?? 'attention-context',
                model: route?.model ?? 'fallback',
            });
            session.append('user/message', checkpoint, {
                surfaceOp: { op: 'replace', startSeq: start, endSeq: end },
                sourceEventSeqs: [startEvent.seq, summaryEvent.seq, ...shadowedSeqs],
            });
            const endEvent = session.append('compaction/end', { compactionId, turn: owner });
            return {
                compactionId,
                startSeq: startEvent.seq,
                summarySeq: summaryEvent.seq,
                endSeq: endEvent.seq,
                summary: summaryBlocks,
                shadowedRange: { start, end },
                shadowedSeqs: [...shadowedSeqs],
                shadowedTokenCount,
            };
        }
        catch (error) {
            session.append('compaction/end', { compactionId, turn: owner, error: errorChain(error) });
            throw error;
        }
    }
    /**
     * Core multi-block global compaction with 3-tier graceful fallback:
     * - L1: Model-driven multi-block reorganization (may form multiple folded blocks AND keep critical blocks unfolded).
     * - L2: Deterministic target convergence if remaining tokens still exceed `compactTargetRatio * threshold`.
     * - L3: Zero-LLM deterministic rollup if model call fails/times out/cannot shrink.
     *
     * Defense 6: never retreats `through` on `openJobs`; annotates running jobs inside placeholders instead.
     */
    async runGlobalCompaction(agent, mode, threshold, signal, sourceCommandId) {
        const session = agent.session;
        const meter = this.ctx.tokenMeter;
        const state0 = this.state(session);
        const completed = state0.steps.length;
        if (completed === 0 || state0.openCompactions.length > 0)
            return null;
        const measurement0 = meter.measure(session);
        const map0 = this.surfaceMap(state0);
        const perStep = new Map();
        for (const node of measurement0.nodes) {
            const owner = map0.ownerOf(node.seq);
            if (owner !== null)
                perStep.set(owner.to, (perStep.get(owner.to) ?? 0) + node.tokens);
        }
        const from = Math.max(1, state0.compactedThroughStep + 1);
        let through = completed;
        if (mode === 'pressure') {
            let tail = 0;
            const keepBudget = this.config.compactKeepRatio * threshold;
            while (through >= from && tail + (perStep.get(through) ?? 0) <= keepBudget) {
                tail += perStep.get(through) ?? 0;
                through -= 1;
            }
            through = Math.min(through, completed - 1);
        }
        else if (mode === 'manual' && completed >= 2) {
            through = completed - 1;
        }
        else if (mode === 'overflow' && state0.openTurn !== null && completed - 1 >= from) {
            // An overflowing request belongs to the step in progress (the last one): it has no answer yet and
            // may hold the turn's opening instruction, so it stays out of the fold unless nothing else is left.
            through = completed - 1;
        }
        // Never cut through an already-folded block (note: openJobs do NOT block global compaction!).
        for (let moved = true; moved && through >= from;) {
            moved = false;
            for (const id of state0.order) {
                const block = state0.blocks[id];
                if (block.status === 'folded' && block.from <= through && block.to > through) {
                    through = block.from - 1;
                    moved = true;
                }
            }
        }
        if (through < from) {
            // On overflow, widen to `completed` as a last resort so we don't fail with nothing to compact.
            if (mode === 'overflow' && completed >= from)
                through = completed;
            else
                return null;
        }
        let wholePlan;
        try {
            wholePlan = planFold(session, map0, measurement0, { from, to: through });
        }
        catch (error) {
            if (!(error instanceof FoldRangeError))
                throw error;
            this.ctx.logger.warn(`attention-context: global compaction skipped for ${from}–${through}: ${error.message}`);
            return null;
        }
        if (mode === 'pressure' && wholePlan.shadowedTokens < MIN_COMPACT_GAIN * threshold) {
            this.trace('compact.skip', { session: session.id, total: measurement0.totalTokens, threshold, through, gain: wholePlan.shadowedTokens });
            return null;
        }
        const targetTokens = mode === 'overflow'
            ? Math.floor(threshold * 0.85)
            : Math.floor(threshold * this.config.compactTargetRatio);
        const trigger = mode === 'overflow' ? 'overflow' : mode === 'manual' ? 'manual' : 'global';
        const owner = mode === 'manual' ? null : state0.openTurn;
        const compactionId = CompactionId(randomUUID());
        const lifecycle = {
            compactionId,
            ...sourceCommandId === undefined ? {} : { sourceCommandId },
            turn: owner,
        };
        const startEvent = session.append('compaction/start', lifecycle);
        const allShadowedSeqs = [];
        let totalShadowedHeuristic = 0;
        // The first fold this compaction lands is metered by its one `compaction/summary`; a successful
        // `compaction/start`…`compaction/end` without one is a corrupt stored log for DSH's reader.
        let summarySeq;
        const summaryParts = [];
        const deterministic = { provider: 'attention-context', model: 'fallback' };
        const landRange = (rangeFrom, rangeTo, title, fields, writer) => {
            const curState = this.state(session);
            const curMeas = meter.measure(session);
            let plan;
            try {
                plan = planFold(session, this.surfaceMap(curState), curMeas, { from: rangeFrom, to: rangeTo });
            }
            catch {
                return false;
            }
            const activeJobs = this.activeJobsInRange(curState, rangeFrom, rangeTo);
            const draft = {
                id: `B${curState.nextBlock}`,
                from: rangeFrom,
                to: rangeTo,
                title,
                by: 'harness',
                auto: 'global',
                status: 'unfolded',
                recalls: 0,
            };
            const placeholderTokens = placeholderMessages({ state: curState, block: draft, plan, ...fields, activeJobs })
                .reduce((sum, message) => sum + meter.estimateMessage(message), 0);
            if (placeholderTokens >= plan.shadowedTokens)
                return false;
            const block = this.formBlock(session, {
                from: rangeFrom,
                to: rangeTo,
                title,
                by: 'harness',
                auto: 'global',
                decision: 'fold',
                ...fields,
            });
            const formed = this.state(session);
            // Unfolded blocks this fold only partly covers are taken in whole (their originals stay recallable)
            // and the part outside the fold is formed again as an unfolded block, so no block claims steps
            // that are no longer verbatim on the surface.
            const straddling = formed.order.map(id => formed.blocks[id])
                .filter(b => b.id !== block.id && b.status === 'unfolded' && b.auto === undefined
                && b.from <= rangeTo && b.to >= rangeFrom && (b.from < rangeFrom || b.to > rangeTo));
            const landed = landFold({
                session,
                meter,
                state: formed,
                block: formed.blocks[block.id],
                plan,
                ...fields,
                absorbed: [
                    ...this.absorbedBy(session, formed, block),
                    ...straddling.map(b => ({ blockId: b.id, seqs: nodesIn(session, this.surfaceMap(formed), b.from, b.to) })),
                ],
                activeJobs,
                trigger,
                ...summarySeq === undefined
                    ? { summaryEvent: { compactionId, sourceCommandId, provider: writer.provider, model: writer.model } }
                    : {},
            });
            if (landed.summarySeq !== undefined)
                summarySeq = landed.summarySeq;
            for (const b of straddling) {
                if (b.from < rangeFrom)
                    this.formBlock(session, { from: b.from, to: rangeFrom - 1, title: b.title, by: b.by, decision: 'unfolded', evidence: `rest of ${b.id} after ${block.id}` });
                if (b.to > rangeTo)
                    this.formBlock(session, { from: rangeTo + 1, to: b.to, title: b.title, by: b.by, decision: 'unfolded', evidence: `rest of ${b.id} after ${block.id}` });
            }
            allShadowedSeqs.push(...plan.segments.flat());
            totalShadowedHeuristic += plan.shadowedHeuristic.reduce((a, b) => a + b, 0);
            summaryParts.push(`[${block.id} ${stepSpan(block)} · ${title}] ${fields.summary}`);
            this.trace('compact.land', {
                session: session.id,
                block: block.id,
                from: rangeFrom,
                to: rangeTo,
                mode,
                shadowed: plan.shadowedTokens,
                placeholder: placeholderTokens,
                quotes: plan.quotes.length,
                activeJobs: activeJobs.length,
            });
            return true;
        };
        try {
            // Compute token size of each active block inside `[from, through]` for the compaction prompt.
            const blockTokens = new Map();
            const priceBySeq = new Map(measurement0.nodes.map(n => [n.seq, n.tokens]));
            for (const id of state0.order) {
                const b = state0.blocks[id];
                if (b.status === 'absorbed' || b.auto === 'recall' || b.from < from || b.to > through)
                    continue;
                const seqs = b.status === 'folded' ? (b.folded?.placeholderSeqs ?? []) : nodesIn(session, map0, b.from, b.to);
                blockTokens.set(id, seqs.reduce((sum, seq) => sum + (priceBySeq.get(seq) ?? 0), 0));
            }
            // --- L1: Model-driven multi-block global compaction ---
            const llm = this.ctx.get('llm');
            const route = session.requestHeader();
            const instructionText = compactInstruction(state0, from, through, targetTokens, blockTokens);
            // The L1 call re-sends the whole surface; on a real input overflow it cannot fit, so do not spend it.
            const window = meter.contextPressure(session).contextWindow;
            const l1Fits = mode !== 'overflow' || window === undefined || window <= 0
                || measurement0.totalTokens + Math.ceil(instructionText.length / 3) + this.config.compactMaxTokens <= window;
            if (!l1Fits)
                this.trace('compact.l1-skip', { session: session.id, total: measurement0.totalTokens, window });
            if (llm !== undefined && route !== undefined && l1Fits && wholePlan.shadowedTokens > MIN_SUMMARY_CALL_TOKENS) {
                const instructionMsg = { role: 'user', content: [{ type: 'text', text: instructionText }] };
                const assembler = new BlockAssembler();
                try {
                    const messages = [...session.deriveMessages(), instructionMsg];
                    for await (const chunk of llm.stream({
                        provider: route.config.provider,
                        model: route.config.model,
                        messages,
                        toolHistory: session.toolHistory(),
                        ...route.tools === undefined ? {} : { tools: [...route.tools] },
                        maxTokens: this.config.compactMaxTokens,
                        sessionId: session.id,
                        purpose: 'attention-context-compact',
                        signal,
                    }))
                        assembler.push(chunk);
                    const rawText = assembler.blocks().map(block => (block.type === 'text' ? block.text : '')).join('').trim();
                    this.recordAuxUsage(session, 'compact', assembler, route.config, measurement0.totalTokens, instructionText);
                    const current = this.state(session);
                    // A cut-off answer is never used: a partial JSON would otherwise become a whole-range summary.
                    const truncated = assembler.finish.kind === 'max-tokens';
                    if (truncated)
                        this.ctx.logger.warn(`attention-context: compaction answer hit compactMaxTokens (${this.config.compactMaxTokens}); falling back deterministically`);
                    // Only apply L1 if the conversation did not advance while awaiting LLM.
                    if (current.steps.length === completed && !truncated) {
                        const parsed = parseCompactionAnswer(rawText);
                        if (parsed?.kind === 'blocks') {
                            const valid = parsed.proposals
                                .map(p => ({ ...p, ...snapToFolded(current, p, from, through) }))
                                .filter(p => p.from >= from && p.to <= through && p.from <= p.to)
                                .sort((a, b) => a.from - b.from || a.to - b.to);
                            let prevEnd = from - 1;
                            const unfoldedHints = [];
                            for (const p of valid) {
                                if (p.from <= prevEnd)
                                    continue;
                                prevEnd = p.to;
                                if (p.decision === 'fold' && p.summary !== undefined) {
                                    const ok = landRange(p.from, p.to, p.title, { summary: p.summary, keep: p.keep, open: p.open }, route.config);
                                    if (!ok)
                                        unfoldedHints.push({ from: p.from, to: p.to, title: p.title });
                                }
                                else {
                                    unfoldedHints.push({ from: p.from, to: p.to, title: p.title });
                                }
                            }
                            this.materializeUnfoldedGaps(session, from, through, unfoldedHints, 'harness');
                        }
                        else if (parsed?.kind === 'single') {
                            const title = from === 1 ? `everything through step ${through}` : stepSpan({ from, to: through });
                            landRange(from, through, title, { summary: parsed.summary }, route.config);
                        }
                    }
                }
                catch (error) {
                    signal.throwIfAborted();
                    if (assembler.usage !== undefined) {
                        this.recordAuxUsage(session, 'compact', assembler, route.config, measurement0.totalTokens, instructionText);
                    }
                    this.ctx.logger.warn(`attention-context: compaction LLM call failed, falling back deterministically: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            // --- L2 / L3: Deterministic target convergence & zero-LLM fallback ---
            const afterL1 = meter.measure(session);
            const needsFallback = (mode === 'pressure' && afterL1.totalTokens > targetTokens)
                || (mode === 'overflow' && (allShadowedSeqs.length === 0 || afterL1.totalTokens >= threshold))
                || (mode === 'manual' && allShadowedSeqs.length === 0);
            if (needsFallback) {
                const cur = this.state(session);
                const summary = fallbackCompactSummary(cur, through, from);
                const title = from === 1 ? `compacted steps 1–${through}` : `compacted ${stepSpan({ from, to: through })}`;
                const ok = landRange(from, through, title, { summary }, deterministic);
                // On overflow, if `[from, through]` still didn't shrink and `through < completed`, widen to `completed`.
                if (!ok && mode === 'overflow' && through < completed) {
                    const wideSummary = fallbackCompactSummary(this.state(session), completed, from);
                    landRange(from, completed, `compacted steps ${from}–${completed}`, { summary: wideSummary }, deterministic);
                }
            }
            if (summarySeq === undefined) {
                session.append('compaction/end', { ...lifecycle, error: `no stretch of steps ${from}–${through} could be folded` });
                return null;
            }
            const endEvent = session.append('compaction/end', lifecycle);
            return {
                compactionId,
                ...sourceCommandId === undefined ? {} : { sourceCommandId },
                startSeq: startEvent.seq,
                summarySeq,
                endSeq: endEvent.seq,
                summary: [{ type: 'text', text: summaryParts.join('\n') }],
                shadowedRange: { start: allShadowedSeqs[0], end: allShadowedSeqs.at(-1) },
                shadowedSeqs: allShadowedSeqs,
                shadowedTokenCount: totalShadowedHeuristic,
            };
        }
        catch (error) {
            session.append('compaction/end', { ...lifecycle, error: errorChain(error) });
            throw error;
        }
    }
    // ------------------------------------------------ auxiliary spend & growth
    recordAuxUsage(session, kind, assembler, route, prefixTokens, instructionText) {
        try {
            const usage = assembler.usage;
            if (usage !== undefined) {
                appendPluginRecord(session, 'plugin:attention-context/aux-usage', {
                    kind,
                    inputCached: usage.cacheReadTokens ?? 0,
                    inputUncached: usage.inputTokens + (usage.cacheWriteTokens ?? 0),
                    output: usage.outputTokens,
                });
                return;
            }
            const instructionTokens = this.ctx.tokenMeter.estimateMessage(createUserMessage({
                content: [{ type: 'text', text: instructionText }],
                source: { kind: 'attention-context', role: 'notice', form: 'notice', summary: boundContextSummary(kind) },
            }));
            const outTokens = assembler.blocks().length === 0
                ? 0
                : this.ctx.tokenMeter.estimateMessage(assembler.message({ provider: route.provider, model: route.model }));
            appendPluginRecord(session, 'plugin:attention-context/aux-usage', {
                kind,
                inputCached: prefixTokens,
                inputUncached: instructionTokens,
                output: outTokens,
                estimated: true,
            });
        }
        catch (error) {
            this.ctx.logger.warn(`attention-context: aux usage not recorded: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /** Tokens appended to the surface after `from` (replacements do not count as growth). */
    grownTokens(session, state, from = state.tidySeq) {
        let grown = 0;
        for (const node of this.ctx.tokenMeter.measure(session).nodes) {
            if (node.seq > from && state.nodes[String(node.seq)]?.r !== true)
                grown += node.tokens;
        }
        return grown;
    }
    /** Reminder notice only when `backgroundTidy` is turned off and growth crosses `tidyEveryTokens`. */
    notice(session) {
        const state = this.state(session);
        if (this.config.backgroundTidy || this.config.tidyEveryTokens <= 0)
            return undefined;
        const grown = this.grownTokens(session, state);
        if (grown <= 0 || grown < this.config.tidyEveryTokens)
            return undefined;
        return createUserMessage({
            content: [{
                    type: 'text',
                    text: `Attention context: about ${grown} tokens were added since step ${stepAt(state, state.tidySeq) + 1}. Call context_tidy or enable backgroundTidy to organize completed work into blocks.`,
                }],
            source: {
                kind: 'attention-context',
                role: 'notice',
                reminder: true,
                form: 'notice',
                summary: boundContextSummary(`Attention context reminder (~${grown} new tokens)`),
            },
        });
    }
    // --------------------------------------------------------- background tidy
    /**
     * Start a background tidy call over ONLY newly added steps (`fromStep..snapshotStep`),
     * sharing the exact conversation prefix so the provider's prompt cache is hit.
     */
    maybeStartTidy(agent, threshold, maxStep, hintNote) {
        const session = agent.session;
        if (!this.config.backgroundTidy || threshold <= 0 || this.tidyJobs.has(session))
            return false;
        const llm = this.ctx.get('llm');
        const route = session.requestHeader();
        const state = this.state(session);
        if (llm === undefined || route === undefined || state.openCompactions.length > 0)
            return false;
        const snapshotStep = Math.min(maxStep ?? state.steps.length, state.steps.length);
        const ranges = openRanges(state, snapshotStep);
        if (ranges.length === 0)
            return false;
        const fromStep = ranges[0].from;
        let fromSeq = state.tidySeq;
        let due = threshold;
        const retry = state.tidyRetry;
        if (retry !== null) {
            if (retry.attempts < MAX_TIDY_ATTEMPTS)
                due = Math.min(threshold, retry.threshold);
            else
                fromSeq = Math.max(fromSeq, retry.seq);
        }
        if (this.grownTokens(session, state, fromSeq) < due)
            return false;
        const grown = this.grownTokens(session, state);
        const job = { fromStep, snapshotStep, abort: new AbortController() };
        this.tidyJobs.set(session, job);
        const tidySeq = appendPluginRecord(session, 'plugin:attention-context/tidy', {
            snapshotStep: job.snapshotStep,
            fromStep: job.fromStep,
            surfaceTokens: grown,
            threshold: due,
        });
        this.trace('tidy.start', { session: session.id, from: job.fromStep, to: job.snapshotStep, grown, threshold: due, tidySeq });
        const prefixTokens = this.ctx.tokenMeter.measure(session).totalTokens;
        const baseInstruction = tidyInstruction(state, ranges, this.stepSizes(session, state, job.fromStep, job.snapshotStep));
        const instructionText = hintNote === undefined ? baseInstruction : `${baseInstruction}\nAgent note: ${hintNote}`;
        const instructionMsg = { role: 'user', content: [{ type: 'text', text: instructionText }] };
        const messages = [...session.deriveMessages(), instructionMsg];
        const options = {
            provider: route.config.provider,
            model: route.config.model,
            messages,
            toolHistory: session.toolHistory(),
            ...route.tools === undefined ? {} : { tools: [...route.tools] },
            maxTokens: this.config.tidyMaxTokens,
            sessionId: session.id,
            purpose: 'attention-context-tidy',
            signal: AbortSignal.any([job.abort.signal, AbortSignal.timeout(TIDY_TIMEOUT_MS)]),
        };
        void (async () => {
            let result;
            const assembler = new BlockAssembler();
            try {
                for await (const chunk of llm.stream(options))
                    assembler.push(chunk);
                const text = assembler.blocks().map(block => (block.type === 'text' ? block.text : '')).join('');
                result = { proposals: await this.resolveQuotes(session, parseTidyAnswer(text, true), job.abort.signal) };
            }
            catch (error) {
                result = { error: error instanceof Error ? error.message : String(error) };
            }
            if (!job.abort.signal.aborted) {
                try {
                    if (!('error' in result) || assembler.usage !== undefined) {
                        this.recordAuxUsage(session, 'tidy', assembler, route.config, prefixTokens, instructionText);
                    }
                    appendPluginRecord(session, 'plugin:attention-context/tidy-result', {
                        tidySeq,
                        fromStep: job.fromStep,
                        snapshotStep: job.snapshotStep,
                        ...result,
                    });
                }
                catch (error) {
                    this.ctx.logger.warn(`attention-context: tidy result not recorded: ${error instanceof Error ? error.message : String(error)}`);
                }
                if ('error' in result) {
                    this.ctx.logger.warn(`attention-context: background tidy failed: ${result.error}`);
                    this.trace('tidy.error', { session: session.id, tidySeq, error: result.error });
                }
                else {
                    this.trace('tidy.done', { session: session.id, tidySeq, proposals: result.proposals.length });
                }
            }
            job.settled = true;
            if (this.tidyJobs.get(session) === job && this.state(session).pendingTidy?.tidySeq !== tidySeq) {
                this.tidyJobs.delete(session);
            }
        })();
        return true;
    }
    /**
     * Resolve the quote locators of fold proposals against the originals of their steps and append the
     * excerpts to `keep`. A locator outside its fold or matching zero or several places is dropped.
     */
    async resolveQuotes(session, proposals, signal) {
        if (!proposals.some(p => p.quotes !== undefined))
            return proposals;
        const state = this.state(session);
        const map = this.surfaceMap(state);
        const cache = new Map();
        const resultsOf = async (step) => {
            const hit = cache.get(step);
            if (hit !== undefined)
                return hit;
            let texts = [];
            try {
                const events = await readOriginals(this.ctx, this.historyReader, session, nodesIn(session, map, step, step), signal);
                texts = (events ?? []).filter(event => event.type === 'tool/result').map((event) => {
                    const message = session.deriveEventMessage(event);
                    return (message?.content ?? [])
                        .map(block => (block.type === 'text' ? block.text : ''))
                        .filter(text => text.length > 0 && !/^\[step \d+\]$/u.test(text.trim()))
                        .join('\n');
                });
            }
            catch {
                texts = [];
            }
            cache.set(step, texts);
            return texts;
        };
        let resolved = 0;
        let dropped = 0;
        const out = [];
        for (const p of proposals) {
            // Locators never reach the tidy-result record (its schema has no such field): only their text does.
            const { quotes, ...rest } = p;
            if (quotes === undefined || quotes.length === 0 || p.decision !== 'fold') {
                out.push(rest);
                continue;
            }
            const excerpts = [];
            for (const q of quotes) {
                const text = q.step >= p.from && q.step <= p.to ? resolveQuote(await resultsOf(q.step), q) : undefined;
                if (text === undefined) {
                    dropped += 1;
                    continue;
                }
                resolved += 1;
                const call = state.steps[q.step - 1]?.calls[(q.call ?? 1) - 1];
                excerpts.push({ label: `step ${q.step}${call === undefined ? '' : ` · ${call.name} ${call.brief}`.slice(0, 120)}${q.lines === undefined ? '' : ` · lines ${q.lines}`}`, text });
            }
            const keep = withExcerpts(p.keep, excerpts);
            out.push(keep === undefined ? rest : { ...rest, keep });
        }
        this.trace('tidy.quotes', { session: session.id, resolved, dropped });
        return out;
    }
    /** Wait for a running tidy call to settle; for tests and orderly shutdown. */
    async tidySettled(session) {
        const job = this.tidyJobs.get(session);
        while (job !== undefined && job.settled !== true) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
    }
    // ------------------------------------------------------------------ blocks
    /** Look up a block by id, throwing a model-facing error if absent. */
    blockById(state, id) {
        const block = Object.hasOwn(state.blocks, id) ? state.blocks[id] : undefined;
        if (block === undefined)
            throw new Error(`no block "${id}" (call context_blocks to list blocks)`);
        return block;
    }
    /** Append a `plugin:attention-context/block` record and return the resulting block state. */
    formBlock(session, input) {
        const blockId = `B${this.state(session).nextBlock}`;
        appendPluginRecord(session, 'plugin:attention-context/block', {
            blockId,
            from: input.from,
            to: input.to,
            title: (input.title?.trim() ?? '') || stepSpan(input),
            by: input.by,
            decision: input.decision,
            ...input.summary === undefined ? {} : { summary: input.summary },
            ...input.keep === undefined ? {} : { keep: input.keep },
            ...input.open === undefined ? {} : { open: input.open },
            ...input.evidence === undefined ? {} : { evidence: input.evidence },
            ...input.auto === undefined ? {} : { auto: input.auto },
        });
        return this.state(session).blocks[blockId];
    }
    // ------------------------------------------------------------------ recall
    recallEnv() {
        return {
            ctx: this.ctx,
            meter: this.ctx.tokenMeter,
            recallMaxTokens: this.config.recallMaxTokens,
            historyReader: this.historyReader,
            stateOf: (s) => this.state(s),
            surfaceMapOf: (s) => this.surfaceMap(s),
            blockById: (s, id) => this.blockById(s, id),
        };
    }
    /** Read one block's originals (or layered child directory) back from the log. */
    async recall(session, blockId, offset, signal, filter = {}, record = true) {
        return (await recallBlock(this.recallEnv(), session, blockId, offset, signal, filter, record)).text;
    }
    /** Read one or more blocks' originals back from the log within a shared page budget. */
    async recallMany(session, blockIds, offset, signal, filter = {}, record = true) {
        return recallBlocks(this.recallEnv(), session, blockIds, offset, signal, filter, record);
    }
}
export default AttentionContext;
