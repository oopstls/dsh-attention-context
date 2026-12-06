// Ironhold: the game simulation: levels, player, enemies, weapons, doors, pickups, flow and stats.
import { ALERT_RADIUS, CELL, DIFFICULTY, ENEMY_RADIUS, ENEMY_TYPES, LEVEL_ORDER, PICKUP_RADIUS, PLAYER_RADIUS, SEEN_RADIUS, SIM_DT, USE_DISTANCE, WEAPONS, WEAPON_ORDER } from './config.js'
import { createRng } from './rng.js'
import { parseLevel, cellAt, worldToCell } from './level.js'
import { createPlayer, updatePlayer } from './player.js'
import { isSolidCell } from './collision.js'
import { castRay, hitscan, pelletAngles, splashDamage } from './weapons.js'
import { createEnemy, updateEnemy, canSee } from './enemies.js'
import { applyDamage, applyPickup } from './combat.js'
import { createDoors, updateDoors, useDoor } from './doors.js'
import { defaultSettings } from './save.js'

const ENEMY_KINDS = new Set(Object.keys(ENEMY_TYPES))

export function createGame({ levels, seed = 1, settings, difficulty = 'normal' } = {}) {
  const game = {
    state: 'title', paused: false, levels, seed, rng: createRng(seed), settings: settings ?? defaultSettings(), difficulty, god: false, nomobs: false,
    level: null, levelName: null, player: null, enemies: [], doors: new Map(), pickups: [], projectiles: [],
    stats: { kills: 0, totalKills: 0, secrets: 0, totalSecrets: 0, time: 0 }, events: [], seen: new Set(), messages: [], found: new Set(), startCarry: null, tick: 0,
    isSolid: (c, r) => isSolidCell(game.level, game.doors, c, r),
    start(name = LEVEL_ORDER[0], carry) {
      game.level = parseLevel(levels[name]); game.levelName = name
      game.player = createPlayer(game.level.spawn)
      if (carry) Object.assign(game.player, { health: carry.health, armor: carry.armor, ammo: { ...carry.ammo }, weapons: [...carry.weapons] })
      game.startCarry = { health: game.player.health, armor: game.player.armor, ammo: { ...game.player.ammo }, weapons: [...game.player.weapons] }
      const scale = DIFFICULTY[game.difficulty].enemyHealth
      game.enemies = game.nomobs ? [] : game.level.entities.filter(e => ENEMY_KINDS.has(e.type)).map(e => createEnemy(e.type, e.x, e.z, scale))
      game.pickups = game.level.entities.filter(e => !ENEMY_KINDS.has(e.type) && e.type !== 'lamp').map(e => ({ ...e }))
      game.doors = createDoors(game.level); game.projectiles = []; game.found = new Set(); game.seen = new Set(); game.messages = []
      game.stats = { kills: 0, totalKills: game.enemies.length, secrets: 0, totalSecrets: game.level.secrets.length, time: 0 }
      game.state = 'playing'
      updateSeen(game)
    },
    step(dt, input = {}) {
      game.events = []
      if (game.state !== 'playing' || game.paused) return
      const n = Math.max(1, Math.round(dt / SIM_DT))
      for (let i = 0; i < n && game.state === 'playing'; i += 1) tick(game, i === 0 ? input : { ...input, use: false, weapon: null, lookX: 0, lookY: 0 })
    },
    next() {
      if (game.state !== 'complete') return
      const i = LEVEL_ORDER.indexOf(game.levelName)
      if (i < 0 || i === LEVEL_ORDER.length - 1) { game.state = 'victory'; return }
      const p = game.player
      game.start(LEVEL_ORDER[i + 1], { health: p.health, armor: p.armor, ammo: p.ammo, weapons: p.weapons })
    },
    restart() { game.start(game.levelName, game.startCarry) },
    hurtPlayer(amount) {
      if (game.god || !game.player.alive) return
      applyDamage(game.player, amount); game.events.push('player:hurt'); game.player.hurt = 0.3
      if (!game.player.alive) { game.state = 'dead'; game.events.push('player:dead') }
    },
    message(text) { game.messages.push({ text, time: 2 }) },
  }
  return game
}

function tick(game, input) {
  const p = game.player, dt = SIM_DT
  game.tick += 1
  if (input.weapon) { const w = WEAPON_ORDER[input.weapon - 1]; if (w && p.weapons.includes(w)) p.weapon = w }
  updatePlayer(p, input, dt, game.isSolid, game.settings)
  if (input.use) {
    const ray = castRay(p.x, p.z, p.yaw, USE_DISTANCE, (c, r) => cellAt(game.level, c, r).type === 'door')
    if (ray.hit) {
      const door = game.doors.get(`${ray.col},${ray.row}`)
      const res = useDoor(door, p)
      if (res === 'opened') game.events.push('door:open')
      if (res === 'locked') { game.events.push(`door:locked:${door.lock}`); game.message(`You need the ${door.lock} key`) }
    }
  }
  p.cooldown = Math.max(0, p.cooldown - dt)
  const W = WEAPONS[p.weapon]
  if (input.fire && p.alive && p.cooldown <= 0 && p.ammo[W.ammo] >= 1) fire(game, p, W)
  for (const e of game.enemies) updateEnemy(e, game, dt)
  updateProjectiles(game, dt)
  updateDoors(game.doors, dt, (c, r) => occupied(game, c, r))
  for (let i = game.pickups.length - 1; i >= 0; i -= 1) {
    const it = game.pickups[i]
    if (Math.hypot(it.x - p.x, it.z - p.z) < PICKUP_RADIUS + PLAYER_RADIUS && applyPickup(p, it.type)) {
      game.pickups.splice(i, 1); game.events.push(`pickup:${it.type}`); game.message(`Picked up ${it.type}`)
    }
  }
  const [col, row] = worldToCell(p.x, p.z), cell = cellAt(game.level, col, row)
  if (cell.secret && !game.found.has(`${col},${row}`)) { game.found.add(`${col},${row}`); game.stats.secrets += 1; game.events.push('secret'); game.message('Secret found!') }
  if (game.tick % 6 === 0) updateSeen(game)
  for (const m of game.messages) m.time -= dt
  game.messages = game.messages.filter(m => m.time > 0)
  if (p.hurt) p.hurt = Math.max(0, p.hurt - dt)
  game.stats.time += dt
  if (cell.type === 'exit' && game.state === 'playing') { game.state = 'complete'; game.events.push('level:complete') }
}

function fire(game, p, W) {
  p.ammo[W.ammo] -= 1; p.cooldown = W.delay
  game.events.push(`fire:${p.weapon}`)
  for (const e of game.enemies) if (e.alive && e.state === 'idle' && Math.hypot(e.x - p.x, e.z - p.z) <= ALERT_RADIUS) e.state = 'chase'
  if (p.weapon === 'launcher') {
    const d = PLAYER_RADIUS + 0.2
    game.projectiles.push({ kind: 'rocket', x: p.x + Math.sin(p.yaw) * d, z: p.z - Math.cos(p.yaw) * d, vx: Math.sin(p.yaw) * W.speed, vz: -Math.cos(p.yaw) * W.speed, life: W.lifetime })
    return
  }
  for (const a of pelletAngles(p.weapon, p.yaw, game.rng)) {
    const { enemy } = hitscan(p.x, p.z, a, W.range, game.isSolid, game.enemies)
    if (enemy) damageEnemy(game, enemy, W.damage)
  }
}

function damageEnemy(game, e, amount) {
  const r = applyDamage(e, amount)
  e.flash = 0.1; e.state = e.alive ? 'chase' : 'dead'
  game.events.push(`hit:${e.type}`)
  if (r.killed) { game.stats.kills += 1; game.events.push(`kill:${e.type}`) }
}

function updateProjectiles(game, dt) {
  const p = game.player
  for (const pr of game.projectiles) {
    if (pr.dead) continue
    pr.life -= dt
    const ox = pr.x, oz = pr.z
    pr.x += pr.vx * dt; pr.z += pr.vz * dt
    const [c, r] = worldToCell(pr.x, pr.z)
    if (pr.kind === 'rocket') {
      const hit = game.enemies.find(e => e.alive && Math.hypot(e.x - pr.x, e.z - pr.z) <= ENEMY_RADIUS)
      if (hit || game.isSolid(c, r) || pr.life <= 0) { explode(game, hit ? pr.x : ox, hit ? pr.z : oz, hit); pr.dead = true }
    } else {
      if (game.isSolid(c, r) || pr.life <= 0) { pr.dead = true; continue }
      if (p.alive && Math.hypot(p.x - pr.x, p.z - pr.z) <= PLAYER_RADIUS + 0.2) { game.hurtPlayer(pr.damage); pr.dead = true }
    }
  }
  game.projectiles = game.projectiles.filter(pr => !pr.dead)
}

function explode(game, x, z, direct) {
  game.events.push('explosion')
  if (direct) damageEnemy(game, direct, WEAPONS.launcher.damage)
  const sees = (tx, tz) => canSee(x, z, tx, tz, game.isSolid)
  for (const e of game.enemies) {
    if (!e.alive || e === direct) continue
    const d = Math.hypot(e.x - x, e.z - z), dmg = splashDamage('launcher', d)
    if (dmg > 0 && sees(e.x, e.z)) damageEnemy(game, e, dmg)
  }
  const p = game.player, d = Math.hypot(p.x - x, p.z - z), dmg = Math.floor(splashDamage('launcher', d) / 2)
  if (dmg > 0 && sees(p.x, p.z)) game.hurtPlayer(dmg)
}

function occupied(game, c, r) {
  const x0 = c * CELL, x1 = x0 + CELL, z0 = r * CELL, z1 = z0 + CELL
  const overlaps = (x, z, rad) => Math.hypot(x - Math.max(x0, Math.min(x, x1)), z - Math.max(z0, Math.min(z, z1))) < rad
  if (game.player.alive && overlaps(game.player.x, game.player.z, PLAYER_RADIUS)) return true
  return game.enemies.some(e => e.alive && overlaps(e.x, e.z, ENEMY_RADIUS))
}

function updateSeen(game) {
  const p = game.player, [pc, pr] = worldToCell(p.x, p.z), R = Math.ceil(SEEN_RADIUS / CELL) + 1
  for (let r = pr - R; r <= pr + R; r += 1) for (let c = pc - R; c <= pc + R; c += 1) {
    if (r < 0 || c < 0 || r >= game.level.height || c >= game.level.width) continue
    const x = (c + 0.5) * CELL, z = (r + 0.5) * CELL
    if (Math.hypot(x - p.x, z - p.z) > SEEN_RADIUS) continue
    const solid = game.isSolid(c, r)
    const visible = solid ? !castRay(p.x, p.z, Math.atan2(x - p.x, -(z - p.z)), Math.hypot(x - p.x, z - p.z), (cc, rr) => (cc !== c || rr !== r) && game.isSolid(cc, rr)).hit : canSee(p.x, p.z, x, z, game.isSolid)
    if (visible) game.seen.add(`${c},${r}`)
  }
}
