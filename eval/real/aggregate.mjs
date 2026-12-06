#!/usr/bin/env node
// Average score.mjs results by arm (the run name before its last "-N") and print Markdown tables:
// tokens, peak context and quality per arm, then USD per model relative to the no-plugin arm.
//   node aggregate.mjs <scores.jsonl> [baseline-arm, default "base"]
import fs from 'node:fs'

const [file, baseArm = 'base'] = process.argv.slice(2)
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l))
const arms = new Map()
for (const r of rows) {
  const arm = r.run.replace(/-\d+$/u, '')
  if (!arms.has(arm)) arms.set(arm, [])
  arms.get(arm).push(r)
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const fmt = n => Math.round(n).toLocaleString('en-US')
const pct = (x, b) => `${x >= b ? '+' : ''}${((x / b - 1) * 100).toFixed(1)}%`

console.log('| Arm | Runs | Main requests | Aux requests | Uncached input | Cache read | Output | Hit rate | Peak context | Mean context | Folds | Quality |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const [arm, rs] of arms) {
  const aux = mean(rs.map(r => Object.entries(r.tokens).filter(([k]) => k !== 'main').reduce((s, [, t]) => s + t.requests, 0)))
  const unc = mean(rs.map(r => r.totalInput)), hit = mean(rs.map(r => r.totalCacheRead))
  console.log(`| ${arm} | ${rs.length} | ${mean(rs.map(r => r.tokens.main.requests)).toFixed(1)} | ${aux.toFixed(1)} | ${fmt(unc)} | ${fmt(hit)} | ${fmt(mean(rs.map(r => r.totalOutput)))} | ${(hit / (unc + hit) * 100).toFixed(1)}% | ${fmt(mean(rs.map(r => r.peakContext)))} | ${rs[0].meanContext === undefined ? '' : fmt(mean(rs.map(r => r.meanContext)))} | ${mean(rs.map(r => r.folded.length)).toFixed(1)} | ${rs.map(r => r.answers.checks ?? '').join(' ')} |`)
}
console.log('')

const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]))
console.log('Quality per run:\n')
for (const r of rows) console.log(`- ${r.run}: ${flat(r.answers).map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.join(',')}]` : v}`).join(', ')}`)
console.log('')

const base = arms.get(baseArm)
for (const kind of ['usdWarm', 'usdCold']) {
  const models = Object.keys(rows[0][kind])
  console.log(`${kind === 'usdWarm' ? 'USD as measured (provider cache warm throughout)' : 'USD with each turn\'s first request uncached (user away longer than the cache lives)'}:\n`)
  console.log(`| Arm | ${models.join(' | ')} |`)
  console.log(`|---|${models.map(() => '---').join('|')}|`)
  for (const [arm, rs] of arms) {
    const cells = models.map((m) => {
      const v = mean(rs.map(r => r[kind][m]))
      return arm === baseArm || base === undefined ? `$${v.toFixed(3)}` : pct(v, mean(base.map(r => r[kind][m])))
    })
    console.log(`| ${arm} | ${cells.join(' | ')} |`)
  }
  console.log('')
}
