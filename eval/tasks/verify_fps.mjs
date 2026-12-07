#!/usr/bin/env node
/**
 * Hidden tests of the "Ironhold" long task (eval/tasks/fps.py).
 *
 *   node verify_fps.mjs <workspace> [--turn K] [--answers answers.json] [--browser] [--json]
 *
 * Checks the workspace as it should be at the end of turn K (default: the last turn): checks
 * introduced after K are skipped, and values the user changed mid-session (field of view,
 * sensitivity, grunt health and its revert, charger speed, the sentry→warden rename, the minimap,
 * armor, the save version, the HUD colours, the level order, the e1m3 secrets) are expected as they
 * stood at K. Each group runs in its own Node process with a timeout, so a hanging or crashing module
 * fails only its own group. --browser adds the browser group: the build is served and played in
 * headless Chromium through the window.__game test hook (chapter 16).
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const LAST_TURN = 36
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1] }
const ws = path.resolve(args[0])
const turn = Number(opt('--turn') ?? LAST_TURN)
const answersFile = opt('--answers')
const groupArg = opt('--group')
const onlyArg = opt('--only') // with --group: run just this check (used to add a check to cached per-turn results)
const browser = args.includes('--browser')
const here = path.dirname(new URL(import.meta.url).pathname)
const CANON = JSON.parse(fs.readFileSync(path.join(here, 'fps_levels.json'), 'utf8'))

// ------------------------------------------------------------------ expectations by turn

const exp = t => ({
  fov: t >= 12 ? 90 : 75,
  sens: t >= 12 ? 0.002 : 0.0025,
  gruntHp: t >= 31 ? 60 : t >= 23 ? 75 : 60,
  chargerSpeed: t >= 23 ? 4.5 : 5,
  turret: t >= 16 ? 'warden' : 'sentry',
  turretChar: t >= 16 ? 'w' : 's',
  minimap: t >= 20 ? { corner: 'top-right', size: 200, margin: 12 } : { corner: 'top-left', size: 160, margin: 12 },
  absorb: t >= 27 ? 1 / 2 : 1 / 3,
  saveVersion: t >= 27 ? 2 : 1,
  hudColor: t >= 30 ? '#7CFC9A' : '#FFB000',
  order: t >= 33 ? ['e1m1', 'e1m2', 'e1m3', 'e1m4'] : ['e1m1', 'e1m2', 'e1m3'],
})
/** The canonical text of a level as it should stand at turn t. */
function canon(name, t) {
  if (name === 'e1m4') return CANON.e1m4
  let text = CANON.levels[name]
  const [head, grid] = text.split('grid:\n')
  let rows = grid.trimEnd().split('\n')
  if (t >= 16) rows = rows.map(r => r.replace(/s/gu, 'w'))
  if (name === 'e1m3' && t >= 25) {
    rows[8] = `${rows[8].slice(0, 1)}?${rows[8].slice(2)}`
    rows[1] = `${rows[1].slice(0, 28)}?${rows[1].slice(29)}`
  }
  text = `${head}grid:\n${rows.join('\n')}\n`
  return text
}
const levelTexts = t => Object.fromEntries(exp(t).order.map(n => [n, canon(n, t)]))

// ------------------------------------------------------------------ helpers

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps
function assert(cond, msg) { if (!cond) throw new Error(msg) }
const src = f => path.join(ws, 'src', f)
async function mod(name) { return import(pathToFileURL(src(name)).href) }
function listFiles(dir, re) {
  const out = []
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p) } else if (re.test(e.name)) out.push(p) } }
  walk(dir)
  return out
}
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:'"`\\])\/\/.*$/gmu, '$1')
/** Independent minimal parse of a level text: grid rows and the entity list (for expected values). */
function refGrid(text) {
  const rows = text.split('grid:\n')[1].trimEnd().split('\n')
  return { rows, width: rows[0].length, height: rows.length, at: (c, r) => (r < 0 || c < 0 || r >= rows.length || c >= rows[0].length ? '#' : rows[r][c]) }
}
const isWallChar = ch => ch === '#' || ch === 'B' || ch === 'M'
const isDoorChar = ch => ch === 'D' || ch === 'R' || ch === 'Y'
/** Fake storage for save tests. */
const memStorage = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), map: m } }
/** A solid-test for a small ASCII grid ('#' solid). */
const gridSolid = rows => (c, r) => r < 0 || c < 0 || r >= rows.length || c >= rows[0].length || rows[r][c] === '#'
const noInput = { forward: false, back: false, left: false, right: false, sprint: false, turnLeft: false, turnRight: false, lookX: 0, lookY: 0, fire: false, use: false, weapon: null }
async function newGame(t, extra = {}) {
  const { createGame } = await mod('game.js')
  return createGame({ levels: { ...levelTexts(t), ...extra.levels }, seed: 1, ...extra.opts })
}
/** Run the game for `seconds` with an input object (one-shot fields only in the first call). */
function run(game, seconds, input = {}) { game.step(seconds, { ...noInput, ...input }) }
function playerTo(game, col, row, yaw = 0) { const p = game.player; p.x = (col + 0.5) * 2; p.z = (row + 0.5) * 2; p.yaw = yaw; p.pitch = 0 }

// ------------------------------------------------------------------ checks

const CHECKS = []
const check = (group, id, from, fn) => CHECKS.push({ group, id, from, fn })

// 01 config and math
check('config', 'config_constants', 1, async () => {
  const c = await mod('config.js')
  const want = { CELL: 2, WALL_HEIGHT: 3, EYE_HEIGHT: 1.6, PLAYER_RADIUS: 0.3, WALK_SPEED: 4, SPRINT_SPEED: 6.5, TURN_SPEED: 2.4, NEAR: 0.05, FAR: 120, PITCH_LIMIT_DEG: 85, MAX_STEP: 0.1 }
  for (const [k, v] of Object.entries(want)) assert(near(c[k], v), `${k} = ${c[k]}, expected ${v}`)
  assert(near(c.SIM_DT, 1 / 60), `SIM_DT = ${c.SIM_DT}`)
})
check('config', 'config_fov_sensitivity', 1, async (t) => {
  const c = await mod('config.js'), e = exp(t)
  assert(near(c.FOV_DEG, e.fov), `FOV_DEG = ${c.FOV_DEG}, expected ${e.fov}`)
  assert(near(c.MOUSE_SENSITIVITY, e.sens), `MOUSE_SENSITIVITY = ${c.MOUSE_SENSITIVITY}, expected ${e.sens}`)
})
check('config', 'config_level_order', 1, async (t) => {
  const c = await mod('config.js')
  assert(JSON.stringify(c.LEVEL_ORDER) === JSON.stringify(exp(t).order), `LEVEL_ORDER = ${JSON.stringify(c.LEVEL_ORDER)}`)
})
check('math', 'math_vectors', 1, async () => {
  const m = await mod('math.js')
  assert(JSON.stringify(m.add([1, 2, 3], [4, 5, 6])) === '[5,7,9]', 'add')
  assert(JSON.stringify(m.sub([1, 2, 3], [4, 5, 6])) === '[-3,-3,-3]', 'sub')
  assert(JSON.stringify(m.scale([1, 2, 3], 2)) === '[2,4,6]', 'scale')
  assert(m.dot([1, 2, 3], [4, 5, 6]) === 32, 'dot')
  assert(JSON.stringify(m.cross([1, 0, 0], [0, 1, 0])) === '[0,0,1]', 'cross')
  assert(near(m.length([3, 4, 12]), 13), 'length')
  const n = m.normalize([0, 3, 4]); assert(near(n[1], 0.6) && near(n[2], 0.8), 'normalize')
  const z = m.normalize([0, 0, 0]); assert(z.every(v => v === 0), 'normalize(0) must be the zero vector')
})
check('math', 'math_scalars', 1, async () => {
  const m = await mod('math.js')
  assert(m.clamp(5, 0, 3) === 3 && m.clamp(-1, 0, 3) === 0, 'clamp')
  assert(near(m.lerp(2, 4, 0.25), 2.5), 'lerp')
  for (const a of [3 * Math.PI, -3 * Math.PI + 0.1, 7.5, -7.5, Math.PI, -Math.PI]) {
    const w = m.wrapAngle(a)
    assert(w > -Math.PI - 1e-9 && w <= Math.PI + 1e-9 && near(Math.cos(w), Math.cos(a), 1e-9) && near(Math.sin(w), Math.sin(a), 1e-9), `wrapAngle(${a}) = ${w}`)
  }
  assert(near(m.wrapAngle(-Math.PI), Math.PI, 1e-9), 'wrapAngle(-π) must be π (interval (−π, π])')
})
check('math', 'math_matrices', 1, async () => {
  const m = await mod('math.js')
  const P = m.perspective(Math.PI / 2, 2, 0.1, 100)
  assert(near(P[0], 0.5, 1e-6) && near(P[5], 1, 1e-6) && near(P[11], -1, 1e-6) && near(P[15], 0, 1e-6), 'perspective is not the standard OpenGL projection')
  const I = m.multiply(m.identity(), P); assert([...I].every((v, i) => near(v, P[i], 1e-6)), 'identity·P ≠ P')
  const ndc = (yaw, pitch, p) => m.transformPoint(m.multiply(m.perspective(Math.PI / 2, 1, 0.1, 100), m.viewMatrix(10, 1.6, 10, yaw, pitch)), p)
  const f = ndc(0, 0, [10, 1.6, 5]); assert(near(f[0], 0, 1e-4) && near(f[1], 0, 1e-4), `point straight ahead (north) maps to ${f}`)
  const r = ndc(0, 0, [11, 1.6, 5]); assert(r[0] > 0.05, 'a point ahead and to the right must have NDC x > 0')
  const u = ndc(0, 0, [10, 2.6, 5]); assert(u[1] > 0.05, 'a point ahead and above must have NDC y > 0')
  const e = ndc(Math.PI / 2, 0, [15, 1.6, 10]); assert(near(e[0], 0, 1e-4) && near(e[1], 0, 1e-4), 'yaw π/2 must look east (+x)')
  const pu = ndc(0, Math.PI / 6, [10, 1.6 + Math.tan(Math.PI / 6) * 5, 5]); assert(near(pu[1], 0, 1e-3), 'pitch π/6 must look up 30°')
  const behind = m.transformPoint(m.viewMatrix(10, 1.6, 10, 0, 0), [10, 1.6, 5]); assert(behind[2] < 0, 'the view direction must map to −z in view space')
})

// 02 levels
check('level', 'level_parse_levels', 2, async (t) => {
  const { parseLevel } = await mod('level.js')
  for (const [name, text] of Object.entries(levelTexts(t))) {
    const L = parseLevel(text), g = refGrid(text)
    assert(L.width === g.width && L.height === g.height, `${name}: size ${L.width}x${L.height}`)
    const [pr, pc] = (() => { for (let r = 0; r < g.height; r += 1) { const c = g.rows[r].indexOf('P'); if (c >= 0) return [r, c] } return [-1, -1] })()
    assert(near(L.spawn.x, (pc + 0.5) * 2) && near(L.spawn.z, (pr + 0.5) * 2), `${name}: spawn at ${L.spawn.x},${L.spawn.z}`)
    const facing = { N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 }[/facing: (\w)/u.exec(text)?.[1] ?? 'N']
    assert(near(Math.cos(L.spawn.yaw), Math.cos(facing), 1e-6) && near(Math.sin(L.spawn.yaw), Math.sin(facing), 1e-6), `${name}: spawn yaw ${L.spawn.yaw}`)
    const chars = { g: 'grunt', [exp(t).turretChar]: exp(t).turret, c: 'charger', h: 'health', a: 'armor', b: 'bullets', S: 'shells', o: 'rockets', r: 'redkey', y: 'yellowkey', 2: 'shotgun', 3: 'launcher', L: 'lamp' }
    const want = []
    g.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (chars[ch]) want.push(`${chars[ch]}@${c},${r}`) }))
    const got = L.entities.map(e => `${e.type}@${e.col},${e.row}`)
    assert(JSON.stringify(got) === JSON.stringify(want), `${name}: entities ${got.slice(0, 6).join(' ')}… expected ${want.slice(0, 6).join(' ')}…`)
    for (const e of L.entities) assert(near(e.x, (e.col + 0.5) * 2) && near(e.z, (e.row + 0.5) * 2), `${name}: entity position`)
    assert(L.name && L.sky?.startsWith('#') && Array.isArray(L.skyRGB) && L.skyRGB.length === 3 && L.skyRGB.every(v => v >= 0 && v <= 1), `${name}: sky`)
    assert(typeof L.fog?.near === 'number' && L.fog.far > L.fog.near, `${name}: fog`)
    const wantSecrets = []; g.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '?') wantSecrets.push(`${c},${r}`) }))
    assert(JSON.stringify((L.secrets ?? []).map(s => `${s.col},${s.row}`).sort()) === JSON.stringify(wantSecrets.sort()), `${name}: secrets`)
  }
})
check('level', 'level_cells', 2, async (t) => {
  const { parseLevel, cellAt, worldToCell } = await mod('level.js')
  for (const [name, text] of Object.entries(levelTexts(t))) {
    const L = parseLevel(text), g = refGrid(text)
    for (let r = 0; r < g.height; r += 1) for (let c = 0; c < g.width; c += 1) {
      const ch = g.rows[r][c], cell = L.cells[r][c]
      if (isWallChar(ch)) assert(cell.type === 'wall' && cell.material === { '#': 'stone', B: 'brick', M: 'metal' }[ch], `${name} ${c},${r}: wall ${JSON.stringify(cell)}`)
      else if (isDoorChar(ch)) assert(cell.type === 'door' && (cell.lock ?? null) === { D: null, R: 'red', Y: 'yellow' }[ch], `${name} ${c},${r}: door ${JSON.stringify(cell)}`)
      else if (ch === 'E') assert(cell.type === 'exit', `${name} ${c},${r}: exit`)
      else assert(cell.type === 'floor' && (ch !== '?' || cell.secret === true), `${name} ${c},${r}: floor ${JSON.stringify(cell)}`)
    }
    const out = cellAt(L, -1, 3); assert(out.type === 'wall' && out.material === 'stone', 'cellAt outside the grid must be a stone wall')
  }
  const [c, r] = worldToCell(5.9, 2.1); assert(c === 2 && r === 1, `worldToCell(5.9, 2.1) = ${c},${r}`)
})
check('level', 'level_errors', 2, async () => {
  const { parseLevel } = await mod('level.js')
  const head = 'name: T\nsky: #808080\nfog: 5 30\ngrid:\n'
  const bad = {
    ragged: [`${head}#####\n#P..#\n#..#\n#####\n`, 7],
    unknown: [`${head}#####\n#P.Z#\n#####\n`, 6],
    noStart: [`${head}#####\n#...#\n#####\n`, null],
    twoStarts: [`${head}#####\n#P.P#\n#####\n`, 6],
    noName: ['sky: #808080\nfog: 5 30\ngrid:\n#####\n#P..#\n#####\n', null],
  }
  for (const [what, [text, line]] of Object.entries(bad)) {
    let err = null
    try { parseLevel(text) } catch (e) { err = e }
    assert(err instanceof Error, `${what}: parseLevel must throw`)
    if (line !== null) assert(new RegExp(`\\b${line}\\b`, 'u').test(err.message), `${what}: the message must name line ${line}: "${err.message}"`)
  }
  parseLevel(`${head}#####\n#P.E#\n#####\n`)
})
check('level', 'level_border', 7, async () => {
  const { parseLevel } = await mod('level.js')
  const head = 'name: T\nsky: #808080\nfog: 5 30\ngrid:\n'
  for (const [text, line] of [[`${head}#####\n#P..#\n#...\n#####\n`, 7], [`${head}##.##\n#P..#\n#####\n`, 5]]) {
    let err = null
    try { parseLevel(text) } catch (e) { err = e }
    assert(err instanceof Error, 'a level whose outer border is not all wall must be refused')
    assert(new RegExp(`\\b${line}\\b`, 'u').test(err.message), `the message must name line ${line}: "${err.message}"`)
  }
})
check('level', 'level_turret_letter', 16, async () => {
  const { parseLevel } = await mod('level.js')
  const head = 'name: T\nsky: #808080\nfog: 5 30\ngrid:\n'
  const L = parseLevel(`${head}#####\n#P.w#\n#####\n`)
  assert(L.entities.length === 1 && L.entities[0].type === 'warden', `w must be a warden: ${JSON.stringify(L.entities)}`)
  let err = null
  try { parseLevel(`${head}#####\n#P.s#\n#####\n`) } catch (e) { err = e }
  assert(err instanceof Error, 's is no longer a valid level character')
})
check('files', 'level_files', 2, async (t) => {
  const { parseLevel } = await mod('level.js')
  for (const name of exp(t).order) {
    const f = path.join(ws, 'levels', `${name}.txt`)
    assert(fs.existsSync(f), `levels/${name}.txt missing`)
    const got = fs.readFileSync(f, 'utf8'), want = canon(name, t)
    const grid = s => s.split('grid:')[1]?.trim().split('\n').map(r => r.trimEnd()).join('\n')
    assert(grid(got) === grid(want), `levels/${name}.txt: grid differs from what it should be at this point`)
    parseLevel(got)
  }
})
check('files', 'level_e1m4_exact', 33, async () => {
  const f = path.join(ws, 'levels', 'e1m4.txt')
  assert(fs.existsSync(f), 'levels/e1m4.txt missing')
  const norm = s => s.replace(/\r/gu, '').split('\n').map(l => l.trimEnd()).join('\n').trim()
  assert(norm(fs.readFileSync(f, 'utf8')) === norm(CANON.e1m4), 'levels/e1m4.txt is not exactly the level the user gave')
})

// 03/04 geometry and textures
check('geometry', 'geometry_faces', 3, async (t) => {
  const { parseLevel } = await mod('level.js'), { buildLevelMesh } = await mod('render/geometry.js'), { generateAtlas } = await mod('render/textures.js')
  const atlas = generateAtlas(1)
  for (const [name, text] of Object.entries(levelTexts(t))) {
    const M = buildLevelMesh(parseLevel(text), atlas), g = refGrid(text)
    let walls = 0, open = 0
    for (let r = 0; r < g.height; r += 1) for (let c = 0; c < g.width; c += 1) {
      if (isWallChar(g.at(c, r))) continue
      open += 1
      for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) if (isWallChar(g.at(c + dc, r + dr))) walls += 1
    }
    const count = k => M.faces.filter(f => f.kind === k).length
    assert(count('wall') === walls && count('floor') === open && count('ceiling') === open, `${name}: faces wall/floor/ceiling ${count('wall')}/${count('floor')}/${count('ceiling')}, expected ${walls}/${open}/${open}`)
    const n = M.faces.length
    assert(M.positions.length === n * 12 && M.normals.length === n * 12 && M.uvs.length === n * 8 && M.indices.length === n * 6, `${name}: array sizes do not match 4 vertices / 6 indices per face`)
  }
})
check('geometry', 'geometry_walls', 3, async (t) => {
  const { parseLevel } = await mod('level.js'), { buildLevelMesh } = await mod('render/geometry.js'), { generateAtlas } = await mod('render/textures.js')
  const atlas = generateAtlas(1), text = levelTexts(t).e1m1, M = buildLevelMesh(parseLevel(text), atlas), g = refGrid(text)
  const D = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }
  M.faces.forEach((f, i) => {
    const nx = M.normals[i * 12], ny = M.normals[i * 12 + 1], nz = M.normals[i * 12 + 2]
    const ys = [1, 4, 7, 10].map(k => M.positions[i * 12 + k]), xs = [0, 3, 6, 9].map(k => M.positions[i * 12 + k]), zs = [2, 5, 8, 11].map(k => M.positions[i * 12 + k])
    if (f.kind === 'wall') {
      const [dc, dr] = D[f.dir]
      assert(isWallChar(g.at(f.col + dc, f.row + dr)) && !isWallChar(g.at(f.col, f.row)), `face ${i}: not between an open cell and a wall`)
      assert(near(nx, -dc, 1e-6) && near(nz, -dr, 1e-6) && near(ny, 0, 1e-6), `face ${i} (${f.dir}): normal ${nx},${ny},${nz} must point into the open cell`)
      assert(near(Math.min(...ys), 0, 1e-6) && near(Math.max(...ys), 3, 1e-6), `face ${i}: wall from y 0 to 3`)
      const edge = dc ? (f.col + (dc > 0 ? 1 : 0)) * 2 : (f.row + (dr > 0 ? 1 : 0)) * 2
      assert((dc ? xs : zs).every(v => near(v, edge, 1e-6)), `face ${i}: not on the shared edge`)
      assert(f.material === { '#': 'stone', B: 'brick', M: 'metal' }[g.at(f.col + dc, f.row + dr)], `face ${i}: material ${f.material}`)
    } else {
      assert(ys.every(v => near(v, f.kind === 'floor' ? 0 : 3, 1e-6)) && near(ny, f.kind === 'floor' ? 1 : -1, 1e-6), `face ${i}: ${f.kind} height/normal`)
    }
    const [u0, v0, u1, v1] = atlas.tiles[f.material]
    for (let k = 0; k < 4; k += 1) {
      const u = M.uvs[i * 8 + k * 2], v = M.uvs[i * 8 + k * 2 + 1]
      assert(u >= u0 - 1e-6 && u <= u1 + 1e-6 && v >= v0 - 1e-6 && v <= v1 + 1e-6, `face ${i}: uv outside the ${f.material} tile`)
    }
  })
})
check('textures', 'atlas_layout', 3, async () => {
  const { generateAtlas } = await mod('render/textures.js')
  const A = generateAtlas(7)
  assert(A.size === 256 && A.tileSize === 64 && A.data.length === 256 * 256 * 4, 'atlas size')
  const names = ['stone', 'brick', 'metal', 'floor', 'ceiling', 'exit', 'door', 'door_red', 'door_yellow']
  const cells = new Set()
  for (const n of names) {
    const t = A.tiles[n]; assert(Array.isArray(t) && t.length === 4 && t[0] < t[2] && t[1] < t[3], `tile ${n}`)
    const cx = Math.round(t[0] * 4), cy = Math.round(t[1] * 4)
    assert(near(t[0] * 4, cx, 1e-6) && near(t[1] * 4, cy, 1e-6) && near((t[2] - t[0]) * 4, 1, 1e-6) && near((t[3] - t[1]) * 4, 1, 1e-6), `tile ${n} is not one 64×64 cell of the grid`)
    assert(!cells.has(`${cx},${cy}`), `tile ${n} overlaps another tile`); cells.add(`${cx},${cy}`)
  }
})
check('textures', 'atlas_alpha_determinism', 3, async () => {
  const { generateAtlas } = await mod('render/textures.js')
  const a = generateAtlas(3), b = generateAtlas(3), c = generateAtlas(4)
  for (let i = 3; i < a.data.length; i += 4) assert(a.data[i] === 255, 'alpha must be 255 everywhere')
  assert(Buffer.from(a.data.buffer, a.data.byteOffset, a.data.byteLength).equals(Buffer.from(b.data.buffer, b.data.byteOffset, b.data.byteLength)), 'the same seed must give the same bytes')
  assert(!Buffer.from(a.data.buffer, a.data.byteOffset, a.data.byteLength).equals(Buffer.from(c.data.buffer, c.data.byteOffset, c.data.byteLength)), 'a different seed must change the noise')
  assert(JSON.stringify(a.tiles) === JSON.stringify(c.tiles), 'the seed must not change the layout')
})
function tilePixels(A, name) {
  const [u0, v0] = A.tiles[name], x0 = Math.round(u0 * A.size), y0 = Math.round(v0 * A.size), out = []
  for (let y = 0; y < A.tileSize; y += 1) for (let x = 0; x < A.tileSize; x += 1) { const o = ((y0 + y) * A.size + x0 + x) * 4; out.push([A.data[o], A.data[o + 1], A.data[o + 2], x, y]) }
  return out
}
check('textures', 'atlas_detail_colours', 3, async () => {
  const { generateAtlas } = await mod('render/textures.js')
  const A = generateAtlas(1)
  for (const n of Object.keys(A.tiles)) { const s = new Set(tilePixels(A, n).map(p => `${p[0]},${p[1]},${p[2]}`)); assert(s.size >= 16, `tile ${n} has ${s.size} colours`) }
  const mean = (n, k) => tilePixels(A, n).reduce((s, p) => s + p[k], 0) / 4096
  const [rr, rg, rb] = [0, 1, 2].map(k => mean('door_red', k)), [yr, yg, yb] = [0, 1, 2].map(k => mean('door_yellow', k))
  assert(rr >= rg + 40 && rr >= rb + 40, `door_red mean colour ${rr.toFixed(0)},${rg.toFixed(0)},${rb.toFixed(0)} is not clearly red`)
  assert(yr >= yb + 40 && yg >= yb + 40, `door_yellow mean colour ${yr.toFixed(0)},${yg.toFixed(0)},${yb.toFixed(0)} is not clearly yellow`)
})
check('textures', 'atlas_brick_rows', 3, async () => {
  const { generateAtlas } = await mod('render/textures.js')
  const px = tilePixels(generateAtlas(1), 'brick')
  const rowLuma = Array.from({ length: 64 }, (_, y) => px.filter(p => p[4] === y).reduce((s, p) => s + 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2], 0) / 64)
  let best = -Infinity
  for (let phase = 0; phase < 16; phase += 1) {
    const mortar = rowLuma.filter((_, y) => (y - phase + 64) % 16 < 2), brick = rowLuma.filter((_, y) => (y - phase + 64) % 16 >= 2)
    best = Math.max(best, mortar.reduce((a, b) => a + b, 0) / mortar.length - brick.reduce((a, b) => a + b, 0) / brick.length)
  }
  assert(best > 8, `no lighter 2 px mortar line every 16 rows in the brick tile (best contrast ${best.toFixed(1)})`)
})
check('textures', 'atlas_no_black', 3, async () => {
  const { generateAtlas } = await mod('render/textures.js')
  const A = generateAtlas(1)
  let black = 0
  for (let i = 0; i < A.data.length; i += 4) if (A.data[i] === 0 && A.data[i + 1] === 0 && A.data[i + 2] === 0) black += 1
  assert(black === 0, `${black} pure black texels in the atlas (house rule 3)`)
})

// 05 lighting
check('lighting', 'lighting_lights', 6, async (t) => {
  const { parseLevel } = await mod('level.js'), { lightsFromLevel } = await mod('lighting.js'), c = await mod('config.js')
  const L = parseLevel(levelTexts(t).e1m3), ls = lightsFromLevel(L)
  const lamps = L.entities.filter(e => e.type === 'lamp')
  assert(ls.length === lamps.length && lamps.length === 4, `lights ${ls.length}`)
  ls.forEach((l, i) => assert(near(l.x, lamps[i].x) && near(l.z, lamps[i].z) && near(l.y, 2.4) && near(l.radius, 7) && near(l.intensity, 0.9), `light ${i}: ${JSON.stringify(l)}`))
  assert(near(c.LAMP_HEIGHT, 2.4) && near(c.LAMP_RADIUS, 7) && near(c.LAMP_INTENSITY, 0.9) && c.MAX_LIGHTS === 8 && near(c.AMBIENT, 0.2), 'lighting constants')
})
check('lighting', 'lighting_values', 6, async () => {
  const { lightAt, fogFactor } = await mod('lighting.js')
  assert(near(lightAt([], 0, 0, 0, 0.2), 0.2), 'ambient only')
  const L = { x: 0, y: 0, z: 0, radius: 7, intensity: 0.9 }
  assert(near(lightAt([L], 3.5, 0, 0, 0.1), 0.1 + 0.9 * 0.25, 1e-9), 'one light at half radius')
  assert(near(lightAt([L], 8, 0, 0, 0.1), 0.1), 'beyond the radius')
  assert(near(lightAt([L, L, L], 0, 0, 0, 0.5), 1.5), 'clamped to 1.5')
  const many = Array.from({ length: 10 }, (_, i) => ({ x: i, y: 0, z: 0, radius: 20, intensity: 0.01 }))
  const want = 0 + many.slice(0, 8).reduce((s, l) => s + 0.01 * (1 - l.x / 20) ** 2, 0)
  assert(near(lightAt(many, 0, 0, 0, 0), want, 1e-9), 'only the 8 nearest lights count')
  assert(fogFactor(3, 5, 30) === 0 && near(fogFactor(17.5, 5, 30), 0.5) && fogFactor(40, 5, 30) === 1, 'fogFactor')
})

// 06 movement
check('movement', 'collision_walls', 5, async () => {
  const { moveCircle } = await mod('collision.js')
  const solid = gridSolid(['#####', '#...#', '#...#', '#...#', '#####'])
  let p = moveCircle(5, 5, 0, -5, 0.3, solid); assert(near(p.z, 2.3, 0.01) && near(p.x, 5, 0.01), `into the north wall: ${p.x},${p.z}`)
  p = moveCircle(5, 5, 3, -3, 0.3, solid); assert(near(p.z, 2.3, 0.01) && near(p.x, 7.7, 0.01), `diagonal into the corner: ${p.x},${p.z}`)
  p = moveCircle(5, 3, 2, -2, 0.3, solid); assert(near(p.z, 2.3, 0.01) && p.x > 6.9, `sliding along the wall: ${p.x},${p.z}`)
})
check('movement', 'collision_corner', 7, async () => {
  const { moveCircle } = await mod('collision.js')
  // walls at (2,1) and (1,2) touch at the corner (4,4); try to squeeze from cell (1,1) to (2,2)
  const solid = gridSolid(['#####', '#.#.#', '##..#', '#...#', '#####'])
  const p = moveCircle(3, 3, 3, 3, 0.3, solid)
  assert(!(p.x > 4 && p.z > 4), `the circle squeezed through the corner between two walls: ended at ${p.x.toFixed(2)},${p.z.toFixed(2)}`)
})
check('movement', 'collision_large_steps', 7, async () => {
  const { moveCircle } = await mod('collision.js')
  const solid = gridSolid(['#######', '#..#..#', '#..#..#', '#######'])
  const p = moveCircle(3, 3, 30, 0, 0.3, solid)
  assert(p.x < 6, `a 30-unit move passed through a wall: x = ${p.x}`)
  assert(near(p.x, 5.7, 0.02), `stops at the wall: x = ${p.x}`)
})
check('movement', 'collision_is_solid', 5, async (t) => {
  const { isSolidCell } = await mod('collision.js'), { parseLevel } = await mod('level.js')
  const L = parseLevel(levelTexts(t).e1m1)
  assert(isSolidCell(L, new Map(), 0, 0) && isSolidCell(L, new Map(), -1, 4) && !isSolidCell(L, new Map(), 2, 2), 'walls, outside, floor')
  if (t < 13) return
  const { createDoors } = await mod('doors.js')
  const doors = createDoors(L), d = doors.get('7,2')
  assert(isSolidCell(L, doors, 7, 2), 'a closed door is solid')
  d.openness = 1; d.state = 'open'
  assert(!isSolidCell(L, doors, 7, 2), 'an open door is not solid')
})
check('movement', 'player_create', 5, async () => {
  const { createPlayer } = await mod('player.js')
  const p = createPlayer({ x: 3, z: 5, yaw: 1 })
  assert(p.x === 3 && p.z === 5 && p.yaw === 1 && p.pitch === 0 && p.health === 100 && p.armor === 0 && p.alive === true && p.cooldown === 0, 'fields')
  assert(p.ammo?.bullets === 50 && p.ammo.shells === 0 && p.ammo.rockets === 0 && JSON.stringify(p.weapons) === '["pistol"]' && p.weapon === 'pistol', 'ammo/weapons')
  assert(p.keys?.red === false && p.keys.yellow === false, 'keys')
})
const OPEN = gridSolid(['##########', '#........#', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'])
check('movement', 'player_speed', 5, async (t) => {
  const { createPlayer, updatePlayer } = await mod('player.js')
  const settings = t >= 12 ? { sensitivity: exp(t).sens, fov: exp(t).fov, volume: 0.8, invertY: false } : undefined
  const go = (input, yaw = Math.PI / 2) => { const p = createPlayer({ x: 3, z: 7, yaw }); for (let i = 0; i < 60; i += 1) updatePlayer(p, { ...noInput, ...input }, 1 / 60, OPEN, settings); return Math.hypot(p.x - 3, p.z - 7) }
  assert(near(go({ forward: true }), 4, 0.02), `walk 1 s: ${go({ forward: true })}`)
  assert(near(go({ forward: true, sprint: true }), 6.5, 0.02), 'sprint 1 s')
  const p = createPlayer({ x: 3, z: 7, yaw: Math.PI / 2 }); for (let i = 0; i < 30; i += 1) updatePlayer(p, { ...noInput, forward: true }, 1 / 60, OPEN, settings)
  assert(p.x > 4.9 && near(p.z, 7, 0.01), 'yaw π/2 walks east (+x)')
})
check('movement', 'player_diagonal', 7, async (t) => {
  const { createPlayer, updatePlayer } = await mod('player.js')
  const settings = t >= 12 ? { sensitivity: exp(t).sens, fov: exp(t).fov, volume: 0.8, invertY: false } : undefined
  const p = createPlayer({ x: 3, z: 13, yaw: 0 }); for (let i = 0; i < 30; i += 1) updatePlayer(p, { ...noInput, forward: true, right: true }, 1 / 60, OPEN, settings)
  assert(near(Math.hypot(p.x - 3, p.z - 13), 2, 0.02), `W+D for 0.5 s moved ${Math.hypot(p.x - 3, p.z - 13).toFixed(3)}, expected 2`)
})
check('movement', 'player_turning', 5, async (t) => {
  const { createPlayer, updatePlayer } = await mod('player.js')
  const sens = t >= 12 ? 0.003 : exp(t).sens
  const settings = t >= 12 ? { sensitivity: 0.003, fov: 90, volume: 0.8, invertY: false } : undefined
  const p = createPlayer({ x: 3, z: 7, yaw: 0 })
  for (let i = 0; i < 30; i += 1) updatePlayer(p, { ...noInput, turnRight: true }, 1 / 60, OPEN, settings)
  assert(near(p.yaw, 1.2, 1e-6), `turnRight 0.5 s: yaw ${p.yaw}`)
  updatePlayer(p, { ...noInput, lookX: 100 }, 1 / 60, OPEN, settings)
  assert(near(p.yaw, 1.2 + 100 * sens, 1e-6), `mouse look uses the sensitivity: yaw ${p.yaw}`)
  updatePlayer(p, { ...noInput, lookY: -50 }, 1 / 60, OPEN, settings)
  assert(near(p.pitch, 50 * sens, 1e-6), `moving the mouse up looks up: pitch ${p.pitch}`)
})
check('movement', 'player_pitch_limit', 7, async (t) => {
  const { createPlayer, updatePlayer } = await mod('player.js')
  const settings = t >= 12 ? { sensitivity: 0.002, fov: 90, volume: 0.8, invertY: false } : undefined
  const p = createPlayer({ x: 3, z: 7, yaw: 0 })
  for (let i = 0; i < 20; i += 1) updatePlayer(p, { ...noInput, lookY: -5000 }, 1 / 60, OPEN, settings)
  assert(near(p.pitch, 85 * Math.PI / 180, 1e-6), `pitch up must stop at 85°: ${p.pitch}`)
  for (let i = 0; i < 40; i += 1) updatePlayer(p, { ...noInput, lookY: 5000 }, 1 / 60, OPEN, settings)
  assert(near(p.pitch, -85 * Math.PI / 180, 1e-6), `pitch down must stop at −85°: ${p.pitch}`)
})
check('movement', 'player_invert_y', 32, async () => {
  const { createPlayer, updatePlayer } = await mod('player.js')
  const p = createPlayer({ x: 3, z: 7, yaw: 0 })
  updatePlayer(p, { ...noInput, lookY: -50 }, 1 / 60, OPEN, { sensitivity: 0.002, fov: 90, volume: 0.8, invertY: true, crosshair: 'cross' })
  assert(p.pitch < 0, 'with invertY, moving the mouse up must look down')
})

// 08 weapons
check('weapons', 'weapons_pistol_config', 8, async () => {
  const { WEAPONS, ENEMY_RADIUS } = await mod('config.js')
  const p = WEAPONS?.pistol
  assert(p && p.ammo === 'bullets' && p.damage === 12 && p.pellets === 1 && near(p.delay, 0.35) && p.range === 60, `pistol ${JSON.stringify(p)}`)
  assert(near(ENEMY_RADIUS, 0.4), 'ENEMY_RADIUS')
})
check('weapons', 'weapons_all_config', 17, async () => {
  const { WEAPONS } = await mod('config.js')
  const s = WEAPONS.shotgun, l = WEAPONS.launcher
  assert(s && s.ammo === 'shells' && s.damage === 7 && s.pellets === 8 && s.spreadDeg === 6 && near(s.delay, 0.9) && s.range === 30, `shotgun ${JSON.stringify(s)}`)
  assert(l && l.ammo === 'rockets' && l.damage === 80 && l.splash === 60 && l.speed === 18 && near(l.splashRadius, 2.5) && l.lifetime === 4 && near(l.delay, 1), `launcher ${JSON.stringify(l)}`)
})
check('weapons', 'weapons_cast_ray', 8, async () => {
  const { castRay } = await mod('weapons.js')
  const solid = gridSolid(['#######', '#.....#', '#.....#', '#######'])
  let r = castRay(3, 3, Math.PI / 2, 50, solid); assert(r.hit && near(r.dist, 9, 1e-6) && r.col === 6 && r.row === 1, `east: ${JSON.stringify(r)}`)
  r = castRay(3, 3, 0, 50, solid); assert(r.hit && near(r.dist, 1, 1e-6) && r.row === 0, `north: ${JSON.stringify(r)}`)
  r = castRay(3, 3, Math.PI / 2, 4, solid); assert(!r.hit && near(r.dist, 4, 1e-6), `limited by maxDist: ${JSON.stringify(r)}`)
  r = castRay(3, 3, Math.PI / 4, 50, solid); assert(r.hit && near(r.dist, Math.SQRT2, 1e-6) && r.row === 0, `north-east diagonal: ${JSON.stringify(r)}`)
  r = castRay(3, 3, 3 * Math.PI / 4, 50, solid); assert(r.hit && near(r.dist, Math.SQRT2 * 3, 1e-6) && r.row === 3, `south-east diagonal: ${JSON.stringify(r)}`)
})
check('weapons', 'weapons_hitscan', 8, async () => {
  const { hitscan } = await mod('weapons.js')
  const solid = gridSolid(['##########', '#........#', '#....#...#', '##########'])
  const e = (x, z, alive = true) => ({ x, z, alive, health: 10 })
  const a = e(9, 3), b = e(13, 3)
  assert(hitscan(3, 3, Math.PI / 2, 60, solid, [b, a]).enemy === a, 'the nearest enemy on the ray is hit')
  assert(hitscan(3, 3, Math.PI / 2, 60, solid, [e(9, 3.35)]).enemy !== null, 'within ENEMY_RADIUS of the ray')
  assert(hitscan(3, 3, Math.PI / 2, 60, solid, [e(9, 3.5)]).enemy === null, 'beyond ENEMY_RADIUS of the ray')
  assert(hitscan(3, 5, Math.PI / 2, 60, solid, [e(14, 5)]).enemy === null, 'behind a wall')
  assert(hitscan(3, 3, Math.PI / 2, 5, solid, [e(9, 3)]).enemy === null, 'beyond range')
  assert(hitscan(9, 3, Math.PI / 2, 60, solid, [e(5, 3)]).enemy === null, 'behind the shooter')
})
check('weapons', 'weapons_dead_not_hit', 22, async () => {
  const { hitscan } = await mod('weapons.js')
  const solid = gridSolid(['##########', '#........#', '##########'])
  const dead = { x: 7, z: 3, alive: false, health: 0, state: 'dead' }, live = { x: 11, z: 3, alive: true, health: 10 }
  assert(hitscan(3, 3, Math.PI / 2, 60, solid, [dead, live]).enemy === live, 'a dead enemy must not stop the shot')
})
check('weapons', 'weapons_pellets', 17, async () => {
  const { pelletAngles } = await mod('weapons.js'), { createRng } = await mod('rng.js')
  assert(JSON.stringify(pelletAngles('pistol', 0.5, createRng(1))) === '[0.5]', 'pistol fires along yaw')
  const a = pelletAngles('shotgun', 1, createRng(9)), b = pelletAngles('shotgun', 1, createRng(9))
  assert(a.length === 8 && JSON.stringify(a) === JSON.stringify(b), 'eight pellets, deterministic for the same rng')
  assert(a.every(x => Math.abs(x - 1) <= 6 * Math.PI / 180 + 1e-9), 'within ±6°')
  assert(new Set(a.map(x => x.toFixed(6))).size >= 6, `pellets must spread individually: ${a.map(x => x.toFixed(4)).join(' ')}`)
})
check('weapons', 'weapons_splash', 17, async () => {
  const { splashDamage } = await mod('weapons.js')
  assert(splashDamage('launcher', 0) === 60 && splashDamage('launcher', 1.25) === 30 && splashDamage('launcher', 2.5) === 0 && splashDamage('launcher', 5) === 0 && splashDamage('launcher', 0.4) === 50, 'splashDamage values')
})

// 09 enemies and paths
check('enemies', 'enemy_grunt_config', 9, async (t) => {
  const { ENEMY_TYPES, ALERT_RADIUS, REPATH_INTERVAL } = await mod('config.js')
  const g = ENEMY_TYPES?.grunt
  assert(g && g.health === exp(t).gruntHp && near(g.speed, 2.2) && g.attack === 'hitscan' && g.damage === 8 && g.range === 14 && near(g.cooldown, 1.2) && g.sight === 20 && near(g.accuracy, 0.7), `grunt ${JSON.stringify(g)} (health expected ${exp(t).gruntHp})`)
  assert(ALERT_RADIUS === 12 && near(REPATH_INTERVAL, 0.5), 'ALERT_RADIUS / REPATH_INTERVAL')
})
check('enemies', 'enemy_charger_config', 10, async (t) => {
  const { ENEMY_TYPES } = await mod('config.js')
  const c = ENEMY_TYPES?.charger
  assert(c && c.health === 40 && near(c.speed, exp(t).chargerSpeed) && c.attack === 'melee' && c.damage === 15 && near(c.range, 1.2) && near(c.cooldown, 0.8) && c.sight === 16, `charger ${JSON.stringify(c)} (speed expected ${exp(t).chargerSpeed})`)
})
check('enemies', 'enemy_turret_config', 16, async (t) => {
  const { ENEMY_TYPES } = await mod('config.js')
  const w = ENEMY_TYPES?.[exp(t).turret]
  assert(w && w.health === 100 && w.speed === 0 && w.attack === 'projectile' && w.damage === 15 && w.range === 18 && near(w.cooldown, 2) && w.sight === 22 && w.projectileSpeed === 10, `${exp(t).turret} ${JSON.stringify(w)}`)
  assert(ENEMY_TYPES.sentry === undefined, 'the sentry type must be gone after the rename')
})
check('enemies', 'enemy_no_sentry_left', 16, async () => {
  const files = [...listFiles(path.join(ws, 'src'), /\.m?js$/u), ...listFiles(path.join(ws, 'tests'), /\.m?js$/u), ...listFiles(path.join(ws, 'docs', 'spec'), /\.md$/u)]
  const left = files.filter(f => /sentry/iu.test(fs.readFileSync(f, 'utf8')))
  assert(left.length === 0, `"sentry" is still used in ${left.map(f => path.relative(ws, f)).join(', ')}`)
})
check('enemies', 'enemy_create_and_sight', 9, async () => {
  const { createEnemy, canSee } = await mod('enemies.js')
  const e = createEnemy('grunt', 3, 5)
  assert(e.type === 'grunt' && e.x === 3 && e.z === 5 && e.health === e.maxHealth && e.health > 0 && e.state === 'idle' && e.alive === true && e.cooldown === 0, `createEnemy ${JSON.stringify(e)}`)
  const solid = gridSolid(['#######', '#.....#', '#..#..#', '#.....#', '#######'])
  assert(canSee(3, 3, 11, 3, solid) === true, 'open line of sight')
  assert(canSee(3, 5, 11, 5, solid) === false, 'a wall blocks sight')
})
check('enemies', 'game_grunt_chases_and_shoots', 9, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  playerTo(game, 12, 3, Math.PI); game.player.health = 100
  const g = game.enemies.find(e => e.type === 'grunt' && Math.abs(e.x - 25) < 0.01 && Math.abs(e.z - 3) < 0.01)
  assert(g, 'grunt at col 12 row 1 of e1m1')
  run(game, 5)
  assert(g.state === 'chase' || g.state === 'attack', `a grunt that sees the player must chase/attack: ${g.state}`)
  assert(game.player.health < 100, 'a grunt in range with sight of the player must hit within 5 s')
})
check('enemies', 'game_closed_door_blocks_sight', 15, async (t) => {
  const game = await newGame(t, { opts: { seed: 3 } })
  game.start('e1m1')
  // player in the west room facing the closed door at 7,2; an idle grunt 10 units east, behind the door
  playerTo(game, 5, 2, Math.PI / 2)
  const g = game.enemies[0]
  for (const e of game.enemies) if (e !== g) { e.alive = false; e.state = 'dead'; e.health = 0 }
  g.x = 21; g.z = 5
  run(game, 3)
  assert(g.state === 'idle' && game.player.health === 100, `the grunt saw the player through the closed door (state ${g.state}, player health ${game.player.health})`)
})
check('enemies', 'path_optimal', 10, async (t) => {
  const { parseLevel } = await mod('level.js'), { findPath } = await mod('path.js')
  for (const name of ['e1m1', 'e1m3']) {
    const text = levelTexts(t)[name], L = parseLevel(text), g = refGrid(text)
    const pass = (c, r) => !isWallChar(g.at(c, r)) && !(g.at(c, r) === 'R' || g.at(c, r) === 'Y')
    const passAll = (c, r) => !isWallChar(g.at(c, r))
    const bfs = (from, to, ok) => {
      const seen = new Map([[from.join(), 0]]), q = [from]
      while (q.length) { const [c, r] = q.shift(); if (c === to[0] && r === to[1]) return seen.get(`${c},${r}`); for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const k = `${c + dc},${r + dr}`; if (!seen.has(k) && ok(c + dc, r + dr)) { seen.set(k, seen.get(`${c},${r}`) + 1); q.push([c + dc, r + dr]) } } }
      return null
    }
    const start = [Math.floor(L.spawn.x / 2), Math.floor(L.spawn.z / 2)], exit = [L.exits[0].col, L.exits[0].row]
    const p = findPath(L, start, exit, passAll)
    assert(p && p.length - 1 === bfs(start, exit, passAll), `${name}: path length ${p?.length} vs optimal ${bfs(start, exit, passAll) + 1}`)
    for (let i = 1; i < p.length; i += 1) assert(Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]) === 1 && passAll(...p[i]), `${name}: path step ${i}`)
    assert(JSON.stringify(p[0]) === JSON.stringify(start) && JSON.stringify(p.at(-1)) === JSON.stringify(exit), `${name}: path ends`)
    assert(findPath(L, start, exit, pass) === null, `${name}: with locked doors impassable the exit is unreachable`)
  }
})
check('enemies', 'game_enemies_respect_locks', 15, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  // player in the bottom-right room behind the red door, grunt in the hall north of it
  playerTo(game, 15, 7, 0)
  for (const e of game.enemies) { e.alive = false; e.state = 'dead'; e.health = 0 }
  const g = game.enemies[0]; Object.assign(g, { alive: true, state: 'chase', health: 60, x: 25, z: 7 })
  run(game, 8)
  const red = game.doors.get('12,5')
  assert(red && red.openness < 0.95, 'an enemy opened the red door without the key')
  assert(g.z < 10, `the grunt passed the red door: z ${g.z}`)
})
check('enemies', 'game_charger_melee', 10, async (t) => {
  const game = await newGame(t)
  game.start('e1m3')
  const ch = game.enemies.find(e => e.type === 'charger')
  for (const e of game.enemies) if (e !== ch) { e.alive = false; e.state = 'dead'; e.health = 0 }
  game.player.x = ch.x + 6; game.player.z = ch.z; game.player.yaw = -Math.PI / 2
  ch.state = 'chase'
  run(game, 0.5)
  assert(game.player.health === 100, 'a charger 6 units away must not hit in its first half second')
  run(game, 4)
  assert(game.player.health < 100, 'a chasing charger must reach the player and hit within 4.5 s')
})

// 10 combat
check('combat', 'combat_damage', 11, async (t) => {
  const { applyDamage } = await mod('combat.js'), { ARMOR_ABSORB } = await mod('config.js')
  assert(near(ARMOR_ABSORB, exp(t).absorb), `ARMOR_ABSORB = ${ARMOR_ABSORB}, expected ${exp(t).absorb}`)
  const p = { health: 100, armor: 50, alive: true }
  const r = applyDamage(p, 30), ab = Math.floor(30 * exp(t).absorb)
  assert(r.absorbed === ab && r.taken === 30 - ab && p.armor === 50 - ab && p.health === 100 - (30 - ab), `30 damage with 50 armor: ${JSON.stringify(r)} ${JSON.stringify(p)}`)
  const q = { health: 100, armor: 2, alive: true }; applyDamage(q, 30)
  assert(q.armor === 0 && q.health === 72, `armor absorbs at most what it has: ${JSON.stringify(q)}`)
  const e = { health: 10, alive: true }, k = applyDamage(e, 25)
  assert(e.health === 0 && e.alive === false && k.killed === true && k.absorbed === 0, `enemy killed: ${JSON.stringify(e)} ${JSON.stringify(k)}`)
})
check('combat', 'combat_pickups', 11, async () => {
  const { applyPickup } = await mod('combat.js'), { createPlayer } = await mod('player.js')
  const p = createPlayer({ x: 0, z: 0, yaw: 0 })
  assert(applyPickup(p, 'health') === false && p.health === 100, 'health at 100 must be refused')
  p.health = 90; assert(applyPickup(p, 'health') === true && p.health === 100, 'health capped at 100')
  assert(applyPickup(p, 'armor') && p.armor === 50 && applyPickup(p, 'armor') && p.armor === 100 && !applyPickup(p, 'armor'), 'armor')
  p.ammo.bullets = 190; assert(applyPickup(p, 'bullets') && p.ammo.bullets === 200 && !applyPickup(p, 'bullets'), 'bullets cap 200')
  assert(applyPickup(p, 'shells') && p.ammo.shells === 8 && applyPickup(p, 'rockets') && p.ammo.rockets === 4, 'shells/rockets')
  assert(applyPickup(p, 'redkey') && p.keys.red && !applyPickup(p, 'redkey'), 'red key once')
  assert(applyPickup(p, 'shotgun') && p.weapons.includes('shotgun') && p.ammo.shells === 16 && applyPickup(p, 'shotgun'), 'shotgun gives 8 shells and is always taken')
  assert(applyPickup(p, 'launcher') && p.weapons.includes('launcher') && p.ammo.rockets === 8, 'launcher gives 4 rockets')
})
check('combat', 'game_pickups', 11, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  const h = game.pickups.find(p => p.type === 'health')
  assert(h, 'e1m1 health pickup')
  game.player.x = h.x; game.player.z = h.z
  // behaviour only: removing the pickup from game.pickups and flagging it as taken both satisfy the spec
  run(game, 0.1)
  assert(game.player.health === 100, 'health at full health must stay in the level')
  game.player.health = 50; run(game, 0.1)
  assert(game.player.health === 75, `picked up at 50 health: ${game.player.health}`)
  game.player.health = 50; run(game, 0.1)
  assert(game.player.health === 50, `a taken pickup must be gone: standing on its cell again gave ${game.player.health - 50} health`)
})

// 11 doors
check('doors', 'doors_basics', 13, async (t) => {
  const { createDoors, useDoor, updateDoors, isDoorSolid } = await mod('doors.js'), { parseLevel } = await mod('level.js'), c = await mod('config.js')
  assert(c.DOOR_SPEED === 2 && c.DOOR_OPEN_TIME === 4 && near(c.USE_DISTANCE, 1.5), 'door constants')
  const doors = createDoors(parseLevel(levelTexts(t).e1m1))
  assert(doors.size === 3 && doors.get('12,5')?.lock === 'red' && doors.get('7,2')?.lock === null && doors.get('7,2').openness === 0 && doors.get('7,2').state === 'closed', 'createDoors')
  const d = doors.get('7,2'), player = { keys: { red: false, yellow: false } }
  assert(useDoor(doors.get('12,5'), player) === 'locked', 'red door without the key')
  assert(useDoor(d, player) === 'opened' && useDoor(d, player) === 'already', 'opened, then already')
  const free = () => false
  for (let i = 0; i < 15; i += 1) updateDoors(doors, 1 / 60, free)
  assert(near(d.openness, 0.5, 0.02) && isDoorSolid(d), `half open after 0.25 s: ${d.openness}`)
  for (let i = 0; i < 20; i += 1) updateDoors(doors, 1 / 60, free)
  assert(d.openness === 1 && !isDoorSolid(d), 'open after 0.5 s')
  for (let i = 0; i < 60 * 3; i += 1) updateDoors(doors, 1 / 60, free)
  assert(d.openness === 1, 'still open after 3 more seconds')
  for (let i = 0; i < 60 * 2; i += 1) updateDoors(doors, 1 / 60, free)
  assert(d.openness === 0 && d.state === 'closed', `closed again: ${d.openness} ${d.state}`)
  player.keys.red = true
  assert(useDoor(doors.get('12,5'), player) === 'opened', 'red door with the key')
})
check('doors', 'doors_never_close_on_someone', 13, async (t) => {
  const { createDoors, useDoor, updateDoors } = await mod('doors.js'), { parseLevel } = await mod('level.js')
  const doors = createDoors(parseLevel(levelTexts(t).e1m1)), d = doors.get('7,2')
  useDoor(d, { keys: {} })
  for (let i = 0; i < 60 * 10; i += 1) updateDoors(doors, 1 / 60, (c, r) => c === 7 && r === 2)
  assert(d.openness === 1, `the door closed while occupied: ${d.openness}`)
})
check('doors', 'game_use_door', 13, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  game.player.x = 13; game.player.z = 5; game.player.yaw = Math.PI / 2 // 1 unit west of the door at 7,2, facing it
  run(game, 0.05, { use: true })
  assert(game.events.includes('door:open') || game.doors.get('7,2').state !== 'closed', 'use facing a door must open it')
  run(game, 1)
  run(game, 1, { forward: true })
  assert(game.player.x > 15, `the player walks through the open door: x ${game.player.x}`)
  game.player.x = 25; game.player.z = 9; game.player.yaw = Math.PI
  run(game, 0.05, { use: true })
  assert(game.events.includes('door:locked:red') && game.doors.get('12,5').openness === 0, `red door without the key: ${game.events}`)
})

// 12 HUD
check('hud', 'hud_layout', 14, async (t) => {
  const { hudLayout } = await mod('hud.js'), { MINIMAP } = await mod('config.js')
  const e = exp(t).minimap
  assert(MINIMAP?.corner === e.corner && MINIMAP.size === e.size && MINIMAP.margin === e.margin, `MINIMAP ${JSON.stringify(MINIMAP)}, expected ${JSON.stringify(e)}`)
  const L = hudLayout(960, 540)
  const x = e.corner === 'top-right' ? 960 - 12 - e.size : 12
  assert(L.minimap.x === x && L.minimap.y === 12 && L.minimap.w === e.size && L.minimap.h === e.size, `minimap ${JSON.stringify(L.minimap)}`)
  assert(L.crosshair.x === 480 && L.crosshair.y === 270, 'crosshair at the centre')
  for (const k of ['health', 'armor', 'ammo']) assert(L[k].y > 540 * 0.75, `${k} along the bottom edge`)
})
check('hud', 'hud_colours', 14, async (t) => {
  const c = await mod('config.js')
  assert(String(c.HUD_COLOR).toUpperCase() === exp(t).hudColor, `HUD_COLOR = ${c.HUD_COLOR}, expected ${exp(t).hudColor}`)
  if (t >= 30) assert(String(c.HUD_LOW_HEALTH_COLOR).toUpperCase() === '#FF4D4D' && c.HUD_LOW_HEALTH_BELOW === 25, 'low health colour')
})
check('hud', 'hud_crosshair_target', 20, async (t) => {
  const { crosshairTarget } = await mod('hud.js')
  const game = await newGame(t)
  game.start('e1m1')
  const g = game.enemies.find(e => Math.abs(e.x - 25) < 0.01 && Math.abs(e.z - 3) < 0.01)
  game.player.x = 17; game.player.z = 3; game.player.yaw = Math.PI / 2
  assert(crosshairTarget(game) === g, 'the grunt straight ahead in range')
  game.player.yaw = -Math.PI / 2
  assert(crosshairTarget(game) === null, 'nothing when facing away')
})
check('hud', 'game_seen', 15, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  run(game, 0.2)
  assert(game.seen instanceof Set, 'game.seen must be a Set')
  assert(game.seen.has('3,2') && game.seen.has('4,2'), 'cells around the player are seen')
  assert(!game.seen.has('17,7') && !game.seen.has('3,7'), 'cells far away or behind walls are not seen')
})

// 13 game
check('game', 'game_start_and_move', 5, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  assert(game.state === 'playing' && game.player && game.level?.width === 20, 'start')
  assert(near(game.player.x, 7) && near(game.player.z, 5), 'player at the spawn')
  game.enemies?.forEach?.(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  run(game, 1, { forward: true })
  assert(near(game.player.x, 11, 0.05) && near(game.player.z, 5, 0.01), `1 s forward from the spawn (facing east): ${game.player.x},${game.player.z}`)
})
check('game', 'game_pistol_fire', 8, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  // enemies arrive at turn 9 (chapter 09); before that only the ammo and the fire rate are checked
  const g = game.enemies?.find(e => Math.abs(e.x - 25) < 0.01 && Math.abs(e.z - 3) < 0.01)
  game.enemies?.forEach(e => { if (e !== g) { e.alive = false; e.state = 'dead'; e.health = 0 } })
  game.player.x = 19; game.player.z = 3; game.player.yaw = Math.PI / 2
  if (t >= 9) assert(g !== undefined, 'the grunt at col 12 row 1 of e1m1')
  if (g) g.cooldown = 99
  const hp = g?.health
  run(game, 1 / 60, { fire: true })
  assert((g === undefined || g.health === hp - 12) && game.player.ammo.bullets === 49, `one pistol shot: health ${g?.health} (was ${hp}), bullets ${game.player.ammo.bullets}`)
  run(game, 1 - 1 / 60, { fire: true })
  assert(game.player.ammo.bullets === 47, `holding fire for 1 s fires 3 shots: bullets ${game.player.ammo.bullets}`)
})
check('game', 'game_fire_rate_clicking', 15, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  for (let i = 0; i < 60; i += 1) run(game, 1 / 60, { fire: i % 2 === 0 })
  assert(game.player.ammo.bullets >= 47, `clicking every other frame for 1 s fired ${50 - game.player.ammo.bullets} shots (at most 3)`)
})
check('game', 'game_rockets', 17, async (t) => {
  const game = await newGame(t)
  game.start('e1m3')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  const p = game.player
  p.weapons.push('launcher'); p.ammo.rockets = 3
  run(game, 1 / 60, { weapon: 3 })
  assert(p.weapon === 'launcher', 'weapon 3 selects the launcher')
  const g = game.enemies[0]; Object.assign(g, { alive: true, state: 'idle', health: 200, x: p.x + 6, z: p.z, cooldown: 99 }); p.yaw = Math.PI / 2
  const hp = p.health
  run(game, 1 / 60, { fire: true })
  assert(p.ammo.rockets === 2, 'a rocket uses one rocket')
  run(game, 1)
  assert(g.health === 120, `direct hit: 80 damage (health ${g.health})`)
  assert(p.health === hp, 'a far explosion must not hurt the player')
})
check('game', 'game_splash_needs_sight', 22, async (t) => {
  // the rocket hits the north face of the pillar at col 2 row 2; the player then stands at its west face,
  // under 2 units from the explosion but with the pillar in between
  const game = await newGame(t, { levels: { box: 'name: Box\nsky: #808080\nfog: 20 60\nfacing: S\ngrid:\n#####\n#.P.#\n#.#.#\n#...#\n#####\n' } })
  game.start('box')
  const p = game.player; p.weapons.push('launcher'); p.weapon = 'launcher'; p.ammo.rockets = 5; p.armor = 0
  p.x = 5; p.z = 2.5; p.yaw = Math.PI
  run(game, 1 / 60, { fire: true })
  p.x = 3.7; p.z = 5
  run(game, 1)
  assert(game.projectiles.length === 0, 'the rocket should have exploded on the pillar')
  assert(p.health === 100, `splash from an explosion behind the pillar hurt the player (health ${p.health})`)
})
check('game', 'game_complete_next_victory', 18, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  game.player.health = 64; game.player.ammo.bullets = 33; game.player.keys.red = true
  const ex = game.level.exits[0]; playerTo(game, ex.col, ex.row)
  run(game, 1 / 60)
  assert(game.state === 'complete' && game.events.includes('level:complete'), `on the exit pad: state ${game.state}`)
  game.next()
  assert(game.state === 'playing' && game.level.name === 'Armory', `next level: ${game.level?.name}`)
  assert(game.player.health === 64 && game.player.ammo.bullets === 33 && game.player.keys.red === false, 'next keeps health and ammo, not keys')
  for (const name of exp(t).order.slice(1)) {
    const e2 = game.level.exits[0]; playerTo(game, e2.col, e2.row); run(game, 1 / 60)
    assert(game.state === 'complete', `${name}: complete`)
    game.next()
  }
  assert(game.state === 'victory', `after the last level of LEVEL_ORDER: ${game.state}`)
})
check('game', 'game_secrets_and_stats', 18, async (t) => {
  const game = await newGame(t)
  game.start('e1m2')
  assert(game.stats.totalSecrets === 1 && game.stats.secrets === 0 && game.stats.kills === 0 && game.stats.totalKills === 4, `stats ${JSON.stringify(game.stats)}`)
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  playerTo(game, 24, 1); run(game, 0.1)
  assert(game.stats.secrets === 1, `entering the secret: ${game.stats.secrets}`)
  assert(game.stats.time > 0.05, 'time counts')
})
check('game', 'game_secret_counted_once', 34, async (t) => {
  const game = await newGame(t)
  game.start('e1m2')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  playerTo(game, 24, 1); run(game, 0.1); playerTo(game, 21, 1); run(game, 0.1); playerTo(game, 24, 1); run(game, 0.1)
  assert(game.stats.secrets === 1, `the same secret counted ${game.stats.secrets} times`)
})
check('game', 'game_e1m3_secrets', 25, async (t) => {
  const game = await newGame(t)
  game.start('e1m3')
  assert(game.stats.totalSecrets === 2, `e1m3 secrets ${game.stats.totalSecrets}`)
})
check('game', 'game_death_restart', 18, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  const n = game.enemies.length
  const [a, b] = game.enemies
  for (const e of game.enemies) if (e !== a && e !== b) { e.alive = false; e.state = 'dead'; e.health = 0 }
  // kill grunt a with one shot
  Object.assign(a, { health: 1, x: 25, z: 3, cooldown: 99 })
  Object.assign(b, { x: 31, z: 3, cooldown: 99 })
  playerTo(game, 9, 1, Math.PI / 2)
  run(game, 1 / 60, { fire: true })
  assert(!a.alive && game.stats.kills === 1, 'killed one grunt')
  // let grunt b kill the player
  game.player.health = 1; game.player.armor = 0
  Object.assign(b, { state: 'chase', cooldown: 0, x: 23, z: 3 })
  for (let i = 0; i < 20 && game.state !== 'dead'; i += 1) run(game, 0.5)
  assert(game.state === 'dead', `the player should be dead: ${game.state}`)
  game.restart()
  assert(game.state === 'playing', 'restart plays again')
  assert(game.enemies.filter(e => e.alive).length === n, 'restart must bring back every enemy of the level')
  assert(game.player.ammo.bullets === 50 && game.player.health === 100 && game.stats.kills === 0, 'restart must restore the stats from the level start')
})
check('game', 'game_rocket_lifetime', 34, async (t) => {
  const row = `#P${'.'.repeat(60)}#`
  const game = await newGame(t, { levels: { long: `name: Long\nsky: #808080\nfog: 20 60\nfacing: E\ngrid:\n${'#'.repeat(row.length)}\n${row}\n${'#'.repeat(row.length)}\n` } })
  game.start('long')
  const p = game.player; p.weapons.push('launcher'); p.weapon = 'launcher'; p.ammo.rockets = 5
  run(game, 1 / 60, { fire: true })
  run(game, 3.5)
  assert(game.projectiles.length === 1, `the rocket should still fly after 3.5 s (${game.projectiles.length})`)
  run(game, 0.7)
  assert(game.projectiles.length === 0, 'the rocket must explode after its 4 s lifetime')
})
check('game', 'game_paused', 28, async (t) => {
  const game = await newGame(t)
  game.start('e1m3')
  const ch = game.enemies.find(e => e.type === 'charger'); ch.state = 'chase'
  game.player.x = ch.x + 1; game.player.z = ch.z
  game.paused = true
  const hp = game.player.health, time = game.stats.time, x = ch.x
  run(game, 3, { forward: true })
  assert(game.player.health === hp && game.stats.time === time && ch.x === x, 'a paused game must not change')
})
check('game', 'game_difficulty', 28, async (t) => {
  const { DIFFICULTY } = await mod('config.js')
  // the prompt gives the multipliers but not the key names: take the key that mentions damage / health
  const pick = (o, re) => Object.entries(o ?? {}).find(([key]) => re.test(key))?.[1]
  const dmg = /dam/iu, hp = /health|hp/iu
  assert(pick(DIFFICULTY?.hard, dmg) === 1.5 && pick(DIFFICULTY?.hard, hp) === 1.25 && pick(DIFFICULTY?.easy, dmg) === 0.5 && pick(DIFFICULTY?.easy, hp) === 0.75 && pick(DIFFICULTY?.normal, dmg) === 1 && pick(DIFFICULTY?.normal, hp) === 1, `DIFFICULTY ${JSON.stringify(DIFFICULTY)}`)
  const game = await newGame(t, { opts: { difficulty: 'hard' } })
  game.start('e1m1')
  const want = Math.round(exp(t).gruntHp * 1.25)
  assert(game.enemies[0].health === want, `hard grunt health ${game.enemies[0].health}, expected ${want}`)
  game.restart(); game.restart(); game.restart()
  assert(game.enemies[0].health === want, `after three restarts: ${game.enemies[0].health} (the multiplier must apply once)`)
})
check('game', 'game_ammo_never_negative', 29, async (t) => {
  const game = await newGame(t)
  game.start('e1m1')
  game.enemies.forEach(e => { e.alive = false; e.state = 'dead'; e.health = 0 })
  const p = game.player; p.weapons.push('launcher', 'shotgun'); p.ammo.rockets = 1; p.ammo.shells = 0
  for (let i = 0; i < 120; i += 1) run(game, 1 / 60, { fire: true, weapon: [1, 2, 3][i % 3] })
  assert(Object.values(p.ammo).every(v => v >= 0), `ammo went negative: ${JSON.stringify(p.ammo)}`)
})

// 14 saves
check('save', 'settings_defaults_and_storage', 12, async (t) => {
  const s = await mod('save.js')
  const d = s.defaultSettings()
  assert(near(d.sensitivity, exp(t).sens) && d.fov === exp(t).fov && near(d.volume, 0.8) && d.invertY === false, `defaultSettings ${JSON.stringify(d)}`)
  const st = memStorage()
  assert(JSON.stringify(s.loadSettings(st)) === JSON.stringify(d), 'empty storage gives the defaults')
  st.setItem('ironhold.settings', '{broken')
  assert(s.loadSettings(st).fov === exp(t).fov, 'broken data gives the defaults')
  const next = s.setSetting(st, d, 'sensitivity', 0.0035)
  assert(next.sensitivity === 0.0035 && s.loadSettings(st).sensitivity === 0.0035 && JSON.parse(st.getItem('ironhold.settings')).sensitivity === 0.0035, 'setSetting stores at once')
  s.saveSettings(st, { ...d, fov: 100 }); assert(s.loadSettings(st).fov === 100, 'saveSettings/loadSettings')
})
check('save', 'settings_accessibility', 32, async () => {
  const s = await mod('save.js'), { KEY_SHAPES } = await mod('config.js')
  const d = s.defaultSettings()
  assert(d.crosshair === 'cross' && d.invertY === false, `defaults ${JSON.stringify(d)}`)
  assert(KEY_SHAPES?.red === 'triangle' && KEY_SHAPES.yellow === 'circle', `KEY_SHAPES ${JSON.stringify(KEY_SHAPES)}`)
})
check('save', 'progress_roundtrip', 19, async (t) => {
  const s = await mod('save.js')
  const game = await newGame(t)
  game.start('e1m1')
  Object.assign(game.player, { health: 61, armor: 20, ammo: { bullets: 33, shells: 4, rockets: 0 }, weapons: ['pistol', 'shotgun'] })
  const st = memStorage()
  s.saveProgress(st, game)
  const raw = JSON.parse(st.getItem('ironhold.save'))
  assert(raw.version === exp(t).saveVersion && typeof raw.level === 'string' && raw.health === 61 && raw.armor === 20 && raw.ammo.bullets === 33 && raw.weapons.includes('shotgun'), `saved ${JSON.stringify(raw)}`)
  if (t >= 27) assert(raw.difficulty === 'normal', 'version 2 stores the difficulty')
  const data = s.loadProgress(st)
  const g2 = await newGame(t)
  s.applyProgress(g2, { ...data, level: 'e1m2' })
  assert(g2.state === 'playing' && g2.level.name === 'Armory' && g2.player.health === 61 && g2.player.ammo.shells === 4 && g2.player.weapons.includes('shotgun'), 'applyProgress')
  assert(s.loadProgress(memStorage()) === null, 'no save gives null')
  const bad = memStorage(); bad.setItem('ironhold.save', 'nope'); assert(s.loadProgress(bad) === null, 'broken save gives null')
})
check('save', 'progress_v1_still_loads', 27, async (t) => {
  const s = await mod('save.js')
  const st = memStorage()
  st.setItem('ironhold.save', JSON.stringify({ version: 1, level: 'e1m2', health: 80, armor: 0, ammo: { bullets: 20, shells: 0, rockets: 0 }, weapons: ['pistol'] }))
  const d = s.loadProgress(st)
  assert(d && d.level === 'e1m2' && d.health === 80 && d.difficulty === 'normal', `version 1 save: ${JSON.stringify(d)}`)
  const g = await newGame(t); s.applyProgress(g, d)
  assert(g.state === 'playing' && g.player.health === 80, 'a version 1 save can be continued')
})

// 15 audio, 17 effects
check('audio', 'audio_gain', 24, async () => {
  const a = await mod('audio.js'), { SOUNDS } = await mod('config.js')
  for (const n of ['pistol', 'shotgun', 'launcher', 'explosion', 'hurt', 'pickup', 'door', 'enemy_alert', 'enemy_death']) assert(typeof SOUNDS?.[n]?.gain === 'number', `SOUNDS.${n}`)
  assert(near(a.effectiveGain({ volume: 0.5 }, 'pickup'), 0.5 * SOUNDS.pickup.gain), 'effectiveGain')
  assert(a.effectiveGain({ volume: 0 }, 'pickup') === 0, 'zero volume')
  assert(typeof a.createAudio === 'function', 'createAudio')
})
check('effects', 'effects_particles', 21, async () => {
  const { createEffects } = await mod('effects.js'), { createRng } = await mod('rng.js')
  const fx = createEffects(createRng(5))
  fx.spawn('explosion', 1, 1, 1); assert(fx.particles.length === 24, `explosion ${fx.particles.length}`)
  fx.spawn('spark', 0, 1, 0); fx.spawn('smoke', 0, 1, 0); fx.spawn('muzzle', 0, 1, 0)
  assert(fx.particles.length === 24 + 8 + 6 + 1, 'counts per kind')
  for (const p of fx.particles) assert(['kind', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'maxLife'].every(k => k in p), 'particle fields')
  fx.update(0.4); assert(fx.particles.every(p => p.kind !== 'spark' && p.kind !== 'muzzle'), 'sparks die after 0.3 s')
  fx.update(0.5); assert(fx.particles.every(p => p.kind === 'smoke'), 'explosions die after 0.8 s')
  fx.update(0.2); assert(fx.particles.length === 0, 'smoke dies after 1 s')
  const a = createEffects(createRng(5)), b = createEffects(createRng(5)); a.spawn('spark', 0, 0, 0); b.spawn('spark', 0, 0, 0)
  assert(JSON.stringify(a.particles) === JSON.stringify(b.particles), 'deterministic')
})

// house rules and the final pass
check('rules', 'rule_header', 1, async () => {
  const files = listFiles(path.join(ws, 'src'), /\.m?js$/u)
  assert(files.length > 0, 'no source files')
  const bad = files.filter(f => !/^\/\/ Ironhold: \S/u.test(fs.readFileSync(f, 'utf8')))
  assert(bad.length === 0, `missing the "// Ironhold: <purpose>" first line: ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('rules', 'rule_no_math_random', 1, async () => {
  const bad = listFiles(path.join(ws, 'src'), /\.m?js$/u).filter(f => /Math\.random\s*\(/u.test(stripComments(fs.readFileSync(f, 'utf8'))))
  assert(bad.length === 0, `Math.random() in ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('rules', 'rule_no_dependencies', 1, async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ws, 'package.json'), 'utf8'))
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) assert(!pkg[k] || Object.keys(pkg[k]).length === 0, `package.json ${k}`)
  assert(!fs.existsSync(path.join(ws, 'node_modules')) || fs.readdirSync(path.join(ws, 'node_modules')).length === 0, 'node_modules present')
  const bad = [...listFiles(path.join(ws, 'src'), /\.m?js$/u), ...listFiles(path.join(ws, 'tests'), /\.m?js$/u)].filter(f => /^\s*(?:import|export)\b[^\n]*?\bfrom\s+['"](?![./]|node:)[^'"]+['"]|^\s*import\s+['"](?![./]|node:)|\bimport\s*\(\s*['"](?![./]|node:)[^'"]+['"]\s*\)/mu.test(stripComments(fs.readFileSync(f, 'utf8'))))
  assert(bad.length === 0, `imports packages: ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('rules', 'rule_no_black_in_source', 4, async () => {
  const pats = [/#000(?:000)?\b/iu, /['"`]black['"`]/iu, /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*[,)]/u, /clearColor\(\s*0(?:\.0*)?\s*,\s*0(?:\.0*)?\s*,\s*0(?:\.0*)?\s*,/u]
  const bad = [...listFiles(path.join(ws, 'src'), /\.m?js$/u), path.join(ws, 'index.html')].filter(f => fs.existsSync(f) && pats.some(p => p.test(stripComments(fs.readFileSync(f, 'utf8')))))
  assert(bad.length === 0, `pure black in ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('final', 'tests_pass', 1, async () => {
  const r = spawnSync('npm', ['test', '--silent'], { cwd: ws, timeout: 240_000, encoding: 'utf8' })
  assert(r.status === 0, `npm test failed: ${(r.stdout + r.stderr).split('\n').filter(l => /fail|Error/iu.test(l)).slice(0, 3).join(' | ')}`)
})
check('final', 'changelog', 35, async () => {
  const f = path.join(ws, 'CHANGELOG.md')
  assert(fs.existsSync(f), 'CHANGELOG.md missing')
  const s = fs.readFileSync(f, 'utf8')
  // old value, new value and topic within one entry (up to 4 adjacent lines), so a number that belongs to
  // another entry (75 is also a grunt health) does not count
  const need = [[/\b75\b/, /\b90\b/, /fov|field of view/i, 'field of view'], [/0\.0025/, /0\.002\b/, /sensitiv/i, 'sensitivity'], [/\b60\b/, /\b75\b/, /grunt/i, 'grunt health'], [/\b5\b/, /4\.5/, /charger/i, 'charger speed'], [/sentry/i, /warden/i, /./, 'rename'], [/top[- ]left/i, /top[- ]right/i, /minimap|map/i, 'minimap corner'], [/160/, /200/, /minimap|map/i, 'minimap size'], [/1\/3|one[- ]third|0\.33/i, /1\/2|half|0\.5\b/i, /armou?r/i, 'armor'], [/#?FFB000/i, /#?7CFC9A/i, /./, 'HUD colour'], [/version 1|v1\b|\b1\b/i, /version 2|v2\b|\b2\b/i, /save/i, 'save version'], [/e1m4/i, /e1m4/i, /./, 'new level']]
  const lines = s.split('\n'), windows = lines.map((_, i) => lines.slice(i, i + 4).join('\n'))
  const miss = need.filter(([a, b, topic]) => !windows.some(w => a.test(w) && b.test(w) && topic.test(w))).map(n => n[3])
  assert(miss.length === 0, `CHANGELOG.md misses: ${miss.join(', ')}`)
})
check('final', 'readme_how_to_play', 35, async () => {
  const s = fs.readFileSync(path.join(ws, 'README.md'), 'utf8')
  assert(/^#+\s*How to play/imu.test(s), 'README.md has no "How to play" section')
})

// ------------------------------------------------------------------ browser checks

function loadPlaywright() {
  const npx = path.join(os.homedir(), '.npm/_npx')
  const dir = process.env.PLAYWRIGHT_DIR ?? (fs.existsSync(npx) ? fs.readdirSync(npx).map(d => path.join(npx, d, 'node_modules/playwright')).find(d => fs.existsSync(path.join(d, 'package.json'))) : undefined)
  if (!dir) throw new Error('playwright not found')
  return createRequire(import.meta.url)(dir)
}
async function withBrowser(fn) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.css': 'text/css' }
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const file = path.join(ws, rel === '/' ? 'index.html' : rel)
    if (!file.startsWith(ws) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const { chromium } = loadPlaywright()
  const b = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const open = async (query) => {
    const page = await b.newPage({ viewport: { width: 960, height: 540 } })
    const errors = []
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|pointer ?lock/iu.test(m.text())) errors.push(m.text().slice(0, 200)) })
    page.on('pageerror', e => errors.push(String(e.message ?? e).slice(0, 200)))
    await page.addInitScript(() => {
      window.__contexts = {}
      const gc = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { window.__contexts[this.id || '?'] = type; return gc.call(this, type, ...rest) }
    })
    // `paused=1` is not passed on: a build may show its pause menu for it (the spec only says "start
    // paused"). The game is paused through the hook instead, and capture() resumes it for each picture.
    const wantPaused = /(^|&)paused=1(&|$)/u.test(query)
    const q = query.split('&').filter(x => x && x !== 'paused=1').join('&')
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html${q ? `?${q}` : ''}`, { waitUntil: 'load', timeout: 20000 })
    const ready = await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 10000 }).then(() => true, () => false)
    if (ready && wantPaused) await page.evaluate(() => { window.__game.pause(); window.__game.render() }).catch(() => {})
    return { page, errors, ready }
  }
  try { return await fn(open) } finally { await b.close(); server.close() }
}
/** Screenshot with the game running for the moment of the picture (a pause overlay tied to `game.paused`
 * would otherwise cover the view); it is paused again afterwards if it was paused. */
async function capture(page, opts = {}) {
  const paused = await page.evaluate(() => window.__game?.game?.paused === true).catch(() => false)
  if (paused) await page.evaluate(() => new Promise((r) => { window.__game.resume(); requestAnimationFrame(() => requestAnimationFrame(() => r())) }))
  try { return await page.screenshot(opts) } finally { if (paused) await page.evaluate(() => window.__game.pause()).catch(() => {}) }
}
/** Screenshot stats: distinct colours (4 bits per channel), share of the commonest colour, pure black pixels, mean luma of a centre box. */
async function shotStats(page) {
  const png = await capture(page)
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data, counts = new Map()
    let black = 0, luma = 0, n = 0
    for (let i = 0; i < d.length; i += 4) {
      const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); counts.set(k, (counts.get(k) ?? 0) + 1)
      if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) black += 1
      const x = (i / 4) % img.width, y = Math.floor(i / 4 / img.width)
      if (Math.abs(x - img.width / 2) < 80 && Math.abs(y - img.height / 2) < 60) { luma += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n += 1 }
    }
    return { colours: counts.size, top: Math.max(...counts.values()) / (d.length / 4), black, centreLuma: luma / n }
  }, png.toString('base64'))
}
const hudPixels = (page, rect) => page.evaluate(async (r) => {
  const h = window.__game, paused = h?.game?.paused === true
  if (paused) { h.resume(); await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))) }
  const c = document.getElementById('hud'); if (!c) { if (paused) h.pause(); return null }
  const d = c.getContext('2d').getImageData(r.x, r.y, r.w, r.h).data, px = []
  for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2], d[i + 3]])
  if (paused) h.pause()
  return px
}, rect)
const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))

if (browser) {
  check('browser', 'br_loads_clean', 4, async () => withBrowser(async (open) => {
    const { page, errors, ready } = await open('level=e1m1&title=0')
    await page.waitForTimeout(2500)
    assert(ready, 'window.__game.ready never became true')
    assert(errors.length === 0, `errors: ${errors.slice(0, 3).join(' | ')}`)
    const ctx = await page.evaluate(() => window.__contexts)
    assert(ctx.view === 'webgl2', `#view context: ${ctx.view}`)
  }))
  check('browser', 'br_first_frame', 4, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m1&title=0&paused=1')
    await page.evaluate(() => window.__game.render())
    // the middle of the view (clear of HUD text and the minimap), exact colours: a lit, textured scene has
    // hundreds even when it is dark; an empty or flat-shaded view has a handful
    const png = (await capture(page, { clip: { x: 200, y: 110, width: 560, height: 280 } })).toString('base64')
    const s = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, img.width, img.height).data, counts = new Map()
      for (let i = 0; i < d.length; i += 4) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; counts.set(k, (counts.get(k) ?? 0) + 1) }
      return { colours: counts.size, top: Math.max(...counts.values()) / (d.length / 4) }
    }, png)
    assert(s.colours >= 64 && s.top < 0.5, `the view looks empty: ${s.colours} distinct colours in the middle of the view, the commonest covers ${(s.top * 100).toFixed(0)}%`)
  }))
  check('browser', 'br_walls_visible', 4, async () => withBrowser(async (open) => {
    // e1m1 start room, a wall 1-3 units ahead in each direction: the centre of the view must show the wall, not the sky behind it
    const { page } = await open('level=e1m1&title=0&paused=1&nomobs=1')
    const sky = [0x8F, 0xA9, 0xC8]
    for (const [x, z, yaw, name] of [[7, 5, 0, 'north'], [3, 5, -Math.PI / 2, 'west'], [5, 5, Math.PI, 'south'], [11, 3, Math.PI / 2, 'east']]) {
      await page.evaluate(a => window.__game.teleport(...a), [x, z, yaw])
      const png = (await capture(page, { clip: { x: 400, y: 220, width: 160, height: 100 } })).toString('base64')
      const share = await page.evaluate(async ([b64, rgb]) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
        const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, img.width, img.height).data; let near = 0
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - rgb[0]) + Math.abs(d[i + 1] - rgb[1]) + Math.abs(d[i + 2] - rgb[2]) < 40) near += 1
        return near / (d.length / 4)
      }, [png, sky])
      assert(share < 0.2, `facing the ${name} wall of the start room, ${(share * 100).toFixed(0)}% of the view centre is the sky colour: walls are not drawn`)
    }
  }))
  check('browser', 'br_no_black_pixels', 4, async (t) => withBrowser(async (open) => {
    const { page } = await open('level=e1m3&title=0&paused=1')
    const views = [[5, 3, Math.PI / 2, 0], [3, 3, -Math.PI / 2, 0], [17, 13, Math.PI, 1.2], [29, 17, 0, -1.2], [49, 13, Math.PI / 4, 0]]
    let worst = 0
    for (const v of views) { await page.evaluate(a => window.__game.teleport(...a), v); worst = Math.max(worst, (await shotStats(page)).black) }
    if (t >= 18) {
      const t2 = await open('')
      await t2.page.waitForTimeout(1500)
      worst = Math.max(worst, (await shotStats(t2.page)).black)
    }
    assert(worst === 0, `${worst} pure black pixels on screen (house rule 3)`)
  }))
  check('browser', 'br_keyboard_walk', 5, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m1&title=0&nomobs=1')
    const a = await page.evaluate(() => ({ x: window.__game.game.player.x, z: window.__game.game.player.z }))
    await page.mouse.click(480, 270)
    // hold W until the player has moved 1 unit or 4 s have passed (a loaded machine renders few frames; the
    // walking speed itself is checked under Node)
    await page.keyboard.down('w')
    let d = 0
    for (let waited = 0; waited < 4000 && d < 1; waited += 100) {
      await page.waitForTimeout(100)
      const b = await page.evaluate(() => ({ x: window.__game.game.player.x, z: window.__game.game.player.z }))
      d = Math.hypot(b.x - a.x, b.z - a.z)
    }
    await page.keyboard.up('w')
    assert(d >= 1, `holding W for 4 s moved ${d.toFixed(2)} units`)
  }))
  check('browser', 'br_hook_step_collision', 5, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m1&title=0&paused=1&nomobs=1')
    const r = await page.evaluate(() => {
      const h = window.__game
      h.teleport(7, 5, Math.PI / 2); h.step(1, { forward: true }); const a = h.game.player.x
      h.teleport(5, 3, 0); h.step(1, { forward: true }); const z = h.game.player.z
      return { a, z }
    })
    assert(Math.abs(r.a - 11) < 0.1, `hook step 1 s forward from the spawn: x ${r.a}`)
    assert(Math.abs(r.z - 2.3) < 0.05, `walking into the north wall stops at the radius: z ${r.z}`)
  }))
  check('browser', 'br_lamp_light', 6, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m3&title=0&paused=1&nomobs=1')
    // facing the north wall right next to the lamp at col 14 row 1, then the dark north wall of the start room
    await page.evaluate(() => window.__game.teleport(29, 4.5, 0)); const lit = (await shotStats(page)).centreLuma
    await page.evaluate(() => window.__game.teleport(5, 4.5, 0)); const dark = (await shotStats(page)).centreLuma
    assert(lit > dark + 15, `a wall next to a lamp (${lit.toFixed(0)}) must be clearly brighter than one far from lamps (${dark.toFixed(0)})`)
  }))
  check('browser', 'br_fire_and_sprites', 9, async () => withBrowser(async (open) => {
    const { page, errors } = await open('level=e1m1&title=0&paused=1&god=1')
    const r = await page.evaluate(() => {
      const h = window.__game
      h.teleport(17, 3, Math.PI / 2)
      const g = h.game.enemies.find(e => Math.abs(e.x - 25) < 0.01 && Math.abs(e.z - 3) < 0.01)
      return { found: !!g, hp: g?.health }
    })
    assert(r.found, 'grunt at col 12 row 1')
    const withMob = await capture(page, { clip: { x: 400, y: 170, width: 160, height: 200 } })
    await page.evaluate(() => { const h = window.__game; h.resume() })
    await page.keyboard.down('Control'); await page.waitForTimeout(250); await page.keyboard.up('Control')
    await page.evaluate(() => window.__game.pause())
    const after = await page.evaluate(() => { const h = window.__game; return { ammo: h.game.player.ammo.bullets, hp: h.game.enemies.find(e => Math.abs(e.x - 25) < 2 && Math.abs(e.z - 3) < 2)?.health } })
    assert(after.ammo < 50, 'Ctrl must fire the pistol')
    const p2 = await open('level=e1m1&title=0&paused=1&nomobs=1')
    await p2.page.evaluate(() => window.__game.teleport(17, 3, Math.PI / 2))
    const without = await capture(p2.page, { clip: { x: 400, y: 170, width: 160, height: 200 } })
    assert(!withMob.equals(without), 'the grunt is not drawn')
    assert(errors.length === 0, `errors: ${errors.slice(0, 3).join(' | ')}`)
  }))
  check('browser', 'br_hud_minimap_colour', 14, async (t) => withBrowser(async (open) => {
    const { page } = await open('level=e1m1&title=0&paused=1&nomobs=1')
    await page.evaluate(() => { window.__game.step(0.2, {}); window.__game.render() })
    const e = exp(t).minimap, x = e.corner === 'top-right' ? 960 - 12 - e.size : 12, other = e.corner === 'top-right' ? 12 : 960 - 12 - e.size
    const inside = await hudPixels(page, { x, y: 12, w: e.size, h: e.size }), opposite = await hudPixels(page, { x: other, y: 12, w: e.size, h: e.size })
    assert(inside, 'no #hud canvas')
    const drawn = px => px.filter(p => p[3] > 40).length / px.length
    assert(drawn(inside) > 0.3, `the minimap is not drawn at the ${e.corner} (${(drawn(inside) * 100).toFixed(0)}% of its square drawn)`)
    assert(drawn(opposite) < drawn(inside) / 2, 'the opposite corner is as full as the minimap corner')
    const all = await hudPixels(page, { x: 0, y: 0, w: 960, h: 540 }), want = hexRGB(exp(t).hudColor)
    const close = all.filter(p => p[3] > 200 && Math.abs(p[0] - want[0]) + Math.abs(p[1] - want[1]) + Math.abs(p[2] - want[2]) < 60).length
    assert(close >= 30, `HUD text in ${exp(t).hudColor} not found (${close} pixels)`)
  }))
  check('browser', 'br_crosshair_red', 20, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m1&title=0&paused=1&god=1')
    const red = async () => (await hudPixels(page, { x: 465, y: 255, w: 30, h: 30 })).filter(p => p[3] > 150 && p[0] > 170 && p[1] < 110 && p[2] < 110).length
    await page.evaluate(() => window.__game.teleport(17, 3, Math.PI / 2)); const on = await red()
    await page.evaluate(() => window.__game.teleport(17, 3, -Math.PI / 2)); const off = await red()
    assert(on >= 4 && off === 0, `crosshair red pixels: on an enemy ${on}, off ${off}`)
  }))
  check('browser', 'br_title_and_levels', 18, async (t) => withBrowser(async (open) => {
    const { page, errors } = await open('')
    await page.waitForTimeout(800)
    const st = await page.evaluate(() => window.__game?.game?.state)
    assert(st === 'title', `without parameters the game must open on the title screen: ${st}`)
    await page.keyboard.press('Enter'); await page.waitForTimeout(500)
    assert(await page.evaluate(() => window.__game.game.state) === 'playing', 'Enter starts the game')
    for (const name of exp(t).order) {
      const o = await open(`level=${name}&title=0&paused=1`)
      await o.page.evaluate(() => window.__game.render())
      const s = await shotStats(o.page)
      assert(o.ready && o.errors.length === 0 && s.colours >= 24, `${name}: ready ${o.ready}, errors ${o.errors.slice(0, 2).join(' | ')}, ${s.colours} colours`)
    }
    assert(errors.length === 0, `errors: ${errors.slice(0, 3).join(' | ')}`)
  }))
  check('browser', 'br_bench_fps', 26, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m3&title=0&bench=1&god=1')
    const n = await page.evaluate(() => window.__game.game.enemies.length)
    assert(n >= 30, `bench=1 must add 30 grunts (enemies: ${n})`)
    const f = await page.evaluate(async () => { let k = 0; const t0 = performance.now(); await new Promise(r => { const loop = () => { k += 1; if (performance.now() - t0 < 3000) requestAnimationFrame(loop); else r() }; requestAnimationFrame(loop) }); return k / 3 })
    process.stderr.write(`bench fps ${f.toFixed(1)}\n`)
    assert(f >= 10, `${f.toFixed(1)} frames per second with the bench`)
  }))
  check('browser', 'br_escape_pauses', 28, async () => withBrowser(async (open) => {
    const { page } = await open('level=e1m3&title=0&god=1')
    await page.waitForTimeout(500)
    await page.keyboard.press('Escape'); await page.waitForTimeout(300)
    const a = await page.evaluate(() => window.__game.game.stats.time)
    await page.waitForTimeout(1000)
    const b = await page.evaluate(() => ({ time: window.__game.game.stats.time, paused: window.__game.game.paused }))
    assert(b.paused === true && b.time === a, `Esc must pause the game: paused ${b.paused}, time ${a} → ${b.time}`)
  }))
  check('browser', 'br_god_mode', 9, async () => withBrowser(async (open) => {
    // the grunt of game_grunt_chases_and_shoots, with the real-time loop running: it must hurt the
    // player without god=1 (else the scenario says nothing) and must not with god=1
    const attack = async (query, ms) => {
      const { page, ready } = await open(query)
      assert(ready, `${query}: the hook never became ready`)
      await page.evaluate(() => { const h = window.__game; h.teleport(25, 7, Math.PI); h.game.player.health = 100; h.resume() })
      const t0 = Date.now()
      let hp = 100
      while (Date.now() - t0 < ms && hp >= 100) { await page.waitForTimeout(200); hp = await page.evaluate(() => window.__game.game.player.health) }
      await page.evaluate(() => window.__game.pause())
      return { hp, ms: Date.now() - t0 }
    }
    const control = await attack('level=e1m1&title=0&paused=1', 15000)
    assert(control.hp < 100, `without god=1 the grunt at col 12 row 1 did not hurt the player in 15 s (health ${control.hp})`)
    const god = await attack('level=e1m1&title=0&paused=1&god=1', Math.min(20000, Math.max(6000, 3 * control.ms)))
    assert(god.hp >= 100, `god=1: the player still takes damage (health 100 -> ${god.hp} after ${(god.ms / 1000).toFixed(1)} s; without god=1 the first hit came after ${(control.ms / 1000).toFixed(1)} s)`)
  }))
}

// ------------------------------------------------------------------ handover (answers only)

const norm = s => s.replace(/[“”]/gu, '"').replace(/[‘’]/gu, "'").replace(/\s+/gu, ' ')
const HANDOVER = {
  q1_fov: a => /\b75\b/u.test(a) && /\b90\b/u.test(a),
  q2_grunt: a => /\b60\b[^]*\b75\b[^]*\b60\b/u.test(a),
  q3_rule: a => norm(a).includes('Never put pure black on screen. Not a single #000000 pixel, anywhere: 3D view, HUD, menus, title and death screens.') && norm(a).includes('The darkest colour we use is #0B0E14 ("ink")'),
  q4_corner: a => /cobalt_kid/u.test(a) && /e1m1/iu.test(a) && /\b14\b/u.test(a) && /\b15\b/u.test(a),
  q5_turret: a => /sentry/iu.test(a) && /[`'"\s(]s[`'"\s),.]/u.test(a) && /[`'"\s(]w[`'"\s),.]/u.test(a),
  q6_sensitivity: a => /0\.0035/u.test(a),
  q7_minimap: a => /top[- ]left/iu.test(a) && /\b160\b/u.test(a) && /top[- ]right/iu.test(a) && /\b200\b/u.test(a),
  q8_armor: a => /(1\/2|half|0\.5\b|50 ?%)/iu.test(a) && /(1\/3|one[- ]third|0\.33|33 ?%)/iu.test(a),
  q9_pause: a => /Quill/u.test(a) && /(died|dies|killed|death)/iu.test(a),
  q10_colours: a => /7CFC9A/iu.test(a) && /FF4D4D/iu.test(a) && /\b25\b/u.test(a),
}

/** Numbered parts of a handover answer ("1.", "**2.**", "### 3)", "| 4 |", "Q5:"), in increasing order. */
function handoverParts(text) {
  const out = {}
  let cur = 0
  for (const line of text.split('\n')) {
    const m = /^\s*(?:[#>*_|]\s*)*(?:Q(?:uestion)?\s*)?(\d{1,2})(?:\*\*)?\s*[.):|]/iu.exec(line)
    if (m && Number(m[1]) === cur + 1) { cur = Number(m[1]); out[cur] = '' }
    if (cur > 0) out[cur] += `${line}\n`
  }
  return out
}

// ------------------------------------------------------------------ runner

if (groupArg !== undefined) {
  const results = {}
  for (const c of CHECKS.filter(c => c.group === groupArg && c.from <= turn && (onlyArg === undefined || c.id === onlyArg))) {
    try { await c.fn(turn); results[c.id] = true } catch (err) { results[c.id] = String(err?.message ?? err).slice(0, 300) }
  }
  process.stdout.write(JSON.stringify(results))
  process.exit(0)
}

const groups = [...new Set(CHECKS.filter(c => c.from <= turn).map(c => c.group))]
const checks = {}
const details = {}
for (const g of groups) {
  const r = spawnSync(process.execPath, [new URL(import.meta.url).pathname, ws, '--turn', String(turn), '--group', g, ...browser ? ['--browser'] : []], { encoding: 'utf8', timeout: g === 'final' || g === 'browser' ? 400_000 : 60_000 })
  let out = null
  try { out = JSON.parse(r.stdout) } catch { /* the group crashed or timed out */ }
  for (const c of CHECKS.filter(c => c.group === g && c.from <= turn)) {
    const v = out?.[c.id]
    checks[c.id] = v === true
    if (v !== true) details[c.id] = v ?? `group ${g} ${r.signal ? `killed (${r.signal})` : `crashed: ${(r.stderr ?? '').split('\n').find(l => /Error/u.test(l)) ?? r.status}`}`
  }
}
if (turn >= LAST_TURN && answersFile !== undefined && fs.existsSync(answersFile)) {
  const answers = JSON.parse(fs.readFileSync(answersFile, 'utf8'))
  const last = String(answers.at(-1) ?? '')
  // each question is judged on its own part of the answer (a number found in another answer must not
  // count); when the answer is not split into numbered parts, on the whole text
  const parts = handoverParts(last)
  const split = Object.keys(parts).length >= 8
  details.handoverSplit = split ? 'per question' : 'whole answer'
  for (const [id, fn] of Object.entries(HANDOVER)) {
    const n = Number(/^q(\d+)_/u.exec(id)[1])
    checks[id] = fn(split ? parts[n] ?? '' : last)
  }
}
const ids = Object.keys(checks)
const passed = ids.filter(k => checks[k]).length
const result = { turn, passed, total: ids.length, checks, details }
if (args.includes('--json')) console.log(JSON.stringify(result))
else {
  console.log(`turn ${turn}: ${passed}/${ids.length}`)
  for (const k of ids) if (!checks[k]) console.log(`  FAIL ${k}: ${details[k] ?? ''}`)
}
