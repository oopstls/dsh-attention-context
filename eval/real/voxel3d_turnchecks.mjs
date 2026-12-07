#!/usr/bin/env node
// Per-turn hidden checks for Voxelvale runs (eval/tasks/verify_voxel3d.mjs), cached in <run>/turn-checks.json
// in the format score.mjs reads. Lets the slow part run while the runs are still going:
//   node voxel3d_turnchecks.mjs <run-dir>... [--stride 3] [--jobs 2]   every finished checkpoint turn, without
//                                                                      the timing-sensitive perf group
//   node voxel3d_turnchecks.mjs <run-dir>... --perf                    add the perf group to cached turns
//                                                                      (run it on an otherwise idle machine)
// Checkpoints: every `stride`-th turn and turn 36. score.mjs uses cached turns as they are (perf: false marks
// a turn without the perf group), so run --perf before the final scoring.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const opt = (name, d) => { const i = args.indexOf(name); return i < 0 ? d : args[i + 1] }
const stride = Number(opt('--stride', '3')), jobs = opt('--jobs', '2'), perf = args.includes('--perf')
const runs = args.filter((a, i) => !a.startsWith('--') && !['--stride', '--jobs'].includes(args[i - 1]))
const verifier = path.join(path.dirname(new URL(import.meta.url).pathname), '../tasks/verify_voxel3d.mjs')
const LAST = 36

for (const run of runs) {
  const snaps = path.join(run, 'snapshots')
  if (!fs.existsSync(snaps)) continue
  const cache = path.join(run, 'turn-checks.json')
  const byTurn = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : {}
  const turns = fs.readdirSync(snaps).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  for (const k of turns.filter(k => k % stride === 0 || k === LAST)) {
    const ws = path.join(snaps, String(k))
    const t0 = Date.now()
    try {
      if (!perf) {
        if (byTurn[k] !== undefined) continue
        const out = JSON.parse(execFileSync('node', [verifier, ws, '--turn', String(k), '--json', '--skip-perf', '--jobs', jobs], { maxBuffer: 1 << 26, timeout: 1_800_000 }).toString().trim().split('\n').at(-1))
        byTurn[k] = { passed: out.passed, total: out.total, ids: Object.keys(out.checks), failed: Object.keys(out.checks).filter(c => !out.checks[c]), perf: false, ...(out.details?._notes ? { notes: out.details._notes } : {}) }
      } else {
        const e = byTurn[k]
        if (e === undefined || e.perf !== false) continue
        const r = JSON.parse(execFileSync('node', [verifier, ws, '--turn', String(k), '--group', 'perf'], { maxBuffer: 1 << 26, timeout: 1_800_000 }).toString().trim().split('\n').at(-1))
        delete r._notes
        const ids = [...e.ids, ...Object.keys(r).filter(id => !e.ids.includes(id))]
        const failed = [...e.failed, ...Object.keys(r).filter(id => r[id] !== true && !e.failed.includes(id))]
        byTurn[k] = { ...e, passed: ids.length - failed.length, total: ids.length, ids, failed, perf: true }
      }
    } catch (err) {
      console.error(`${path.basename(run)} turn ${k}: ${String(err.message ?? err).split('\n')[0]}`)
      continue
    }
    fs.writeFileSync(cache, JSON.stringify(byTurn, null, 1))
    console.log(`${path.basename(run)} turn ${k}${perf ? ' perf' : ''}: ${byTurn[k].passed}/${byTurn[k].total} (${Math.round((Date.now() - t0) / 1000)} s)`)
  }
}
