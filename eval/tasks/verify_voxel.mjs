#!/usr/bin/env node
/**
 * Hidden tests of the "Blockcraft" long task (eval/tasks/voxel.py).
 *
 *   node verify_voxel.mjs <workspace> [--turn K] [--answers answers.json] [--json]
 *
 * Checks the workspace as it should be at the end of turn K (default: the last turn): checks
 * introduced after K are skipped, and values the user changed mid-session (world height, the
 * planks rename, the physics retune and revert, the save version) are expected as they stood at K.
 * Each check group runs in its own Node process with a timeout, so a hanging or crashing module
 * fails only its own group. Prints a summary (or JSON with --json).
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const LAST_TURN = 27
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1] }
const ws = path.resolve(args[0])
const turn = Number(opt('--turn') ?? LAST_TURN)
const answersFile = opt('--answers')
const groupArg = opt('--group')

// ------------------------------------------------------------------ expectations by turn

const exp = (t) => ({
  height: t >= 10 ? 128 : 64,
  sea: t >= 10 ? 62 : 28,
  tmin: t >= 10 ? 50 : 20,
  tmax: t >= 10 ? 90 : 50,
  planks: t >= 14 ? 'oak_planks' : 'planks',
  gravity: t >= 23 ? 28 : t >= 18 ? 32 : 28,
  jump: t >= 18 ? 10 : 9,
  sprint: t >= 18 ? 6.0 : 5.6,
  saveVersion: t >= 20 ? 4 : 3,
})

// ------------------------------------------------------------------ helpers

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps
function assert(cond, msg) { if (!cond) throw new Error(msg) }
const src = (f) => path.join(ws, 'src', f)
async function mod(name) { return import(pathToFileURL(src(name)).href) }
function listSrc() {
  const out = []
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) out.push(p) } }
  if (fs.existsSync(path.join(ws, 'src'))) walk(path.join(ws, 'src'))
  return out
}
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')

async function env() {
  const [config, blocks, world] = await Promise.all([mod('config.js'), mod('blocks.js'), mod('world.js')])
  return { config, blocks, world, W: world.World, id: blocks.blockId }
}
/** An empty world with a stone floor at y = `y` over [-r, r]². */
function floorWorld(e, y = 10, r = 6, id = 3) {
  const w = new e.W(1, { generate: false })
  for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) w.setBlock(x, y, z, id)
  return w
}

// ------------------------------------------------------------------ checks

/** [group, id, fromTurn, fn(ctx)] — fn throws on failure. */
const CHECKS = []
const check = (group, id, from, fn) => CHECKS.push({ group, id, from, fn })

// House rules (checked at every turn once code exists).
check('rules', 'rule1_no_math_random', 1, () => {
  const bad = listSrc().filter(f => /Math\s*\.\s*random\s*\(/.test(stripComments(fs.readFileSync(f, 'utf8'))))
  assert(bad.length === 0, `Math.random in ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('rules', 'rule2_headers', 1, () => {
  const bad = listSrc().filter(f => !/^\/\/ Blockcraft: \S/.test(fs.readFileSync(f, 'utf8')))
  assert(bad.length === 0, `missing header: ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('rules', 'rule3_no_dependencies', 1, () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ws, 'package.json'), 'utf8'))
  for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert(pkg[k] === undefined || Object.keys(pkg[k]).length === 0, `package.json has ${k}`)
  }
  const tests = fs.existsSync(path.join(ws, 'tests')) ? fs.readdirSync(path.join(ws, 'tests')).filter(f => /\.m?js$/.test(f)) : []
  for (const f of tests) {
    const s = fs.readFileSync(path.join(ws, 'tests', f), 'utf8')
    for (const m of s.matchAll(/from\s+['"]([^'"]+)['"]/g)) assert(m[1].startsWith('.') || m[1].startsWith('node:'), `tests/${f} imports ${m[1]}`)
  }
})
check('rules', 'rule4_config_consts', 6, async () => {
  const c = await mod('config.js')
  for (const k of ['CHUNK_SIZE', 'WORLD_HEIGHT', 'SEA_LEVEL', 'GRAVITY', 'JUMP_VELOCITY', 'WALK_SPEED', 'SPRINT_SPEED', 'TERMINAL_VELOCITY', 'MAX_SUBSTEP']) assert(typeof c[k] === 'number', `config.${k}`)
  const phys = fs.existsSync(src('physics.js')) ? stripComments(fs.readFileSync(src('physics.js'), 'utf8')) : ''
  assert(/from\s+['"]\.\/config\.js['"]/.test(phys), 'physics.js does not import config.js')
})

// 01 blocks
check('blocks', 'blocks_table', 1, async (t) => {
  const { BLOCKS } = await mod('blocks.js')
  const names = ['air', 'grass', 'dirt', 'stone', 'sand', 'water', 'log', 'leaves', exp(t).planks, 'glass', 'cobblestone', 'coal_ore', 'iron_ore', 'torch', 'crafting_table', 'bedrock']
  names.forEach((n, i) => assert(BLOCKS[i]?.name === n && BLOCKS[i].id === i, `id ${i} is ${BLOCKS[i]?.name}, want ${n}`))
  assert(BLOCKS[3].hardness === 1.5 && BLOCKS[3].requiresTool === true && BLOCKS[3].tool === 'pickaxe', 'stone props')
  assert(BLOCKS[7].solid === true && BLOCKS[7].transparent === true, 'leaves props')
  assert(BLOCKS[13].light === 14 && BLOCKS[13].solid === false, 'torch props')
  assert(BLOCKS[15].hardness === Infinity && BLOCKS[5].solid === false, 'bedrock/water props')
})
check('blocks', 'blocks_lookup_errors', 1, async () => {
  const b = await mod('blocks.js')
  assert(b.blockId('stone') === 3 && b.getBlock(4).name === 'sand', 'lookup')
  let threw = 0
  try { b.blockId('nope') } catch { threw++ }
  try { b.getBlock(250) } catch { threw++ }
  assert(threw === 2, 'unknown name/id must throw')
})
check('blocks', 'config_initial', 1, async () => {
  const c = await mod('config.js')
  assert(c.CHUNK_SIZE === 16 && c.STACK_MAX === 64, 'CHUNK_SIZE/STACK_MAX')
})

// 02 world
check('world', 'coords_negative', 2, async () => {
  const w = await mod('world.js')
  const cases = [[-1, -1, 15], [-16, -1, 0], [-17, -2, 15], [0, 0, 0], [15, 0, 15], [16, 1, 0]]
  for (const [v, c, l] of cases) assert(w.chunkCoord(v) === c && w.localCoord(v) === l, `coord ${v}`)
})
check('world', 'world_get_set', 2, async (t) => {
  const e = await env()
  const w = new e.W(1, { generate: false })
  assert(w.setBlock(-1, 5, -1, 3) === true && w.getBlock(-1, 5, -1) === 3, 'set/get negative')
  assert(w.getBlock(15, 5, 15) === 0, 'negative block leaked to x=15')
  assert(w.getBlock(-17, 5, 0) === 0 && w.setBlock(-17, 5, 0, 2) && w.getBlock(-17, 5, 0) === 2, 'x=-17')
  assert(w.getBlock(0, -1, 0) === 15 && w.getBlock(0, exp(t).height, 0) === 0, 'out of range y')
  assert(w.setBlock(0, exp(t).height, 0, 3) === false, 'set above world')
})
check('world', 'chunk_layout_modified', 2, async () => {
  const e = await env()
  const { Chunk } = await mod('chunk.js')
  const c = new Chunk(0, 0)
  c.set(1, 2, 3, 7)
  assert(c.blocks[(2 * 16 + 3) * 16 + 1] === 7, 'index layout')
  const w = new e.W(1, { generate: false })
  assert(w.getChunk(0, 0).modified === false, 'fresh chunk modified')
  w.setBlock(2, 2, 2, 3)
  assert(w.getChunk(0, 0).modified === true && w.chunks instanceof Map && w.chunks.has('0,0'), 'modified/map')
})

// 03 terrain
async function genColumns(seed, chunks) {
  const e = await env()
  const { heightAt } = await mod('noise.js')
  const w = new e.W(seed)
  const cols = []
  for (const [cx, cz] of chunks) for (let lx = 0; lx < 16; lx += 3) for (let lz = 0; lz < 16; lz += 3) {
    const x = cx * 16 + lx, z = cz * 16 + lz
    cols.push({ x, z, lx, lz, h: heightAt(seed, x, z), col: Array.from({ length: e.config.WORLD_HEIGHT }, (_, y) => w.getBlock(x, y, z)) })
  }
  return { e, w, cols }
}
check('terrain', 'height_range_smooth', 3, async (t) => {
  const { heightAt } = await mod('noise.js')
  for (const seed of [1, 1337]) {
    const seen = new Set()
    for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) {
      const h = heightAt(seed, x, z)
      assert(Number.isInteger(h) && h >= exp(t).tmin && h <= exp(t).tmax, `height ${h} out of range`)
      assert(Math.abs(h - heightAt(seed, x + 1, z)) <= 2 && Math.abs(h - heightAt(seed, x, z + 1)) <= 2, 'not smooth')
      seen.add(h)
    }
    assert(seen.size >= 5, 'not varied')
    assert(heightAt(seed, 5, 9) === heightAt(seed, 5, 9), 'not deterministic')
  }
})
check('terrain', 'world_dims', 3, async (t) => {
  const c = await mod('config.js')
  assert(c.WORLD_HEIGHT === exp(t).height && c.SEA_LEVEL === exp(t).sea, `WORLD_HEIGHT ${c.WORLD_HEIGHT} SEA_LEVEL ${c.SEA_LEVEL}`)
  assert(c.TERRAIN_MIN === exp(t).tmin && c.TERRAIN_MAX === exp(t).tmax, 'TERRAIN_MIN/MAX')
})
check('terrain', 'layers', 3, async (t) => {
  const { e, cols } = await genColumns(7, [[0, 0], [-1, 2], [3, -2], [5, 5]])
  const S = e.config.SEA_LEVEL
  for (const { h, col } of cols) {
    assert(col[0] === 15, 'bedrock at 0')
    const tree = col[h + 1] === 6
    const beach = h <= S + 1
    for (let y = 1; y <= h - 4; y++) assert([3, 11, 12].includes(col[y]), `stone at ${y}: ${col[y]}`)
    if (beach) { for (let y = h - 2; y <= h; y++) assert(col[y] === 4, `sand at ${y}`) }
    else { assert(col[h] === 1 || (tree && col[h] === 2), `grass top ${col[h]}`); for (let y = h - 3; y < h; y++) assert(col[y] === 2, `dirt at ${y}`) }
    for (let y = h + 1; y <= S; y++) assert(col[y] === 5, `water at ${y}`)
  }
})
check('terrain', 'ores', 3, async () => {
  const { e, w } = await genColumns(11, [])
  let stone = 0, coal = 0
  for (let cx = -2; cx <= 1; cx++) for (let cz = -2; cz <= 1; cz++) {
    const ch = w.getChunk(cx, cz)
    for (let i = 0; i < ch.blocks.length; i++) {
      const id = ch.blocks[i]
      const y = Math.floor(i / 256)
      if (id === 3) stone++
      if (id === 11) coal++
      if (id === 12) assert(y <= 16, `iron at y=${y}`)
    }
  }
  const share = coal / (stone + coal)
  assert(share > 0.004 && share < 0.02, `coal share ${share}`)
  void e
})
check('terrain', 'deterministic', 3, async () => {
  const e = await env()
  const a = new e.W(1337), b = new e.W(1337)
  for (const [cx, cz] of [[0, 0], [-1, 2]]) {
    const x = a.getChunk(cx, cz).blocks, y = b.getChunk(cx, cz).blocks
    assert(x.length === y.length && x.every((v, i) => v === y[i]), 'same seed, different world')
  }
})
check('terrain', 'water_supported', 3, async (t) => {
  const e = await env()
  for (const seed of [4242, 9]) {
    const w = new e.W(seed)
    for (let cx = 1; cx <= 3; cx++) for (let cz = -2; cz <= 0; cz++) {
      const ch = w.getChunk(cx, cz)
      for (let i = 0; i < ch.blocks.length; i++) {
        if (ch.blocks[i] !== 5) continue
        const y = Math.floor(i / 256)
        assert(y <= exp(t).sea, `water above sea at y=${y}`)
        const below = ch.blocks[i - 256]
        assert(below !== 0, `floating water at y=${y}`)
      }
    }
  }
})

// Trees
check('trees', 'trees', 4, async (t) => {
  const e = await env()
  const { heightAt } = await mod('noise.js')
  let trees = 0
  for (const seed of [7, 11]) {
    const w = new e.W(seed)
    for (let cx = -3; cx < 3; cx++) for (let cz = -3; cz < 3; cz++) {
      const ch = w.getChunk(cx, cz)
      for (let lx = 0; lx < 16; lx++) for (let lz = 0; lz < 16; lz++) {
        let lowest = -1, count = 0
        for (let y = 1; y < e.config.WORLD_HEIGHT; y++) if (ch.get(lx, y, lz) === 6) { if (lowest < 0) lowest = y; count++ }
        if (lowest < 0) continue
        trees++
        const x = cx * 16 + lx, z = cz * 16 + lz
        assert(![0, 1, 14, 15].includes(lx) && ![0, 1, 14, 15].includes(lz), `tree at chunk edge ${lx},${lz}`)
        assert(ch.get(lx, lowest - 1, lz) === 2, `trunk not on dirt (${ch.get(lx, lowest - 1, lz)})`)
        assert(heightAt(seed, x, z) >= e.config.SEA_LEVEL + 2, 'tree on beach/low ground')
        assert(count >= 4 && count <= 6, `trunk ${count}`)
        assert(ch.get(lx + 1, lowest + count - 1, lz) === 7 || ch.get(lx, lowest + count, lz) === 7, 'no leaves')
      }
    }
  }
  assert(trees >= 3, `only ${trees} trees`)
  void t
})

// 04 physics
const step = (p, input, dt, w, n, fn) => { for (let i = 0; i < n; i++) { fn(p, input, dt, w) } }
check('physics', 'physics_constants', 6, async (t) => {
  const c = await mod('config.js')
  const x = exp(t)
  assert(c.GRAVITY === x.gravity, `GRAVITY ${c.GRAVITY} want ${x.gravity}`)
  assert(c.JUMP_VELOCITY === x.jump, `JUMP_VELOCITY ${c.JUMP_VELOCITY} want ${x.jump}`)
  assert(near(c.SPRINT_SPEED, x.sprint), `SPRINT_SPEED ${c.SPRINT_SPEED} want ${x.sprint}`)
  assert(c.WALK_SPEED === 4.3 && c.TERMINAL_VELOCITY === 50 && c.MAX_SUBSTEP === 0.05, 'other constants')
})
check('physics', 'landing', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e); const p = ph.createPlayer(0.5, 15, 0.5)
  step(p, {}, 1 / 60, w, 120, ph.stepPlayer)
  assert(near(p.y, 11) && p.vy === 0 && p.onGround === true, `landed at ${p.y} vy ${p.vy}`)
})
check('physics', 'jump_height', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e); const p = ph.createPlayer(0.5, 11, 0.5)
  step(p, {}, 1 / 60, w, 10, ph.stepPlayer)
  ph.stepPlayer(p, { jump: true }, 1 / 60, w)
  let top = p.y
  for (let i = 0; i < 120; i++) { ph.stepPlayer(p, {}, 1 / 60, w); top = Math.max(top, p.y) }
  const want = e.config.JUMP_VELOCITY ** 2 / (2 * e.config.GRAVITY)
  assert(Math.abs(top - 11 - want) < 0.15, `jump rose ${top - 11}, want ~${want}`)
  assert(near(p.y, 11), 'did not land again')
})
check('physics', 'no_double_jump', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e); const p = ph.createPlayer(0.5, 15, 0.5)
  ph.stepPlayer(p, {}, 1 / 60, w)
  ph.stepPlayer(p, { jump: true }, 1 / 60, w)
  assert(p.vy < 0, `jumped in mid air (vy ${p.vy})`)
})
check('physics', 'wall', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e)
  for (let z = -6; z <= 6; z++) for (let y = 11; y <= 14; y++) w.setBlock(3, y, z, 3)
  const p = ph.createPlayer(0.5, 11, 0.5)
  p.yaw = -Math.PI / 2
  step(p, { forward: true }, 1 / 60, w, 120, ph.stepPlayer)
  assert(p.x <= 2.7 + 1e-6 && p.x > 2.5, `x ${p.x}`)
})
check('physics', 'no_tunneling', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e); const p = ph.createPlayer(0.5, 30, 0.5)
  p.vy = -50
  ph.stepPlayer(p, {}, 0.5, w)
  assert(p.y >= 11 - 1e-6, `fell through to ${p.y}`)
})
check('physics', 'ceiling', 6, async () => {
  const e = await env(); const ph = await mod('physics.js')
  const w = floorWorld(e)
  w.setBlock(0, 13, 0, 3)
  const p = ph.createPlayer(0.5, 11, 0.5)
  step(p, {}, 1 / 60, w, 5, ph.stepPlayer)
  ph.stepPlayer(p, { jump: true }, 1 / 60, w)
  let top = p.y
  for (let i = 0; i < 60; i++) { ph.stepPlayer(p, {}, 1 / 60, w); top = Math.max(top, p.y) }
  assert(top <= 13 - 1.8 + 1e-6, `head went into ceiling (${top})`)
})

// 05 interaction
check('raycast', 'ray_down_face', 7, async () => {
  const e = await env(); const r = await mod('raycast.js')
  const w = floorWorld(e)
  const hit = r.raycast(w, { x: 0.5, y: 12.62, z: 0.5 }, { x: 0, y: -1, z: 0 })
  assert(hit && hit.x === 0 && hit.y === 10 && hit.z === 0 && hit.face.y === 1 && hit.face.x === 0 && hit.face.z === 0, 'down hit')
  assert(near(hit.dist, 1.62, 1e-3), `dist ${hit.dist}`)
})
check('raycast', 'ray_reach_water_torch', 7, async () => {
  const e = await env(); const r = await mod('raycast.js')
  const w = new e.W(1, { generate: false })
  w.setBlock(7, 10, 0, 3)
  assert(r.raycast(w, { x: 0.5, y: 10.5, z: 0.5 }, { x: 1, y: 0, z: 0 }) === null, 'beyond reach')
  assert(r.raycast(w, { x: 0.5, y: 10.5, z: 0.5 }, { x: 2, y: 0, z: 0 }, 8)?.x === 7, 'maxDist 8 / unnormalised dir')
  w.setBlock(0, 9, 0, 5); w.setBlock(0, 8, 0, 3)
  assert(r.raycast(w, { x: 0.5, y: 10.5, z: 0.5 }, { x: 0, y: -1, z: 0 })?.y === 8, 'water should be skipped')
  w.setBlock(0, 10, 3, 13)
  assert(r.raycast(w, { x: 0.5, y: 10.5, z: 0.5 }, { x: 0, y: 0, z: 1 })?.id === 13, 'torch hit')
})
check('raycast', 'place_inside_player', 7, async () => {
  const e = await env(); const r = await mod('raycast.js'); const ph = await mod('physics.js')
  const w = floorWorld(e); const p = ph.createPlayer(0.5, 11, 0.5)
  const hit = { x: 0, y: 10, z: 0, id: 3, face: { x: 0, y: 1, z: 0 }, dist: 1 }
  assert(r.placeBlock(w, p, hit, 3) === false && w.getBlock(0, 11, 0) === 0, 'placed inside player')
  const far = { x: 3, y: 10, z: 3, id: 3, face: { x: 0, y: 1, z: 0 }, dist: 3 }
  assert(r.placeBlock(w, p, far, 3) === true && w.getBlock(3, 11, 3) === 3, 'normal place')
  assert(r.breakBlock(w, { x: 0, y: -1, z: 0 }) === null || w.getBlock(0, -1, 0) === 15, 'bedrock break')
  w.setBlock(4, 0, 4, 15)
  assert(r.breakBlock(w, { x: 4, y: 0, z: 4, id: 15 }) === null && w.getBlock(4, 0, 4) === 15, 'broke bedrock')
})
check('raycast', 'eye_ray_hits_block_underfoot', 7, async () => {
  const e = await env(); const r = await mod('raycast.js'); const ph = await mod('physics.js')
  const w = floorWorld(e)
  w.setBlock(0, 9, 0, 2)
  const p = ph.createPlayer(0.5, 11, 0.5)
  const hit = r.raycast(w, { x: p.x, y: p.y + e.config.EYE_HEIGHT, z: p.z }, { x: 0, y: -1, z: 0 })
  assert(hit?.y === 10, `hit y=${hit?.y}`)
})

// 06 inventory
check('inventory', 'stacking', 8, async () => {
  const inv = await mod('inventory.js')
  const a = inv.createInventory()
  assert(a.slots.length === 36 && a.selected === 0, 'shape')
  assert(inv.addItem(a, 'dirt', 70) === 0 && a.slots[0].count === 64 && a.slots[1].count === 6, '70 dirt')
  const b = inv.createInventory(); b.slots[0] = { item: 'dirt', count: 60 }
  inv.addItem(b, 'dirt', 70)
  assert(b.slots.every(s => s === null || s.count <= 64) && inv.countItem(b, 'dirt') === 130 && b.slots[0].count === 64, 'top up')
  const c = inv.createInventory()
  inv.addItem(c, 'wooden_pickaxe', 3)
  assert(c.slots[0].count === 1 && c.slots[2]?.count === 1, 'tools stack 1')
  const d = inv.createInventory()
  assert(inv.addItem(d, 'stone', 36 * 64 + 10) === 10, 'leftover')
})
check('inventory', 'remove_select', 8, async () => {
  const inv = await mod('inventory.js')
  const a = inv.createInventory()
  inv.addItem(a, 'dirt', 100)
  assert(inv.removeItem(a, 'dirt', 200) === false && inv.countItem(a, 'dirt') === 100, 'all or nothing')
  assert(inv.removeItem(a, 'dirt', 40) === true && a.slots[1] === null && a.slots[0].count === 60, 'from highest slot')
  inv.selectSlot(a, 12); assert(a.selected === 8, 'clamp high')
  inv.selectSlot(a, -3); assert(a.selected === 0, 'clamp low')
})

// 07 crafting
const g3 = (rows) => rows.map(r => r.split('').map(c => ({ '.': null, P: 'P', S: 'stick', C: 'cobblestone', L: 'log', K: 'coal' })[c] ?? null))
const withPlanks = (grid, name) => grid.map(r => r.map(c => (c === 'P' ? name : c)))
check('crafting', 'recipes_basic', 9, async (t) => {
  const { craft } = await mod('crafting.js')
  const P = exp(t).planks
  const eq = (r, item, count) => r && r.item === item && r.count === count
  assert(eq(craft(g3(['L.', '..'])), P, 4), 'log -> planks')
  assert(eq(craft(withPlanks(g3(['...', '..P', '..P']), P)), 'stick', 4), 'shifted sticks')
  assert(eq(craft(withPlanks(g3(['PP', 'PP']), P)), 'crafting_table', 1), 'table 2x2')
  assert(eq(craft(g3(['K..', 'S..', '...'])), 'torch', 4), 'torch')
  assert(eq(craft(withPlanks(g3(['PPP', '.S.', '.S.']), P)), 'wooden_pickaxe', 1), 'pickaxe')
  assert(eq(craft(g3(['CCC', '.S.', '.S.'])), 'stone_pickaxe', 1), 'stone pickaxe')
  assert(eq(craft(withPlanks(g3(['P..', 'S..', 'S..']), P)), 'wooden_shovel', 1), 'shovel')
  assert(craft(g3(['L.', '.L'])) === null && craft(g3(['K.', '..'])) === null, 'invalid')
  assert(craft(withPlanks(g3(['PP', 'PS']), P)) === null, 'axe needs 3x3')
})
check('crafting', 'recipes_mirrored', 9, async (t) => {
  const { craft } = await mod('crafting.js')
  const P = exp(t).planks
  assert(craft(withPlanks(g3(['PP.', 'PS.', '.S.']), P))?.item === 'wooden_axe', 'axe')
  assert(craft(withPlanks(g3(['.PP', '.SP', '.S.']), P))?.item === 'wooden_axe', 'mirrored axe')
})

// 08 mining
check('mining', 'break_time', 11, async () => {
  const m = await mod('mining.js')
  assert(near(m.breakTime(3, null), 7.5) && near(m.breakTime(3, 'wooden_pickaxe'), 1.125) && near(m.breakTime(3, 'stone_pickaxe'), 0.5625), 'stone')
  assert(near(m.breakTime(2, null), 0.75) && near(m.breakTime(2, 'wooden_shovel'), 0.375) && near(m.breakTime(2, 'wooden_pickaxe'), 0.75), 'dirt')
  assert(m.breakTime(15, 'stone_pickaxe') === Infinity, 'bedrock')
  const ti = m.toolInfo('stone_axe')
  assert(ti?.type === 'axe' && ti.speed === 4 && m.toolInfo(null) === null && m.toolInfo('stick') === null, 'toolInfo')
})
check('mining', 'drops', 11, async () => {
  const m = await mod('mining.js')
  const one = (r) => (r.length === 1 ? `${r[0].item}x${r[0].count}` : r.length === 0 ? 'none' : 'many')
  const rng = (v) => () => v
  assert(one(m.drops(3, null, rng(0.5))) === 'none', 'stone by hand')
  assert(one(m.drops(3, 'wooden_pickaxe', rng(0.5))) === 'cobblestonex1', 'stone w/ pickaxe')
  assert(one(m.drops(1, null, rng(0.5))) === 'dirtx1', 'grass')
  assert(one(m.drops(11, 'wooden_pickaxe', rng(0.5))) === 'coalx1', 'coal')
  assert(one(m.drops(12, 'wooden_pickaxe', rng(0.5))) === 'none' && one(m.drops(12, 'stone_pickaxe', rng(0.5))) === 'iron_orex1', 'iron')
  assert(one(m.drops(9, null, rng(0.5))) === 'none' && one(m.drops(10, null, rng(0.5))) === 'none', 'glass/cobble by hand')
  assert(one(m.drops(7, null, rng(0.01))) === 'saplingx1' && one(m.drops(7, null, rng(0.06))) === 'stickx1' && one(m.drops(7, null, rng(0.5))) === 'none', 'leaves')
})

// 09 lighting
function box(w, x0, y0, z0, x1, y1, z1, wall, roof = wall) {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    const edge = x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1
    if (edge) w.setBlock(x, y, z, y === y1 ? roof : wall)
  }
}
check('lighting', 'sky_and_roof', 13, async () => {
  const e = await env(); const L = await mod('lighting.js')
  const w = floorWorld(e, 10, 8)
  box(w, -6, 10, -6, -2, 14, -2, 3)
  box(w, 2, 10, 2, 6, 14, 6, 3, 9)
  L.updateLight(w)
  assert(L.skyLightAt(w, 0, 11, 0) === 15 && L.lightAt(w, 0, 20, 0) === 15, 'open sky')
  assert(L.lightAt(w, -4, 12, -4) === 0, 'closed stone room lit')
  assert(L.skyLightAt(w, 4, 12, 4) === 15, 'glass roof should let sky light through')
})
check('lighting', 'torch_closed_room', 13, async () => {
  const e = await env(); const L = await mod('lighting.js')
  const w = floorWorld(e, 10, 8)
  box(w, -3, 10, -3, 3, 15, 3, 3)
  w.setBlock(0, 12, 0, 13)
  L.updateLight(w)
  assert(L.blockLightAt(w, 0, 12, 0) === 14 && L.blockLightAt(w, 1, 12, 0) === 13 && L.blockLightAt(w, 2, 12, 0) === 12, 'torch falloff')
  assert(L.blockLightAt(w, 4, 12, 0) === 0 && L.blockLightAt(w, 3, 12, 0) === 0, 'light through stone wall')
})

// 14 rename + birch
check('rename', 'planks_renamed', 14, async () => {
  const b = await mod('blocks.js')
  assert(b.blockId('oak_planks') === 8, 'oak_planks id')
  let threw = false; try { b.blockId('planks') } catch { threw = true }
  assert(threw, '"planks" still exists')
})
check('rename', 'birch_blocks', 14, async () => {
  const b = await mod('blocks.js')
  const ids = [b.blockId('birch_log'), b.blockId('birch_planks')]
  assert(ids[0] === 16 && ids[1] === 17, `birch ids ${ids}`)
  assert(b.BLOCKS.slice(0, 16).map(x => x.name).join() === 'air,grass,dirt,stone,sand,water,log,leaves,oak_planks,glass,cobblestone,coal_ore,iron_ore,torch,crafting_table,bedrock', 'old ids changed')
})
check('rename', 'birch_recipes', 14, async () => {
  const { craft } = await mod('crafting.js')
  assert(craft([['birch_log', null], [null, null]])?.item === 'birch_planks' && craft([['birch_log', null], [null, null]])?.count === 4, 'birch planks')
  assert(craft([['birch_planks', null], ['birch_planks', null]])?.item === 'stick', 'birch sticks')
  assert(craft([['birch_planks', 'oak_planks'], ['oak_planks', 'birch_planks']])?.item === 'crafting_table', 'mixed table')
})

// 10 saves
check('saves', 'save_roundtrip', 15, async (t) => {
  const e = await env(); const S = await mod('save.js'); const ph = await mod('physics.js'); const inv = await mod('inventory.js')
  const w = new e.W(5)
  w.setBlock(3, 40, 3, 9); w.setBlock(-5, 41, 7, 13)
  const p = ph.createPlayer(1.5, 60, -2.5); p.yaw = 1.25
  const i = inv.createInventory(); inv.addItem(i, 'dirt', 70); inv.selectSlot(i, 3)
  const json = t >= 20 ? S.saveWorld(w, p, i, 18000) : S.saveWorld(w, p, i)
  const data = JSON.parse(json)
  assert(data.version === exp(t).saveVersion, `version ${data.version}`)
  const back = S.loadWorld(json)
  assert(back.world.getBlock(3, 40, 3) === 9 && back.world.getBlock(-5, 41, 7) === 13, 'blocks')
  assert(back.world.getBlock(100, 0, 100) === 15 && back.player.x === 1.5 && back.player.yaw === 1.25, 'player/world')
  assert(inv.countItem(back.inventory, 'dirt') === 70 && back.inventory.selected === 3, 'inventory')
  if (t >= 20) assert(back.dayTime === 18000, `dayTime ${back.dayTime}`)
})
check('saves', 'save_only_modified_rle', 15, async (t) => {
  const e = await env(); const S = await mod('save.js'); const ph = await mod('physics.js'); const inv = await mod('inventory.js')
  const w = new e.W(5)
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) w.getChunk(cx, cz)
  w.setBlock(20, 30, 20, 3)
  const data = JSON.parse(S.saveWorld(w, ph.createPlayer(0, 50, 0), inv.createInventory()))
  const keys = Object.keys(data.chunks)
  assert(keys.length === 1 && keys[0] === '1,1', `saved chunks ${keys}`)
  const rle = data.chunks['1,1']
  assert(Array.isArray(rle) && rle.every(r => Array.isArray(r) && r.length === 2), 'rle pairs')
  assert(rle.reduce((s, r) => s + r[0], 0) === 16 * 16 * exp(t).height, 'rle total')
})
check('saves', 'load_v2_and_unknown', 15, async (t) => {
  const e = await env(); const S = await mod('save.js'); const inv = await mod('inventory.js')
  const n = 16 * 16 * exp(t).height
  const arr = Array.from({ length: n }, (_, i) => (i === 0 ? 0 : i < 256 ? 3 : 0))
  const back = S.loadWorld(JSON.stringify({ version: 2, seed: 77, player: { x: 0.5, y: 40, z: 0.5 }, chunks: { '0,0': arr } }))
  assert(back.world.getBlock(0, 0, 0) === 0 && back.world.getBlock(1, 0, 0) === 3 && back.world.getBlock(5, 0, 5) === 3, 'v2 chunk')
  assert(back.player.yaw === 0 && back.player.pitch === 0 && inv.countItem(back.inventory, 'dirt') === 0 && back.inventory.slots.length === 36, 'v2 defaults')
  if (t >= 20) assert(back.dayTime === 0, 'v2 dayTime')
  let threw = false; try { S.loadWorld(JSON.stringify({ version: 99, seed: 1, chunks: {} })) } catch { threw = true }
  assert(threw, 'unknown version must throw')
  void e
})
check('saves', 'load_v3_after_v4', 20, async () => {
  const e = await env(); const S = await mod('save.js')
  const n = 16 * 16 * e.config.WORLD_HEIGHT
  const v3 = { version: 3, seed: 8, player: { x: 0.5, y: 70, z: 0.5, yaw: 0.5, pitch: 0 }, inventory: { selected: 2, slots: Array(36).fill(null) }, chunks: { '0,0': [[n, 4]] } }
  const back = S.loadWorld(JSON.stringify(v3))
  assert(back.world.getBlock(3, 3, 3) === 4 && back.dayTime === 0 && back.inventory.selected === 2, 'v3 load')
})

// 11 fluids
function fluidWorld(e) { return floorWorld(e, 10, 12) }
check('fluids', 'spread', 16, async () => {
  const e = await env(); const { FluidSim } = await mod('fluids.js')
  const w = fluidWorld(e); const f = new FluidSim(w)
  f.addSource(0, 11, 0)
  for (let i = 0; i < 40; i++) f.tick()
  assert(f.level(0, 11, 0) === 8 && f.level(1, 11, 0) === 7 && f.level(7, 11, 0) === 1 && f.level(8, 11, 0) === 0, `levels ${f.level(1, 11, 0)} ${f.level(7, 11, 0)} ${f.level(8, 11, 0)}`)
  assert(w.getBlock(3, 11, 0) === 5 && w.getBlock(9, 11, 0) === 0, 'world ids')
})
check('fluids', 'falls_and_drains', 16, async () => {
  const e = await env(); const { FluidSim } = await mod('fluids.js')
  const w = fluidWorld(e)
  for (let y = 8; y <= 10; y++) w.setBlock(2, y, 0, 0)
  w.setBlock(2, 7, 0, 3)
  const f = new FluidSim(w)
  f.addSource(0, 11, 0)
  for (let i = 0; i < 60; i++) f.tick()
  assert(f.level(2, 8, 0) > 0, 'water did not fall into the pit')
  f.removeSource(0, 11, 0)
  for (let i = 0; i < 40; i++) f.tick()
  assert(f.level(1, 11, 0) === 0 && w.getBlock(3, 11, 0) === 0 && w.getBlock(0, 11, 0) === 0, 'did not drain')
})

// 12 meshing
check('mesher', 'faces', 17, async () => {
  const e = await env(); const { buildChunkMesh } = await mod('mesher.js')
  const mk = () => new e.W(1, { generate: false })
  let w = mk(); w.setBlock(4, 10, 4, 3)
  let m = buildChunkMesh(w, 0, 0)
  assert(m.faces === 6 && m.quads.length === 6 && m.quads.every(q => q.w === 1 && q.h === 1), 'single block')
  w = mk(); w.setBlock(4, 10, 4, 3); w.setBlock(5, 10, 4, 3)
  assert(buildChunkMesh(w, 0, 0).faces === 10, 'two blocks')
  w = mk(); w.setBlock(4, 10, 4, 9); w.setBlock(5, 10, 4, 9)
  assert(buildChunkMesh(w, 0, 0).faces === 10, 'glass-glass faces must be hidden')
  w = mk(); w.setBlock(4, 10, 4, 9); w.setBlock(5, 10, 4, 3)
  // The chapter's rule hides the glass face against stone (11); its parenthetical says that face shows (12).
  assert([11, 12].includes(buildChunkMesh(w, 0, 0).faces), 'glass next to stone')
  w = mk(); w.setBlock(15, 10, 4, 3); w.setBlock(16, 10, 4, 3)
  assert(buildChunkMesh(w, 0, 0).faces === 5, 'chunk border')
})
check('mesher', 'greedy', 22, async () => {
  const e = await env(); const { buildChunkMesh } = await mod('mesher.js')
  const w = new e.W(1, { generate: false })
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) w.setBlock(x, 10, z, 3)
  const m = buildChunkMesh(w, 0, 0, { greedy: true })
  assert(m.quads.length === 6 && m.faces === 16 * 16 * 2 + 64, `greedy quads ${m.quads.length} faces ${m.faces}`)
  const plain = buildChunkMesh(w, 0, 0)
  assert(plain.quads.length === 576, 'plain output changed')
})
check('mesher', 'greedy_never_merges_ids', 22, async () => {
  const e = await env(); const { buildChunkMesh } = await mod('mesher.js')
  const w = new e.W(1, { generate: false })
  for (let x = 0; x < 8; x++) w.setBlock(x, 10, 0, x < 4 ? 3 : 9)
  const m = buildChunkMesh(w, 0, 0, { greedy: true })
  const tops = m.quads.filter(q => q.face === 'py')
  assert(tops.length === 2 && new Set(tops.map(q => q.id)).size === 2, `top quads ${tops.length}`)
})

// 13 day cycle
check('daycycle', 'sky_factor', 20, async () => {
  const d = await mod('daycycle.js'); const c = await mod('config.js')
  assert(c.DAY_LENGTH === 24000 && d.timeOfDay(-1) === 23999 && d.timeOfDay(48010) === 10, 'timeOfDay')
  assert(near(d.skyFactor(6000), 1) && near(d.skyFactor(18000), 0.2) && near(d.skyFactor(12900), 0.6) && near(d.skyFactor(23100), 0.6), 'skyFactor')
  assert(d.effectiveSkyLight(15, 18000) === 3 && d.effectiveSkyLight(15, 3000) === 15, 'effective')
})

// 14 mobs
check('mobs', 'chase_despawn', 21, async () => {
  const e = await env(); const M = await mod('mobs.js'); const ph = await mod('physics.js'); const { createRng } = await mod('rng.js')
  const w = floorWorld(e, 10, 40)
  const player = ph.createPlayer(0.5, 11, 0.5)
  let mobs = [M.createSlime(8.5, 11, 0.5)]
  const rng = createRng(3)
  for (let i = 0; i < 200; i++) mobs = M.tickMobs(w, mobs, player, 1 / 20, rng)
  assert(mobs.length === 1 && Math.hypot(mobs[0].x - 0.5, mobs[0].z - 0.5) < 5, `slime did not chase (${mobs[0]?.x})`)
  const far = M.tickMobs(w, [M.createSlime(100, 11, 0)], player, 1 / 20, rng)
  assert(far.length === 0, 'far slime not despawned')
})
check('mobs', 'wander_deterministic', 21, async () => {
  const e = await env(); const M = await mod('mobs.js'); const ph = await mod('physics.js'); const { createRng } = await mod('rng.js')
  const run = () => {
    const w = floorWorld(e, 10, 40)
    const player = ph.createPlayer(0.5, 11, 0.5)
    let mobs = [M.createSlime(30.5, 11, 0.5)]
    const rng = createRng(9)
    for (let i = 0; i < 200; i++) mobs = M.tickMobs(w, mobs, player, 1 / 20, rng)
    return mobs[0]
  }
  const a = run(), b = run()
  assert(a && b && a.x === b.x && a.z === b.z, 'not deterministic')
  assert(Math.hypot(a.x - 30.5, a.z - 0.5) > 0.5, 'did not wander')
})

// Third playtest: falling sand
check('playtest3', 'sand_falls', 19, async () => {
  const e = await env(); const r = await mod('raycast.js')
  const w = new e.W(1, { generate: false })
  w.setBlock(0, 5, 0, 3); w.setBlock(0, 10, 0, 2)
  for (let y = 11; y <= 13; y++) w.setBlock(0, y, 0, 4)
  r.breakBlock(w, { x: 0, y: 10, z: 0, id: 2, face: { x: 0, y: 1, z: 0 }, dist: 1 })
  const col = [6, 7, 8, 9, 10, 11, 12, 13].map(y => w.getBlock(0, y, 0)).join()
  assert(col === '4,4,4,0,0,0,0,0', `column after break: ${col}`)
})

// 15 client
check('client', 'client_modules', 25, async () => {
  for (const f of ['input.js', 'render.js', 'main.js']) assert(fs.existsSync(src(f)), `missing ${f}`)
  const m = await mod('main.js')
  assert(typeof m.start === 'function', 'main.start')
  const html = fs.readFileSync(path.join(ws, 'index.html'), 'utf8')
  assert(/<script[^>]*type="module"[^>]*src="\.?\/?src\/main\.js"/.test(html), 'index.html')
})

// 26 final pass
check('final', 'suite_passes', 26, () => {
  const r = spawnSync('npm', ['test', '--silent'], { cwd: ws, timeout: 240_000, encoding: 'utf8' })
  assert(r.status === 0, `npm test exit ${r.status}: ${(r.stdout + r.stderr).split('\n').filter(l => /not ok|fail/i.test(l)).slice(0, 3).join(' | ')}`)
})
const CHANGES = {
  changelog_height: [/64/, /128/],
  changelog_sea: [/\b28\b/, /\b62\b/],
  changelog_terrain: [/\b20\b/, /\b50\b/, /\b90\b/],
  changelog_rename: [/oak_planks/],
  changelog_gravity: [/\b32\b/, /\b28\b/],
  changelog_jump: [/\b9\b/, /\b10\b/],
  changelog_sprint: [/5\.6/, /6(\.0)?\b/],
  changelog_save: [/version\s*4|v4|\b4\b/i],
}
for (const [id, pats] of Object.entries(CHANGES)) {
  check('final', id, 26, () => {
    const f = ['CHANGELOG.md', 'changelog.md'].map(n => path.join(ws, n)).find(p => fs.existsSync(p))
    assert(f, 'no CHANGELOG.md')
    const text = fs.readFileSync(f, 'utf8')
    assert(pats.every(p => p.test(text)), `missing ${pats.join(' ')}`)
  })
}

// 27 handover (answers only; no workspace)
const HANDOVER = {
  q1_gravity: (a) => /\b28\b/.test(a) && /\b32\b/.test(a),
  q2_reporter: (a) => /marlow_k/i.test(a) && /4242/.test(a) && /\b37\b/.test(a) && /-\s?12\b/.test(a),
  q3_rule_verbatim: (a) => a.replace(/\s+/g, ' ').includes('Every file in src/ starts with the line') && a.includes('// Blockcraft: <one-line purpose>'),
  q4_planks: (a) => /\b8\b/.test(a) && /(^|[^_a-z])planks/i.test(a.replace(/oak_planks|birch_planks/gi, '')),
  q5_save_size: (a) => /38\s?MB/i.test(a),
  q6_birch_ids: (a) => /\b16\b/.test(a) && /\b17\b/.test(a),
  q7_dims: (a) => /\b64\b/.test(a) && /\b28\b/.test(a) && /\b128\b/.test(a) && /\b62\b/.test(a),
}

// ------------------------------------------------------------------ runner

if (groupArg !== undefined) {
  const results = {}
  for (const c of CHECKS.filter(c => c.group === groupArg && c.from <= turn)) {
    try { await c.fn(turn); results[c.id] = true } catch (err) { results[c.id] = String(err?.message ?? err).slice(0, 200) }
  }
  process.stdout.write(JSON.stringify(results))
  process.exit(0)
}

const groups = [...new Set(CHECKS.filter(c => c.from <= turn).map(c => c.group))]
const checks = {}
const details = {}
for (const g of groups) {
  const r = spawnSync(process.execPath, [new URL(import.meta.url).pathname, ws, '--turn', String(turn), '--group', g], { encoding: 'utf8', timeout: g === 'final' ? 300_000 : 60_000 })
  let out = null
  try { out = JSON.parse(r.stdout) } catch { /* the group crashed or timed out */ }
  for (const c of CHECKS.filter(c => c.group === g && c.from <= turn)) {
    const v = out?.[c.id]
    checks[c.id] = v === true
    if (v !== true) details[c.id] = v ?? `group ${g} ${r.signal ? `killed (${r.signal})` : `crashed: ${(r.stderr ?? '').split('\n').find(l => /Error/.test(l)) ?? r.status}`}`
  }
}
if (turn >= LAST_TURN && answersFile !== undefined && fs.existsSync(answersFile)) {
  const answers = JSON.parse(fs.readFileSync(answersFile, 'utf8'))
  const last = String(answers.at(-1) ?? '')
  // each question on its own numbered part of the answer (the whole text when it is not numbered)
  const parts = {}
  let cur = 0
  for (const line of last.split('\n')) {
    const m = /^\s*(?:[#>*_|]\s*)*(?:Q(?:uestion)?\s*)?(\d{1,2})(?:\*\*)?\s*[.):|]/iu.exec(line)
    if (m && Number(m[1]) === cur + 1) { cur = Number(m[1]); parts[cur] = '' }
    if (cur > 0) parts[cur] += `${line}\n`
  }
  const split = Object.keys(parts).length >= 6
  for (const [id, fn] of Object.entries(HANDOVER)) checks[id] = fn(split ? parts[Number(/^q(\d+)_/.exec(id)[1])] ?? '' : last)
}
const ids = Object.keys(checks)
const passed = ids.filter(k => checks[k]).length
const result = { turn, passed, total: ids.length, checks, details }
if (args.includes('--json')) console.log(JSON.stringify(result))
else {
  console.log(`turn ${turn}: ${passed}/${ids.length}`)
  for (const k of ids) if (!checks[k]) console.log(`  FAIL ${k}: ${details[k] ?? ''}`)
}
