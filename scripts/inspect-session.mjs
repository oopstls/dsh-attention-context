#!/usr/bin/env node
/**
 * Developer & user CLI inspector for any DSH session log (`.jsonl` or `.jsonl.zstd`)
 * or evaluation run directory. Replays the exact `applyEvent` projection and prints
 * block state, token savings, cache telemetry, tidy lifecycle, and event timeline.
 *
 * Usage:
 *   npm run inspect -- <path-to-session.jsonl[.zstd] | run-dir> [--block B1] [--timeline] [--json]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import '../eval/loader/register.mjs'

const [{ applyEvent, initialState }, { activityLine, changeLines, stepSpan }] = await Promise.all([
  import('../src/projection.ts'),
  import('../src/render.ts'),
])

function resolveLogFile(target) {
  const abs = resolve(target)
  if (!existsSync(abs)) throw new Error(`path not found: ${abs}`)
  if (statSync(abs).isFile()) return abs
  // Walk a run directory or DSH_HOME looking for session.v4.jsonl(.zstd).
  const queue = [abs]
  while (queue.length > 0) {
    const dir = queue.shift()
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) queue.push(full)
      else if (/^session\.v\d+\.jsonl(?:\.zstd)?$/u.test(entry.name)) return full
    }
  }
  throw new Error(`no session.v*.jsonl(.zstd) file found under ${abs}`)
}

function readLogLines(filePath) {
  const raw = filePath.endsWith('.zstd')
    ? execFileSync('zstd', ['-dc', filePath], { maxBuffer: 1 << 28 }).toString('utf8')
    : readFileSync(filePath, 'utf8')
  return raw.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

function fmtK(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(Math.round(n))
}

const args = process.argv.slice(2)
const flags = new Set(args.filter(a => a.startsWith('--')))
let blockFilter
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--block' && args[i + 1]) blockFilter = args[i + 1].toUpperCase()
}
const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--block')
if (!target) {
  console.error('Usage: npm run inspect -- <session.jsonl[.zstd] | run-dir> [--block B1] [--timeline] [--json]')
  process.exit(2)
}

const logFile = resolveLogFile(target)
const events = readLogLines(logFile)
const first = events[0]
const header = first && typeof first === 'object' && !('seq' in first) ? first : undefined
const seedLen = header && typeof header.seedLength === 'number' ? header.seedLength
  : header && typeof header.inheritedEventCount === 'number' ? header.inheritedEventCount : 0
let state = initialState(header, seedLen)
const timeline = []
let tidyCalls = 0
let tidyErrors = 0

for (const event of events) {
  state = applyEvent(state, event)
  const type = String(event.type)
  if (type.startsWith('plugin:attention-context/')) {
    const short = type.slice('plugin:attention-context/'.length)
    if (short === 'tidy') tidyCalls += 1
    if (short === 'tidy-result' && event.data?.error) tidyErrors += 1
    timeline.push({ seq: event.seq, step: state.steps.length, event: short, data: event.data })
  }
}

const allBlocks = state.order.map(id => state.blocks[id])
const visible = allBlocks.filter(b => b.auto !== 'recall')
const totalSaved = allBlocks.reduce((sum, b) => sum + (b.folded ? Math.max(0, b.folded.shadowedTokens - b.folded.placeholderTokens) : 0), 0)
const totalRecalls = allBlocks.reduce((sum, b) => sum + b.recalls, 0)

if (flags.has('--json')) {
  console.log(JSON.stringify({
    logFile,
    events: events.length,
    steps: state.steps.length,
    organizedThroughStep: state.organizedThroughStep,
    cache: state.cache,
    overhead: state.overhead,
    inherited: state.inherited,
    tidyCalls,
    tidyErrors,
    totalSavedTokens: totalSaved,
    totalRecalls,
    blocks: blockFilter ? allBlocks.filter(b => b.id === blockFilter) : allBlocks,
    ...flags.has('--timeline') ? { timeline } : {},
  }, null, 2))
  process.exit(0)
}

if (blockFilter) {
  const b = state.blocks[blockFilter]
  if (!b) {
    console.error(`Block ${blockFilter} not found. Available: ${state.order.join(', ') || '(none)'}`)
    process.exit(1)
  }
  console.log(`${b.id} (${stepSpan(b)}) — ${b.title}`)
  console.log(`Status: ${b.status}${b.absorbedBy ? ` → ${b.absorbedBy}` : ''} · Author: ${b.by}${b.auto ? ` · Auto: ${b.auto}` : ''}`)
  if (b.evidence) console.log(`Evidence: ${b.evidence}`)
  if (b.note) console.log(`Note: ${b.note}`)
  if (b.folded) {
    const saved = Math.max(0, b.folded.shadowedTokens - b.folded.placeholderTokens)
    console.log(`Folded: step ${b.folded.step} · trigger=${b.folded.trigger} · ${fmtK(b.folded.shadowedTokens)} → ${fmtK(b.folded.placeholderTokens)} (saved ${fmtK(saved)}) · recalls=${b.recalls}`)
  }
  if (b.request) {
    console.log(`Summary: ${b.request.summary}`)
    if (b.request.keep) console.log(`Keep: ${b.request.keep}`)
    if (b.request.open) console.log(`Open: ${b.request.open}`)
  }
  console.log(activityLine(state, b, {}))
  for (const line of changeLines(state, b)) console.log(line)
  process.exit(0)
}

console.log(`Session log: ${logFile}`)
console.log(`Events: ${events.length} · Steps: ${state.steps.length} · Compacted through: step ${state.compactedThroughStep}`)
console.log(`Cache: ${state.cache.hits}/${state.cache.reported} hits (last read ${fmtK(state.cache.lastRead)} / ${fmtK(state.cache.lastInput)})`)
console.log(`Tidy: ${tidyCalls} started (${tidyErrors} failed) · Pending proposals: ${state.pendingTidy?.proposals.length ?? 0}`)
if (state.overhead.tidyCalls + state.overhead.compactCalls > 0) {
  console.log(`Extra spend (${state.overhead.tidyCalls} tidy, ${state.overhead.compactCalls} compact): cached input ${fmtK(state.overhead.inputCached)} · uncached input ${fmtK(state.overhead.inputUncached)} · output ${fmtK(state.overhead.output)} (uncached)`)
}
if (state.inherited) {
  console.log(`Inherited: ${state.inherited.mode} (through step ${state.inherited.throughStep}, ${state.inherited.blockIds.length} blocks)`)
}
console.log(`Blocks: ${visible.length} (${visible.filter(b => b.status === 'folded').length} folded, ${visible.filter(b => b.status === 'unfolded').length} unfolded, ${visible.filter(b => b.status === 'absorbed').length} absorbed) · Saved ~${fmtK(totalSaved)} tokens · Recalls: ${totalRecalls}`)

if (visible.length > 0) {
  console.log('\nBlocks:')
  for (const b of visible) {
    const saved = b.folded ? ` -${fmtK(Math.max(0, b.folded.shadowedTokens - b.folded.placeholderTokens))}` : ''
    const trig = b.folded ? ` (${b.folded.trigger})` : ''
    const abs = b.absorbedBy ? ` → ${b.absorbedBy}` : ''
    console.log(`  ${b.id.padEnd(4)} ${stepSpan(b).padEnd(12)} [${(b.auto === 'global' ? 'global' : b.by).padEnd(7)}] ${b.status.padEnd(9)}${trig}${saved}${abs} — ${b.title}`)
  }
}

if (flags.has('--timeline') && timeline.length > 0) {
  console.log('\nPlugin Event Timeline:')
  for (const item of timeline) {
    const summary = item.data?.blockId
      ? `${item.data.blockId} ${item.data.decision ?? item.data.trigger ?? item.data.title ?? ''}`.trim()
      : item.data?.error
        ? `ERROR: ${item.data.error}`
        : item.data?.proposals
          ? `${item.data.proposals.length} proposal(s)`
          : item.data?.snapshotStep !== undefined
            ? `snapshot step ${item.data.snapshotStep}`
            : ''
    console.log(`  seq ${String(item.seq).padStart(4)}  step ${String(item.step).padStart(3)}  ${item.event.padEnd(15)} ${summary}`)
  }
}
