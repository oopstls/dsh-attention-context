#!/usr/bin/env node
// Turn run-deepseek.sh episodes (<out>/<warm|cold>-<arm>/result.json) into score.mjs-shaped JSON lines,
// so aggregate.mjs can average them. Arm names follow the real-DSH runs: "base" (no plugin), "r10"/"r50"
// (plugin told the cache is cold at every turn), "r10w"/"r50w" (plugin knows it is warm).
//   node score-episode.mjs <out-dir> >> scores.jsonl
import fs from 'node:fs'
import path from 'node:path'

const out = path.resolve(process.argv[2])
const prices = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../prices.json'), 'utf8')).models
for (const dir of fs.readdirSync(out).filter(d => fs.existsSync(path.join(out, d, 'result.json'))).sort()) {
  const r = JSON.parse(fs.readFileSync(path.join(out, dir, 'result.json'), 'utf8'))
  const [cache, arm] = [dir.split('-')[0], dir.split('-').slice(1).join('-')]
  const ratio = /r(\d+)$/u.exec(arm)?.[1]
  // run-arms.sh directories are already named <arm>-<rep>; run-deepseek.sh ones are <warm|cold>-<arm>.
  const name = cache !== 'warm' && cache !== 'cold' ? dir
    : arm === 'baseline' ? `base-${cache === 'warm' ? 1 : 2}` : `r${ratio ?? 'default'}${cache === 'warm' ? 'w' : ''}-1`
  const reqs = r.reported.perRequest.map((q, i) => ({ ...q, turnStart: r.requests[i]?.turnStart === true }))
  const tokens = {}
  for (const q of reqs) {
    const k = q.purpose === 'conversation' ? 'main' : q.purpose.replace(/^(?:attention-context|context-blocks)-/u, '')
    const t = (tokens[k] ??= { requests: 0, input: 0, cacheRead: 0, output: 0 })
    t.requests += 1; t.input += q.input - q.cacheHit; t.cacheRead += q.cacheHit; t.output += q.output
  }
  const usd = cold => Object.fromEntries(prices.map(m => [m.id, Number((reqs.reduce((s, q) => {
    const hit = cold && q.turnStart ? 0 : q.cacheHit
    return s + (q.input - hit) * m.cacheWrite + hit * m.cacheRead + q.output * m.output
  }, 0) / 1e6).toFixed(5))]))
  const blocks = r.blocks?.blocks ?? []
  console.log(JSON.stringify({
    run: name, scenario: r.task,
    answers: { checks: `${r.outcome.passed}/${r.outcome.total}`, failed: Object.entries(r.outcome.checks ?? {}).filter(([, v]) => v === false).map(([k]) => k) },
    tokens,
    totalInput: reqs.reduce((s, q) => s + q.input - q.cacheHit, 0),
    totalCacheRead: reqs.reduce((s, q) => s + q.cacheHit, 0),
    totalOutput: reqs.reduce((s, q) => s + q.output, 0),
    peakContext: r.reported.peakContextTokens,
    meanContext: Math.round(reqs.filter(q => q.purpose === 'conversation').reduce((s, q) => s + q.input, 0) / Math.max(1, reqs.filter(q => q.purpose === 'conversation').length)),
    failures: r.reported.failures?.length ?? 0,
    cold: r.coldTurns === true,
    triggers: Object.fromEntries(Object.entries(blocks.reduce((m, b) => { if (b.trigger !== undefined) m[b.trigger] = (m[b.trigger] ?? 0) + 1; return m }, {}))),
    byModel: blocks.filter(b => b.by === 'model').length,
    folded: blocks.filter(b => b.trigger !== undefined).map(b => `${b.id}:${b.trigger}`),
    usdWarm: usd(false), usdCold: usd(true),
  }))
}
