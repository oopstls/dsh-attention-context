/**
 * Run one evaluation episode on a real DSH runtime composed through the
 * Cordis Loader:
 *
 *   node --import eval/loader/register.mjs eval/episode.ts --task session --arm blocks --dir /tmp/ep1 [--deepseek-model deepseek-chat] [--cold-turns true]
 *
 * Arms: `baseline` is the runtime without the plugin; `blocks` adds this
 * plugin (loaded from `../src/index.ts`) with default configuration. Both
 * load compaction-basic with its defaults, as the shipped profiles do.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-agent-loop'
import { DeepSeekAdapter } from './deepseek.ts'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '../src/index.ts'
import { BASE, compose } from './compose.ts'
import type { Entry } from './compose.ts'
import { BridgeAdapter } from './adapters.ts'
import type { EvalAdapter } from './adapters.ts'

const here = dirname(fileURLToPath(import.meta.url))

/** Options of one episode. */
export interface EpisodeOptions {
  task: string
  arm: 'baseline' | 'blocks'
  dir: string
  window: number
  max: number
  /** Plugin configuration overrides for the `blocks` arm. */
  blocksConfig?: Record<string, unknown>
  /** compaction-basic configuration. */
  compactionConfig?: Record<string, unknown>
  /** The user is away for two hours before every later turn: the prompt cache is cold when a turn starts. */
  coldTurns?: boolean
  /** Run against the DeepSeek API with this model id instead of the file bridge. */
  deepseekModel?: string
  /** Serve history reads from memory instead of JSONL persistence (for hosts without the native file-lock addon). */
  memoryHistory?: boolean
  /** Builds the adapter; defaults to the file bridge. */
  adapter?: (dir: string) => EvalAdapter
  /** Workspace builder; defaults to the Python task generator. */
  prepare?: (workspace: string) => string[]
  /** Outcome check; defaults to the Python verifier. */
  verify?: (workspace: string, answers: string[]) => unknown
}

/**
 * Run one episode to completion.
 * @param options - the episode.
 * @returns the result written to `<dir>/result.json`.
 */
export async function runEpisode(options: EpisodeOptions) {
  const workspace = join(options.dir, 'workspace')
  mkdirSync(workspace, { recursive: true })
  let prompts: string[]
  if (options.prepare !== undefined) prompts = options.prepare(workspace)
  else {
    execFileSync('python3', [join(here, 'tasks', 'make_task.py'), options.task, workspace])
    // make_task.py keeps the task files beside the workspace (<workspace>.task), out of the agent's reach.
    const taskDir = `${workspace}.task`
    prompts = existsSync(join(taskDir, 'prompts.json'))
      ? JSON.parse(readFileSync(join(taskDir, 'prompts.json'), 'utf8')) as string[]
      : [readFileSync(join(taskDir, 'prompt.txt'), 'utf8').trim()]
  }
  // A git work tree gives the plugin's environment probe something real to snapshot.
  spawnSync('bash', ['-c', 'git init -q && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm baseline'], { cwd: workspace })

  const entries: Entry[] = [
    ...BASE,
    ...options.memoryHistory === true ? [] : [{ name: '@deepseek-ai/dsh-session-persistence-jsonl', config: { root: join(options.dir, 'sessions') } }],
    { name: '@deepseek-ai/dsh-compaction-basic', config: options.compactionConfig ?? {} },
    { name: join(here, 'tools.ts'), config: { workspace } },
    ...options.arm === 'blocks' ? [{ name: (process.env.CONTEXT_BLOCKS_ENTRY || undefined) ?? join(here, '..', 'src', 'index.ts'), config: options.blocksConfig ?? {} }] : [],
  ]
  writeFileSync(join(options.dir, 'cordis.yml.json'), JSON.stringify(entries, null, 2))
  const ctx = await compose(entries)
  const adapter = options.adapter?.(options.dir)
    ?? (options.deepseekModel !== undefined
      ? new DeepSeekAdapter({ model: options.deepseekModel, progressFile: join(options.dir, 'progress.jsonl'), contextWindow: options.window, maxRequests: options.max, ...process.env.DEEPSEEK_BASE_URL ? { baseUrl: process.env.DEEPSEEK_BASE_URL } : {} })
      : new BridgeAdapter(join(options.dir, 'bridge'), options.window, options.max))
  // The provider name the plugin's cache profile sees.
  const provider = options.deepseekModel !== undefined ? 'deepseek-official' : 'eval'
  const model = options.deepseekModel ?? 'eval'
  ctx.llm.registerAdapter([provider], adapter)
  if (options.memoryHistory === true) {
    const history = new Map<string, SessionEvent[]>()
    ctx.on('session/event', (session, event) => {
      const log = history.get(session.id) ?? []
      history.set(session.id, log)
      log[event.seq] = event
    })
    const blocks = ctx.get('attentionContext')
    if (blocks !== undefined) {
      blocks.historyReader = (session, seqs) => Promise.resolve(seqs.flatMap((seq) => { const event = history.get(session.id)?.[seq]; return event === undefined ? [] : [event] }))
    }
  }
  const sessionId = SessionId(`eval-${options.task}-${options.arm}`)
  const agent = options.memoryHistory === true
    ? await ctx.agentLoop.create(sessionId, { provider, model }, { cwd: workspace })
    : (await ctx.agents.create({ sessionId, agentOptions: { provider, model }, meta: { cwd: workspace } })).agent
  const started = Date.now()
  const answers: string[] = []
  let answer = ''
  let away = 0
  for (const [turn, prompt] of prompts.entries()) {
    if (turn > 0) {
      // A plugin that tidies only once the user has really gone away does so now, before the two-hour absence.
      const lazy = ctx.get('attentionContext') as { flushIdle?: (session: unknown) => Promise<void> } | undefined
      if (options.coldTurns === true) await lazy?.flushIdle?.(agent.session)
      // Whatever the runtime started when the turn ended (an idle tidy) finishes while the user is away.
      await ctx.get('attentionContext')?.tidySettled(agent.session)
      if (options.coldTurns === true) {
        away += 2 * 3_600_000
        adapter.accounting.coolDown()
        const blocks = ctx.get('attentionContext')
        if (blocks !== undefined) blocks.now = () => Date.now() + away
      }
    }
    const idle = new Promise<void>((resolve) => {
      const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
        if (subject === agent && status === 'idle') { dispose(); resolve() }
      })
    })
    adapter.accounting.markTurn()
    agent.followup(createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } }))
    await idle
    answer = agent.session.deriveMessages().findLast(message => message.role === 'assistant')?.content
      .map(block => (block.type === 'text' ? block.text : '')).join('') ?? ''
    answers.push(answer)
  }
  writeFileSync(join(options.dir, 'answers.json'), JSON.stringify(answers, null, 2))
  writeFileSync(join(options.dir, 'final.txt'), answer)
  let outcome: unknown
  if (options.verify !== undefined) outcome = options.verify(workspace, answers)
  else {
    const verify = spawnSync('python3', [join(here, 'tasks', 'verify.py'), options.task, workspace, join(options.dir, 'final.txt')], { encoding: 'utf8' })
    try { outcome = JSON.parse(verify.stdout) } catch { outcome = { success: false, error: verify.stdout + verify.stderr } }
  }
  const state = options.arm === 'blocks' ? ctx.attentionContext.state(agent.session) : undefined
  const blocks = state === undefined ? undefined : {
    steps: state.steps.length,
    blocks: state.order.map(id => state.blocks[id]!).map(block => ({
      id: block.id, from: block.from, to: block.to, by: block.by, status: block.status, auto: block.auto, absorbedBy: block.absorbedBy,
      trigger: block.folded?.trigger, savedTokens: block.folded === undefined ? 0 : block.folded.shadowedTokens - block.folded.placeholderTokens,
      recalls: block.recalls,
    })),
    envSnapshots: state.env.length,
  }
  const result = {
    task: options.task,
    arm: options.arm,
    window: options.window,
    coldTurns: options.coldTurns === true,
    outcome,
    usage: adapter.accounting.summary(),
    // What the provider itself reported (tokens), priced for every listed model.
    reported: adapter instanceof DeepSeekAdapter ? { ...adapter.reportedSummary(), perRequest: adapter.reported } : undefined,
    requests: adapter.accounting.requests,
    blocks,
    wallMs: Date.now() - started,
  }
  writeFileSync(join(options.dir, 'result.json'), JSON.stringify(result, null, 2))
  writeFileSync(join(options.dir, 'bridge-done'), 'done')
  await ctx.fiber.dispose()
  return result
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = new Map<string, string>()
  for (let index = 2; index < process.argv.length; index += 2) args.set(process.argv[index]!.replace(/^--/u, ''), process.argv[index + 1]!)
  const result = await runEpisode({
    task: args.get('task') ?? 'billing',
    arm: (args.get('arm') ?? 'baseline') as 'baseline' | 'blocks',
    dir: args.get('dir') ?? '/tmp/episode',
    window: Number(args.get('window') ?? 1_000_000),
    max: Number(args.get('max') ?? 45),
    coldTurns: args.get('cold-turns') === 'true',
    memoryHistory: args.get('memory-history') === 'true',
    ...args.has('deepseek-model') ? { deepseekModel: args.get('deepseek-model')! } : {},
    ...args.has('blocks-config') ? { blocksConfig: JSON.parse(args.get('blocks-config')!) as Record<string, unknown> } : {},
    ...args.has('compaction-config') ? { compactionConfig: JSON.parse(args.get('compaction-config')!) as Record<string, unknown> } : {},
  })
  console.log(JSON.stringify({ outcome: result.outcome, usage: result.usage, reported: result.reported === undefined ? undefined : { ...result.reported, perRequest: undefined }, blocks: result.blocks }, null, 2))
  process.exit(0)
}
