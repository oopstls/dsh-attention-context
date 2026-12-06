/**
 * Parameter sweep on the simulation: vary one plugin option at a time around
 * the defaults and record tokens and cost, across the price ratios of the
 * listed providers and with a warm and a cold cache.
 *
 *   node --import eval/loader/register.mjs eval/sweep.ts <group> [out.jsonl]
 *
 * Groups: `payback`, `delay`, `idle`, `every` (1M window, where only block
 * folding acts) and `compact` (128K window, where the session outgrows the
 * context and global compaction acts).
 */
import { appendFileSync } from 'node:fs'
import { BASE_SHAPE, simulate } from './simulate.ts'
import type { Arm } from './simulate.ts'

const group = process.argv[2] ?? 'payback'
const out = process.argv[3] ?? `/tmp/cb-sim/sweep-${group}.jsonl`
const RATIOS = (process.env.SIM_RATIOS ?? '10,30,50').split(',').map(Number)

interface Case { name: string; value: unknown; config: Record<string, unknown> }
const cases = (name: string, values: unknown[]): Case[] => values.map(value => ({ name, value, config: { [name]: value } }))

const groups: Record<string, { cases: Case[]; arms: Arm[]; window: number; items: number[]; ratios: number[] }> = {
  payback: { cases: cases('maxPaybackSteps', [0, 6, 12, 24, 100_000]), arms: ['passive', 'tidy-items'], window: 1_000_000, items: [8], ratios: RATIOS },
  delay: { cases: cases('tidyDelaySteps', [1, 2, 4, 8]), arms: ['passive'], window: 1_000_000, items: [8], ratios: RATIOS },
  idle: { cases: cases('idleTidyTokens', [0, 4000, 20_000, 60_000]), arms: ['passive', 'tidy-items'], window: 1_000_000, items: [8], ratios: RATIOS },
  every: { cases: cases('tidyEveryTokens', [10_000, 25_000, 50_000, 100_000]), arms: ['passive'], window: 1_000_000, items: [8], ratios: RATIOS },
  compact: {
    cases: [0.7].flatMap(ratio => [0.05, 0.1, 0.15, 0.25, 0.4].map(keep => ({
      name: 'compactRatio/compactKeepRatio', value: `${ratio}/${keep}`, config: { compactRatio: ratio, compactKeepRatio: keep },
    }))),
    arms: ['passive'], window: 128_000, items: [8, 16], ratios: [30],
  },
}

const spec = groups[group]
if (spec === undefined) throw new Error(`unknown group ${group}`)
for (const items of spec.items) {
  for (const coldTurns of [false, true]) {
    const baseline = await simulate({ shape: { ...BASE_SHAPE, items }, arm: 'baseline', coldTurns, window: spec.window, ratio: 0, label: group })
    appendFileSync(out, `${JSON.stringify({ group, ...baseline })}\n`)
    for (const arm of spec.arms) {
      for (const ratio of spec.ratios) {
        for (const entry of spec.cases) {
          const row = await simulate({ shape: { ...BASE_SHAPE, items }, arm, coldTurns, window: spec.window, ratio, blocksConfig: entry.config, label: `${entry.name}=${String(entry.value)}`.replaceAll('/', '_') })
          appendFileSync(out, `${JSON.stringify({ group, parameter: entry.name, value: entry.value, ...row })}\n`)
        }
      }
    }
  }
}
process.exit(0)
