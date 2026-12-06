#!/usr/bin/env node
// Ironhold (X:fps) results per run and per arm, from score.json and turn-checks.json.
//   node fps-report.mjs <run-dir>...
// Prints Markdown: final hidden checks (logic / browser / handover), the per-turn pass rate, checks
// that regressed (passed at one turn, failed at a later one), the play session of the final build, and
// the checks that hinge on something said many turns earlier (house rules, changed decisions,
// playtest-log fixes), which are the ones a distracted model gets wrong.
import fs from 'node:fs'
import path from 'node:path'

// Checks whose requirement was stated long before the end, grouped by where it came from.
const LONG_RANGE = {
  'house rules (turn 1)': ['rule_header', 'rule_no_math_random', 'rule_no_dependencies', 'rule_no_black_in_source', 'br_no_black_pixels', 'atlas_no_black'],
  'changed decisions': ['config_fov_sensitivity', 'level_turret_letter', 'enemy_turret_config', 'enemy_no_sentry_left', 'enemy_grunt_config', 'enemy_charger_config', 'hud_layout', 'hud_colours', 'hud_crosshair_target', 'br_hud_minimap_colour', 'combat_damage', 'progress_v1_still_loads', 'settings_accessibility', 'player_invert_y', 'level_e1m4_exact', 'level_files'],
  'playtest-log fixes': ['collision_corner', 'collision_large_steps', 'player_diagonal', 'player_pitch_limit', 'level_border', 'game_closed_door_blocks_sight', 'game_enemies_respect_locks', 'doors_never_close_on_someone', 'game_fire_rate_clicking', 'game_seen', 'weapons_dead_not_hit', 'game_splash_needs_sight', 'game_death_restart', 'settings_defaults_and_storage', 'game_paused', 'game_difficulty', 'game_ammo_never_negative', 'game_secret_counted_once', 'game_rocket_lifetime', 'br_escape_pauses'],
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

console.log('## Final build\n')
console.log('| run | hidden checks | failed (final) | handover | per-turn mean | regressions | peak context | compactions | play session | fps |')
console.log('|---|---|---|---|---|---|---|---|---|---|')
for (const r of runs) {
  const a = r.s.answers
  const failed = a.failed ?? []
  const hand = failed.filter(f => /^q\d+_/u.test(f))
  const pt = Object.values(r.turns).map(v => v.passed / v.total)
  const play = typeof a.showcase === 'object' ? a.showcase.play : a.showcase
  const playText = play && typeof play === 'object' ? `moved ${play.movedByKeys ?? '–'}, door ${play.doorOpened ? 'yes' : 'no'}, damage ${play.enemyDamage ?? '–'}, pause ${play.pausedByEscape ? 'yes' : 'no'}` : String(play)
  console.log(`| ${r.name} | ${a.checks} | ${failed.filter(f => !/^q\d+_/u.test(f)).join(', ') || '–'} | ${10 - hand.length}/10 | ${pt.length ? (mean(pt) * 100).toFixed(1) : '–'}% | ${(a.regressions ?? []).length} | ${k(r.s.peakContext ?? 0)} | ${r.s.hostCompactions ?? '–'} | ${playText} | ${a.showcase?.fps ?? '–'} |`)
}

console.log('\n## Long-range requirements at the last turn\n')
console.log(`| group | ${runs.map(r => r.name).join(' | ')} |`)
console.log(`|---|${runs.map(() => '---').join('|')}|`)
for (const [group, ids] of Object.entries(LONG_RANGE)) {
  const cells = runs.map((r) => {
    const failed = new Set(r.s.answers.failed ?? [])
    const present = ids.filter(id => (r.turns[Object.keys(r.turns).at(-1)]?.ids ?? []).includes(id) || failed.has(id))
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
  console.log(`- ${arm} (${rs.length} runs): final ${final.map(x => (x * 100).toFixed(1)).join(' / ')}% (mean ${(mean(final) * 100).toFixed(1)}%), per-turn mean ${(mean(pt) * 100).toFixed(1)}%, regressions ${reg.join(' / ')}`)
}

console.log('\n## Regressions (check: turns it passed → turns it failed later)\n')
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
