/**
 * Model-facing tools of the attention-context plugin:
 * - `context_tidy`: minimal trigger for the main model to request background tidying over newly added steps.
 * - `context_recall`: multi-level historical recall supporting single or batch `blocks`, `query`, `from`/`to`, and `deep`.
 * - `context_blocks`: list all blocks and current surface summary.
 *
 * @module dsh-attention-context/tools
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { blockLines } from "./render.js";
import { openRanges, rangesText } from "./tidy.js";
const TEXT_OUTPUT = {
    schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', required: true } } },
    render: (_args, value) => [{ type: 'text', text: value.text }],
};
function sessionOf(exec) {
    if (exec.agent === undefined)
        throw new Error('attention-context tools require a calling agent');
    return exec.agent.session;
}
/** Register the model-facing tools on the caller's context. */
export function registerTools(ctx, service) {
    ctx.tools.register(defineTool({
        name: 'context_tidy',
        description: 'Request a background attention-tidying pass over newly finished steps so completed work can be folded into concise blocks while you continue. Takes no step numbers.',
        parameters: {
            note: { type: 'string', description: 'Optional short note on what just finished or should stay unfolded.' },
        },
        output: TEXT_OUTPUT,
        isConcurrencySafe: () => false,
        execute: (args, exec) => {
            if (exec.agent === undefined)
                throw new Error('context_tidy requires a calling agent');
            const note = typeof args.note === 'string' && args.note.trim().length > 0 ? args.note.trim() : undefined;
            return Promise.resolve({ text: service.modelTriggerTidy(exec.agent, note) });
        },
    }));
    ctx.tools.register(defineTool({
        name: 'context_compact',
        description: 'Ask for the whole history to be re-organized now (older stretches folded, merged and re-summarized) instead of waiting for the size threshold. Use it when you notice you are losing track: re-reading the same files, repeating failed attempts, or unsure what was already decided.',
        parameters: {
            reason: { type: 'string', description: 'Optional short note on what you are losing track of.' },
        },
        output: TEXT_OUTPUT,
        isConcurrencySafe: () => false,
        execute: (args, exec) => {
            if (exec.agent === undefined)
                throw new Error('context_compact requires a calling agent');
            const reason = typeof args.reason === 'string' && args.reason.trim().length > 0 ? args.reason.trim() : undefined;
            return Promise.resolve({ text: service.modelRequestCompaction(exec.agent, reason) });
        },
    }));
    ctx.tools.register(defineTool({
        name: 'context_recall',
        description: 'Read archived originals of folded or compacted blocks as a read-only historical snapshot; blocks stay folded. For a compacted parent block, default (deep:false) returns covered child block summaries so you can drill down via blocks:[...]; pass deep:true to penetrate child blocks and search/read leaf originals directly.',
        parameters: {
            block: { type: 'string', description: 'Single block id, e.g. B2.' },
            blocks: {
                type: 'array',
                items: { type: 'string' },
                description: 'Multiple block ids to recall together, e.g. ["B1", "B3"].',
            },
            deep: { type: 'boolean', description: 'When true, penetrate absorbed child blocks and search/read their underlying raw messages directly. Default false.' },
            from: { type: 'integer', description: 'Only steps from this one.' },
            to: { type: 'integer', description: 'Only steps up to this one.' },
            query: { type: 'string', description: 'Search keyword or phrase (preferred); long messages return only matching lines.' },
            offset: { type: 'integer', description: 'First message index, for paging.' },
        },
        output: TEXT_OUTPUT,
        execute: async (args, exec) => {
            const ids = [];
            if (typeof args.block === 'string' && args.block.trim().length > 0)
                ids.push(args.block.trim());
            if (Array.isArray(args.blocks)) {
                for (const item of args.blocks) {
                    if (typeof item === 'string' && item.trim().length > 0)
                        ids.push(item.trim());
                }
            }
            if (ids.length === 0)
                throw new Error('provide block or blocks (e.g. {"block":"B2"} or {"blocks":["B1","B3"]})');
            return {
                text: await service.recallMany(sessionOf(exec), ids, Math.max(0, Math.trunc(args.offset ?? 0)), exec.signal, { from: args.from, to: args.to, query: args.query, deep: args.deep === true }),
            };
        },
    }));
    ctx.tools.register(defineTool({
        name: 'context_blocks',
        description: 'List all attention blocks (steps, status, savings) and the current surface summary.',
        parameters: {},
        output: TEXT_OUTPUT,
        execute: (_args, exec) => {
            const session = sessionOf(exec);
            const info = service.inspect(session);
            const state = service.state(session);
            const lines = blockLines(state, state.order.filter(id => state.blocks[id].auto !== 'recall'));
            const surfaceK = info.surfaceTokens >= 1000 ? `${(info.surfaceTokens / 1000).toFixed(1)}K` : String(info.surfaceTokens);
            const open = openRanges(state, state.steps.length);
            const tail = open.length === 0 ? '' : ` · open (verbatim) steps: ${rangesText(open)}`;
            const summary = `Current step: ${state.steps.length}. Surface ~${surfaceK} tokens (${info.totals.folded} folded, ${info.totals.unfolded} unfolded, ${info.totals.absorbed} absorbed${tail}).`;
            return Promise.resolve({ text: [summary, ...lines.length === 0 ? ['No blocks yet.'] : lines].join('\n') });
        },
    }));
}
