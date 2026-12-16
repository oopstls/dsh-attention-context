#!/usr/bin/env node
/**
 * Drive a scenario through ONE long-lived DSH process (the SDK stdio profile), so work that happens
 * between turns (idle tidy) can finish, unlike one-shot headless runs.
 *
 *   node sdk-session.mjs <run-dir> <turn>...
 *     "@sleep N"   wait N seconds before the next turn (the process stays up)
 *     "@restart"   close the process and resume the same session in a new one
 *
 * SNAPSHOT=1 copies the workspace to <run-dir>/snapshots/<turn> after every turn.
 * Run with: node --import <dsh>/node_modules/tsx/dist/esm/index.mjs (TSX_TSCONFIG_PATH=<dsh>/tsconfig.json),
 * which `sdk-session.sh` does. Env: PLUGIN_DIR (plugin build to install; default this checkout), PATCH ("none" = without the plugin), EXTRA_PATCH, FIXTURE, MODEL.
 */
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'

const here = path.dirname(new URL(import.meta.url).pathname)
// PLUGIN_DIR installs another build of the plugin (e.g. a baseline copy) instead of this checkout.
const plugin = path.resolve(process.env.PLUGIN_DIR ?? path.resolve(here, '../..'))
const [runArg, ...turns] = process.argv.slice(2)
const run = path.resolve(runArg)
fs.mkdirSync(path.join(run, 'turns'), { recursive: true })
fs.mkdirSync(path.join(run, 'ws'), { recursive: true })
fs.mkdirSync(path.join(run, 'oshome'), { recursive: true })
// PROVIDER picks the route; keys of the non-DeepSeek routes sit in gitignored eval/results/runs/.secrets/*.env.
//   deepseek-official  DeepSeek's own API (default)
//   qwen    qwen4-35b-a3b on Model Studio pay-as-you-go, pi-ai route of overlays/qwen.yml
//   qwentp  qwen3.8-flash on the Model Studio token plan, pi-ai route of overlays/qwentp.yml
//   ocgo    DeepSeek V4.1 Flash on OpenCode Go's Anthropic endpoint, through DSH's own deepseek-official
//           adapter (same requests as DeepSeek's API); the wire proxy drops the `dsh_*` body fields the
//           gateway rejects, renames the model and sends the session id as x-opencode-session.
const provider = process.env.PROVIDER ?? 'deepseek-official'
const PI_ROUTES = { qwen: { prefix: 'QWEN', model: 'qwen4-35b-a3b' }, qwentp: { prefix: 'QWENTP', model: 'qwen3.8-flash' } }
const piRoute = PI_ROUTES[provider]
const secrets = path.join(here, '../results/runs/.secrets')
const envFiles = [path.join(here, '../../.env')]
if (piRoute) envFiles.unshift(path.join(secrets, `${provider}.env`))
if (provider === 'ocgo') envFiles.unshift(path.join(secrets, 'ocgo.env'))
for (const file of envFiles) for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim()); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]
  // The gateway key stands in for DeepSeek's before .env is read, so DSH's adapter sends it.
  if (provider === 'ocgo' && m?.[1] === 'OCGO_API_KEY') process.env.DEEPSEEK_API_KEY = m[2]
}
const fixture = process.env.FIXTURE ?? '6'
if (fixture !== '0' && !fs.existsSync(path.join(run, 'ws/reports'))) execFileSync(process.execPath, [path.join(here, 'fixture.mjs'), path.join(run, 'ws'), fixture])
const port = 20000 + Math.floor(Math.random() * 20000)
const piBase = piRoute ? new URL(process.env[`${piRoute.prefix}_BASE_URL`]) : undefined
const upstream = piBase ? piBase.origin
  : provider === 'ocgo' ? process.env.OCGO_BASE_URL.replace(/\/openai\/v1\/?$/u, '') : undefined
const proxyEnv = provider !== 'ocgo' ? process.env : { ...process.env, WIRE_STRIP_DSH: '1', WIRE_SESSION_HEADER: 'x-opencode-session',
  WIRE_MODEL_MAP: JSON.stringify({ 'deepseek-flash': 'deepseek-v4.1-flash' }) }
const proxy = spawn(process.execPath, [path.join(here, '../../scripts/wire-proxy.mjs'), path.join(run, 'wire'), String(port), ...(upstream ? [upstream] : [])], { stdio: ['ignore', 'ignore', 'pipe'], env: proxyEnv })
await new Promise(resolve => proxy.stderr.once('data', resolve))
// The SDK launches the built dsh (apps/cli/lib/bin.js) under plain Node, which supplies peers only to
// installed bundles, so the plugin is installed into this home's `sdk` profile (as a user would)
// instead of being loaded with --patch. EXTRA_PATCH can still override its config by row id.
const patches = []
const home = path.join(run, 'home')
// Any plugin directory can be installed (third-party compressors for comparison); a marker keeps it to once per home.
if ((process.env.PATCH ?? '') !== 'none' && !fs.existsSync(path.join(home, '.plugin-installed'))) {
  const dshRoot = process.env.DSH_ROOT ?? path.resolve(here, '../../../deepseek-harness')
  execFileSync(process.execPath, [path.join(dshRoot, 'apps/cli/lib/bin.js'), 'plugin', '--profile', 'sdk', 'add', plugin],
    { env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'ignore', 'inherit'] })
  fs.writeFileSync(path.join(home, '.plugin-installed'), plugin)
}
if (piRoute) patches.push(path.join(here, `overlays/${provider}.yml`))
if (process.env.EXTRA_PATCH) patches.push(process.env.EXTRA_PATCH)
const options = {
  // The real path: when ws links to an isolated tree, the agent must not learn the run directory from its cwd.
  dshHome: home, cwd: fs.realpathSync(path.join(run, 'ws')), patches,
  provider: provider === 'ocgo' ? 'deepseek-official' : provider, model: process.env.MODEL ?? piRoute?.model ?? 'deepseek-flash',
  // HOME per run: third-party compressors keep caches and backups under ~ (~/.cache/billion-context,
  // ~/.dsh/compaction-spine); parallel runs must not share them, and the user's home stays untouched.
  env: { ...process.env, HOME: path.join(run, 'oshome'), DEEPSEEK_BASE_URL: `http://127.0.0.1:${port}/anthropic`,
    ...(piRoute ? { [`${piRoute.prefix}_PROXY_URL`]: `http://127.0.0.1:${port}${piBase.pathname}` } : {}) },
  initializeTimeoutMs: 120_000,
}
let harness = new DeepSeekHarness(options)
let sessionId = fs.existsSync(path.join(run, 'session-id')) ? fs.readFileSync(path.join(run, 'session-id'), 'utf8').trim() : undefined
let session = sessionId === undefined ? harness.session() : await harness.resumeSession(sessionId)
let n = fs.readdirSync(path.join(run, 'turns')).filter(f => f.endsWith('.json')).length
try {
  for (const turn of turns) {
    if (turn.startsWith('@sleep')) { await new Promise(r => setTimeout(r, Number(turn.split(/\s+/)[1]) * 1000)); continue }
    if (turn === '@restart') {
      await harness.close()
      harness = new DeepSeekHarness(options)
      session = await harness.resumeSession(sessionId)
      console.error('== restarted, resumed', sessionId)
      continue
    }
    n += 1
    console.error(`== turn ${n}: ${turn.slice(0, 100)}`)
    const result = await session.run(turn)
    sessionId = result.sessionId
    fs.writeFileSync(path.join(run, 'session-id'), sessionId)
    fs.writeFileSync(path.join(run, 'turns', `${n}.json`), JSON.stringify({ turn, finalResponse: result.finalResponse, finishReason: result.finishReason }, null, 1))
    console.error(`   ${result.finishReason}: ${String(result.finalResponse).slice(0, 300).replace(/\n/g, ' ')}`)
    // SNAPSHOT=1 keeps a copy of the workspace after every turn (without node_modules and .git), so a
    // verifier can score each turn's state, not only the last one.
    if (process.env.SNAPSHOT === '1') {
      const wsReal = fs.realpathSync(path.join(run, 'ws'))
      fs.cpSync(wsReal, path.join(run, 'snapshots', String(n)), { recursive: true, filter: (p) => !/[/\\](node_modules|\.git)([/\\]|$)/.test(p.slice(wsReal.length)) })
    }
  }
} finally {
  await harness.close()
  proxy.kill()
}
