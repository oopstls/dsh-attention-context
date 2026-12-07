// Voxelvale: browser entry point (loop, chunk streaming, input, HUD, menus, saves, test hook).
import * as C from './config.js'
import { BLOCKS, ID, NAMES, label } from './blocks.js'
import { buildAtlas, tileOrigin, ATLAS_SIZE } from './textures.js'
import { meshChunk } from './mesher.js'
import { createRenderer } from './render.js'
import { createGame, step, raycast, select, give, setMode, spawnMob, weatherAt, setWeather, MOB_TYPES, say } from './game.js'
import { serialize, parse, worldKey, loadSettings, saveSettings } from './save.js'
import { ckey } from './world.js'
import { hexRgb, mix3, smoothstep, norm } from './math.js'
import { createAudio } from './audio.js'

const params = new URLSearchParams(location.search)
const num = (k, d) => (params.has(k) && Number.isFinite(Number(params.get(k))) ? Number(params.get(k)) : d)
const canvas = document.getElementById('view'), hud = document.getElementById('hud'), ui = document.getElementById('ui')
const ctx = hud.getContext('2d')
const atlasPixels = buildAtlas()
const renderer = createRenderer(canvas, atlasPixels)
let settings = loadSettings(localStorage)
const sessionRd = params.has('rd') ? num('rd', C.RENDER_DISTANCE) : null
const rd = () => sessionRd ?? settings.renderDistance
const audio = createAudio(() => settings.volume)

let g = null
let paused = params.get('paused') === '1'
let screen = 'title'
let debug = false
let readyFlag = false
let framesDrawn = 0
const input = { keys: new Set(), buttons: new Set(), clicks: { left: false, right: false } }
const settledWaiters = []
let lastFrameMs = 16, fpsFrames = [], benchResult = null
let saveTimer = 0

// ------------------------------------------------------------------ icons for the HUD
const iconCanvas = document.createElement('canvas')
iconCanvas.width = ATLAS_SIZE; iconCanvas.height = ATLAS_SIZE
iconCanvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(atlasPixels.buffer.slice(0)), ATLAS_SIZE, ATLAS_SIZE), 0, 0)
function drawIcon(c, id, x, y, size) {
  const b = BLOCKS[ID[id]]
  if (!b || !b.tex) { c.fillStyle = id === 'water' ? '#2E6FB7' : '#888'; c.fillRect(x + 6, y + 6, size - 12, size - 12); return }
  const [tx, ty] = tileOrigin(b.kind === 'cross' || b.kind === 'torch' ? b.tex.side : b.tex.top)
  c.imageSmoothingEnabled = false
  c.drawImage(iconCanvas, tx, ty, 16, 16, x, y, size, size)
  if (b.tint) { c.globalCompositeOperation = 'multiply'; c.fillStyle = 'rgb(120,190,80)'; c.fillRect(x, y, size, size); c.globalCompositeOperation = 'source-over' }
}

// ------------------------------------------------------------------ world start
function startWorld(seed, fresh) {
  const mode = params.get('mode') === 'creative' || params.get('mode') === 'survival' ? params.get('mode') : 'survival'
  g = createGame({ seed, mode, time: params.has('time') ? num('time', C.START_TIME) : C.START_TIME, nomobs: params.get('nomobs') === '1', weather: params.get('weather') })
  g.world.onDirty = (c) => { if (c.meshed) dirty.add(c) }
  const text = fresh ? null : localStorage.getItem(worldKey(seed))
  if (text) {
    try {
      const s = parse(text)
      for (const [k, v] of s.chunks) {
        const [cx, cz] = k.split(',').map(Number)
        const c = g.world.chunk(cx, cz)
        c.blocks = v.blocks; if (v.fluid) c.fluid = v.fluid; else { c.fluid = new Uint8Array(c.blocks.length); for (let i = 0; i < c.blocks.length; i += 1) if (c.blocks[i] === ID.water) c.fluid[i] = 8 }
        c.modified = true; g.world.modified.add(c.key)
      }
      if (s.player) Object.assign(g.player, s.player)
      if (s.inventory) g.inventory = { selected: s.inventory.selected ?? 0, hotbar: s.inventory.hotbar ?? Array(9).fill(null), storage: s.inventory.storage ?? Array(27).fill(null) }
      if (params.get('mode') !== 'creative' && params.get('mode') !== 'survival') g.mode = s.mode
      if (params.has('time')) g.time = num('time', g.time); else if (typeof s.time === 'number') g.time = s.time
    } catch (e) { console.warn('save could not be read', e) }
  }
  readyFlag = false
  screen = 'loading'
  renderUi()
}

// ------------------------------------------------------------------ chunk streaming
const dirty = new Set()
let order = [], orderKey = ''
function updateOrder() {
  const p = g.player, pcx = Math.floor(p.x / 16), pcz = Math.floor(p.z / 16), r = rd()
  const k = `${pcx},${pcz},${r}`
  if (k === orderKey) return
  orderKey = k
  order = []
  for (let dz = -r; dz <= r; dz += 1) for (let dx = -r; dx <= r; dx += 1) order.push([pcx + dx, pcz + dz, dx * dx + dz * dz])
  order.sort((a, b) => a[2] - b[2])
}
function remesh(c) {
  const m = meshChunk(g.world, c, settings.smoothLighting)
  renderer.upload(c.key, c.cx, c.cz, m)
  c.meshed = true; c.dirty = false; dirty.delete(c)
}
function neighboursLit(c) {
  for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) { const n = g.world.peek(c.cx + dx, c.cz + dz); if (!n || !n.lit) return false }
  return true
}
// terrain generation runs in two workers; a chunk that is needed before its answer arrives waits for it
const pending = new Set()
let pool = null, nextWorker = 0
function workers() {
  if (pool !== null) return pool
  try {
    pool = [0, 1].map(() => {
      const wk = new Worker(new URL('./genworker.js', import.meta.url), { type: 'module' })
      wk.onmessage = (e) => {
        const { seed, cx, cz, blocks, fluid } = e.data
        pending.delete(ckey(cx, cz))
        if (g && g.world.seed === seed) g.world.install(cx, cz, blocks, fluid)
      }
      wk.onerror = () => { pool = []; pending.clear() }
      return wk
    })
  } catch { pool = [] }
  return pool
}
/** Ask a worker for a chunk; false when there are no workers (generate it here instead). */
function request(cx, cz) {
  const p = workers()
  if (p.length === 0) return false
  const k = ckey(cx, cz)
  if (!pending.has(k) && pending.size < 24) { pending.add(k); p[nextWorker++ % p.length].postMessage({ seed: g.world.seed, cx, cz }) }
  return true
}
function work(budget) {
  const t0 = performance.now(), w = g.world
  const over = () => performance.now() - t0 > budget
  updateOrder()
  for (const c of [...dirty]) { if (!w.chunks.has(c.key)) { dirty.delete(c); continue } if (neighboursLit(c)) remesh(c); if (over()) return false }
  for (const [cx, cz] of order) {
    const c = w.peek(cx, cz)
    if (c && c.meshed && !c.dirty) continue
    let waiting = false
    for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
      if (w.peek(cx + dx, cz + dz)) continue
      if (request(cx + dx, cz + dz)) { waiting = true; continue }
      w.chunk(cx + dx, cz + dz); if (over()) return false
    }
    if (waiting) continue
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) { const n = w.peek(cx + dx, cz + dz); if (!n.lit) { w.lightChunk(n); if (over()) return false } }
    remesh(w.peek(cx, cz))
    if (over()) return false
  }
  return true
}
function settled() {
  if (!g || dirty.size > 0) return false
  updateOrder()
  for (const [cx, cz] of order) { const c = g.world.peek(cx, cz); if (!c || !c.meshed || c.dirty) return false }
  return true
}
let unloadClock = 0
function unload() {
  const p = g.player, pcx = Math.floor(p.x / 16), pcz = Math.floor(p.z / 16), r = rd()
  for (const c of [...g.world.chunks.values()]) {
    const d = Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz))
    if (c.meshed && d > r + C.UNLOAD_MARGIN) { renderer.free(c.key); c.meshed = false; dirty.delete(c) }
    if (!c.modified && d > r + C.UNLOAD_MARGIN + 3) g.world.drop(c)
  }
}

// ------------------------------------------------------------------ sky and frame description
function skyState() {
  const t = g.time, th = t * 2 * Math.PI, tilt = 20 * Math.PI / 180
  const sunDir = norm([Math.cos(th), Math.sin(th) * Math.cos(tilt), Math.sin(th) * Math.sin(tilt)])
  const e = sunDir[1]
  const day = smoothstep(-0.2, 0.25, e)
  const wet = weatherAt(g) !== 'clear'
  const dark = wet ? C.WEATHER_DARKEN : 1
  let zenith = mix3(hexRgb(C.SKY_NIGHT_ZENITH), hexRgb(C.SKY_NOON_ZENITH), day)
  let horizon = mix3(hexRgb(C.SKY_NIGHT_HORIZON), hexRgb(C.SKY_NOON_HORIZON), day)
  const sunsetAmt = Math.max(0, 1 - Math.abs(e) / 0.3) * (wet ? 0.3 : 1)
  zenith = zenith.map(v => v * dark); horizon = horizon.map(v => v * dark)
  const ash = g.world.terrain.biomeAt(Math.floor(g.player.x), Math.floor(g.player.z)) === 'ashland'
  let fog = mix3(horizon, hexRgb(C.SKY_SUNSET), sunsetAmt * 0.35)
  if (ash) fog = mix3(fog, [0.55, 0.53, 0.5].map(v => v * (0.3 + 0.7 * day)), 0.6)
  const sunVis = smoothstep(-0.05, 0.1, e), moonVis = smoothstep(-0.05, 0.1, -e)
  const lightDir = e > -0.05 ? sunDir : sunDir.map(v => -v)
  const direct = e > -0.05 ? sunVis : moonVis * 0.35
  return { sunDir, zenith, horizon, sunset: hexRgb(C.SKY_SUNSET), sunsetAmt, stars: 1 - smoothstep(-0.25, 0.0, e), sunVis, moonVis, fog, lightDir, direct, daylight: (C.NIGHT_LIGHT + (1 - C.NIGHT_LIGHT) * day) * (wet ? 0.85 : 1), ash, wet }
}

const cloudCache = { key: '', data: null }
function cloudInstances(eye) {
  const off = g.clock * C.CLOUD_SPEED
  const ci = Math.floor((eye[0] - off) / 12), cj = Math.floor(eye[2] / 12)
  const key = `${ci},${cj},${Math.floor(off * 4)}`
  if (cloudCache.key === key) return cloudCache.data
  const out = []
  for (let j = cj - 22; j <= cj + 22; j += 1) for (let i = ci - 22; i <= ci + 22; i += 1) {
    const n = g.world.terrain.climate(i * 37.1, j * 37.1).A * 0.5 + (hashCell(i, j) - 0.5) * 0.6
    if (n > 0.08) out.push(i * 12 + off + 6, C.CLOUD_Y + 2, j * 12 + 6)
  }
  cloudCache.key = key; cloudCache.data = new Float32Array(out)
  return cloudCache.data
}
function hashCell(i, j) { let h = (i * 374761393 + j * 668265263 + g.seed * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }

const MOB_LOOK = {
  boar: { body: [0.9, 0.6, 1.2, '#7A4E36'], head: [0.6, 0.55, 0.5, '#8B5B40'], snout: [0.3, 0.2, 0.15, '#D9A07A'], legs: [0.22, 0.35, 0.22, '#5A3826'], legY: 0, n: 4, tusk: true },
  hen: { body: [0.4, 0.4, 0.55, '#F1EEE6'], head: [0.25, 0.3, 0.25, '#F7F4EC'], snout: [0.12, 0.08, 0.12, '#E8A23A'], legs: [0.07, 0.3, 0.07, '#E8A23A'], n: 2, wings: true },
  stag: { body: [0.8, 0.7, 1.3, '#A47149'], head: [0.45, 0.5, 0.55, '#B07C52'], snout: [0.25, 0.2, 0.2, '#3A2A1E'], legs: [0.18, 0.9, 0.18, '#7E5536'], n: 4, antlers: true },
}
function rgba(h, a = 1) { return [...hexRgb(h), a] }
function model(x, y, z, yaw, sx, sy, sz, px = 0, py = 0, pz = 0, pitch = 0) {
  // translate(x,y,z) * rotY(yaw) * translate(px,py,pz) * rotX(pitch) * scale
  const c = Math.cos(-yaw), s = Math.sin(-yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const R = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0]
  const P = [1, 0, 0, 0, cp, sp, 0, -sp, cp]
  const m = new Float32Array(16)
  const RP = [
    [R[0] * P[0] + R[4] * P[1] + R[8] * P[2], R[1] * P[0] + R[5] * P[1] + R[9] * P[2], R[2] * P[0] + R[6] * P[1] + R[10] * P[2]],
    [R[0] * P[3] + R[4] * P[4] + R[8] * P[5], R[1] * P[3] + R[5] * P[4] + R[9] * P[5], R[2] * P[3] + R[6] * P[4] + R[10] * P[5]],
    [R[0] * P[6] + R[4] * P[7] + R[8] * P[8], R[1] * P[6] + R[5] * P[7] + R[9] * P[8], R[2] * P[6] + R[6] * P[7] + R[10] * P[8]],
  ]
  m[0] = RP[0][0] * sx; m[1] = RP[0][1] * sx; m[2] = RP[0][2] * sx
  m[4] = RP[1][0] * sy; m[5] = RP[1][1] * sy; m[6] = RP[1][2] * sy
  m[8] = RP[2][0] * sz; m[9] = RP[2][1] * sz; m[10] = RP[2][2] * sz
  m[12] = x + R[0] * px + R[4] * py + R[8] * pz; m[13] = y + R[1] * px + R[5] * py + R[9] * pz; m[14] = z + R[2] * px + R[6] * py + R[10] * pz; m[15] = 1
  return m
}
function mobBoxes(m, skyLit) {
  const L = MOB_LOOK[m.type], t = MOB_TYPES[m.type]
  const out = []
  const swing = Math.sin(m.walk * 6) * 0.6
  const legH = L.legs[1], bodyY = legH + L.body[1] / 2
  // body box centred: our unit cube spans -0.5..0.5
  out.push({ model: model(m.x, m.y, m.z, m.yaw, L.body[0], L.body[1], L.body[2], 0, bodyY, 0), color: rgba(L.body[3]), lit: skyLit })
  const hz = -L.body[2] / 2 - L.head[2] / 2 + 0.05, hy = bodyY + L.body[1] * 0.35
  out.push({ model: model(m.x, m.y, m.z, m.yaw, L.head[0], L.head[1], L.head[2], 0, hy, hz), color: rgba(L.head[3]), lit: skyLit })
  out.push({ model: model(m.x, m.y, m.z, m.yaw, L.snout[0], L.snout[1], L.snout[2], 0, hy - L.head[1] * 0.15, hz - L.head[2] / 2 - L.snout[2] / 2), color: rgba(L.snout[3]), lit: skyLit })
  out.push({ model: model(m.x, m.y, m.z, m.yaw, 0.08, 0.08, 0.02, -L.head[0] * 0.25, hy + L.head[1] * 0.15, hz - L.head[2] / 2 - 0.01), color: rgba('#141418'), lit: skyLit })
  out.push({ model: model(m.x, m.y, m.z, m.yaw, 0.08, 0.08, 0.02, L.head[0] * 0.25, hy + L.head[1] * 0.15, hz - L.head[2] / 2 - 0.01), color: rgba('#141418'), lit: skyLit })
  const lx = L.body[0] / 2 - L.legs[0] / 2, lz = L.body[2] / 2 - L.legs[2] / 2
  const legs = L.n === 4 ? [[-lx, -lz, 1], [lx, -lz, -1], [-lx, lz, -1], [lx, lz, 1]] : [[-0.08, 0, 1], [0.08, 0, -1]]
  for (const [px, pz, sgn] of legs) out.push({ model: model(m.x, m.y, m.z, m.yaw, L.legs[0], legH, L.legs[2], px, legH / 2, pz, swing * sgn * (m.onGround ? 1 : 0.2)), color: rgba(L.legs[3]), lit: skyLit })
  if (L.tusk) for (const sx of [-1, 1]) out.push({ model: model(m.x, m.y, m.z, m.yaw, 0.05, 0.14, 0.05, sx * 0.12, hy - 0.12, hz - L.head[2] / 2 - 0.08), color: rgba('#EFE6D2'), lit: skyLit })
  if (L.antlers) for (const sx of [-1, 1]) { out.push({ model: model(m.x, m.y, m.z, m.yaw, 0.06, 0.5, 0.06, sx * 0.18, hy + 0.45, hz + 0.05), color: rgba('#D8C8A8'), lit: skyLit }); out.push({ model: model(m.x, m.y, m.z, m.yaw, 0.3, 0.06, 0.06, sx * 0.3, hy + 0.6, hz + 0.05), color: rgba('#D8C8A8'), lit: skyLit }) }
  if (L.wings) { const flap = Math.sin(m.flap ?? 0) * 0.8; for (const sx of [-1, 1]) out.push({ model: model(m.x, m.y, m.z, m.yaw + sx * flap * 0.5, 0.06, 0.28, 0.4, sx * 0.23, bodyY, 0), color: rgba('#E2DED3'), lit: skyLit }) }
  return out
}
function outlinePts(t) {
  if (!t) return null
  const e = 0.003, x0 = t.x - e, y0 = t.y - e, z0 = t.z - e, x1 = t.x + 1 + e, y1 = t.y + 1 + e, z1 = t.z + 1 + e
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]
  const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
  return new Float32Array(E.flatMap(([a, b]) => [...c[a], ...c[b]]))
}
const precipState = { drops: null }
function precipitation(kind) {
  if (kind === 'clear') return null
  const p = g.player, n = kind === 'snow' ? 1200 : 1600
  if (!precipState.drops || precipState.drops.length !== n) precipState.drops = Array.from({ length: n }, (_, i) => ({ dx: (hashCell(i, 1) - 0.5) * 2 * C.WEATHER_RADIUS, dz: (hashCell(i, 2) - 0.5) * 2 * C.WEATHER_RADIUS, ph: hashCell(i, 3) }))
  const out = []
  const speed = kind === 'snow' ? 2 : 14, span = 30
  for (const d of precipState.drops) {
    const x = p.x + d.dx, z = p.z + d.dz
    const top = topBlocking(Math.floor(x), Math.floor(z))
    let y = p.y + 15 - ((g.clock * speed + d.ph * span) % span)
    if (y < top + 1) continue
    if (kind === 'snow') out.push(x + Math.sin(g.clock + d.ph * 9) * 0.3, y, z)
    else out.push(x, y, z, x, y - 0.6, z)
  }
  return new Float32Array(out)
}
const topCache = new Map()
function topBlocking(x, z) {
  const k = x * 100003 + z
  let v = topCache.get(k)
  if (v === undefined || v.t !== g.world.modified.size) {
    let y = C.HEIGHT - 1
    while (y > 0 && g.world.peekId(x, y, z) === ID.air) y -= 1
    v = { y, t: g.world.modified.size }
    if (topCache.size > 20000) topCache.clear()
    topCache.set(k, v)
  }
  return v.y
}

function drawFrame() {
  const dpr = 1
  const w = Math.max(1, Math.floor(innerWidth * dpr)), h = Math.max(1, Math.floor(innerHeight * dpr))
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
  if (hud.width !== w || hud.height !== h) { hud.width = w; hud.height = h }
  const p = g.player
  const sk = skyState()
  const eye = [p.x, p.y + C.EYE, p.z]
  const under = p.eyeInWater
  const r = rd() * 16
  const fogStart = under ? 2 : sk.ash ? r * 0.3 : sk.wet ? r * C.FOG_START * 0.7 : r * C.FOG_START
  const fogEnd = under ? 22 : sk.ash ? r * 0.75 : sk.wet ? r * 0.85 : r
  const skyLit = Math.max(1, g.world.light(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z)).sky) / 15
  const boxes = []
  for (const m of g.mobs) if (Math.hypot(m.x - p.x, m.z - p.z) < r) boxes.push(...mobBoxes(m, Math.max(0.2, g.world.light(Math.floor(m.x), Math.floor(m.y + 0.5), Math.floor(m.z)).sky / 15)))
  const parts = g.particles.map(q => {
    const uv = q.tile ? [...tileOrigin(q.tile).map((v, i) => v + (i ? q.oy : q.ox)), 4, 4] : [0, 0, 0, 0]
    return { model: model(q.x, q.y, q.z, 0, 0.12, 0.12, 0.12), color: [1, 1, 1, Math.min(1, q.life * 3)], uv, lit: Math.max(0.3, skyLit) }
  })
  const kind = weatherAt(g)
  let held = null
  const slot = g.inventory.hotbar[g.inventory.selected]
  if (slot && BLOCKS[ID[slot.id]]?.tex && screen === 'play') {
    const bob = Math.sin(p.walked * Math.PI / 0.9) * 0.03, sw = g.swing * 2
    const b = BLOCKS[ID[slot.id]]
    held = { model: model(0.42, -0.42 + bob - sw * 0.15, -0.8 - sw * 0.2, 0.6, 0.28, 0.28, 0.28, 0, 0, 0, -0.3 - sw), color: [1, 1, 1, 1], uv: [...tileOrigin(b.tex.side), 16, 16], lit: 0 }
  }
  let crack = null
  if (g.breaking) {
    const need = C.BREAK_TIMES[BLOCKS[g.world.getId(g.breaking.x, g.breaking.y, g.breaking.z)].name] ?? 1
    const k = Math.min(9, Math.floor((g.breaking.progress / Math.max(need, 0.01)) * 10))
    crack = { model: model(g.breaking.x + 0.5, g.breaking.y + 0.5, g.breaking.z + 0.5, 0, 1.002, 1.002, 1.002), color: [1, 1, 1, 0.9], uv: [...tileOrigin(`crack_${k}`), 16, 16], lit: 0 }
  }
  const res = renderer.frame({
    eye, yaw: p.yaw, pitch: p.pitch, fov: settings.fov, clock: g.clock,
    sunDir: sk.sunDir, lightDir: sk.lightDir, direct: sk.direct, daylight: sk.daylight,
    zenith: sk.zenith, horizon: sk.horizon, sunset: sk.sunset, sunsetAmt: sk.sunsetAmt, stars: sk.stars * (sk.wet ? 0 : 1), sunVis: sk.sunVis * (sk.wet ? 0.2 : 1), moonVis: sk.moonVis * (sk.wet ? 0.2 : 1),
    fogColor: under ? [0.1, 0.25, 0.45] : sk.fog, fogStart, fogEnd, underwater: under,
    shadowOn: settings.shadows && sk.direct > 0.02, reflections: settings.reflections, waterY: C.SEA_LEVEL - 1 + 0.875 - 0.05,
    waterTint: hexRgb(C.WATER_TINT), waterAlpha: C.WATER_ALPHA,
    clouds: settings.clouds ? cloudInstances(eye) : null,
    cloudColor: mix3(mix3([0.12, 0.13, 0.17], [1, 1, 1], sk.daylight > 0.25 ? smoothstep(0.2, 0.8, sk.daylight) : 0), [1, 0.62, 0.42], sk.sunsetAmt * 0.6).map(v => v * (sk.wet ? 0.65 : 1)),
    boxes, particles: parts, held, crack,
    outline: screen === 'play' && g.target ? outlinePts(g.target) : null,
    precip: precipitation(kind), precipColor: kind === 'snow' ? [0.95, 0.97, 1, 0.9] : [0.7, 0.78, 0.9, 0.55], precipMode: kind,
  })
  g.lastRefl = res.reflOn
  drawHud(w, h, under)
  framesDrawn += 1
}

// ------------------------------------------------------------------ HUD
function textShadow(text, x, y, align = 'left') {
  ctx.textAlign = align
  ctx.fillStyle = C.HUD_INK; ctx.fillText(text, x + 1, y + 1)
  ctx.fillStyle = '#FFFFFF'; ctx.fillText(text, x, y)
}
function drawHud(w, h, under) {
  ctx.clearRect(0, 0, w, h)
  if (under) { ctx.fillStyle = 'rgba(30, 80, 170, 0.28)'; ctx.fillRect(0, 0, w, h) }
  if (screen !== 'play' && screen !== 'inventory' && screen !== 'pause') return
  // crosshair: 18 px across, 2 px thick, 1 px outline
  const cx = Math.floor(w / 2), cy = Math.floor(h / 2), half = C.CROSSHAIR.size / 2, t = C.CROSSHAIR.thick / 2
  ctx.fillStyle = C.CROSSHAIR.outline
  ctx.fillRect(cx - half - 1, cy - t - 1, C.CROSSHAIR.size + 2, C.CROSSHAIR.thick + 2)
  ctx.fillRect(cx - t - 1, cy - half - 1, C.CROSSHAIR.thick + 2, C.CROSSHAIR.size + 2)
  ctx.fillStyle = C.CROSSHAIR.color
  ctx.fillRect(cx - half, cy - t, C.CROSSHAIR.size, C.CROSSHAIR.thick)
  ctx.fillRect(cx - t, cy - half, C.CROSSHAIR.thick, C.CROSSHAIR.size)
  // hotbar
  const S = C.HOTBAR.slot, gap = 2, total = 9 * S + 8 * gap, x0 = Math.floor((w - total) / 2), y0 = h - C.HOTBAR.margin - S
  ctx.font = '12px monospace'
  for (let i = 0; i < 9; i += 1) {
    const x = x0 + i * (S + gap)
    ctx.globalAlpha = C.HOTBAR.alpha; ctx.fillStyle = C.HUD_INK; ctx.fillRect(x, y0, S, S); ctx.globalAlpha = 1
    const s = g.inventory.hotbar[i]
    if (s) { drawIcon(ctx, s.id, x + 6, y0 + 6, S - 12); if (g.mode === 'survival') textShadow(String(s.count), x + S - 4, y0 + S - 5, 'right') }
    if (i === g.inventory.selected) { ctx.strokeStyle = C.HUD_SELECT; ctx.lineWidth = C.HOTBAR.border; ctx.strokeRect(x + 1.5, y0 + 1.5, S - 3, S - 3) }
  }
  if (g.message.text && g.clock < g.message.until) { ctx.font = '16px monospace'; textShadow(g.message.text, Math.floor(w / 2), y0 - 14, 'center') }
  if (debug) { ctx.font = '13px monospace'; debugLines().forEach((l, i) => textShadow(l, 8, 18 + i * 16)) }
}
function debugLines() {
  const p = g.player, x = Math.floor(p.x), z = Math.floor(p.z)
  const l = g.world.light(x, Math.floor(p.y + C.EYE), z)
  const fps = fpsFrames.length > 1 ? (fpsFrames.length - 1) / ((fpsFrames.at(-1) - fpsFrames[0]) / 1000) : 0
  return [`fps: ${Math.round(fps)}`, `xyz: ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}`, `chunk: ${Math.floor(p.x / 16)}, ${Math.floor(p.z / 16)}`,
    `biome: ${g.world.terrain.biomeAt(x, z)}`, `light: sky ${l.sky}, block ${l.block}`, `time: ${g.time.toFixed(2)}`, `chunks: ${renderer.meshes.size}`]
}

// ------------------------------------------------------------------ menus (DOM)
const HELP = ['W A S D: walk', 'Mouse: look around', 'Space: jump; swim up; fly up', 'Shift: sprint', 'F: toggle flying (creative)', 'Z: fly down', 'Left mouse button: break a block', 'Right mouse button: place the selected block',
  '1-9: select a hotbar slot', 'Mouse wheel: change the hotbar slot', 'E: open or close the inventory', 'M: switch between creative and survival', 'Esc: pause menu', 'F1: this help', 'F3: debug overlay', 'Enter: continue or start a world on the title screen']
const panel = (inner) => `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(32,35,42,0.55);pointer-events:auto"><div style="background:rgba(32,35,42,0.92);padding:22px 28px;border:2px solid #F2C14E;min-width:340px;color:#fff;font:14px monospace">${inner}</div></div>`
const btn = (id, text) => `<button data-act="${id}" style="display:block;width:100%;margin:6px 0;padding:8px;font:14px monospace;background:#3A3F4B;color:#fff;border:1px solid #F2C14E;cursor:pointer">${text}</button>`
function settingsHtml() {
  const range = (k, lo, hi, st, v) => `<label style="display:block;margin:6px 0">${k}: <span>${v}</span><input data-set="${k}" type="range" min="${lo}" max="${hi}" step="${st}" value="${v}" style="width:100%"></label>`
  const tog = (k) => `<label style="display:block;margin:4px 0"><input data-tog="${k}" type="checkbox" ${settings[k] ? 'checked' : ''}> ${k}</label>`
  return range('renderDistance', 2, 16, 1, rd()) + range('fov', 50, 110, 1, settings.fov) + range('sensitivity', 0.0005, 0.006, 0.0001, settings.sensitivity) + range('volume', 0, 1, 0.05, settings.volume) + ['smoothLighting', 'shadows', 'reflections', 'clouds'].map(tog).join('')
}
function renderUi() {
  let html = ''
  if (screen === 'title') {
    const seed = num('seed', C.DEFAULT_SEED), has = localStorage.getItem(worldKey(seed)) !== null
    html = panel(`<h1 style="margin:0 0 14px;color:#F2C14E;font-size:34px">Voxelvale</h1>${has ? btn('continue', 'Continue') : ''}<label>Seed <input id="seedbox" value="${seed}" style="font:14px monospace;width:120px"></label>${btn('new', 'New World')}${btn('settings', 'Settings')}<div id="setbox" style="display:none">${settingsHtml()}</div>`)
  } else if (screen === 'loading') {
    html = panel(`<div>Generating the world…</div><div style="margin-top:10px;width:300px;height:12px;background:#3A3F4B"><div id="bar" style="height:12px;width:0;background:#F2C14E"></div></div>`)
  } else if (screen === 'pause') {
    html = panel(`<h2 style="margin:0 0 10px">Paused</h2>${btn('resume', 'Resume')}${settingsHtml()}`)
  } else if (screen === 'help') {
    html = panel(`<h2 style="margin:0 0 10px">Controls</h2>${HELP.map(l => `<div>${l}</div>`).join('')}`)
  } else if (screen === 'inventory') {
    const cell = (s, i) => `<div data-slot="${i}" style="width:44px;height:44px;background:rgba(32,35,42,0.8);box-sizing:border-box;border:1px solid #555;display:flex;align-items:flex-end;justify-content:flex-end;position:relative;font:12px monospace">${s ? `<canvas data-icon="${s.id}" width="32" height="32" style="position:absolute;left:6px;top:6px"></canvas><span style="position:relative">${s.count}</span>` : ''}</div>`
    const all = [...g.inventory.storage, ...g.inventory.hotbar]
    html = panel(`<h2 style="margin:0 0 10px">Inventory${held ? ` — holding ${label(held.id)} × ${held.count}` : ''}</h2><div style="display:grid;grid-template-columns:repeat(9,44px);gap:4px">${all.slice(0, 27).map((s, i) => cell(s, i + 9)).join('')}</div><div style="display:grid;grid-template-columns:repeat(9,44px);gap:4px;margin-top:10px">${all.slice(27).map((s, i) => cell(s, i)).join('')}</div>`)
  }
  ui.innerHTML = html
  for (const c of ui.querySelectorAll('canvas[data-icon]')) drawIcon(c.getContext('2d'), c.dataset.icon, 0, 0, 32)
}
let held = null
ui.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act],[data-slot]')
  if (!t) return
  const act = t.dataset.act
  if (act === 'continue') startWorld(num('seed', C.DEFAULT_SEED), false)
  else if (act === 'new') { const v = Number(document.getElementById('seedbox')?.value); startWorld(Number.isFinite(v) && v !== 0 ? v : (Date.now() % 1000000), true) }
  else if (act === 'settings') { const b = document.getElementById('setbox'); if (b) b.style.display = b.style.display === 'none' ? 'block' : 'none' }
  else if (act === 'resume') { screen = 'play'; renderUi(); lockPointer() }
  else if (t.dataset.slot !== undefined) {
    const i = Number(t.dataset.slot), get = () => (i < 9 ? g.inventory.hotbar[i] : g.inventory.storage[i - 9]), set = (v) => { if (i < 9) g.inventory.hotbar[i] = v; else g.inventory.storage[i - 9] = v }
    const cur = get()
    if (held && cur && cur.id === held.id && cur.count < C.STACK) { const n = Math.min(C.STACK - cur.count, held.count); cur.count += n; held.count -= n; if (held.count === 0) held = null } else { set(held); held = cur }
    renderUi()
  }
})
ui.addEventListener('input', (e) => {
  const k = e.target.dataset.set ?? e.target.dataset.tog
  if (!k) return
  hook.setSetting(k, e.target.dataset.tog ? e.target.checked : Number(e.target.value))
  const span = e.target.parentElement.querySelector('span'); if (span) span.textContent = e.target.value
})

// ------------------------------------------------------------------ input
function lockPointer() { try { const r = canvas.requestPointerLock?.(); r?.catch?.(() => {}) } catch {} }
const locked = () => document.pointerLockElement === canvas
addEventListener('keydown', (e) => {
  audio.unlock()
  if (screen === 'title') { if (e.code === 'Enter') { const seed = num('seed', C.DEFAULT_SEED); startWorld(seed, localStorage.getItem(worldKey(seed)) === null) } return }
  if (!g) return
  if (['F1', 'F3', 'Space', 'Tab'].includes(e.code)) e.preventDefault()
  if (e.code === 'Escape') { if (screen === 'play') { screen = 'pause'; renderUi() } else if (screen !== 'loading') { screen = 'play'; held = null; renderUi() } return }
  if (e.code === 'F1') { screen = screen === 'help' ? 'play' : 'help'; renderUi(); return }
  if (e.code === 'F3') { debug = !debug; return }
  if (e.code === 'KeyE' && (screen === 'play' || screen === 'inventory')) { screen = screen === 'play' ? 'inventory' : 'play'; if (screen === 'inventory') { document.exitPointerLock?.(); input.keys.clear() } else held = null; renderUi(); return }
  if (screen !== 'play') return
  input.keys.add(e.code)
  if (e.code === 'KeyF' && g.mode === 'creative') { g.player.flying = !g.player.flying; g.player.vy = 0 }
  if (e.code === 'KeyM') { setMode(g, g.mode === 'creative' ? 'survival' : 'creative'); say(g, `Mode: ${g.mode}`) }
  if (/^Digit[1-9]$/.test(e.code)) select(g, Number(e.code.slice(5)) - 1)
})
addEventListener('keyup', (e) => input.keys.delete(e.code))
addEventListener('blur', () => { input.keys.clear(); input.buttons.clear() })
canvas.addEventListener('contextmenu', (e) => e.preventDefault())
canvas.addEventListener('mousedown', (e) => {
  audio.unlock()
  if (!g || screen !== 'play') return
  if (!locked()) { lockPointer(); return }
  input.buttons.add(e.button)
  if (e.button === 0) input.clicks.left = true
  if (e.button === 2) input.clicks.right = true
})
addEventListener('mouseup', (e) => input.buttons.delete(e.button))
addEventListener('mousemove', (e) => {
  if (!g || screen !== 'play' || !locked()) return
  const p = g.player
  p.yaw += e.movementX * settings.sensitivity
  p.pitch = Math.max(-C.PITCH_LIMIT, Math.min(C.PITCH_LIMIT, p.pitch - e.movementY * settings.sensitivity))
})
addEventListener('wheel', (e) => { if (g && screen === 'play') select(g, g.inventory.selected + (e.deltaY > 0 ? 1 : -1)) })
document.addEventListener('pointerlockchange', () => { if (!locked() && g && screen === 'play') { screen = 'pause'; renderUi() } })
document.addEventListener('visibilitychange', () => { if (document.hidden) doSave() })
addEventListener('pagehide', () => doSave())

function doSave() { if (g) { try { localStorage.setItem(worldKey(g.seed), serialize(g)) } catch (e) { console.warn('save failed', e) } } }

// ------------------------------------------------------------------ loop
let last = performance.now(), acc = 0
let bench = null
function simulate(dt) {
  acc += Math.min(dt, 0.25)
  let n = 0
  while (acc >= C.SIM_STEP && n < 20) { step(g, C.SIM_STEP, screen === 'play' ? input : { keys: new Set(), buttons: new Set(), clicks: {} }); acc -= C.SIM_STEP; n += 1 }
}
function loop(now) {
  const dt = (now - last) / 1000
  last = now
  lastFrameMs = dt * 1000
  fpsFrames.push(now); while (fpsFrames.length && now - fpsFrames[0] > 1000) fpsFrames.shift()
  if (g) {
    const loading = screen === 'loading'
    const done = work(loading || !readyFlag ? 40 : C.FRAME_BUDGET_MS)
    if (loading) { const bar = document.getElementById('bar'); if (bar) { let m = 0; for (const [cx, cz] of order) if (g.world.peek(cx, cz)?.meshed) m += 1; bar.style.width = `${Math.round((300 * m) / order.length)}px` } }
    if (!readyFlag) {
      let near = true
      const pcx = Math.floor(g.player.x / 16), pcz = Math.floor(g.player.z / 16)
      for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) if (!g.world.peek(pcx + dx, pcz + dz)?.meshed) near = false
      if (near) { readyFlag = true; if (screen === 'loading') { screen = 'play'; renderUi() } }
    }
    if (!paused && screen !== 'pause' && screen !== 'help' && screen !== 'loading') simulate(dt)
    else acc = 0
    for (const ev of g.events.splice(0)) audio.play(ev)
    if (bench) benchStep(now)
    if (++unloadClock % 30 === 0) unload()
    saveTimer += dt
    if (saveTimer > C.AUTOSAVE_S) { saveTimer = 0; doSave() }
    drawFrame()
    if (done && settled()) for (const r of settledWaiters.splice(0)) r()
    if (readyFlag && params.get('bench') === '1' && !bench && benchResult === null && settled()) startBench(now)
  } else {
    canvas.width = innerWidth; canvas.height = innerHeight
    const gl = renderer.gl; gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0.24, 0.47, 0.84, 1); gl.clear(gl.COLOR_BUFFER_BIT)
  }
  requestAnimationFrame(loop)
}
function startBench(now) {
  const p = g.player
  bench = { t0: now, start: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, flying: p.flying }, frames: [], last: now }
}
function benchStep(now) {
  const t = (now - bench.t0) / 1000
  const p = g.player
  if (t < 20) {
    if (bench.frames.length || t > 0) bench.frames.push(now - bench.last)
    bench.last = now
    p.x = bench.start.x + 20 * t; p.y = 100; p.z = bench.start.z; p.yaw = Math.PI / 2; p.pitch = -20 * Math.PI / 180; p.vy = 0; p.flying = true
    return
  }
  const f = bench.frames.slice(1).sort((a, b) => a - b)
  const avg = f.reduce((s, v) => s + v, 0) / Math.max(1, f.length)
  Object.assign(p, bench.start)
  benchResult = { avgFps: 1000 / avg, minFps: 1000 / f.at(-1), p95FrameMs: f[Math.floor(f.length * 0.95)], chunksLoaded: renderer.meshes.size }
  bench = null
}

// ------------------------------------------------------------------ test hook
const hook = {
  get ready() { return readyFlag && framesDrawn > 0 },
  get seed() { return g?.seed },
  getBlock: (x, y, z) => NAMES[g.world.getId(Math.floor(x), Math.floor(y), Math.floor(z))],
  setBlock: (x, y, z, id) => { const n = ID[id]; if (n === undefined) throw new Error(`unknown block ${id}`); g.world.setId(Math.floor(x), Math.floor(y), Math.floor(z), n, n === ID.water ? 8 : undefined) },
  surfaceY: (x, z) => g.world.surfaceY(Math.floor(x), Math.floor(z)),
  get player() { return g?.player },
  teleport: (x, y, z, yaw, pitch) => { const p = g.player; p.x = x; p.y = y; p.z = z; p.vx = p.vy = p.vz = 0; if (yaw !== undefined) p.yaw = yaw; if (pitch !== undefined) p.pitch = pitch; updateOrder() },
  look: (yaw, pitch) => { g.player.yaw = yaw; g.player.pitch = Math.max(-C.PITCH_LIMIT, Math.min(C.PITCH_LIMIT, pitch)) },
  pause: () => { paused = true },
  resume: () => { paused = false },
  get paused() { return paused || screen === 'pause' },
  step: (seconds) => { const n = Math.round(seconds / C.SIM_STEP); for (let i = 0; i < n; i += 1) step(g, C.SIM_STEP, screen === 'play' ? input : { keys: new Set(), buttons: new Set(), clicks: {} }); },
  render: () => { work(1000); drawFrame() },
  whenSettled: () => new Promise((resolve) => { if (settled()) resolve(); else settledWaiters.push(resolve) }),
  chunkCount: () => renderer.meshes.size,
  stats: () => ({ fps: fpsFrames.length > 1 ? (fpsFrames.length - 1) / ((fpsFrames.at(-1) - fpsFrames[0]) / 1000) : 0, drawCalls: renderer.stats.drawCalls, triangles: renderer.stats.triangles }),
  get ui() { return screen },
  target: () => { const t = raycast(g); return t ? { x: t.x, y: t.y, z: t.z, face: t.face } : null },
  get inventory() { return g?.inventory },
  select: (slot) => select(g, slot),
  biomeAt: (x, z) => g.world.terrain.biomeAt(Math.floor(x), Math.floor(z)),
  lightAt: (x, y, z) => g.world.light(Math.floor(x), Math.floor(y), Math.floor(z)),
  get time() { return g?.time },
  setTime: (t) => { g.time = ((t % 1) + 1) % 1 },
  fluidLevel: (x, y, z) => { const id = g.world.getId(Math.floor(x), Math.floor(y), Math.floor(z)); if (id !== ID.water) return 0; const l = g.world.fluidAt(Math.floor(x), Math.floor(y), Math.floor(z)); return l === 9 ? 7 : l },
  structures: (x, z, radius) => g.world.terrain.structures(x, z, radius),
  weather: () => weatherAt(g),
  setWeather: (kind) => setWeather(g, kind),
  get mode() { return g?.mode },
  setMode: (m) => setMode(g, m),
  give: (id, count) => give(g, id, count),
  mobs: () => g.mobs.map(m => ({ id: m.id, type: m.type, x: m.x, y: m.y, z: m.z, yaw: m.yaw })),
  spawnMob: (type, x, y, z) => spawnMob(g, type, x, y, z),
  particles: () => g.particles.length,
  get settings() { return { ...settings, renderDistance: rd() } },
  setSetting: (name, value) => { settings = { ...settings, [name]: value }; saveSettings(localStorage, settings); if (name === 'smoothLighting') for (const c of g?.world.chunks.values() ?? []) if (c.meshed) { c.dirty = true; dirty.add(c) } },
  save: () => { doSave(); return Promise.resolve() },
  message: () => (g && g.message.text && g.clock < g.message.until ? g.message.text : ''),
  debugText: () => (debug && g ? debugLines() : []),
  helpText: () => [...HELP],
  get benchResult() { return benchResult },
}
window.__game = hook

if (params.get('title') === '0') startWorld(num('seed', C.DEFAULT_SEED), params.get('fresh') === '1')
else renderUi()
requestAnimationFrame(loop)
