#!/usr/bin/env node
// Voxelvale smoke test: serve the workspace, open the game in headless Chromium (WebGL2 on the GPU)
// and report what happened. It does not judge the game; it tells you whether it runs.
//
//   node tools/smoke.mjs [--seed 1337] [--params "time=0.75&rd=4"] [--walk] [--fly] [--shot out.png]
//
// --walk  holds W for one second (real keyboard input) and reports how far the player moved.
// --fly   moves the player along +x at 30 blocks/s for 8 s (hook teleport) and reports long frames.
// With bench=1 in --params it waits for __game.benchResult and prints it.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

// (the task builder writes this machine's Playwright paths here; the reference looks them up)
const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR ?? (() => { const npx = path.join(os.homedir(), '.npm/_npx'); const d = fs.existsSync(npx) ? fs.readdirSync(npx).map(x => path.join(npx, x, 'node_modules/playwright')).filter(x => fs.existsSync(path.join(x, 'package.json'))) : []; return d.at(-1) ?? 'playwright' })()
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(os.homedir(), 'Library/Caches/ms-playwright')
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.css': 'text/css', '.png': 'image/png', '.wasm': 'application/wasm' }
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.join(root, rel === '/' ? 'index.html' : rel)
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const query = `seed=${opt('--seed') ?? '1337'}&title=0&fresh=1${opt('--params') ? `&${opt('--params')}` : ''}`
const url = `http://127.0.0.1:${server.address().port}/index.html?${query}`
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT_DIR)
const gpu = process.env.SMOKE_GPU === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal']
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...gpu, '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const consoleErrors = [], pageErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => pageErrors.push(String(e.stack ?? e.message ?? e)))
await page.addInitScript(() => {
  window.__frames = 0
  window.__frameTimes = []
  window.__long = []
  let last = 0
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf((t) => { window.__frames += 1; if (last) window.__frameTimes.push(t - last); last = t; cb(t) })
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) window.__long.push(e.duration) }).observe({ type: 'longtask', buffered: true }) } catch {}
})
const out = []
out.push(`smoke: index.html?${query}`)
const t0 = Date.now()
try {
  await page.goto(url, { waitUntil: 'load', timeout: 20000 })
  const ready = await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 45000 }).then(() => true, () => false)
  out.push(`hook: ${ready ? `ready after ${((Date.now() - t0) / 1000).toFixed(1)} s` : await page.evaluate(() => window.__game === undefined ? 'missing (window.__game undefined)' : 'present but never ready')}`)
  if (ready) {
    const settled = await page.evaluate(() => Promise.race([Promise.resolve(window.__game.whenSettled?.()).then(() => 'settled'), new Promise(r => setTimeout(() => r('timeout'), 30000))])).catch(e => `error: ${e.message}`)
    out.push(`whenSettled: ${settled} (${((Date.now() - t0) / 1000).toFixed(1)} s after load)`)
  }
  await page.evaluate(() => { window.__frameTimes.length = 0; window.__long.length = 0 })
  const f0 = await page.evaluate(() => window.__frames)
  await page.waitForTimeout(3000)
  const f1 = await page.evaluate(() => window.__frames)
  const info = await page.evaluate(() => {
    const h = window.__game, p = h?.player
    const safe = (f) => { try { return f() } catch (e) { return `error: ${e.message}` } }
    return {
      ui: h?.ui, seed: h?.seed,
      player: p ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, onGround: p.onGround, inWater: p.inWater } : null,
      chunks: typeof h?.chunkCount === 'function' ? safe(() => h.chunkCount()) : null,
      stats: typeof h?.stats === 'function' ? safe(() => h.stats()) : null,
      time: h?.time,
      biome: typeof h?.biomeAt === 'function' && p ? safe(() => h.biomeAt(Math.floor(p.x), Math.floor(p.z))) : undefined,
      below: typeof h?.getBlock === 'function' && p ? safe(() => h.getBlock(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z))) : undefined,
      frameMax: Math.max(0, ...window.__frameTimes), long: window.__long.filter(d => d > 100).length,
    }
  })
  out.push(`ui: ${info.ui}; seed: ${info.seed}; time: ${info.time ?? '-'}`)
  if (info.player) out.push(`player: x=${info.player.x?.toFixed?.(2)} y=${info.player.y?.toFixed?.(2)} z=${info.player.z?.toFixed?.(2)} yaw=${info.player.yaw?.toFixed?.(3)} pitch=${info.player.pitch?.toFixed?.(3)} onGround=${info.player.onGround} inWater=${info.player.inWater}; standing on: ${info.below ?? '-'}${info.biome ? `; biome: ${info.biome}` : ''}`)
  out.push(`chunks with meshes: ${JSON.stringify(info.chunks)}; stats(): ${JSON.stringify(info.stats)}`)
  out.push(`frames per second (3 s, measured here): ${((f1 - f0) / 3).toFixed(1)}; longest frame ${info.frameMax.toFixed(0)} ms; main-thread tasks over 100 ms: ${info.long}`)
  const png = await page.screenshot()
  if (opt('--shot')) fs.writeFileSync(opt('--shot'), png)
  const stats = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data; const counts = new Map(); let lum = 0
    for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); counts.set(k, (counts.get(k) ?? 0) + 1); lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] }
    const px = (x, y) => { const i = (y * img.width + x) * 4; return '#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('') }
    return { colours: counts.size, top: Math.max(...counts.values()) / (d.length / 4), lum: lum / (d.length / 4), topPx: px(img.width >> 1, 4), midPx: px(img.width >> 1, img.height >> 1), lowPx: px(img.width >> 1, img.height - 60) }
  }, png.toString('base64'))
  out.push(`view: ${stats.colours} distinct colours (4-bit), the largest single colour covers ${(stats.top * 100).toFixed(0)}% of the screen, mean brightness ${stats.lum.toFixed(0)}/255; pixel at top centre ${stats.topPx}, centre ${stats.midPx}, lower centre ${stats.lowPx}`)
  if (args.includes('--walk') && info.player) {
    await page.mouse.click(480, 270)
    const p1 = await page.evaluate(() => { const p = window.__game.player; return { x: p.x, z: p.z } })
    await page.keyboard.down('w'); await page.waitForTimeout(1000); await page.keyboard.up('w')
    await page.waitForTimeout(200)
    const p2 = await page.evaluate(() => { const p = window.__game.player; return { x: p.x, z: p.z } })
    out.push(`walk (hold W 1 s): moved ${Math.hypot(p2.x - p1.x, p2.z - p1.z).toFixed(2)} blocks`)
  }
  if (args.includes('--fly') && info.player) {
    const r = await page.evaluate(async () => {
      const h = window.__game, p = h.player
      window.__frameTimes.length = 0; window.__long.length = 0
      const x0 = p.x, y = Math.max(p.y + 20, 100), z = p.z, t0 = performance.now()
      await new Promise((resolve) => {
        const tick = () => { const t = (performance.now() - t0) / 1000; h.teleport(x0 + 30 * t, y, z, Math.PI / 2, -0.35); if (t < 8) setTimeout(tick, 50); else resolve() }
        tick()
      })
      return { frameMax: Math.max(0, ...window.__frameTimes), slow: window.__frameTimes.filter(f => f > 100).length, frames: window.__frameTimes.length, long: window.__long.filter(d => d > 100).length, chunks: typeof h.chunkCount === 'function' ? h.chunkCount() : null }
    })
    out.push(`fly (+x at 30 blocks/s for 8 s): ${r.frames} frames, longest ${r.frameMax.toFixed(0)} ms, frames over 100 ms: ${r.slow}, main-thread tasks over 100 ms: ${r.long}; chunks with meshes after: ${r.chunks}`)
  }
  if (/(^|&)bench=1/.test(opt('--params') ?? '')) {
    const res = await page.waitForFunction(() => window.__game?.benchResult ?? null, null, { timeout: 90000 }).then(h => h.jsonValue(), () => 'no benchResult within 90 s')
    out.push(`benchResult: ${JSON.stringify(res)}`)
  }
} catch (error) {
  out.push(`smoke failed: ${error.message}`)
}
out.push(`page errors: ${pageErrors.length}`)
for (const e of [...new Set(pageErrors)].slice(0, 8)) out.push(`  ${e.split('\n').slice(0, 4).join('\n  ')}`)
out.push(`console errors: ${consoleErrors.length}`)
for (const e of [...new Set(consoleErrors)].slice(0, 8)) out.push(`  ${e.slice(0, 400)}`)
console.log(out.join('\n'))
await browser.close()
server.close()
