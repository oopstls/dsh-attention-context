#!/usr/bin/env node
/**
 * Tables from simulation output.
 *   node eval/report.mjs sweep <file.jsonl> [model-id ...]   one row per parameter value, cost relative to the baseline
 *   node eval/report.mjs sim <results.json>                  tokens by kind and cost for every listed model
 */
import { readFileSync } from 'node:fs'

const [mode, file, ...models] = process.argv.slice(2)
const pct = (value, base) => `${value >= base ? '+' : ''}${((value / base - 1) * 100).toFixed(1)}%`
// The plugin was told one price ratio per run; price each run for a model with that ratio.
const MODEL_OF = { 10: 'gemini-3.5-flash', 30: 'deepseek-v4-pro', 50: 'claude-fable-5.2' }

if (mode === 'sweep') {
  const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const baseline = new Map(rows.filter(row => row.arm === 'baseline').map(row => [`${row.items}|${row.cache}`, row]))
  console.log('| value | arm | items | cache | ratio told | priced as | input tokens | uncached | cost vs baseline | folds | global | other compactions |')
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const row of rows.filter(row => row.arm !== 'baseline')) {
    const base = baseline.get(`${row.items}|${row.cache}`)
    for (const model of models.length > 0 ? models : [MODEL_OF[row.ratio]]) {
      console.log(`| ${row.parameter}=${row.value} | ${row.arm} | ${row.items} | ${row.cache} | ${row.ratio} | ${model} | ${pct(row.inputTokens, base.inputTokens)} | ${pct(row.uncachedTokens, base.uncachedTokens)} | ${pct(row.usd[model], base.usd[model])} | ${row.folds} | ${row.globalCompactions} | ${row.otherCompactions} (baseline ${base.otherCompactions}) |`)
    }
  }
} else {
  const { rows } = JSON.parse(readFileSync(file, 'utf8'))
  const ids = Object.keys(rows[0].usd)
  const key = row => `${row.window}|${row.items}|${row.cache}`
  const baseline = new Map(rows.filter(row => row.arm === 'baseline').map(row => [key(row), row]))
  console.log('### Tokens\n')
  console.log('| window | items | cache | arm | ratio told | requests (+aux) | input | cache-read | uncached | output | hit rate | peak context | folds | global | other compactions |')
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const row of rows) {
    console.log(`| ${row.window >= 1e6 ? '1M' : row.window / 1000 + 'K'} | ${row.items} | ${row.cache} | ${row.arm} | ${row.ratio ?? '–'} | ${row.requests - row.auxiliary} (+${row.auxiliary}) | ${row.inputTokens} | ${row.cachedTokens} | ${row.uncachedTokens} | ${row.outputTokens} | ${(row.cacheHitRate * 100).toFixed(1)}% | ${row.peakContext} | ${row.folds} | ${row.globalCompactions} | ${row.otherCompactions} |`)
  }
  console.log('\n### Cost relative to the baseline, by model (each model priced on the run whose ratio is nearest its own)\n')
  const nearest = { 'deepseek-v4-pro': 30, 'deepseek-v4.1-flash': 50, 'claude-fable-5.2': 50, 'claude-opus-5.5': 30, 'claude-sonnet-5.5': 30, 'gpt-6-astra': 10, 'gpt-6.1-sol': 30, 'gemini-3.1-pro-preview': 10, 'gemini-3.5-flash': 10 }
  console.log(`| window | items | cache | arm | ${ids.join(' | ')} |`)
  console.log(`|---|---|---|---|${ids.map(() => '---').join('|')}|`)
  for (const base of baseline.values()) {
    console.log(`| ${base.window >= 1e6 ? '1M' : base.window / 1000 + 'K'} | ${base.items} | ${base.cache} | baseline (USD) | ${ids.map(id => `$${base.usd[id].toFixed(3)}`).join(' | ')} |`)
    for (const arm of ['passive', 'tidy-items', 'active', 'items']) {
      const runs = rows.filter(row => row.arm === arm && key(row) === key(base))
      if (runs.length === 0) continue
      console.log(`| | | | ${arm} | ${ids.map((id) => { const run = runs.find(row => row.ratio === nearest[id]) ?? runs[0]; return pct(run.usd[id], base.usd[id]) }).join(' | ')} |`)
    }
  }
}
