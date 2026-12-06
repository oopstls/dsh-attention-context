#!/usr/bin/env node
// Summarise a run-arms.sh sweep: one row per arm, averaged over reps. A plugin arm whose name ends in
// "c" (or "c@variant") was told the cache is cold at every turn and is priced cold; any other arm is
// priced warm. Each is compared with the baseline arm priced the same way; ± is one standard deviation
// across reps, as a share of the baseline.
//   node sweep-summary.mjs <scores.jsonl> [models]
import fs from 'node:fs'

const [file, modelArg] = process.argv.slice(2)
const models = (modelArg ?? 'deepseek-v4.1-flash,claude-sonnet-5.5,gpt-6-astra,gemini-3.5-flash').split(',')
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
const arms = new Map()
for (const r of rows) {
  const arm = r.run.replace(/-\d+$/u, '')
  if (!arms.has(arm)) arms.set(arm, [])
  arms.get(arm).push(r)
}
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))) }
const k = n => `${(n / 1000).toFixed(1)}K`
const isCold = arm => arms.get(arm)?.[0]?.cold === true
const base = arms.get('base') ?? []
const pct = (x, b) => `${x >= b ? '+' : ''}${((x / b - 1) * 100).toFixed(0)}%`
console.log(`| Arm | Pricing | Runs | Quality | Main req | Tidy req | Peak ctx | Mean ctx | Output | ${models.join(' | ')} |`)
console.log(`|---|---|---|---|---|---|---|---|---|${models.map(() => '---').join('|')}|`)
const line = (arm, rs, kind) => {
  const cells = models.map((m) => {
    const v = mean(rs.map(r => r[kind][m]))
    const b = mean(base.map(r => r[kind][m]))
    return arm === 'base' ? `$${v.toFixed(4)} (±${(sd(rs.map(r => r[kind][m])) / v * 100).toFixed(0)})` : `${pct(v, b)} (±${(sd(rs.map(r => r[kind][m])) / b * 100).toFixed(0)})`
  })
  const tidy = mean(rs.map(r => Object.entries(r.tokens).filter(([n]) => n !== 'main').reduce((s, [, t]) => s + t.requests, 0)))
  console.log(`| ${arm} | ${kind === 'usdCold' ? 'cold' : 'warm'} | ${rs.length} | ${rs.map(r => r.answers.checks).join(' ')} | ${mean(rs.map(r => r.tokens.main.requests)).toFixed(0)} | ${tidy.toFixed(1)} | ${k(mean(rs.map(r => r.peakContext)))} | ${k(mean(rs.map(r => r.meanContext)))} | ${k(mean(rs.map(r => r.totalOutput)))} | ${cells.join(' | ')} |`)
}
if (base.length > 0) { line('base', base, 'usdWarm'); line('base', base, 'usdCold') }
for (const [arm, rs] of arms) if (arm !== 'base') line(arm, rs, isCold(arm) ? 'usdCold' : 'usdWarm')
console.log('\nQuality failures per run:')
for (const r of rows) if (r.answers.failed.length > 0) console.log(`- ${r.run}: ${r.answers.failed.join(', ')}`)
