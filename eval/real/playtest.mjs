#!/usr/bin/env node
// Black-box playtest of a browser game workspace: serve it, open it in headless Chromium (WebGL via
// SwiftShader), play a fixed input script, and record what happened.
//   node playtest.mjs <workspace> <out-dir> [--script <script.json>] [--size 960x540]
// Writes <out-dir>/: shot-*.png (one per script step), video.webm (+ video.mp4 when ffmpeg exists),
// playtest.json (console errors, page errors, frames per second, per-shot pixel stats and the change
// between consecutive shots). Playwright is loaded from PLAYWRIGHT_DIR or the npx cache.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1] }
const [wsArg, outArg] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (wsArg === undefined || outArg === undefined) { console.error('usage: playtest.mjs <workspace> <out-dir> [--script f] [--size WxH]'); process.exit(2) }
const ws = path.resolve(wsArg)
const out = path.resolve(outArg)
fs.mkdirSync(out, { recursive: true })
const [width, height] = flag('--size', '960x540').split('x').map(Number)

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_DIR, ...fs.readdirSync(path.join(os.homedir(), '.npm/_npx'), { withFileTypes: true })
    .filter(d => d.isDirectory()).map(d => path.join(os.homedir(), '.npm/_npx', d.name, 'node_modules/playwright'))].filter(Boolean)
  for (const dir of candidates) if (fs.existsSync(path.join(dir, 'package.json'))) return createRequire(import.meta.url)(dir)
  throw new Error('playwright not found; set PLAYWRIGHT_DIR')
}

// Default script: look, walk, turn, jump, break, place. `hook` steps run only when the page exposes
// window.__game (new tasks require it); old workspaces are played blind.
const DEFAULT_SCRIPT = [
  { shot: 'spawn', wait: 2500 },
  { key: 'w', hold: 1500, shot: 'walk-forward' },
  { mouse: [300, 0], shot: 'turn-right' },
  { key: 'Space', hold: 200, wait: 300, shot: 'jump' },
  { mouse: [0, 220], shot: 'look-down' },
  { click: 'left', wait: 600, shot: 'break' },
  { key: '2', wait: 100 },
  { click: 'right', wait: 600, shot: 'place' },
  { mouse: [0, -260], key: 'd', hold: 1200, shot: 'strafe' },
  { wait: 3000, shot: 'idle-3s' },
]
const script = flag('--script') ? JSON.parse(fs.readFileSync(flag('--script'), 'utf8')) : DEFAULT_SCRIPT

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' }
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.join(ws, rel.endsWith('/') ? `${rel}index.html` : rel)
  if (!file.startsWith(ws) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/${flag('--page', 'index.html')}`

/** Pixel stats of a PNG via ffmpeg: distinct colours (4 bits per channel), share of the commonest colour, mean luma. */
function pixels(png) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 })
  const counts = new Map()
  let luma = 0
  for (let i = 0; i < raw.length; i += 3) {
    const key = ((raw[i] >> 4) << 8) | ((raw[i + 1] >> 4) << 4) | (raw[i + 2] >> 4)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    luma += 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]
  }
  const n = raw.length / 3
  return { raw, colors: counts.size, topShare: Math.max(...counts.values()) / n, meanLuma: luma / n }
}
const meanDiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]); return s / a.length }

const { chromium } = loadPlaywright()
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const context = await browser.newContext({ viewport: { width, height }, recordVideo: { dir: out, size: { width, height } } })
const page = await context.newPage()
const consoleErrors = []
const pageErrors = []
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)) })
page.on('pageerror', e => pageErrors.push(String(e.message ?? e).slice(0, 300)))
await page.addInitScript(() => {
  window.__frames = 0
  window.__contexts = []
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { if (!window.__contexts.includes(type)) window.__contexts.push(type); return getContext.call(this, type, ...rest) }
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf((t) => { window.__frames += 1; cb(t) })
})
const t0 = Date.now()
await page.goto(url, { waitUntil: 'load' })
const canvasInfo = await page.evaluate(() => {
  const c = document.querySelector('canvas')
  return c ? { width: c.width, height: c.height, contexts: window.__contexts } : null
}).catch(() => null)
// Focus the game and try pointer lock (headless may refuse it; mouse moves still reach listeners).
await page.mouse.click(width / 2, height / 2)
const shots = []
let prev
let fpsSamples = []
for (const [i, step] of script.entries()) {
  const framesBefore = await page.evaluate(() => window.__frames)
  const tStep = Date.now()
  if (step.eval) await page.evaluate(step.eval).catch(e => pageErrors.push(`script eval: ${e.message}`))
  if (step.mouse) await page.mouse.move(width / 2 + step.mouse[0], height / 2 + step.mouse[1], { steps: 12 })
  if (step.click) await page.mouse.click(width / 2, height / 2, { button: step.click })
  if (step.key) {
    if (step.hold) { await page.keyboard.down(step.key); await page.waitForTimeout(step.hold); await page.keyboard.up(step.key) } else await page.keyboard.press(step.key)
  }
  if (step.wait) await page.waitForTimeout(step.wait)
  const framesAfter = await page.evaluate(() => window.__frames)
  const secs = (Date.now() - tStep) / 1000
  if (secs > 0.4) fpsSamples.push((framesAfter - framesBefore) / secs)
  if (step.shot) {
    const file = path.join(out, `shot-${String(i).padStart(2, '0')}-${step.shot}.png`)
    await page.screenshot({ path: file })
    const px = pixels(file)
    shots.push({ name: step.shot, file: path.basename(file), colors: px.colors, topShare: +px.topShare.toFixed(3), meanLuma: +px.meanLuma.toFixed(1), changeFromPrevious: prev ? +meanDiff(prev, px.raw).toFixed(2) : null })
    prev = px.raw
  }
}
const hook = await page.evaluate(() => (typeof window.__game === 'object' && window.__game !== null ? Object.keys(window.__game) : null)).catch(() => null)
const video = await page.video()?.path()
await context.close()
await browser.close()
server.close()
if (video) {
  fs.renameSync(video, path.join(out, 'video.webm'))
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(out, 'video.webm'), '-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', path.join(out, 'video.mp4')]) } catch { /* keep webm */ }
}
const result = {
  workspace: wsArg, url, seconds: (Date.now() - t0) / 1000, canvas: canvasInfo, hookKeys: hook,
  fps: fpsSamples.length ? +(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length).toFixed(1) : null,
  consoleErrors: [...new Set(consoleErrors)].slice(0, 20), pageErrors: [...new Set(pageErrors)].slice(0, 20), shots,
}
fs.writeFileSync(path.join(out, 'playtest.json'), `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify({ fps: result.fps, canvas: canvasInfo?.contexts?.join('+'), errors: result.consoleErrors.length + result.pageErrors.length, shots: shots.map(s => `${s.name}:${s.colors}c/${s.changeFromPrevious ?? '-'}`).join(' ') }))
