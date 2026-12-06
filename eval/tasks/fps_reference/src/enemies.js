// Ironhold: enemies: creation, sight and behaviour.
import { CELL, DIFFICULTY, ENEMY_RADIUS, ENEMY_TYPES, REPATH_INTERVAL } from './config.js'
import { castRay } from './weapons.js'
import { moveCircle } from './collision.js'
import { findPath } from './path.js'
import { cellAt, worldToCell } from './level.js'
import { useDoor } from './doors.js'

export function createEnemy(type, x, z, healthScale = 1) {
  const health = Math.round(ENEMY_TYPES[type].health * healthScale)
  return { type, x, z, health, maxHealth: health, state: 'idle', cooldown: 0, alive: true, path: null, repath: 0, flash: 0 }
}

export function canSee(ax, az, bx, bz, isSolid) {
  const d = Math.hypot(bx - ax, bz - az)
  if (d === 0) return true
  const angle = Math.atan2(bx - ax, -(bz - az))
  return !castRay(ax, az, angle, d, isSolid).hit
}

export function updateEnemy(e, game, dt) {
  if (!e.alive) return
  const T = ENEMY_TYPES[e.type], p = game.player
  e.cooldown -= dt; e.flash = Math.max(0, e.flash - dt)
  const dist = Math.hypot(p.x - e.x, p.z - e.z)
  const visible = p.alive && dist <= T.sight && canSee(e.x, e.z, p.x, p.z, game.isSolid)
  if (e.state === 'idle' && visible) { e.state = 'chase'; game.events.push(`alert:${e.type}`) }
  if (e.state !== 'chase' || !p.alive) return
  if (visible && dist <= T.range) {
    if (e.cooldown <= 0) { e.cooldown = T.cooldown; attack(e, T, game, dist) }
    return
  }
  if (T.speed <= 0) return
  e.repath -= dt
  if (e.path === null || e.repath <= 0) {
    e.repath = REPATH_INTERVAL
    const passable = (c, r) => { const cell = cellAt(game.level, c, r); return cell.type !== 'wall' && !(cell.type === 'door' && cell.lock) }
    e.path = findPath(game.level, worldToCell(e.x, e.z), worldToCell(p.x, p.z), passable)
  }
  if (!e.path || e.path.length < 2) return
  const [nc, nr] = e.path[1]
  const door = game.doors.get(`${nc},${nr}`)
  if (door && !door.lock && door.openness < 0.95) { useDoor(door, p); return }
  const tx = (nc + 0.5) * CELL, tz = (nr + 0.5) * CELL
  const dx = tx - e.x, dz = tz - e.z, l = Math.hypot(dx, dz)
  if (l < 0.05) { e.path.shift(); return }
  const step = Math.min(l, T.speed * dt)
  const q = moveCircle(e.x, e.z, dx / l * step, dz / l * step, ENEMY_RADIUS, game.isSolid)
  e.x = q.x; e.z = q.z
}

function attack(e, T, game, dist) {
  const dmg = Math.round(T.damage * DIFFICULTY[game.difficulty].enemyDamage)
  if (T.attack === 'hitscan') { if (game.rng() < T.accuracy) game.hurtPlayer(dmg) }
  else if (T.attack === 'melee') { if (dist <= T.range) game.hurtPlayer(dmg) }
  else {
    const p = game.player, l = Math.max(1e-6, dist)
    game.projectiles.push({ kind: 'bolt', x: e.x, z: e.z, vx: (p.x - e.x) / l * T.projectileSpeed, vz: (p.z - e.z) / l * T.projectileSpeed, life: 5, damage: dmg })
  }
}
