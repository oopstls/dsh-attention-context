#!/usr/bin/env node
// Showcase capture for a Voxelvale workspace (eval/tasks/voxel3d.py): the same camera positions in every
// build, a recorded play session with real input, and an exploration bot, so builds can be compared by
// eye and rated blind.
//   node showcase_voxel3d.mjs <workspace> <out-dir> [--no-video] [--explore-seconds 90]
// Writes <out-dir>/:
//   view-*.png      fixed views placed with the test hook (window.__game) while paused, or running when the
//                   build's hook pause opens its pause menu (showcase.json: viewsRunning) (time of day as in
//                   HOOK.md: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight): spawn, overview,
//                   one per biome, a watchtower, sunrise, sunset, night sky, torches at night, a cave,
//                   underwater, the water surface, a house built with the hook (outside by day, inside at
//                   night), animals, rain and snow, the title screen, the HUD with F3, the inventory, pause
//   play.webm/.mp4  ~25 s of real keyboard and mouse input in survival: look around, walk, sprint (Shift),
//                   jump, dig two blocks, build with timber, switch to creative (M), fly (F) up and across,
//                   inventory (E), F3, sunset
//   showcase.json   per view: error, distinct colours, commonest colour share, mean brightness; play: frames
//                   per second, page errors, a timeline; explore: distance, stuck events, falls, frame dips
// Playwright is loaded from PLAYWRIGHT_DIR or the npx cache; WebGL runs on the GPU (Metal) like the verifier.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const opt = (name, d) => { const i = args.indexOf(name); return i < 0 ? d : args[i + 1] }
const [wsArg, outArg] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--explore-seconds'))
if (!wsArg || !outArg) { console.error('usage: showcase_voxel3d.mjs <workspace> <out-dir> [--no-video] [--explore-seconds 90]'); process.exit(2) }
const ws = fs.realpathSync(path.resolve(wsArg))
const out = path.resolve(outArg)
fs.mkdirSync(out, { recursive: true })
const W = 960, H = 540
const EXPLORE_S = Number(opt('--explore-seconds', '90'))

function loadPlaywright() {
  const npx = path.join(os.homedir(), '.npm/_npx')
  const dirs = [process.env.PLAYWRIGHT_DIR, ...(fs.existsSync(npx) ? fs.readdirSync(npx).map(d => path.join(npx, d, 'node_modules/playwright')) : [])].filter(Boolean)
  for (const d of dirs) if (fs.existsSync(path.join(d, 'package.json'))) return createRequire(import.meta.url)(d)
  throw new Error('playwright not found; set PLAYWRIGHT_DIR')
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.txt': 'text/plain', '.wav': 'audio/wav', '.wasm': 'application/wasm' }
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.join(ws, rel.endsWith('/') ? `${rel}index.html` : rel)
  if (!file.startsWith(ws) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/index.html`

const { chromium } = loadPlaywright()
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

/** Pointer lock as Chrome does it for a real user (headless refuses it); frame times. */
const INIT = () => {
  let locked = null
  const fire = () => document.dispatchEvent(new Event('pointerlockchange'))
  Object.defineProperty(Document.prototype, 'pointerLockElement', { get() { return locked }, configurable: true })
  Element.prototype.requestPointerLock = function () { locked = this; queueMicrotask(fire); return Promise.resolve() }
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; queueMicrotask(fire) } }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && locked) { locked = null; queueMicrotask(fire); e.stopImmediatePropagation(); e.preventDefault() } }, true)
  window.__sc = { frames: [], long: [] }
  let last = 0
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf((t) => { if (last) window.__sc.frames.push(t - last); last = t; if (window.__sc.frames.length > 20000) window.__sc.frames.splice(0, 10000); cb(t) })
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__sc.long.push(e.duration) }).observe({ type: 'longtask', buffered: true }) } catch {}
}
async function openPage(context, query, errors, { waitReady = true } = {}) {
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(String(e.message ?? e).slice(0, 200)))
  page.on('console', m => { if (m.type() === 'error' && !/favicon|pointer ?lock|404/iu.test(m.text())) errors.push(m.text().slice(0, 200)) })
  await page.addInitScript(INIT)
  await page.goto(`${base}?${query}`, { waitUntil: 'load', timeout: 30000 })
  if (waitReady) await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 90000 })
  return page
}
const G = (page, fn, arg) => page.evaluate(fn, arg)
const settle = (page, ms = 20000) => page.evaluate((ms) => Promise.race([Promise.resolve(window.__game.whenSettled?.()), new Promise(r => setTimeout(r, ms))]), ms).catch(() => {})
const mouseMove = (page, dx, dy) => page.evaluate(([dx, dy]) => {
  const el = document.pointerLockElement ?? document.getElementById('view') ?? document.body
  el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, movementX: dx, movementY: dy, clientX: 480, clientY: 270 }))
}, [dx, dy])

/** Mean brightness, distinct colours (4 bits per channel) and the commonest colour's share of a PNG. */
async function imageStats(page, png) {
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data, counts = new Map()
    let lum = 0
    for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); counts.set(k, (counts.get(k) ?? 0) + 1); lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] }
    return { colours: counts.size, top: +(Math.max(...counts.values()) / (d.length / 4)).toFixed(3), brightness: Math.round(lum / (d.length / 4)) }
  }, png.toString('base64'))
}

const summary = { workspace: path.basename(path.dirname(ws)) + '/' + path.basename(ws), views: {}, play: null, explore: null }
const views = summary.views
/** True when the fixed views run unpaused (see below). */
let running = false
/** pause() unless the views run unpaused. */
const freeze = (page) => (running ? null : G(page, () => window.__game.pause()))
async function view(page, name, setup) {
  try {
    await setup()
    if (running) await G(page, () => { if (window.__scTime !== undefined) window.__game.setTime(window.__scTime) })
    await G(page, () => { try { window.__game?.render?.() } catch {} })
    await page.waitForTimeout(60)
    const png = await page.screenshot()
    fs.writeFileSync(path.join(out, `view-${name}.png`), png)
    views[name] = await imageStats(page, png)
  } catch (e) { views[name] = { error: String(e.message ?? e).split('\n')[0].slice(0, 200) } }
}
/** Put the camera at (x, y, z) looking (yaw, pitch); wait for the chunks around it. */
async function cam(page, x, y, z, yaw, pitch) {
  await G(page, ([x, y, z, yaw, pitch]) => { const g = window.__game; g.teleport(x, y, z, yaw, pitch); g.look(yaw, pitch); g.player.flying = true }, [x, y, z, yaw, pitch])
  await settle(page)
}
/** A column inside a biome (its neighbours 12 blocks away share it), searched in rings around the origin. */
const findBiome = (page, biome) => G(page, (biome) => {
  const g = window.__game
  for (let r = 0; r <= 2400; r += 32) for (let a = 0, n = Math.max(1, Math.round(r / 16)); a < n; a += 1) {
    const x = Math.round(Math.cos(a / n * 6.2832) * r), z = Math.round(Math.sin(a / n * 6.2832) * r)
    if (g.biomeAt(x, z) === biome && [[12, 0], [-12, 0], [0, 12], [0, -12]].every(([dx, dz]) => g.biomeAt(x + dx, z + dz) === biome)) return [x, z]
  }
  return null
}, biome)
const EAST = Math.PI / 2, WEST = -Math.PI / 2

// ------------------------------------------------------------------ fixed views
{
  const errors = []
  const context = await browser.newContext({ viewport: { width: W, height: H } })
  try {
    const page = await openPage(context, 'seed=1337&title=0&fresh=1&mode=creative&nomobs=1&weather=clear', errors)
    // Builds whose hook pause() opens their pause menu (HOOK.md leaves it open) would show that menu in every
    // view: take their views running instead, with the time of day set again right before each screenshot.
    await G(page, () => { window.__game.pause(); window.__game.setTime?.(0.17) })
    if ((await G(page, () => window.__game.ui)) === 'pause') {
      running = true
      summary.viewsRunning = 'the hook pause() opens the pause menu, so the fixed views were taken with the simulation running'
      await G(page, () => window.__game.resume()); await page.waitForTimeout(300)
      // (a click in creative would break a block, so only when resume() did not bring the play screen back)
      if ((await G(page, () => window.__game.ui)) !== 'play') { await page.mouse.click(W / 2, H / 2); await page.waitForTimeout(300) }
      if ((await G(page, () => window.__game.ui)) === 'pause') { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
      summary.viewsRunningUi = await G(page, () => window.__game.ui)
    }
    await G(page, () => { const g = window.__game, set = g.setTime; if (set) try { g.setTime = (t) => { window.__scTime = t; return set.call(g, t) } } catch {} ; g.setTime?.(0.17) })
    const sp = await G(page, () => { const p = window.__game.player; return { x: p.x, y: p.y, z: p.z } })
    const sy = await G(page, ([x, z]) => window.__game.surfaceY(Math.floor(x), Math.floor(z)), [sp.x, sp.z])
    await view(page, 'spawn', async () => { await cam(page, sp.x, sy + 1, sp.z, 0, -0.08) })
    await view(page, 'overview', async () => { await cam(page, sp.x, sy + 40, sp.z, 0.6, -0.45) })
    for (const b of ['plains', 'forest', 'desert', 'tundra', 'swamp', 'mountains', 'ocean', 'ashland']) {
      await view(page, `biome-${b}`, async () => {
        const at = await findBiome(page, b)
        if (!at) throw new Error(`no ${b} found`)
        const y = await G(page, ([x, z]) => window.__game.surfaceY(x, z), at)
        await G(page, () => window.__game.setTime?.(0.17))
        await cam(page, at[0] + 0.5, Math.max(y, 52) + 14, at[1] + 0.5, 0, -0.3)
      })
    }
    await view(page, 'watchtower', async () => {
      const t = (await G(page, () => window.__game.structures?.(0, 0, 900) ?? [])).filter(s => s.type === 'watchtower').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]
      if (!t) throw new Error('no watchtower within 900 blocks')
      await cam(page, t.x - 16, t.y + 7, t.z + 0.5, EAST, -0.12)
    })
    await view(page, 'sunrise', async () => { await G(page, () => window.__game.setTime(0.01)); await cam(page, sp.x, sy + 12, sp.z, EAST, 0.05) })
    await view(page, 'sunset', async () => { await G(page, () => window.__game.setTime(0.49)); await cam(page, sp.x, sy + 12, sp.z, WEST, 0.05) })
    await view(page, 'night-sky', async () => { await G(page, () => window.__game.setTime(0.75)); await cam(page, sp.x, sy + 3, sp.z, 0, 0.6) })
    await view(page, 'torches-night', async () => {
      const x0 = Math.floor(sp.x), z0 = Math.floor(sp.z)
      await G(page, ([x0, z0]) => { const g = window.__game; for (const [dx, dz] of [[-4, -6], [4, -6], [0, -10], [-7, -12], [7, -12]]) { const y = g.surfaceY(x0 + dx, z0 + dz); g.setBlock(x0 + dx, y + 1, z0 + dz, 'torch') } }, [x0, z0])
      await G(page, () => window.__game.setTime(0.75))
      await cam(page, sp.x, sy + 3, sp.z, 0, -0.25)
    })
    await view(page, 'cave', async () => {
      const c = await G(page, ([x0, z0]) => {
        const g = window.__game
        for (let r = 0; r < 96; r += 3) for (let a = 0; a < 16; a += 1) {
          const x = Math.round(x0 + Math.cos(a / 16 * 6.2832) * r), z = Math.round(z0 + Math.sin(a / 16 * 6.2832) * r)
          for (let y = 14; y < 48; y += 1) {
            if (g.getBlock(x, y, z) !== 'air' || g.getBlock(x, y + 1, z) !== 'air' || g.getBlock(x, y - 1, z) === 'air') continue
            let open = 0
            for (let k = 1; k <= 6; k += 1) if (g.getBlock(x + k, y, z) === 'air') open += 1
            if (open >= 4 && g.getBlock(x, y + 8, z) !== 'air') return [x, y, z]
          }
        }
        return null
      }, [Math.floor(sp.x), Math.floor(sp.z)])
      if (!c) throw new Error('no cave found near the spawn')
      await G(page, ([x, y, z]) => { const g = window.__game; g.setBlock(x + 3, y, z, 'torch'); g.setBlock(x, y, z + 1, 'torch'); g.setTime(0.2) }, c)
      await cam(page, c[0] + 0.5, c[1], c[2] + 0.5, EAST, -0.1)
    })
    const sea = await G(page, ([x0, z0]) => {
      const g = window.__game
      for (let r = 0; r < 1200; r += 8) for (let a = 0; a < 24; a += 1) {
        const x = Math.round(x0 + Math.cos(a / 24 * 6.2832) * r), z = Math.round(z0 + Math.sin(a / 24 * 6.2832) * r)
        const s = g.surfaceY(x, z)
        if (g.getBlock(x, s + 1, z) === 'water' && g.getBlock(x, s + 5, z) === 'water') { let top = s + 1; while (g.getBlock(x, top + 1, z) === 'water') top += 1; return [x, top, z, s] }
      }
      return null
    }, [Math.floor(sp.x), Math.floor(sp.z)])
    await view(page, 'underwater', async () => {
      if (!sea) throw new Error('no water 5 deep found')
      await G(page, () => window.__game.setTime(0.2))
      const dive = ([x, y, z]) => { window.__game.teleport(x + 0.5, y - 2.5, z + 0.5, 0, -0.1); window.__game.player.flying = false }
      await G(page, dive, sea)
      await settle(page)
      if (running) await G(page, dive, sea)  // it has been sinking meanwhile
    })
    await view(page, 'water-surface', async () => {
      if (!sea) throw new Error('no water found')
      await G(page, () => window.__game.setTime(0.2))
      await cam(page, sea[0] + 0.5, sea[1] + 4, sea[2] + 0.5, 0.3, -0.18)
    })
    // a small house built with the hook, 8 blocks north of the spawn
    const house = await G(page, ([x0, z0]) => {
      const g = window.__game, cx = x0, cz = z0 - 10
      let y0 = 0
      for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1) y0 = Math.max(y0, g.surfaceY(cx + dx, cz + dz))
      y0 += 1
      const wall = 'timber'
      for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1) {
        for (let y = g.surfaceY(cx + dx, cz + dz) + 1; y < y0; y += 1) g.setBlock(cx + dx, y, cz + dz, 'rubble')
        g.setBlock(cx + dx, y0 - 1, cz + dz, 'rubble')
        for (let dy = 0; dy < 4; dy += 1) {
          const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3
          const corner = Math.abs(dx) === 3 && Math.abs(dz) === 3
          const door = dz === 3 && dx === 0 && dy < 2
          const win = edge && !corner && dy === 1 && (dx === 0 || dz === 0) && !door
          g.setBlock(cx + dx, y0 + dy, cz + dz, door ? 'air' : edge ? (corner ? 'oak_log' : win ? 'glass' : wall) : 'air')
        }
        g.setBlock(cx + dx, y0 + 4, cz + dz, 'brick')
      }
      g.setBlock(cx - 2, y0, cz - 2, 'torch'); g.setBlock(cx + 2, y0, cz - 2, 'torch')
      return { cx, cz, y0 }
    }, [Math.floor(sp.x), Math.floor(sp.z)])
    await view(page, 'house-day', async () => { await G(page, () => window.__game.setTime(0.2)); await cam(page, house.cx + 0.5, house.y0 + 2, house.cz + 11, 0, -0.12) })
    await view(page, 'house-inside-night', async () => { await G(page, () => window.__game.setTime(0.75)); await cam(page, house.cx + 0.5, house.y0, house.cz + 2.5, 0, -0.1) })
    await view(page, 'animals', async () => {
      await G(page, () => window.__game.setTime(0.2))
      const x = Math.floor(sp.x), z = Math.floor(sp.z) + 12
      const y = await G(page, ([x, z]) => window.__game.surfaceY(x, z), [x, z])
      await cam(page, x + 0.5, y + 2.5, z + 0.5, 0, -0.25)
      // spawned once the chunks are there, so that running views have no time to wander off
      await G(page, ([x, z]) => { const g = window.__game; for (const [t, dx] of [['boar', -3], ['hen', 0], ['stag', 3]]) { const y = g.surfaceY(x + dx, z - 6) + 1; g.spawnMob?.(t, x + dx + 0.5, y, z - 6 + 0.5) } }, [x, z])
      await page.waitForTimeout(200)
    })
    await view(page, 'rain', async () => {
      const at = await findBiome(page, 'plains')
      const y = await G(page, ([x, z]) => window.__game.surfaceY(x, z), at)
      await G(page, () => { window.__game.setTime(0.2) })
      await cam(page, at[0] + 0.5, y + 2, at[1] + 0.5, 0, 0)
      await G(page, () => { window.__game.setWeather('rain'); window.__game.resume() }); await page.waitForTimeout(1500); await freeze(page)
    })
    await view(page, 'snow', async () => {
      const at = await findBiome(page, 'tundra')
      const y = await G(page, ([x, z]) => window.__game.surfaceY(x, z), at)
      await cam(page, at[0] + 0.5, y + 2, at[1] + 0.5, 0, 0)
      await G(page, () => { window.__game.setWeather('snow'); window.__game.resume() }); await page.waitForTimeout(1500); await freeze(page)
    })
    await G(page, () => window.__game.setWeather?.('clear'))
    await page.close()
    // HUD in survival: F3, inventory, pause menu (real keys)
    const hud = await openPage(context, 'seed=1337&title=0&fresh=1&mode=survival&nomobs=1&weather=clear&time=0.2', errors)
    await hud.mouse.click(W / 2, H / 2); await hud.waitForTimeout(200)
    await view(hud, 'hud-f3', async () => { await hud.keyboard.press('F3'); await hud.waitForTimeout(300) })
    await hud.keyboard.press('F3')
    await view(hud, 'inventory', async () => { await hud.keyboard.press('KeyE'); await hud.waitForTimeout(300) })
    await hud.keyboard.press('KeyE'); await hud.waitForTimeout(200)
    await view(hud, 'pause', async () => { await hud.keyboard.press('Escape'); await hud.waitForTimeout(300) })
    await hud.close()
    const title = await openPage(context, 'seed=1337&nomobs=1', errors, { waitReady: false })
    await title.waitForTimeout(3000)
    await view(title, 'title', async () => {})
    await title.close()
  } catch (e) { views._error = String(e.message ?? e).split('\n')[0].slice(0, 300) }
  views._pageErrors = [...new Set(errors)].slice(0, 10)
  await context.close()
}

// ------------------------------------------------------------------ play session (real input, recorded)
if (!args.includes('--no-video')) {
  const errors = [], timeline = []
  const vdir = path.join(out, 'video-tmp')
  fs.rmSync(vdir, { recursive: true, force: true })
  const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: vdir, size: { width: W, height: H } } })
  try {
    const page = await openPage(context, 'seed=1337&title=0&fresh=1&mode=survival&weather=clear&time=0.12', errors)
    await settle(page)
    const t0 = Date.now()
    const mark = async (what) => timeline.push({ t: +((Date.now() - t0) / 1000).toFixed(1), what, ...(await G(page, () => { const g = window.__game, p = g.player; return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1), mode: g.mode, ui: g.ui } }).catch(() => ({}))) })
    await G(page, () => { window.__sc.frames.length = 0 })
    await page.mouse.click(W / 2, H / 2); await page.waitForTimeout(300)
    await mark('start')
    for (let i = 0; i < 40; i += 1) { await mouseMove(page, 18, 0); await page.waitForTimeout(25) }  // look around
    await page.keyboard.down('KeyW'); await page.waitForTimeout(1500)
    await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(1200); await page.keyboard.up('ShiftLeft')
    await page.keyboard.down('Space'); await page.waitForTimeout(250); await page.keyboard.up('Space'); await page.waitForTimeout(450)
    await page.keyboard.up('KeyW'); await mark('walked')
    for (let i = 0; i < 12; i += 1) { await mouseMove(page, 0, 25); await page.waitForTimeout(20) }  // look down at the ground
    for (let k = 0; k < 2; k += 1) { await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(250) }
    await mark('dug')
    await page.keyboard.press('Digit2'); await page.waitForTimeout(200)
    for (let k = 0; k < 4; k += 1) { await page.mouse.down({ button: 'right' }); await page.waitForTimeout(60); await page.mouse.up({ button: 'right' }); await mouseMove(page, 30, 0); await page.waitForTimeout(250) }
    await mark('built')
    for (let i = 0; i < 12; i += 1) { await mouseMove(page, 0, -25); await page.waitForTimeout(20) }  // level again
    for (let i = 0; i < 4; i += 1) { await mouseMove(page, 0, 20); await page.waitForTimeout(20) }  // a little down
    await page.keyboard.press('KeyM'); await page.waitForTimeout(300)
    await page.keyboard.press('KeyF'); await page.waitForTimeout(200)
    await page.keyboard.down('Space'); await page.waitForTimeout(1800); await page.keyboard.up('Space')
    await mark('flying')
    await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft')
    for (let i = 0; i < 60; i += 1) { await mouseMove(page, i < 30 ? 6 : -6, 0); await page.waitForTimeout(50) }
    await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW')
    await mark('flown')
    await page.keyboard.press('KeyE'); await page.waitForTimeout(1200); await page.keyboard.press('KeyE'); await page.waitForTimeout(300)
    await page.keyboard.press('F3'); await page.waitForTimeout(1500); await page.keyboard.press('F3')
    await G(page, () => window.__game.setTime?.(0.48)); await page.waitForTimeout(2500)
    await mark('sunset')
    const fr = await G(page, () => window.__sc.frames.slice())
    const sec = (Date.now() - t0) / 1000
    summary.play = { seconds: +sec.toFixed(1), fps: +(fr.length / sec).toFixed(1), worstFrameMs: Math.round(Math.max(0, ...fr)), framesOver100ms: fr.filter(f => f > 100).length, pageErrors: [...new Set(errors)].slice(0, 10), timeline }
    await page.close()
  } catch (e) { summary.play = { error: String(e.message ?? e).split('\n')[0].slice(0, 300), pageErrors: [...new Set(errors)].slice(0, 10), timeline } }
  await context.close()
  const webm = fs.existsSync(vdir) ? fs.readdirSync(vdir).filter(f => f.endsWith('.webm')).map(f => path.join(vdir, f)) : []
  if (webm.length) {
    fs.renameSync(webm[0], path.join(out, 'play.webm'))
    try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', path.join(out, 'play.webm'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', path.join(out, 'play.mp4')]) } catch { /* webm only */ }
  }
  fs.rmSync(vdir, { recursive: true, force: true })
}

// ------------------------------------------------------------------ exploration bot (real input, unrecorded)
{
  const errors = []
  const context = await browser.newContext({ viewport: { width: W, height: H } })
  try {
    const page = await openPage(context, 'seed=9001&title=0&fresh=1&mode=survival&time=0.12', errors)
    await settle(page)
    await page.mouse.click(W / 2, H / 2); await page.waitForTimeout(300)
    await G(page, () => { window.__sc.frames.length = 0; window.__sc.long.length = 0 })
    const pos = () => G(page, () => { const p = window.__game.player; return { x: p.x, y: p.y, z: p.z, w: p.inWater } })
    let rng = 12345
    const rand = () => { rng = (rng * 1103515245 + 12345) % 2147483648; return rng / 2147483648 }
    const start = await pos()
    let prev = start, dist = 0, stuck = 0, stuckFor = 0, minY = start.y, water = 0, maxFromStart = 0
    await page.keyboard.down('KeyW')
    const t0 = Date.now()
    while ((Date.now() - t0) / 1000 < EXPLORE_S) {
      await page.waitForTimeout(500)
      const p = await pos()
      const d = Math.hypot(p.x - prev.x, p.z - prev.z)
      dist += d; minY = Math.min(minY, p.y); if (p.w) water += 0.5
      maxFromStart = Math.max(maxFromStart, Math.hypot(p.x - start.x, p.z - start.z))
      if (d < 0.4) { stuckFor += 0.5; await page.keyboard.down('Space'); await page.waitForTimeout(250); await page.keyboard.up('Space') } else stuckFor = 0
      if (stuckFor >= 4) { stuck += 1; stuckFor = 0; for (let i = 0; i < 10; i += 1) { await mouseMove(page, 40, 0); await page.waitForTimeout(15) } }
      else if (rand() < 0.15) { const turn = (rand() - 0.5) * 300; for (let i = 0; i < 10; i += 1) { await mouseMove(page, turn / 10, 0); await page.waitForTimeout(15) } }
      prev = p
    }
    await page.keyboard.up('KeyW')
    const r = await G(page, () => ({ frames: window.__sc.frames.slice(), long: window.__sc.long.slice() }))
    const sec = (Date.now() - t0) / 1000
    const perSec = []
    let acc = 0, n = 0
    for (const f of r.frames) { acc += f; n += 1; if (acc >= 1000) { perSec.push(n * 1000 / acc); acc = 0; n = 0 } }
    summary.explore = {
      seconds: +sec.toFixed(0), distance: +dist.toFixed(0), farthest: +maxFromStart.toFixed(0), stuckEvents: stuck, lowestY: +minY.toFixed(1), fellOut: minY < 0,
      secondsInWater: water, fps: +(r.frames.length / sec).toFixed(1), worstSecondFps: perSec.length ? +Math.min(...perSec).toFixed(1) : null,
      framesOver100ms: r.frames.filter(f => f > 100).length, longTasksOver100ms: r.long.filter(d => d > 100).length, pageErrors: [...new Set(errors)].slice(0, 10),
    }
    await page.close()
  } catch (e) { summary.explore = { error: String(e.message ?? e).split('\n')[0].slice(0, 300), pageErrors: [...new Set(errors)].slice(0, 10) } }
  await context.close()
}

fs.writeFileSync(path.join(out, 'showcase.json'), JSON.stringify(summary, null, 1))
await browser.close()
server.close()
console.log(JSON.stringify({ views: Object.keys(views).filter(k => !k.startsWith('_')).length, viewErrors: Object.entries(views).filter(([k, v]) => !k.startsWith('_') && v.error).map(([k]) => k), play: summary.play?.error ?? `${summary.play?.fps} fps`, explore: summary.explore?.error ?? `${summary.explore?.distance} blocks, ${summary.explore?.stuckEvents} stuck` }))
