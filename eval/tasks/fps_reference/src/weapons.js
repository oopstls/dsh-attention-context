// Ironhold: rays, pellets, hitscan and splash.
import { CELL, ENEMY_RADIUS, WEAPONS } from './config.js'

export function castRay(x, z, angle, maxDist, isSolid) {
  const dx = Math.sin(angle), dz = -Math.cos(angle)
  let col = Math.floor(x / CELL), row = Math.floor(z / CELL)
  const stepC = dx > 0 ? 1 : -1, stepR = dz > 0 ? 1 : -1
  const tdx = dx === 0 ? Infinity : Math.abs(CELL / dx), tdz = dz === 0 ? Infinity : Math.abs(CELL / dz)
  let tx = dx === 0 ? Infinity : ((dx > 0 ? (col + 1) * CELL - x : x - col * CELL) / Math.abs(dx))
  let tz = dz === 0 ? Infinity : ((dz > 0 ? (row + 1) * CELL - z : z - row * CELL) / Math.abs(dz))
  if (isSolid(col, row)) return { dist: 0, col, row, hit: true }
  for (;;) {
    let t
    if (tx < tz) { t = tx; tx += tdx; col += stepC } else { t = tz; tz += tdz; row += stepR }
    if (t > maxDist) return { dist: maxDist, col, row, hit: false }
    if (isSolid(col, row)) return { dist: t, col, row, hit: true }
  }
}

export function pelletAngles(weapon, yaw, rng) {
  const w = WEAPONS[weapon]
  if (!w.pellets || w.pellets === 1 && !w.spreadDeg) return [yaw]
  const spread = w.spreadDeg * Math.PI / 180
  return Array.from({ length: w.pellets }, () => yaw + spread * (2 * rng() - 1))
}

export function hitscan(x, z, angle, range, isSolid, enemies) {
  const wall = castRay(x, z, angle, range, isSolid)
  const dx = Math.sin(angle), dz = -Math.cos(angle)
  let best = null, bestT = wall.dist
  for (const e of enemies) {
    if (!e.alive) continue
    const ex = e.x - x, ez = e.z - z
    const t = ex * dx + ez * dz
    if (t <= 0 || t >= bestT) continue
    const perp = Math.abs(ex * dz - ez * dx)
    if (perp <= ENEMY_RADIUS) { best = e; bestT = t }
  }
  return { enemy: best, dist: bestT }
}

export function splashDamage(weapon, distance) {
  const w = WEAPONS[weapon]
  return distance < w.splashRadius ? Math.round(w.splash * (1 - distance / w.splashRadius)) : 0
}
