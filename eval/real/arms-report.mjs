#!/usr/bin/env node
// Compare the no-plugin arm ("base") with the plugin arm ("plug") from score.mjs results.
//   node arms-report.mjs <run-dir>...        (each holding score.json; names are <task>-<arm>-<n>)
// Prints Markdown: quality and tokens per task and arm, USD per model relative to base (as measured,
// and with each turn's first request uncached), and for runs with per-turn data the cost and context
// over the session (where the plugin starts to save or waste).
import fs from 'node:fs'
import path from 'node:path'

const MODELS = ['deepseek-v4.1-flash', 'deepseek-v4-pro', 'claude-sonnet-5.5', 'claude-opus-5.5', 'gpt-6.1-sol', 'gemini-3.5-flash']
const runs = process.argv.slice(2).flatMap((dir) => {
  const f = path.join(dir, 'score.json')
  if (!fs.existsSync(f)) return []
  const r = JSON.parse(fs.readFileSync(f, 'utf8'))
  // voxel-<arm>-<n> is "voxel"; voxel-gc-<arm>-<n> (no tidy, no pruner) is "voxel-gc".
  const m = /^(?:voxel-)?(.*?)-?(base|plug)-(\d+)$/u.exec(path.basename(dir))
  const task = path.basename(dir).startsWith('voxel-') ? ['voxel', m?.[1]].filter(Boolean).join('-') : m?.[1] ?? '?'
  return [{ ...r, dir, task, arm: m?.[2] ?? '?', rep: m?.[3] ?? '?' }]
})
const mean = xs => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length)
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))) }
const k = n => (Number.isFinite(n) ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}K` : '–')
const pct = (x, b) => `${x >= b ? '+' : ''}${((x / b - 1) * 100).toFixed(0)}%`
const groups = new Map()
for (const r of runs) {
  const key = `${r.task}\0${r.arm}`
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(r)
}
const tasks = [...new Set(runs.map(r => r.task))]
const kinds = r => Object.fromEntries(Object.entries(r.tokens).map(([kk, t]) => [kk, t]))
const req = (r, kind) => r.tokens[kind]?.requests ?? 0
const quality = (r) => {
  const c = r.answers?.checks
  if (typeof c !== 'string') return NaN
  const [a, b] = c.split('/').map(Number)
  return a / b
}

console.log('## Quality and tokens per task\n')
console.log('| Task | Arm | Runs | Checks | Main req | Tidy req | Compact req | Host compactions | File reads (re-reads) | Peak ctx | Mean ctx | Uncached in | Cache read | Output |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const task of tasks) {
  for (const arm of ['base', 'plug']) {
    const rs = groups.get(`${task}\0${arm}`) ?? []
    if (rs.length === 0) continue
    console.log(`| ${task} | ${arm} | ${rs.length} | ${rs.map(r => r.answers?.checks ?? '?').join(' ')} | ${mean(rs.map(r => req(r, 'main'))).toFixed(0)} | ${mean(rs.map(r => req(r, 'tidy'))).toFixed(1)} | ${mean(rs.map(r => req(r, 'compact'))).toFixed(1)} | ${mean(rs.map(r => r.hostCompactions ?? 0)).toFixed(1)} | ${mean(rs.map(r => r.fileReads ?? NaN)).toFixed(0)} (${mean(rs.map(r => r.fileRereads ?? NaN)).toFixed(0)}) | ${k(mean(rs.map(r => r.peakContext)))} | ${k(mean(rs.map(r => r.meanContext)))} | ${k(mean(rs.map(r => r.totalInput)))} | ${k(mean(rs.map(r => r.totalCacheRead)))} | ${k(mean(rs.map(r => r.totalOutput)))} |`)
  }
}
console.log('')

for (const kind of ['usdWarm', 'usdCold']) {
  console.log(kind === 'usdWarm'
    ? '## USD per run, as measured (cache warm between turns)\n\nBase in dollars; plugin as the change against base (± one SD of the plugin runs, relative to the base mean).\n'
    : '## USD per run, each turn\'s first request uncached (user away longer than the cache lives)\n')
  console.log(`| Task | Arm | ${MODELS.join(' | ')} |`)
  console.log(`|---|---|${MODELS.map(() => '---').join('|')}|`)
  for (const task of tasks) {
    const base = groups.get(`${task}\0base`) ?? []
    for (const arm of ['base', 'plug']) {
      const rs = groups.get(`${task}\0${arm}`) ?? []
      if (rs.length === 0) continue
      const cells = MODELS.map((m) => {
        const vs = rs.map(r => r[kind]?.[m]).filter(Number.isFinite)
        const b = mean(base.map(r => r[kind]?.[m]).filter(Number.isFinite))
        if (arm === 'base' || !Number.isFinite(b)) return `$${mean(vs).toFixed(3)}`
        return `${pct(mean(vs), b)} (±${(sd(vs) / b * 100).toFixed(0)})`
      })
      console.log(`| ${task} | ${arm} | ${cells.join(' | ')} |`)
    }
  }
  console.log('')
}

// Per-turn series (long runs): cumulative cost and the context at each turn's end.
const prices = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../prices.json', import.meta.url), 'utf8')).models.map(m => [m.id, m]))
const turnCost = (t, m) => ((t.input * m.cacheWrite) + (t.cacheRead * m.cacheRead) + (t.output * m.output)) / 1e6
for (const task of tasks) {
  const base = groups.get(`${task}\0base`) ?? []
  const plug = groups.get(`${task}\0plug`) ?? []
  const turns = Math.max(0, ...[...base, ...plug].map(r => r.perTurn?.length ?? 0))
  if (turns < 5) continue
  console.log(`## ${task}: per turn (means over runs)\n`)
  const hasChecks = [...base, ...plug].some(r => r.answers?.perTurn !== undefined)
  console.log(`| Turn | Base ctx at end | Plug ctx at end | Base cum. $ (flash / sonnet) | Plug cum. $ (flash / sonnet) | Plug vs base (flash / sonnet) | Plug aux req |${hasChecks ? ' Base checks | Plug checks |' : ''}`)
  console.log(`|---|---|---|---|---|---|---|${hasChecks ? '---|---|' : ''}`)
  const cum = (r, upto, m) => (r.perTurn ?? []).slice(0, upto).reduce((s, t) => s + turnCost(t, prices[m]), 0)
  const checksAt = (rs, t) => {
    const vals = rs.map(r => r.answers?.perTurn?.[t]).filter(v => typeof v === 'string').map(v => v.split('/').map(Number)).map(([a, b]) => a / b)
    return vals.length === 0 ? '–' : `${(mean(vals) * 100).toFixed(0)}%`
  }
  for (let t = 1; t <= turns; t += 1) {
    const ctx = rs => mean(rs.map(r => r.perTurn?.[t - 1]?.endContext).filter(v => Number.isFinite(v) && v > 0))  // (0: a turn counted in the turn before it)
    const c = (rs, m) => mean(rs.map(r => cum(r, t, m)))
    const bf = c(base, 'deepseek-v4.1-flash'), bs = c(base, 'claude-sonnet-5.5'), pf = c(plug, 'deepseek-v4.1-flash'), ps = c(plug, 'claude-sonnet-5.5')
    const aux = mean(plug.map(r => r.perTurn?.[t - 1]?.aux ?? 0))
    console.log(`| ${t} | ${k(ctx(base))} | ${k(ctx(plug))} | ${bf.toFixed(3)} / ${bs.toFixed(2)} | ${pf.toFixed(3)} / ${ps.toFixed(2)} | ${pct(pf, bf)} / ${pct(ps, bs)} | ${aux.toFixed(1)} |${hasChecks ? ` ${checksAt(base, t)} | ${checksAt(plug, t)} |` : ''}`)
  }
  console.log('')
}

// Per-run detail: failed checks, regressions.
console.log('## Failed checks per run\n')
for (const r of runs) {
  const failed = r.answers?.failed ?? []
  const reg = r.answers?.regressions ?? []
  console.log(`- ${path.basename(r.dir)}: ${r.answers?.checks ?? '?'}${failed.length === 0 ? '' : `; failed: ${failed.join(', ')}`}${reg.length === 0 ? '' : `; regressions: ${reg.join(', ')}`}`)
}
void kinds
void quality
