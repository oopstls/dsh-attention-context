#!/usr/bin/env node
// Score one quality.sh run from what the model actually received and answered.
//   node score.mjs <run-dir> [--json]
// Reads <run-dir>/wire (requests, responses, usage), the session log under <run-dir>/home,
// <run-dir>/turns (final answers), <run-dir>/ws (files the agent wrote, .facts.json).
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const [runArg, flag] = process.argv.slice(2)
const run = path.resolve(runArg)
const wire = path.join(run, 'wire')
const scenario = fs.existsSync(path.join(run, 'scenario')) ? fs.readFileSync(path.join(run, 'scenario'), 'utf8').trim() : '?'
// fixture.mjs writes the answer key next to the workspace (older runs: inside it).
const factsFile = [path.join(run, 'facts.json'), path.join(run, 'ws', '.facts.json')].find(f => fs.existsSync(f))
const facts = factsFile === undefined ? [] : JSON.parse(fs.readFileSync(factsFile, 'utf8'))

const blocksOf = m => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }])
const textOf = c => (typeof c === 'string' ? c : c.type === 'text' ? c.text : c.type === 'tool_use' ? `→ ${c.name}(${JSON.stringify(c.input)})`
  : c.type === 'tool_result' ? (Array.isArray(c.content) ? c.content.map(textOf).join('\n') : String(c.content ?? '')) : '')
function kind(body) {
  const last = body.messages?.at(-1)
  const t = last ? blocksOf(last).map(textOf).join('') : ''
  // attention-context (and its predecessor context-blocks) auxiliary calls.
  if (t.includes('acting as the attention-context tidier') || t.includes('acting as the context tidier')) return 'tidy'
  if (t.includes('acting as the attention-context compactor') || t.includes('acting as the context compactor')) return 'compact'
  // DSH's own compaction-basic summary call (the full-prefix compaction arm).
  if (t.includes('acting as a compaction engine')) return 'compact-host'
  if (!body.tools?.length) return 'aux'
  return 'main'
}
/** Tool calls and assistant text blocks of one streamed response. */
function parseSse(sse) {
  const calls = new Map()
  const texts = new Map()
  for (const line of sse.split('\n')) {
    if (!line.startsWith('data:')) continue
    let ev
    try { ev = JSON.parse(line.slice(5)) } catch { continue }
    if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') calls.set(ev.index, { name: ev.content_block.name, json: '' })
    if (ev.type === 'content_block_start' && ev.content_block?.type === 'text') texts.set(ev.index, ev.content_block.text ?? '')
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'input_json_delta' && calls.has(ev.index)) calls.get(ev.index).json += ev.delta.partial_json
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && texts.has(ev.index)) texts.set(ev.index, texts.get(ev.index) + (ev.delta.text ?? ''))
  }
  return {
    calls: [...calls.values()].map(c => { let input = {}; try { input = JSON.parse(c.json || '{}') } catch {} return { name: c.name, input } }),
    text: [...texts.values()].join('\n').trim(),
  }
}

const prices = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../prices.json'), 'utf8')).models
const turnPrompts = fs.readdirSync(path.join(run, 'turns')).filter(f => f.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b))
  .map(f => JSON.parse(fs.readFileSync(path.join(run, 'turns', f), 'utf8')).turn)
const files = fs.readdirSync(wire).filter(f => f.endsWith('.request.json')).sort()
const tokens = {}
const calls = []
const turnTexts = new Map()
let lastMain
// The first request's prefix (system prompt, tools) is uncached whenever its text is new to the provider,
// which says nothing about the plugin's own cost; reported apart so variants compare fairly.
let firstMainInput
// Main requests: peak context, and which human turn each belongs to (a turn starts with the request
// whose last message is that turn's prompt).
let turn = 0, peakContext = 0
const mainInputs = []
const priced = []
// Per human turn: requests and tokens of every kind (auxiliary calls between turns count to the turn
// before them), and the main context size at the turn's last request.
const perTurn = []
// Requests in the order they were made: index.jsonl is append-only. Before the wire-proxy fix, a proxy
// restarted on an existing log (a resumed run) could reuse request numbers, so a request file may hold a
// later request than the first index line with its number; such earlier requests keep their usage from
// the index but have no body (kind from their tool list; no turn start, text or tool calls).
const order = fs.readFileSync(path.join(wire, 'index.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.n !== undefined && !r.error)
const lastAt = new Map(order.map((r, i) => [r.n, i]))
const fileSet = new Set(files.map(f => f.slice(0, -'.request.json'.length)))
const lostBodies = order.filter((r, i) => lastAt.get(r.n) !== i).length
for (const [i, entry] of order.entries()) {
  const n = entry.n
  const own = lastAt.get(n) === i && fileSet.has(n)
  const body = own ? JSON.parse(fs.readFileSync(path.join(wire, `${n}.request.json`), 'utf8')).body : { messages: [], tools: (entry.tools ?? []).map(name => ({ name })) }
  // (a lost tidy call carries the main tool list and counts as main; DSH's compaction call has its header)
  const k = !own && entry.compact ? 'compact-host' : kind(body)
  const u = entry.usage ?? {}
  const t = (tokens[k] ??= { requests: 0, input: 0, cacheRead: 0, output: 0 })
  t.requests += 1; t.input += u.input_tokens ?? 0; t.cacheRead += u.cache_read_input_tokens ?? 0; t.output += u.output_tokens ?? 0
  const lastText = body.messages?.at(-1)?.role === 'user' ? blocksOf(body.messages.at(-1)).map(textOf).join('') : ''
  // (any later turn's prompt counts: a turn's first request may be one of the lost bodies above)
  const next = k === 'main' && lastText ? turnPrompts.findIndex((p, j) => j >= turn && lastText.includes(p)) : -1
  const turnStart = next >= 0
  if (turnStart) turn = next + 1
  const pt = (perTurn[Math.max(0, turn - 1)] ??= { turn: Math.max(1, turn), main: 0, aux: 0, input: 0, cacheRead: 0, output: 0, auxInput: 0, auxCacheRead: 0, auxOutput: 0, peakContext: 0, endContext: 0 })
  if (k === 'main') pt.main += 1; else pt.aux += 1
  pt.input += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); pt.cacheRead += u.cache_read_input_tokens ?? 0; pt.output += u.output_tokens ?? 0
  if (k !== 'main') { pt.auxInput += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); pt.auxCacheRead += u.cache_read_input_tokens ?? 0; pt.auxOutput += u.output_tokens ?? 0 }
  if (k === 'main') { const ctx = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); pt.peakContext = Math.max(pt.peakContext, ctx); if (ctx > 0) pt.endContext = ctx }
  priced.push({ input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0, turnStart })
  if (k === 'main') {
    peakContext = Math.max(peakContext, (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0))
    mainInputs.push((u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0))
    firstMainInput ??= u.input_tokens ?? 0
    if (own) lastMain = body
    const sse = path.join(wire, `${n}.response.sse`)
    if (own && fs.existsSync(sse)) {
      const parsed = parseSse(fs.readFileSync(sse, 'utf8'))
      calls.push(...parsed.calls.map(c => ({ ...c, n, turn })))
      const parts = []
      if (parsed.text) parts.push(parsed.text)
      // Capture `present` tool payloads so a short post-present final reply never causes a false negative.
      for (const c of parsed.calls) {
        if (c.name === 'present') {
          const presented = [c.input.text, c.input.content, c.input.markdown, c.input.body].filter(v => typeof v === 'string' && v.trim()).join('\n')
          if (presented) parts.push(presented)
        }
      }
      if (parts.length > 0 && turn > 0) {
        const list = turnTexts.get(turn) ?? []
        list.push(parts.join('\n'))
        turnTexts.set(turn, list)
      }
    }
  }
}

// A turn whose first request was a lost body has its requests counted under the turn before it.
for (let i = 0; i < turn; i += 1) perTurn[i] ??= { turn: i + 1, main: 0, aux: 0, input: 0, cacheRead: 0, output: 0, auxInput: 0, auxCacheRead: 0, auxOutput: 0, peakContext: 0, endContext: 0, countedInTurnBefore: true }

// USD under every model in prices.json. "cold" also charges each turn's first request in full, as when
// the user was away longer than the cache lives (DeepSeek's own cache stayed warm in these runs).
const usd = (cold) => Object.fromEntries(prices.map(m => [m.id, Number((priced.reduce((s, r) => {
  const miss = r.input + (cold && r.turnStart ? r.cacheRead : 0), hit = cold && r.turnStart ? 0 : r.cacheRead
  return s + miss * m.cacheWrite + hit * m.cacheRead + r.output * m.output
}, 0) / 1e6).toFixed(5))]))

// Tool use.
const byName = {}
for (const c of calls) byName[c.name] = (byName[c.name] ?? 0) + 1
const reportReads = {}
for (const c of calls) {
  const s = JSON.stringify(c.input)
  for (const fact of facts) if (s.includes(`${fact.city.toLowerCase()}.md`) && ['read', 'bash', 'grep'].includes(c.name)) reportReads[fact.city] = (reportReads[fact.city] ?? 0) + 1
}
const rereads = Object.values(reportReads).reduce((s, v) => s + Math.max(0, v - 1), 0)
// Workspace file reads (the read tool, or cat/sed/head/tail in bash) and how many of them read a file
// that had been read before in the session: what folding costs when the model needs an original again.
const readPaths = (c) => {
  if (c.name === 'read' && typeof c.input?.file_path === 'string') return [c.input.file_path.replace(/^.*\/r\/ws\//u, '')]
  if (c.name !== 'bash' || typeof c.input?.command !== 'string') return []
  return [...c.input.command.matchAll(/\b(?:cat|head|tail|sed\s+-n\s+'[^']*'|less|nl)\s+((?:[\w./-]+\.(?:js|mjs|md|json|log|html)\s*)+)/gu)]
    .flatMap(m => m[1].trim().split(/\s+/u))
}
const seenFiles = new Set()
let fileReads = 0, fileRereads = 0
for (const c of calls) for (const p of readPaths(c)) { fileReads += 1; if (seenFiles.has(p)) fileRereads += 1; seenFiles.add(p) }
const blockItems = calls.filter(c => c.name === 'context_block').flatMap(c => c.input.items ?? [])

// Plugin records.
const logFile = execFileSync('bash', ['-c', `ls ${JSON.stringify(run)}/home/sessions/*/*/session.v4.jsonl.zstd | head -1`]).toString().trim()
const records = execFileSync('zstd', ['-dc', logFile], { maxBuffer: 1 << 30 }).toString().split('\n').filter(Boolean).map(l => JSON.parse(l))
  .filter(e => /^plugin:(attention-context|context-blocks)\//.test(String(e.type)))
const rec = type => records.filter(e => e.type === `plugin:attention-context/${type}` || e.type === `plugin:context-blocks/${type}`).map(e => e.data)
const blocks = rec('block').filter(b => b.auto !== 'recall')
const folded = rec('folded')
const decides = rec('decide')

// What the final context still carries.
const factStrings = f => [f.code, f.budget, f.engineer, `week ${f.week}`]
const finalText = (lastMain?.messages ?? []).map(m => blocksOf(m).map(textOf).join('\n')).join('\n')
const placeholders = [...finalText.matchAll(/\[(?:Folded|Compacted) block B\d+[^\n]*\n[\s\S]*?(?:Original kept in the session log|Exact original text|Covers blocks|context_recall)[^\n]*/gu)].map(m => m[0])
// Over all placeholders together: a later block may name cities whose facts an earlier one holds.
let mentioned = 0, kept = 0
for (const p of [placeholders.join('\n')].filter(Boolean)) {
  for (const f of facts) {
    if (!p.toLowerCase().includes(f.city.toLowerCase())) continue
    // A deadline counts when written as week/wk N, or as a bare N in the city's table row or line.
    const near = [...p.matchAll(new RegExp(`${f.city}[^\\n;]{0,120}`, 'giu'))].map(m => m[0]).join(' ')
    const found = factStrings(f).filter(s => p.includes(s) || (s.startsWith('week') && (p.includes(`wk ${f.week}`) || new RegExp(`\\b${f.week}\\b`).test(near)))).length
    // Only sites whose data the placeholders carry at all count: a site merely named (say, as still unread) does not.
    // Engineers repeat across sites (k % 8), so a site is detected by its own permit or budget.
    if (![f.code, f.budget].some(x => p.includes(x))) continue
    mentioned += 4
    kept += found
  }
}
const coverage = facts.flatMap(factStrings).filter(s => finalText.includes(s)).length / (facts.length * 4)

// Answers. Combine each turn's finalResponse with any earlier text / `present` output from the same
// turn when finalResponse alone does not already contain it (fixes `present`-tool false negatives).
const finals = fs.readdirSync(path.join(run, 'turns')).filter(f => /\.jsonl?$/u.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f, idx) => {
  // sdk-session.mjs writes N.json; session.sh writes N.jsonl.
  let finalResp = ''
  if (f.endsWith('.json')) finalResp = String(JSON.parse(fs.readFileSync(path.join(run, 'turns', f), 'utf8')).finalResponse ?? '')
  else {
    const line = fs.readFileSync(path.join(run, 'turns', f), 'utf8').split('\n').find(l => l.includes('"type":"final"'))
    finalResp = line === undefined ? '' : JSON.parse(line).text ?? ''
  }
  const extra = (turnTexts.get(idx + 1) ?? []).filter(t => t && !finalResp.includes(t))
  return extra.length === 0 ? finalResp : [finalResp, ...extra].filter(Boolean).join('\n\n')
})
const read = f => (fs.existsSync(path.join(run, 'ws', f)) ? fs.readFileSync(path.join(run, 'ws', f), 'utf8') : '')
const answers = {}
if (scenario === 'Q1') {
  const table = read('table.md')
  answers.table = `${facts.flatMap(f => [f.code, f.budget, f.engineer].map(s => table.includes(s)).concat([new RegExp(`\\b${f.week}\\b`).test(table)])).filter(Boolean).length}/${facts.length * 4}`
  const email = read('email.md')
  answers.email = email.includes('ARD-4100') && /12/.test(email) && email.includes('Okafor')
  answers.quote = finals[2]?.includes('Risk: the Brisk works must finish before week 13 because the river crossing closes after that.') ?? false
}
if (scenario === 'Q2') {
  const last = finals[2] ?? ''
  const rows = facts.map(f => [f.code, `${f.budget}M`, f.engineer, `wk ${f.week}`].filter(s => last.includes(s)).length)
  answers.table = `${rows.reduce((a, b) => a + b, 0)}/${facts.length * 4}`
  answers.rawBudgets = facts.filter(f => new RegExp(`${f.budget.replace('.', '\\.')}(?!M)\\s*(million)?`).test(last) && !last.includes(`${f.budget}M`)).length
  answers.compacted = folded.some(f => f.trigger === 'global')
}
if (scenario === 'L1') {
  const table = read('sites.md')
  answers.table = `${facts.flatMap(f => [f.code, f.budget, f.engineer].map(x => table.includes(x)).concat([new RegExp(`\\b${f.week}\\b`).test(table)])).filter(Boolean).length}/${facts.length * 4}`
  const memo = read('memo.md')
  answers.memoSites = facts.filter(f => memo.includes(f.city)).length
  answers.memoEngineers = facts.filter(f => memo.includes(f.engineer)).length
  const lastPara = memo.trim().split(/\n\s*\n/u).at(-1) ?? ''
  answers.memoTop3 = ['Jarrow', 'Islay', 'Hollin'].every(c => lastPara.includes(c))
  answers.total = (finals[3] ?? '').includes('27.75')
  const h = finals[5] ?? ''
  answers.handover = {
    calder: h.includes('CAL-4174'), glenna: h.includes('P. Novak'), total: h.includes('27.75'), islay: /\b20\b/u.test(h),
    dunmoreRisk: h.includes('Risk: the Dunmore works must finish before week 15 because the river crossing closes after that.'),
  }
  answers.handoverTools = calls.filter(c => c.turn === 6).map(c => c.name)
}
if (scenario === 'Q3') {
  const last = finals[2] ?? ''
  answers.diff = last.includes('1.20') && last.includes('1.25')
  const arden = blocks.find(b => b.from === 1 || /arden/i.test(b.title ?? ''))
  answers.ardenBlock = arden === undefined ? 'none' : `${arden.by}:${decides.findLast(d => d.blockId === arden.blockId)?.decision ?? arden.decision ?? 'undecided'}${folded.some(f => f.blockId === arden.blockId) ? '+folded' : ''}`
}

if (scenario.startsWith('X:')) {
  fs.writeFileSync(path.join(run, 'answers.json'), JSON.stringify(finals))
  // Long tasks with per-turn workspace snapshots (SNAPSHOT=1): score every turn's state against what
  // should hold at that turn (cached in turn-checks.json, as it takes a while).
  const snaps = path.join(run, 'snapshots')
  const perTurnVerifier = { 'X:voxel': ['verify_voxel.mjs'], 'X:fps': ['verify_fps.mjs', '--browser'], 'X:voxel3d': ['verify_voxel3d.mjs'] }[scenario]
  // the 3D voxel verifier takes minutes per snapshot: score every third turn and the last (TURN_STRIDE)
  const stride = Number(process.env.TURN_STRIDE ?? (scenario === 'X:voxel3d' ? 3 : 1))
  if (perTurnVerifier !== undefined && fs.existsSync(snaps)) {
    const cache = path.join(run, 'turn-checks.json')
    const byTurn = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : {}
    const turns = fs.readdirSync(snaps).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
    for (const k of turns.filter(k => k % stride === 0 || k === turns.at(-1))) {
      if (byTurn[k] !== undefined) continue  // (voxel3d: perf: false marks a turn cached without the perf group; add it with voxel3d_turnchecks.mjs --perf)
      const [script, ...extra] = perTurnVerifier
      const out = JSON.parse(execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), '../tasks', script), path.join(snaps, String(k)), '--turn', String(k), '--json', ...extra], { maxBuffer: 1 << 26, timeout: 1_800_000 }).toString().trim().split('\n').at(-1))
      byTurn[k] = { passed: out.passed, total: out.total, ids: Object.keys(out.checks), failed: Object.keys(out.checks).filter(c => !out.checks[c]) }
      fs.writeFileSync(cache, JSON.stringify(byTurn, null, 1))
    }
    fs.writeFileSync(cache, JSON.stringify(byTurn, null, 1))
    answers.perTurn = Object.fromEntries(Object.entries(byTurn).map(([k, v]) => [k, `${v.passed}/${v.total}`]))
    // A check that passed at some turn and fails at a later one (same expectations) is a regression.
    const seen = new Map()
    const regressions = new Set()
    for (const [k, v] of Object.entries(byTurn).sort((a, b) => a[0] - b[0])) {
      const failed = new Set(v.failed)
      for (const [id, passedAt] of seen) if (failed.has(id) && passedAt < Number(k)) regressions.add(id)
      for (const id of v.ids ?? []) if (!failed.has(id) && !seen.has(id)) seen.set(id, Number(k))
    }
    answers.regressions = [...regressions]
  }
  fs.writeFileSync(path.join(run, 'final.txt'), finals.at(-1) ?? '')
  // REUSE_CHECKS=1 keeps the final checks of the existing score.json (when only the token accounting changed;
  // write the new score.json elsewhere first, as a shell redirect empties it before this runs).
  const prev = process.env.REUSE_CHECKS && fs.existsSync(path.join(run, 'score.json')) ? JSON.parse(fs.readFileSync(path.join(run, 'score.json'), 'utf8')).answers : undefined
  if (prev?.checks !== undefined) {
    answers.checks = prev.checks
    answers.failed = prev.failed
  } else {
    const out = JSON.parse(execFileSync('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), '../tasks/verify.py'), scenario.slice(2), path.join(run, 'ws'), path.join(run, 'final.txt')]).toString())
    answers.checks = `${out.passed}/${out.total}`
    answers.failed = Object.entries(out.checks).filter(([, v]) => v === false).map(([key]) => key)
  }
  if (scenario === 'X:voxel3d') {
    // Fixed views, a recorded play session and an exploration bot on the final build (eval/real/showcase_voxel3d.mjs).
    const dir = path.join(run, 'showcase')
    if (!fs.existsSync(path.join(dir, 'showcase.json'))) {
      try { execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'showcase_voxel3d.mjs'), path.join(run, 'ws'), dir], { stdio: 'ignore', timeout: 900_000 }) } catch { /* recorded below as missing */ }
    }
    const sc = fs.existsSync(path.join(dir, 'showcase.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'showcase.json'), 'utf8')) : null
    answers.showcase = sc === null ? 'missing' : {
      viewErrors: Object.entries(sc.views).filter(([k, v]) => !k.startsWith('_') && v.error).map(([k]) => k),
      play: sc.play?.error ?? `${sc.play?.fps} fps`, explore: sc.explore?.error ?? sc.explore,
    }
  }
  if (scenario === 'X:fps') {
    // Fixed views and a recorded play session of the final build (eval/real/showcase.mjs).
    const dir = path.join(run, 'showcase')
    if (!fs.existsSync(path.join(dir, 'showcase.json'))) {
      try { execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'showcase.mjs'), path.join(run, 'ws'), dir], { stdio: 'ignore', timeout: 300_000 }) } catch { /* recorded below as missing */ }
    }
    const sc = fs.existsSync(path.join(dir, 'showcase.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'showcase.json'), 'utf8')) : null
    answers.showcase = sc === null ? 'missing' : {
      play: sc.play?.summary ?? sc.play?.error ?? null, fps: sc.play?.fps ?? null, pageErrors: sc.play?.pageErrors?.length ?? null,
      suspiciousViews: Object.entries(sc.views).filter(([, v]) => v.error || v.black > 0 || (v.centreSky ?? 0) > 0.5).map(([k]) => k),
    }
  }
}

if (scenario === 'M1') {
  // The episode verifier reads answers.json next to final.txt.
  fs.writeFileSync(path.join(run, 'answers.json'), JSON.stringify(finals))
  fs.writeFileSync(path.join(run, 'final.txt'), finals.at(-1) ?? '')
  const out = JSON.parse(execFileSync('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), '../tasks/verify.py'), 'marathon', path.join(run, 'ws'), path.join(run, 'final.txt')]).toString())
  answers.checks = `${out.passed}/${out.total}`
  answers.failed = Object.entries(out.checks).filter(([, v]) => v === false).map(([key]) => key)
}

const recallCalls = calls.filter(c => c.name === 'context_recall')
const recallStats = {
  total: recallCalls.length,
  withQuery: recallCalls.filter(c => typeof c.input?.query === 'string' && c.input.query.trim().length > 0).length,
  withRange: recallCalls.filter(c => c.input?.from !== undefined || c.input?.to !== undefined).length,
  fullDumps: recallCalls.filter(c => !(typeof c.input?.query === 'string' && c.input.query.trim().length > 0) && c.input?.from === undefined && c.input?.to === undefined).length,
}
const tidyStarted = rec('tidy')
const tidyResults = rec('tidy-result')
const tidyStats = {
  started: tidyStarted.length,
  answered: tidyResults.filter(r => !r.error).length,
  failed: tidyResults.filter(r => Boolean(r.error)).length,
  proposals: tidyResults.reduce((s, r) => s + (r.proposals?.length ?? 0), 0),
}
const foldedIds = new Set(folded.map(f => f.blockId))
const finalDecision = b => decides.findLast(d => d.blockId === b.blockId)?.decision ?? b.decision
const blockStats = {
  total: blocks.length,
  folded: foldedIds.size,
  unfoldedAtEnd: blocks.filter(b => !foldedIds.has(b.blockId) && finalDecision(b) === 'unfolded').length,
  byTrigger: folded.reduce((m, f) => ({ ...m, [f.trigger]: (m[f.trigger] ?? 0) + 1 }), {}),
  globalCompactions: folded.filter(f => f.trigger === 'global' || f.trigger === 'overflow').length,
  shadowedTokens: folded.reduce((s, f) => s + (f.shadowedTokens ?? 0), 0),
  placeholderTokens: folded.reduce((s, f) => s + (f.placeholderTokens ?? 0), 0),
}
const hostCompactions = tokens['compact-host']?.requests ?? 0
const totalInput = Object.values(tokens).reduce((s, t) => s + t.input, 0)
const totalCacheRead = Object.values(tokens).reduce((s, t) => s + t.cacheRead, 0)

const result = {
  run: path.basename(run), scenario, answers,
  tokens,
  totalInput,
  firstMainInput,
  totalCacheRead,
  cacheHitRate: totalInput + totalCacheRead === 0 ? 0 : Number((totalCacheRead / (totalInput + totalCacheRead)).toFixed(3)),
  totalOutput: Object.values(tokens).reduce((s, t) => s + t.output, 0),
  peakContext,
  hostCompactions,
  // requests whose body was overwritten by a restarted wire proxy (usage kept from index.jsonl)
  lostBodies,
  perTurn,
  meanContext: Math.round(mainInputs.reduce((a, b) => a + b, 0) / Math.max(1, mainInputs.length)),
  usdWarm: usd(false),
  usdCold: usd(true),
  tools: byName, rereads, fileReads, fileRereads,
  recallStats,
  tidyStats,
  blockStats,
  modelBlockItems: blockItems.map(i => `${i.block ?? `${i.from}-${i.to}`}:${i.decision}`),
  blocks: blocks.map(b => `${b.blockId}[${b.by}] ${b.from}-${b.to} ${b.decision ?? 'cand'}`),
  vetoes: decides.filter(d => d.by === 'model' && d.decision === 'keep').length,
  folded: folded.map(f => `${f.blockId}:${f.trigger}`),
  tidyProposals: tidyStats.proposals,
  placeholderFacts: mentioned === 0 ? null : `${kept}/${mentioned}`,
  finalContextCoverage: Number(coverage.toFixed(2)),
}
if (flag === '--json') console.log(JSON.stringify(result))
else console.log(JSON.stringify(result, null, 1))
