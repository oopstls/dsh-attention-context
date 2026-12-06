#!/usr/bin/env node
// Summarize sweep output: node eval/sweep-report.mjs <sweep-*.jsonl>...
// Each cell is the plugin's cost relative to the baseline of the same session (negative = cheaper),
// priced with a model whose re-send/cache-read ratio matches the one the plugin was told.
import { readFileSync } from 'node:fs'

const MODEL = { 10: 'gemini-3.5-flash', 30: 'deepseek-v4-pro', 50: 'claude-fable-5.2' }
for (const file of process.argv.slice(2)) {
  const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const baseline = new Map(rows.filter(row => row.arm === 'baseline').map(row => [`${row.items}|${row.cache}`, row]))
  const runs = rows.filter(row => row.arm !== 'baseline')
  const columns = [...new Set(runs.map(row => `${row.arm} r${row.ratio} ${row.cache === 'warm' ? 'warm' : 'cold'} ${row.items}it`))]
  const values = [...new Set(runs.map(row => String(row.value)))]
  console.log(`\n### ${runs[0]?.parameter} (${file.split('/').at(-1)})\n`)
  console.log(`| value | ${columns.join(' | ')} |\n|---|${columns.map(() => '---').join('|')}|`)
  for (const value of values) {
    const cells = columns.map((column) => {
      const row = runs.find(candidate => String(candidate.value) === value && `${candidate.arm} r${candidate.ratio} ${candidate.cache === 'warm' ? 'warm' : 'cold'} ${candidate.items}it` === column)
      if (row === undefined) return ''
      const base = baseline.get(`${row.items}|${row.cache}`)
      const model = MODEL[row.ratio] ?? 'deepseek-v4-pro'
      const delta = (row.usd[model] / base.usd[model] - 1) * 100
      const extra = row.globalCompactions + row.otherCompactions > 0 ? ` (${row.globalCompactions}g/${row.otherCompactions}o, peak ${Math.round(row.peakContext / 1000)}K)` : ''
      return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%${extra}`
    })
    console.log(`| ${value} | ${cells.join(' | ')} |`)
  }
}
