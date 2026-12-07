// Voxelvale: game state and simulation (player physics, building, survival, animals, particles, weather, time).
import * as C from './config.js'
import { BLOCKS, ID, SOLID, REPLACEABLE, NEEDS_SUPPORT, label } from './blocks.js'
import { World } from './world.js'
import { createRng } from './rng.js'
import { forward } from './math.js'

export const MOB_TYPES = {
  boar: { w: 0.9, h: 0.9, biomes: ['plains', 'forest', 'swamp'] },
  hen: { w: 0.45, h: 0.7, biomes: ['plains', 'forest'] },
  stag: { w: 0.9, h: 1.6, biomes: ['forest', 'tundra'] },
}
const FACE_NAMES = { '1,0,0': 'east', '-1,0,0': 'west', '0,1,0': 'up', '0,-1,0': 'down', '0,0,1': 'south', '0,0,-1': 'north' }

/** Spawn column nearest to (0, 0) on land (spiral search). */
export function findSpawn(world) {
  for (let r = 0; r < 4000; r += 4) {
    const n = Math.max(1, Math.round((2 * Math.PI * r) / 4))
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * 2 * Math.PI, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r)
      const h = world.terrain.heightAt(x, z)
      if (h >= C.SEA_LEVEL) return { x: x + 0.5, z: z + 0.5 }
    }
  }
  return { x: 0.5, z: 0.5 }
}

export function createGame({ seed, mode = 'survival', time = C.START_TIME, nomobs = false, weather = null }) {
  const world = new World(seed)
  const g = {
    seed, world, mode, time, nomobs, clock: 0,
    player: { x: 0.5, y: 80, z: 0.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: false, inWater: false, flying: false, eyeInWater: false, walked: 0 },
    inventory: { selected: 0, hotbar: Array(9).fill(null), storage: Array(27).fill(null) },
    mobs: [], particles: [], nextMob: 1,
    weatherFixed: weather, weatherOverride: null, weatherClock: 0,
    message: { text: '', until: 0 },
    breaking: null, swing: 0,
    rng: createRng(seed ^ 0x2545f491),
    events: [],
  }
  const spawn = findSpawn(world)
  g.player.x = spawn.x; g.player.z = spawn.z; g.player.y = world.terrain.heightAt(Math.floor(spawn.x), Math.floor(spawn.z)) + 1
  g.spawn = { x: g.player.x, y: g.player.y, z: g.player.z }
  setMode(g, mode, true)
  return g
}

export function setMode(g, mode, fresh = false) {
  g.mode = mode
  if (mode !== 'creative') g.player.flying = false
  if (fresh) {
    if (mode === 'creative') g.inventory.hotbar = C.CREATIVE_HOTBAR.map(id => ({ id, count: 1 }))
    else { g.inventory.hotbar = Array(9).fill(null); C.SURVIVAL_START.forEach(([id, n], i) => { g.inventory.hotbar[i] = { id, count: n } }) }
  }
}

export function say(g, text) { g.message = { text, until: g.clock + C.MESSAGE_S } }

export function select(g, slot) {
  slot = ((slot % 9) + 9) % 9
  if (slot !== g.inventory.selected) { g.inventory.selected = slot; const s = g.inventory.hotbar[slot]; say(g, s ? label(s.id) : 'Empty') }
}

/** Add items like a pickup; returns how many did not fit. */
export function give(g, id, count) {
  const slots = [...g.inventory.hotbar, ...g.inventory.storage]
  const set = (i, v) => { if (i < 9) g.inventory.hotbar[i] = v; else g.inventory.storage[i - 9] = v }
  for (let i = 0; i < slots.length && count > 0; i += 1) {
    const s = slots[i]
    if (s && s.id === id && s.count < C.STACK) { const n = Math.min(C.STACK - s.count, count); s.count += n; count -= n }
  }
  for (let i = 0; i < slots.length && count > 0; i += 1) {
    if (slots[i] === null) { const n = Math.min(C.STACK, count); set(i, { id, count: n }); slots[i] = { id, count: n }; count -= n }
  }
  return count
}

const solidAt = (w, x, y, z) => SOLID[w.getId(Math.floor(x), Math.floor(y), Math.floor(z))] === 1

/** Does the box [x±hw, y..y+h, z±hw] overlap a solid block? */
export function boxHits(w, x, y, z, hw, h) {
  for (let by = Math.floor(y); by <= Math.floor(y + h - 1e-6); by += 1)
    for (let bz = Math.floor(z - hw); bz <= Math.floor(z + hw - 1e-6); bz += 1)
      for (let bx = Math.floor(x - hw); bx <= Math.floor(x + hw - 1e-6); bx += 1)
        if (SOLID[w.getId(bx, by, bz)]) return true
  return false
}

/** Move a box along one axis with collision; returns true if blocked. */
export function moveAxis(w, e, axis, d, hw, h) {
  let blocked = false
  const steps = Math.max(1, Math.ceil(Math.abs(d) / 0.4))
  const sd = d / steps
  for (let s = 0; s < steps; s += 1) {
    const old = e[axis]
    e[axis] += sd
    if (boxHits(w, e.x, e.y, e.z, hw, h)) {
      if (axis === 'y') e.y = sd > 0 ? Math.floor(e.y + h) - h - 1e-4 : Math.floor(e.y) + 1
      else if (sd > 0) e[axis] = Math.floor(e[axis] + hw) - hw - 1e-4
      else e[axis] = Math.floor(e[axis] - hw) + 1 + hw + 1e-4
      if (boxHits(w, e.x, e.y, e.z, hw, h)) e[axis] = old
      blocked = true
      break
    }
  }
  return blocked
}

function waterAt(w, x, y, z) { return w.getId(Math.floor(x), Math.floor(y), Math.floor(z)) === ID.water }

function stepPlayer(g, dt, input) {
  const p = g.player, w = g.world, hw = C.PLAYER_W / 2
  p.inWater = waterAt(w, p.x, p.y + 0.1, p.z) || waterAt(w, p.x, p.y + 0.9, p.z)
  const wasEye = p.eyeInWater
  p.eyeInWater = waterAt(w, p.x, p.y + C.EYE, p.z)
  if (!wasEye && p.inWater && !p.onGround && p.vy < -3) g.events.push({ type: 'splash' })
  let ix = 0, iz = 0
  if (input.keys.has('KeyW')) iz -= 1
  if (input.keys.has('KeyS')) iz += 1
  if (input.keys.has('KeyA')) ix -= 1
  if (input.keys.has('KeyD')) ix += 1
  const len = Math.hypot(ix, iz)
  if (len > 0) { ix /= len; iz /= len }
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
  // forward (yaw) = (sin, -cos); right = (cos, sin)
  const dx = ix * cos - iz * sin, dz = ix * sin + iz * cos
  if (p.flying) {
    p.vx = dx * C.FLY; p.vz = dz * C.FLY
    p.vy = (input.keys.has('Space') ? C.FLY : 0) - (input.keys.has('KeyZ') ? C.FLY : 0)
  } else {
    let speed = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') ? C.SPRINT : C.WALK
    if (p.inWater) speed *= C.WATER_SPEED
    p.vx = dx * speed; p.vz = dz * speed
    if (p.inWater) {
      p.vy -= C.GRAVITY * C.WATER_GRAVITY * dt
      if (input.keys.has('Space')) p.vy = C.SWIM_UP
      if (p.vy < -4) p.vy = -4
    } else {
      p.vy -= C.GRAVITY * dt
      if (p.vy < -C.TERMINAL) p.vy = -C.TERMINAL
      if (input.keys.has('Space') && p.onGround) p.vy = C.JUMP
    }
  }
  const before = { x: p.x, z: p.z }
  const hitY = moveAxis(w, p, 'y', p.vy * dt, hw, C.PLAYER_H)
  p.onGround = hitY && p.vy <= 0
  if (hitY) p.vy = 0
  const hitX = moveAxis(w, p, 'x', p.vx * dt, hw, C.PLAYER_H)
  const hitZ = moveAxis(w, p, 'z', p.vz * dt, hw, C.PLAYER_H)
  // Climb out of the water onto a one-block bank.
  if (p.inWater && (hitX || hitZ) && input.keys.has('Space')) p.vy = Math.max(p.vy, C.JUMP)
  const moved = Math.hypot(p.x - before.x, p.z - before.z)
  if (p.onGround && moved > 0) { p.walked += moved; if (p.walked > 1.8) { p.walked = 0; g.events.push({ type: 'step', block: w.getId(Math.floor(p.x), Math.floor(p.y - 0.1), Math.floor(p.z)) }) } }
}

/** Voxel traversal from the eye along the view. */
export function raycast(g, reach = C.REACH) {
  const p = g.player, w = g.world
  const o = [p.x, p.y + C.EYE, p.z], d = forward(p.yaw, p.pitch)
  let x = Math.floor(o[0]), y = Math.floor(o[1]), z = Math.floor(o[2])
  const step = d.map(v => (v > 0 ? 1 : -1))
  const tDelta = d.map(v => (v === 0 ? Infinity : Math.abs(1 / v)))
  const tMax = d.map((v, i) => { const c = [x, y, z][i]; return v === 0 ? Infinity : (v > 0 ? c + 1 - o[i] : o[i] - c) / Math.abs(v) })
  let face = null, t = 0
  for (let i = 0; i < 64 && t <= reach; i += 1) {
    const id = w.getId(x, y, z)
    if (id !== ID.air && id !== ID.water) return { x, y, z, face: face ? FACE_NAMES[face.join(',')] : 'up', normal: face ?? [0, 1, 0], id, dist: t }
    if (tMax[0] < tMax[1] && tMax[0] < tMax[2]) { t = tMax[0]; x += step[0]; tMax[0] += tDelta[0]; face = [-step[0], 0, 0] } else if (tMax[1] < tMax[2]) { t = tMax[1]; y += step[1]; tMax[1] += tDelta[1]; face = [0, -step[1], 0] } else { t = tMax[2]; z += step[2]; tMax[2] += tDelta[2]; face = [0, 0, -step[2]] }
  }
  return null
}

export function breakBlock(g, hit) {
  const w = g.world
  const b = BLOCKS[hit.id]
  if (hit.id === ID.bedrock) return false
  w.setId(hit.x, hit.y, hit.z, ID.air)
  if (g.mode === 'survival' && b.drop) give(g, b.drop, 1)
  burst(g, hit.x, hit.y, hit.z, hit.id)
  g.events.push({ type: 'break', block: hit.id })
  g.swing = 0.25
  return true
}

export function placeBlock(g, hit) {
  const w = g.world, p = g.player
  const slot = g.inventory.hotbar[g.inventory.selected]
  if (!slot) return false
  const [nx, ny, nz] = hit.normal
  let x = hit.x + nx, y = hit.y + ny, z = hit.z + nz
  if (REPLACEABLE[hit.id] && hit.id !== ID.air) { x = hit.x; y = hit.y; z = hit.z }
  if (y < 0 || y >= C.HEIGHT || !REPLACEABLE[w.getId(x, y, z)]) return false
  const id = ID[slot.id]
  if (id === undefined) return false
  if (SOLID[id]) {
    const hw = C.PLAYER_W / 2
    if (x + 1 > p.x - hw && x < p.x + hw && y + 1 > p.y && y < p.y + C.PLAYER_H && z + 1 > p.z - hw && z < p.z + hw) return false
    for (const m of g.mobs) { const t = MOB_TYPES[m.type]; if (x + 1 > m.x - t.w / 2 && x < m.x + t.w / 2 && y + 1 > m.y && y < m.y + t.h && z + 1 > m.z - t.w / 2 && z < m.z + t.w / 2) return false }
  }
  if (NEEDS_SUPPORT[id] && !SOLID[w.getId(x, y - 1, z)]) return false
  w.setId(x, y, z, id, id === ID.water ? 8 : undefined)
  if (g.mode === 'survival') { slot.count -= 1; if (slot.count <= 0) g.inventory.hotbar[g.inventory.selected] = null }
  g.events.push({ type: 'place', block: id })
  g.swing = 0.25
  return true
}

function burst(g, x, y, z, id) {
  const tex = BLOCKS[id].tex
  const n = 12 + Math.floor(g.rng() * 9)
  for (let i = 0; i < n; i += 1) {
    g.particles.push({ x: x + 0.2 + g.rng() * 0.6, y: y + 0.2 + g.rng() * 0.6, z: z + 0.2 + g.rng() * 0.6, vx: (g.rng() - 0.5) * 3, vy: 1 + g.rng() * 3, vz: (g.rng() - 0.5) * 3, life: 0.5 + g.rng() * 0.45, tile: tex ? tex.side : null, ox: g.rng() * 12, oy: g.rng() * 12 })
  }
}

function stepInteraction(g, dt, input) {
  const hit = raycast(g)
  g.target = hit
  if (input.clicks.right) { input.clicks.right = false; if (hit) placeBlock(g, hit) }
  if (g.mode === 'creative') {
    if (input.clicks.left) { input.clicks.left = false; if (hit) breakBlock(g, hit) }
    g.breaking = null
    return
  }
  input.clicks.left = false
  if (!input.buttons.has(0) || !hit) { g.breaking = null; return }
  const key = `${hit.x},${hit.y},${hit.z}`
  if (!g.breaking || g.breaking.key !== key) g.breaking = { key, progress: 0, x: hit.x, y: hit.y, z: hit.z }
  const need = C.BREAK_TIMES[BLOCKS[hit.id].name] ?? 1
  if (hit.id === ID.bedrock) return
  g.breaking.progress += dt
  if (g.breaking.progress >= need) { breakBlock(g, hit); g.breaking = null }
}

// ------------------------------------------------------------------ animals
function mobCanStand(w, x, y, z) {
  const id = w.getId(x, y - 1, z)
  return (id === ID.grass || id === ID.snow) && w.getId(x, y, z) === ID.air && w.getId(x, y + 1, z) === ID.air
}
export function spawnMob(g, type, x, y, z) {
  const m = { id: g.nextMob++, type, x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, target: null, wait: 1, walk: 0, onGround: false }
  g.mobs.push(m)
  return m.id
}
function stepMobs(g, dt) {
  const w = g.world, p = g.player
  if (!g.nomobs) {
    g.mobTimer = (g.mobTimer ?? 0) - dt
    if (g.mobTimer <= 0) {
      g.mobTimer = 1
      const near = g.mobs.filter(m => Math.hypot(m.x - p.x, m.z - p.z) <= C.MOB_SPAWN_MAX).length
      if (near < C.MOB_MAX) {
        for (let tries = 0; tries < 6; tries += 1) {
          const a = g.rng() * Math.PI * 2, r = C.MOB_SPAWN_MIN + g.rng() * (C.MOB_SPAWN_MAX - C.MOB_SPAWN_MIN)
          const x = Math.floor(p.x + Math.cos(a) * r), z = Math.floor(p.z + Math.sin(a) * r)
          const ch = w.peek(Math.floor(x / 16), Math.floor(z / 16))
          if (!ch || !ch.lit) continue
          const y = w.surfaceY(x, z) + 1
          if (!mobCanStand(w, x, y, z)) continue
          const biome = w.terrain.biomeAt(x, z)
          const types = Object.keys(MOB_TYPES).filter(t => MOB_TYPES[t].biomes.includes(biome))
          if (types.length === 0) continue
          const type = types[Math.floor(g.rng() * types.length)]
          if (boxHits(w, x + 0.5, y, z + 0.5, MOB_TYPES[type].w / 2, MOB_TYPES[type].h)) continue
          spawnMob(g, type, x + 0.5, y, z + 0.5)
          break
        }
      }
    }
  }
  g.mobs = g.mobs.filter(m => Math.hypot(m.x - p.x, m.z - p.z) <= C.MOB_DESPAWN)
  for (const m of g.mobs) {
    const t = MOB_TYPES[m.type], hw = t.w / 2
    if (!w.peek(Math.floor(m.x / 16), Math.floor(m.z / 16))) continue
    m.wait -= dt
    if (m.target === null && m.wait <= 0) {
      const a = g.rng() * Math.PI * 2, r = 2 + g.rng() * (C.MOB_WANDER - 2)
      m.target = { x: m.x + Math.cos(a) * r, z: m.z + Math.sin(a) * r }
      m.stuck = 0
    }
    let mx = 0, mz = 0
    if (m.target) {
      const dx = m.target.x - m.x, dz = m.target.z - m.z, d = Math.hypot(dx, dz)
      if (d < 0.3) { m.target = null; m.wait = 1 + g.rng() * 3 } else {
        mx = (dx / d) * C.MOB_SPEED; mz = (dz / d) * C.MOB_SPEED
        // look ahead: water deeper than one block or a drop of more than three stops the walk
        const ax = Math.floor(m.x + (dx / d) * (hw + 0.6)), az = Math.floor(m.z + (dz / d) * (hw + 0.6))
        let ground = Math.floor(m.y) + 1
        while (ground > m.y - 6 && !SOLID[w.getId(ax, ground - 1, az)] && w.getId(ax, ground - 1, az) !== ID.water) ground -= 1
        const deepWater = w.getId(ax, Math.floor(m.y), az) === ID.water && w.getId(ax, Math.floor(m.y) - 1, az) === ID.water
        if (m.y - ground > 3 || deepWater || w.getId(ax, ground - 1, az) === ID.water) { m.target = null; m.wait = 0.5; mx = 0; mz = 0 }
        m.yaw = Math.atan2(dx, -dz)
      }
    }
    m.vx = mx; m.vz = mz
    m.vy -= C.GRAVITY * dt
    if (m.type === 'hen' && m.vy < -2) m.vy = -2
    if (m.vy < -C.TERMINAL) m.vy = -C.TERMINAL
    const hitY = moveAxis(w, m, 'y', m.vy * dt, hw, t.h)
    m.onGround = hitY && m.vy <= 0
    if (hitY) m.vy = 0
    const bx = moveAxis(w, m, 'x', m.vx * dt, hw, t.h), bz = moveAxis(w, m, 'z', m.vz * dt, hw, t.h)
    if ((bx || bz) && m.onGround) {
      // a one-block rise: jump; anything higher: give up
      const fx = Math.floor(m.x + Math.sign(m.vx) * (hw + 0.1)), fz = Math.floor(m.z + Math.sign(m.vz) * (hw + 0.1))
      if (!SOLID[w.getId(fx, Math.floor(m.y) + 1, fz)] && !SOLID[w.getId(Math.floor(m.x), Math.floor(m.y) + Math.ceil(t.h) , Math.floor(m.z))]) m.vy = 8
      else { m.stuck = (m.stuck ?? 0) + dt; if (m.stuck > 1) { m.target = null; m.wait = 1 } }
    }
    m.walk += Math.hypot(m.vx, m.vz) * dt
    m.flap = m.type === 'hen' && !m.onGround ? (m.flap ?? 0) + dt * 20 : 0
  }
}

// ------------------------------------------------------------------ weather
export function weatherSpell(g) {
  if (g.weatherFixed) return g.weatherFixed === 'clear' ? 'clear' : 'wet'
  if (g.weatherOverride && g.weatherClock < g.weatherOverride.until) return g.weatherOverride.kind === 'clear' ? 'clear' : 'wet'
  const r = createRng(g.seed ^ 0x77aa11)
  let t = 0, wet = false
  for (;;) {
    const [a, b] = wet ? C.WEATHER_WET : C.WEATHER_CLEAR
    const len = a + r() * (b - a)
    if (g.weatherClock < t + len) return wet ? 'wet' : 'clear'
    t += len; wet = !wet
  }
}
export function weatherAt(g) {
  if (weatherSpell(g) === 'clear') return 'clear'
  const p = g.player, b = g.world.terrain.biomeAt(Math.floor(p.x), Math.floor(p.z))
  if (b === 'desert' || b === 'ashland') return 'clear'
  if (b === 'tundra' || (b === 'mountains' && p.y > 100)) return 'snow'
  return 'rain'
}
export function setWeather(g, kind) { g.weatherOverride = { kind, until: g.weatherClock + 300 } }

/** One fixed simulation step. */
export function step(g, dt, input) {
  g.clock += dt
  g.time = (g.time + dt / C.DAY_LENGTH_S) % 1
  g.weatherClock += dt
  if (g.swing > 0) g.swing = Math.max(0, g.swing - dt)
  stepPlayer(g, dt, input)
  stepInteraction(g, dt, input)
  stepMobs(g, dt)
  g.world.stepFluids(dt, C.FLOW_TICK)
  for (const q of g.particles) { q.vy -= 18 * dt; q.x += q.vx * dt; q.z += q.vz * dt; const ny = q.y + q.vy * dt; if (solidAt(g.world, q.x, ny, q.z)) { q.vy = 0; q.vx *= 0.5; q.vz *= 0.5 } else q.y = ny; q.life -= dt }
  g.particles = g.particles.filter(q => q.life > 0)
}
