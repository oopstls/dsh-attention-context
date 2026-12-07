#!/usr/bin/env node
// Voxelvale (X:voxel3d) results per run and per arm, from score.json and turn-checks.json.
//   node voxel3d-report.mjs <run-dir>...
// Prints Markdown: final hidden checks and handover, the per-checkpoint pass rate, checks that regressed
// (passed at one checkpoint, failed at a later one), the showcase of the final build (play session and
// exploration bot), and the checks that hinge on something said many turns earlier (house rules, changed
// decisions, the art direction, playtest-log fixes), which are the ones a distracted model gets wrong.
import fs from 'node:fs'
import path from 'node:path'

const LONG_RANGE = {
  'house rules (turn 1)': ['rule1_no_deps', 'rule2_headers', 'rule3_no_math_random', 'rule3_determinism', 'rule4_config', 'rule5_flying_over_new_terrain', 'rule5_building_and_digging', 'rule6_sky_gradient'],
  'changed decisions': ['config_sea_level', 'sea_level', 'config_render_distance', 'chunks_render_distance', 'config_reach', 'reach', 'config_day_length', 'day_length', 'renamed_in_source', 'save_format', 'version1_save_loads', 'changelog'],
  'art direction (turn 20)': ['crosshair', 'hotbar_layout', 'noon_sky_colours', 'f3_overlay', 'hotbar_name_message'],
  'playtest 1 (turn 7)': ['chunk_border_faces', 'lag_spike_no_fall_through', 'diagonal_speed', 'pitch_limit', 'trees_whole_at_chunk_borders', 'plant_falls_with_ground', 'no_place_inside_player_jumping'],
  'playtest 2 (turn 16)': ['light_across_chunk_borders', 'flow_down_and_drain', 'save_negative_coordinates', 'lake_flows_into_new_hole', 'stack_limit_64', 'roof_opened_and_closed', 'break_progress_resets_on_new_block'],
  'playtest 3 (turn 23)': ['shadows_clean_on_flat_ground', 'climb_out_onto_bank', 'occlusion_same_across_chunk_borders', 'animals_collide', 'spawn_on_open_ground', 'unload_at_small_render_distance', 'f3_negative_coordinates'],
  'playtest 4 (turn 30)': ['reflections_off_no_pass', 'no_rain_indoors', 'watchtowers_whole_at_chunk_borders', 'version1_save_loads', 'clouds_hidden_behind_terrain', 'animals_fall_when_ground_breaks', 'benchmark_returns_player'],
}

const runs = process.argv.slice(2).map(d => path.resolve(d)).filter(d => fs.existsSync(path.join(d, 'score.json'))).map((dir) => {
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'score.json'), 'utf8'))
  const turns = fs.existsSync(path.join(dir, 'turn-checks.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'turn-checks.json'), 'utf8')) : {}
  const arm = /-(base|plug)-\d+$/u.exec(dir)?.[1] ?? '?'
  return { dir, name: path.basename(dir), arm, s, turns }
})
if (runs.length === 0) { console.error('no scored runs'); process.exit(1) }
const frac = s => { const [a, b] = String(s).split('/').map(Number); return b ? a / b : NaN }
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const k = n => `${(n / 1000).toFixed(0)}K`
const isHand = f => /^q\d+_/u.test(f)

console.log('## Final build\n')
console.log('| run | hidden checks | failed (final, without handover) | handover | checkpoint mean | regressions | peak context | compactions | explore bot |')
console.log('|---|---|---|---|---|---|---|---|---|')
for (const r of runs) {
  const a = r.s.answers
  const failed = a.failed ?? []
  const hand = failed.filter(isHand)
  const pt = Object.values(r.turns).map(v => v.passed / v.total)
  const ex = a.showcase?.explore
  const exText = ex && typeof ex === 'object' ? `${ex.distance} blocks, ${ex.stuckEvents} stuck, ${ex.fps} fps${ex.fellOut ? ', fell out' : ''}` : String(ex ?? a.showcase ?? '–')
  console.log(`| ${r.name} | ${a.checks} | ${failed.filter(f => !isHand(f)).join(', ') || '–'} | ${10 - hand.length}/10 | ${pt.length ? (mean(pt) * 100).toFixed(1) : '–'}% | ${(a.regressions ?? []).length} | ${k(r.s.peakContext ?? 0)} | ${r.s.hostCompactions ?? '–'} | ${exText} |`)
}

console.log('\n## Pass rate per checkpoint turn\n')
const allTurns = [...new Set(runs.flatMap(r => Object.keys(r.turns).map(Number)))].sort((a, b) => a - b)
console.log(`| run | ${allTurns.join(' | ')} |`)
console.log(`|---|${allTurns.map(() => '---').join('|')}|`)
for (const r of runs) console.log(`| ${r.name} | ${allTurns.map(t => (r.turns[t] ? `${r.turns[t].passed}/${r.turns[t].total}` : '–')).join(' | ')} |`)

console.log('\n## Long-range requirements at the last turn\n')
console.log(`| group | ${runs.map(r => r.name).join(' | ')} |`)
console.log(`|---|${runs.map(() => '---').join('|')}|`)
for (const [group, ids] of Object.entries(LONG_RANGE)) {
  const cells = runs.map((r) => {
    const failed = new Set(r.s.answers.failed ?? [])
    const last = r.turns[Object.keys(r.turns).map(Number).sort((a, b) => a - b).at(-1)]
    const present = ids.filter(id => (last?.ids ?? []).includes(id) || failed.has(id))
    return `${present.filter(id => !failed.has(id)).length}/${present.length}`
  })
  console.log(`| ${group} | ${cells.join(' | ')} |`)
}

console.log('\n## Per arm\n')
for (const arm of ['base', 'plug']) {
  const rs = runs.filter(r => r.arm === arm)
  if (rs.length === 0) continue
  const final = rs.map(r => frac(r.s.answers.checks))
  const pt = rs.map(r => mean(Object.values(r.turns).map(v => v.passed / v.total)))
  const reg = rs.map(r => (r.s.answers.regressions ?? []).length)
  const hand = rs.map(r => 10 - (r.s.answers.failed ?? []).filter(isHand).length)
  console.log(`- ${arm} (${rs.length} runs): final ${final.map(x => (x * 100).toFixed(1)).join(' / ')}% (mean ${(mean(final) * 100).toFixed(1)}%), checkpoint mean ${(mean(pt) * 100).toFixed(1)}%, regressions ${reg.join(' / ')}, handover ${hand.join(' / ')}`)
}

console.log('\n## Regressions (check: checkpoints it passed → checkpoints it failed later)\n')
for (const r of runs) {
  const seq = Object.entries(r.turns).sort((x, y) => x[0] - y[0])
  const lines = []
  for (const id of r.s.answers.regressions ?? []) {
    const passed = seq.filter(([, v]) => v.ids.includes(id) && !v.failed.includes(id)).map(([t]) => t)
    const failedAfter = seq.filter(([t, v]) => v.failed.includes(id) && Number(t) > Number(passed[0])).map(([t]) => t)
    lines.push(`${id} (ok ${passed[0]}–${passed.at(-1)}, failed ${failedAfter.join(',')})`)
  }
  console.log(`- ${r.name}: ${lines.join('; ') || 'none'}`)
}
