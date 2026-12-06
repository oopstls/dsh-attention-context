// Ironhold: browser entry point, game loop and test hook.
import { CELL, LEVEL_ORDER, SIM_DT, BENCH_GRUNTS } from './config.js'
import { createGame } from './game.js'
import { generateAtlas } from './render/textures.js'
import { hudLayout, drawHud } from './hud.js'
import { loadSettings, saveProgress, loadProgress, applyProgress } from './save.js'
import { createEnemy } from './enemies.js'
import { createRng } from './rng.js'

async function boot() {
  const { createRenderer } = await import('./render/renderer.js')
  const { createInput } = await import('./input.js')
  const { createAudio } = await import('./audio.js')
  const q = new URLSearchParams(location.search)
  const levels = Object.fromEntries(await Promise.all(LEVEL_ORDER.map(async n => [n, await (await fetch(`levels/${n}.txt`)).text()])))
  const settings = loadSettings(localStorage)
  const game = createGame({ levels, seed: Number(q.get('seed') ?? 1), settings, difficulty: q.get('difficulty') ?? 'normal' })
  game.god = q.get('god') === '1'; game.nomobs = q.get('nomobs') === '1'
  const view = document.getElementById('view'), hudCanvas = document.getElementById('hud')
  const renderer = createRenderer(view, generateAtlas(Number(q.get('seed') ?? 1)))
  const hud = hudCanvas.getContext('2d'), layout = hudLayout(hudCanvas.width, hudCanvas.height)
  const input = createInput(hudCanvas), audio = createAudio()
  const startLevel = (name, carry) => { game.start(name, carry); renderer.setLevel(game.level); if (q.get('bench') === '1') bench() }
  const bench = () => {
    const rng = createRng(game.seed), cells = []
    for (let r = 1; r <= 6; r += 1) for (let c = 8; c <= 21; c += 1) if (game.level.cells[r]?.[c]?.type === 'floor') cells.push([c, r])
    for (let i = 0; i < BENCH_GRUNTS; i += 1) { const [c, r] = cells[Math.floor(rng() * cells.length)]; const e = createEnemy('grunt', (c + 0.5) * CELL, (r + 0.5) * CELL); e.state = 'chase'; game.enemies.push(e) }
  }
  const level = q.get('level') ?? LEVEL_ORDER[0]
  if (q.get('title') === '0') startLevel(level); else { game.level = null; game.state = 'title' }
  let paused = q.get('paused') === '1', acc = 0, last = performance.now()
  game.paused = paused
  const draw = () => {
    if (game.level) renderer.draw(game, game.settings)
    else { const gl = view.getContext('webgl2'); gl.clearColor(11 / 255, 14 / 255, 20 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT) }
    if (game.level) drawHud(hud, game, layout, performance.now() / 1000)
    else { hud.fillStyle = '#0B0E14'; hud.fillRect(0, 0, hudCanvas.width, hudCanvas.height); hud.fillStyle = '#7CFC9A'; hud.font = 'bold 48px monospace'; hud.textAlign = 'center'; hud.fillText('IRONHOLD', 480, 240); hud.font = '20px monospace'; hud.fillText(loadProgress(localStorage) ? 'Enter: new game   C: continue' : 'Press Enter', 480, 300); hud.textAlign = 'left' }
  }
  const handle = (events) => {
    for (const ev of events) {
      const [kind, what] = ev.split(':')
      if (kind === 'fire') audio.play(what, game.settings)
      if (kind === 'pickup') audio.play('pickup', game.settings)
      if (ev === 'level:complete') { const i = LEVEL_ORDER.indexOf(game.levelName); if (i + 1 < LEVEL_ORDER.length) saveProgress(localStorage, game, LEVEL_ORDER[i + 1]) }
    }
  }
  input.onKey((code) => {
    if (code === 'Enter') {
      if (game.state === 'title') startLevel(level)
      else if (game.state === 'dead') { game.restart(); renderer.setLevel(game.level) }
      else if (game.state === 'complete') { game.next(); if (game.state === 'playing') renderer.setLevel(game.level) }
    }
    if (code === 'KeyC' && game.state === 'title') { const d = loadProgress(localStorage); if (d) { applyProgress(game, d); renderer.setLevel(game.level) } }
    if (code === 'Escape' && game.level) { paused = !paused; game.paused = paused }
  })
  const frame = (now) => {
    const dt = Math.min(0.25, (now - last) / 1000); last = now
    if (!paused && game.state === 'playing') {
      acc += dt
      while (acc >= SIM_DT) { acc -= SIM_DT; game.step(SIM_DT, { ...input.state, ...input.consumeLook() }); input.afterStep(); handle(game.events) }
    }
    draw(); requestAnimationFrame(frame)
  }
  draw()
  window.__game = {
    ready: true, game,
    get paused() { return paused },
    pause() { paused = true; game.paused = true },
    resume() { paused = false; game.paused = false; last = performance.now() },
    step(seconds, inp = {}) { const was = game.paused; game.paused = false; game.step(seconds, { lookX: 0, lookY: 0, ...inp }); handle(game.events); game.paused = was; draw() },
    teleport(x, z, yaw, pitch = 0) { Object.assign(game.player, { x, z, yaw, pitch }); draw() },
    render() { draw() },
  }
  requestAnimationFrame(frame)
}

if (typeof document !== 'undefined') boot()
