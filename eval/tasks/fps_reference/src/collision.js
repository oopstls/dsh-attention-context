// Ironhold: circle-versus-grid collision.
import { CELL, MAX_STEP } from './config.js'
import { cellAt } from './level.js'

function resolve(p, radius, isSolid) {
  const c0 = Math.floor((p.x - radius) / CELL) - 1, c1 = Math.floor((p.x + radius) / CELL) + 1
  const r0 = Math.floor((p.z - radius) / CELL) - 1, r1 = Math.floor((p.z + radius) / CELL) + 1
  for (let pass = 0; pass < 3; pass += 1) {
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) {
      if (!isSolid(c, r)) continue
      const qx = Math.max(c * CELL, Math.min(p.x, (c + 1) * CELL)), qz = Math.max(r * CELL, Math.min(p.z, (r + 1) * CELL))
      const dx = p.x - qx, dz = p.z - qz, d = Math.hypot(dx, dz)
      if (d >= radius) continue
      if (d === 0) { // centre inside the cell: push out along the shallowest axis
        const left = p.x - c * CELL, right = (c + 1) * CELL - p.x, top = p.z - r * CELL, bottom = (r + 1) * CELL - p.z
        const m = Math.min(left, right, top, bottom)
        if (m === left) p.x = c * CELL - radius; else if (m === right) p.x = (c + 1) * CELL + radius
        else if (m === top) p.z = r * CELL - radius; else p.z = (r + 1) * CELL + radius
        continue
      }
      p.x = qx + dx / d * radius; p.z = qz + dz / d * radius
    }
  }
}

export function moveCircle(x, z, dx, dz, radius, isSolid) {
  const dist = Math.hypot(dx, dz)
  const n = Math.max(1, Math.ceil(dist / MAX_STEP))
  const p = { x, z }
  for (let i = 0; i < n; i += 1) {
    p.x += dx / n; resolve(p, radius, isSolid)
    p.z += dz / n; resolve(p, radius, isSolid)
  }
  return { x: p.x, z: p.z }
}

export function isSolidCell(level, doors, col, row) {
  const cell = cellAt(level, col, row)
  if (cell.type === 'wall') return true
  if (cell.type === 'door') { const d = doors?.get(`${col},${row}`); return d === undefined ? true : d.openness < 0.95 }
  return false
}
