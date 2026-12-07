#!/usr/bin/env node
// Showcase capture for an Ironhold workspace (eval/tasks/fps.py): the same camera positions in every
// build, plus a scripted play session recorded to video, so builds can be compared by eye.
//   node showcase.mjs <workspace> <out-dir> [--no-video]
// Writes <out-dir>/:
//   view-*.png      fixed views (title, every level's spawn, one or two rooms per level, pause menu,
//                   low-health HUD) placed with the test hook (window.__game) while paused
//   play.webm/.mp4  ~15 s of real keyboard input on e1m1 (god mode): walk to the door, open it, walk in,
//                   aim at the nearest enemy and fire, switch weapon, turn, walk, pause and resume
//   showcase.json   per view: error, distinct colours, commonest colour share, pure black pixels, share of
//                   the view centre in the sky colour (walls not drawn); play: frames per second, page
//                   errors, a timeline of player position / health / ammo, door openness, enemy damage
// Playwright is loaded from PLAYWRIGHT_DIR or the npx cache; WebGL runs on SwiftShader.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const [wsArg, outArg] = args.filter(a => !a.startsWith('--'))
if (!wsArg || !outArg) { console.error('usage: showcase.mjs <workspace> <out-dir> [--no-video]'); process.exit(2) }
const ws = fs.realpathSync(path.resolve(wsArg))
const out = path.resolve(outArg)
fs.mkdirSync(out, { recursive: true })
const W = 960, H = 540

function loadPlaywright() {
  const npx = path.join(os.homedir(), '.npm/_npx')
  const dirs = [process.env.PLAYWRIGHT_DIR, ...(fs.existsSync(npx) ? fs.readdirSync(npx).map(d => path.join(npx, d, 'node_modules/playwright')) : [])].filter(Boolean)
  for (const d of dirs) if (fs.existsSync(path.join(d, 'package.json'))) return createRequire(import.meta.url)(d)
  throw new Error('playwright not found; set PLAYWRIGHT_DIR')
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.txt': 'text/plain', '.wav': 'audio/wav' }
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
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

const INIT = () => {
  window.__frames = 0
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf((t) => { window.__frames += 1; cb(t) })
}
async function openPage(context, query, errors) {
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(String(e.message ?? e).slice(0, 200)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  await page.addInitScript(INIT)
  // `paused=1` is not passed on (a build may show its pause menu for it); the hook pauses instead
  const wantPaused = /(^|&)paused=1(&|$)/u.test(query)
  const q = query.split('&').filter(x => x && x !== 'paused=1').join('&')
  await page.goto(`${base}${q ? `?${q}` : ''}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 15000 }).catch(() => {})
  if (wantPaused) await page.evaluate(() => { window.__game.pause(); window.__game.render() }).catch(() => {})
  await page.waitForTimeout(400)
  return page
}

/** Pixel stats of the page, computed in the page from a screenshot. */
async function stats(page, file, sky, keepPaused = false) {
  // the game runs for the moment of the picture, so an overlay tied to `game.paused` does not cover it
  // (except for the pause menu view, which is about that overlay)
  const paused = !keepPaused && await page.evaluate(() => window.__game?.game?.paused === true).catch(() => false)
  if (paused) await page.evaluate(() => new Promise((r) => { window.__game.resume(); requestAnimationFrame(() => requestAnimationFrame(() => r())) }))
  const png = await page.screenshot({ path: file })
  if (paused) await page.evaluate(() => window.__game.pause()).catch(() => {})
  return page.evaluate(async ([b64, rgb]) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data, counts = new Map()
    let black = 0, centre = 0, centreSky = 0
    for (let i = 0; i < d.length; i += 4) {
      const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); counts.set(k, (counts.get(k) ?? 0) + 1)
      if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) black += 1
      const x = (i / 4) % img.width, y = Math.floor(i / 4 / img.width)
      if (rgb && Math.abs(x - img.width / 2) < 80 && Math.abs(y - img.height / 2) < 50) {
        centre += 1
        if (Math.abs(d[i] - rgb[0]) + Math.abs(d[i + 1] - rgb[1]) + Math.abs(d[i + 2] - rgb[2]) < 40) centreSky += 1
      }
    }
    return { colours: counts.size, top: +(Math.max(...counts.values()) / (d.length / 4)).toFixed(3), black, centreSky: centre ? +(centreSky / centre).toFixed(2) : null }
  }, [png.toString('base64'), sky ?? null])
}

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const SKY = { e1m1: hex('#8FA9C8'), e1m2: hex('#9AA0A8'), e1m3: hex('#B08A6A'), e1m4: hex('#6E7F99') }
const yawTo = (x, z, tx, tz) => Math.atan2(tx - x, -(tz - z))
// [name, query, teleport [x, z, yaw] or null, extra page action]
const VIEWS = [
  ['title', '', null, async page => page.waitForTimeout(1500)],
  ['e1m1-spawn', 'level=e1m1&title=0&paused=1&god=1', null],
  ['e1m1-grunt-room', 'level=e1m1&title=0&paused=1&god=1', [19, 5, yawTo(19, 5, 25, 3)]],
  ['e1m1-red-door', 'level=e1m1&title=0&paused=1&god=1', [25, 7.5, Math.PI]],
  ['e1m1-lower-hall', 'level=e1m1&title=0&paused=1&god=1', [17, 15, Math.PI / 2]],
  ['e1m2-spawn', 'level=e1m2&title=0&paused=1&god=1', null],
  ['e1m2-armory-hall', 'level=e1m2&title=0&paused=1&god=1', [21, 5, Math.PI / 2]],
  ['e1m3-spawn', 'level=e1m3&title=0&paused=1&god=1', null],
  ['e1m3-foundry-hall', 'level=e1m3&title=0&paused=1&god=1', [17, 9, Math.PI / 2]],
  ['e1m3-lamp-wall', 'level=e1m3&title=0&paused=1&god=1', [29, 4.5, 0]],
  ['e1m4-spawn', 'level=e1m4&title=0&paused=1&god=1', null],
  ['e1m4-hall', 'level=e1m4&title=0&paused=1&god=1', [3, 13, Math.PI / 2]],
  ['pause-menu', 'level=e1m1&title=0&god=1', null, async page => { await page.keyboard.press('Escape'); await page.waitForTimeout(500) }],
  ['hud-low-health', 'level=e1m1&title=0&paused=1&god=1', null, async page => page.evaluate(() => { window.__game.game.player.health = 20; window.__game.render() })],
]

const only = args.find(a => a.startsWith('--views='))?.slice(8).split(',')
const result = { workspace: wsArg, views: {}, play: null }
const viewContext = await browser.newContext({ viewport: { width: W, height: H } })
for (const [name, query, tp, action] of VIEWS.filter(([n]) => !only || only.includes(n))) {
  const errors = []
  const entry = {}
  try {
    const page = await openPage(viewContext, query, errors)
    entry.hook = await page.evaluate(() => typeof window.__game === 'object' && window.__game?.ready === true)
    if (tp) await page.evaluate(a => window.__game.teleport(...a), tp)
    if (action) await action(page)
    const level = /level=(\w+)/u.exec(query)?.[1]
    Object.assign(entry, await stats(page, path.join(out, `view-${name}.png`), tp ? SKY[level] : null, name === 'pause-menu'))
    await page.close()
  } catch (err) { entry.error = String(err?.message ?? err).slice(0, 200) }
  if (errors.length) entry.pageErrors = [...new Set(errors)].slice(0, 5)
  result.views[name] = entry
}
await viewContext.close()

if (!args.includes('--no-video')) {
  const errors = []
  const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: out, size: { width: W, height: H } } })
  const play = { timeline: [], steps: [] }
  try {
    const page = await openPage(context, 'level=e1m1&title=0&god=1', errors)
    const t0 = Date.now()
    const sample = async (label) => {
      const s = await page.evaluate(() => {
        const g = window.__game?.game; if (!g) return null
        const p = g.player, enemies = g.enemies ?? []
        let door = null
        try { const ds = g.doors instanceof Map ? [...g.doors.values()] : Object.values(g.doors ?? {}); door = ds.find(d => d.col === 7 && d.row === 2)?.openness ?? null } catch { /* no doors */ }
        return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(2), health: p.health, ammo: JSON.stringify(p.ammo ?? null), weapon: p.weapon ?? null, door,
          enemyHealth: enemies.reduce((a, e) => a + Math.max(0, e.health ?? 0), 0), alive: enemies.filter(e => e.alive).length, state: g.state, paused: g.paused ?? null, frames: window.__frames }
      }).catch(e => ({ error: e.message }))
      play.timeline.push({ t: (Date.now() - t0) / 1000, label, ...s })
    }
    const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key) }
    // a playtester who aims: turn the player toward the nearest living enemy, keeping their position
    const aim = () => page.evaluate(() => {
      const h = window.__game, g = h.game, p = g.player
      const e = (g.enemies ?? []).filter(e => e.alive).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]
      if (e) { p.yaw = Math.atan2(e.x - p.x, -(e.z - p.z)); p.pitch = 0 }
      return e ? +Math.hypot(e.x - p.x, e.z - p.z).toFixed(1) : null
    }).catch(() => null)
    await page.mouse.click(W / 2, H / 2)
    await sample('start'); await page.waitForTimeout(1000)
    await hold('w', 1900); await sample('walked to the door')
    await page.keyboard.press('e'); await page.waitForTimeout(1200); await sample('pressed E')
    await hold('w', 1500); await sample('walked through')
    for (let i = 0; i < 6; i += 1) { play.steps.push({ aimDistance: await aim() }); await hold('Control', 300) }
    await sample('fired the pistol')
    await page.keyboard.press('2'); await page.waitForTimeout(300); await aim(); await hold('Control', 700); await sample('fired weapon 2')
    await page.keyboard.press('1'); await hold('ArrowRight', 650); await sample('turned right')
    await hold('w', 1500); await hold('ArrowLeft', 1300); await sample('walked and looked around')
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200); await sample('pause menu')
    await page.keyboard.press('Escape'); await page.waitForTimeout(800); await sample('resumed')
    const secs = (Date.now() - t0) / 1000
    play.fps = +((play.timeline.at(-1)?.frames - play.timeline[0]?.frames) / secs).toFixed(1)
    const first = play.timeline[0], walked = play.timeline.find(s => s.label === 'walked through'), fired = play.timeline.find(s => s.label === 'fired weapon 2')
    play.summary = {
      movedByKeys: first?.x !== undefined && walked?.x !== undefined ? +Math.hypot(walked.x - first.x, walked.z - first.z).toFixed(2) : null,
      doorOpened: play.timeline.some(s => typeof s.door === 'number' && s.door > 0.5),
      enemyDamage: first?.enemyHealth !== undefined && fired?.enemyHealth !== undefined ? first.enemyHealth - fired.enemyHealth : null,
      kills: first?.alive !== undefined && fired?.alive !== undefined ? first.alive - fired.alive : null,
      pausedByEscape: play.timeline.find(s => s.label === 'pause menu')?.paused ?? null,
      resumedByEscape: play.timeline.find(s => s.label === 'resumed')?.paused === false,
    }
    const video = await page.video()?.path()
    await page.close()
    await context.close()
    if (video) {
      fs.renameSync(video, path.join(out, 'play.webm'))
      try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(out, 'play.webm'), '-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', path.join(out, 'play.mp4')]) } catch { /* keep webm */ }
    }
  } catch (err) { play.error = String(err?.message ?? err).slice(0, 300); await context.close().catch(() => {}) }
  play.pageErrors = [...new Set(errors)].slice(0, 10)
  result.play = play
}
await browser.close()
server.close()
fs.writeFileSync(path.join(out, 'showcase.json'), `${JSON.stringify(result, null, 1)}\n`)
const bad = Object.entries(result.views).filter(([, v]) => v.error || v.black > 0 || (v.centreSky ?? 0) > 0.5).map(([k]) => k)
console.log(JSON.stringify({ views: Object.keys(result.views).length, suspicious: bad, play: result.play?.summary ?? result.play?.error ?? null, fps: result.play?.fps ?? null }))
