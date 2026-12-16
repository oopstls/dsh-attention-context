/**
 * Deterministic path matching and post-snapshot increment checks:
 * - Used by `recall.ts` to warn when files edited in a recalled block were modified again later.
 * - Used by `harvestTidy` to prevent a stale background tidy proposal from folding steps
 *   whose files or commands became actively edited/failing while the tidy call was in-flight.
 *
 * @module dsh-attention-context/validate
 */
const PATH = /(?:[\w.-]+\/)+[\w.-]+|\b[\w-]+\.[A-Za-z][A-Za-z0-9]{0,5}\b/gu;
/** Common generic filenames too ambiguous to match by bare basename alone. */
const GENERIC_BASENAMES = new Set([
    'index.ts', 'index.js', 'index.mjs', 'index.py', '__init__.py', 'main.ts', 'main.js', 'main.py',
    'readme.md', 'package.json', 'tsconfig.json', 'config.json', 'config.yml', 'config.yaml',
]);
/** Identity of a kind of call: tool name plus the first two meaningful words of its command/brief. */
export function callKind(call) {
    let brief = call.brief.trim();
    for (;;) {
        const stripped = brief
            .replace(/^cd\s+\S+\s*(?:&&|;)\s*/u, '')
            .replace(/^(?:\w+=\S*\s+)+/u, '')
            .replace(/^sudo\s+/u, '');
        if (stripped === brief)
            break;
        brief = stripped;
    }
    return `${call.name} ${brief.split(/\s+/u).slice(0, 2).join(' ')}`;
}
/**
 * Check whether a tool-call summary references a previously changed file path,
 * tolerating absolute-vs-relative path differences (e.g. `/tmp/ws/src/foo.ts`
 * written earlier and `src/foo.ts` or `foo.ts` used later).
 */
export function pathMatches(changedPath, text) {
    if (text.includes(changedPath))
        return true;
    const normalized = changedPath.replace(/^\/+/u, '');
    if (normalized.length >= 4 && text.includes(normalized))
        return true;
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length >= 2) {
        const tail2 = parts.slice(-2).join('/');
        if (tail2.length >= 5 && text.includes(tail2))
            return true;
    }
    const base = parts.at(-1);
    if (base !== undefined && base.length >= 6 && base.includes('.') && !GENERIC_BASENAMES.has(base.toLowerCase())) {
        const escaped = base.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        if (new RegExp(`(?<![\\w.-])${escaped}(?![\\w.-])`, 'u').test(text))
            return true;
    }
    return false;
}
/** Files a block's successful calls changed, read off their effects. */
export function changedFiles(state, block) {
    const files = new Set();
    for (const step of state.steps.slice(block.from - 1, block.to)) {
        for (const call of step.calls) {
            for (const effect of call.effects ?? []) {
                if (effect.kind !== 'file')
                    continue;
                for (const match of effect.what.matchAll(PATH))
                    if (match[0].length >= 4)
                        files.add(match[0]);
            }
        }
    }
    return [...files];
}
/**
 * Whether steps committed after `seenThrough` speak against folding a block proposed by an async tidy call.
 * @returns the reason, or `undefined` when nothing in the increment objects.
 */
export function incrementObjection(state, block, seenThrough = 0) {
    const inside = state.steps.slice(block.from - 1, block.to).flatMap(step => step.calls);
    const failedKinds = new Set(inside.filter(call => call.failed !== undefined).map(callKind));
    const files = changedFiles(state, block);
    for (let step = Math.max(block.to, seenThrough) + 1; step <= state.steps.length; step += 1) {
        for (const call of state.steps[step - 1].calls) {
            if (call.name.startsWith('context_'))
                continue;
            if (call.failed !== undefined && failedKinds.has(callKind(call))) {
                return `step ${step} failed the same way again (${call.name}: ${call.brief}), so this block's work may not be finished`;
            }
            // Only a later change to the same file means the block's work on it may be unfinished; reading
            // or grepping a hub file (config, main loop) happens in nearly every step of a coding task.
            const touched = files.find(file => (call.effects ?? []).some(effect => effect.kind === 'file' && pathMatches(file, effect.what)));
            if (touched !== undefined)
                return `step ${step} changes ${touched} again, which this block changed`;
        }
    }
    return undefined;
}
/** Recent steps the rot signals look at. */
export const ROT_WINDOW = 12;
/**
 * Signs in the most recent steps that the agent is losing track of its context: the same failure
 * three or more times, or the same file looked at four or more times without being changed in between.
 * @returns a short reason, or `undefined` when nothing stands out.
 */
export function rotSignal(state, window = ROT_WINDOW) {
    const calls = state.steps.slice(-window).flatMap(step => step.calls).filter(call => !call.name.startsWith('context_'));
    const failures = new Map();
    for (const call of calls)
        if (call.failed !== undefined)
            failures.set(callKind(call), (failures.get(callKind(call)) ?? 0) + 1);
    for (const [kind, n] of failures)
        if (n >= 3)
            return `the same failure ${n} times in the last ${window} steps (${kind})`;
    const looks = new Map();
    for (const call of calls) {
        const changes = (call.effects ?? []).filter(effect => effect.kind === 'file').map(effect => effect.what);
        for (const match of call.brief.matchAll(PATH)) {
            const file = match[0];
            if (file.length < 4)
                continue;
            if (changes.some(what => pathMatches(file, what)))
                looks.delete(file);
            else
                looks.set(file, (looks.get(file) ?? 0) + 1);
        }
    }
    for (const [file, n] of looks)
        if (n >= 4)
            return `${file} looked at ${n} times in the last ${window} steps without a change`;
    return undefined;
}
