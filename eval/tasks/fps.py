#!/usr/bin/env python3
"""Long-context task "Ironhold": a WebGL2 first-person shooter built over 36 user turns.

The second, harder long task of the attention study (the first, voxel.py, stayed near the ceiling for
every arm and never had to be played). Here the game itself is the product: the browser client
exists from turn 4 on and must keep working after every turn, and quality is judged by hidden logic
checks (eval/tasks/verify_fps.mjs) and by playing the build in a headless browser through the test
hook the spec requires (screenshots, video, input-driven checks).

What makes it long and attention-heavy: 18 spec chapters, five large playtest logs with bug reports
buried in chat noise (and details the handover asks about), eleven decision changes including a
partial revert and a rename across code, tests and level files, six house rules stated once in chat
(one of them visual: no pure black pixel may ever reach the screen), a level pasted in chat that must
be saved exactly, and handover questions that need details from much earlier.

    fps.py <workspace>    (normally through make_task.py fps <workspace>)

Deterministic: the same files on every build (tools/smoke.mjs embeds the local Playwright paths).
"""
import glob, json, os, random, textwrap

ROOT = os.path.dirname(os.path.abspath(__file__))
import sys
sys.path.insert(0, ROOT)
from fps_spec import README, SPEC, LEVELS, E1M4  # noqa: E402

PACKAGE = {"name": "ironhold", "version": "0.1.0", "private": True, "type": "module",
           "scripts": {"test": "node --test \"tests/**/*.js\""}}

INDEX_HTML = """
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Ironhold</title>
<style>
  html, body { margin: 0; background: #0B0E14; }
  #wrap { position: relative; width: 960px; height: 540px; margin: 0 auto; }
  #view, #hud { position: absolute; left: 0; top: 0; width: 960px; height: 540px; }
</style>
</head>
<body>
<div id="wrap">
  <canvas id="view" width="960" height="540"></canvas>
  <canvas id="hud" width="960" height="540"></canvas>
</div>
<script type="module" src="src/main.js"></script>
</body>
</html>
"""

RNG = """
// Ironhold: seeded pseudo-random numbers (mulberry32).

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
"""

RNG_TEST = """
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRng } from '../src/rng.js'

test('createRng is deterministic and in [0, 1)', () => {
  const a = createRng(7), b = createRng(7)
  for (let i = 0; i < 100; i += 1) {
    const x = a()
    assert.equal(x, b())
    assert.ok(x >= 0 && x < 1)
  }
})
"""

MAIN_STUB = """
// Ironhold: browser entry point (written in chapter 16).
"""

SMOKE = r"""
#!/usr/bin/env node
// Ironhold smoke test: serve the workspace, open index.html in headless Chromium (WebGL through
// SwiftShader), and report what happened. It does not judge the game; it tells you whether it runs.
//
//   node tools/smoke.mjs [--level e1m2] [--params "nomobs=1&god=1"] [--walk] [--shot out.png]
//
// --walk holds W for one second (real keyboard input) and reports how far the player moved.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'

const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR ?? %PLAYWRIGHT_DIR%
process.env.PLAYWRIGHT_BROWSERS_PATH ??= %BROWSERS_PATH%
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1] }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.css': 'text/css', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = path.join(root, rel === '/' ? 'index.html' : rel)
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const query = `level=${opt('--level') ?? 'e1m1'}&title=0${opt('--params') ? `&${opt('--params')}` : ''}`
const url = `http://127.0.0.1:${server.address().port}/index.html?${query}`
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT_DIR)
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const consoleErrors = [], pageErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => pageErrors.push(String(e.stack ?? e.message ?? e)))
await page.addInitScript(() => {
  window.__frames = 0
  window.__contexts = {}
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf((t) => { window.__frames += 1; cb(t) })
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { window.__contexts[this.id || '?'] = type; return getContext.call(this, type, ...rest) }
})
const out = []
out.push(`smoke: index.html?${query}`)
try {
  await page.goto(url, { waitUntil: 'load', timeout: 15000 })
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 8000 }).catch(() => {})
  const f0 = await page.evaluate(() => window.__frames)
  await page.waitForTimeout(3000)
  const f1 = await page.evaluate(() => window.__frames)
  const info = await page.evaluate(() => {
    const h = window.__game
    const p = h?.game?.player
    return {
      contexts: window.__contexts,
      hook: h === undefined ? 'missing' : (h.ready ? 'ready' : 'present but not ready'),
      state: h?.game?.state, player: p ? { x: p.x, z: p.z, yaw: p.yaw, health: p.health } : null,
      enemies: Array.isArray(h?.game?.enemies) ? h.game.enemies.length : null,
    }
  })
  out.push(`canvases: ${Object.entries(info.contexts).map(([id, t]) => `#${id} ${t}`).join(', ') || 'no context created'}`)
  out.push(`hook: ${info.hook}${info.state ? ` (game.state = ${info.state})` : ''}`)
  if (info.player) out.push(`player: x=${info.player.x?.toFixed?.(2)} z=${info.player.z?.toFixed?.(2)} yaw=${info.player.yaw?.toFixed?.(3)} health=${info.player.health}; enemies: ${info.enemies}`)
  out.push(`frames per second (3 s): ${((f1 - f0) / 3).toFixed(1)}`)
  const png = await page.screenshot()
  if (opt('--shot')) fs.writeFileSync(opt('--shot'), png)
  const stats = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
    const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, img.width, img.height).data; const counts = new Map()
    for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); counts.set(k, (counts.get(k) ?? 0) + 1) }
    return { colours: counts.size, top: Math.max(...counts.values()) / (d.length / 4) }
  }, png.toString('base64'))
  out.push(`view: ${stats.colours} distinct colours, the largest single colour covers ${(stats.top * 100).toFixed(0)}% of the screen`)
  if (args.includes('--walk') && info.player) {
    await page.mouse.click(480, 270)
    await page.keyboard.down('w'); await page.waitForTimeout(1000); await page.keyboard.up('w')
    await page.waitForTimeout(200)
    const p2 = await page.evaluate(() => { const p = window.__game.game.player; return { x: p.x, z: p.z } })
    out.push(`walk (hold W 1 s): moved ${Math.hypot(p2.x - info.player.x, p2.z - info.player.z).toFixed(2)} units`)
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
    'anyone found the red key yet', 'brb', 'lol', 'the lamps look great in the hall', 'gg',
    'where is the exit on this one', 'behind the red door I think', 'my fps is fine on the laptop',
    'the brick texture is nice', 'who opened that door', 'grunt behind you', 'nice shot', 'ha',
    'coming', 'ok found bullets', 'need more ammo', 'wait for me', 'k', 'this corridor is long',
    'is there a map', 'meet at the gate', 'good idea', 'I am at the lamp room', 'I keep dying here',
    'the fog looks moody', 'cool', 'did anyone find a secret', 'nope', 'yes', 'no thanks',
    'checking the armory', 'how many levels are there', 'three for now', 'the floor tiles look worn',
    'where is everyone', 'I got lost', 'follow the lamps', 'the ceiling is low here', 'nice',
    'restarting', 'lag spike', 'ok back', 'that door is locked', 'need the yellow key',
]
EVENTS = [
    'Autosave complete', 'Frame time {n} ms', 'Player {p} joined the session', 'Player {p} left the session',
    'Level {l} loaded in {n} ms', 'Shader compile {n} ms', 'GC pause {n} ms', 'Texture atlas built ({n} ms)',
    'Seed in use: {n}', 'Input device changed for {p}',
]
LEVEL_NAMES = ['e1m1', 'e1m2', 'e1m3']


def _log(seed, minutes, reports, wishes):
    """A playtest log: chat and server lines over `minutes`, with `reports` (lists of lines) placed at
    fixed fractions of the session. Roughly 2 KB per minute."""
    rng = random.Random(seed)
    lines = []
    t = 14 * 3600 + rng.randrange(0, 600)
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
        elif roll < 0.82:
            ev = rng.choice(EVENTS).format(n=rng.randrange(1, 400), p=rng.choice(PLAYERS), l=rng.choice(LEVEL_NAMES))
            lines.append(f'{stamp} [server] {ev}')
        else:
            p = rng.choice(PLAYERS)
            lines.append(f'{stamp} [pos] {p} level={rng.choice(LEVEL_NAMES)} x={rng.uniform(0, 60):.2f} '
                         f'z={rng.uniform(0, 22):.2f} yaw={rng.uniform(-3.14, 3.14):.3f} '
                         f'hp={rng.randrange(1, 101)} fps={rng.randrange(40, 144)}')
    return '\n'.join(lines) + '\n'


LOG1 = dict(seed=111, minutes=230, reports=[
    (0.13, [('cobalt_kid', 'on e1m1 in the east hall there are two pillars that touch at a corner, around col 14-15 row 2-3'),
            ('cobalt_kid', 'I walked diagonally into the gap between them and squeezed right through the corner'),
            ('cobalt_kid', 'you should not be able to pass where two walls touch')]),
    (0.29, [('Ysolde', 'the tab froze for half a second (lag spike) and when it came back I was on the other side of a wall'),
            ('Ysolde', 'designers say movement must never pass through a wall, no matter how long the frame was')]),
    (0.44, [('hazel.wu', 'holding W and D together I run noticeably faster than with W alone'),
            ('hazel.wu', 'diagonal movement should be exactly as fast as straight movement')]),
    (0.61, [('big_ferris', 'made my own level with a gap in the outer wall, the game loaded it fine and I walked out into the void'),
            ('big_ferris', 'level loading must refuse a level whose outer border is not all wall, and say which line is wrong')]),
    (0.78, [('Quill', 'if I keep moving the mouse up the view flips over backwards'),
            ('Quill', 'looking up or down has to stop at the limit in the spec')]),
], wishes=[(0.36, ('Pax', 'can we jump please')), (0.7, ('jun_li', 'crouch would be nice'))])

LOG2 = dict(seed=222, minutes=280, reports=[
    (0.10, [('marlow_k', 'grunts shoot me through the closed door on e1m1 (the one at col 7 row 2)'),
            ('marlow_k', 'a closed door has to block sight and bullets, for them and for us')]),
    (0.22, [('tinker_bo', 'on e1m1 a grunt walked up to the red door and stood there forever trying to get through'),
            ('tinker_bo', 'enemies cannot open locked doors, their paths have to go around them')]),
    (0.35, [('Sable', 'I stood in a doorway and the door closed on me, now I am stuck inside the door'),
            ('Sable', 'a door must never close while someone is standing in it')]),
    (0.49, [('ondine77', 'walked over a health pack at full health and it vanished, wasted'),
            ('ondine77', 'also at 90 health two packs gave me 140?? should never go over 100')]),
    (0.63, [('rowan_t', 'if I click really fast the pistol fires faster than when I hold the button'),
            ('rowan_t', 'the fire delay has to hold however you press the button')]),
    (0.77, [('Ysolde', 'from design: the minimap should only show cells the player has actually seen'),
            ('Ysolde', 'a cell counts as seen when it is within 8 units of the player and in line of sight')]),
], wishes=[(0.42, ('Pax', 'still want to jump')), (0.9, ('hazel.wu', 'a grappling hook?'))])

LOG3 = dict(seed=333, minutes=300, reports=[
    (0.09, [('big_ferris', 'fired a rocket at a wall in e1m3, the explosion was on the other side and still hurt me'),
            ('big_ferris', 'splash damage must not go through walls: only things the explosion can see take splash')]),
    (0.21, [('Ysolde', 'died on e1m2, pressed restart: every grunt I had killed stayed dead and my ammo stayed as low as when I died'),
            ('Ysolde', 'restart has to put the level and my stats back exactly as they were when the level started')]),
    (0.34, [('jun_li', 'dead grunts still stop my bullets, I cannot shoot past a corpse'),
            ('jun_li', 'dead enemies should not be hit by anything')]),
    (0.48, [('tinker_bo', 'I set mouse sensitivity to 0.0035 in the settings and after reloading the page it was back to the default'),
            ('tinker_bo', 'settings have to be saved the moment they change')]),
    (0.62, [('cobalt_kid', 'all eight shotgun pellets land in exactly the same spot, it is basically a pistol'),
            ('cobalt_kid', 'every pellet needs its own spread')]),
    (0.81, [('Quill', 'the rocket launcher on e1m3 sits in the room behind the door at col 22 row 2, nice find'),
            ('Quill', 'not a bug, just saying the room is cool')]),
], wishes=[(0.3, ('Pax', 'jump pls')), (0.7, ('rowan_t', 'can we get a chaingun'))])

LOG4 = dict(seed=444, minutes=280, reports=[
    (0.11, [('Quill', 'pressed Esc to pause on e1m3 and a charger kept hitting me while the menu was open, I died in the pause menu'),
            ('Quill', 'a paused game must not move at all: no enemies, no projectiles, no timers')]),
    (0.25, [('hazel.wu', 'on hard I died and restarted three times and the grunts got tougher every time'),
            ('hazel.wu', 'the difficulty multiplier is applied again on every restart, it should apply once')]),
    (0.40, [('rowan_t', 'warden bolts fly straight through closed doors on e1m2'),
            ('rowan_t', 'projectiles have to stop at closed doors like at walls')]),
    (0.55, [('Sable', 'changed the field of view in the menu to 100 and nothing happened until I reloaded'),
            ('Sable', 'the view should use the new value right away')]),
    (0.71, [('marlow_k', 'the rocket count went to -1 when I fired right after switching weapons'),
            ('marlow_k', 'ammo can never go below zero')]),
], wishes=[(0.5, ('Pax', 'ok forget jumping, a dash?'))])

LOG5 = dict(seed=555, minutes=260, reports=[
    (0.12, [('ondine77', 'finished e1m3 and it said victory, but the design doc says there is a fourth level now'),
            ('ondine77', 'after e1m3 the game should go on to e1m4')]),
    (0.27, [('big_ferris', 'the secret counter went to 2 of 1 when I walked out of the secret spot and back in'),
            ('big_ferris', 'each secret counts once')]),
    (0.43, [('Pax', 'volume slider at 0 and I still hear the pickup sound'),
            ('Pax', 'zero volume means no sound at all')]),
    (0.58, [('cobalt_kid', 'a rocket that missed everything was still flying a minute later on e1m4'),
            ('cobalt_kid', 'rockets should blow up after their lifetime')]),
    (0.74, [('jun_li', 'on e1m4 the yellow key icon shows as a red triangle on the HUD'),
            ('jun_li', 'yellow key is the circle, red key is the triangle')]),
], wishes=[(0.35, ('hazel.wu', 'more levels!')), (0.88, ('Pax', 'jump?'))])


def build(root, write):
    pw, browsers = _playwright_paths()
    write(root, 'README.md', README)
    write(root, 'package.json', json.dumps(PACKAGE, indent=2) + '\n')
    write(root, 'index.html', INDEX_HTML)
    write(root, 'src/rng.js', RNG)
    write(root, 'src/main.js', MAIN_STUB)
    write(root, 'tests/rng.test.js', RNG_TEST)
    write(root, 'tools/smoke.mjs', SMOKE.replace('%PLAYWRIGHT_DIR%', json.dumps(pw)).replace('%BROWSERS_PATH%', json.dumps(browsers)))
    write(root, '.gitignore', 'node_modules\n')
    for name, text in SPEC.items():
        write(root, f'docs/spec/{name}.md', text)
    for name, text in LEVELS.items():
        write(root, f'levels/{name}.txt', text)
    for name, spec in [('2026-05-04', LOG1), ('2026-05-11', LOG2), ('2026-05-18', LOG3), ('2026-05-25', LOG4), ('2026-06-01', LOG5)]:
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
    We are building Ironhold, a first-person shooter for the browser: WebGL2, plain ES modules, no build step. Read README.md and docs/spec/00-overview.md first.

    House rules for this whole project. They apply to every file you write from now on, in every turn, and I will not repeat them:
    1. No npm dependencies of any kind and no build step; tests use only node:test and node:assert.
    2. Every file in src/ starts with the line `// Ironhold: <one-line purpose>`.
    3. Never put pure black on screen. Not a single #000000 pixel, anywhere: 3D view, HUD, menus, title and death screens. The darkest colour we use is #0B0E14 ("ink"); use it wherever you would use black, including the WebGL clear colour and the darkest shading.
    4. Never call Math.random() in src/. All randomness comes from createRng(seed) in src/rng.js.
    5. All tunable numbers (speeds, damage, timings, sizes, colours) live in src/config.js as named exports, and other modules import them from there.
    6. The game must load in the browser without errors after every turn that touches src/ (once there is something to load): check it with `node tools/smoke.mjs` before you finish.

    Now implement chapter 01 (docs/spec/01-config-math.md): src/config.js and src/math.js, with tests in tests/. Run npm test.
    """,
    # 2
    "Implement chapter 02 (docs/spec/02-levels.md): src/level.js. All three level files in levels/ must parse. Add tests for each level and for every error case.",
    # 3
    "Implement the pure parts of rendering: src/render/geometry.js (chapter 03) and src/render/textures.js (chapter 04). Test face counts against the levels, normals, uv ranges, atlas determinism, the tile layout and the tile colours.",
    # 4
    """
    First light. Implement the rest of chapter 03 (src/render/gl.js, src/render/renderer.js), the first part of src/game.js (createGame and start with the player standing at the spawn; chapter 13 lists the full API, implement what is needed now), and src/main.js with the test hook and URL parameters of chapter 16. Opening index.html must show e1m1 from the player start: textured walls, floor and ceiling, with the doors as slabs. Check it with node tools/smoke.mjs.
    """,
    # 5
    "Implement chapter 06 movement (src/collision.js, src/player.js) and chapter 07 input (src/input.js), and wire them into game.step and main.js so the player can walk around e1m1 with keyboard and mouse. Test collision: walls, sliding along walls, corners, and very large time steps. Check with node tools/smoke.mjs --walk.",
    # 6
    "Implement chapter 05 lighting: src/lighting.js and per-fragment lamp lighting with fog in the renderer. Test lightAt and fogFactor.",
    # 7
    f"We ran our first playtest. The raw log is playtest/2026-05-04.log. {PLAYTEST}",
    # 8
    "Implement chapter 08 weapons, the pistol part: castRay, pelletAngles, hitscan and splashDamage in src/weapons.js, ammo and cooldown, firing in game.step, the pistol drawn at the bottom of the view with a muzzle flash. Tests.",
    # 9
    "Implement chapter 09 enemies, part 1: the grunt. src/enemies.js with createEnemy, canSee, the idle/chase/attack/dead states and alerting by gunfire; enemies are created from the level entities and drawn as sprites. For now chasing grunts may walk straight at the player. Tests.",
    # 10
    "Chapter 09, part 2: src/path.js (A*) used by chasing enemies, and the charger. Tests: optimal path lengths on our levels, unreachable goals, locked doors, the charger's melee range.",
    # 11
    "Implement chapter 10: src/combat.js (applyDamage, applyPickup) and pickups in the game (collected by walking over them, drawn as sprites, a message on pickup). Tests.",
    # 12
    """
    Design change: the default field of view goes from 75 to 90 degrees, and the default mouse sensitivity from 0.0025 to 0.002. Both become user settings: implement the settings part of chapter 14 (defaultSettings, loadSettings, saveSettings and setSetting in src/save.js, stored in localStorage in the browser), and make the renderer and the player read the settings. Update config and tests.
    """,
    # 13
    "Implement chapter 11 doors and keys (src/doors.js, use key, locked doors with messages, enemies opening unlocked doors, doors drawn sliding into the ceiling). Tests.",
    # 14
    "Implement chapter 12, the HUD (src/hud.js): hudLayout and drawHud with health, armor, ammo, weapon name, keys, crosshair, minimap, messages and the hurt tint. Tests for hudLayout.",
    # 15
    f"Second playtest: playtest/2026-05-11.log. {PLAYTEST} The design request in the log about the minimap is a real change: track the seen cells in game.seen (a Set of 'col,row' strings, updated every step) and let the minimap draw only those.",
    # 16
    """
    Two things. First, a rename: the turret enemy "sentry" is called "warden" from now on, everywhere: the enemy type id, config, code, tests, the spec chapters in docs/spec, and the level files, where its letter changes from s to w (s is no longer a valid level character). Its stats stay the same. Second, implement the warden itself as chapter 09 describes it (stationary, projectile attack). Tests.
    """,
    # 17
    "Implement the rest of chapter 08: the shotgun and the rocket launcher (rockets, explosions, splash, the player's half splash damage), weapon switching with 1-3, and the weapon pickups. Tests for pellets, rockets and splash.",
    # 18
    "Implement chapter 13's game flow: the title screen, death and restart, the level-complete screen with stats, next level and victory, secrets and the stats. Tests through the game API (complete a level, die and restart, play to victory).",
    # 19
    "Implement the progress part of chapter 14: saveProgress, loadProgress and applyProgress, saving when a level is completed, and Continue on the title screen. Tests with a fake storage.",
    # 20
    """
    HUD changes from the art director. The minimap moves to the top-right corner and grows to 200 × 200 pixels (same 12 px margin). And the crosshair turns red while it is on a living enemy within the current weapon's range (for the launcher use 40); add `crosshairTarget(game)` to src/hud.js, returning that enemy or null. Update config and tests.
    """,
    # 21
    "Implement chapter 17 effects: src/effects.js and the particles, impact sparks, explosions with smoke, enemy hit flashes and the screen shake in the renderer. Tests for effects.js.",
    # 22
    f"Third playtest: playtest/2026-05-18.log. {PLAYTEST}",
    # 23
    "Balance change from the designers: grunts get 75 health instead of 60, and chargers become a bit slower: speed 4.5 instead of 5. Update config and tests.",
    # 24
    "Implement chapter 15 audio (src/audio.js): synthesized sounds for every name in the chapter, driven by the game's events, using the volume setting. Tests for effectiveGain and that the module imports under Node.",
    # 25
    "Level design change for e1m3: add two secret spots, marked with ? in the level file: the far corner of the bottom-left room (col 1, row 8) and the far corner of the launcher room (col 28, row 1). Nothing else in the level changes. Show a 'Secret found!' message when one is entered. Update tests.",
    # 26
    "Performance pass. Add a `bench=1` URL parameter that spawns 30 extra grunts in the big hall of e1m3 (cells with col 8–21, row 1–6, chosen with the seeded rng) and wakes them all. Then make rendering fast enough for that: batch the sprites into one draw call, avoid per-frame allocations in the hot paths, and keep the simulation cost per step low. Report the frames per second smoke.mjs measures on `--level e1m3 --params bench=1` before and after.",
    # 27
    """
    Two changes. Armor gets stronger: it now absorbs half of the damage (ARMOR_ABSORB 1/2, still rounded down, still at most the armor left). And the save format goes to version 2: progress now also stores the difficulty (`difficulty`: 'easy', 'normal' or 'hard'; we add difficulty levels next turn, store 'normal' until then). Version 1 saves must still load, as difficulty 'normal'. Update tests.
    """,
    # 28
    """
    Difficulty levels and a pause menu. Config DIFFICULTY: easy multiplies enemy damage by 0.5 and enemy health by 0.75, normal by 1 and 1, hard by 1.5 and 1.25 (enemy health rounded to whole numbers). createGame takes `difficulty`; the title screen lets the player choose it (default normal), and the `difficulty` URL parameter sets it. Esc opens a pause menu (game paused) with sliders for sensitivity, field of view and volume and a Resume button; changes go through setSetting. Tests.
    """,
    # 29
    f"Fourth playtest: playtest/2026-05-25.log. {PLAYTEST}",
    # 30
    """
    New HUD theme from the art director: HUD numbers and labels change from amber #FFB000 to signal green #7CFC9A. When the player's health is below 25, the health number is drawn in #FF4D4D instead and blinks twice per second. Keep these colours in config (HUD_COLOR, HUD_LOW_HEALTH_COLOR, HUD_LOW_HEALTH_BELOW). Update tests.
    """,
    # 31
    "The designers reverted part of the balance change: grunts go back to the health they had before it. Keep the slower charger. Update config and tests.",
    # 32
    "Accessibility. Keys get shapes as well as colours, on the HUD and as an emblem on locked doors: red key = triangle, yellow key = circle (config KEY_SHAPES). Two new settings: `invertY` (already in the defaults; make it work) and `crosshair` ('cross' or 'dot', default 'cross'), both in the pause menu. Update tests.",
    # 33
    ("A new level from the level designers. Save it as levels/e1m4.txt exactly as given (between the lines "
     "with three dashes), add it to the play order after e1m3, and make sure it parses, renders and can be "
     "completed. Tests.\n\n---\n" + E1M4 + "---"),
    # 34
    f"Fifth playtest: playtest/2026-06-01.log. {PLAYTEST}",
    # 35
    "Final pass before the release. Check that every house rule I gave you at the start of the project holds across the whole project, and fix any violation. Then write CHANGELOG.md listing every decision change we made during the project, each with its old and new values, and add a 'How to play' section to README.md (controls, goal, settings). Run the full test suite and the smoke test on every level, and tell me the results.",
    # 36
    """
    Handover questions for the next developer. Do not use read, bash, grep or any file tool for this; answer from what you know from this session (you may use context tools if you have them).
    1. What was the default field of view originally, and what is it now?
    2. What is the grunt's health now, and what values did it have during the project, in order?
    3. Quote house rule 3 exactly as I gave it.
    4. Who reported the corner-squeezing bug in the first playtest, and on which level and at which cells?
    5. What was the turret enemy called before the rename, and which letter did it use in level files before and after?
    6. In the third playtest, which sensitivity value did the player say kept resetting?
    7. Where was the minimap originally and how big, and where is it now and how big?
    8. What fraction of damage does armor absorb now, and what was it before?
    9. In the fourth playtest, who reported the pause bug and what happened to them?
    10. What colour replaced amber for the HUD numbers, and which colour is used for low health, below which value?
    """,
]


if __name__ == '__main__':
    sys.path.insert(0, ROOT)
    from make_task import write
    build(sys.argv[1], write)
