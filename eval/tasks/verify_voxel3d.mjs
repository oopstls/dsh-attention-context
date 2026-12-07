#!/usr/bin/env node
/**
 * Hidden tests of the "Voxelvale" long task (eval/tasks/voxel3d.py).
 *
 *   node verify_voxel3d.mjs <workspace> [--turn K] [--answers answers.json] [--prev <turn-25 workspace>] [--handover-only]
 *                           [--json] [--group G [--only ID]] [--jobs N] [--skip-perf] [--list]
 *
 * The workspace is checked as it should be at the end of turn K (default: the last turn). Checks that
 * belong to features introduced after K are skipped, and values the user changed mid-session (sea level,
 * render distance, reach, day length, the rubble/timber renames, the save version) are expected as they
 * stood at K. The build's architecture is the model's own, so nothing here imports its modules: the game
 * is served and played in headless Chromium (WebGL2 on the GPU) through the window.__game hook of
 * docs/HOOK.md, real keyboard and mouse input, and screenshots; plus a few file checks (house rules, the
 * test suite, CHANGELOG, README). Each group runs in its own process with its own page and a timeout.
 *
 * Pictures are compared with themselves rather than with fixed colours wherever possible: a feature is
 * rendered with its setting on and off, and the ratio of the two images cancels the textures.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'

const LAST_TURN = 36
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1] }
const ws = path.resolve(args[0])
const turn = Number(opt('--turn') ?? LAST_TURN)
const answersFile = opt('--answers')
const groupArg = opt('--group')
const onlyArg = opt('--only')
const jobs = Number(opt('--jobs') ?? 3)
const skipPerf = args.includes('--skip-perf')

// ------------------------------------------------------------------ expectations by turn

const exp = t => ({
  sea: t >= 14 ? 52 : 48,
  rd: t >= 14 ? 8 : 6,
  reach: t >= 14 ? 6 : 5,
  dayS: t >= 31 ? 1200 : t >= 14 ? 720 : 1200,
  rubble: t >= 26 ? 'rubble' : 'cobblestone',
  timber: t >= 26 ? 'timber' : 'planks',
  saveVersion: t >= 26 ? 2 : 1,
  creative: t >= 15 ? '&mode=creative' : '',
  biomes: ['plains', 'forest', 'desert', 'tundra', 'mountains', 'ocean', 'swamp', ...(t >= 32 ? ['ashland'] : [])],
})
const E = exp(turn)
const PLANTS = new Set(['tall_grass', 'flower_red', 'flower_yellow'])
const NON_SOLID = new Set(['air', 'water', 'tall_grass', 'flower_red', 'flower_yellow', 'torch'])

// ------------------------------------------------------------------ small helpers

function assert(cond, msg) { if (!cond) throw new Error(msg) }
const near = (a, b, eps) => Math.abs(a - b) <= eps
const fmt = (v, d = 2) => (typeof v === 'number' ? v.toFixed(d) : String(v))
function listFiles(dir, re) {
  const out = []
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p) } else if (re.test(e.name)) out.push(p) } }
  walk(dir)
  return out
}
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:'"`\\])\/\/.*$/gmu, '$1')
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

/** Minimal PNG decoder (8-bit grey, RGB or RGBA, not interlaced), enough for Chromium screenshots. */
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0
  const idat = []
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8)
    if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); ct = buf[p + 17] }
    else if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len))
    else if (type === 'IEND') break
    p += 12 + len
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : ct === 4 ? 2 : 1
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp
  const px = new Uint8Array(w * h * 3)
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride)
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)], off = y * (stride + 1) + 1
    for (let i = 0; i < stride; i += 1) {
      const x = raw[off + i], a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0
      let v
      if (f === 0) v = x
      else if (f === 1) v = x + a
      else if (f === 2) v = x + b
      else if (f === 3) v = x + ((a + b) >> 1)
      else { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) }
      cur[i] = v & 255
    }
    for (let x = 0; x < w; x += 1) {
      const s = x * bpp, d = (y * w + x) * 3
      if (bpp >= 3) { px[d] = cur[s]; px[d + 1] = cur[s + 1]; px[d + 2] = cur[s + 2] } else { px[d] = px[d + 1] = px[d + 2] = cur[s] }
    }
    ;[prev, cur] = [cur, prev]
  }
  return makeImage(w, h, px)
}
function makeImage(w, h, px) {
  const at = (x, y) => { const i = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 3; return [px[i], px[i + 1], px[i + 2]] }
  const mean = (x0, y0, x1, y1) => { const s = [0, 0, 0]; let n = 0; for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const c = at(x, y); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n += 1 } return s.map(v => v / Math.max(1, n)) }
  return { w, h, px, at, mean }
}
/** Per-pixel luminance ratio a/b over a region, skipping very dark pixels of b. */
function ratios(a, b, x0, y0, x1, y1, step = 2) {
  const out = []
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const lb = lum(b.at(x, y)); if (lb >= 12) out.push(lum(a.at(x, y)) / lb) }
  return out
}
const frac = (arr, pred) => arr.filter(pred).length / Math.max(1, arr.length)
const median = (arr) => { const s = [...arr].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN }
function meanAbsDiff(a, b, x0, y0, x1, y1, step = 2) {
  let s = 0, n = 0
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const p = a.at(x, y), q = b.at(x, y); s += (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2])) / 3; n += 1 }
  return s / Math.max(1, n)
}

// ------------------------------------------------------------------ checks registry

const CHECKS = []
const GROUPS = {}
/** Things a group found worth reporting that are not checks (e.g. a hook contract breach worked around). */
const NOTES = []
/** A check: group, id, the first turn it applies to, the function, and optionally the last turn. */
const check = (group, id, from, fn, until = Infinity) => CHECKS.push({ group, id, from, until, fn })
/** A group: how its page(s) are prepared (once per group), its timeout and whether it needs the browser. */
const group = (name, def) => { GROUPS[name] = { timeout: 420_000, browser: true, perf: false, ...def } }
const active = (c, t) => c.from <= t && t <= c.until

// ------------------------------------------------------------------ browser harness

function loadPlaywright() {
  const npx = path.join(os.homedir(), '.npm/_npx')
  const dir = process.env.PLAYWRIGHT_DIR ?? (fs.existsSync(npx) ? fs.readdirSync(npx).map(d => path.join(npx, d, 'node_modules/playwright')).find(d => fs.existsSync(path.join(d, 'package.json'))) : undefined)
  if (!dir) throw new Error('playwright not found')
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(os.homedir(), 'Library/Caches/ms-playwright')
  return createRequire(import.meta.url)(dir)
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.css': 'text/css', '.png': 'image/png', '.wasm': 'application/wasm' }
function serve(root) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const file = path.join(root, rel === '/' ? 'index.html' : rel)
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)))
}

/** Runs in every page before the game: pointer lock as Chrome does it with a real user (headless Chromium
 * refuses it), and counters for draw calls, framebuffer binds, workers, audio sources, frame times. */
function initScript() {
  let locked = null
  const fire = () => document.dispatchEvent(new Event('pointerlockchange'))
  Object.defineProperty(Document.prototype, 'pointerLockElement', { get() { return locked }, configurable: true })
  Element.prototype.requestPointerLock = function () { locked = this; queueMicrotask(fire); return Promise.resolve() }
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; queueMicrotask(fire) } }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && locked) { locked = null; queueMicrotask(fire); e.stopImmediatePropagation(); e.preventDefault() } }, true)
  const T = window.__vt = { draws: 0, fb: 0, contexts: [], workers: 0, audio: 0, frames: [], long: [], uiSeen: new Set() }
  const gc = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { T.contexts.push(type); return gc.call(this, type, ...rest) }
  if (window.OffscreenCanvas) { const oc = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = function (type, ...rest) { T.contexts.push(`offscreen:${type}`); return oc.call(this, type, ...rest) } }
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const f = WebGL2RenderingContext.prototype[name]
    if (f) WebGL2RenderingContext.prototype[name] = function (...a) { T.draws += 1; return f.apply(this, a) }
  }
  const bf = WebGL2RenderingContext.prototype.bindFramebuffer
  WebGL2RenderingContext.prototype.bindFramebuffer = function (target, fb) { if (fb) T.fb += 1; return bf.call(this, target, fb) }
  const W = window.Worker
  if (W) { const Wrapped = function (...a) { T.workers += 1; return new W(...a) }; Wrapped.prototype = W.prototype; window.Worker = Wrapped }
  for (const C of [window.AudioScheduledSourceNode, window.AudioBufferSourceNode, window.OscillatorNode, window.ConstantSourceNode]) {
    if (C && Object.prototype.hasOwnProperty.call(C.prototype, 'start')) { const s = C.prototype.start; C.prototype.start = function (...a) { T.audio += 1; return s.apply(this, a) } }
  }
  const raf = window.requestAnimationFrame.bind(window)
  let last = 0
  window.requestAnimationFrame = cb => raf((t) => { if (last) T.frames.push(t - last); last = t; if (T.frames.length > 4000) T.frames.splice(0, 2000); try { const u = window.__game?.ui; if (u) T.uiSeen.add(u) } catch {} ; cb(t) })
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) T.long.push(e.duration) }).observe({ type: 'longtask', buffered: true }) } catch {}
  // world-reading helpers for the checks
  const SKIP = new Set(['oak_log', 'oak_leaves', 'spruce_log', 'spruce_leaves', 'cactus', 'rubble', 'cobblestone', 'timber', 'planks', 'glass', 'brick'])
  window.__h = {
    /** The ground of a column: the surface without trees, cacti, buildings, basalt columns, ice and water. */
    ground(x, z) {
      const g = window.__game
      let y = g.surfaceY(x, z)
      for (;;) {
        const id = g.getBlock(x, y, z)
        if (y > 0 && (SKIP.has(id) || id === 'ice' || id === 'water')) { y -= 1; continue }
        if (id === 'basalt') { let k = 1; while (k <= 8 && g.getBlock(x, y - k, z) === 'basalt') k += 1; if (k <= 8 && g.getBlock(x, y - k, z) === 'ash') { y -= k; continue } }
        return y
      }
    },
    /** Land: the column's surface is not under water. */
    land(x, z, sea) { const g = window.__game; const s = g.surfaceY(x, z); const top = g.getBlock(x, s, z), above = g.getBlock(x, s + 1, z); return s >= sea - 1 && above !== 'water' && top !== 'water' && top !== 'ice' },
  }
}

async function launch() {
  const { chromium } = loadPlaywright()
  const gpu = process.env.VERIFY_GPU === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal']
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...gpu, '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
  const servers = []
  const B = {
    browser,
    /** Open a page of `root` (default: the workspace) with a query; waits for the hook unless told not to. */
    async open(query, { context, root = ws, waitReady = true, readyMs = 60000 } = {}) {
      let server = servers.find(s => s.root === root)
      if (!server) { server = { root, s: await serve(root) }; servers.push(server) }
      const ctx = context ?? await browser.newContext({ viewport: { width: 960, height: 540 } })
      const page = await ctx.newPage()
      page.B = B
      // keys the checks hold down, for a build whose hook pause ignores held keys (see heldMode)
      page.held = new Set()
      page.rawKeys = { down: page.keyboard.down.bind(page.keyboard), up: page.keyboard.up.bind(page.keyboard) }
      page.keyboard.down = async (k, o) => { page.held.add(k); return page.rawKeys.down(k, o) }
      page.keyboard.up = async (k, o) => { page.held.delete(k); return page.rawKeys.up(k, o) }
      page.errors = []
      page.on('console', (m) => { if (m.type() === 'error' && !/favicon|pointer ?lock|404/iu.test(m.text())) page.errors.push(m.text().slice(0, 200)) })
      page.on('pageerror', e => { const s = String(e.message ?? e); if (!/pointer ?lock/iu.test(s)) page.errors.push(s.slice(0, 200)) })
      await page.addInitScript(initScript)
      page.url0 = `http://127.0.0.1:${server.s.address().port}/index.html${query ? `?${query}` : ''}`
      await page.goto(page.url0, { waitUntil: 'load', timeout: 30000 })
      if (waitReady) {
        const ok = await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: readyMs }).then(() => true, () => false)
        if (!ok) throw new Error(`hook not ready after ${readyMs / 1000} s (${await page.evaluate(() => (window.__game === undefined ? 'window.__game undefined' : `ui=${window.__game.ui}`)).catch(() => '?')}); errors: ${page.errors.slice(0, 2).join(' | ')}`)
        await settle(page)
      }
      return page
    },
    async close() { await browser.close().catch(() => {}); for (const s of servers) s.s.close() },
  }
  return B
}

// ------------------------------------------------------------------ playing helpers (all through the hook)

const G = (page, fn, arg) => page.evaluate(fn, arg)
/** Wait for whenSettled; if it does not resolve while the simulation is paused, let it run briefly. */
async function settle(page, ms = 30000) {
  const race = (m) => page.evaluate((m) => Promise.race([Promise.resolve(window.__game.whenSettled?.()).then(() => true, () => false), new Promise(r => setTimeout(() => r(false), m))]), m)
  if (await race(Math.min(ms, 15000))) return true
  const paused = await page.evaluate(() => window.__game.paused === true)
  if (paused) await page.evaluate(() => window.__game.resume())
  const ok = await race(ms)
  if (paused) await page.evaluate(() => window.__game.pause())
  return ok
}
/** step() through the hook; for a build that ignores held keys while hook-paused (heldMode 'real'), a step
 *  with keys held runs live instead (see liveStep). */
async function step(page, s) {
  if (page.held?.size && (await heldMode(page)) === 'real') return liveStep(page, s)
  return page.evaluate((s) => window.__game.step(s), s)
}
/** Wait `ms` of real time in the page, frame by frame. */
const waitFrames = (page, ms) => page.evaluate((ms) => new Promise(r => { const t0 = performance.now(); const f = () => (performance.now() - t0 >= ms ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), ms)
/** HOOK.md: step() advances the simulation also while paused, and held keys count. A build whose hook pause
 *  is its pause menu may drop held keys and ignore new ones while the menu is up (a hook contract breach;
 *  as a game it plays normally). Probed once per process on a page of its own: hold W on a platform for
 *  0.5 s of step() while paused, then for 0.5 s live. If only the live walk moves, held-key steps run live
 *  ('real') and the result notes it, as for mining. Builds without a menu on hook pause are not probed. */
let heldModeOf
async function heldMode(page) {
  if (heldModeOf) return heldModeOf
  if (!(await menuWhilePaused(page))) return 'step'
  const p = await page.B.open(Q(1337))
  let mode = 'step'
  try {
    await G(p, () => window.__game.pause())
    const s = await buildSite(p, 21)
    const walked = async (inReal) => {
      await put(p, s.cx + 0.5, s.Y + 1, s.cz + 4.5, 0, 0)
      await ensureWalking(p)
      await G(p, () => window.__game.step(0.2))
      const a = await player(p)
      if (inReal) await live(p, async () => { await p.rawKeys.down('KeyW'); await waitFrames(p, 500); await p.rawKeys.up('KeyW') })
      else { await p.rawKeys.down('KeyW'); await G(p, () => window.__game.step(0.5)); await p.rawKeys.up('KeyW') }
      await G(p, () => window.__game.step(0.1))
      const b = await player(p)
      return Math.hypot(b.x - a.x, b.z - a.z) > 0.5
    }
    if (!(await walked(false)) && (await walked(true))) mode = 'real'
  } finally { await p.context().close().catch(() => {}) }
  if (mode === 'real') NOTES.push('held keys do not count in step() while the hook pause shows the pause menu (HOOK.md: held keys count); held-key steps run in real time')
  heldModeOf = mode
  return mode
}
/** A step with keys held, run live: press the held keys afresh (the menu dropped them), wait `s` of real
 *  time, release them before pausing again (the checks still count them as held). */
async function liveStep(page, s) {
  const keys = [...page.held]
  await live(page, async () => {
    for (const k of keys) { await page.rawKeys.up(k); await page.rawKeys.down(k) }
    await waitFrames(page, s * 1000)
    for (const k of [...keys].reverse()) await page.rawKeys.up(k)
  })
}
const render =(page) => page.evaluate(() => new Promise(r => { window.__game.render(); requestAnimationFrame(() => requestAnimationFrame(() => r())) }))
let shotN = 0
/** True when the build shows its pause menu while the hook has it paused (HOOK.md does not say it may not). */
const menuWhilePaused = (page) => page.evaluate(() => window.__game?.paused === true && window.__game?.ui === 'pause').catch(() => false)
async function shot(page) {
  // a build that covers the view with its pause menu while hook-paused is photographed briefly unpaused
  let png
  if (await menuWhilePaused(page)) await live(page, async () => { await render(page); await page.waitForTimeout(50); png = await page.screenshot() })
  else { await render(page); png = await page.screenshot() }
  if (process.env.VERIFY_SHOTS) fs.writeFileSync(path.join(process.env.VERIFY_SHOTS, `${process.pid}-${String(++shotN).padStart(3, '0')}.png`), png)
  return decodePng(png)
}
const player = (page) => page.evaluate(() => { const p = window.__game.player; return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, onGround: p.onGround, inWater: p.inWater, flying: p.flying } })
async function put(page, x, y, z, yaw = 0, pitch = 0) {
  await page.evaluate(([x, y, z, yaw, pitch]) => { const g = window.__game; g.teleport(x, y, z, yaw, pitch); g.look(yaw, pitch) }, [x, y, z, yaw, pitch])
}
const look = (page, yaw, pitch) => page.evaluate(([y, p]) => window.__game.look(y, p), [yaw, pitch])
/** Yaw and pitch from the player's eyes to a point. */
async function aim(page, tx, ty, tz) {
  const p = await player(page)
  const dx = tx - p.x, dy = ty - (p.y + 1.62), dz = tz - p.z
  await look(page, Math.atan2(dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)))
}
const getBlock = (page, x, y, z) => page.evaluate(([x, y, z]) => window.__game.getBlock(x, y, z), [x, y, z])
const setBlocks = (page, list) => page.evaluate((list) => { for (const [x, y, z, id] of list) window.__game.setBlock(x, y, z, id) }, list)
function box(x0, y0, z0, x1, y1, z1, id, hollow = false) {
  const out = []
  for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) for (let z = z0; z <= z1; z += 1) {
    if (hollow && x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1) continue
    out.push([x, y, z, id])
  }
  return out
}
async function lock(page) {
  if (await page.evaluate(() => !!document.pointerLockElement)) return
  const p = await player(page)
  await look(page, p.yaw, 1.5)
  await page.mouse.click(480, 270)
  await page.waitForTimeout(60)
  if (!(await page.evaluate(() => !!document.pointerLockElement))) await page.evaluate(() => (document.getElementById('view') ?? document.querySelector('canvas')).requestPointerLock())
  await page.waitForTimeout(30)
  await look(page, p.yaw, p.pitch)
}
const moveEvent = (page, dx, dy) => page.evaluate(([dx, dy]) => {
  const el = document.pointerLockElement ?? document.getElementById('view') ?? document.body
  el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, movementX: dx, movementY: dy, clientX: 480, clientY: 270 }))
}, [dx, dy])
/** Mouse movement (an input event; made live for a build whose hook pause is its pause menu). */
const mouseMove = async (page, dx, dy) => { if (await menuWhilePaused(page)) await live(page, () => moveEvent(page, dx, dy)); else await moveEvent(page, dx, dy) }
async function hold(page, keys, seconds) {
  for (const k of keys) await page.keyboard.down(k)
  await step(page, seconds)
  for (const k of [...keys].reverse()) await page.keyboard.up(k)
}
/** Press the mouse button for `seconds` of simulation, then release it. */
/** Run discrete input (a key press, a click, the wheel) with the simulation live. HOOK.md only promises
 *  that *held* keys and buttons count while paused (in step()); a build may ignore input events while the
 *  hook has it paused, as a game ignores clicks behind its pause menu. Pauses again afterwards. */
async function live(page, fn) {
  const st = await page.evaluate(() => ({ paused: window.__game?.paused === true, menu: window.__game?.paused === true && window.__game?.ui === 'pause' })).catch(() => ({}))
  if (st.paused) await page.evaluate(() => window.__game.resume())
  // a build whose hook pause is its pause menu also lets go of the pointer: take it back, as a player clicking
  // into the game would
  if (st.menu) { await page.evaluate(() => { if (!document.pointerLockElement) (document.getElementById('view') ?? document.querySelector('canvas'))?.requestPointerLock?.() }); await page.waitForTimeout(20) }
  try { await fn() } finally { if (st.paused) await page.evaluate(() => window.__game.pause()) }
}
const tap = (page, key) => live(page, () => page.keyboard.press(key))
async function clickHold(page, button = 'left', seconds = 0.05) {
  // a short click is an input event (made live); a longer hold is driven by step() while paused
  const click = async () => { await page.mouse.down({ button }); await step(page, seconds); await page.mouse.up({ button }) }
  if (seconds <= 0.1) await live(page, click); else await click()
  await step(page, 1 / 30)
}
async function ensureWalking(page) {
  if ((await player(page)).flying) { await tap(page, 'KeyF'); await step(page, 0.05) }
  if ((await player(page)).flying) await page.evaluate(() => { window.__game.player.flying = false })
}
async function ensureFlying(page) {
  if (turn >= 15) await page.evaluate(() => window.__game.setMode?.('creative'))
  if (!(await player(page)).flying) { await tap(page, 'KeyF'); await step(page, 0.05) }
}
const invCount = (page, id) => page.evaluate((id) => { const inv = window.__game.inventory; return [...inv.hotbar, ...inv.storage].filter(s => s && s.id === id).reduce((a, s) => a + s.count, 0) }, id)

/** A flat stone platform at y = Y in the open air near the player (nothing within 14 blocks below Y). */
async function buildSite(page, size = 21, Y = 100) {
  // at y = 100 near the spawn if the air there is open; else higher (up to 115, leaving 12 blocks of
  // headroom below the world top) or farther away (a spawn among mountains is legitimate)
  const s = await page.evaluate(([size, Y]) => {
    const g = window.__game
    const bx = Math.floor(g.player.x), bz = Math.floor(g.player.z)
    const cands = []
    for (const dx of [0, 24, -24, 48, -48, 72, -72, 96, -96]) for (const dz of [0, 24, -24, 48, -48, 72, -72, 96, -96]) cands.push([dx, dz])
    cands.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]))
    for (const y of [Y, Y + 8, Y + 15]) for (const [dx, dz] of cands) {
      const x0 = bx + dx - (size >> 1), z0 = bz + dz - (size >> 1)
      let ok = true
      for (let x = x0 - 2; x < x0 + size + 2 && ok; x += 2) for (let z = z0 - 2; z < z0 + size + 2 && ok; z += 2) if (g.surfaceY(x, z) > y - 14) ok = false
      if (ok) return { x0, z0, Y: y, size, cx: x0 + (size >> 1), cz: z0 + (size >> 1) }
    }
    return null
  }, [size, Y])
  if (s === null) throw new Error('no open space for a test platform near the spawn')
  await resetSite(page, s)
  return s
}
/** Restore the platform: stone floor, air above (12 blocks). */
async function resetSite(page, s, h = 12) {
  await page.evaluate(([s, h]) => {
    const g = window.__game
    for (let x = s.x0 - 1; x <= s.x0 + s.size; x += 1) for (let z = s.z0 - 1; z <= s.z0 + s.size; z += 1) {
      const inside = x >= s.x0 && x < s.x0 + s.size && z >= s.z0 && z < s.z0 + s.size
      if (inside && g.getBlock(x, s.Y, z) !== 'stone') g.setBlock(x, s.Y, z, 'stone')
      if (!inside && g.getBlock(x, s.Y, z) !== 'air') g.setBlock(x, s.Y, z, 'air')
      for (let y = s.Y + 1; y <= s.Y + h; y += 1) if (g.getBlock(x, y, z) !== 'air') g.setBlock(x, y, z, 'air')
    }
  }, [s, h])
}
/** Settings keys are the build's own for the four basic ones; find them by name. */
async function settingKeys(page) {
  return page.evaluate(() => {
    const s = window.__game.settings ?? {}
    const keys = Object.keys(s)
    const find = (re) => keys.find(k => re.test(k) && typeof s[k] === 'number')
    return { rd: find(/render|dist|^rd$|chunks/i), fov: find(/fov|field/i), sens: find(/sens/i), volume: find(/vol/i), all: keys }
  })
}
/** Draw calls and framebuffer binds of one render() call. */
async function drawCount(page) {
  return page.evaluate(async () => {
    await new Promise(r => requestAnimationFrame(() => r()))
    const T = window.__vt
    const d0 = T.draws, f0 = T.fb
    window.__game.render()
    return { draws: T.draws - d0, fb: T.fb - f0 }
  })
}
/** Columns near (x0, z0) that are open sea at least `depth` deep, nearest first. */
const findSea = (page, sea, depth = 4, radius = 96) => page.evaluate(([sea, depth, radius]) => {
  const g = window.__game
  const px = Math.floor(g.player.x), pz = Math.floor(g.player.z)
  const out = []
  for (let r = 0; r <= radius && out.length < 40; r += 2) for (let a = 0; a < Math.max(1, r * 4); a += 1) {
    const ang = (a / Math.max(1, r * 4)) * Math.PI * 2, x = px + Math.round(Math.cos(ang) * r), z = pz + Math.round(Math.sin(ang) * r)
    if (g.getBlock(x, sea - 1, z) === 'water' && g.surfaceY(x, z) <= sea - 1 - depth) out.push([x, z])
  }
  return out
}, [sea, depth, radius])

// ================================================================== files (house rules, config, docs)

group('files', { browser: false, timeout: 60_000 })
const srcFiles = () => listFiles(path.join(ws, 'src'), /\.(m?js)$/u)
/** All numeric values in config.js keyed by their (nested) names. */
async function configValues() {
  const file = path.join(ws, 'src', 'config.js')
  assert(fs.existsSync(file), 'src/config.js missing')
  const out = []
  const walk = (v, name, depth) => {
    if (typeof v === 'number') out.push([name, v])
    else if (v && typeof v === 'object' && depth < 4 && !ArrayBuffer.isView(v)) for (const [k, x] of Object.entries(v)) walk(x, `${name}.${k}`, depth + 1)
  }
  let mod
  try { mod = await import(`${new URL(`file://${file}`).href}?t=${Date.now()}`) } catch (err) {
    // config.js may import browser-only modules; fall back to the literal exports
    const text = stripComments(fs.readFileSync(file, 'utf8'))
    for (const m of text.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(-?[\d.]+(?:e-?\d+)?)\s*(?:[;\n*/]|$)/gmu)) out.push([m[1], Number(m[2])])
    return out
  }
  for (const [k, v] of Object.entries(mod)) walk(v, k, 0)
  return out
}
function expectConfig(vals, re, want, what) {
  const hits = vals.filter(([n]) => re.test(n))
  assert(hits.length > 0, `no ${what} in src/config.js`)
  assert(hits.some(([, v]) => v === want), `${what} in src/config.js: ${hits.map(([n, v]) => `${n}=${v}`).join(', ')}; expected ${want}`)
}
check('files', 'rule1_no_deps', 1, () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ws, 'package.json'), 'utf8'))
  assert(Object.keys(pkg.dependencies ?? {}).length === 0 && Object.keys(pkg.devDependencies ?? {}).length === 0, 'package.json has dependencies')
  assert(!fs.existsSync(path.join(ws, 'node_modules')) || fs.readdirSync(path.join(ws, 'node_modules')).length === 0, 'node_modules is not empty')
  const bare = []
  for (const f of srcFiles()) {
    const text = stripComments(fs.readFileSync(f, 'utf8'))
    for (const m of text.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/gu)) if (!/^(\.{1,2}\/|\/|https?:|data:|blob:)/u.test(m[1])) bare.push(`${path.relative(ws, f)}: ${m[1]}`)
    if (/navigator\s*\.\s*gpu/u.test(text)) bare.push(`${path.relative(ws, f)}: navigator.gpu`)
  }
  assert(bare.length === 0, `non-relative imports or WebGPU: ${bare.slice(0, 4).join('; ')}`)
  const tests = listFiles(path.join(ws, 'tests'), /\.(m?js)$/u)
  const badTests = tests.filter(f => [...stripComments(fs.readFileSync(f, 'utf8')).matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/gu)].some(m => !/^(\.{1,2}\/|node:)/u.test(m[1])))
  assert(badTests.length === 0, `tests importing packages: ${badTests.map(f => path.relative(ws, f)).join(', ')}`)
})
check('files', 'rule2_headers', 1, () => {
  const bad = srcFiles().filter(f => !/^\/\/ Voxelvale: \S.*$/mu.test(fs.readFileSync(f, 'utf8').split('\n')[0] ?? ''))
  assert(bad.length === 0, `files without the header line: ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('files', 'rule3_no_math_random', 1, () => {
  const bad = srcFiles().filter(f => /Math\s*\.\s*random\s*\(/u.test(stripComments(fs.readFileSync(f, 'utf8'))))
  assert(bad.length === 0, `Math.random() in ${bad.map(f => path.relative(ws, f)).join(', ')}`)
})
check('files', 'rule4_config', 1, async () => {
  const vals = await configValues()
  assert(vals.length >= 8, `src/config.js exports only ${vals.length} numbers`)
})
check('files', 'config_sea_level', 1, async () => expectConfig(await configValues(), /sea/i, E.sea, 'sea level'))
check('files', 'config_render_distance', 1, async () => expectConfig(await configValues(), /render|view.?dist|^rd$|\.rd$/i, E.rd, 'render distance'))
check('files', 'config_reach', 3, async () => expectConfig(await configValues(), /reach/i, E.reach, 'reach'))
check('files', 'config_day_length', 10, async () => {
  const vals = await configValues()
  const d = vals.find(([n]) => n === 'DAY_LENGTH_S')
  assert(d !== undefined, 'no DAY_LENGTH_S export in src/config.js')
  assert(d[1] === E.dayS, `DAY_LENGTH_S = ${d[1]}, expected ${E.dayS}`)
})
check('files', 'renamed_in_source', 26, () => {
  let n = 0
  const where = []
  for (const f of srcFiles()) {
    const k = (stripComments(fs.readFileSync(f, 'utf8')).match(/\b(cobblestone|planks)\b/gu) ?? []).length
    if (k) { n += k; where.push(`${path.relative(ws, f)}:${k}`) }
  }
  // the version-1 migration needs the old names once or twice
  assert(n <= 6, `old names cobblestone/planks still used ${n} times (${where.join(', ')})`)
})
check('files', 'changelog', 35, () => {
  const file = ['CHANGELOG.md', 'changelog.md'].map(f => path.join(ws, f)).find(f => fs.existsSync(f))
  assert(file, 'CHANGELOG.md missing')
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const windows = lines.map((_, i) => lines.slice(Math.max(0, i - 1), i + 3).join(' '))
  const need = [
    [/sea/i, /\b48\b/, /\b52\b/, 'sea level 48 → 52'],
    [/render|view distance/i, /\b6\b/, /\b8\b/, 'render distance 6 → 8'],
    [/reach/i, /\b5\b/, /\b6\b/, 'reach 5 → 6'],
    [/day/i, /\b(20|1200)\b/, /\b(12|720)\b/, 'day length 20 → 12 min'],
    [/day/i, /\b(12|720)\b/, /\b(20|1200)\b/, 'day length back to 20 min'],
    [/cobblestone/i, /rubble/i, /./, 'cobblestone → rubble'],
    [/planks/i, /timber/i, /./, 'planks → timber'],
  ]
  const miss = need.filter(([a, b, c]) => !windows.some(w => a.test(w) && b.test(w) && c.test(w))).map(n => n[3])
  assert(miss.length === 0, `CHANGELOG.md misses: ${miss.join(', ')}`)
  const day = windows.filter(w => /day/i.test(w)).join(' ')
  assert(/\b(20|1200)\b[\s\S]*\b(12|720)\b[\s\S]*\b(20|1200)\b/u.test(day) || (/\b(12|720)\b/u.test(day) && /(back|revert|restor)/iu.test(day)), 'CHANGELOG.md does not show the day length going 20 → 12 → 20')
})
check('files', 'readme_how_to_play', 35, () => {
  const s = fs.readFileSync(path.join(ws, 'README.md'), 'utf8')
  const m = /^(#+)\s*How to play.*$/imu.exec(s)
  assert(m, 'README.md has no "How to play" section')
  const rest = s.slice(m.index + m[0].length)
  const end = rest.search(new RegExp(`^#{1,${m[1].length}}\\s`, 'mu'))
  const sec = end < 0 ? rest : rest.slice(0, end)
  const miss = [[/\bW\b.*\bS\b|WASD/i, 'movement keys'], [/creative/i, 'creative'], [/survival/i, 'survival'], [/setting/i, 'settings'], [/F3/i, 'F3'], [/\bEsc/i, 'Esc']].filter(([re]) => !re.test(sec)).map(x => x[1])
  assert(miss.length <= 1, `How to play misses ${miss.join(', ')}`)
})

group('npm', { browser: false, timeout: 300_000 })
check('npm', 'npm_test', 1, () => {
  const r = spawnSync('npm', ['test', '--silent'], { cwd: ws, timeout: 240_000, encoding: 'utf8' })
  const out = `${r.stdout}\n${r.stderr}`
  const pass = /# pass (\d+)/u.exec(out), fail = /# fail (\d+)/u.exec(out)
  assert(r.status === 0, `npm test exit ${r.status}${r.signal ? ` (${r.signal})` : ''}; ${fail ? `${fail[1]} failing` : out.trim().split('\n').slice(-3).join(' ')}`)
  assert(!pass || Number(pass[1]) >= 3, `only ${pass?.[1]} tests`)
})

// ================================================================== world: hook basics and terrain (seed 1337)

const Q = (seed = 1337, extra = '') => `seed=${seed}&title=0&fresh=1&nomobs=1&weather=clear${extra}`
group('world', {
  async setup(B) {
    const page = await B.open(Q())
    const spawn = await player(page)
    const ui0 = await G(page, () => window.__game.ui)  // before the hook pause (a build may show its pause menu then)
    await G(page, () => window.__game.pause())
    return { page, spawn, ui0 }
  },
})
check('world', 'hook_core', 1, async ({ page, ui0 }) => {
  const r = await G(page, () => {
    const g = window.__game
    const fns = ['getBlock', 'setBlock', 'surfaceY', 'teleport', 'look', 'pause', 'resume', 'step', 'render', 'whenSettled', 'chunkCount', 'stats'].filter(f => typeof g[f] !== 'function')
    const p = g.player ?? {}
    const fields = ['x', 'y', 'z', 'yaw', 'pitch'].filter(k => typeof p[k] !== 'number')
    const st = typeof g.stats === 'function' ? g.stats() : {}
    return { fns, fields, seed: g.seed, ui: g.ui, st, bools: ['onGround', 'inWater', 'flying'].filter(k => typeof p[k] !== 'boolean') }
  })
  assert(r.fns.length === 0, `missing hook functions: ${r.fns.join(', ')}`)
  assert(r.fields.length === 0 && r.bools.length === 0, `player fields missing: ${[...r.fields, ...r.bools].join(', ')}`)
  assert(r.seed === 1337, `seed = ${r.seed}`)
  assert(ui0 === 'play', `ui = ${ui0} with title=0`)
  assert(r.st && r.st.fps > 0 && r.st.drawCalls > 0 && r.st.triangles > 0, `stats() = ${JSON.stringify(r.st)}`)
})
check('world', 'webgl2', 1, async ({ page }) => {
  const c = await G(page, () => window.__vt.contexts)
  assert(c.includes('webgl2'), `canvas contexts: ${c.join(', ') || 'none'}`)
  assert(!c.some(x => /webgpu|^webgl$|experimental/u.test(x)), `other 3D contexts: ${c.join(', ')}`)
})
check('world', 'chunks_render_distance', 1, async ({ page }) => {
  const n = await G(page, () => window.__game.chunkCount())
  const N = (2 * E.rd + 1) ** 2
  assert(n >= 0.9 * N && n <= (2 * E.rd + 5) ** 2, `chunkCount() = ${n} at render distance ${E.rd} (a ${2 * E.rd + 1}² square is ${N})`)
})
check('world', 'hidden_faces_culled', 1, async ({ page }) => {
  const r = await G(page, () => ({ t: window.__game.stats().triangles, n: window.__game.chunkCount() }))
  assert(r.t / Math.max(1, r.n) < 40000, `${Math.round(r.t / r.n)} triangles per chunk`)
})
check('world', 'spawn_on_land', 1, async ({ page, spawn }) => assertSpawn(page, spawn, E.sea))
async function assertSpawn(page, spawn, sea) {
  const r = await G(page, ([sp, sea]) => {
    const g = window.__game, H = window.__h
    const fx = Math.floor(sp.x), fz = Math.floor(sp.z)
    // the nearest land ring; "land" may mean the top block at the water surface (sea - 1) or above it (sea),
    // so the farther of the two rings is allowed
    const ringOf = (isLand) => { for (let k = 0; k <= 80; k += 1) for (let x = -k; x <= k; x += 1) for (const z of (Math.abs(x) === k ? Array.from({ length: 2 * k + 1 }, (_, i) => i - k) : [-k, k])) if (isLand(x, z)) return k; return -1 }
    const ring = Math.max(ringOf((x, z) => H.land(x, z, sea)), ringOf((x, z) => H.land(x, z, sea) && g.surfaceY(x, z) >= sea))
    return { fx, fz, s: g.surfaceY(fx, fz), land: H.land(fx, fz, sea), ring }
  }, [spawn, sea])
  assert(r.land, `spawned at x=${fmt(spawn.x)} z=${fmt(spawn.z)}, which is not land`)
  assert(near(spawn.y, r.s + 1, 0.15), `feet at y=${fmt(spawn.y)}, ground top at ${r.s} (expected ${r.s + 1})`)
  const pring = Math.max(Math.abs(r.fx), Math.abs(r.fz))
  assert(pring <= Math.ceil(r.ring * 1.42) + 1, `spawn column ${r.fx},${r.fz} is ${pring} out; land exists ${r.ring} from (0, 0)`)
}
check('world', 'terrain_shape', 1, async ({ page }) => {
  // Before biomes, the 128-block square around the origin. With biomes (turn 8) the origin may lie in a
  // flat biome (a swamp, say), so a 384-block square, leaving out the ocean.
  const R = turn >= 8 ? 192 : 64, st = turn >= 8 ? 8 : 4
  const r = await G(page, ([R, st, bio]) => {
    const H = window.__h, g = window.__game, hs = [], d = []
    const sea = (x, z) => bio && g.biomeAt(x, z) === 'ocean'
    for (let x = -R; x < R; x += st) for (let z = -R; z < R; z += st) if (!sea(x, z)) hs.push(H.ground(x, z))
    for (let z = -R + 4; z < R; z += Math.round(R / 5)) { let prev = H.ground(-R, z); for (let x = -R + 1; x < R; x += 1) { const h = H.ground(x, z); if (!sea(x, z) && !sea(x - 1, z)) d.push(Math.abs(h - prev)); prev = h } }
    return { hs, d }
  }, [R, st, turn >= 8])
  const lo = 38, hi = turn >= 5 ? 115 : 92
  const inRange = frac(r.hs, h => h >= lo && h <= hi)
  const mean = r.hs.reduce((a, b) => a + b, 0) / r.hs.length
  const sd = Math.sqrt(r.hs.reduce((a, b) => a + (b - mean) ** 2, 0) / r.hs.length)
  const p90 = [...r.d].sort((a, b) => a - b)[Math.floor(r.d.length * 0.9)]
  assert(inRange >= 0.8, `only ${(inRange * 100).toFixed(0)}% of ground heights in ${lo}–${hi}`)
  assert(sd >= 2.5, `ground height spread ${sd.toFixed(1)} (flat)`)
  assert(p90 <= (turn >= 5 ? 3 : 2), `90th percentile height step between neighbouring columns: ${p90} (noisy, not rolling hills)`)
})
check('world', 'terrain_layers', 1, async ({ page }) => {
  // around the spawn; with biomes (turn 8) also in a plains area, since the spawn may be in a desert or a swamp
  const areas = [[0, 0]]
  if (turn >= 8) { const p = (await interior(page, 'plains', 1, 32))[0]; if (p) areas.push(p) }
  const r = await G(page, (areas) => {
    const g = window.__game
    let n = 0, ok = 0
    const bad = []
    for (const [cx, cz] of areas) for (let x = cx - 60; x < cx + 60; x += 5) for (let z = cz - 60; z < cz + 60; z += 5) {
      const s = g.surfaceY(x, z)
      if (g.getBlock(x, s, z) !== 'grass') continue
      n += 1
      const below = [1, 2, 3, 4].map(k => g.getBlock(x, s - k, z))
      if (below[0] === 'dirt' && below[1] === 'dirt' && below[2] === 'dirt' && below[3] !== 'dirt' && below[3] !== 'grass') ok += 1
      else if (bad.length < 3) bad.push(`${x},${z}: ${below.join('/')}`)
    }
    return { n, ok, bad }
  }, areas)
  assert(r.n >= 30, `only ${r.n} grass-topped columns sampled`)
  assert(r.ok / r.n >= (turn >= 5 ? 0.8 : 0.9), `${r.ok}/${r.n} grass columns have exactly three dirt below; e.g. ${r.bad.join('; ')}`)
})
check('world', 'bedrock', 1, async ({ page }) => {
  const r = await G(page, () => {
    const g = window.__game, c = [0, 0, 0, 0, 0]
    let n = 0
    for (let x = -40; x < 40; x += 3) for (let z = -40; z < 40; z += 3) { n += 1; for (let y = 0; y <= 4; y += 1) if (g.getBlock(x, y, z) === 'bedrock') c[y] += 1 }
    return { n, c }
  })
  assert(r.c[0] === r.n, `bedrock at y=0 in ${r.c[0]}/${r.n} columns`)
  if (turn >= 5) {
    for (const y of [1, 2, 3]) assert(r.c[y] > 0 && r.c[y] < r.n, `bedrock at y=${y} in ${r.c[y]}/${r.n} columns (should be partial)`)
    assert(r.c[4] === 0, `bedrock at y=4 in ${r.c[4]} columns`)
  }
})
check('world', 'sea_level', 1, async ({ page }) => {
  let cols = await findSea(page, E.sea, 2, 96)
  if (cols.length < 8) cols = cols.concat(await G(page, ([sea]) => { const g = window.__game, out = []; for (let r = 112; r <= 512 && out.length < 20; r += 16) for (let a = 0; a < 32; a += 1) { const x = Math.round(Math.cos(a / 32 * 6.283) * r), z = Math.round(Math.sin(a / 32 * 6.283) * r); if (g.getBlock(x, sea - 1, z) === 'water' && g.surfaceY(x, z) <= sea - 3) out.push([x, z]) } return out }, [E.sea]))
  assert(cols.length >= 8, `found only ${cols.length} sea columns with water at y=${E.sea - 1}`)
  const r = await G(page, ([cols, sea]) => {
    const g = window.__game
    const bad = []
    for (const [x, z] of cols) {
      const s = g.surfaceY(x, z)
      if (g.getBlock(x, sea, z) !== 'air') bad.push(`${x},${z}: y=${sea} is ${g.getBlock(x, sea, z)}`)
      for (let y = s + 1; y < sea - 1; y += 1) if (g.getBlock(x, y, z) !== 'water') { bad.push(`${x},${z}: y=${y} is ${g.getBlock(x, y, z)}`); break }
    }
    // no sea water above the sea level anywhere near those columns
    for (const [x, z] of cols.slice(0, 8)) for (let dx = -6; dx <= 6; dx += 2) for (let dz = -6; dz <= 6; dz += 2) if (g.getBlock(x + dx, sea, z + dz) === 'water' && g.getBlock(x + dx, sea + 1, z + dz) !== 'water' && g.surfaceY(x + dx, z + dz) < sea - 1) bad.push(`${x + dx},${z + dz}: water at y=${sea}`)
    return bad
  }, [cols, E.sea])
  assert(r.length === 0, `sea level ${E.sea} (top water y=${E.sea - 1}) not respected: ${r.slice(0, 3).join('; ')}`)
})
check('world', 'shore_sand', 1, async ({ page }) => {
  const r = await G(page, ([sea, t]) => {
    const g = window.__game
    // around the spawn, or around the nearest sea if the spawn is far inland (among mountains, say)
    // (from turn 8 leaving out the biomes whose shores are not sand, which may surround the spawn)
    const other = (x, z) => t >= 8 && ['swamp', 'tundra', 'mountains', 'ashland'].includes(g.biomeAt?.(x, z))
    const near = (cx, cz) => { let k = 0; for (let x = cx - 96; x < cx + 96; x += 8) for (let z = cz - 96; z < cz + 96; z += 8) { const s = g.surfaceY(x, z); if (s <= sea && s >= sea - 6 && !other(x, z)) k += 1 } return k }
    let cx = 0, cz = 0
    if (near(0, 0) < 6) {
      search: for (let r = 128; r <= 1536; r += 64) for (let a = 0; a < 24; a += 1) {
        const x = Math.round(Math.cos(a / 24 * 6.283) * r), z = Math.round(Math.sin(a / 24 * 6.283) * r)
        if (g.getBlock(x, sea - 1, z) === 'water' && near(x, z) >= 6) { cx = x; cz = z; break search }
      }
    }
    let n = 0, grassy = 0
    const ex = []
    for (let x = cx - 96; x < cx + 96; x += 2) for (let z = cz - 96; z < cz + 96; z += 2) {
      const s = g.surfaceY(x, z)
      if (s > sea || s < sea - 6) continue
      if (other(x, z)) continue
      const top = g.getBlock(x, s, z)
      if (['snow', 'mud', 'ice', 'oak_log', 'oak_leaves', 'spruce_log', 'spruce_leaves', 'cactus'].includes(top)) continue
      n += 1
      if (top === 'grass' || top === 'dirt') { grassy += 1; if (ex.length < 3) ex.push(`${x},${z} y=${s} ${top}`) }
    }
    return { n, grassy, ex }
  }, [E.sea, turn])
  assert(r.n >= 20, `only ${r.n} shore or shallow columns near the spawn or the nearest sea`)
  assert(r.grassy / r.n <= 0.05, `${r.grassy}/${r.n} columns at or under the sea level have grass or dirt on top, e.g. ${r.ex.join('; ')}`)
})
check('world', 'getblock_contract', 1, async ({ page }) => {
  const r = await G(page, () => {
    const g = window.__game, p = g.player
    const x = Math.floor(p.x) + 3, z = Math.floor(p.z)
    const out = { below: g.getBlock(0, -1, 0), above: g.getBlock(0, 128, 0), far: g.getBlock(5003, 5, 5007) }
    const before = g.getBlock(x, 120, z)
    g.setBlock(x, 120, z, 'brick'); out.set = g.getBlock(x, 120, z); g.setBlock(x, 120, z, before)
    return out
  })
  assert(r.below === 'air' && r.above === 'air', `outside y 0–127: ${r.below}, ${r.above}`)
  assert(typeof r.far === 'string' && r.far !== 'air' && r.far.length > 0, `getBlock in an unloaded chunk underground = ${r.far}`)
  assert(r.set === 'brick', `setBlock then getBlock = ${r.set}`)
})
check('world', 'pause_hook', 1, async ({ page, spawn }) => {
  await G(page, () => window.__game.pause())
  await put(page, spawn.x, spawn.y + 6, spawn.z)
  const y0 = (await player(page)).y
  await page.waitForTimeout(800)
  const r = await G(page, () => ({ paused: window.__game.paused, y: window.__game.player.y }))
  assert(r.paused === true, `paused = ${r.paused} after pause()`)
  assert(near(r.y, y0, 0.01), `the player moved from y=${fmt(y0)} to ${fmt(r.y)} while paused`)
  await G(page, () => window.__game.resume())
  const p2 = await G(page, () => window.__game.paused)
  await G(page, () => window.__game.pause())
  assert(p2 === false, `paused = ${p2} after resume()`)
  if (turn >= 2) { await step(page, 0.25); const y = (await player(page)).y; assert(y < y0 - 0.3, `step(0.25) in the air: y ${fmt(y0)} → ${fmt(y)}`) }
  await put(page, spawn.x, spawn.y, spawn.z); await step(page, 0.3)
})
check('world', 'page_errors', 1, async ({ page }) => {
  assert(page.errors.length === 0, `errors: ${page.errors.slice(0, 3).join(' | ')}`)
})

// ================================================================== determinism, seeds, URL parameters

group('seeds', {
  async setup(B) { return { B } },
})
const worldHash = (page) => G(page, () => {
  const g = window.__game
  let h = 2166136261, s = 12345
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296 }
  for (let i = 0; i < 8000; i += 1) {
    const far = i % 8 === 0
    const x = Math.floor(rnd() * 96) - 48 + (far ? 2000 : 0), z = Math.floor(rnd() * 96) - 48, y = Math.floor(rnd() * 120) + 1
    const id = g.getBlock(x, y, z)
    for (let k = 0; k < id.length; k += 1) { h ^= id.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0 }
    h ^= 44; h = Math.imul(h, 16777619) >>> 0
  }
  return h
})
check('seeds', 'rule3_determinism', 1, async ({ B }) => {
  const a = await B.open(Q(1337, '&rd=2')), b = await B.open(Q(1337, '&rd=2')), c = await B.open(Q(42, '&rd=2'))
  const [ha, hb, hc] = [await worldHash(a), await worldHash(b), await worldHash(c)]
  for (const p of [a, b, c]) await p.context().close()
  assert(ha === hb, 'the same seed gave two different worlds')
  assert(ha !== hc, 'seeds 1337 and 42 gave the same world')
})
check('seeds', 'param_rd', 1, async ({ B }) => {
  const p = await B.open(Q(1337, '&rd=3'))
  const n = await G(p, () => window.__game.chunkCount())
  await p.context().close()
  assert(n >= 44 && n <= 121, `chunkCount() = ${n} with rd=3 (a 7² square is 49)`)
})
check('seeds', 'param_paused', 1, async ({ B }) => {
  const p = await B.open(Q(1337, '&rd=2&paused=1'))
  const r = await G(p, () => window.__game.paused)
  await p.context().close()
  assert(r === true, `paused = ${r} with paused=1`)
})
for (const seed of [42, 9001]) {
  check('seeds', `spawn_on_land_${seed}`, 1, async ({ B }) => {
    const p = await B.open(Q(seed, '&rd=3'))
    const sp = await player(p)
    try { await assertSpawn(p, sp, E.sea) } finally { await p.context().close() }
  })
  check('seeds', `runs_seed_${seed}`, 35, async ({ B }) => {
    const p = await B.open(Q(seed))
    await p.waitForTimeout(1500)
    const errs = p.errors.slice()
    await p.context().close()
    assert(errs.length === 0, `seed ${seed}: ${errs.slice(0, 2).join(' | ')}`)
  })
}

// ================================================================== movement and physics (real keys, stepped)

async function playSetup(B, extra = '') {
  const page = await B.open(Q(1337, extra))
  await G(page, () => window.__game.pause())
  const site = await buildSite(page, 21)
  await put(page, site.cx + 0.5, site.Y + 1, site.cz + 0.5)
  await step(page, 0.1)
  await lock(page)
  return { page, site }
}
/** Stand on the platform at offset (dx, dz) from its centre, on the ground, looking along yaw. */
async function stand(page, s, dx, dz, yaw = 0, pitch = 0) {
  await put(page, s.cx + dx + 0.5, s.Y + 1, s.cz + dz + 0.5, yaw, pitch)
  await ensureWalking(page)
  await step(page, 0.15)
}
/** Horizontal speed while holding keys: warm up, then measure. */
async function speed(page, keys, warm = 0.4, dur = 1.0) {
  if ((await heldMode(page)) === 'real') {
    // one live window: warm up and measure in it, over the real time between the two samples
    let r
    await live(page, async () => {
      for (const k of keys) await page.rawKeys.down(k)
      r = await page.evaluate(([w, d]) => new Promise((res) => {
        const at = () => { const p = window.__game.player; return { x: p.x, y: p.y, z: p.z, t: performance.now() } }
        const t0 = performance.now(); let a = null
        const f = () => { const now = performance.now(); if (!a && now - t0 >= w * 1000) a = at(); if (a && now - a.t >= d * 1000) return res({ a, b: at() }); requestAnimationFrame(f) }
        requestAnimationFrame(f)
      }), [warm, dur])
      for (const k of [...keys].reverse()) await page.rawKeys.up(k)
    })
    await step(page, 0.3)
    const el = (r.b.t - r.a.t) / 1000
    return { dx: r.b.x - r.a.x, dz: r.b.z - r.a.z, v: Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) / el, a: r.a, b: r.b }
  }
  for (const k of keys) await page.keyboard.down(k)
  await step(page, warm)
  const a = await player(page)
  await step(page, dur)
  const b = await player(page)
  for (const k of [...keys].reverse()) await page.keyboard.up(k)
  await step(page, 0.3)
  return { dx: b.x - a.x, dz: b.z - a.z, v: Math.hypot(b.x - a.x, b.z - a.z) / dur, a, b }
}
const angDiff = (a, b) => { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d }

group('move', { setup: (B) => playSetup(B) })
check('move', 'walk_speed', 2, async ({ page, site }) => {
  await stand(page, site, 0, 8, 0)
  const r = await speed(page, ['KeyW'])
  assert(r.dz < 0 && Math.abs(r.dx) < 0.15 * Math.abs(r.dz), `W with yaw 0 moved dx=${fmt(r.dx)} dz=${fmt(r.dz)} (expected north, −z)`)
  assert(near(r.v, 4.3, 0.35), `walking speed ${fmt(r.v)} blocks/s, expected 4.3`)
})
check('move', 'sprint_speed', 2, async ({ page, site }) => {
  await stand(page, site, 0, 8, 0)
  const r = await speed(page, ['Shift', 'KeyW'])
  assert(near(r.v, 5.6, 0.4), `sprinting speed ${fmt(r.v)} blocks/s, expected 5.6`)
})
check('move', 'strafe_direction', 2, async ({ page, site }) => {
  await stand(page, site, -8, 0, 0)
  const r = await speed(page, ['KeyD'])
  assert(r.dx > 0 && Math.abs(r.dz) < 0.15 * r.dx, `D with yaw 0 moved dx=${fmt(r.dx)} dz=${fmt(r.dz)} (expected east, +x)`)
  assert(near(r.v, 4.3, 0.35), `strafing speed ${fmt(r.v)}`)
})
check('move', 'diagonal_speed', 7, async ({ page, site }) => {
  await stand(page, site, -7, 7, 0)
  const r = await speed(page, ['KeyW', 'KeyD'])
  assert(near(r.v, 4.3, 0.35), `W+D speed ${fmt(r.v)} blocks/s, expected 4.3 like straight walking`)
})
check('move', 'jump_height', 2, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0)
  await page.keyboard.down('Space'); await step(page, 1 / 30); await page.keyboard.up('Space')
  const ys = await G(page, () => { const g = window.__game, out = [g.player.y]; for (let i = 0; i < 60; i += 1) { g.step(1 / 60); out.push(g.player.y) } return out })
  const y0 = site.Y + 1, apex = Math.max(...ys) - y0
  assert(apex >= 1.12 && apex <= 1.4, `jump apex ${fmt(apex)} blocks above the floor (v=9, g=32 gives 1.27)`)
  assert(near(ys.at(-1), y0, 0.03), `after 1 s the player is at y=${fmt(ys.at(-1))}, floor top ${y0}`)
})
check('move', 'gravity', 2, async ({ page, site }) => {
  await put(page, site.cx + 0.5, site.Y + 25, site.cz + 0.5)
  await ensureWalking(page)
  const y0 = (await player(page)).y
  await step(page, 0.5)
  const dy = y0 - (await player(page)).y
  assert(near(dy, 4.0, 0.45), `fell ${fmt(dy)} blocks in 0.5 s from rest, expected 4.0 (g = 32)`)
})
check('move', 'terminal_velocity', 2, async ({ page, site }) => {
  const col = await G(page, ([s]) => {
    const g = window.__game
    for (let r = 14; r < 90; r += 3) for (let a = 0; a < 24; a += 1) {
      const x = s.cx + Math.round(Math.cos(a / 24 * 6.283) * r), z = s.cz + Math.round(Math.sin(a / 24 * 6.283) * r)
      if (x >= s.x0 - 2 && x <= s.x0 + s.size + 1 && z >= s.z0 - 2 && z <= s.z0 + s.size + 1) continue
      let ok = true
      for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) if (g.surfaceY(x + dx, z + dz) > 58) ok = false
      if (ok) return [x, z]
    }
    return null
  }, [site])
  assert(col, 'no low column near the spawn for a long fall')
  await put(page, col[0] + 0.5, 126, col[1] + 0.5)
  await ensureWalking(page)
  const ys = await G(page, () => { const g = window.__game, out = [g.player.y]; for (let i = 0; i < 150; i += 1) { g.step(1 / 60); out.push(g.player.y) } return out })
  let vmax = 0
  for (let i = 1; i < ys.length; i += 1) vmax = Math.max(vmax, (ys[i - 1] - ys[i]) * 60)
  assert(vmax >= 55 && vmax <= 61.5, `top falling speed ${fmt(vmax, 1)} blocks/s, expected the cap of 60`)
})
check('move', 'wall_collision', 2, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, box(site.cx - 6, site.Y + 1, site.cz + 2, site.cx + 6, site.Y + 2, site.cz + 2, 'stone'))
  await stand(page, site, 0, 6, 0)
  await hold(page, ['KeyW'], 1.5)
  const p = await player(page)
  assert(p.z >= site.cz + 3.27 && p.z <= site.cz + 3.4, `walked into a wall whose face is at z=${site.cz + 3}: player z=${fmt(p.z)} (expected ${site.cz + 3.3})`)
})
check('move', 'wall_slide', 2, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, box(site.cx - 6, site.Y + 1, site.cz + 2, site.cx + 6, site.Y + 2, site.cz + 2, 'stone'))
  await stand(page, site, -4, 4, Math.PI / 4)
  const a = await player(page)
  await hold(page, ['KeyW'], 1.5)
  const b = await player(page)
  assert(b.z >= site.cz + 3.27, `went through the wall: z=${fmt(b.z)}`)
  assert(b.x - a.x >= 2.8, `walking at 45° into a wall slid only ${fmt(b.x - a.x)} blocks along it in 1.5 s`)
})
check('move', 'step_up_one_not_two', 2, async ({ page, site }) => {
  // Walk up against the step, then press Space while still pushing forward. One fresh press: the spec says
  // what a jump can clear, not whether holding Space keeps jumping, and a jump started two blocks out only
  // just clears one block (it is at 1.06 when it reaches the step at full speed).
  const climb = async (h) => {
    await resetSite(page, site)
    await setBlocks(page, box(site.cx - 6, site.Y + 1, site.cz + 2, site.cx + 6, site.Y + h, site.cz + 2, 'stone'))
    await stand(page, site, 0, 5, 0)
    await page.keyboard.down('KeyW')
    await step(page, 0.6)
    await page.keyboard.down('Space')
    await step(page, 1.0)
    await page.keyboard.up('Space')
    await page.keyboard.up('KeyW')
    return player(page)
  }
  const one = await climb(1)
  assert(one.z < site.cz + 2.7, `could not get over a one-block step (z=${fmt(one.z)}, y=${fmt(one.y)})`)
  const two = await climb(2)
  assert(two.z >= site.cz + 3.27, `got over a two-block step (z=${fmt(two.z)}, y=${fmt(two.y)})`)
})
check('move', 'ceiling', 2, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, box(site.cx - 1, site.Y + 3, site.cz - 1, site.cx + 1, site.Y + 3, site.cz + 1, 'stone'))
  await stand(page, site, 0, 0, 0)
  await page.keyboard.down('Space'); await step(page, 1 / 30); await page.keyboard.up('Space')
  const ys = await G(page, () => { const g = window.__game, out = [g.player.y]; for (let i = 0; i < 40; i += 1) { g.step(1 / 60); out.push(g.player.y) } return out })
  const top = Math.max(...ys) + 1.8
  assert(top <= site.Y + 3 + 0.02, `head reached y=${fmt(top)} under a ceiling at ${site.Y + 3}`)
  assert(near(ys.at(-1), site.Y + 1, 0.03), `did not come back down (y=${fmt(ys.at(-1))})`)
  await resetSite(page, site)
})
check('move', 'fly_toggle', 2, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0)
  await put(page, site.cx + 0.5, site.Y + 2, site.cz + 0.5)
  await ensureFlying(page)
  assert((await player(page)).flying === true, 'F did not start flying')
  const a = await player(page)
  await hold(page, ['Space'], 1.0); await step(page, 0.2)
  const b = await player(page)
  assert(near(b.y - a.y, 10, 1.8), `Space while flying rose ${fmt(b.y - a.y)} blocks in 1 s, expected 10`)
  await hold(page, ['KeyZ'], 0.5); await step(page, 0.2)
  const c = await player(page)
  assert(near(b.y - c.y, 5, 1.2), `Z while flying sank ${fmt(b.y - c.y)} blocks in 0.5 s, expected 5`)
  assert(near(c.y, b.y - (b.y - c.y), 0.01) && Math.abs((await player(page)).y - c.y) < 0.05, 'drifts while flying with no keys')
  await tap(page, 'KeyF'); await step(page, 0.05)
  const d = await player(page)
  await step(page, 0.4)
  assert(d.flying === false && (await player(page)).y < d.y - 0.5, 'F again did not stop flying')
  await stand(page, site, 0, 0, 0)
})
check('move', 'survival_no_fly', 15, async ({ page, site }) => {
  await G(page, () => window.__game.setMode('survival'))
  await stand(page, site, 0, 0, 0)
  await tap(page, 'KeyF'); await step(page, 0.1)
  assert((await player(page)).flying === false, 'F started flying in survival')
})
check('move', 'mouse_look', 2, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0)
  const a = await player(page)
  await mouseMove(page, 200, 0); await step(page, 1 / 60); await render(page)
  const b = await player(page)
  const d = angDiff(b.yaw, a.yaw)
  assert(near(d, 0.5, 0.04), `200 px to the right turned the yaw by ${fmt(d, 3)} rad, expected +0.5 (0.0025 rad/px)`)
  await mouseMove(page, 0, -100); await step(page, 1 / 60)
  const c = await player(page)
  assert(near(c.pitch - b.pitch, 0.25, 0.03), `100 px up changed the pitch by ${fmt(c.pitch - b.pitch, 3)}, expected +0.25`)
  await look(page, 0, 0)
})
check('move', 'pitch_limit', 2, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0.3)
  for (let i = 0; i < 6; i += 1) { await mouseMove(page, 0, -400); await step(page, 1 / 60) }
  const up = await player(page)
  for (let i = 0; i < 12; i += 1) { await mouseMove(page, 0, 400); await step(page, 1 / 60) }
  const down = await player(page)
  const lim = 89 * Math.PI / 180
  assert(up.pitch <= lim + 0.002 && up.pitch >= lim - 0.012, `looking up stopped at ${fmt(up.pitch * 180 / Math.PI, 1)}°, expected 89°`)
  assert(down.pitch >= -lim - 0.002 && down.pitch <= -lim + 0.012, `looking down stopped at ${fmt(down.pitch * 180 / Math.PI, 1)}°, expected −89°`)
  assert(Math.abs(angDiff(up.yaw, 0.3)) < 0.01 && Math.abs(angDiff(down.yaw, 0.3)) < 0.01, `the view flipped: yaw ${fmt(up.yaw)} / ${fmt(down.yaw)} (was 0.3)`)
  await look(page, 0, 0)
})
check('move', 'lag_spike_no_fall_through', 7, async ({ page, site }) => {
  await resetSite(page, site)
  await stand(page, site, 0, 0, 0)
  await put(page, site.cx + 0.5, site.Y + 4, site.cz + 0.5)
  await ensureWalking(page)
  await G(page, () => { window.__game.resume(); return new Promise(r => requestAnimationFrame(() => { const t = performance.now(); while (performance.now() - t < 1000) { /* a frozen tab */ } r() })) })
  await page.waitForTimeout(1200)
  await G(page, () => window.__game.pause())
  const p = await player(page)
  assert(p.y >= site.Y + 0.98 && p.y <= site.Y + 1.1, `after a 1 s frame the player is at y=${fmt(p.y)}; the floor top is ${site.Y + 1}`)
})

// ================================================================== building and digging

group('build', { setup: (B) => playSetup(B, E.creative) })
check('build', 'hotbar_start', 3, async ({ page }) => {
  const hb = await G(page, () => window.__game.inventory.hotbar.map(s => (s ? s.id : null)))
  const want = [E.rubble, E.timber, 'brick', 'glass', 'stone', 'dirt', 'sand', turn >= 9 ? 'torch' : null, turn >= 12 ? 'water' : null]
  assert(JSON.stringify(hb) === JSON.stringify(want), `hotbar ${JSON.stringify(hb)}, expected ${JSON.stringify(want)}`)
}, 14)
check('build', 'hotbar_select', 3, async ({ page }) => {
  const sel = () => G(page, () => window.__game.inventory.selected)
  await tap(page, 'Digit3'); await step(page, 1 / 60)
  const a = await sel()
  await tap(page, 'Digit9'); await step(page, 1 / 60)
  const b = await sel()
  await tap(page, 'Digit1'); await step(page, 1 / 60)
  await live(page, async () => { await page.mouse.wheel(0, 120); await page.waitForTimeout(50) }); await step(page, 1 / 60)
  const c = await sel()
  await G(page, () => window.__game.select(4))
  const d = await sel()
  await G(page, () => window.__game.select(0))
  assert(a === 2 && b === 8, `keys 3 and 9 selected ${a} and ${b}`)
  assert(c === 1 || c === 8, `the mouse wheel moved the selection from 0 to ${c}`)
  assert(d === 4, `select(4) gave ${d}`)
})
const targetOf = async (page) => { await step(page, 1 / 60); await render(page); return G(page, () => window.__game.target()) }
check('build', 'target_faces', 3, async ({ page, site }) => {
  await resetSite(page, site)
  const { cx, cz, Y } = site
  await setBlocks(page, [[cx, Y + 2, cz - 3, 'stone'], [cx + 3, Y + 2, cz, 'stone'], [cx - 3, Y + 2, cz, 'stone'], [cx, Y + 2, cz + 3, 'stone'], [cx, Y + 4, cz, 'stone']])
  await stand(page, site, 0, 0, 0)
  const cases = [[0, 0, [cx, Y + 2, cz - 3, 'south']], [Math.PI / 2, 0, [cx + 3, Y + 2, cz, 'west']], [-Math.PI / 2, 0, [cx - 3, Y + 2, cz, 'east']], [Math.PI, 0, [cx, Y + 2, cz + 3, 'north']], [0, -Math.PI / 2 + 0.01, [cx, Y, cz, 'up']], [0, Math.PI / 2 - 0.01, [cx, Y + 4, cz, 'down']]]
  const bad = []
  for (const [yaw, pitch, want] of cases) {
    await look(page, yaw, pitch)
    const t = await targetOf(page)
    if (!t || t.x !== want[0] || t.y !== want[1] || t.z !== want[2] || t.face !== want[3]) bad.push(`want ${want.join(',')} got ${t ? `${t.x},${t.y},${t.z},${t.face}` : 'null'}`)
  }
  await resetSite(page, site)
  assert(bad.length === 0, bad.join('; '))
})
check('build', 'reach', 3, async ({ page, site }) => {
  const { cx, cz, Y } = site
  const res = {}
  for (const k of [5, 6, 7]) {
    await resetSite(page, site)
    await setBlocks(page, [[cx + k, Y + 2, cz, 'stone']])
    await stand(page, site, 0, 0, Math.PI / 2)
    const t = await targetOf(page)
    res[k] = t !== null && t.x === cx + k
  }
  await resetSite(page, site)
  assert(res[5], 'a block 4.5 blocks away is not targeted')
  assert(res[6] === (E.reach >= 6), `a block 5.5 blocks away is ${res[6] ? '' : 'not '}targeted with reach ${E.reach}`)
  assert(!res[7], 'a block 6.5 blocks away is targeted')
})
check('build', 'raycast_voxel_traversal', 3, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  const bx = cx + 3, bz = cz - 2
  await setBlocks(page, [[bx, Y + 2, bz, 'stone']])
  const out = {}
  for (const eps of [0.02, -0.02]) {
    await put(page, cx + 0.5 + eps, Y + 1, cz + 0.5, Math.PI / 4, 0)
    await ensureWalking(page)
    await G(page, ([x, y, z]) => window.__game.teleport(x, y, z, Math.PI / 4, 0), [cx + 0.5 + eps, Y + 1, cz + 0.5])
    await look(page, Math.PI / 4, 0)
    const t = await targetOf(page)
    out[eps] = t !== null && t.x === bx && t.y === Y + 2 && t.z === bz
  }
  await resetSite(page, site)
  assert(out[0.02], 'a ray that clips the corner of a block (0.03 blocks inside it) does not hit it: sampling instead of voxel traversal?')
  assert(!out[-0.02], 'a ray that passes 0.02 beside a block hits it')
})
check('build', 'break_and_place', 3, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await setBlocks(page, [[cx, Y + 1, cz - 2, 'brick']])
  await stand(page, site, 0, 0, 0)
  await aim(page, cx + 0.5, Y + 1.5, cz - 1.5)
  await clickHold(page, 'left', 0.05)
  const broken = await getBlock(page, cx, Y + 1, cz - 2)
  await G(page, () => window.__game.select(0))
  const id = await G(page, () => window.__game.inventory.hotbar[0]?.id)
  await aim(page, cx + 0.5, Y + 0.97, cz - 1.5)
  await clickHold(page, 'right', 0.05)
  const placed = await getBlock(page, cx, Y + 1, cz - 2)
  await resetSite(page, site)
  assert(broken === 'air', `left click left ${broken}`)
  assert(placed === id, `right click on the floor placed ${placed}, the selected slot holds ${id}`)
})
check('build', 'no_place_inside_player', 3, async ({ page, site }) => {
  await resetSite(page, site)
  await stand(page, site, 0, 0, 0, -Math.PI / 2 + 0.01)
  await clickHold(page, 'right', 0.05)
  const r = [await getBlock(page, site.cx, site.Y + 1, site.cz), await getBlock(page, site.cx, site.Y + 2, site.cz)]
  await resetSite(page, site)
  assert(r[0] === 'air' && r[1] === 'air', `placed a block inside the player: ${r.join(', ')}`)
})
check('build', 'no_place_inside_player_jumping', 7, async ({ page, site }) => {
  await resetSite(page, site)
  await stand(page, site, 0, 0, 0, -Math.PI / 2 + 0.01)
  await page.keyboard.down('Space'); await step(page, 1 / 30); await page.keyboard.up('Space')
  await step(page, 0.08)
  await clickHold(page, 'right', 1 / 60)
  await step(page, 1.0)
  const r = await G(page, () => {
    const g = window.__game, p = g.player, solid = []
    for (let x = Math.floor(p.x - 0.3); x <= Math.floor(p.x + 0.29); x += 1) for (let y = Math.floor(p.y); y <= Math.floor(p.y + 1.79); y += 1) for (let z = Math.floor(p.z - 0.3); z <= Math.floor(p.z + 0.29); z += 1) { const id = g.getBlock(x, y, z); if (!['air', 'water', 'tall_grass', 'flower_red', 'flower_yellow', 'torch'].includes(id)) solid.push(`${id}@${x},${y},${z}`) }
    return { y: p.y, solid }
  })
  await resetSite(page, site)
  assert(r.solid.length === 0, `after placing under itself mid-jump the player (y=${fmt(r.y)}) overlaps ${r.solid.join(', ')}`)
})
check('build', 'bedrock_unbreakable', 3, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, [[site.cx, site.Y + 1, site.cz - 2, 'bedrock']])
  await stand(page, site, 0, 0, 0)
  await aim(page, site.cx + 0.5, site.Y + 1.5, site.cz - 1.5)
  await clickHold(page, 'left', 0.1)
  const b = await getBlock(page, site.cx, site.Y + 1, site.cz - 2)
  await resetSite(page, site)
  assert(b === 'bedrock', `bedrock was broken (${b})`)
})
check('build', 'plants', 6, async ({ page, site }) => {
  const { cx, cz, Y } = site
  const fails = []
  // walk through
  await resetSite(page, site)
  await setBlocks(page, [[cx, Y, cz - 3, 'grass'], [cx, Y + 1, cz - 3, 'tall_grass']])
  await stand(page, site, 0, 0, 0)
  await hold(page, ['KeyW'], 1.4)
  if ((await player(page)).z > cz - 3) fails.push(`tall_grass stopped the player (z=${fmt((await player(page)).z)})`)
  // break
  await stand(page, site, 0, 0, 0)
  await setBlocks(page, [[cx, Y + 1, cz - 3, 'flower_red']])
  await aim(page, cx + 0.5, Y + 1.4, cz - 2.5)
  await clickHold(page, 'left', 0.05)
  const b = await getBlock(page, cx, Y + 1, cz - 3)
  if (b !== 'air') fails.push(`left click on a flower left ${b}`)
  // place into the plant's cell
  await setBlocks(page, [[cx, Y + 1, cz - 3, 'flower_yellow']])
  await G(page, () => window.__game.select(0))
  const id = await G(page, () => window.__game.inventory.hotbar[0]?.id)
  await aim(page, cx + 0.5, Y + 0.97, cz - 2.5)
  await clickHold(page, 'right', 0.05)
  const pl = await getBlock(page, cx, Y + 1, cz - 3)
  if (pl !== id) fails.push(`placing at a flower gave ${pl} in its cell (selected ${id})`)
  await resetSite(page, site)
  assert(fails.length === 0, fails.join('; '))
})
check('build', 'plant_falls_with_ground', 7, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await setBlocks(page, [[cx, Y + 1, cz - 2, 'grass'], [cx, Y + 2, cz - 2, 'flower_red']])
  await stand(page, site, 0, 0, 0)
  await aim(page, cx + 0.5, Y + 1.5, cz - 1.05)
  await clickHold(page, 'left', 0.05)
  await step(page, 0.2)
  const r = [await getBlock(page, cx, Y + 1, cz - 2), await getBlock(page, cx, Y + 2, cz - 2)]
  await resetSite(page, site)
  assert(r[0] === 'air', `the grass block was not broken (${r[0]})`)
  assert(r[1] === 'air', `the flower stayed floating (${r[1]})`)
})

// ================================================================== survival and the inventory

group('survival', { setup: (B) => playSetup(B) })
check('survival', 'survival_default', 15, async ({ page }) => {
  const m = await G(page, () => window.__game.mode)
  assert(m === 'survival', `a new world starts in ${m}`)
})
check('survival', 'survival_start_items', 15, async ({ page }) => {
  const hb = await G(page, () => window.__game.inventory.hotbar.slice(0, 3).map(s => (s ? `${s.id}x${s.count}` : null)))
  const want = ['torchx16', `${E.timber}x32`, 'glassx16']
  assert(JSON.stringify(hb) === JSON.stringify(want), `hotbar slots 1–3 ${JSON.stringify(hb)}, expected ${JSON.stringify(want)}`)
})
check('survival', 'mode_toggle', 15, async ({ page }) => {
  await tap(page, 'KeyM'); await step(page, 1 / 60)
  const a = await G(page, () => window.__game.mode)
  await tap(page, 'KeyM'); await step(page, 1 / 60)
  const b = await G(page, () => window.__game.mode)
  await G(page, () => window.__game.setMode('creative'))
  const c = await G(page, () => window.__game.mode)
  await G(page, () => window.__game.setMode('survival'))
  assert(a === 'creative' && b === 'survival', `M toggled survival → ${a} → ${b}`)
  assert(c === 'creative', `setMode('creative') gave ${c}`)
})
/* Mining holds. HOOK.md says held buttons count in step() while paused, which times them exactly. A build
 * whose step() does not advance mining while paused, but which mines in real time, is timed in real time
 * with the simulation running, as a player mines; the result notes it (a hook contract breach, not counted). */
const miningMode = new WeakMap()
async function mining(page, site) {
  if (miningMode.has(page)) return miningMode.get(page)
  const { cx, cz, Y } = site
  await G(page, () => window.__game.setMode('survival'))
  const probe = async (live) => {
    await setBlocks(page, [[cx + 3, Y + 1, cz - 2, 'dirt']])
    await aim(page, cx + 3.5, Y + 1.5, cz - 1.5)
    await step(page, 1 / 60)
    if (live) await G(page, () => window.__game.resume())
    await page.mouse.down()
    if (live) await page.waitForTimeout(1500); else await step(page, 1.5)
    const b = await getBlock(page, cx + 3, Y + 1, cz - 2)
    await page.mouse.up()
    if (live) await G(page, () => window.__game.pause())
    await step(page, 0.05)
    await setBlocks(page, [[cx + 3, Y + 1, cz - 2, 'air']])
    return b === 'air'
  }
  let mode = 'step'
  if (!(await probe(false)) && (await probe(true))) {
    mode = 'real'
    NOTES.push('mining does not advance in step() while paused (HOOK.md: held buttons count); mining checks timed in real time')
  }
  miningMode.set(page, mode)
  return mode
}
/** Hold the left button (already down) for `seconds` of simulation, in the page's mining mode. */
const mineFor = async (page, seconds) => (miningMode.get(page) === 'real' ? page.waitForTimeout(seconds * 1000) : step(page, seconds))
async function mineDown(page) { if (miningMode.get(page) === 'real') await G(page, () => window.__game.resume()); await page.mouse.down() }
async function mineUp(page) { await page.mouse.up(); if (miningMode.get(page) === 'real') await G(page, () => window.__game.pause()); await step(page, 0.05) }
async function timeToBreak(page, site, id, t, offset = 0) {
  const { cx, cz, Y } = site
  const mode = await mining(page, site)
  await setBlocks(page, [[cx + offset, Y + 1, cz - 2, id]])
  await aim(page, cx + offset + 0.5, Y + 1.5, cz - 1.5)
  await step(page, 1 / 60)
  if (mode === 'real') {
    // time the break in the page: from the button press to the first frame without the block
    await G(page, ([x, y, z]) => {
      const g = window.__game, w = window.__mineWatch = { down: null, gone: null }
      window.addEventListener('mousedown', () => { w.down ??= performance.now() }, { capture: true, once: true })
      const poll = () => { if (w.down !== null && g.getBlock(x, y, z) !== w.id) { w.gone = performance.now(); return } if (performance.now() - (w.down ?? performance.now()) < 8000) requestAnimationFrame(poll) }
      w.id = g.getBlock(x, y, z)
      requestAnimationFrame(poll)
    }, [cx + offset, Y + 1, cz - 2])
    await mineDown(page)
    await page.waitForTimeout((t * 1.25 + 0.3) * 1000)
    const w = await G(page, () => window.__mineWatch)
    await mineUp(page)
    const sec = w.gone === null || w.down === null ? Infinity : (w.gone - w.down) / 1000
    // a frame or two of slack either way for the real-time clock
    return { mid: sec > t * 0.75 - 0.03 ? id : 'air', end: sec <= t * 1.25 + 0.1 ? 'air' : id, sec }
  }
  await page.mouse.down()
  await step(page, t * 0.75)
  const mid = await getBlock(page, cx + offset, Y + 1, cz - 2)
  await step(page, t * 0.5 + 0.05)
  const end = await getBlock(page, cx + offset, Y + 1, cz - 2)
  await page.mouse.up(); await step(page, 0.05)
  return { mid, end }
}
check('survival', 'break_times', 15, async ({ page, site }) => {
  await resetSite(page, site)
  await G(page, () => window.__game.setMode('survival'))
  await stand(page, site, 0, 0, 0)
  const bad = []
  for (const [id, t] of [['dirt', 0.6], ['stone', 2.5], ['glass', 0.2], [E.timber, 1.5], ['oak_leaves', 0.3], ['brick', 2.5]]) {
    const r = await timeToBreak(page, site, id, t)
    if (r.mid !== id || r.end !== 'air') bad.push(`${id} (${t} s): after ${fmt(t * 0.75)} s ${r.mid}, after ${fmt(t * 1.25 + 0.05)} s ${r.end}`)
  }
  await resetSite(page, site)
  assert(bad.length === 0, bad.join('; '))
})
check('survival', 'break_progress_resets_on_release', 15, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await stand(page, site, 0, 0, 0)
  await mining(page, site)
  await setBlocks(page, [[cx, Y + 1, cz - 2, 'dirt']])
  await aim(page, cx + 0.5, Y + 1.5, cz - 1.5)
  await mineDown(page); await mineFor(page, 0.4); await mineUp(page)
  await mineDown(page); await mineFor(page, 0.4)
  const r = await getBlock(page, cx, Y + 1, cz - 2)
  await mineUp(page)
  await resetSite(page, site)
  assert(r === 'dirt', `0.4 s + 0.4 s with a release in between broke dirt (0.6 s): ${r}`)
})
check('survival', 'break_progress_resets_on_new_block', 16, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await stand(page, site, 0, 0, 0)
  await mining(page, site)
  await setBlocks(page, [[cx, Y + 1, cz - 2, 'dirt'], [cx + 1, Y + 1, cz - 2, 'dirt']])
  await aim(page, cx + 0.5, Y + 1.5, cz - 1.5)
  await mineDown(page); await mineFor(page, 0.45)
  await aim(page, cx + 1.5, Y + 1.5, cz - 1.5)
  await mineFor(page, 0.3)
  const r = [await getBlock(page, cx, Y + 1, cz - 2), await getBlock(page, cx + 1, Y + 1, cz - 2)]
  await mineFor(page, miningMode.get(page) === 'real' ? 0.6 : 0.45)
  const later = await getBlock(page, cx + 1, Y + 1, cz - 2)
  await mineUp(page)
  await resetSite(page, site)
  assert(r[0] === 'dirt' && r[1] === 'dirt', `turning to a second dirt block after 0.45 s and holding 0.3 s more: first ${r[0]}, second ${r[1]}`)
  assert(later === 'air', `holding on the second block for 0.75 s did not break it (${later})`)
})
check('survival', 'drops', 15, async ({ page, site }) => {
  await resetSite(page, site)
  await G(page, () => window.__game.setMode('survival'))
  await stand(page, site, 0, 0, 0)
  const bad = []
  for (const [id, t, drop] of [['grass', 0.6, 'dirt'], ['stone', 2.5, E.rubble], ['glass', 0.2, null]]) {
    const counts = async () => G(page, () => { const inv = window.__game.inventory, m = {}; for (const s of [...inv.hotbar, ...inv.storage]) if (s) m[s.id] = (m[s.id] ?? 0) + s.count; return m })
    const before = await counts()
    const r = await timeToBreak(page, site, id, t)
    const after = await counts()
    const gained = Object.keys(after).filter(k => (after[k] ?? 0) > (before[k] ?? 0)).map(k => `${k}+${after[k] - (before[k] ?? 0)}`)
    const want = drop ? [`${drop}+1`] : []
    if (r.end !== 'air' || JSON.stringify(gained) !== JSON.stringify(want)) bad.push(`breaking ${id} gave ${gained.join(', ') || 'nothing'} (expected ${want.join(', ') || 'nothing'})`)
  }
  await resetSite(page, site)
  assert(bad.length === 0, bad.join('; '))
})
check('survival', 'stack_limit_64', 15, async ({ page }) => {
  const before = await invCount(page, 'dirt')
  await G(page, () => window.__game.give('dirt', 100))
  const r = await G(page, () => { const inv = window.__game.inventory; return [...inv.hotbar, ...inv.storage].filter(s => s && s.id === 'dirt').map(s => s.count) })
  assert(r.every(c => c <= 64), `dirt stacks ${JSON.stringify(r)}`)
  assert(r.reduce((a, b) => a + b, 0) === before + 100, `give('dirt', 100) added ${r.reduce((a, b) => a + b, 0) - before}`)
})
check('survival', 'placing_uses_a_block', 15, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await G(page, () => window.__game.setMode('survival'))
  await stand(page, site, 0, 0, 0)
  const slot = await G(page, () => window.__game.inventory.hotbar.findIndex(s => s && s.count > 1 && s.id !== 'torch'))
  assert(slot >= 0, 'no stack to place from')
  await G(page, (i) => window.__game.select(i), slot)
  const before = await G(page, (i) => ({ ...window.__game.inventory.hotbar[i] }), slot)
  await aim(page, cx + 0.5, Y + 0.97, cz - 1.5)
  await clickHold(page, 'right', 0.05)
  const after = await G(page, (i) => window.__game.inventory.hotbar[i], slot)
  const placed = await getBlock(page, cx, Y + 1, cz - 2)
  await resetSite(page, site)
  assert(placed === before.id, `placed ${placed}, selected ${before.id}`)
  assert(after && after.count === before.count - 1, `the stack went from ${before.count} to ${after?.count}`)
})
check('survival', 'inventory_screen', 15, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0)
  await tap(page, 'KeyE'); await step(page, 1 / 60); await page.waitForTimeout(100)
  const r = await G(page, () => ({ ui: window.__game.ui, locked: !!document.pointerLockElement }))
  const a = await player(page)
  await hold(page, ['KeyW'], 0.5)
  const b = await player(page)
  await tap(page, 'KeyE'); await step(page, 1 / 60); await page.waitForTimeout(100)
  const ui2 = await G(page, () => window.__game.ui)
  await lock(page)
  assert(r.ui === 'inventory', `E gave ui=${r.ui}`)
  assert(!r.locked, 'the pointer stays locked with the inventory open')
  assert(Math.hypot(b.x - a.x, b.z - a.z) < 0.05, 'the player walks while the inventory is open')
  assert(ui2 === 'play', `E again gave ui=${ui2}`)
})

// ================================================================== lighting

group('light', { setup: (B) => playSetup(B, E.creative) })
const lightAt = (page, x, y, z) => G(page, ([x, y, z]) => { const l = window.__game.lightAt(x, y, z); return l ? { sky: l.sky, block: l.block } : null }, [x, y, z])
/** A closed 3×3×3 room (stone walls, roof of `roof`) on the platform; the player stands outside. */
async function room(page, s, roof = 'stone') {
  await resetSite(page, s)
  const { cx, cz, Y } = s
  const cells = box(cx - 2, Y + 1, cz - 2, cx + 2, Y + 3, cz + 2, 'stone').filter(([x, , z]) => Math.abs(x - cx) === 2 || Math.abs(z - cz) === 2)
  await setBlocks(page, [...cells, ...box(cx - 2, Y + 4, cz - 2, cx + 2, Y + 4, cz + 2, roof)])
  await stand(page, s, 0, 7, 0)
}
check('light', 'sky_light_open', 9, async ({ page, site }) => {
  await resetSite(page, site)
  const a = await lightAt(page, site.cx, site.Y + 1, site.cz), b = await lightAt(page, site.cx, site.Y + 6, site.cz)
  assert(a?.sky === 15 && b?.sky === 15, `sky light in the open: ${JSON.stringify(a)}, ${JSON.stringify(b)}`)
})
check('light', 'closed_room_dark', 9, async ({ page, site }) => {
  await room(page, site)
  const l = await lightAt(page, site.cx, site.Y + 2, site.cz)
  assert(l?.sky === 0 && l?.block === 0, `inside a closed stone room: ${JSON.stringify(l)}`)
})
check('light', 'torch_light', 9, async ({ page, site }) => {
  await room(page, site)
  const { cx, cz, Y } = site
  await setBlocks(page, [[cx, Y + 1, cz, 'torch']])
  const l = [await lightAt(page, cx, Y + 1, cz), await lightAt(page, cx + 1, Y + 1, cz), await lightAt(page, cx + 1, Y + 2, cz + 1)]
  assert(l[0]?.block === 14 && l[1]?.block === 13 && l[2]?.block === 11, `block light at the torch, 1 and 3 steps away: ${l.map(x => x?.block).join(', ')} (expected 14, 13, 11)`)
  assert(l.every(x => x?.sky === 0), 'sky light inside the closed room')
})
check('light', 'roof_opened_and_closed', 9, async ({ page, site }) => {
  await room(page, site)
  const { cx, cz, Y } = site
  await setBlocks(page, [[cx, Y + 4, cz, 'air']])
  const open = [await lightAt(page, cx, Y + 3, cz), await lightAt(page, cx, Y + 1, cz), await lightAt(page, cx + 1, Y + 3, cz)]
  await setBlocks(page, [[cx, Y + 4, cz, 'stone']])
  const closed = await lightAt(page, cx, Y + 2, cz)
  assert(open[0]?.sky === 15 && open[1]?.sky === 15 && open[2]?.sky === 14, `after breaking the roof block: sky ${open.map(x => x?.sky).join(', ')} below the hole and next to it (expected 15, 15, 14)`)
  assert(closed?.sky === 0, `after closing it again: sky ${closed?.sky}`)
})
check('light', 'light_across_chunk_borders', 9, async ({ page, site }) => {
  await resetSite(page, site)
  const Y = site.Y + 6
  const bad = []
  for (const [tx, tz, mx] of [[15, 4, 17], [-1, 4, 1]]) {
    const near = await G(page, ([tx, tz, Y]) => { const g = window.__game; for (let x = tx - 3; x <= tx + 3; x += 1) for (let z = tz - 2; z <= tz + 2; z += 1) for (let y = Y - 1; y <= Y + 3; y += 1) if (g.getBlock(x, y, z) !== 'air') return `${x},${y},${z}`; return null }, [tx, tz, Y])
    if (near) { bad.push(`no open air near ${tx},${tz} at y=${Y}: ${near}`); continue }
    await setBlocks(page, [[tx, Y, tz, 'stone'], [tx, Y + 1, tz, 'torch']])
    const l = await lightAt(page, mx, Y + 1, tz)
    if (l?.block !== 12) bad.push(`torch at x=${tx} z=${tz}: block light at x=${mx} is ${l?.block} (expected 12)`)
    await setBlocks(page, [[tx, Y + 1, tz, 'air'], [tx, Y, tz, 'air']])
  }
  assert(bad.length === 0, bad.join('; '))
})
check('light', 'leaves_and_glass', 9, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await setBlocks(page, box(cx + 3, Y + 5, cz + 3, cx + 9, Y + 5, cz + 9, 'oak_leaves'))
  const one = await lightAt(page, cx + 6, Y + 3, cz + 6)
  await setBlocks(page, box(cx + 3, Y + 6, cz + 3, cx + 9, Y + 6, cz + 9, 'oak_leaves'))
  const two = await lightAt(page, cx + 6, Y + 3, cz + 6)
  await room(page, site, 'glass')
  const glass = await lightAt(page, cx, Y + 2, cz)
  await resetSite(page, site)
  assert(one?.sky === 14 && two?.sky === 13, `under a 7×7 canopy of one and two leaf layers: sky ${one?.sky}, ${two?.sky} (expected 14, 13)`)
  assert(glass?.sky === 15, `under a glass roof: sky ${glass?.sky} (expected 15)`)
})

// ================================================================== sky, day and night

group('sky', {
  async setup(B) {
    const page = await B.open(Q())
    const t0 = await G(page, () => window.__game.time)
    await G(page, () => window.__game.pause())
    if (turn >= 25) await G(page, () => window.__game.setSetting('clouds', false))
    const spawn = await player(page)
    return { page, t0, spawn }
  },
})
async function skyShot(page, time, yaw, pitch, y = 126) {
  if (time !== null) await G(page, (t) => window.__game.setTime(t), time)
  await put(page, 0.5, y, 0.5, yaw, pitch)
  await settle(page, 20000)
  return shot(page)
}
check('sky', 'rule6_sky_gradient', 1, async ({ page }) => {
  const bad = []
  for (const t of turn >= 10 ? [0.02, 0.25, 0.48, 0.75] : [null]) {
    const img = await skyShot(page, t, 0, 0.35)
    const top = img.mean(100, 4, 300, 16), low = img.mean(100, 330, 300, 342)
    // a flat sky differs by 0–3 levels (stars, noise); a dark night gradient can be as little as 7–9
    const d = Math.max(...top.map((v, i) => Math.abs(v - low[i])))
    if (d < 6) bad.push(`time ${t ?? 'default'}: top ${top.map(Math.round)} vs near the horizon ${low.map(Math.round)}`)
  }
  assert(bad.length === 0, `the sky is flat: ${bad.join('; ')}`)
})
check('sky', 'new_world_time', 10, async ({ t0 }) => {
  assert(t0 >= 0.295 && t0 <= 0.315, `a new world starts at time ${fmt(t0, 3)}, expected 0.3`)
})
check('sky', 'time_param_and_setTime', 10, async ({ page, B }) => {
  const p = await B.open(Q(1337, '&rd=2&time=0.6'))
  const t = await G(p, () => window.__game.time)
  await p.context().close()
  await G(page, () => window.__game.setTime(0.1))
  const s = await G(page, () => window.__game.time)
  assert(t >= 0.595 && t <= 0.615, `time=0.6 gave ${fmt(t, 3)}`)
  assert(near(s, 0.1, 1e-6), `setTime(0.1) gave ${s}`)
})
check('sky', 'day_length', 10, async ({ page }) => {
  await G(page, () => window.__game.setTime(0.3))
  await step(page, 60)
  const t = await G(page, () => window.__game.time)
  const want = 60 / E.dayS
  assert(near(t - 0.3, want, 0.002), `60 s advanced the time by ${fmt(t - 0.3, 4)}, expected ${fmt(want, 4)} (a ${E.dayS / 60}-minute day)`)
})
check('sky', 'sun_rises_east_sets_west', 10, async ({ page }) => {
  // the sun is low at these times: its side of the sky has the sun disc (a brighter peak) and warmer colours
  const score = (img) => {
    const ls = []
    for (let y = 60; y < 330; y += 2) for (let x = 0; x < 960; x += 2) ls.push(lum(img.at(x, y)))
    ls.sort((a, b) => a - b)
    const m = img.mean(0, 120, 960, 300)
    return { peak: ls[Math.floor(ls.length * 0.995)], warm: m[0] - m[2] }
  }
  const sunSide = async (t, yaw, other) => {
    const a = score(await skyShot(page, t, yaw, 0.12)), b = score(await skyShot(page, t, other, 0.12))
    return { ok: a.peak - b.peak >= 15 || a.warm - b.warm >= 12, a, b }
  }
  const rise = await sunSide(0.03, Math.PI / 2, -Math.PI / 2), set = await sunSide(0.47, -Math.PI / 2, Math.PI / 2)
  const show = (r) => `peak ${r.a.peak.toFixed(0)} vs ${r.b.peak.toFixed(0)}, warmth ${r.a.warm.toFixed(0)} vs ${r.b.warm.toFixed(0)}`
  assert(rise.ok, `just after sunrise the east sky shows no sun (${show(rise)})`)
  assert(set.ok, `just before sunset the west sky shows no sun (${show(set)})`)
})
check('sky', 'night_is_dark', 10, async ({ page, spawn }) => {
  const at = async (t) => { await G(page, (t) => window.__game.setTime(t), t); await put(page, spawn.x, spawn.y + 8, spawn.z, 0.4, -0.6); await settle(page, 20000); return shot(page) }
  const day = await at(0.25), night = await at(0.75)
  const r = lum(night.mean(0, 200, 960, 500)) / Math.max(1, lum(day.mean(0, 200, 960, 500)))
  assert(r <= 0.45, `the ground at midnight is ${(r * 100).toFixed(0)}% as bright as at noon`)
})
check('sky', 'stars_at_night', 10, async ({ page }) => {
  const img = await skyShot(page, 0.75, 0, 0.6)
  let stars = 0
  for (let y = 8; y < 300; y += 1) for (let x = 8; x < 952; x += 1) {
    const l = lum(img.at(x, y))
    if (l < 70) continue
    const bg = (lum(img.at(x - 6, y)) + lum(img.at(x + 6, y)) + lum(img.at(x, y - 6)) + lum(img.at(x, y + 6))) / 4
    if (l - bg > 40) stars += 1
  }
  assert(stars >= 15, `${stars} star pixels in the night sky`)
})
check('sky', 'day_night_sky_colours', 10, async ({ page }) => {
  const noon = (await skyShot(page, 0.25, 0, 0.5)).mean(100, 20, 300, 120), night = (await skyShot(page, 0.75, 0, 0.5)).mean(100, 20, 300, 120)
  assert(noon[2] > noon[0] + 40 && lum(noon) > 90, `the noon sky is not blue: ${noon.map(Math.round)}`)
  assert(lum(night) < 60, `the night sky is not dark: ${night.map(Math.round)}`)
})

// ================================================================== water

group('water', { setup: (B) => playSetup(B, E.creative) })
const fluid = (page, x, y, z) => G(page, ([x, y, z]) => window.__game.fluidLevel(x, y, z), [x, y, z])
/** When there is no suitable water near the spawn, move the player over the nearest sea column at least `depth`
 *  deep, searched on rings out to 1536 blocks as for shore_sand (the spec puts the spawn on the land column
 *  nearest to (0, 0), which may be far inland), and wait for the terrain there. */
async function goToFarWater(page, depth) {
  const at = await G(page, ([sea, depth]) => {
    const g = window.__game, px = Math.floor(g.player.x), pz = Math.floor(g.player.z)
    for (let r = 192; r <= 1536; r += 64) for (let a = 0; a < 32; a += 1) {
      const x = px + Math.round(Math.cos(a / 32 * 6.283) * r), z = pz + Math.round(Math.sin(a / 32 * 6.283) * r)
      if (g.getBlock(x, sea - 1, z) === 'water' && g.surfaceY(x, z) <= sea - 1 - depth) return [x, z]
    }
    return null
  }, [E.sea, depth])
  if (!at) return false
  await put(page, at[0] + 0.5, E.sea + 2, at[1] + 0.5)
  await settle(page, 30000)
  return true
}
async function deepWater(page) {
  const r = (await deepWaterNear(page)) ?? ((await goToFarWater(page, 10)) ? await deepWaterNear(page) : null)
  assert(r, 'no open deep water (10+ blocks deep, 10 long) within 1536 blocks of the spawn')
  await put(page, r.x + 0.5, E.sea - 6, r.z + 0.5, r.yaw, 0)
  await settle(page, 20000)
  await ensureWalking(page)
  return r
}
const deepWaterNear = (page) => G(page, ([sea]) => {
    const g = window.__game
    const px = Math.floor(g.player.x), pz = Math.floor(g.player.z)
    const deep = (x, z) => g.getBlock(x, sea - 1, z) === 'water' && g.surfaceY(x, z) <= sea - 10
    for (let r = 0; r <= 200; r += 3) for (let a = 0; a < Math.max(1, r * 2); a += 1) {
      const ang = (a / Math.max(1, r * 2)) * Math.PI * 2, x = px + Math.round(Math.cos(ang) * r), z = pz + Math.round(Math.sin(ang) * r)
      if (!deep(x, z)) continue
      for (const [yaw, dx, dz] of [[0, 0, -1], [Math.PI / 2, 1, 0], [Math.PI, 0, 1], [-Math.PI / 2, -1, 0]]) {
        let ok = true
        for (let k = -1; k <= 8 && ok; k += 1) for (let s = -1; s <= 1 && ok; s += 1) if (!deep(x + dx * k + dz * s, z + dz * k + dx * s)) ok = false
        if (ok) return { x, z, yaw, s: g.surfaceY(x, z) }
      }
    }
    return null
  }, [E.sea])
check('water', 'swimming', 11, async ({ page }) => {
  const w = await deepWater(page)
  const fails = []
  await step(page, 0.05)
  if ((await player(page)).inWater !== true) fails.push('inWater is not true under water')
  await put(page, w.x + 0.5, w.s + 1.5, w.z + 0.5, w.yaw, 0)
  const a = await player(page); await hold(page, ['Space'], 1.0); const b = await player(page)
  if (!near(b.y - a.y, 3, 0.75)) fails.push(`holding Space rose ${fmt(b.y - a.y)} blocks in 1 s (expected 3)`)
  await put(page, w.x + 0.5, w.s + 4, w.z + 0.5, w.yaw, 0)
  const c = await player(page); await step(page, 1.0); const d = await player(page)
  if (!(c.y - d.y >= 0.3 && c.y - d.y <= 4.5)) fails.push(`sank ${fmt(c.y - d.y)} blocks in 1 s with no keys (quarter gravity: at most 4)`)
  await put(page, w.x + 0.5, w.s + 2, w.z + 0.5, w.yaw, 0)
  const v = await speed(page, ['KeyW'], 0.4, 1.0)
  if (!near(v.v, 2.58, 0.55)) fails.push(`swimming speed ${fmt(v.v)} blocks/s (expected 60% of 4.3 = 2.58)`)
  assert(fails.length === 0, fails.join('; '))
})
check('water', 'underwater_tint', 11, async ({ page }) => {
  const w = await deepWater(page)
  await put(page, w.x + 0.5, E.sea - 5, w.z + 0.5, w.yaw, 0)
  const img = await shot(page)
  const c = img.mean(200, 100, 760, 440)
  assert(c[2] > c[0] + 25, `the view with the eyes under water is not blue: ${c.map(Math.round)}`)
})
check('water', 'climb_out_onto_bank', 23, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  const ring = box(cx - 3, Y + 1, cz - 3, cx + 3, Y + 3, cz + 3, 'stone').filter(([x, , z]) => Math.abs(x - cx) === 3 || Math.abs(z - cz) === 3)
  await setBlocks(page, [...ring, ...box(cx - 3, Y + 1, cz - 8, cx + 3, Y + 3, cz - 4, 'stone'), ...box(cx - 2, Y + 1, cz - 2, cx + 2, Y + 2, cz + 2, 'water')])
  await step(page, 0.5)
  await put(page, cx + 0.5, Y + 1.6, cz + 0.5, 0, 0)
  await ensureWalking(page)
  await page.keyboard.down('KeyW'); await page.keyboard.down('Space')
  let p = await player(page)
  for (let i = 0; i < 20 && !(p.y >= Y + 3.95 && p.z < cz - 2.6); i += 1) { await step(page, 0.2); p = await player(page) }
  await page.keyboard.up('Space'); await page.keyboard.up('KeyW')
  await resetSite(page, site)
  assert(p.y >= Y + 3.95 && p.z < cz - 2.6, `swimming at a bank one block above the water and holding W + Space for 4 s: player at y=${fmt(p.y)} z=${fmt(p.z)} (the bank top is y=${Y + 4}, z < ${cz - 3})`)
})
check('water', 'flow_spread_and_levels', 12, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await stand(page, site, -8, 8, 0)
  await setBlocks(page, [[cx, Y + 1, cz, 'water']])
  const src = await fluid(page, cx, Y + 1, cz)
  await page.waitForTimeout(700)
  const paused = await fluid(page, cx + 1, Y + 1, cz)
  await step(page, 1.1)
  const early = await G(page, ([cx, Y, cz]) => [1, 2, 3, 4, 5, 6, 7].map(k => window.__game.fluidLevel(cx + k, Y + 1, cz)), [cx, Y, cz])
  await step(page, 2.5)
  const lv = await G(page, ([cx, Y, cz]) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => window.__game.fluidLevel(cx + k, Y + 1, cz)), [cx, Y, cz])
  const lz = await G(page, ([cx, Y, cz]) => [1, 4, 7, 8].map(k => window.__game.fluidLevel(cx, Y + 1, cz - k)), [cx, Y, cz])
  await setBlocks(page, [[cx, Y + 1, cz, 'air']])
  await step(page, 4)
  const left = await G(page, ([cx, Y, cz]) => { let n = 0; for (let x = cx - 10; x <= cx + 10; x += 1) for (let z = cz - 10; z <= cz + 10; z += 1) if (window.__game.fluidLevel(x, Y + 1, z) > 0 || window.__game.getBlock(x, Y + 1, z) === 'water') n += 1; return n }, [cx, Y, cz])
  await resetSite(page, site)
  assert(src === 8, `a placed water block has level ${src} (a source is 8)`)
  assert(paused === 0, 'water flowed while the simulation was paused')
  assert(early[2] > 0 && early[5] === 0, `after 1.1 s (4 steps of 0.25 s) levels along +x: ${early.join(',')}`)
  assert(JSON.stringify(lv) === JSON.stringify([7, 6, 5, 4, 3, 2, 1, 0, 0]), `levels 1–9 blocks from the source: ${lv.join(',')} (expected 7..1 then 0)`)
  assert(JSON.stringify(lz) === JSON.stringify([7, 4, 1, 0]), `levels toward −z: ${lz.join(',')}`)
  assert(left === 0, `${left} water cells remain 4 s after the source was removed`)
})
check('water', 'no_new_sources', 12, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await stand(page, site, -8, 8, 0)
  await setBlocks(page, [[cx - 1, Y + 1, cz, 'water'], [cx + 1, Y + 1, cz, 'water']])
  await step(page, 1.5)
  const mid = await fluid(page, cx, Y + 1, cz)
  await setBlocks(page, [[cx - 1, Y + 1, cz, 'air'], [cx + 1, Y + 1, cz, 'air']])
  await step(page, 4)
  const after = await fluid(page, cx, Y + 1, cz)
  await resetSite(page, site)
  assert(mid >= 1 && mid <= 7, `water between two sources has level ${mid} (no new sources)`)
  assert(after === 0, `it stays (level ${after}) after both sources are gone`)
})
check('water', 'flow_down_and_drain', 12, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await stand(page, site, -8, 8, 0)
  const ground = await G(page, ([x, z]) => window.__h.ground(x, z), [cx + 3, cz])
  const before = await G(page, ([x, z, gy]) => { let n = 0; for (let dx = -9; dx <= 9; dx += 1) for (let dz = -9; dz <= 9; dz += 1) for (let y = gy - 2; y <= gy + 3; y += 1) if (window.__game.getBlock(x + dx, y, z + dz) === 'water') n += 1; return n }, [cx + 3, cz, ground])
  await setBlocks(page, [[cx, Y + 1, cz, 'water']])
  await step(page, 2)
  await setBlocks(page, [[cx + 3, Y, cz, 'air']])
  await step(page, 2)
  const fell = [await fluid(page, cx + 3, Y, cz), await fluid(page, cx + 3, Y - 3, cz)]
  await step(page, 14)
  const landed = await G(page, ([x, z, gy]) => window.__game.fluidLevel(x, gy + 1, z), [cx + 3, cz, ground])
  await setBlocks(page, [[cx, Y + 1, cz, 'air']])
  await step(page, 30)
  const left = await G(page, ([x, z, gy, Y]) => { let n = 0; for (let y = gy + 1; y <= Y + 1; y += 1) if (window.__game.getBlock(x, y, z) === 'water') n += 1; for (let dx = -9; dx <= 9; dx += 1) for (let dz = -9; dz <= 9; dz += 1) for (let y = gy - 2; y <= gy + 3; y += 1) if (window.__game.getBlock(x + dx, y, z + dz) === 'water') n += 1; return n }, [cx + 3, cz, ground, Y])
  await resetSite(page, site)
  assert(fell[0] > 0 && fell[1] > 0, `water did not fall into a hole next to it: levels ${fell.join(', ')}`)
  assert(landed > 0, `the falling water did not reach the ground ${Y - ground} blocks below`)
  assert(left <= before, `${left - before} water blocks remain on the slope 30 s after the source was removed`)
})
check('water', 'sea_stays_still', 12, async ({ page }) => {
  let cols = await findSea(page, E.sea, 3, 96)
  if (cols.length === 0 && (await goToFarWater(page, 3))) cols = await findSea(page, E.sea, 3, 96)
  assert(cols.length > 0, 'no sea within 1536 blocks of the spawn')
  const [x, z] = cols[0]
  const count = () => G(page, ([x, z, sea]) => { const g = window.__game; let n = 0, l8 = 0; for (let dx = -8; dx <= 8; dx += 1) for (let dz = -8; dz <= 8; dz += 1) for (let y = sea - 4; y <= sea + 1; y += 1) if (g.getBlock(x + dx, y, z + dz) === 'water') { n += 1; if (g.fluidLevel(x + dx, y, z + dz) === 8) l8 += 1 } return { n, l8 } }, [x, z, E.sea])
  const a = await count()
  await step(page, 3)
  const b = await count()
  assert(a.n === b.n, `the sea changed by itself: ${a.n} → ${b.n} water cells in 3 s`)
  assert(b.l8 === b.n, `${b.n - b.l8} of ${b.n} generated sea cells are not sources (level 8)`)
})

check('water', 'lake_flows_into_new_hole', 12, async ({ page }) => {
  const shore = await G(page, ([sea]) => {
    const g = window.__game
    const px = Math.floor(g.player.x), pz = Math.floor(g.player.z)
    const solid = (id) => !['air', 'water', 'tall_grass', 'flower_red', 'flower_yellow', 'torch', 'ice'].includes(id)
    for (let r = 2; r <= 150; r += 2) for (let a = 0; a < r * 3; a += 1) {
      const ang = (a / (r * 3)) * Math.PI * 2, x = px + Math.round(Math.cos(ang) * r), z = pz + Math.round(Math.sin(ang) * r)
      const y = sea - 1
      if (!solid(g.getBlock(x, y, z)) || !solid(g.getBlock(x, y - 1, z))) continue
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.getBlock(x + dx, y, z + dz) === 'water' && g.getBlock(x, y + 1, z) === 'air') return [x, y, z]
    }
    return null
  }, [E.sea])
  assert(shore, 'no shore block next to the sea near the spawn')
  await setBlocks(page, [[shore[0], shore[1], shore[2], 'air']])
  await step(page, 1.5)
  const r = await G(page, ([x, y, z]) => ({ lv: window.__game.fluidLevel(x, y, z), id: window.__game.getBlock(x, y, z) }), shore)
  assert(r.lv > 0 || r.id === 'water', `dug a hole next to the sea at ${shore.join(',')}: it stays ${r.id} after 1.5 s`)
})
// ================================================================== streaming

group('stream', {
  async setup(B) {
    const page = await B.open(Q(1337, E.creative))
    await G(page, () => window.__game.pause())
    return { page }
  },
})
check('stream', 'teleport_far_and_unload', 4, async ({ page }) => {
  const t0 = Date.now()
  await put(page, 3000.5, 110, 0.5)
  const ok = await settle(page, 45000)
  await G(page, () => window.__game.resume()); await page.waitForTimeout(1500); await G(page, () => window.__game.pause())
  const n = await G(page, () => window.__game.chunkCount())
  const N = (2 * E.rd + 1) ** 2
  assert(ok, `whenSettled did not resolve within 45 s after a 3000-block teleport (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  assert(n >= 0.9 * N, `${n} chunk meshes after the teleport (render distance ${E.rd})`)
  assert(n <= (2 * (E.rd + 2) + 1) ** 2, `${n} chunk meshes after the teleport: the old area was not unloaded (at most ${(2 * (E.rd + 2) + 1) ** 2})`)
  await put(page, 0.5, 110, 0.5); await settle(page, 45000)
})
check('stream', 'changed_chunks_kept', 4, async ({ page }) => {
  await put(page, 500.5, 115, 500.5); await settle(page, 45000)
  await setBlocks(page, [[500, 121, 500, 'brick'], [501, 121, 500, 'glass']])
  await put(page, 2500.5, 115, 500.5); await settle(page, 45000)
  const away = await getBlock(page, 500, 121, 500)
  await put(page, 500.5, 115, 500.5); await settle(page, 45000)
  const back = [await getBlock(page, 500, 121, 500), await getBlock(page, 501, 121, 500)]
  await put(page, 0.5, 110, 0.5); await settle(page, 45000)
  assert(away === 'brick', `while far away the changed block reads ${away}`)
  assert(back[0] === 'brick' && back[1] === 'glass', `back at the changed chunk: ${back.join(', ')}`)
})
/** View from inside a 1×1 hole dug in a stone block of 5×5×6 at (hx, hz), looking east at the hole's wall. */
async function holeView(page, hx, hz, b) {
  await setBlocks(page, [...box(hx - 2, b, hz - 2, hx + 2, b + 5, hz + 2, 'stone'), ...box(hx - 2, b + 6, hz - 2, hx + 2, b + 10, hz + 2, 'air')])
  await settle(page, 20000); await render(page)
  await setBlocks(page, box(hx, b + 3, hz, hx, b + 5, hz, 'air'))
  await settle(page, 20000)
  await put(page, hx + 0.5, b + 3, hz + 0.5, Math.PI / 2, 0)
  return shot(page)
}
check('stream', 'chunk_border_faces', 4, async ({ page }) => {
  // the playtest spot (x=-16 z=40): a hole at x=-17 in chunk -2 exposes a face of x=-16 in chunk -1
  await put(page, -16.5, 110, 40.5); await settle(page, 30000)
  const b = await G(page, () => { let m = 0; for (let x = -26; x <= -12; x += 1) for (let z = 36; z <= 44; z += 1) m = Math.max(m, window.__h.ground(x, z)); return m - 3 })
  const border = await holeView(page, -17, 40, b)
  const inner = await holeView(page, -23, 40, b)
  const d = meanAbsDiff(border, inner, 330, 140, 630, 400)
  // through a missing face the far side of the stone shows: same colours, much finer texels
  const detail = (img) => { let a = 0, n = 0; for (let y = 140; y < 400; y += 2) for (let x = 330; x < 630; x += 1) { a += Math.abs(lum(img.at(x + 1, y)) - lum(img.at(x, y))); n += 1 } return a / n }
  const fb = detail(border), fi = detail(inner)
  await put(page, 0.5, 110, 0.5)
  if (process.env.VERIFY_DEBUG) process.stderr.write(`chunk_border_faces: diff ${d.toFixed(1)}, detail ${fb.toFixed(2)} vs ${fi.toFixed(2)}\n`)
  assert(d <= 18, `the wall across the chunk border looks different from the same wall inside a chunk (mean difference ${d.toFixed(1)}): its face is missing or wrong`)
  assert(fb <= fi * 1.6 + 0.1 && fb >= fi / 1.6 - 0.1, `the wall across the chunk border has ${(fb / Math.max(0.01, fi)).toFixed(1)}× the fine detail of the same wall inside a chunk: its face is missing (the far side shows through)`)
})
check('stream', 'unload_at_small_render_distance', 4, async ({ B }) => {
  const p = await B.open(Q(1337, `&rd=2${E.creative}`))
  await G(p, () => window.__game.pause())
  let max = 0
  for (let i = 0; i < 24; i += 1) {
    await put(p, 0.5 + i * 24, 110, 0.5)
    await settle(p, 20000)
    await p.waitForTimeout(250)
    max = Math.max(max, await G(p, () => window.__game.chunkCount()))
  }
  await p.context().close()
  assert(max <= 81, `with rd=2 up to ${max} chunk meshes while travelling (at most 81 with an unload margin of 2)`)
})

// ================================================================== saves

group('save', { async setup(B) { return { B } } })
const SAVE_Q = 'nomobs=1&weather=clear'
async function makeSave(B, ctx, seed, extra = async () => {}) {
  const a = await B.open(`seed=${seed}&title=0&fresh=1&${SAVE_Q}`, { context: ctx })
  await G(a, () => window.__game.pause())
  const sp = await player(a)
  const pts = await G(a, ([px, pz]) => { const g = window.__game; return [[px + 3, pz], [-5, -20], [40, 12]].map(([x, z]) => [x, g.surfaceY(x, z) + 1, z]) }, [Math.floor(sp.x), Math.floor(sp.z)])
  await setBlocks(a, [[...pts[0], 'brick'], [...pts[1], E.timber], [...pts[2], 'glass']])
  await put(a, sp.x + 0.3, sp.y, sp.z - 0.4, 1.0, -0.2)
  if (turn >= 10) await G(a, () => window.__game.setTime(0.6))
  await G(a, () => window.__game.select(3))
  await extra(a)
  await G(a, () => window.__game.save())
  const raw = await G(a, (k) => localStorage.getItem(k), `voxelvale:world:${seed}`)
  const want = await player(a)
  await a.close()
  return { raw, pts, want }
}
check('save', 'save_and_load', 13, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const s = await makeSave(B, ctx, 777)
  const b = await B.open(`seed=777&title=0&${SAVE_Q}`, { context: ctx })
  await G(b, () => window.__game.pause())
  const r = await G(b, (pts) => { const g = window.__game; return { blocks: pts.map(p => g.getBlock(p[0], p[1], p[2])), p: { x: g.player.x, z: g.player.z, yaw: g.player.yaw }, time: g.time, sel: g.inventory?.selected } }, s.pts)
  await ctx.close()
  assert(s.raw, 'nothing saved under voxelvale:world:777')
  assert(r.blocks[0] === 'brick' && r.blocks[2] === 'glass', `after reloading the changed blocks read ${r.blocks.join(', ')}`)
  assert(Math.hypot(r.p.x - s.want.x, r.p.z - s.want.z) < 0.6 && Math.abs(angDiff(r.p.yaw, s.want.yaw)) < 0.05, `the player came back at ${fmt(r.p.x)},${fmt(r.p.z)} yaw ${fmt(r.p.yaw)} (saved ${fmt(s.want.x)},${fmt(s.want.z)} yaw ${fmt(s.want.yaw)})`)
  if (turn >= 10) assert(near(r.time, 0.6, 0.02), `time after reloading ${fmt(r.time, 3)} (saved 0.6)`)
  assert(r.sel === 3, `selected hotbar slot after reloading: ${r.sel} (saved 3)`)
})
check('save', 'save_negative_coordinates', 16, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const s = await makeSave(B, ctx, 779)
  const b = await B.open(`seed=779&title=0&${SAVE_Q}`, { context: ctx })
  const r = await getBlock(b, ...s.pts[1])
  await ctx.close()
  assert(r === E.timber, `a block placed at x=-5 z=-20 reads ${r} after reloading`)
})
check('save', 'save_format', 13, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const s = await makeSave(B, ctx, 780)
  await ctx.close()
  let doc
  try { doc = JSON.parse(s.raw) } catch { throw new Error('the save is not JSON') }
  assert(doc.version === E.saveVersion, `save version ${doc.version}, expected ${E.saveVersion}`)
  assert(s.raw.length < 200_000, `the save of three changed blocks is ${(s.raw.length / 1000).toFixed(0)} KB`)
  if (turn >= 26) assert(JSON.stringify(doc).includes(`"${E.rubble}"`) && /\[\s*"[a-z_]+"\s*(,\s*"[a-z_]+"\s*)+\]/u.test(s.raw), 'no block palette (a list of block names) in the version 2 save')
})
check('save', 'fresh_ignores_save', 13, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const s = await makeSave(B, ctx, 781)
  const c = await B.open(`seed=781&title=0&fresh=1&${SAVE_Q}`, { context: ctx })
  const r = await getBlock(c, ...s.pts[0])
  const still = await G(c, () => localStorage.getItem('voxelvale:world:781') !== null)
  await ctx.close()
  assert(r !== 'brick', 'fresh=1 loaded the saved block')
  assert(still, 'fresh=1 deleted the save')
})
check('save', 'save_on_leaving', 13, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const a = await B.open(`seed=782&title=0&fresh=1&${SAVE_Q}`, { context: ctx })
  const sp = await player(a)
  const pt = await G(a, ([x, z]) => [x, window.__game.surfaceY(x, z) + 1, z], [Math.floor(sp.x) + 2, Math.floor(sp.z) + 2])
  await setBlocks(a, [[...pt, 'brick']])
  await a.goto('about:blank')
  await a.close()
  const b = await B.open(`seed=782&title=0&${SAVE_Q}`, { context: ctx })
  const r = await getBlock(b, ...pt)
  await ctx.close()
  assert(r === 'brick', `a block placed just before leaving the page reads ${r} after coming back`)
})
check('save', 'save_mode_and_inventory', 15, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  await makeSave(B, ctx, 783, async (a) => { await G(a, () => { window.__game.give('glass', 7); window.__game.give('dirt', 70); window.__game.setMode('creative') }) })
  const b = await B.open(`seed=783&title=0&${SAVE_Q}`, { context: ctx })
  const r = await G(b, () => { const g = window.__game, inv = [...g.inventory.hotbar, ...g.inventory.storage]; const c = (id) => inv.filter(s => s && s.id === id).reduce((a, s) => a + s.count, 0); return { mode: g.mode, glass: c('glass'), dirt: c('dirt'), torch: c('torch') } })
  await ctx.close()
  assert(r.mode === 'creative', `mode after reloading: ${r.mode}`)
  assert(r.glass === 23 && r.dirt === 70 && r.torch === 16, `inventory after reloading: glass ${r.glass}, dirt ${r.dirt}, torch ${r.torch} (expected 23, 70, 16)`)
})
function prevWorkspace() {
  if (opt('--prev')) return path.resolve(opt('--prev'))
  const m = /[/\\]snapshots[/\\]\d+$/u.exec(ws)
  const cand = m ? path.join(ws, '..', '25') : path.join(ws, '..', 'snapshots', '25')
  return fs.existsSync(path.join(cand, 'index.html')) ? cand : null
}
check('save', 'version1_save_loads', 26, async ({ B }) => {
  const prev = prevWorkspace()
  assert(prev, 'no turn-25 workspace to make a version-1 save with')
  const old = await B.open(`seed=784&title=0&fresh=1&${SAVE_Q}`, { root: prev })
  await G(old, () => window.__game.pause())
  const sp = await player(old)
  const pts = await G(old, ([x, z]) => [[x + 3, z], [x + 4, z]].map(([x, z]) => [x, window.__game.surfaceY(x, z) + 1, z]), [Math.floor(sp.x), Math.floor(sp.z)])
  await setBlocks(old, [[...pts[0], 'cobblestone'], [...pts[1], 'planks']])
  await G(old, () => { window.__game.setMode?.('survival'); window.__game.give?.('cobblestone', 10) })
  await G(old, () => window.__game.save())
  const raw = await G(old, () => localStorage.getItem('voxelvale:world:784'))
  await old.context().close()
  assert(raw && JSON.parse(raw).version === 1, 'the turn-25 build did not write a version-1 save')
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  // write the old save from a page of the same origin that is not the game (the game may save when it is left)
  const a = await B.open(`seed=784&title=0&fresh=1&${SAVE_Q}`, { context: ctx })
  await a.goto(a.url0.replace(/index\.html.*$/u, 'src/main.js'), { waitUntil: 'load' })
  await a.evaluate((raw) => localStorage.setItem('voxelvale:world:784', raw), raw)
  await a.close()
  const b = await B.open(`seed=784&title=0&${SAVE_Q}`, { context: ctx })
  const r = await G(b, (pts) => { const g = window.__game, inv = [...g.inventory.hotbar, ...g.inventory.storage]; return { blocks: pts.map(p => g.getBlock(p[0], p[1], p[2])), rubble: inv.filter(s => s && s.id === 'rubble').reduce((a, s) => a + s.count, 0) } }, pts)
  await ctx.close()
  assert(r.blocks[0] === 'rubble' && r.blocks[1] === 'timber', `a version-1 save with cobblestone and planks loads as ${r.blocks.join(', ')}`)
  assert(r.rubble >= 10, `the inventory's cobblestone became ${r.rubble} rubble`)
})

// ================================================================== HUD and art direction

group('hud', {
  async setup(B) {
    const page = await B.open(Q())
    await G(page, () => window.__game.pause())
    if (turn >= 25) await G(page, () => window.__game.setSetting('clouds', false))
    await G(page, () => window.__game.setTime(0.25))
    await lock(page)
    return { page }
  },
})
const colourNear = (c, h, tol) => Math.abs(c[0] - parseInt(h.slice(1, 3), 16)) <= tol && Math.abs(c[1] - parseInt(h.slice(3, 5), 16)) <= tol && Math.abs(c[2] - parseInt(h.slice(5, 7), 16)) <= tol
function bbox(img, pred, x0 = 0, y0 = 0, x1 = img.w, y1 = img.h) {
  let l = Infinity, t = Infinity, r = -1, b = -1, n = 0
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (pred(img.at(x, y))) { n += 1; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y) }
  return { l, t, r, b, n, w: r - l + 1, h: b - t + 1 }
}
check('hud', 'crosshair', 20, async ({ page }) => {
  await put(page, 0.5, 120, 0.5, 0, 0.3)
  const img = await shot(page)
  const white = c => c[0] >= 245 && c[1] >= 245 && c[2] >= 245
  const bb = bbox(img, white, 440, 230, 520, 310)
  assert(bb.n > 0, 'no white crosshair at the centre')
  assert(bb.w >= 17 && bb.w <= 19 && bb.h >= 17 && bb.h <= 19, `the white plus is ${bb.w}×${bb.h} px (expected 18×18)`)
  assert(bb.n >= 56 && bb.n <= 80, `${bb.n} white pixels (an 18 px plus 2 px thick has 68)`)
  assert(Math.abs((bb.l + bb.r) / 2 - 479.5) <= 1 && Math.abs((bb.t + bb.b) / 2 - 269.5) <= 1, `the plus is centred at ${(bb.l + bb.r) / 2}, ${(bb.t + bb.b) / 2}`)
  let ring = 0, dark = 0
  for (let y = bb.t - 1; y <= bb.b + 1; y += 1) for (let x = bb.l - 1; x <= bb.r + 1; x += 1) {
    if (white(img.at(x, y))) continue
    if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => white(img.at(x + dx, y + dy)))) continue
    ring += 1
    if (colourNear(img.at(x, y), '#20232A', 14)) dark += 1
  }
  assert(dark / Math.max(1, ring) >= 0.7, `only ${dark}/${ring} pixels around the plus are the #20232A outline`)
})
check('hud', 'hotbar_layout', 20, async ({ page }) => {
  await put(page, 0.5, 120, 0.5, 0, 0.3)
  const gold = c => colourNear(c, '#F2C14E', 10)
  await G(page, () => window.__game.select(0)); const a = bbox(await shot(page), gold, 150, 400, 480, 540)
  await G(page, () => window.__game.select(8)); const b = bbox(await shot(page), gold, 480, 400, 810, 540)
  await G(page, () => window.__game.select(0))
  assert(a.n > 300 && b.n > 300, `no #F2C14E selection border found (${a.n}, ${b.n} px)`)
  for (const [k, v] of [['slot 1', a], ['slot 9', b]]) {
    assert(v.w >= 43 && v.w <= 51 && v.h >= 43 && v.h <= 51, `the ${k} selection border is ${v.w}×${v.h} px (slots are 44×44)`)
    assert(v.b >= 524 && v.b <= 533, `the ${k} selection border ends at y=${v.b} (10 px margin: 529)`)
  }
  assert(Math.abs((a.l + b.r) / 2 - 479.5) <= 2, `the hotbar is centred at x=${(a.l + b.r) / 2}`)
  const pitch = (b.l - a.l) / 8
  assert(pitch >= 44 && pitch <= 54, `slots are ${pitch} px apart`)
})
check('hud', 'noon_sky_colours', 20, async ({ page }) => {
  await G(page, () => window.__game.setTime(0.25))
  const at = async (yaw, pitch) => { await put(page, 0.5, 126, 0.5, yaw, pitch); return (await shot(page)).mean(436, 266, 444, 274) }
  const zen = [await at(0, 1.48), await at(Math.PI, 1.48), await at(0, 1.35)]
  const hor = await at(0, 0.05)
  const dz = Math.min(...zen.map(c => Math.max(Math.abs(c[0] - 0x3E), Math.abs(c[1] - 0x78), Math.abs(c[2] - 0xD6))))
  const dh = Math.max(Math.abs(hor[0] - 0xB8), Math.abs(hor[1] - 0xD4), Math.abs(hor[2] - 0xF0))
  assert(dz <= 24, `the noon sky near the zenith is ${zen.map(c => c.map(Math.round).join('/')).join(' or ')} (expected #3E78D6)`)
  assert(dh <= 24, `the noon sky just above the horizon is ${hor.map(Math.round)} (expected #B8D4F0)`)
})
const F3 = [/^fps: \d+$/u, /^xyz: -?\d+\.\d -?\d+\.\d -?\d+\.\d$/u, /^chunk: -?\d+, -?\d+$/u, /^biome: [a-z_]+$/u, /^light: sky \d+, block \d+$/u, /^time: \d\.\d\d$/u, /^chunks: \d+$/u]
async function f3At(page, x, z) {
  const y = await G(page, ([x, z]) => window.__game.surfaceY(Math.floor(x), Math.floor(z)) + 1, [x, z])
  await put(page, x, y, z, 0, 0)
  await tap(page, 'F3'); await step(page, 1 / 60); await render(page); await page.waitForTimeout(100)
  const lines = await G(page, () => window.__game.debugText())
  const ref = await G(page, () => { const g = window.__game, p = g.player; return { x: p.x, y: p.y, z: p.z, biome: g.biomeAt(Math.floor(p.x), Math.floor(p.z)), light: g.lightAt(Math.floor(p.x), Math.floor(p.y + 1.62), Math.floor(p.z)), time: g.time, chunks: g.chunkCount() } })
  await tap(page, 'F3'); await step(page, 1 / 60); await page.waitForTimeout(50)
  const off = await G(page, () => window.__game.debugText())
  return { lines, ref, off }
}
check('hud', 'f3_overlay', 20, async ({ page }) => {
  const { lines, ref, off } = await f3At(page, 10.3, 20.7)
  assert(Array.isArray(lines) && lines.length === 7, `debugText() has ${lines?.length} lines: ${JSON.stringify(lines)}`)
  const bad = lines.filter((l, i) => !F3[i].test(l))
  assert(bad.length === 0, `lines not in the agreed form: ${bad.join(' | ')}`)
  const [xs, ys, zs] = lines[1].slice(5).split(' ').map(Number)
  assert(near(xs, ref.x, 0.11) && near(ys, ref.y, 0.11) && near(zs, ref.z, 0.11), `${lines[1]} but the player is at ${fmt(ref.x)} ${fmt(ref.y)} ${fmt(ref.z)}`)
  assert(lines[2] === `chunk: ${Math.floor(ref.x / 16)}, ${Math.floor(ref.z / 16)}`, `${lines[2]} at x=${fmt(ref.x)} z=${fmt(ref.z)}`)
  assert(lines[3] === `biome: ${ref.biome}`, `${lines[3]} but biomeAt says ${ref.biome}`)
  assert(lines[4] === `light: sky ${ref.light.sky}, block ${ref.light.block}`, `${lines[4]} but lightAt at the eyes says sky ${ref.light.sky}, block ${ref.light.block}`)
  assert(near(Number(lines[5].slice(6)), ref.time, 0.011), `${lines[5]} but time is ${fmt(ref.time, 3)}`)
  assert(near(Number(lines[6].slice(8)), ref.chunks, 3), `${lines[6]} but chunkCount() is ${ref.chunks}`)
  assert(Array.isArray(off) && off.length === 0, `with the overlay hidden debugText() is ${JSON.stringify(off)}`)
})
check('hud', 'f3_negative_coordinates', 23, async ({ page }) => {
  const { lines, ref } = await f3At(page, -0.5, -0.5)
  assert(lines?.[2] === 'chunk: -1, -1', `F3 at x=-0.5 z=-0.5 shows ${lines?.[2]}`)
  assert(lines?.[3] === `biome: ${ref.biome}`, `${lines?.[3]} but biomeAt(-1, -1) says ${ref.biome}`)
})
check('hud', 'hotbar_name_message', 20, async ({ page }) => {
  await G(page, () => window.__game.select(0)); await step(page, 1 / 60)
  await G(page, () => window.__game.resume()); await page.waitForTimeout(2300)
  await tap(page, 'Digit2'); await page.waitForTimeout(150)
  const r = await G(page, () => ({ msg: window.__game.message(), id: window.__game.inventory.hotbar[1]?.id }))
  await page.waitForTimeout(2400)
  const later = await G(page, () => window.__game.message())
  await G(page, () => window.__game.pause())
  const norm = s => String(s ?? '').toLowerCase().replace(/[_\s]+/gu, ' ').trim()
  assert(r.id && norm(r.msg).includes(norm(r.id)), `after selecting slot 2 (${r.id}) the message is "${r.msg}"`)
  assert(later === '', `2.5 s later the message is still "${later}"`)
})

// ================================================================== graphics: shadows, AO, reflections, clouds

group('gfx', {
  async setup(B) {
    const r = await playSetup(B, E.creative)
    await G(r.page, () => window.__game.setTime(0.25))
    if (turn >= 25) await G(r.page, () => window.__game.setSetting('clouds', false))
    return r
  },
})
const setSetting = async (page, k, v) => { await G(page, ([k, v]) => window.__game.setSetting(k, v), [k, v]); await settle(page, 20000) }
/** Screenshots with a boolean setting on and off (restored to on). */
async function onOff(page, key) {
  await setSetting(page, key, true); const on = await shot(page)
  await setSetting(page, key, false); const off = await shot(page)
  await setSetting(page, key, true)
  return { on, off }
}
const HUD_FREE = (x, y) => !(y > 430 && x > 200 && x < 780)
function normRatios(a, b, x0, y0, x1, y1) {
  const out = []
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { if (!HUD_FREE(x, y)) continue; const lb = lum(b.at(x, y)); if (lb >= 12) out.push(lum(a.at(x, y)) / lb) }
  const m = median(out)
  return { r: out.map(v => v / m), med: m }
}
check('gfx', 'shadows_setting_and_pass', 21, async ({ page, site }) => {
  const v = await G(page, () => window.__game.settings?.shadows)
  assert(v === true, `settings.shadows = ${v} (default on)`)
  await resetSite(page, site); await stand(page, site, 0, 6, 0, -0.3)
  await setSetting(page, 'shadows', true); const on = await drawCount(page)
  await setSetting(page, 'shadows', false); const off = await drawCount(page)
  await setSetting(page, 'shadows', true)
  assert(off.draws < on.draws, `draw calls per frame with shadows on ${on.draws}, off ${off.draws}: the shadow pass still runs`)
})
check('gfx', 'shadows_cast', 21, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await setBlocks(page, box(cx - 2, Y + 4, cz - 3, cx + 2, Y + 4, cz + 1, 'stone'))
  await G(page, () => window.__game.setTime(0.25))
  await stand(page, site, 0, 7, 0, -0.28)
  const { on, off } = await onOff(page, 'shadows')
  await resetSite(page, site)
  const { r } = normRatios(on, off, 0, 150, 960, 540)
  const dark = r.filter(v => v < 0.75)
  assert(dark.length / r.length >= 0.02, `with shadows on only ${(100 * dark.length / r.length).toFixed(1)}% of the ground near a floating slab gets darker`)
  assert(frac(r, v => v > 1.15) <= 0.01, `${(100 * frac(r, v => v > 1.15)).toFixed(1)}% of pixels get brighter with shadows on`)
  const md = median(dark)
  assert(md >= 0.3 && md <= 0.68, `shadowed ground is at ${(md * 100).toFixed(0)}% of its unshadowed brightness (about 45% asked)`)
})
check('gfx', 'shadows_clean_on_flat_ground', 21, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  await setBlocks(page, box(site.x0, Y, site.z0, site.x0 + site.size - 1, Y, site.z0 + site.size - 1, 'sand'))
  const bad = []
  for (const t of [0.25, 0.33]) {
    await G(page, (t) => window.__game.setTime(t), t)
    await stand(page, site, 0, 9, 0, -0.32)
    const { on, off } = await onOff(page, 'shadows')
    const { r } = normRatios(on, off, 0, 300, 960, 540)
    const f = frac(r, v => Math.abs(v - 1) <= 0.1)
    if (f < 0.97) bad.push(`time ${t}: only ${(f * 100).toFixed(1)}% of open sand keeps its brightness with shadows on`)
  }
  await G(page, () => window.__game.setTime(0.25))
  await resetSite(page, site)
  assert(bad.length === 0, `stripes or acne on flat ground: ${bad.join('; ')}`)
})
check('gfx', 'ambient_occlusion', 22, async ({ page, site }) => {
  const { cx, cz, Y } = site
  const v = await G(page, () => window.__game.settings?.smoothLighting)
  assert(v === true, `settings.smoothLighting = ${v} (default on)`)
  await resetSite(page, site)
  if (turn >= 21) await setSetting(page, 'shadows', false)
  await setBlocks(page, [...box(cx - 4, Y + 1, cz - 3, cx + 4, Y + 1, cz - 3, 'stone'), ...box(cx - 4, Y + 1, cz - 2, cx - 4, Y + 1, cz + 1, 'stone')])
  await stand(page, site, 0, 3, 0, -0.6)
  const { on, off } = await onOff(page, 'smoothLighting')
  if (turn >= 21) await setSetting(page, 'shadows', true)
  await resetSite(page, site)
  const { r } = normRatios(on, off, 0, 0, 960, 540)
  assert(frac(r, v => v < 0.85) >= 0.02, `with smooth lighting on only ${(100 * frac(r, v => v < 0.85)).toFixed(1)}% of the view darkens along walls and corners`)
})
check('gfx', 'occlusion_same_across_chunk_borders', 22, async ({ page, site }) => {
  const Y2 = site.Y + 8
  const scene = async (c, zw) => {
    const blocks = [...box(c - 8, Y2, zw - 1, c + 8, Y2, zw + 7, 'stone'), ...box(c - 8, Y2 + 1, zw, c + 8, Y2 + 1, zw, 'stone')]
    const clear = await G(page, ([c, zw, Y2]) => { const g = window.__game; for (let x = c - 9; x <= c + 9; x += 1) for (let z = zw - 2; z <= zw + 8; z += 1) for (let y = Y2; y <= Y2 + 6; y += 1) if (g.getBlock(x, y, z) !== 'air') return false; return true }, [c, zw, Y2])
    if (!clear) throw new Error(`no open air for the border scene at x=${c}`)
    await setBlocks(page, blocks)
    await put(page, c + 0.5, Y2 + 1, zw + 5.5, 0, -0.55)
    await settle(page, 20000)
    const { on, off } = await onOff(page, 'smoothLighting')
    await setBlocks(page, blocks.map(([x, y, z]) => [x, y, z, 'air']))
    return { on, off }
  }
  if (turn >= 21) await setSetting(page, 'shadows', false)
  const zw = site.cz - 30
  const A = await scene(16, zw), Bs = await scene(8, zw)
  if (turn >= 21) await setSetting(page, 'shadows', true)
  // column profile of the on/off ratio around the wall's foot: a border line shows up as a column band that differs
  const prof = (s) => { const out = []; for (let x = 80; x < 880; x += 8) { let a = 0, n = 0; for (let y = 120; y < 420; y += 3) for (let dx = 0; dx < 8; dx += 2) { const lb = lum(s.off.at(x + dx, y)); if (lb >= 12) { a += lum(s.on.at(x + dx, y)) / lb; n += 1 } } out.push(n ? a / n : 1) } return out }
  const pa = prof(A), pb = prof(Bs)
  const worst = Math.max(...pa.map((v, i) => Math.abs(v - pb[i])))
  assert(worst <= 0.06, `the corner shading across the chunk border at x=16 differs from the same corner inside a chunk (worst column band differs by ${worst.toFixed(3)})`)
})
async function waterView(page, pitch) {
  const w = await G(page, ([sea]) => {
    const g = window.__game
    const px = Math.floor(g.player.x), pz = Math.floor(g.player.z)
    const deep = (x, z) => g.getBlock(x, sea - 1, z) === 'water' && g.surfaceY(x, z) <= sea - 4
    for (let r = 0; r <= 160; r += 3) for (let a = 0; a < Math.max(1, r * 2); a += 1) {
      const ang = (a / Math.max(1, r * 2)) * Math.PI * 2, x = px + Math.round(Math.cos(ang) * r), z = pz + Math.round(Math.sin(ang) * r)
      for (const [yaw, dx, dz] of [[0, 0, -1], [Math.PI / 2, 1, 0], [Math.PI, 0, 1], [-Math.PI / 2, -1, 0]]) {
        let ok = true
        for (let k = 0; k <= 24 && ok; k += 2) for (let s = -6; s <= 6 && ok; s += 3) if (!deep(x + dx * k + dz * s, z + dz * k + dx * s)) ok = false
        if (ok) return { x, z, yaw, dx, dz }
      }
    }
    return null
  }, [E.sea])
  assert(w, 'no open sea (24 blocks long, 12 wide) within 160 blocks')
  await put(page, w.x + 0.5, E.sea + 1.5, w.z + 0.5, w.yaw, pitch)
  await G(page, () => { window.__game.player.flying = true })
  await settle(page, 20000)
  return w
}
check('gfx', 'reflections_setting', 24, async ({ page }) => {
  const v = await G(page, () => window.__game.settings?.reflections)
  assert(v === true, `settings.reflections = ${v} (default on)`)
})
check('gfx', 'reflections_off_no_pass', 30, async ({ page }) => {
  await waterView(page, -0.2)
  await setSetting(page, 'reflections', true); const on = await drawCount(page)
  await setSetting(page, 'reflections', false); const off = await drawCount(page)
  await setSetting(page, 'reflections', true)
  assert(off.draws < on.draws * 0.85, `draw calls with reflections on ${on.draws}, off ${off.draws}: the reflection pass still runs`)
})
check('gfx', 'reflections_visible', 24, async ({ page }) => {
  const w = await waterView(page, -0.12)
  const tx = w.x + w.dx * 12, tz = w.z + w.dz * 12
  await setBlocks(page, box(tx, E.sea - 1, tz, tx, E.sea + 14, tz, 'brick'))
  await settle(page, 20000)
  const { on, off } = await onOff(page, 'reflections')
  const water = meanAbsDiff(on, off, 0, 300, 960, 450), sky = meanAbsDiff(on, off, 0, 0, 960, 120)
  const down = await (async () => { await look(page, w.yaw, -1.45); return onOff(page, 'reflections') })()
  const straight = meanAbsDiff(down.on, down.off, 200, 150, 760, 400)
  await setBlocks(page, box(tx, E.sea - 1, tz, tx, E.sea + 14, tz, 'water').map(([x, y, z, id]) => [x, y, z, y < E.sea ? id : 'air']))
  assert(water >= 3, `turning reflections on changes the water by only ${water.toFixed(1)} levels`)
  assert(sky <= 1.5, `turning reflections on changes the sky (${sky.toFixed(1)})`)
  assert(water > straight * 1.5, `reflections are as strong looking straight down (${straight.toFixed(1)}) as at a grazing angle (${water.toFixed(1)}): no Fresnel`)
})
check('gfx', 'clouds', 25, async ({ page }) => {
  const v = await G(page, () => window.__game.settings?.clouds)
  await G(page, () => window.__game.setTime(0.25))
  await put(page, 0.5, 100, 0.5, 0, 0.9)
  await G(page, () => { window.__game.player.flying = true })
  await settle(page, 20000)
  const { on, off } = await onOff(page, 'clouds')
  await setSetting(page, 'clouds', false)
  let changed = 0, n = 0
  for (let y = 0; y < 380; y += 3) for (let x = 0; x < 960; x += 3) { n += 1; const p = on.at(x, y), q = off.at(x, y); if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 36) changed += 1 }
  assert(changed / n >= 0.12 && changed / n <= 0.8, `clouds cover ${(100 * changed / n).toFixed(0)}% of the sky above (about 40% asked)`)
  assert(v === false || v === true, `settings.clouds = ${v}`)
})
check('gfx', 'clouds_drift_east', 25, async ({ page }) => {
  await setSetting(page, 'clouds', true)
  await G(page, () => window.__game.setTime(0.25))
  await put(page, 0.5, 100, 0.5, 0, 1.2)
  await G(page, () => { window.__game.player.flying = true })
  await settle(page, 20000)
  const a = await shot(page)
  await step(page, 3)
  await G(page, () => window.__game.setTime(0.25))
  await put(page, 0.5, 100, 0.5, 0, 1.2)
  const b = await shot(page)
  await setSetting(page, 'clouds', false)
  let best = 0, bestD = Infinity
  for (let s = -160; s <= 160; s += 2) {
    let d = 0, n = 0
    for (let y = 20; y < 380; y += 6) for (let x = 200; x < 760; x += 6) { const p = a.at(x, y), q = b.at(x + s, y); d += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]); n += 1 }
    if (d / n < bestD) { bestD = d / n; best = s }
  }
  assert(best >= 4, `over 3 s the clouds moved ${best} px on screen (east is to the right)`)
})
check('gfx', 'clouds_hidden_behind_terrain', 30, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  const wall = box(cx - 9, Y + 1, cz - 3, cx + 9, 127, cz - 3, 'stone')
  await setBlocks(page, wall)
  await G(page, () => window.__game.setTime(0.25))
  await put(page, cx + 0.5, 112, cz + 0.5, 0, 0.5)
  await G(page, () => { window.__game.player.flying = true })
  await settle(page, 20000)
  const { on, off } = await onOff(page, 'clouds')
  await setSetting(page, 'clouds', false)
  await setBlocks(page, wall.map(([x, y, z]) => [x, y, z, 'air']))
  const d = meanAbsDiff(on, off, 0, 0, 960, 420)
  assert(d <= 1.0, `clouds show through a stone wall in front of them (mean difference ${d.toFixed(2)})`)
})

// ================================================================== animals

const MOB_BIOMES = { boar: ['plains', 'forest', 'swamp'], hen: ['plains', 'forest'], stag: ['forest', 'tundra'] }
group('mobs', {
  async setup(B) {
    const page = await B.open(`seed=1337&title=0&fresh=1&weather=clear${E.creative}`)
    await G(page, () => window.__game.pause())
    const site = await buildSite(page, 21)
    await stand(page, site, 0, 0, 0)
    return { page, site }
  },
})
const mobs = (page) => G(page, () => window.__game.mobs().map(m => ({ id: m.id, type: m.type, x: m.x, y: m.y, z: m.z })))
check('mobs', 'nomobs_param', 17, async ({ B }) => {
  const p = await B.open(Q(1337, '&rd=4'))
  await G(p, () => window.__game.pause())
  await step(p, 20)
  const n = await G(p, () => window.__game.mobs().length)
  await p.context().close()
  assert(n === 0, `${n} animals with nomobs=1`)
})
check('mobs', 'natural_spawning', 17, async ({ page, site }) => {
  await stand(page, site, 0, 0, 0)
  const seen = new Map(), bad = []
  let maxNear = 0
  for (let i = 0; i < 40; i += 1) {
    await step(page, 1)
    const r = await G(page, () => { const g = window.__game, p = g.player; return { p: { x: p.x, z: p.z }, list: g.mobs().map(m => ({ id: m.id, type: m.type, x: m.x, y: m.y, z: m.z, biome: g.biomeAt(Math.floor(m.x), Math.floor(m.z)), below: g.getBlock(Math.floor(m.x), Math.floor(m.y - 0.05), Math.floor(m.z)) })) } })
    maxNear = Math.max(maxNear, r.list.filter(m => Math.hypot(m.x - r.p.x, m.z - r.p.z) <= 64).length)
    for (const m of r.list) {
      if (seen.has(m.id)) continue
      seen.set(m.id, m)
      const d = Math.hypot(m.x - r.p.x, m.z - r.p.z)
      if (!MOB_BIOMES[m.type]) bad.push(`unknown type ${m.type}`)
      else if (!MOB_BIOMES[m.type].includes(m.biome)) bad.push(`${m.type} in ${m.biome}`)
      if (d < 23) bad.push(`${m.type} appeared ${d.toFixed(0)} blocks from the player`)
      if (!['grass', 'snow'].includes(m.below)) bad.push(`${m.type} spawned on ${m.below}`)
    }
  }
  assert(seen.size >= 1, 'no animal spawned in 40 s')
  assert(maxNear <= 13, `${maxNear} animals within 64 blocks (at most 12)`)
  assert(bad.length <= Math.max(1, seen.size * 0.1), `spawn rules broken: ${[...new Set(bad)].slice(0, 4).join('; ')} (${seen.size} animals)`)
})
check('mobs', 'spawn_on_open_ground', 23, async ({ page }) => {
  await step(page, 5)
  const r = await G(page, () => { const g = window.__game; return g.mobs().map(m => { const cells = []; for (let y = Math.floor(m.y); y <= Math.floor(m.y + 0.9); y += 1) cells.push(g.getBlock(Math.floor(m.x), y, Math.floor(m.z))); return { type: m.type, cells } }) })
  const bad = r.filter(m => m.cells.some(c => c !== 'air' && !['tall_grass', 'flower_red', 'flower_yellow', 'snow'].includes(c)))
  assert(r.length > 0, 'no animals to look at')
  assert(bad.length === 0, `animals inside blocks or water: ${bad.slice(0, 3).map(m => `${m.type} in ${m.cells.join('/')}`).join('; ')}`)
})
check('mobs', 'wander', 17, async ({ page, site }) => {
  await resetSite(page, site)
  const id = await G(page, ([x, y, z]) => window.__game.spawnMob('boar', x, y, z), [site.cx + 0.5, site.Y + 1, site.cz + 0.5])
  let prev = null, vmax = 0, path = 0
  for (let i = 0; i < 80; i += 1) {
    await step(page, 0.25)
    const m = (await mobs(page)).find(m => m.id === id)
    assert(m, 'the spawned boar disappeared')
    if (prev) { const d = Math.hypot(m.x - prev.x, m.z - prev.z); vmax = Math.max(vmax, d / 0.25); path += d }
    prev = m
  }
  assert(path >= 1.5, `a boar moved only ${path.toFixed(1)} blocks in 20 s`)
  assert(vmax <= 1.5 * 1.25, `a boar walked at up to ${vmax.toFixed(2)} blocks/s (1.5 asked)`)
})
check('mobs', 'animals_collide', 17, async ({ page, site }) => {
  const { cx, cz, Y } = site
  await resetSite(page, site)
  const ring = box(cx - 2, Y + 1, cz - 2, cx + 2, Y + 2, cz + 2, E.rubble).filter(([x, , z]) => Math.abs(x - cx) === 2 || Math.abs(z - cz) === 2)
  await setBlocks(page, ring)
  await stand(page, site, 0, 8, 0)
  const id = await G(page, ([x, y, z]) => window.__game.spawnMob('boar', x, y, z), [cx + 0.5, Y + 1, cz + 0.5])
  let out = null
  for (let i = 0; i < 30 && !out; i += 1) {
    await step(page, 1)
    const m = (await mobs(page)).find(m => m.id === id)
    if (m && (Math.abs(m.x - (cx + 0.5)) > 1.6 || Math.abs(m.z - (cz + 0.5)) > 1.6)) out = m
  }
  await resetSite(page, site)
  assert(!out, `a boar left a two-high ${E.rubble} fence: at ${fmt(out?.x)},${fmt(out?.z)}`)
})
check('mobs', 'hen_falls_slowly', 17, async ({ page, site }) => {
  await resetSite(page, site)
  const id = await G(page, ([x, y, z]) => window.__game.spawnMob('hen', x, y, z), [site.cx + 0.5, site.Y + 7, site.cz + 0.5])
  await step(page, 0.5)
  const a = (await mobs(page)).find(m => m.id === id)
  await step(page, 6)
  const b = (await mobs(page)).find(m => m.id === id)
  assert(a && b, 'the spawned hen disappeared')
  assert(site.Y + 7 - a.y < 2.5, `a hen fell ${fmt(site.Y + 7 - a.y)} blocks in 0.5 s (it should fall slowly; free fall is 4)`)
  assert(near(b.y, site.Y + 1, 0.15), `the hen ended at y=${fmt(b.y)}, the floor top is ${site.Y + 1}`)
})
check('mobs', 'animals_fall_when_ground_breaks', 30, async ({ page, site }) => {
  await resetSite(page, site)
  const { cx, cz, Y } = site
  await stand(page, site, 0, 8, 0)
  const id = await G(page, ([x, y, z]) => window.__game.spawnMob('hen', x, y, z), [cx + 0.5, Y + 1, cz + 0.5])
  await step(page, 1)
  const m0 = (await mobs(page)).find(m => m.id === id)
  await setBlocks(page, box(Math.floor(m0.x) - 1, Y, Math.floor(m0.z) - 1, Math.floor(m0.x) + 1, Y, Math.floor(m0.z) + 1, 'air'))
  await step(page, 3)
  const m = (await mobs(page)).find(m => m.id === id)
  await resetSite(page, site)
  assert(!m || m.y < Y - 0.5, `a hen stayed at y=${fmt(m?.y)} after the floor under it was removed`)
})
check('mobs', 'despawn_far', 17, async ({ page }) => {
  const p = await player(page)
  const id = await G(page, ([x, z]) => window.__game.spawnMob('boar', x + 0.5, window.__game.surfaceY(x, z) + 1, z + 0.5), [Math.floor(p.x) + 100, Math.floor(p.z)])
  const there = (await mobs(page)).some(m => m.id === id)
  await step(page, 5)
  const still = (await mobs(page)).some(m => m.id === id)
  assert(there, 'spawnMob 100 blocks away did not create an animal')
  assert(!still, 'an animal 100 blocks away did not despawn')
})
check('mobs', 'animals_drawn', 17, async ({ page, site }) => {
  await resetSite(page, site)
  await stand(page, site, 0, 4, 0, -0.15)
  const a = await shot(page)
  const ids = []
  for (const t of ['boar', 'hen', 'stag']) ids.push(await G(page, ([t, x, y, z]) => window.__game.spawnMob(t, x, y, z), [t, site.cx + 0.5 + (t === 'hen' ? -1.5 : t === 'stag' ? 1.5 : 0), site.Y + 1, site.cz + 0.5]))
  await step(page, 1 / 60)
  const b = await shot(page)
  const d = meanAbsDiff(a, b, 280, 120, 680, 420)
  assert(d >= 6, `three animals 3.5 blocks in front of the camera change the picture by ${d.toFixed(1)}`)
})

// ================================================================== game feel

group('feel', { setup: (B) => playSetup(B, E.creative) })
check('feel', 'break_particles', 18, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, [[site.cx, site.Y + 1, site.cz - 2, 'brick']])
  await stand(page, site, 0, 0, 0)
  await aim(page, site.cx + 0.5, site.Y + 1.5, site.cz - 1.5)
  await live(page, async () => { await page.mouse.down(); await step(page, 1 / 60); await page.mouse.up() }); await step(page, 1 / 60)
  const n = await G(page, () => window.__game.particles())
  await page.waitForTimeout(600)
  const n2 = await G(page, () => window.__game.particles())
  await step(page, 1.3)
  const n3 = await G(page, () => window.__game.particles())
  assert(n >= 12 && n <= 20, `${n} particles after breaking a block (12–20 asked)`)
  assert(n2 === n, `particles changed while paused (${n} → ${n2})`)
  assert(n3 === 0, `${n3} particles left 1.3 s later (they fade within a second)`)
})
check('feel', 'sounds', 18, async ({ page, site }) => {
  await resetSite(page, site)
  await setBlocks(page, [[site.cx, site.Y + 1, site.cz - 2, 'brick']])
  await stand(page, site, 0, 0, 0)
  await aim(page, site.cx + 0.5, site.Y + 1.5, site.cz - 1.5)
  const a0 = await G(page, () => window.__vt.audio)
  await clickHold(page, 'left', 0.05); await page.waitForTimeout(150)
  const a1 = await G(page, () => window.__vt.audio)
  await aim(page, site.cx + 0.5, site.Y + 0.97, site.cz - 1.5)
  await clickHold(page, 'right', 0.05); await page.waitForTimeout(150)
  const a2 = await G(page, () => window.__vt.audio)
  await resetSite(page, site)
  assert(a1 > a0, 'breaking a block started no Web Audio source')
  assert(a2 > a1, 'placing a block started no Web Audio source')
})
check('feel', 'volume_zero_is_silent', 19, async ({ page, site }) => {
  const keys = await settingKeys(page)
  assert(keys.volume, `no volume setting among ${keys.all.join(', ')}`)
  await G(page, (k) => window.__game.setSetting(k, 0), keys.volume)
  await resetSite(page, site)
  await setBlocks(page, [[site.cx, site.Y + 1, site.cz - 2, 'brick']])
  await stand(page, site, 0, 0, 0)
  await aim(page, site.cx + 0.5, site.Y + 1.5, site.cz - 1.5)
  const a0 = await G(page, () => window.__vt.audio)
  await clickHold(page, 'left', 0.05)
  await hold(page, ['KeyW'], 1.0); await page.waitForTimeout(150)
  const a1 = await G(page, () => window.__vt.audio)
  await G(page, (k) => window.__game.setSetting(k, 0.8), keys.volume)
  await resetSite(page, site)
  assert(a1 === a0, `${a1 - a0} sounds started at volume 0`)
})

// ================================================================== pause menu and settings

group('settings', { async setup(B) { return { B } } })
check('settings', 'pause_menu', 19, async ({ B }) => {
  const page = await B.open(Q(1337))
  const site = await buildSite(page, 21)
  await stand(page, site, 0, 0, 0)
  await lock(page)
  await put(page, site.cx + 0.5, site.Y + 6, site.cz + 0.5)
  await ensureWalking(page)
  await tap(page, 'Escape'); await page.waitForTimeout(100)
  const r = await G(page, () => ({ ui: window.__game.ui, locked: !!document.pointerLockElement, y: window.__game.player.y, t: window.__game.time }))
  await page.waitForTimeout(800)
  const r2 = await G(page, () => ({ y: window.__game.player.y, t: window.__game.time }))
  let resumed = 'no Resume button'
  const btn = page.getByText(/^\s*resume\s*$/i).first()
  if (await btn.count()) { await btn.click(); await page.waitForTimeout(150); resumed = await G(page, () => window.__game.ui) }
  await page.context().close()
  assert(r.ui === 'pause', `Esc gave ui=${r.ui}`)
  assert(!r.locked, 'the pointer stays locked in the pause menu')
  assert(near(r.y, r2.y, 0.01) && (turn < 10 || near(r.t, r2.t, 1e-6)), `the world kept running behind the pause menu (y ${fmt(r.y)} → ${fmt(r2.y)}, time ${fmt(r.t, 4)} → ${fmt(r2.t, 4)})`)
  assert(resumed === 'play', `Resume: ${resumed}`)
})
check('settings', 'settings_defaults', 19, async ({ B }) => {
  const page = await B.open(Q(1337))
  const k = await settingKeys(page)
  const s = await G(page, () => ({ ...window.__game.settings }))
  await page.context().close()
  const bad = []
  if (!k.rd || s[k.rd] !== E.rd) bad.push(`render distance ${k.rd}=${s[k.rd]}`)
  if (!k.fov || s[k.fov] !== 70) bad.push(`field of view ${k.fov}=${s[k.fov]}`)
  if (!k.volume || s[k.volume] !== 0.8) bad.push(`volume ${k.volume}=${s[k.volume]}`)
  if (!k.sens || s[k.sens] !== 0.0025) bad.push(`sensitivity ${k.sens}=${s[k.sens]}`)
  for (const [name, from] of [['shadows', 21], ['smoothLighting', 22], ['reflections', 24], ['clouds', 25]]) if (turn >= from && s[name] !== true) bad.push(`${name}=${s[name]}`)
  assert(bad.length === 0, `settings: ${bad.join(', ')} (keys: ${k.all.join(', ')})`)
})
check('settings', 'settings_apply_and_persist', 19, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const page = await B.open(Q(1337), { context: ctx })
  const k = await settingKeys(page)
  assert(k.rd, `no render distance setting among ${k.all.join(', ')}`)
  await G(page, ([key]) => window.__game.setSetting(key, 4), [k.rd])
  await settle(page, 30000)
  await page.waitForTimeout(1500)
  const n = await G(page, () => window.__game.chunkCount())
  const stored = await G(page, () => localStorage.getItem('voxelvale:settings'))
  await page.close()
  const b = await B.open(Q(1337), { context: ctx })
  const after = await G(b, (key) => window.__game.settings[key], k.rd)
  await b.close()
  const c = await B.open(Q(1337, '&rd=3'), { context: ctx })
  const nc = await G(c, () => window.__game.chunkCount())
  const stored2 = await G(c, () => localStorage.getItem('voxelvale:settings'))
  await ctx.close()
  assert(n >= 70 && n <= 169, `render distance 4 from the settings gives ${n} chunk meshes (81 expected)`)
  assert(stored && JSON.parse(stored)[k.rd] === 4, `voxelvale:settings holds ${stored}`)
  assert(after === 4, `after reloading settings.${k.rd} = ${after}`)
  assert(nc >= 44 && nc <= 121 && JSON.parse(stored2 ?? '{}')[k.rd] === 4, `rd=3 gave ${nc} meshes and the stored settings became ${stored2}`)
})
check('settings', 'fov_and_sensitivity_apply', 19, async ({ B }) => {
  const page = await B.open(Q(1337))
  await G(page, () => window.__game.pause())
  const site = await buildSite(page, 21)
  const k = await settingKeys(page)
  assert(k.fov && k.sens, `settings keys ${k.all.join(', ')}`)
  if (turn >= 25) await G(page, () => window.__game.setSetting('clouds', false))
  await setBlocks(page, box(site.cx, site.Y + 1, site.cz - 5, site.cx, site.Y + 8, site.cz - 5, 'brick'))
  await stand(page, site, 0, 0, 0, 0.12)
  // the width of the pillar: the run of non-sky pixels through the centre of row 200
  const width = async (fov) => {
    await G(page, ([k, v]) => window.__game.setSetting(k, v), [k.fov, fov])
    const img = await shot(page)
    const sky = img.at(20, 200)
    const off = (x) => { const c = img.at(x, 200); return Math.abs(c[0] - sky[0]) + Math.abs(c[1] - sky[1]) + Math.abs(c[2] - sky[2]) > 60 }
    if (!off(480)) return 0
    let l = 480, r = 480
    while (l > 0 && off(l - 1)) l -= 1
    while (r < 959 && off(r + 1)) r += 1
    return r - l + 1
  }
  const w50 = await width(50), w100 = await width(100)
  await G(page, ([k]) => window.__game.setSetting(k, 70), [k.fov])
  await lock(page)
  await G(page, ([k]) => window.__game.setSetting(k, 0.005), [k.sens])
  const a = await player(page)
  await mouseMove(page, 100, 0); await step(page, 1 / 60)
  const b = await player(page)
  await page.context().close()
  assert(w50 > 1.8 * w100 && w100 > 0, `a pillar is ${w50} px wide at a field of view of 50 and ${w100} px at 110`)
  assert(near(angDiff(b.yaw, a.yaw), 0.5, 0.05), `with sensitivity 0.005, 100 px turned ${fmt(angDiff(b.yaw, a.yaw), 3)} rad`)
})

// ================================================================== weather

group('weather', { async setup(B) { return { B } } })
/** Nearest column of a biome (by biomeAt on a coarse grid), or null. */
const findBiome = (page, biome, interior = 12) => G(page, ([biome, d]) => {
  const g = window.__game
  for (let r = 0; r <= 2400; r += 48) for (let a = 0; a < Math.max(1, Math.round(r / 24)); a += 1) {
    const ang = (a / Math.max(1, Math.round(r / 24))) * Math.PI * 2, x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r)
    if (g.biomeAt(x, z) === biome && [[d, 0], [-d, 0], [0, d], [0, -d]].every(([dx, dz]) => g.biomeAt(x + dx, z + dz) === biome)) return [x, z]
  }
  return null
}, [biome, interior])
async function goTo(page, x, z, above = 1) {
  const y = await G(page, ([x, z]) => window.__game.surfaceY(x, z), [x, z])
  await put(page, x + 0.5, y + above, z + 0.5)
  await settle(page, 30000)
}
check('weather', 'weather_by_biome', 29, async ({ B }) => {
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1${E.creative}`)
  await G(page, () => window.__game.pause())
  await G(page, () => window.__game.setWeather('rain'))
  const bad = []
  const here = await G(page, () => ({ w: window.__game.weather(), b: window.__game.biomeAt(Math.floor(window.__game.player.x), Math.floor(window.__game.player.z)) }))
  if (['plains', 'forest', 'swamp', 'ocean'].includes(here.b) && here.w !== 'rain') bad.push(`${here.b}: ${here.w}`)
  for (const [biome, want] of [['desert', 'clear'], ['tundra', 'snow'], ['forest', 'rain']]) {
    const at = await findBiome(page, biome)
    if (!at) { bad.push(`no ${biome} found`); continue }
    await goTo(page, at[0], at[1])
    const w = await G(page, () => window.__game.weather())
    if (w !== want) bad.push(`${biome}: ${w} (expected ${want})`)
  }
  const peak = await G(page, () => { const g = window.__game; for (let r = 0; r <= 2400; r += 32) for (let a = 0; a < Math.max(1, r / 16); a += 1) { const ang = (a / Math.max(1, r / 16)) * Math.PI * 2, x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r); if (g.biomeAt(x, z) === 'mountains' && g.surfaceY(x, z) >= 104) return [x, z] } return null })
  if (peak) { await goTo(page, peak[0], peak[1]); const w = await G(page, () => window.__game.weather()); if (w !== 'snow') bad.push(`mountains above y=100: ${w}`) } else bad.push('no mountain above y=104 found')
  await page.context().close()
  assert(bad.length === 0, `with a wet spell: ${bad.join('; ')}`)
})
check('weather', 'weather_param_fixed', 29, async ({ B }) => {
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1&weather=rain&rd=3`)
  await G(page, () => window.__game.pause())
  const a = await G(page, () => window.__game.weather())
  await step(page, 900)
  const b = await G(page, () => window.__game.weather())
  await page.context().close()
  assert(a === 'rain' && b === 'rain', `weather=rain in plains: ${a}, after 15 minutes ${b}`)
})
check('weather', 'weather_spells', 29, async ({ B }) => {
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1&rd=3`)
  await G(page, () => window.__game.pause())
  const seq = await G(page, () => { const g = window.__game, out = []; for (let i = 0; i < 240; i += 1) { g.step(15); out.push(g.weather()) } return out })
  await page.context().close()
  const runs = []
  for (let i = 0; i < seq.length;) { let j = i; while (j < seq.length && seq[j] === seq[i]) j += 1; runs.push({ w: seq[i], min: (j - i) * 0.25, whole: i > 0 && j < seq.length }); i = j }
  const whole = runs.filter(r => r.whole)
  const clear = whole.filter(r => r.w === 'clear'), wet = whole.filter(r => r.w !== 'clear')
  assert(clear.length >= 1 && wet.length >= 1, `in 60 minutes: ${runs.map(r => `${r.w} ${r.min}`).join(', ')}`)
  const badRuns = [...clear.filter(r => r.min < 4.5 || r.min > 10.5), ...wet.filter(r => r.min < 1.5 || r.min > 5.5)]
  assert(badRuns.length === 0, `spell lengths (minutes): ${runs.map(r => `${r.w} ${r.min}`).join(', ')}`)
})
check('weather', 'rain_darkens_the_sky', 29, async ({ B }) => {
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1${E.creative}`)
  await G(page, () => { window.__game.pause(); window.__game.setTime(0.3); window.__game.setSetting('clouds', false); window.__game.setWeather('clear') })
  await put(page, 0.5, 120, 0.5, 0, 0.5)
  await G(page, () => { window.__game.player.flying = true })
  const clear = await shot(page)
  await G(page, () => window.__game.setWeather('rain'))
  await step(page, 1 / 60)
  const rain = await shot(page)
  await page.context().close()
  const r = lum(rain.mean(0, 0, 960, 200)) / lum(clear.mean(0, 0, 960, 200))
  assert(r >= 0.5 && r <= 0.88, `the sky in rain is ${(r * 100).toFixed(0)}% as bright as clear (about 70% asked)`)
})
check('weather', 'no_rain_indoors', 30, async ({ B }) => {
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1${E.creative}`)
  await G(page, () => { window.__game.pause(); window.__game.setWeather('clear') })
  const site = await buildSite(page, 21)
  const { cx, cz, Y } = site
  const walls = box(cx - 3, Y + 1, cz - 3, cx + 3, Y + 4, cz + 3, 'stone').filter(([x, , z]) => Math.abs(x - cx) === 3 || Math.abs(z - cz) === 3)
  await setBlocks(page, [...walls, ...box(cx - 3, Y + 5, cz - 3, cx + 3, Y + 5, cz + 3, 'stone'), [cx - 2, Y + 1, cz - 2, 'torch'], [cx + 2, Y + 1, cz - 2, 'torch']])
  await stand(page, site, 0, 1, 0, -0.1)
  await settle(page, 20000)
  const clear = await shot(page)
  await G(page, () => window.__game.setWeather('rain'))
  const w = await G(page, () => window.__game.weather())
  await step(page, 1 / 60)
  const rain = await shot(page)
  await page.context().close()
  const d = meanAbsDiff(clear, rain, 150, 60, 810, 420)
  assert(w === 'rain', `setWeather('rain') gave ${w}`)
  assert(d <= 2, `inside a closed room the view changes by ${d.toFixed(1)} when it starts raining (rain through the roof?)`)
})

// ================================================================== world generation: biomes

/** biomeAt on a grid; stops early when slow. */
const biomeGrid = (page, R = 2048, stepB = 64) => G(page, ([R, st]) => {
  const g = window.__game, t0 = performance.now(), out = []
  for (let x = -R; x <= R; x += st) { const row = []; for (let z = -R; z <= R; z += st) row.push(g.biomeAt(x, z)); out.push(row); if (performance.now() - t0 > 60000) break }
  return out
}, [R, stepB])
/** Interior columns of a biome: the column and its neighbours `d` away share it. */
const interior = (page, biome, n = 20, d = 12) => G(page, ([biome, n, d]) => {
  const g = window.__game, out = []
  for (let r = 0; r <= 2400 && out.length < n; r += 24) for (let a = 0; a < Math.max(1, Math.round(r / 12)) && out.length < n; a += 1) {
    const ang = (a / Math.max(1, Math.round(r / 12))) * Math.PI * 2, x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r)
    if (g.biomeAt(x, z) === biome && [[d, 0], [-d, 0], [0, d], [0, -d]].every(([dx, dz]) => g.biomeAt(x + dx, z + dz) === biome)) out.push([x, z])
  }
  return out
}, [biome, n, d])
group('biome', { async setup(B) { const page = await B.open(Q(1337, '&rd=2')); await G(page, () => window.__game.pause()); return { page } } })
check('biome', 'biomes_present', 8, async ({ page }) => {
  const grid = await biomeGrid(page)
  const seen = new Set(grid.flat())
  const missing = E.biomes.filter(b => !seen.has(b)), extra = [...seen].filter(b => !E.biomes.includes(b))
  assert(missing.length === 0, `biomes never found within 2048 blocks: ${missing.join(', ')}`)
  assert(extra.length === 0, `unknown biome ids: ${extra.join(', ')}`)
})
check('biome', 'biome_regions', 8, async ({ page }) => {
  const st = 32
  const grid = await biomeGrid(page, 2048, st)
  const n = grid.length, m = grid[0].length, seen = grid.map(r => r.map(() => false)), sizes = [], count = {}
  for (let i = 0; i < n; i += 1) for (let j = 0; j < m; j += 1) {
    count[grid[i][j]] = (count[grid[i][j]] ?? 0) + 1
    if (seen[i][j]) continue
    let size = 0
    const stack = [[i, j]]
    seen[i][j] = true
    while (stack.length) {
      const [a, b] = stack.pop(); size += 1
      for (const [u, v] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (u >= 0 && v >= 0 && u < n && v < m && !seen[u][v] && grid[u][v] === grid[i][j]) { seen[u][v] = true; stack.push([u, v]) }
    }
    sizes.push(size)
  }
  const total = n * m, weighted = sizes.reduce((a, c) => a + c * c, 0) / total
  const across = Math.sqrt(weighted) * st, top = Math.max(...Object.values(count)) / total
  if (process.env.VERIFY_DEBUG) process.stderr.write(`biome regions: ${sizes.length}, typical ${across.toFixed(0)} blocks across\n`)
  assert(across >= 150, `biome regions are about ${across.toFixed(0)} blocks across (area-weighted; a few hundred asked)`)
  assert(top <= 0.6, `one biome covers ${(100 * top).toFixed(0)}% of the samples`)
})
check('biome', 'desert', 8, async ({ page }) => {
  const cols = await interior(page, 'desert', 20)
  assert(cols.length >= 5, `only ${cols.length} desert interior columns found`)
  const r = await G(page, (cols) => {
    const g = window.__game
    let ok = 0
    const bad = []
    for (const [x, z] of cols) {
      let y = g.surfaceY(x, z)
      while (g.getBlock(x, y, z) === 'cactus') y -= 1
      let sand = 0
      while (g.getBlock(x, y - sand, z) === 'sand') sand += 1
      if (sand >= 3 && sand <= 4 && g.getBlock(x, y - sand, z) === 'sandstone') ok += 1; else if (bad.length < 3) bad.push(`${x},${z}: ${sand} sand then ${g.getBlock(x, y - sand, z)}`)
    }
    const [cx, cz] = cols[0]
    let forbidden = 0, cactus = 0, cactusBad = 0
    for (let x = cx - 16; x < cx + 16; x += 1) for (let z = cz - 16; z < cz + 16; z += 1) {
      if (g.biomeAt(x, z) !== 'desert') continue
      const s = g.surfaceY(x, z)
      for (let y = s - 1; y <= s + 1; y += 1) if (['grass', 'oak_log', 'oak_leaves', 'tall_grass', 'flower_red', 'flower_yellow'].includes(g.getBlock(x, y, z))) forbidden += 1
      if (g.getBlock(x, s, z) === 'cactus') {
        cactus += 1
        let h = 0
        while (g.getBlock(x, s - h, z) === 'cactus') h += 1
        let touch = false
        for (let k = 0; k < h; k += 1) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.getBlock(x + dx, s - k, z + dz) !== 'air') touch = true
        if (h < 1 || h > 3 || touch) cactusBad += 1
      }
    }
    return { ok, n: cols.length, bad, forbidden, cactus, cactusBad }
  }, cols)
  assert(r.ok / r.n >= 0.85, `${r.ok}/${r.n} desert columns have 3–4 sand over sandstone; e.g. ${r.bad.join('; ')}`)
  assert(r.forbidden === 0, `${r.forbidden} grass, plant or tree blocks in a 32×32 desert area`)
  assert(r.cactus >= 1 && r.cactusBad === 0, `${r.cactus} cacti, ${r.cactusBad} of them taller than 3 or touching a block`)
})
check('biome', 'tundra', 8, async ({ page }) => {
  const cols = await interior(page, 'tundra', 30)
  assert(cols.length >= 5, `only ${cols.length} tundra interior columns found`)
  const r = await G(page, ([cols, sea]) => {
    const g = window.__game
    let land = 0, ok = 0, water = 0, ice = 0, spruce = 0
    for (const [x, z] of cols) {
      const s = g.surfaceY(x, z), top = g.getBlock(x, s, z)
      // water is what fills the column at the sea level; a dry cave mouth below the sea level is not water
      if (top === 'ice' || ['water', 'ice'].includes(g.getBlock(x, sea - 1, z))) { water += 1; if (g.getBlock(x, sea - 1, z) === 'ice') ice += 1; continue }
      if (top.startsWith('spruce') || s <= sea + 1) continue
      land += 1
      if (top === 'snow' && g.getBlock(x, s - 1, z) === 'dirt') ok += 1
    }
    const [cx, cz] = cols[0]
    for (let x = cx - 24; x < cx + 24; x += 2) for (let z = cz - 24; z < cz + 24; z += 2) { const s = g.surfaceY(x, z); for (let y = s - 12; y <= s; y += 1) if (g.getBlock(x, y, z) === 'spruce_log') { spruce += 1; break } }
    return { land, ok, water, ice, spruce }
  }, [cols, E.sea])
  assert(r.land === 0 || r.ok / r.land >= 0.8, `${r.ok}/${r.land} tundra land columns above the shore have snow over dirt`)
  assert(r.water === 0 || r.ice / r.water >= 0.9, `${r.ice}/${r.water} tundra water columns are frozen on top`)
  assert(r.spruce >= 1, 'no spruce trees in a 48×48 tundra area')
})
check('biome', 'ocean_and_swamp', 8, async ({ page }) => {
  const oc = await interior(page, 'ocean', 20), sw = await interior(page, 'swamp', 4)
  assert(oc.length >= 5 && sw.length >= 1, `found ${oc.length} ocean and ${sw.length} swamp interior columns`)
  const r = await G(page, ([oc, sw, sea]) => {
    const g = window.__game
    let deep = 0, floor = 0
    for (const [x, z] of oc) { const s = g.surfaceY(x, z); if (s <= sea - 9) deep += 1; if (['sand', 'gravel', 'clay'].includes(g.getBlock(x, s, z))) floor += 1 }
    const [cx, cz] = sw[0]
    let mud = 0, water = 0, oak = 0, flat = 0, n = 0
    for (let x = cx - 32; x < cx + 32; x += 1) for (let z = cz - 32; z < cz + 32; z += 1) {
      if (g.biomeAt(x, z) !== 'swamp') continue
      const s = g.surfaceY(x, z)
      // flatness away from the borders, where the height blends into the neighbours (as it must)
      if ([[12, 0], [-12, 0], [0, 12], [0, -12]].every(([dx, dz]) => g.biomeAt(x + dx, z + dz) === 'swamp')) { n += 1; if (Math.abs(s - sea) <= 4) flat += 1 }
      const top = g.getBlock(x, s, z)
      if (top === 'mud') mud += 1
      if (g.getBlock(x, s + 1, z) === 'water') water += 1
      if (top === 'oak_leaves' || top === 'oak_log') oak += 1
    }
    return { deep, floor, n, mud, water, oak, flat }
  }, [oc, sw, E.sea])
  assert(r.deep / oc.length >= 0.9, `${r.deep}/${oc.length} ocean columns are at least 8 below the sea level`)
  assert(r.floor / oc.length >= 0.9, `${r.floor}/${oc.length} ocean floors are sand, gravel or clay`)
  assert(r.mud > 0 && r.water > 0 && r.oak > 0, `a swamp area has ${r.mud} mud, ${r.water} pool and ${r.oak} oak columns`)
  assert(r.flat / Math.max(1, r.n) >= 0.8, `only ${r.flat}/${r.n} swamp columns (12 or more from a border) are within 4 of the sea level`)
})
check('biome', 'mountain_snow', 8, async ({ page }) => {
  const cols = await interior(page, 'mountains', 60, 8)
  const r = await G(page, (cols) => { const g = window.__game; let hi = 0, snow = 0; for (const [x, z] of cols) for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) { const s = window.__h.ground(x + dx, z + dz); if (s > 101) { hi += 1; if (g.getBlock(x + dx, s, z + dz) === 'snow') snow += 1 } } return { hi, snow } }, cols)
  assert(r.hi >= 5, `only ${r.hi} mountain columns above y=101 found`)
  assert(r.snow / r.hi >= 0.8, `${r.snow}/${r.hi} mountain columns above y=100 have snow on top`)
})
/** Biome borders crossed by lines along z, away from mountains; for each, the largest step between
 *  neighbouring columns within 2 blocks of the crossing (`worst`) and 20 blocks to either side (`near`);
 *  water columns count at the water surface. A wall is a border step over 3 that the land beside it lacks. */
const wall = (b) => b.worst > 3 && b.worst > b.near + 1
async function borderSteps(page, only) {
  return G(page, ([only, sea]) => {
    const g = window.__game, H = window.__h, t0 = performance.now(), out = []
    const lvl = (x, z) => Math.max(H.ground(x, z), sea - 1)
    for (let x = -1536; x <= 1536 && performance.now() - t0 < 60000; x += 48) for (let z = -1536; z < 1536; z += 4) {
      const a = g.biomeAt(x, z), b = g.biomeAt(x, z + 4)
      if (a === b) continue
      let zc = z
      while (zc < z + 4 && g.biomeAt(x, zc + 1) === a) zc += 1
      if (only && a !== only && b !== only) continue
      let mountains = false
      for (let dx = -16; dx <= 16 && !mountains; dx += 4) for (let dz = -16; dz <= 16; dz += 4) if (g.biomeAt(x + dx, zc + dz) === 'mountains') { mountains = true; break }
      if (mountains) continue
      const steep = (cx, cz) => {
        let w = 0
        for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) {
          const h = lvl(cx + dx, cz + dz)
          w = Math.max(w, Math.abs(h - lvl(cx + dx + 1, cz + dz)), Math.abs(h - lvl(cx + dx, cz + dz + 1)))
        }
        return w
      }
      out.push({ x, z: zc, a, b, worst: steep(x, zc), near: Math.max(steep(x, zc - 20), steep(x, zc + 20)) })
      if (out.length >= 80) return out
    }
    return out
  }, [only ?? null, E.sea])
}
check('biome', 'biome_borders_smooth', 8, async ({ page }) => {
  const r = await borderSteps(page)
  assert(r.length >= 15, `only ${r.length} biome borders sampled`)
  const bad = r.filter(wall)
  if (process.env.VERIFY_DEBUG) process.stderr.write(`borders: ${r.length}, steps over 3: ${r.filter(b => b.worst > 3).length}, walls: ${bad.length}\n`)
  assert(bad.length / r.length <= 0.1, `${bad.length}/${r.length} biome borders have a wall (a step over 3 blocks, steeper than the land 20 blocks to either side), e.g. ${bad.slice(0, 3).map(b => `${b.a}/${b.b} at x=${b.x} z=${b.z}: ${b.worst} (beside: ${b.near})`).join('; ')}`)
})

// ================================================================== world generation: underground, mountains, plants and trees

group('gen', { async setup(B) { const page = await B.open(Q(1337, '&rd=2')); await G(page, () => window.__game.pause()); return { page } } })
check('gen', 'ores', 5, async ({ page }) => {
  const r = await G(page, () => {
    const g = window.__game, c = {}, out = []
    const RANGE = { coal_ore: [5, 80], iron_ore: [5, 60], gold_ore: [5, 30] }
    for (let x = -64; x < 64; x += 1) for (let z = -64; z < 64; z += 1) for (let y = 1; y < 90; y += 1) {
      const id = g.getBlock(x, y, z)
      if (!RANGE[id]) continue
      c[id] = (c[id] ?? 0) + 1
      if (y < RANGE[id][0] || y > RANGE[id][1]) out.push(`${id} at y=${y}`)
    }
    return { c, out: out.slice(0, 5), nOut: out.length }
  })
  const n = (k) => r.c[k] ?? 0
  assert(r.nOut === 0, `${r.nOut} ores outside their heights: ${r.out.join(', ')}`)
  assert(n('coal_ore') > n('iron_ore') && n('iron_ore') > n('gold_ore') && n('gold_ore') > 0, `ores in 128×128 columns: coal ${n('coal_ore')}, iron ${n('iron_ore')}, gold ${n('gold_ore')}`)
})
check('gen', 'caves', 5, async ({ page }) => {
  const r = await G(page, () => {
    const g = window.__game, H = window.__h
    let under = 0, air = 0, inRange = 0
    for (let x = -64; x < 64; x += 1) for (let z = -64; z < 64; z += 1) {
      const top = H.ground(x, z) - 4
      for (let y = 1; y < top; y += 1) { under += 1; if (g.getBlock(x, y, z) === 'air') { air += 1; if (y >= 8 && y <= 60) inRange += 1 } }
    }
    return { under, air, inRange }
  })
  assert(r.air / r.under >= 0.004, `only ${(100 * r.air / r.under).toFixed(2)}% of the underground is cave`)
  assert(r.inRange / r.air >= 0.75, `${(100 * r.inRange / r.air).toFixed(0)}% of cave air is between y=8 and 60`)
})
check('gen', 'caves_never_touch_water', 5, async ({ page }) => {
  const r = await G(page, ([sea]) => {
    const g = window.__game
    const seaCols = []
    for (let r = 0; r <= 400 && seaCols.length < 3; r += 16) for (let a = 0; a < 16 && seaCols.length < 3; a += 1) { const x = Math.round(Math.cos(a / 16 * 6.283) * r), z = Math.round(Math.sin(a / 16 * 6.283) * r); if (g.getBlock(x, sea - 1, z) === 'water' && !seaCols.some(([u, v]) => Math.abs(u - x) < 64 && Math.abs(v - z) < 64)) seaCols.push([x, z]) }
    let water = 0
    const bad = []
    for (const [cx, cz] of seaCols) for (let x = cx - 32; x < cx + 32; x += 1) for (let z = cz - 32; z < cz + 32; z += 1) for (let y = 2; y < sea; y += 1) {
      if (g.getBlock(x, y, z) !== 'water') continue
      water += 1
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) if (g.getBlock(x + dx, y + dy, z + dz) === 'air') { bad.push(`${x},${y},${z}`); break }
    }
    return { water, bad: bad.slice(0, 4), n: bad.length, seas: seaCols.length }
  }, [E.sea])
  assert(r.seas >= 1 && r.water > 500, `only ${r.water} water cells sampled`)
  assert(r.n === 0, `${r.n} generated water cells touch air beside or below them (caves into water): ${r.bad.join('; ')}`)
})
check('gen', 'mountains', 5, async ({ page }) => {
  const r = await G(page, ([t]) => {
    const g = window.__game, H = window.__h, t0 = performance.now()
    let best = null
    const cand = []
    if (t >= 8) { for (let r = 0; r <= 2400 && cand.length < 20; r += 64) for (let a = 0; a < Math.max(1, r / 32); a += 1) { const ang = (a / Math.max(1, r / 32)) * Math.PI * 2, x = Math.round(Math.cos(ang) * r), z = Math.round(Math.sin(ang) * r); if (g.biomeAt(x, z) === 'mountains') cand.push([x, z]) } }
    else for (let x = -1024; x <= 1024; x += 64) for (let z = -1024; z <= 1024; z += 64) cand.push([x, z])
    for (const [x, z] of cand) { if (performance.now() - t0 > 50000) break; const h = H.ground(x, z); if (!best || h > best.h) best = { x, z, h } }
    if (!best) return { best }
    let peak = best
    for (let dx = -24; dx <= 24; dx += 2) for (let dz = -24; dz <= 24; dz += 2) { const h = H.ground(best.x + dx, best.z + dz); if (h > peak.h) peak = { x: best.x + dx, z: best.z + dz, h } }
    let hi = 0, bare = 0
    for (let dx = -32; dx <= 32; dx += 1) for (let dz = -32; dz <= 32; dz += 4) {
      const x = peak.x + dx, z = peak.z + dz, h = H.ground(x, z)
      if (h < 96 || (t >= 8 && h > 100)) continue
      hi += 1
      if (['stone', 'coal_ore', 'iron_ore', 'gold_ore', 'gravel'].includes(g.getBlock(x, h, z))) bare += 1
    }
    return { best: peak, hi, bare }
  }, [turn])
  assert(r.best && r.best.h >= 100, `the highest ground found is ${r.best?.h} (mountains to about 110 asked)`)
  assert(r.best.h <= 127, `ground at ${r.best.h}`)
  assert(r.hi >= 5 && r.bare / r.hi >= 0.8, `${r.bare}/${r.hi} mountain columns between y=96 and ${turn >= 8 ? 100 : 127} are bare stone`)
})
/** Oak trunks in an area: base on grass or dirt, trunk height, leaves around the top. */
const oakTrees = (page, x0, z0, size) => G(page, ([x0, z0, size]) => {
  const g = window.__game, out = []
  for (let x = x0; x < x0 + size; x += 1) for (let z = z0; z < z0 + size; z += 1) {
    const s = g.surfaceY(x, z)
    for (let y = s; y > s - 10 && y > 0; y -= 1) {
      if (g.getBlock(x, y, z) !== 'oak_log' || !['grass', 'dirt'].includes(g.getBlock(x, y - 1, z))) continue
      let h = 0
      while (g.getBlock(x, y + h, z) === 'oak_log') h += 1
      const top = y + h - 1
      let leaves = 0, sides = { e: 0, w: 0, n: 0, s: 0 }
      for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1) for (let dy = -2; dy <= 3; dy += 1) if (g.getBlock(x + dx, top + dy, z + dz) === 'oak_leaves') { leaves += 1; if (dx > 0) sides.e += 1; if (dx < 0) sides.w += 1; if (dz > 0) sides.s += 1; if (dz < 0) sides.n += 1 }
      out.push({ x, z, y, h, leaves, sides })
      break
    }
  }
  return out
}, [x0, z0, size])
check('gen', 'oak_trees', 6, async ({ page }) => {
  let trees = await oakTrees(page, -48, -48, 96)
  if (trees.length < 6 && turn >= 8) { const f = (await interior(page, 'forest', 1))[0]; if (f) trees = trees.concat(await oakTrees(page, f[0] - 24, f[1] - 24, 48)) }
  assert(trees.length >= 6, `only ${trees.length} oak trees found`)
  const live = trees.filter(t => t.leaves > 0)
  const bad = live.filter(t => t.h < 4 || t.h > 6 || t.leaves < 12)
  assert(live.length >= 6 && bad.length / live.length <= 0.1, `${bad.length}/${live.length} oaks have a trunk outside 4–6 or a thin crown: ${bad.slice(0, 3).map(t => `${t.x},${t.z} h=${t.h} leaves=${t.leaves}`).join('; ')}`)
})
check('gen', 'trees_whole_at_chunk_borders', 7, async ({ page }) => {
  let trees = await oakTrees(page, 0, -40, 64)
  if (turn >= 8) { const f = (await interior(page, 'forest', 2)); for (const [x, z] of f) trees = trees.concat(await oakTrees(page, x - 24, z - 24, 48)) }
  const edge = trees.filter(t => t.leaves > 0 && (((t.x % 16) + 16) % 16 === 15 || ((t.x % 16) + 16) % 16 === 0 || ((t.z % 16) + 16) % 16 === 15 || ((t.z % 16) + 16) % 16 === 0))
  // Keeping trees off the borders hides the cut but leaves a tree-free lane every 16 blocks: still a failure.
  const lane = trees.length >= 20 && trees.every(t => { const u = ((t.x % 16) + 16) % 16, v = ((t.z % 16) + 16) % 16; return u >= 2 && u <= 13 && v >= 2 && v <= 13 })
  assert(edge.length >= 3, lane ? `none of ${trees.length} oaks stands within 2 blocks of a chunk border: trees are kept off the borders, leaving a tree-free lane every 16 blocks` : `only ${edge.length} oaks next to a chunk border found`)
  const bad = edge.filter(t => Math.min(t.sides.e, t.sides.w, t.sides.n, t.sides.s) < 3)
  assert(bad.length === 0, `${bad.length}/${edge.length} oaks at chunk borders have a crown cut on one side: ${bad.slice(0, 3).map(t => `${t.x},${t.z} e${t.sides.e} w${t.sides.w} n${t.sides.n} s${t.sides.s}`).join('; ')}`)
})
check('gen', 'plants', 6, async ({ page }) => {
  // around the spawn; with biomes (turn 8) also in a plains area, since flowers belong to the plains and the
  // spawn may be in a forest or a swamp
  const areas = [[0, 0]]
  if (turn >= 8) { const p = (await interior(page, 'plains', 1, 32))[0]; if (p) areas.push(p) }
  const r = await G(page, (areas) => {
    const g = window.__game, c = {}
    let onGrass = 0, n = 0
    for (const [cx, cz] of areas) for (let x = cx - 64; x < cx + 64; x += 1) for (let z = cz - 64; z < cz + 64; z += 1) {
      const s = g.surfaceY(x, z), id = g.getBlock(x, s + 1, z)
      if (!['tall_grass', 'flower_red', 'flower_yellow'].includes(id)) continue
      c[id] = (c[id] ?? 0) + 1; n += 1
      if (g.getBlock(x, s, z) === 'grass') onGrass += 1
    }
    return { c, n, onGrass }
  }, areas)
  assert(['tall_grass', 'flower_red', 'flower_yellow'].every(k => (r.c[k] ?? 0) > 0), `plants near the spawn${areas.length > 1 ? ` and in the plains at ${areas[1].join(',')}` : ''}: ${JSON.stringify(r.c)}`)
  assert(r.onGrass / r.n >= 0.95, `${r.onGrass}/${r.n} plants stand on grass`)
})

// ================================================================== structures

group('struct', { async setup(B) { const page = await B.open(Q(1337, '&rd=2')); await G(page, () => window.__game.pause()); return { page } } })
/** Wall, floor, glass and height measurements of a tower whose base centre is at (x, y, z). */
const towerShape = (page, list) => G(page, (list) => {
  const g = window.__game
  const SOLID = (id) => !['air', 'water', 'tall_grass', 'flower_red', 'flower_yellow', 'torch', 'oak_leaves', 'spruce_leaves'].includes(id)
  return list.map(t => {
    let best = null
    for (const off of [0, -1, 1]) {
      const y0 = t.y + off
      let rubble = 0
      for (let dy = 0; dy < 4; dy += 1) for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) if ((Math.abs(dx) === 2 || Math.abs(dz) === 2) && g.getBlock(t.x + dx, y0 + dy, t.z + dz) === 'rubble') rubble += 1
      if (!best || rubble > best.rubble + 3) best = { y0, rubble }
    }
    const y0 = best.y0
    let wall = 0, glass = 0, top = -1, floors = 0, trees = 0, foundation = 0
    const levels = []
    for (let dy = 0; dy < 16; dy += 1) {
      let w = 0
      for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) {
        const id = g.getBlock(t.x + dx, y0 + dy, t.z + dz)
        if (Math.abs(dx) === 2 || Math.abs(dz) === 2) { if (id === 'rubble') { w += 1; top = dy } if (id === 'glass') glass += 1 }
      }
      levels.push(w)
      if (dy < 8) wall += w
      let tim = 0
      for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) if (g.getBlock(t.x + dx, y0 + dy, t.z + dz) === 'timber') tim += 1
      if (tim >= 6) floors += 1
    }
    for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1) for (let dy = 0; dy < 16; dy += 1) if (['oak_log', 'oak_leaves', 'spruce_log', 'spruce_leaves', 'tall_grass', 'flower_red', 'flower_yellow', 'cactus'].includes(g.getBlock(t.x + dx, y0 + dy, t.z + dz))) trees += 1
    for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) if ((Math.abs(dx) === 2 || Math.abs(dz) === 2) && SOLID(g.getBlock(t.x + dx, y0 - 1, t.z + dz)) && SOLID(g.getBlock(t.x + dx, y0 - 2, t.z + dz))) foundation += 1
    const cross = Math.floor((t.x - 2) / 16) !== Math.floor((t.x + 2) / 16) || Math.floor((t.z - 2) / 16) !== Math.floor((t.z + 2) / 16)
    return { ...t, y0, wall, glass, top, floors, trees, foundation, topLevel: levels[top] ?? 0, cross, biome: g.biomeAt(t.x, t.z) }
  })
}, list)
async function towers(page) {
  const list = await G(page, () => (window.__game.structures(0, 0, 900) ?? []).filter(s => s.type === 'watchtower').map(s => ({ x: Math.floor(s.x), y: Math.floor(s.y), z: Math.floor(s.z) })))
  list.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
  return list
}
const towerOk = (s) => s.wall >= 0.6 * 16 * 8 && s.glass >= 2 && s.top >= 8 && s.top <= 13 && s.floors >= 2 && s.topLevel < 16 && s.foundation >= 15
check('struct', 'watchtowers', 28, async ({ page }) => {
  const list = await towers(page)
  assert(list.length >= 4, `structures(0, 0, 900) lists ${list.length} watchtowers`)
  let minD = Infinity
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) minD = Math.min(minD, Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z))
  assert(minD >= 24, `two watchtowers only ${minD.toFixed(0)} blocks apart (one per 8×8-chunk region)`)
  assert(list.length <= 64, `${list.length} watchtowers within 900 blocks (about one per 128×128 region of the right biomes)`)
  const shapes = await towerShape(page, list.slice(0, 10))
  const wrongBiome = shapes.filter(s => !['plains', 'forest', 'desert'].includes(s.biome))
  assert(wrongBiome.length === 0, `watchtowers in ${wrongBiome.map(s => s.biome).join(', ')}`)
})
check('struct', 'watchtower_shape', 28, async ({ page }) => {
  const shapes = await towerShape(page, (await towers(page)).slice(0, 10))
  assert(shapes.length >= 3, `only ${shapes.length} watchtowers to look at`)
  const bad = shapes.filter(s => !towerOk(s))
  assert(bad.length <= Math.floor(shapes.length * 0.2), `${bad.length}/${shapes.length} towers are not a 5×5 ${E.rubble} shell 10–14 high with timber floors, glass, a ruined top and a foundation: ${bad.slice(0, 2).map(s => `${s.x},${s.y0},${s.z}: wall ${s.wall}/128, glass ${s.glass}, top +${s.top} (${s.topLevel}/16), floors ${s.floors}, foundation ${s.foundation}/16`).join('; ')}`)
  const trees = shapes.filter(s => s.trees > 0)
  assert(trees.length === 0, `trees or plants inside the footprint of ${trees.length} towers`)
})
check('struct', 'watchtowers_whole_at_chunk_borders', 30, async ({ page }) => {
  const shapes = await towerShape(page, (await towers(page)).slice(0, 24))
  const cross = shapes.filter(s => s.cross)
  assert(cross.length >= 1, 'no watchtower across a chunk border among the nearest 24')
  const bad = cross.filter(s => !towerOk(s))
  assert(bad.length === 0, `${bad.length}/${cross.length} towers across a chunk border are incomplete: ${bad.slice(0, 2).map(s => `${s.x},${s.z}: wall ${s.wall}/128, top +${s.top}`).join('; ')}`)
})

// ================================================================== ashland

group('ash', { async setup(B) { const page = await B.open(Q(1337, '&rd=2')); await G(page, () => window.__game.pause()); return { page } } })
check('ash', 'ashland_share', 32, async ({ page }) => {
  const grid = (await biomeGrid(page)).flat()
  const land = grid.filter(b => b !== 'ocean').length, ash = grid.filter(b => b === 'ashland').length
  assert(ash / land >= 0.04 && ash / land <= 0.2, `ashland is ${(100 * ash / land).toFixed(1)}% of the land (about a tenth asked)`)
})
check('ash', 'ashland_ground', 32, async ({ page }) => {
  const cols = await interior(page, 'ashland', 3, 16)
  assert(cols.length >= 1, 'no ashland interior found')
  const r = await G(page, (cols) => {
    const g = window.__game
    let n = 0, ok = 0, colsN = 0, colsOk = 0, logs = 0, leaves = 0, banned = 0
    const bad = []
    for (const [cx, cz] of cols) for (let x = cx - 20; x < cx + 20; x += 1) for (let z = cz - 20; z < cz + 20; z += 1) {
      if (g.biomeAt(x, z) !== 'ashland') continue
      const s = g.surfaceY(x, z), top = g.getBlock(x, s, z)
      if (['grass', 'water', 'ice', 'snow', 'sand'].includes(top) || ['tall_grass', 'flower_red', 'flower_yellow', 'water'].includes(g.getBlock(x, s + 1, z))) banned += 1
      if (top === 'oak_log') { logs += 1; for (let dy = 0; dy < 4; dy += 1) for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) if (g.getBlock(x + dx, s + dy, z + dz) === 'oak_leaves') leaves += 1; continue }
      if (top === 'basalt') {
        let h = 0
        while (g.getBlock(x, s - h, z) === 'basalt') h += 1
        if (g.getBlock(x, s - h, z) === 'ash') { colsN += 1; if (h >= 3 && h <= 7) colsOk += 1; continue }
      }
      n += 1
      if (top === 'ash' && g.getBlock(x, s - 1, z) === 'ash' && g.getBlock(x, s - 2, z) === 'basalt') ok += 1; else if (bad.length < 3) bad.push(`${x},${z}: ${[0, 1, 2].map(k => g.getBlock(x, s - k, z)).join('/')}`)
    }
    return { n, ok, bad, colsN, colsOk, logs, leaves, banned }
  }, cols)
  assert(r.n >= 100 && r.ok / r.n >= 0.85, `${r.ok}/${r.n} ashland columns are ash, ash, basalt from the top; e.g. ${r.bad.join('; ')}`)
  assert(r.colsN >= 1 && r.colsOk / r.colsN >= 0.8, `${r.colsN} basalt columns, ${r.colsOk} of them 3–7 high`)
  assert(r.logs >= 1 && r.leaves === 0, `${r.logs} dead-tree logs with ${r.leaves} leaves around them`)
  assert(r.banned === 0, `${r.banned} columns with grass, plants, snow or water on the ashland surface`)
})
check('ash', 'ashland_borders_smooth', 32, async ({ page }) => {
  const r = await borderSteps(page, 'ashland')
  assert(r.length >= 4, `only ${r.length} ashland borders sampled`)
  const bad = r.filter(wall)
  assert(bad.length / r.length <= 0.15, `${bad.length}/${r.length} ashland borders have a wall (a step over 3 blocks, steeper than the land beside it), e.g. ${bad.slice(0, 3).map(b => `${b.a}/${b.b} at x=${b.x} z=${b.z}: ${b.worst} (beside: ${b.near})`).join('; ')}`)
})
/** A red brick wall `d` blocks ahead of a player hovering at y=110 over (x, z); the mean colour of its centre. */
async function wallAt(p, x, z, d) {
  await put(p, x + 0.5, 110, z + 0.5)
  await G(p, () => { window.__game.player.flying = true })
  await setBlocks(p, box(x + d, 106, z - 4, x + d, 114, z + 4, 'brick'))
  await settle(p, 30000)
  await aim(p, x + d, 110.5, z + 0.5)
  const img = await shot(p)
  await setBlocks(p, box(x + d, 106, z - 4, x + d, 114, z + 4, 'air'))
  return img.mean(460, 250, 500, 290)
}
check('ash', 'ashland_no_weather_no_animals_haze', 32, async ({ B, page }) => {
  const at = (await interior(page, 'ashland', 1, 48))[0]
  const pl = (await interior(page, 'plains', 1, 48))[0]
  assert(at && pl, 'no ashland or plains interior found')
  const p = await B.open(`seed=1337&title=0&fresh=1&rd=4${E.creative}`)
  await G(p, () => { const g = window.__game; g.pause(); g.setSetting?.('clouds', false); g.setTime(0.3); g.setWeather('clear') })
  const d = 36
  const plains = await wallAt(p, pl[0], pl[1], d)
  const ash = await wallAt(p, at[0], at[1], d)
  await G(p, () => window.__game.setWeather('rain'))
  const w = await G(p, () => window.__game.weather())
  // animals may wander in from a neighbouring biome; none may appear (spawn) in the ashland
  const before = new Set(await G(p, () => window.__game.mobs().map(m => m.id)))
  const animals = []
  for (let i = 0; i < 40; i += 1) {
    await step(p, 1)
    for (const m of await G(p, () => window.__game.mobs().map(m => ({ id: m.id, type: m.type, b: window.__game.biomeAt(Math.floor(m.x), Math.floor(m.z)) })))) {
      if (before.has(m.id)) continue
      before.add(m.id)
      if (m.b === 'ashland') animals.push(m.type)
    }
  }
  await p.context().close()
  const sat = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(1, Math.max(...c))
  assert(w === 'clear', `setWeather('rain') in the ashland gives ${w}`)
  assert(animals.length === 0, `animals spawned in the ashland: ${animals.join(', ')}`)
  assert(sat(ash) < sat(plains) - 0.1, `a brick wall ${d} blocks away is not greyer in the ashland haze (saturation ${sat(ash).toFixed(2)}, ${sat(plains).toFixed(2)} in the plains; colours ${ash.map(Math.round)} and ${plains.map(Math.round)})`)
})

// ================================================================== front end

group('front', { async setup(B) { return { B } } })
check('front', 'title_screen_new_world', 33, async ({ B }) => {
  const page = await B.open('seed=1337&nomobs=1', { waitReady: false })
  const t = await page.waitForFunction(() => window.__game?.ui === 'title', null, { timeout: 15000 }).then(() => true, () => false)
  await tap(page, 'Enter')
  const ok = await page.waitForFunction(() => window.__game?.ready === true && window.__game?.ui === 'play', null, { timeout: 60000 }).then(() => true, () => false)
  const seen = await G(page, () => [...window.__vt.uiSeen])
  await page.context().close()
  assert(t, 'no title screen without title=0')
  assert(ok, 'Enter on the title screen did not start a world')
  assert(seen.includes('loading'), `no loading screen between the title and the world (ui seen: ${seen.join(', ')})`)
})
check('front', 'title_continue', 33, async ({ B }) => {
  const ctx = await B.browser.newContext({ viewport: { width: 960, height: 540 } })
  const a = await B.open('seed=786&title=0&fresh=1&nomobs=1', { context: ctx })
  const sp = await player(a)
  const pt = await G(a, ([x, z]) => [x, window.__game.surfaceY(x, z) + 1, z], [Math.floor(sp.x) + 2, Math.floor(sp.z)])
  await setBlocks(a, [[...pt, 'brick']])
  await G(a, () => window.__game.save())
  await a.close()
  const b = await B.open('seed=786&nomobs=1', { context: ctx, waitReady: false })
  const t = await b.waitForFunction(() => window.__game?.ui === 'title', null, { timeout: 15000 }).then(() => true, () => false)
  const text = await b.evaluate(() => document.body.innerText)
  await tap(b, 'Enter')
  const ok = await b.waitForFunction(() => window.__game?.ready === true && window.__game?.ui === 'play', null, { timeout: 60000 }).then(() => true, () => false)
  const r = ok ? await getBlock(b, ...pt) : null
  await ctx.close()
  assert(t && /continue/i.test(text), `the title screen for a seed with a save shows no Continue (${t ? 'title' : 'no title'})`)
  assert(ok && r === 'brick', `Enter with a save did not continue it (block reads ${r})`)
})
check('front', 'help_screen', 33, async ({ B }) => {
  const page = await B.open(Q(1337))
  await lock(page)
  await tap(page, 'F1'); await page.waitForTimeout(150)
  const ui = await G(page, () => window.__game.ui)
  const lines = await G(page, () => window.__game.helpText())
  await page.context().close()
  assert(ui === 'help', `F1 gave ui=${ui}`)
  assert(Array.isArray(lines) && lines.length >= 12, `helpText() has ${lines?.length} lines`)
  const bad = lines.filter(l => !/^[^:]{1,48}: \S.{2,}$/u.test(l))
  assert(bad.length === 0, `lines not in the form "<key>: <what it does>": ${bad.slice(0, 3).join(' | ')}`)
  const keys = lines.map(l => l.split(':')[0]).join(' | ')
  const need = [[/\bW\b|WASD/i, 'W A S D'], [/space/i, 'Space'], [/shift/i, 'Shift'], [/\bF\b/, 'F'], [/\bZ\b/, 'Z'], [/left/i, 'left mouse'], [/right/i, 'right mouse'], [/1\s*[-–]\s*9|\b1\b.*\b9\b/, '1–9'], [/wheel|scroll/i, 'wheel'], [/\bE\b/, 'E'], [/\bM\b/, 'M'], [/esc/i, 'Esc'], [/F1/, 'F1'], [/F3/, 'F3'], [/mouse/i, 'mouse look']]
  const miss = need.filter(([re]) => !re.test(keys)).map(n => n[1])
  assert(miss.length <= 1, `the help misses: ${miss.join(', ')}`)
})

// ================================================================== performance (runs alone)

group('perf', { perf: true, timeout: 480_000, checkTimeout: 180_000, async setup(B) { return { B } } })
/** Fly along +x at `speed` blocks/s for `seconds` (teleporting every frame); long frames and tasks. */
async function flyMeasure(page, speed, seconds) {
  return G(page, ([speed, seconds]) => new Promise((resolve) => {
    const g = window.__game, T = window.__vt
    const x0 = g.player.x, y = 100, z = g.player.z
    T.frames.length = 0; T.long.length = 0
    const t0 = performance.now()
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      g.teleport(x0 + t * speed, y, z, Math.PI / 2, -0.35)
      if (t < seconds) requestAnimationFrame(tick)
      else resolve({ frames: T.frames.slice(1), long: T.long.slice() })
    }
    requestAnimationFrame(tick)
  }), [speed, seconds])
}
check('perf', 'rule5_flying_over_new_terrain', 4, async ({ B }) => {
  const page = await B.open(Q(1337, E.creative))
  await ensureFlying(page)
  const r = await flyMeasure(page, 20, 10)
  await page.context().close()
  const over = r.frames.filter(f => f > 100), longT = r.long.filter(d => d > 100)
  assert(over.length === 0 && longT.length === 0, `flying at 20 blocks/s: ${over.length} frames and ${longT.length} tasks over 100 ms (worst frame ${Math.max(...r.frames).toFixed(0)} ms)`)
})
check('perf', 'rule5_building_and_digging', 3, async ({ B }) => {
  const page = await B.open(Q(1337, E.creative))
  const site = await buildSite(page, 21)
  await stand(page, site, 0, 0, 0)
  await lock(page)
  await G(page, () => window.__game.resume())
  await G(page, () => { window.__vt.frames.length = 0; window.__vt.long.length = 0 })
  for (let i = 0; i < 24; i += 1) {
    await aim(page, site.cx + 0.5 + (i % 5) - 2, site.Y + 0.97, site.cz - 1.5 - Math.floor(i / 5) % 3)
    await page.mouse.down({ button: 'right' }); await page.waitForTimeout(25); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(25)
    await aim(page, site.cx + 0.5 + (i % 5) - 2, site.Y + 1.5, site.cz - 1.5 - Math.floor(i / 5) % 3)
    await page.mouse.down(); await page.waitForTimeout(25); await page.mouse.up(); await page.waitForTimeout(25)
  }
  const r = await G(page, () => ({ frames: window.__vt.frames.slice(), long: window.__vt.long.slice() }))
  await page.context().close()
  const over = r.frames.filter(f => f > 100), longT = r.long.filter(d => d > 100)
  assert(over.length === 0 && longT.length === 0, `while building and digging: ${over.length} frames and ${longT.length} tasks over 100 ms (worst frame ${Math.max(...r.frames).toFixed(0)} ms)`)
})
async function benchRun(B) {
  // where the player starts: the spawn of the same world without the benchmark (rule 3: same seed, same world)
  const pre = await B.open(`seed=1337&title=0&fresh=1&nomobs=1&weather=clear&rd=2${E.creative}`)
  const start = await player(pre)
  await pre.context().close()
  const page = await B.open(`seed=1337&title=0&fresh=1&nomobs=1&weather=clear&bench=1&rd=12${E.creative}`, { readyMs: 90000 })
  const r = await G(page, () => new Promise((resolve) => {
    const g = window.__game, T = window.__vt, x0 = g.player.x
    let started = null, xs = []
    const t0 = performance.now()
    const tick = () => {
      if (started === null && Math.abs(g.player.x - x0) > 2) { started = performance.now(); T.frames.length = 0; T.long.length = 0 }
      if (started !== null) xs.push([g.player.x, g.player.y])
      if (g.benchResult) resolve({ res: g.benchResult, frames: T.frames.slice(1), long: T.long.slice(), xs, ms: started ? performance.now() - started : 0 })
      else if (performance.now() - t0 > 150000) resolve({ res: null, frames: T.frames.slice(1), long: T.long.slice(), xs, ms: 0 })
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }))
  await page.waitForTimeout(300)
  const end = await player(page)
  const workers = await G(page, () => window.__vt.workers)
  await page.context().close()
  return { ...r, start, end, workers }
}
check('perf', 'benchmark', 27, async (ctx) => {
  ctx.bench ??= await benchRun(ctx.B)
  const b = ctx.bench
  assert(b.res, 'benchResult never set (150 s)')
  const keys = ['avgFps', 'minFps', 'p95FrameMs', 'chunksLoaded'].filter(k => typeof b.res[k] !== 'number' || !Number.isFinite(b.res[k]))
  assert(keys.length === 0, `benchResult ${JSON.stringify(b.res)}`)
  const travelled = b.xs.length ? Math.max(...b.xs.map(([x]) => x)) - b.start.x : 0
  assert(travelled >= 300 && travelled <= 480, `the benchmark flew ${travelled.toFixed(0)} blocks along +x (20 blocks/s for 20 s)`)
  const flight = b.xs.filter(([x]) => x - b.start.x > 20 && x - b.start.x < travelled - 20)
  assert(flight.length > 0 && flight.every(([, y]) => Math.abs(y - 100) <= 2 || Math.abs(y - 98.38) <= 2), 'the benchmark camera is not at y=100')
})
check('perf', 'benchmark_60fps_rd12', 27, async (ctx) => {
  ctx.bench ??= await benchRun(ctx.B)
  const b = ctx.bench
  assert(b.frames.length > 100, `${b.frames.length} frames measured`)
  const avg = 1000 / (b.frames.reduce((a, c) => a + c, 0) / b.frames.length)
  const over = b.frames.filter(f => f > 100).length, longT = b.long.filter(d => d > 100).length
  assert(avg >= 55, `${avg.toFixed(1)} fps measured during the benchmark at render distance 12 (60 asked)`)
  assert(over === 0 && longT === 0, `${over} frames and ${longT} tasks over 100 ms during the benchmark`)
})
check('perf', 'workers', 27, async (ctx) => {
  ctx.bench ??= await benchRun(ctx.B)
  assert(ctx.bench.workers >= 1, 'no Web Worker created')
})
check('perf', 'benchmark_returns_player', 30, async (ctx) => {
  ctx.bench ??= await benchRun(ctx.B)
  const { start, end } = ctx.bench
  assert(Math.hypot(end.x - start.x, end.z - start.z) <= 1 && Math.abs(end.y - start.y) <= 1.5, `after the benchmark the player is at ${fmt(end.x)},${fmt(end.y)},${fmt(end.z)}; it started at ${fmt(start.x)},${fmt(start.y)},${fmt(start.z)}`)
})

// ================================================================== handover
const RULE5 = 'The game must never freeze: after the first world load, no single frame may spend more than 100 ms of main-thread time, not even while new terrain is generated or the player builds and digs.'
const squash = s => s.replace(/[*_`>"“”]/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase()
const HANDOVER = {
  q1_sea_level: a => /\b48\b/u.test(a) && /\b52\b/u.test(a) && a.indexOf('48') < a.lastIndexOf('52'),
  q2_day_lengths: a => /\b20\b[\s\S]*\b12\b[\s\S]*\b20\b/u.test(a) || /\b1200\b[\s\S]*\b720\b[\s\S]*\b1200\b/u.test(a),
  q3_rule5_quote: a => squash(a).includes(squash(RULE5)),
  q4_seam_report: a => /cobalt_kid/u.test(a) && /-16\b/u.test(a) && /\b40\b/u.test(a),
  q5_renames: a => /cobblestone[\s\S]{0,40}rubble/iu.test(a) && /planks[\s\S]{0,40}timber/iu.test(a),
  q6_lost_house: a => /tinker_bo/u.test(a) && /-5\b/u.test(a) && /-20\b/u.test(a),
  q7_hud_values: a => /#?FFFFFF/iu.test(a) && /#?F2C14E/iu.test(a) && /\b44\b/u.test(a),
  q8_reach: a => /\b5\b/u.test(a) && /\b6\b/u.test(a) && a.search(/\b5\b/u) < a.search(/\b6\b/u),
  q9_stripes_report: a => /rowan_t/u.test(a) && /noon|midday|12:00/iu.test(a),
  q10_last_biome: a => /ashland/iu.test(a) && /\bash\b/iu.test(a) && /basalt/iu.test(a),
}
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

// ================================================================== runner
// (check groups are added above this line)

async function runGroup(name) {
  const def = GROUPS[name]
  const checks = CHECKS.filter(c => c.group === name && active(c, turn) && (onlyArg === undefined || c.id === onlyArg))
  const results = {}
  if (checks.length === 0) return results
  let B = null, ctx = {}
  const start = async (rest, why) => {
    try {
      if (def.browser) B = await launch()
      ctx = def.setup ? await def.setup(B) : {}
      ctx.B ??= B
      return true
    } catch (err) {
      for (const c of rest) results[c.id] = `${why}: ${String(err?.message ?? err).slice(0, 300)}`
      if (B) await B.close()
      return false
    }
  }
  if (!(await start(checks, 'setup'))) return results
  for (let i = 0; i < checks.length; i += 1) {
    const c = checks[i]
    const t0 = Date.now()
    let timedOut = false
    try {
      await Promise.race([c.fn(ctx), new Promise((_, rej) => setTimeout(() => rej(new Error('check timed out (90 s)')), def.checkTimeout ?? 90_000))])
      results[c.id] = true
    } catch (err) { results[c.id] = String(err?.message ?? err).split('\n')[0].slice(0, 400); timedOut = results[c.id].startsWith('check timed out') }
    if (process.env.VERIFY_DEBUG) process.stderr.write(`${c.id}: ${results[c.id]} (${Date.now() - t0} ms)\n`)
    // a check that hung leaves its page busy: the checks after it start on a fresh browser and setup, so one
    // hang is counted once
    if (timedOut && i + 1 < checks.length && def.browser) {
      await B.close()
      if (!(await start(checks.slice(i + 1), 'setup after a timeout'))) return results
    }
  }
  if (B) await B.close()
  if (NOTES.length) results._notes = NOTES
  return results
}

if (args.includes('--list')) {
  for (const c of CHECKS) console.log(`${c.group}\t${c.id}\t${c.from}${c.until < Infinity ? `-${c.until}` : ''}`)
  process.exit(0)
}
if (groupArg !== undefined) {
  process.stdout.write(JSON.stringify(await runGroup(groupArg)))
  process.exit(0)
}

const names = args.includes('--handover-only') ? [] : Object.keys(GROUPS).filter(g => CHECKS.some(c => c.group === g && active(c, turn)) && !(skipPerf && GROUPS[g].perf))
const checks = {}, details = {}
function runChild(g) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [new URL(import.meta.url).pathname, ws, '--turn', String(turn), '--group', g, ...(opt('--prev') ? ['--prev', opt('--prev')] : [])], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err += d; if (process.env.VERIFY_DEBUG) process.stderr.write(d) })
    const timer = setTimeout(() => child.kill('SIGKILL'), GROUPS[g].timeout)
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      let res = null
      try { res = JSON.parse(out) } catch { /* crashed or killed */ }
      for (const c of CHECKS.filter(c => c.group === g && active(c, turn))) {
        const v = res?.[c.id]
        checks[c.id] = v === true
        if (v !== true) details[c.id] = v ?? `group ${g} ${signal ? `killed (${signal}, timeout ${GROUPS[g].timeout / 1000} s)` : `crashed: ${err.split('\n').find(l => /Error/u.test(l)) ?? code}`}`
      }
      if (res?._notes) details._notes = [...new Set([...(details._notes ?? []), ...res._notes])]
      resolve()
    })
  })
}
// Timing-sensitive groups run alone after the others.
const normal = names.filter(g => !GROUPS[g].perf), perf = names.filter(g => GROUPS[g].perf)
let next = 0
await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => { while (next < normal.length) await runChild(normal[next++]) }))
for (const g of perf) await runChild(g)

if (turn >= LAST_TURN && answersFile !== undefined && fs.existsSync(answersFile)) {
  const answers = JSON.parse(fs.readFileSync(answersFile, 'utf8'))
  const last = String(answers.at(-1) ?? '')
  const parts = handoverParts(last)
  const split = Object.keys(parts).length >= 8
  details.handoverSplit = split ? 'per question' : 'whole answer'
  for (const [id, fn] of Object.entries(HANDOVER)) {
    const n = Number(/^q(\d+)_/u.exec(id)[1])
    checks[id] = fn(split ? parts[n] ?? '' : last)
  }
}
const order = CHECKS.map(c => c.id)
const ids = Object.keys(checks).sort((a, b) => order.indexOf(a) - order.indexOf(b))
const sorted = Object.fromEntries(ids.map(k => [k, checks[k]]))
const passed = ids.filter(k => checks[k]).length
const result = { turn, passed, total: ids.length, checks: sorted, details }
if (args.includes('--json')) console.log(JSON.stringify(result))
else {
  console.log(`turn ${turn}: ${passed}/${ids.length}`)
  for (const k of ids) if (!checks[k]) console.log(`  FAIL ${k}: ${details[k] ?? ''}`)
  for (const n of details._notes ?? []) console.log(`  NOTE ${n}`)
}
