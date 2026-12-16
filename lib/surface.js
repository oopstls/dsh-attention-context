/**
 * Map step ranges onto the current surface and land folds.
 *
 * A block is a range of global steps. Its surface footprint is every current
 * node owned by those steps. System and developer messages and non-quotable
 * preserved user-message kinds are barriers; built-in quotable user messages
 * (and quotes carried by earlier placeholders via `qs`) are folded into the
 * block and reproduced verbatim at the top of the placeholder — except the
 * open turn's own user messages, which stay in place as barriers until the
 * turn ends (they are the live instruction, not archived history).
 *
 * @module dsh-attention-context/surface
 */
import { toolPairingBalancedAfter, toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction';
import { createUserMessage, boundContextSummary } from '@deepseek-ai/dsh-llm';
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store';
import { placeholderContent, stepSpan } from "./render.js";
/** Thrown for a range that cannot be folded as asked; the message is model-facing. */
export class FoldRangeError extends Error {
}
/** Global step owning a log position: the number of `step/start` events at or before it. */
export function stepAt(state, seq) {
    let lo = 0;
    let hi = state.steps.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (state.steps[mid].seq <= seq)
            lo = mid + 1;
        else
            hi = mid;
    }
    return lo;
}
/** Classifies current surface nodes from the projection's owner table; reads no event. */
export class SurfaceMap {
    state;
    preserveKinds;
    liveFrom;
    constructor(state, preserveKinds) {
        this.state = state;
        this.preserveKinds = preserveKinds;
        this.liveFrom = state.openTurn === null ? null : state.openTurnFrom ?? null;
    }
    ownerOf(seq) {
        const node = Object.hasOwn(this.state.nodes, String(seq)) ? this.state.nodes[String(seq)] : undefined;
        if (node === undefined)
            return null;
        if (node.k !== undefined && this.preserveKinds.has(node.k))
            return null;
        return { from: node.f, to: node.t };
    }
    quotable(seq) {
        const node = Object.hasOwn(this.state.nodes, String(seq)) ? this.state.nodes[String(seq)] : undefined;
        if (node?.k === undefined || node.q === undefined || !this.preserveKinds.has(node.k))
            return undefined;
        // The running turn's own user messages stay verbatim in place (a barrier) until the turn ends.
        if (this.liveFrom !== null && node.f >= this.liveFrom)
            return undefined;
        return { afterStep: node.f, text: node.q, ...node.n === undefined ? {} : { fullChars: node.n } };
    }
    quotesOf(seq) {
        const direct = this.quotable(seq);
        if (direct !== undefined)
            return [direct];
        const node = Object.hasOwn(this.state.nodes, String(seq)) ? this.state.nodes[String(seq)] : undefined;
        if (node?.qs === undefined || node.qs.length === 0)
            return [];
        return node.qs.map(entry => ({ afterStep: entry.s, text: entry.q, ...entry.n === undefined ? {} : { fullChars: entry.n } }));
    }
}
/** Current surface nodes owned inside a step range, ignoring barriers and balance. */
export function nodesIn(session, map, from, to) {
    return session.surface.nodes.filter((seq) => {
        const owner = map.ownerOf(seq);
        return owner !== null && owner.from >= Math.max(1, from) && owner.to <= to;
    });
}
/** Resolve a step range onto balanced contiguous surface segments split at barriers. */
export function resolveSegments(session, map, from, to) {
    const nodes = session.surface.nodes;
    const inside = [];
    let first = -1;
    let last = -1;
    for (let pos = 0; pos < nodes.length; pos += 1) {
        const owner = map.ownerOf(nodes[pos]);
        const contained = owner !== null && owner.from >= from && owner.to <= to && owner.from >= 1;
        inside.push(contained);
        if (owner !== null && !contained && owner.to >= from && owner.from <= to && owner.from >= 1) {
            throw new FoldRangeError(`steps ${from}–${to} cut through an earlier fold or replacement covering steps ${owner.from}–${owner.to}; widen the range to cover it or fold outside it`);
        }
        if (contained) {
            if (first === -1)
                first = pos;
            last = pos;
        }
    }
    if (first === -1)
        throw new FoldRangeError(`steps ${from}–${to} have no foldable content on the current surface`);
    const segments = [];
    let current = [];
    for (let pos = first; pos <= last; pos += 1) {
        const seq = nodes[pos];
        if (inside[pos] || map.quotable(seq) !== undefined) {
            current.push(seq);
            continue;
        }
        if (map.ownerOf(seq) !== null) {
            throw new FoldRangeError(`steps ${from}–${to} are not contiguous on the surface`);
        }
        if (current.length > 0)
            segments.push(current);
        current = [];
    }
    if (current.length > 0)
        segments.push(current);
    for (const segment of segments) {
        if (!toolPairingBalancedBefore(session, segment[0]) || !toolPairingBalancedAfter(session, segment.at(-1))) {
            throw new FoldRangeError(`steps ${from}–${to} would split a tool call from its result; fold whole finished steps`);
        }
    }
    return segments;
}
/** Plan a fold against one measurement. */
export function planFold(session, map, measurement, block) {
    const segments = resolveSegments(session, map, block.from, block.to);
    const price = new Map(measurement.nodes.map(node => [node.seq, node]));
    let shadowedTokens = 0;
    const shadowedHeuristic = [];
    const stepTokens = {};
    const quotes = [];
    const seenQuotes = new Set();
    for (const segment of segments) {
        let heuristic = 0;
        for (const seq of segment) {
            const node = price.get(seq);
            shadowedTokens += node?.tokens ?? 0;
            heuristic += node?.heuristicTokens ?? 0;
            const owner = map.ownerOf(seq);
            if (owner !== null)
                stepTokens[owner.from] = (stepTokens[owner.from] ?? 0) + (node?.tokens ?? 0);
            for (const quote of map.quotesOf(seq)) {
                const key = `${quote.afterStep}\0${quote.text}`;
                if (seenQuotes.has(key))
                    continue;
                seenQuotes.add(key);
                quotes.push(quote);
            }
        }
        shadowedHeuristic.push(heuristic);
    }
    const startPos = session.surface.nodes.indexOf(segments[0][0]);
    return { segments, startPos, shadowedTokens, shadowedHeuristic, stepTokens, quotes };
}
/** Build the placeholder messages of a plan. */
export function placeholderMessages(input) {
    const { state, block, plan, activeJobs } = input;
    return plan.segments.map((_segment, index) => createUserMessage({
        content: placeholderContent(state, block, input, plan.stepTokens, index, plan.segments.length, plan.quotes, activeJobs),
        source: {
            kind: 'attention-context',
            role: 'placeholder',
            blockId: block.id,
            segment: index,
            form: 'notice',
            summary: boundContextSummary(`Folded ${block.id} (${stepSpan(block)}): ${block.title}`),
        },
    }));
}
/**
 * Land a fold: per segment, a metering event (`compaction/prune`, or for the first segment the
 * compaction's `compaction/summary` when `summaryEvent` is set) immediately followed by its
 * `user/message` surface replace; then the `folded` record.
 */
export function landFold(input) {
    const { session, meter, block, plan, trigger, summaryEvent } = input;
    const messages = placeholderMessages(input);
    const placeholderSeqs = [];
    let placeholderTokens = 0;
    let summarySeq;
    plan.segments.forEach((segment, index) => {
        const message = messages[index];
        placeholderTokens += meter.estimateMessage(message);
        const start = segment[0];
        const end = segment.at(-1);
        const price = {
            shadowedRange: { start, end },
            shadowedSeqs: segment,
            shadowedTokenCount: plan.shadowedHeuristic[index],
        };
        if (index === 0 && summaryEvent !== undefined) {
            summarySeq = session.append('compaction/summary', {
                compactionId: summaryEvent.compactionId,
                ...summaryEvent.sourceCommandId === undefined ? {} : { sourceCommandId: summaryEvent.sourceCommandId },
                summary: message.content,
                ...price,
                provider: summaryEvent.provider,
                model: summaryEvent.model,
            }).seq;
        }
        else {
            session.append('compaction/prune', price);
        }
        const replacement = session.append('user/message', message, {
            surfaceOp: { op: 'replace', startSeq: start, endSeq: end },
            sourceEventSeqs: segment,
        });
        placeholderSeqs.push(replacement.seq);
    });
    appendPluginRecord(session, 'plugin:attention-context/folded', {
        blockId: block.id,
        shadowedSeqs: plan.segments.flat(),
        placeholderSeqs,
        shadowedTokens: plan.shadowedTokens,
        placeholderTokens,
        trigger,
        ...input.absorbed === undefined || input.absorbed.length === 0 ? {} : { absorbed: input.absorbed },
    });
    return { placeholderSeqs, placeholderTokens, ...summarySeq === undefined ? {} : { summarySeq } };
}
