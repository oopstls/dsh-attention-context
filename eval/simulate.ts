/**
 * Scaling study on the real DSH runtime with a scripted model.
 *
 * A session is a sequence of human turns ("work items"). Each item is some
 * main steps, a detour (a failing command, repair steps, the command passing)
 * and more main steps. Tool output sizes are parameters. The same script runs
 * under each arm; only the plugin and the scripted model's use of it differ:
 *
 * - `baseline`: no plugin.
 * - `passive`: plugin loaded, the model never calls its tools. Blocks come
 *   only from the background/idle tidy call, answered by an oracle that
 *   folds exactly the finished detours.
 * - `tidy-items`: as passive, and the oracle also folds every finished work
 *   item (keeping "the brief", the first two steps, verbatim with high
 *   importance). This is what the idle tidy at the end of a turn is for.
 * - `active`: as passive, and the model also folds each detour right after it
 *   ends, in the same response as its next tool call.
 * - `items`: as active, and when a new turn begins the model also forms a
 *   block over the whole previous work item and folds it to a summary; the
 *   first two steps of the session ("the brief") are kept verbatim with high
 *   importance instead.
 *
 * Everything the runtime does is real (loop, token meter, surface replaces,
 * payback rule, global compaction, compaction-basic); the model's behaviour
 * is scripted, so this measures token and cache mechanics, not task quality.
 *
 *   node --import eval/loader/register.mjs eval/simulate.ts [out.json]
 *
 * Environment: SIM_WINDOWS (default 1000000,128000), SIM_ITEMS (default
 * 2,4,8), SIM_RATIOS (default 10,30,50: the re-send/cache-read price ratios
 * the plugin is told, one run each), SIM_ARMS.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { PolicyAdapter } from './adapters.ts'
import type { Turn } from './adapters.ts'
import { runEpisode } from './episode.ts'

/** Shape of one simulated session. */
export interface Shape {
  items: number
  mainBefore: number
  detour: number
  mainAfter: number
  mainTokens: number
  detourTokens: number
}

export type Arm = 'baseline' | 'passive' | 'tidy-items' | 'active' | 'items'

/** Default session shape: 19 requests per work item, a detour of 6 steps in the middle. */
export const BASE_SHAPE: Omit<Shape, 'items'> = { mainBefore: 5, detour: 6, mainAfter: 7, mainTokens: 1200, detourTokens: 2500 }

const EMIT = `import sys, hashlib
n, label = int(sys.argv[1]) * 4, sys.argv[2]
out, i = [], 0
while sum(len(x) + 1 for x in out) < n:
    out.append(f"{label} line {i:05d} {hashlib.sha1(f'{label}{i}'.encode()).hexdigest()}")
    i += 1
print("\\n".join(out)[:n])
sys.exit(1 if len(sys.argv) > 3 else 0)
`

/** The scripted tool calls of a session, with the step ranges of its detours and items. */
function plan(shape: Shape) {
  const turns: { command: string }[][] = []
  const detours: { from: number; to: number; item: number }[] = []
  const items: { from: number; to: number }[] = []
  let step = 0
  for (let item = 0; item < shape.items; item += 1) {
    const calls: { command: string }[] = []
    const first = step + 1
    const main = (n: number) => { calls.push({ command: `python3 emit.py ${shape.mainTokens} item${item}-work${n}` }); step += 1 }
    for (let n = 0; n < shape.mainBefore; n += 1) main(n)
    const from = step + 1
    calls.push({ command: `python3 build.py ${shape.detourTokens} build-item${item} fail` }); step += 1
    for (let n = 0; n < shape.detour - 2; n += 1) { calls.push({ command: `export REPAIR_STAGE=${n} && python3 repair.py ${shape.detourTokens} repair${n}-item${item}` }); step += 1 }
    calls.push({ command: `python3 build.py ${shape.detourTokens} build-item${item}` }); step += 1
    detours.push({ from, to: step, item })
    for (let n = 0; n < shape.mainAfter; n += 1) main(shape.mainBefore + n)
    step += 1 // the turn's final answer is a step too
    items.push({ from: first, to: step })
    turns.push(calls)
  }
  return { turns, detours, items }
}

/** One simulated session. */
export interface SimOptions {
  shape: Shape
  arm: Arm
  /** The user is away past the cache lifetime before every turn. */
  coldTurns: boolean
  window: number
  /** Re-send/cache-read price ratio the plugin is told. */
  ratio: number
  /** Further plugin configuration. */
  blocksConfig?: Record<string, unknown>
  /** Distinguishes runs that differ only in configuration. */
  label?: string
}

/**
 * Run one simulated session.
 * @param options - shape, arm, cache condition, window and plugin configuration.
 * @returns token counts by kind, context sizes, what the plugin did, and USD for every listed model.
 */
export async function simulate(options: SimOptions) {
  const { shape, arm, coldTurns, window } = options
  const { turns, detours, items } = plan(shape)
  // Flatten into one response per conversation request.
  const script: { turn: Turn; step: number }[] = []
  let step = 0
  for (const [item, calls] of turns.entries()) {
    for (const [index, call] of calls.entries()) {
      step += 1
      const tool_calls: { name: string; arguments: Record<string, unknown> }[] = [{ name: 'bash', arguments: call }]
      const blocks: Record<string, unknown>[] = []
      // Active: fold a detour in the response that follows its last step.
      const ended = arm === 'active' || arm === 'items' ? detours.find(detour => detour.to === step - 1) : undefined
      if (ended !== undefined) {
        blocks.push({
          from: ended.from, to: ended.to, title: `build repair, item ${ended.item}`, decision: 'fold',
          summary: `The build of item ${ended.item} failed on a missing dependency; installed it and pinned the version in the lockfile; the build passes now.`,
          keep: `dependency pinned for item ${ended.item}; nothing else changed`,
        })
      }
      // Items: when a new turn begins, the previous work item is one finished unit.
      if (arm === 'items' && index === 0 && item > 0) {
        const previous = items[item - 1]!
        if (item === 1) blocks.push({ from: 1, to: 2, title: 'the brief', decision: 'keep', importance: 'high' })
        blocks.push({
          from: item === 1 ? 3 : previous.from, to: previous.to, title: `work item ${item - 1}`, decision: 'fold',
          summary: `Work item ${item - 1} is implemented, built and verified. ${'It touched the expected modules and left the interfaces unchanged. '.repeat(3)}`,
          keep: `entry point item${item - 1}.main(); config key item${item - 1}.enabled; the build needs the pinned dependency`,
        })
      }
      if (blocks.length > 0) tool_calls.unshift({ name: 'context_block', arguments: { items: blocks } })
      script.push({ turn: { text: 'next', tool_calls }, step })
    }
    step += 1
    script.push({ turn: { text: `Item ${item} is finished: implemented, built and verified. ${'Summary sentence. '.repeat(12)}` }, step })
  }
  const policy = (request: GenerateOptions, index: number): Turn => {
    if (request.purpose === 'attention-context-tidy') {
      // Oracle tidy: every detour that has finished and been followed by one more step.
      const snapshot = Number(/steps \d+–(\d+)/u.exec(JSON.stringify(request.messages.at(-1)))?.[1] ?? 0)
      const blocks = detours.filter(detour => detour.to <= snapshot - 1).map(detour => ({
        from: detour.from, to: detour.to, title: `build repair, item ${detour.item}`, decision: 'fold',
        summary: `The build of item ${detour.item} failed on a missing dependency; installed it and pinned the version; the build passes now.`,
        keep: `dependency pinned for item ${detour.item}`,
      }))
      if (arm === 'tidy-items') {
        for (const [index, item] of items.entries()) {
          if (item.to > snapshot) continue
          if (index === 0) blocks.push({ from: 1, to: 2, title: 'the brief', decision: 'unfolded' } as never)
          blocks.push({
            from: index === 0 ? 3 : item.from, to: item.to, title: `work item ${index}`, decision: 'fold',
            summary: `Work item ${index} is implemented, built and verified. ${'It touched the expected modules and left the interfaces unchanged. '.repeat(3)}`,
            keep: `entry point item${index}.main(); config key item${index}.enabled; the build needs the pinned dependency`,
          })
        }
      }
      return { text: JSON.stringify({ blocks }) }
    }
    if (request.purpose !== undefined) return { text: `Summary of earlier work. ${'Progress note with a name and a number. '.repeat(60)}` }
    return script[index]?.turn ?? { text: 'done' }
  }
  const dir = `/tmp/cb-sim/run-${process.pid}/${[arm, shape.items, coldTurns ? 'cold' : 'warm', window, options.ratio, options.label ?? ''].join('-')}`
  rmSync(dir, { recursive: true, force: true })
  const result = await runEpisode({
    task: 'sim',
    arm: arm === 'baseline' ? 'baseline' : 'blocks',
    dir,
    window,
    max: 10_000,
    coldTurns,
    blocksConfig: { ...options.blocksConfig },
    adapter: () => new PolicyAdapter(window, 10_000, policy),
    prepare: (workspace) => {
      for (const name of ['emit.py', 'build.py', 'repair.py']) writeFileSync(join(workspace, name), EMIT)
      return turns.map((_calls, item) => `Work item ${item}: implement it, build it, verify it.`)
    },
    verify: () => ({ success: true }),
  })
  const all = result.blocks?.blocks ?? []
  const folded = all.filter(block => block.status === 'folded' || (block.status === 'absorbed' && block.trigger !== undefined))
  return {
    arm, items: shape.items, cache: coldTurns ? 'cold at each turn' : 'warm', window, ratio: arm === 'baseline' ? null : options.ratio,
    ...options.label === undefined ? {} : { label: options.label },
    requests: result.usage.requests, auxiliary: result.usage.auxiliaryRequests,
    inputTokens: result.usage.inputTokens, cachedTokens: result.usage.cachedTokens, uncachedTokens: result.usage.uncachedTokens,
    outputTokens: result.usage.outputTokens, cacheHitRate: result.usage.cacheHitRate,
    auxiliaryInputTokens: result.usage.auxiliaryInputTokens,
    peakContext: result.usage.peakContextTokens, finalContext: result.usage.finalContextTokens,
    folds: folded.length, kept: all.filter(block => block.status === 'unfolded').length,
    triggers: [...new Set(folded.map(block => block.trigger))].join(','),
    globalCompactions: all.filter(block => block.auto === 'global').length,
    otherCompactions: result.requests.filter(request => request.purpose === 'compaction').length,
    usd: result.usage.usd,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = (name: string, fallback: string): string[] => (process.env[name] ?? fallback).split(',')
  const rows = []
  for (const window of list('SIM_WINDOWS', '1000000,128000').map(Number)) {
    for (const items of list('SIM_ITEMS', '2,4,8').map(Number)) {
      for (const coldTurns of [false, true]) {
        for (const arm of list('SIM_ARMS', 'baseline,passive,tidy-items,active,items') as Arm[]) {
          for (const ratio of arm === 'baseline' ? [0] : list('SIM_RATIOS', '10,30,50').map(Number)) {
            const row = await simulate({ shape: { ...BASE_SHAPE, items }, arm, coldTurns, window, ratio })
            rows.push(row)
            console.log(JSON.stringify(row))
          }
        }
      }
    }
  }
  writeFileSync(process.argv[2] ?? '/tmp/cb-sim/results.json', JSON.stringify({ shape: BASE_SHAPE, rows }, null, 2))
  process.exit(0)
}
