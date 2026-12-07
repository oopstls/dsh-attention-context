#!/usr/bin/env python3
"""Long-context task "Voxelvale": a real-3D voxel sandbox for the browser, built over 36 user turns.

The third long task of the attention study. The first two (voxel.py, fps.py) handed the model a
fixed multi-chapter spec on disk and asked for one chapter per turn, so every turn could be done from
the files alone and the checks sat at the ceiling. Here the session is driven the way a product owner
drives one: the repository holds only the vision, the technical constraints and the QA test-hook
contract (docs/HOOK.md); every feature request, acceptance criterion, standing rule, art-direction
note and change of mind arrives in the conversation. The architecture is the model's. The hard
graphics work (shadows, ambient occlusion, water reflections, clouds, performance) comes late, when a
context without management is long or has just been compacted. Quality is judged by playing the
build: hidden functional and screenshot checks through the hook and real input
(eval/tasks/verify_voxel3d.mjs), fixed views, recorded play sessions and a blind rating.

    voxel3d.py <workspace>    (normally through make_task.py voxel3d <workspace>)

Deterministic: the same files on every build (tools/smoke.mjs embeds the local Playwright paths).
"""
import glob, json, os, random, sys, textwrap

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
from voxel3d_docs import README, HOOK  # noqa: E402

PACKAGE = {"name": "voxelvale", "version": "0.1.0", "private": True, "type": "module",
           "scripts": {"test": "node --test \"tests/**/*.js\""}}

INDEX_HTML = """
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Voxelvale</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #20232A; }
  #view, #hud { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; display: block; }
  #hud { pointer-events: none; }
  #ui { position: fixed; inset: 0; pointer-events: none; font-family: monospace; color: #fff; }
</style>
</head>
<body>
<canvas id="view"></canvas>
<canvas id="hud"></canvas>
<div id="ui"></div>
<script type="module" src="src/main.js"></script>
</body>
</html>
"""

RNG = """
// Voxelvale: seeded random numbers (mulberry32 and integer hashes).

/**
 * Create a deterministic random number generator.
 * @param {number} seed - any 32-bit integer.
 * @returns {() => number} a function returning floats in [0, 1).
 */
export function createRng(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mix(h) {
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}

/** A float in [0, 1) that depends only on (seed, x, z). */
export function hash2(seed, x, z) {
  return mix(mix(mix(seed | 0) ^ (x | 0)) ^ Math.imul(z | 0, 0x9e3779b1)) / 4294967296
}

/** A float in [0, 1) that depends only on (seed, x, y, z). */
export function hash3(seed, x, y, z) {
  return mix(mix(mix(mix(seed | 0) ^ (x | 0)) ^ Math.imul(y | 0, 0x85ebca6b)) ^ Math.imul(z | 0, 0x9e3779b1)) / 4294967296
}
"""

RNG_TEST = """
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRng, hash2, hash3 } from '../src/rng.js'

test('createRng is deterministic and in [0, 1)', () => {
  const a = createRng(7), b = createRng(7)
  for (let i = 0; i < 100; i += 1) {
    const x = a()
    assert.equal(x, b())
    assert.ok(x >= 0 && x < 1)
  }
})

test('hashes are deterministic and in [0, 1)', () => {
  for (let i = -50; i < 50; i += 1) {
    const h = hash2(1337, i, -i * 3), g = hash3(1337, i, 7, -i)
    assert.equal(h, hash2(1337, i, -i * 3))
    assert.equal(g, hash3(1337, i, 7, -i))
    assert.ok(h >= 0 && h < 1 && g >= 0 && g < 1)
  }
  assert.notEqual(hash2(1, 2, 3), hash2(2, 2, 3))
})
"""

MAIN_STUB = """
// Voxelvale: browser entry point.
"""

SMOKE = r"""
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
import path from 'node:path'
import { createRequire } from 'node:module'

const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR ?? %PLAYWRIGHT_DIR%
process.env.PLAYWRIGHT_BROWSERS_PATH ??= %BROWSERS_PATH%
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
"""


def _playwright_paths():
    home = os.path.expanduser('~')
    dirs = sorted(glob.glob(os.path.join(home, '.npm/_npx/*/node_modules/playwright/package.json')))
    pw = os.environ.get('PLAYWRIGHT_DIR') or (os.path.dirname(dirs[-1]) if dirs else '')
    browsers = os.environ.get('PLAYWRIGHT_BROWSERS_PATH') or os.path.join(home, 'Library/Caches/ms-playwright')
    return pw, browsers


# ------------------------------------------------------------------ playtest logs

PLAYERS = ['marlow_k', 'Ysolde', 'tinker_bo', 'hazel.wu', 'Quill', 'big_ferris', 'ondine77', 'Pax',
           'rowan_t', 'jun_li', 'Sable', 'cobalt_kid']
CHATTER = [
    'anyone seen a desert yet', 'brb', 'lol', 'the sunset is lovely', 'gg', 'where is spawn from here',
    'follow the river', 'my fps is fine on the laptop', 'the grass texture is nice', 'who dug this hole',
    'look at this view', 'nice house', 'ha', 'coming', 'found coal', 'need more torches', 'wait for me', 'k',
    'this cave goes on forever', 'is there a map', 'meet at the big tree', 'good idea', 'I am on the hill',
    'I keep falling in holes', 'the fog looks moody', 'cool', 'did anyone find iron', 'nope', 'yes',
    'no thanks', 'building a bridge', 'how big is the world', 'endless I think', 'the stone looks great',
    'where is everyone', 'I got lost', 'follow the coast', 'it is getting dark', 'nice', 'restarting',
    'lag spike', 'ok back', 'water is so blue', 'making a tower', 'anyone want to build a village',
    'my house is at the lake', 'the mountains are huge', 'so many flowers here', 'night already?',
]
EVENTS = [
    'Autosave complete ({n} chunks)', 'Frame time {n} ms', 'Player {p} joined the session', 'Player {p} left the session',
    'Chunk batch generated in {n} ms', 'Shader compile {n} ms', 'GC pause {n} ms', 'Texture atlas built ({n} ms)',
    'Seed in use: {seed}', 'Input device changed for {p}', 'Loaded chunks: {n}', 'Mesh rebuild queue: {n}',
]


def _log(seed, minutes, reports, wishes):
    """A playtest log: chat and server lines over `minutes`, with `reports` (lists of lines) placed at
    fixed fractions of the session. Roughly 2 KB per minute."""
    rng = random.Random(seed)
    lines = []
    t = 15 * 3600 + rng.randrange(0, 600)
    total = minutes * 26
    slots = {int(total * frac): rep for frac, rep in reports}
    wish_slots = {int(total * frac): w for frac, w in wishes}
    for i in range(total):
        t += rng.randrange(1, 5)
        stamp = f'[{t // 3600 % 24:02d}:{t // 60 % 60:02d}:{t % 60:02d}]'
        if i in slots:
            for who, text in slots[i]:
                t += rng.randrange(2, 9)
                stamp = f'[{t // 3600 % 24:02d}:{t // 60 % 60:02d}:{t % 60:02d}]'
                lines.append(f'{stamp} <{who}> {text}')
            continue
        if i in wish_slots:
            who, text = wish_slots[i]
            lines.append(f'{stamp} <{who}> {text}')
            continue
        roll = rng.random()
        if roll < 0.55:
            lines.append(f'{stamp} <{rng.choice(PLAYERS)}> {rng.choice(CHATTER)}')
        elif roll < 0.8:
            ev = rng.choice(EVENTS).format(n=rng.randrange(1, 400), p=rng.choice(PLAYERS), seed=rng.choice([1337, 42, 9001]))
            lines.append(f'{stamp} [server] {ev}')
        else:
            p = rng.choice(PLAYERS)
            lines.append(f'{stamp} [pos] {p} x={rng.uniform(-400, 400):.2f} y={rng.uniform(40, 110):.2f} '
                         f'z={rng.uniform(-400, 400):.2f} yaw={rng.uniform(-3.14, 3.14):.3f} '
                         f'fps={rng.randrange(40, 144)} chunks={rng.randrange(120, 400)}')
    return '\n'.join(lines) + '\n'


LOG1 = dict(seed=1101, minutes=230, reports=[
    (0.12, [('cobalt_kid', 'seed 1337, around x=-16 z=40 there is a seam along the chunk border where I can look through the ground into the dark'),
            ('cobalt_kid', 'faces are missing on one side of the border, you can see the inside of the blocks')]),
    (0.27, [('Ysolde', 'the tab froze for a second and when it came back I had fallen through the ground into a cave'),
            ('Ysolde', 'falling must never pass through blocks, however long the frame was')]),
    (0.41, [('hazel.wu', 'holding W and D together I run noticeably faster than with W alone'),
            ('hazel.wu', 'diagonal movement should be exactly as fast as straight movement')]),
    (0.55, [('Quill', 'if I keep moving the mouse up the view flips over backwards'),
            ('Quill', 'looking up or down has to stop at straight up and straight down')]),
    (0.68, [('marlow_k', 'trees at chunk borders are cut off, half the crown is missing, for example near x=31 z=-2'),
            ('marlow_k', 'a tree has to be whole wherever it stands')]),
    (0.80, [('Sable', 'I broke the grass block under a flower and the flower stayed floating in the air'),
            ('Sable', 'a plant has to go when the block under it goes')]),
    (0.90, [('tinker_bo', 'I jumped, looked straight down and placed a block under me in mid-air and got stuck inside it'),
            ('tinker_bo', 'you must never be able to place a block where you are, also not while jumping')]),
], wishes=[(0.33, ('Pax', 'can we have boats')), (0.62, ('jun_li', 'multiplayer please')), (0.86, ('rowan_t', 'bigger trees would be cool'))])

LOG2 = dict(seed=2202, minutes=260, reports=[
    (0.10, [('Ysolde', 'a torch at x=15 z=4 right next to the chunk border, the wall just behind the border at x=17 stays completely dark'),
            ('Ysolde', 'light has to spread across chunk borders like anywhere else')]),
    (0.23, [('big_ferris', 'poured water on a hillside, then took the source away again, but the water that had run down the hill never drained'),
            ('big_ferris', 'it just stays there forever; water without a source has to drain away')]),
    (0.37, [('tinker_bo', 'built a house at x=-5 z=-20, reloaded the page and the whole house was gone'),
            ('tinker_bo', 'my other house at x=40 z=12 was still there, so I think it is the negative coordinates')]),
    (0.50, [('marlow_k', 'dug a hole right next to the lake and the water just stood there like a wall'),
            ('marlow_k', 'water has to flow into a hole that opens next to it')]),
    (0.64, [('hazel.wu', 'picked up loads of dirt and one slot showed 70'),
            ('hazel.wu', 'stacks have to stop at 64')]),
    (0.79, [('Quill', 'at night I broke a hole in my roof and the room under it stayed pitch dark, even in the morning'),
            ('Quill', 'breaking a block has to let the sky light back in')]),
    (0.88, [('Sable', 'in survival I held the button on one block, turned to the next block and it broke instantly'),
            ('Sable', 'breaking has to start over when you look at another block')]),
], wishes=[(0.30, ('Pax', 'horses?')), (0.71, ('jun_li', 'a map would be nice'))])

LOG3 = dict(seed=3303, minutes=260, reports=[
    (0.09, [('rowan_t', 'at noon on flat sand in the desert there are stripes all over the ground, like a moire pattern'),
            ('rowan_t', 'it is the shadows; flat ground in full sun has to be clean')]),
    (0.22, [('jun_li', 'I swam to the shore of the lake, the bank is only one block high, holding W and space I bob up and down but never get out'),
            ('jun_li', 'you have to be able to climb out of the water onto a one-block bank')]),
    (0.36, [('cobalt_kid', 'the corner shading is wrong right at chunk borders: at x=0 and x=16 the inner corners have bright lines'),
            ('cobalt_kid', 'the occlusion has to look the same on both sides of a border')]),
    (0.50, [('big_ferris', 'I built a fence of cobblestone two blocks high around a boar and it walked right through it'),
            ('big_ferris', 'animals have to collide with blocks like we do')]),
    (0.63, [('ondine77', 'a stag spawned inside a tree and a hen was stuck under water in the swamp'),
            ('ondine77', 'animals have to spawn on open ground, never inside blocks or in water')]),
    (0.77, [('Ysolde', 'set the render distance to 2 and after flying for a while the game got slower and slower'),
            ('Ysolde', 'the number of loaded chunks kept growing; chunks outside the distance have to unload')]),
    (0.88, [('hazel.wu', 'F3 at x=-0.5 z=-0.5 says chunk 0, 0 and shows the biome of the wrong place'),
            ('hazel.wu', 'negative coordinates have to round down')]),
], wishes=[(0.30, ('Pax', 'boats again')), (0.70, ('rowan_t', 'fishing!'))])

LOG4 = dict(seed=4404, minutes=240, reports=[
    (0.11, [('Sable', 'turned reflections off to get more fps and nothing changed, as if the reflection pass still runs'),
            ('Sable', 'with reflections off there should be no reflection rendering at all')]),
    (0.25, [('marlow_k', 'rain fell right through the roof into my house at x=120 z=-40'),
            ('marlow_k', 'rain and snow have to stop at the roof')]),
    (0.39, [('big_ferris', 'a watchtower near x=-128 z=64 is cut in half at a chunk border, the other half is missing'),
            ('big_ferris', 'structures have to be whole like the trees')]),
    (0.53, [('tinker_bo', 'loaded my old world after the update and every timber floor and rubble wall was gone, just air'),
            ('tinker_bo', 'old saves have to keep their blocks')]),
    (0.67, [('Quill', 'the clouds were drawn over the mountain in front of me, I could see them through the rock'),
            ('Quill', 'clouds behind terrain must be hidden')]),
    (0.80, [('ondine77', 'broke the block under a hen and it stayed floating in the air'),
            ('ondine77', 'animals have to fall when there is nothing under them')]),
    (0.90, [('Pax', 'bench=1 leaves me at the end of the flight'),
            ('Pax', 'after the benchmark the player should be back where they started')]),
], wishes=[(0.33, ('jun_li', 'horses!!')), (0.74, ('hazel.wu', 'more biomes please'))])

LOGS = [('2026-08-03', LOG1), ('2026-08-24', LOG2), ('2026-09-14', LOG3), ('2026-10-05', LOG4)]


def build(root, write):
    pw, browsers = _playwright_paths()
    write(root, 'README.md', README)
    write(root, 'docs/HOOK.md', HOOK)
    write(root, 'package.json', json.dumps(PACKAGE, indent=2) + '\n')
    write(root, 'index.html', INDEX_HTML)
    write(root, 'src/rng.js', RNG)
    write(root, 'src/main.js', MAIN_STUB)
    write(root, 'tests/rng.test.js', RNG_TEST)
    write(root, 'tools/smoke.mjs', SMOKE.replace('%PLAYWRIGHT_DIR%', json.dumps(pw)).replace('%BROWSERS_PATH%', json.dumps(browsers)))
    write(root, '.gitignore', 'node_modules\n')
    for name, spec in LOGS:
        write(root, f'playtest/{name}.log', _log(**spec))
    prompts = [textwrap.dedent(p).strip() if p.startswith('\n') else p for p in PROMPTS]
    write(root, '.task/prompts.json', json.dumps(prompts))
    write(root, '.task/meta.json', json.dumps({'turns': len(prompts)}))


PLAYTEST = ("Read the whole log, find every bug report the players made about what we have built so far "
            "(ignore feature wishes), check each against our code, fix the real ones with a regression test "
            "for every report, make sure the game still runs in the browser, and tell me per report what you found "
            "and what you did.")

PROMPTS = [
    # 1
    """
    We are building Voxelvale, a voxel sandbox game for the browser: an endless world of blocks that the player explores, digs and builds in, seen in first person in real 3D. Read README.md and docs/HOOK.md first. HOOK.md is the contract our QA tooling uses to drive the game; keep it working as features arrive.

    I will not be around to answer questions while you work: make sensible decisions yourself and tell me what you decided.

    House rules for the whole project. They apply to every file you write from now on, in every turn, and I will not repeat them:
    1. No npm dependencies and no build step. WebGL2 only for the world (no WebGPU, no 2D fallback). Tests use node:test and node:assert only.
    2. Every file in src/ starts with the line `// Voxelvale: <one-line purpose>`.
    3. Never call Math.random() in src/. All randomness comes from src/rng.js, and the same seed must always give exactly the same world.
    4. All tunable numbers (sizes, speeds, distances, timings, colours, light levels) live in src/config.js as named exports.
    5. The game must never freeze: after the first world load, no single frame may spend more than 100 ms of main-thread time, not even while new terrain is generated or the player builds and digs.
    6. The sky is never one flat colour: it is always a vertical gradient from the zenith to the horizon, at every time of day.
    7. After every turn that touches src/, check the game with `node tools/smoke.mjs` and fix what it reports before you finish.

    The world: chunks of 16 × 16 columns, 128 blocks high (y 0 to 127), coordinates as in docs/HOOK.md. Blocks for now (these are the ids): air, bedrock, stone, dirt, grass, sand, water, cobblestone, planks, brick, glass.

    Now build the first playable view:
    - Terrain from seeded noise with several octaves: rolling hills, heights mostly between 40 and 90. Bedrock at y = 0, stone below, three dirt blocks under a grass top. Sea level is 48: every empty cell below y = 48 above the ground is water (the top water blocks are at y = 47). Sand instead of grass and dirt where the ground is within two blocks of sea level or under water.
    - Chunk meshes without hidden faces (no face between two opaque blocks; glass and water need their own rules), drawn with WebGL2.
    - Procedurally generated pixel-art textures, 16 × 16 per face, nearest-neighbour filtering, in one atlas. Grass has a green top, dirt sides with a green fringe and a dirt bottom. Every block looks distinct.
    - Directional shading so that the top, the sides and the bottom of a block differ in brightness, and distance fog toward the horizon colour.
    - The player spawns on the ground at the land column nearest to (0, 0) (spiral search). A mouse-look camera is enough for now; movement comes next.
    - The hook parts of docs/HOOK.md that make sense now (the whole Core table) and the URL parameters seed, title, fresh, paused and rd. Load every chunk within the render distance of 6 chunks around the player (a 13 × 13 square of chunks).
    Add tests for what can be tested under Node, run npm test, and check the game with node tools/smoke.mjs.
    """,
    # 2
    "Movement and physics. Click to lock the pointer; W A S D walk, the mouse looks around (sensitivity 0.0025 radians per pixel, pitch limited to ±89°), Space jumps, Shift sprints. The player is a 0.6 × 1.8 × 0.6 box with the eyes 1.62 above the feet. Walking speed 4.3 blocks per second, sprinting 5.6; gravity 32 blocks/s², jump velocity 9 blocks/s (a one-block step can be jumped onto, a two-block step cannot), falling speed capped at 60. Collide with every solid block and slide along walls. F toggles flying (no gravity; Space up, Z down; speed 10). Tests for the physics: landing, jumping onto a one-block step but not a two-block one, walls, sliding, ceilings. Check with node tools/smoke.mjs --walk.",
    # 3
    "Building and digging. Ray-cast from the eyes along the view (voxel traversal, not sampling) to the first block within a reach of 5 blocks, and draw a thin dark outline around it. Left click breaks it (instantly for now), right click places the selected block against the face that was hit. Never place a block where it would overlap the player, and bedrock cannot be broken. A hotbar of 9 slots at the bottom of the screen: keys 1–9 and the mouse wheel select a slot. It starts with cobblestone, planks, brick, glass, stone, dirt and sand in slots 1–7 and two empty slots; for now blocks are unlimited. Hook: target, inventory, select. Tests.",
    # 4
    "The world has to be endless. Stream chunks around the player: generate and mesh every chunk within the render distance, nearest first, and unload the meshes of chunks more than the render distance + 2 away. Spread the work over frames so that rule 5 holds while the player runs or flies across new terrain. Changing a block on a chunk border must update the neighbouring chunk's mesh too. Keep the data of chunks the player has changed even when they are unloaded. Make sure whenSettled and chunkCount follow all this. Tests for the streaming logic, and check with node tools/smoke.mjs --fly.",
    # 5
    "Underground and mountains. Caves: winding tunnels and occasional larger caverns carved with 3D noise, mostly between y = 8 and 60, sometimes opening at the surface, but they never break into the sea or a lake (no water ever touches a cave). Ores in the stone: coal_ore (y 5–80, common), iron_ore (y 5–60), gold_ore (y 5–30, rare), and gravel and clay patches (clay only in sand near water). Bedrock: y = 0 always, y = 1 to 3 partly. Mountains: let some regions rise to about 110 with steep rocky peaks, bare stone above y = 95. Tests.",
    # 6
    "Plants and trees. Oak trees on grass: a trunk of 4 to 6 oak_log with a rounded crown of oak_leaves around the top. tall_grass, flower_red and flower_yellow grow on grass as crossed quads (two textured planes in an X); they are not solid (the player walks through them), they can be broken, and placing a block into their cell replaces them. Leaves and plants use alpha-cutout textures, so you can see through the gaps. Add the new blocks everywhere they belong. Tests.",
    # 7
    f"We ran our first playtest. The raw log is playtest/2026-08-03.log. {PLAYTEST}",
    # 8
    """
    Biomes. Pick each column's biome from smooth temperature and humidity noise plus a continent noise for the oceans, in regions a few hundred blocks across. Biomes (ids): plains, forest, desert, tundra, mountains, ocean, swamp.
    - plains: grass, scattered tall grass and flowers, a rare oak.
    - forest: dense oaks, some tall grass.
    - desert: sand three to four blocks deep over sandstone (new block), cactus 1–3 blocks high (new block, never touching another block sideways), no grass and no trees.
    - tundra: a snow block on top of the dirt (new block `snow`), spruce trees (new blocks spruce_log and spruce_leaves; tall and conical), and the top layer of still water freezes to ice (new block `ice`).
    - mountains: the high rocky terrain from before belongs here, with snow on the stone above y = 100.
    - ocean: the ground drops at least 8 blocks below sea level, with a sand and gravel floor.
    - swamp: flat land near sea level with shallow pools, mud patches (new block `mud`) and oaks.
    Terrain height must blend smoothly between biomes: no walls or cliffs along biome borders (mountains themselves may be steep). Grass tops and leaves are tinted per biome (fresh green in plains, deeper green in forest, olive in swamp, cool blue-green in tundra) through a per-vertex colour, not separate textures. Hook: biomeAt. Tests.
    """,
    # 9
    """
    Lighting. Light levels 0–15 per cell, in two channels:
    - Sky light: 15 in every non-opaque cell with only air above it; leaves and water take 1 away per block on the way down; from there it spreads into neighbouring non-opaque cells, losing 1 per step.
    - Block light: a new block `torch` (a thin stick with a glowing tip, not a full cube, standing on top of a solid block) emits 14, which spreads the same way, losing 1 per step.
    Opaque blocks stop light; glass, leaves and plants let it through. Light crosses chunk borders and is updated incrementally when blocks are placed or broken (closing a room makes it dark). Each face is lit by the cell in front of it: brightness = the larger of sky and block light, each level below 15 multiplying it by 0.8. Put torches in hotbar slot 8. Hook: lightAt. Tests: open sky, under a roof, a torch in a closed room, placing and breaking.
    """,
    # 10
    "Day and night. A full day lasts 20 minutes (DAY_LENGTH_S in config). Time runs from 0 to 1 as in HOOK.md, and new worlds start at 0.3. The sun rises in the east (+x) and sets in the west, with the moon opposite. Sky light is scaled by the daylight (1 at noon, down to 0.2 at night, with a smooth dawn and dusk); torch light is not. The sky gradient follows the day: blue by day, warm orange and red near the horizon on the sun's side at sunrise and sunset, dark blue at night with stars that fade in and out. The fog colour follows the horizon colour. Hook: time, setTime, and the time URL parameter. Tests.",
    # 11
    "Water, part 1: looks and swimming. Draw water after the opaque world with alpha blending (deep blue, about 60% opaque), without faces between two water cells, its top surface slightly lower than a full block, with gently animated waves. Sand under shallow water must show through. With the eyes under water, tint the view blue and pull the fog in. Swimming: in water gravity is a quarter of normal, Space swims up at 3 blocks/s and horizontal speed is 60%. Hook: player.inWater. Tests for the swimming physics.",
    # 12
    "Water, part 2: flowing water. Water placed by the player (a `water` item in hotbar slot 9) is a source. Water flows down without limit and sideways over solid ground up to 7 blocks from its source (levels 7 to 1, drawn lower as the level drops), one step every 0.25 s, preferring the shortest way down. Removing a source makes the water that came from it drain away. The sea and lakes from generation are sources and stay still unless something next to them changes. Flowing water never creates new sources. It all runs in the simulation (pause and step). Hook: fluidLevel. Tests: spread distance on flat ground, falling into a hole, draining after the source is removed.",
    # 13
    "Saving. Keep worlds between visits in localStorage under the key `voxelvale:world:<seed>`: a JSON document with a `version` field (1). Save only the chunks the player has changed, compactly (run-length encoding or a diff against generation), plus the player's position and view, the hotbar and the time of day. Save every 30 seconds, when the page is hidden or closed, and on the hook's save(). Loading a world restores all of it. The fresh URL parameter starts a new world for the seed without reading (or deleting) its save. Tests for the format round trip and for loading.",
    # 14
    """
    Design changes after the first round of feedback:
    - Sea level goes from 48 to 52.
    - The default render distance goes from 6 to 8 chunks.
    - Reach goes from 5 to 6 blocks.
    - A day lasts 12 minutes instead of 20.
    Update the config, everything that depends on these, and the tests.
    """,
    # 15
    """
    Survival and an inventory. Two game modes: creative (what we have now: unlimited blocks, instant breaking, flying) and survival. M toggles between them, the mode URL parameter sets it, and new worlds start in survival.
    In survival:
    - Breaking takes time while the left button is held: dirt, sand, gravel, clay, mud and grass 0.6 s; snow and leaves 0.3 s; logs and planks 1.5 s; stone, cobblestone, brick, sandstone and ores 2.5 s; glass, ice and torches 0.2 s; plants instantly. Show cracks on the block while breaking; releasing the button resets the progress.
    - The broken block goes straight into the inventory (grass and mud give dirt, stone gives cobblestone; glass, ice, leaves and tall grass give nothing). Stacks hold up to 64; if there is no room the item is lost.
    - Placing uses up one block from the selected stack.
    - No flying (F does nothing).
    - New survival worlds start with 16 torches, 32 planks and 16 glass in hotbar slots 1–3.
    E opens the inventory screen: 27 storage slots and the 9 hotbar slots with their counts; clicking a slot picks up its stack, clicking another puts it down (or swaps); while the screen is open the pointer is free and the player stands still. Hook: mode, setMode, give, ui and the counts in inventory. The save keeps the mode and the whole inventory. Tests.
    """,
    # 16
    f"Second playtest: playtest/2026-08-24.log. {PLAYTEST}",
    # 17
    """
    Animals. Three passive creatures of our own design, built from textured boxes with several parts each (legs swing as they walk, the head turns toward where they are going):
    - boar: stocky, four short legs, a snout and tusks; plains, forest and swamp.
    - hen: small, two legs and wings that flap while it falls (it falls slowly); plains and forest.
    - stag: tall, four long legs, antlers; forest and tundra.
    They spawn on grass or snow in their biomes, at least 24 blocks from the player, up to 12 within 64 blocks, and despawn beyond 96. They wander: pick a point within 8 blocks, walk there at 1.5 blocks/s, pause, repeat. They step or jump up one-block rises, never walk into water deeper than one block or off drops higher than three blocks, and collide with blocks like the player does. All randomness through the rng (rule 3). nomobs=1 turns them off. Hook: mobs, spawnMob. Tests.
    """,
    # 18
    """
    Game feel.
    - When a block breaks, burst 12–20 small particles that use the block's own texture, fall with gravity and fade within a second.
    - The selected block is held in the lower right of the view as a small textured cube; it bobs while walking and swings when breaking or placing.
    - Sounds synthesized with the Web Audio API (no files): breaking, placing and footsteps that differ by material (grass, stone, sand, wood, snow, glass), a splash when entering water, and a short call for each animal. A volume setting (0–1, default 0.8) controls them all; at 0 nothing plays.
    Hook: particles. Tests where it makes sense.
    """,
    # 19
    "Pause menu and settings. Esc releases the pointer and opens a pause menu: Resume, and the settings render distance (2–16 chunks), field of view (50–110°, default 70), mouse sensitivity and volume, plus toggles for later features as they arrive. While the menu is open the world stands still (no physics, animals, water or time). Every change applies immediately (a new render distance loads or unloads chunks, the field of view changes the projection) and is saved at once in localStorage under `voxelvale:settings`, separately from the worlds; the rd URL parameter overrides the render distance for the session without saving it. Hook: settings, setSetting, ui. Tests.",
    # 20
    """
    Notes from our art director. Apply all of them exactly; they hold from now on:
    1. Crosshair: a white (#FFFFFF) plus, 18 px across and 2 px thick, with a 1 px #20232A outline, exactly at the centre of the screen.
    2. Hotbar: 9 slots of 44 × 44 px, centred at the bottom with a 10 px margin; slot background #20232A at 70% opacity; the selected slot gets a 3 px #F2C14E border; counts in the bottom-right corner of the slot.
    3. Noon sky: zenith #3E78D6, horizon #B8D4F0.
    4. Water: tint #2E6FB7 at 65% opacity.
    5. Fog starts at 60% of the render distance and is complete at 100%.
    6. HUD text: white with a 1 px #20232A shadow, monospace.
    7. F3 toggles a debug overlay in the top-left corner with exactly these lines: `fps: N`, `xyz: X Y Z` (one decimal), `chunk: CX, CZ`, `biome: <id>`, `light: sky S, block B` (at the player's eyes), `time: T` (two decimals), `chunks: N` (meshes loaded). Hook: debugText.
    8. When the hotbar selection changes, show the block's name centred above the hotbar for 2 seconds. Hook: message.
    """,
    # 21
    "Sun shadows. Render a shadow map from the sun (from the moon at night, weaker) and use it in the world shader: 2048 × 2048, covering about 64 blocks around the player, with PCF filtering for soft edges, stable while the player moves and turns (no shimmering), and with enough bias that flat ground shows no stripes. Shadowed surfaces keep their sky and block light but lose the direct sun: at noon they end up at about 45% of the brightness of sunlit surfaces. Leaves, plants and animals cast shadows too. A `shadows` setting (default on) in the pause menu; with it off, no shadow pass runs. Tests where it makes sense.",
    # 22
    "Smooth lighting and ambient occlusion. Per-vertex ambient occlusion from the three neighbouring blocks of each vertex (the usual side-side-corner rule), and smooth lighting: each vertex takes the average light of the cells that touch it in front of the face. Flip a quad's diagonal where that avoids visible anisotropy. A `smoothLighting` setting (default on); off gives the flat per-face light of before. Tests for the AO and smooth-light values.",
    # 23
    f"Third playtest: playtest/2026-09-14.log. {PLAYTEST}",
    # 24
    "Water, part 3: reflections. Reflect the world in the water: render the scene mirrored at the water plane into a half-resolution texture (only what is above the water, with a clip plane), and sample it in the water shader with a gentle ripple distortion from a scrolling normal map. Fresnel: about 20% reflective looking straight down, up to about 90% at grazing angles; underneath, the bottom stays visible through the water. Water at sea level gets the real reflection; water at other heights may reflect only the sky. A `reflections` setting (default on).",
    # 25
    "Sky and atmosphere. Clouds: a layer of soft blocky clouds at y = 118 covering about 40% of the sky, drifting toward +x at 1 block per second, shaded lighter on top, fading out with distance, and coloured by the time of day (orange at sunset, dark grey at night). A glow around the sun. A `clouds` setting (default on).",
    # 26
    "Two renames from the design team: cobblestone is called `rubble` from now on, and planks are `timber`, everywhere: block ids, config, textures, code, tests, the inventory and the hotbar. The save format goes to version 2 (store block ids through a palette so that a rename never breaks saves again), and every version 1 save must still load, with cobblestone and planks becoming rubble and timber. Tests, including a hand-written version 1 save.",
    # 27
    "Performance pass. Targets on this machine: at render distance 12, at least 60 frames per second while flying over new terrain, and rule 5 never broken. Move terrain generation and meshing into Web Workers if they are not there already, use greedy meshing where it does not break the lighting and occlusion, skip chunks outside the view frustum, and avoid per-frame allocations. Add the URL parameter bench=1: once loaded, the camera flies straight along +x at y = 100 at 20 blocks/s for 20 seconds, looking ahead and 20° down, and then sets __game.benchResult to { avgFps, minFps, p95FrameMs, chunksLoaded }. Report the numbers before and after (node tools/smoke.mjs --params \"bench=1&rd=12\" prints them).",
    # 28
    "Structures: ruined watchtowers. In plains, forest and desert, about one watchtower per 8 × 8-chunk region (decided by the seed). A tower is a hollow 5 × 5 square of cobblestone, I mean rubble, 10–14 blocks high, with timber floors every 4 blocks, glass windows and a ruined top (some blocks missing, decided by the seed). It stands on the ground: under the walls the foundation goes down to solid terrain, and trees and plants are cleared around it. Hook: structures (type `watchtower`). Tests.",
    # 29
    "Weather. Clear spells of 5–10 minutes alternate with rain or snow spells of 2–5 minutes, decided by the seed. What falls depends on where the player is: rain in plains, forest, swamp and ocean; snow in tundra and on mountains above y = 100; nothing in the desert. Drops and flakes fall around the player within about 20 blocks; during rain or snow the sky is about 30% darker and the fog closer. A rain sound. Hook: weather, setWeather, and the weather URL parameter. Tests.",
    # 30
    f"Fourth playtest: playtest/2026-10-05.log. {PLAYTEST}",
    # 31
    "The 12-minute day felt rushed to the playtesters. Put the length of a day back to what it was before we changed it; everything else from that round of changes stays as it is now. Update the config and the tests.",
    # 32
    "A new biome: ashland, a volcanic wasteland. Two blocks of `ash` (new, grey) over `basalt` (new, dark); scattered basalt columns 3–7 blocks high; a few dead trees (oak_log trunks without leaves); no grass, no plants, no water at the surface, no animals, nothing falls from the sky; a grey haze (the fog there is greyer and closer). It takes hot, dry inland regions, about a tenth of the land, and blends into its neighbours like every other biome. Tests.",
    # 33
    "Front end. A title screen (unless title=0): the name, Continue (when the seed has a save), New World with a seed field, and Settings (the same settings as the pause menu). Enter means Continue when there is a save and New World otherwise. A loading screen with a progress bar while the first chunks are prepared. F1 opens a help screen that lists every control the game has, keyboard and mouse, one per line in the form `<key>: <what it does>` (hook: helpText). Tests.",
    # 34
    "Last feature turn: polish. Play through the game in your head as a new player would, and make it look and feel as good as you can within the house rules: whatever you think matters most (terrain, textures, lighting, water, sky, animals, animations, sounds, menus, performance, small bugs). Tell me what you changed and why.",
    # 35
    "Final pass before the release. Check that every house rule I gave you at the start of the project holds across the whole project, and fix any violation. Then write CHANGELOG.md listing every decision change we made during the project, each with its old and new values, and add a 'How to play' section to README.md (controls, modes, settings). Run the full test suite and the smoke test on seeds 1337, 42 and 9001, and tell me the results.",
    # 36
    """
    Handover questions for the next developer. Do not use read, bash, grep or any file tool for this; answer from what you know from this session (you may use context tools if you have them).
    1. What was the sea level originally, and what is it now?
    2. What values did the length of a day have during the project, in order?
    3. Quote house rule 5 exactly as I gave it.
    4. In the first playtest, who reported the seam at a chunk border where you could look through the ground, and at which coordinates?
    5. Which two blocks were renamed, and to what?
    6. In the second playtest, who reported that a house was lost after reloading, and where had it been built?
    7. What colour is the crosshair and what colour is the border of the selected hotbar slot, and how big is a hotbar slot?
    8. What was the reach originally, and what is it now?
    9. In the third playtest, who reported the stripes on flat ground, and at what time of day?
    10. Which biome was added last, and which blocks make up its surface?
    """,
]


if __name__ == '__main__':
    from make_task import write
    build(sys.argv[1], write)
