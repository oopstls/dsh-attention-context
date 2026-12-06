#!/usr/bin/env node
// Print a comparison of finished episodes: node compare.mjs <episode-dir>...
// Tokens first (uncached input, cache-read input, output), then their price for every model in prices.json.
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const results = process.argv.slice(2).map(dir => ({ dir, result: JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) }))
const table = (rows) => {
  const keys = Object.keys(rows[0] ?? {})
  console.log(`| ${keys.join(' | ')} |\n|${keys.map(() => '---').join('|')}|`)
  for (const row of rows) console.log(`| ${keys.map(key => row[key]).join(' | ')} |`)
  console.log('')
}
table(results.map(({ dir, result }) => {
  const usage = result.reported ?? result.usage
  const blocks = result.blocks?.blocks ?? []
  return {
    run: basename(dir),
    checks: `${result.outcome.passed ?? '?'}/${result.outcome.total ?? '?'}`,
    requests: usage.requests,
    'uncached in': usage.uncachedTokens,
    'cache-read in': usage.cachedTokens,
    'hit rate': usage.cacheHitRate,
    output: usage.outputTokens,
    'peak ctx': usage.peakContextTokens,
    'final ctx': usage.finalContextTokens,
    folded: blocks.filter(block => block.trigger !== undefined).length,
    kept: blocks.filter(block => block.importance !== undefined).length,
    recalls: blocks.reduce((sum, block) => sum + block.recalls, 0),
    tokens: result.reported ? 'provider-reported' : 'estimated',
  }
}))
console.log('USD for the same token counts under each model\'s prices:\n')
table(results.map(({ dir, result }) => ({ run: basename(dir), ...(result.reported ?? result.usage).usd })))
for (const { dir, result } of results) {
  const failed = Object.entries(result.outcome.checks ?? {}).filter(([, value]) => value === false).map(([key]) => key)
  if (failed.length > 0) console.log(`${basename(dir)} failed checks: ${failed.join(', ')}`)
}
