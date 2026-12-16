/**
 * Human-facing `/attention` slash command registered on `ctx.commands` (optional
 * service in `dsh-base`). Runs directly on the host with 0 LLM tokens, and is
 * also invoked by `client.js` through `ctx.remote.commands.execute()`.
 *
 * @module dsh-attention-context/commands
 */
import { formatBlockDetail, formatStatus, formatStrategy } from "./inspect.js";
const HELP_TEXT = [
    'Usage: /attention [subcommand]',
    '  /attention                              Show session overview, savings, and all blocks',
    '  /attention strategy                     Show active partitioning and compaction rules',
    '  /attention show <B#>                    Show summary, kept facts, and activity/changes',
    '  /attention recall <B#> [--deep] [query] Read archived originals (--deep penetrates child blocks)',
    '  /attention fold <B#|N|N-M> [summary]    Manually fold an unfolded block, or open steps N–M, now',
    '  /attention tidy                         Trigger a background tidy pass over open steps now',
    '  /attention help                         Show this help',
].join('\n');
function normalizeBlockId(raw) {
    const id = (raw ?? '').trim().toUpperCase();
    if (!/^B\d+$/u.test(id)) {
        throw new Error(`expected a block id like B1 (got "${raw ?? ''}")`);
    }
    return id;
}
/** Register `/attention` whenever `ctx.commands` is present. */
export function registerCommands(ctx, service) {
    ctx.inject(['commands'], (inner) => {
        const def = {
            name: 'attention',
            description: 'Inspect attention context blocks, strategy, summaries, recall originals, fold a block, or trigger tidy (0 LLM tokens).',
            input: { hint: '[status | strategy | show B1 | recall B1 [--deep] [query] | fold B1 | tidy]' },
            handler: async (invocation) => {
                const session = invocation.agent.session;
                const trimmed = invocation.rawInput.trim();
                const parts = trimmed.length === 0 ? [] : trimmed.split(/\s+/u);
                const sub = (parts[0] ?? 'status').toLowerCase();
                try {
                    switch (sub) {
                        case 'status':
                        case 'list':
                            return { kind: 'success', text: formatStatus(service.inspect(session)) };
                        case 'strategy':
                        case 'config':
                        case 'rules':
                            return { kind: 'success', text: formatStrategy(service.inspect(session)) };
                        case 'help':
                        case '?':
                            return { kind: 'success', text: HELP_TEXT };
                        case 'show':
                        case 'detail':
                        case 'info': {
                            const id = normalizeBlockId(parts[1]);
                            const info = service.inspect(session);
                            return { kind: 'success', text: formatBlockDetail(service.state(session), info, id) };
                        }
                        case 'recall': {
                            const id = normalizeBlockId(parts[1]);
                            const rest = parts.slice(2);
                            const deep = rest.includes('--deep');
                            let offset = 0;
                            const queryParts = [];
                            for (const part of rest) {
                                if (part === '--deep')
                                    continue;
                                const m = /^--offset=(\d+)$/u.exec(part);
                                if (m !== null) {
                                    offset = Number(m[1]);
                                    continue;
                                }
                                queryParts.push(part);
                            }
                            const query = queryParts.join(' ').trim();
                            const text = await service.recall(session, id, offset, invocation.signal, { ...query.length > 0 ? { query } : {}, ...deep ? { deep: true } : {} }, false);
                            return { kind: 'success', text };
                        }
                        case 'fold': {
                            const customSummary = parts.slice(2).join(' ').trim();
                            const summary = customSummary.length > 0 ? customSummary : undefined;
                            const range = /^(\d+)(?:[-–](\d+))?$/u.exec(parts[1] ?? '');
                            const message = range !== null
                                ? service.userFoldSteps(session, Number(range[1]), Number(range[2] ?? range[1]), summary)
                                : service.userFoldBlock(session, normalizeBlockId(parts[1]), summary);
                            return { kind: 'success', text: message };
                        }
                        case 'tidy': {
                            const message = service.userTriggerTidy(invocation.agent);
                            return { kind: 'success', text: message };
                        }
                        default: {
                            if (/^B\d+$/iu.test(sub)) {
                                const id = sub.toUpperCase();
                                const info = service.inspect(session);
                                return { kind: 'success', text: formatBlockDetail(service.state(session), info, id) };
                            }
                            return { kind: 'error', text: `Unknown subcommand "${parts[0]}".\n${HELP_TEXT}` };
                        }
                    }
                }
                catch (error) {
                    return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
                }
            },
        };
        inner.commands.register(def);
    });
}
