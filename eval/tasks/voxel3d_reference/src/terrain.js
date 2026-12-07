// Voxelvale: world generation (heights, biomes, layers, caves, ores, trees, plants, watchtowers).
import { CHUNK, HEIGHT, SEA_LEVEL, TOWER_REGION } from './config.js'
import { ID } from './blocks.js'
import { createNoise } from './noise.js'
import { hash2, hash3 } from './rng.js'

const S = CHUNK
export const idx = (x, y, z) => x + z * S + y * S * S
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t

export const BIOMES = ['plains', 'forest', 'desert', 'tundra', 'mountains', 'ocean', 'swamp', 'ashland']
export const BIOME_TINT = {
  plains: { grass: [0.55, 0.80, 0.33], leaves: [0.45, 0.72, 0.30] },
  forest: { grass: [0.40, 0.66, 0.26], leaves: [0.30, 0.56, 0.22] },
  desert: { grass: [0.75, 0.72, 0.40], leaves: [0.60, 0.65, 0.35] },
  tundra: { grass: [0.50, 0.70, 0.62], leaves: [0.38, 0.58, 0.52] },
  mountains: { grass: [0.50, 0.70, 0.45], leaves: [0.40, 0.60, 0.38] },
  ocean: { grass: [0.50, 0.76, 0.36], leaves: [0.42, 0.68, 0.32] },
  swamp: { grass: [0.45, 0.50, 0.24], leaves: [0.36, 0.44, 0.20] },
  ashland: { grass: [0.55, 0.55, 0.45], leaves: [0.5, 0.5, 0.4] },
}

/** A deterministic generator for one seed. */
export function createTerrain(seed) {
  const nz = createNoise(seed)
  const nCave = createNoise(seed ^ 0x5bd1e995)
  const cacheH = new Map()
  const towers = new Map()

  function climate(x, z) {
    return {
      C: nz.fbm2(x / 900, z / 900, 4),
      T: nz.fbm2(x / 700 + 31.7, z / 700 - 12.3, 3) * 1.6,
      H: nz.fbm2(x / 600 - 50.1, z / 600 + 77.7, 3) * 1.6,
      M: nz.fbm2(x / 420 + 300.5, z / 420 - 300.5, 3) * 1.6,
      A: nz.fbm2(x / 350 + 900.3, z / 350 + 900.9, 2) * 1.6,
    }
  }
  function shape(x, z) {
    const c = climate(x, z)
    const detail = nz.fbm2(x / 90, z / 90, 4) * 0.7 + nz.fbm2(x / 28, z / 28, 3) * 0.3
    const land = 57 + 10 * detail
    const k = smooth(-0.40, -0.10, c.C)
    let h = lerp(34 + 5 * detail, land, k)
    const m = smooth(0.15, 0.55, c.M) * k
    const r = 1 - Math.abs(nz.fbm2(x / 140, z / 140, 4))
    h += m * (16 + 40 * r * r)
    const sw = smooth(0.25, 0.5, c.H) * smooth(-0.2, 0.05, c.T) * (1 - m) * k
    // swamps: flat ground just above the sea with shallow pools (one or two blocks of water)
    const pool = 2.6 * smooth(0.18, 0.4, nz.fbm2(x / 16 + 61.3, z / 16 - 17.9, 2))
    h = lerp(h, SEA_LEVEL + 0.6 + 1.2 * detail - pool, sw * 0.95)
    return { c, m, sw, h: Math.max(4, Math.min(118, Math.round(h))) }
  }
  function column(x, z) {
    const key = x * 73856093 ^ z * 19349663
    let v = cacheH.get(key)
    if (v !== undefined && v.x === x && v.z === z) return v
    const s = shape(x, z)
    const { c } = s
    let biome
    if (s.h <= SEA_LEVEL - 9) biome = 'ocean'
    else if (s.m > 0.5) biome = 'mountains'
    else if (c.T < -0.3) biome = 'tundra'
    else if (c.T > 0.08 && c.H < 0.05 && c.A > -0.05 && s.h > SEA_LEVEL + 2) biome = 'ashland'
    else if (c.T > 0.2 && c.H < 0.05) biome = 'desert'
    else if (s.sw > 0.45) biome = 'swamp'
    else if (c.H > 0.05) biome = 'forest'
    else biome = 'plains'
    v = { x, z, h: s.h, biome }
    if (cacheH.size > 200000) cacheH.clear()
    cacheH.set(key, v)
    return v
  }
  const heightAt = (x, z) => column(x, z).h
  const biomeAt = (x, z) => column(x, z).biome

  function wetNear(x, z) {
    let minH = 999, wet = false
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) { const h = heightAt(x + dx, z + dz); if (h < minH) minH = h; if (h < SEA_LEVEL - 1) wet = true }
    return { minH, wet, tower: false }
  }
  function caveAt(x, y, z, h, near) {
    if (y < 6 || y > h || near.tower) return false
    if (near.wet && y > near.minH - 2) return false
    if (!near.wet && y > h - 1 && h < SEA_LEVEL + 2) return false
    const a = nCave.n3(x / 42, y / 22, z / 42), b = nCave.n3(x / 42 + 101.3, y / 22 - 7.7, z / 42 - 99.1)
    const tunnel = a * a + b * b < (y > 60 ? 0.006 : 0.011)
    if (tunnel) return true
    return y < 42 && nCave.fbm3(x / 64, y / 28, z / 64, 2) > 0.5
  }

  // ---- watchtowers: at most one per region of TOWER_REGION blocks
  function towerIn(rx, rz) {
    const key = `${rx},${rz}`
    if (towers.has(key)) return towers.get(key)
    let t = null
    const x = rx * TOWER_REGION + 16 + Math.floor(hash2(seed + 71, rx, rz) * (TOWER_REGION - 32))
    const z = rz * TOWER_REGION + 16 + Math.floor(hash2(seed + 72, rx, rz) * (TOWER_REGION - 32))
    const b = biomeAt(x, z)
    if (b === 'plains' || b === 'forest' || b === 'desert') {
      let lo = 999, hi = -1, ok = true
      for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
        const h = heightAt(x + dx, z + dz); lo = Math.min(lo, h); hi = Math.max(hi, h)
        const bb = biomeAt(x + dx, z + dz); if (bb === 'ocean') ok = false
      }
      if (ok && hi - lo <= 5 && lo >= SEA_LEVEL) {
        const base = hi + 1
        t = { type: 'watchtower', x, z, base, lo, height: 10 + Math.floor(hash2(seed + 73, rx, rz) * 5), rx, rz }
      }
    }
    towers.set(key, t)
    return t
  }
  function nearTower(x, z, pad) {
    const rx = Math.floor(x / TOWER_REGION), rz = Math.floor(z / TOWER_REGION)
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const t = towerIn(rx + dx, rz + dz)
      if (t && Math.abs(x - t.x) <= 2 + pad && Math.abs(z - t.z) <= 2 + pad) return true
    }
    return false
  }
  function towerBlocks(t, put) {
    const { x, z, base, height } = t
    for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
      const wall = Math.abs(dx) === 2 || Math.abs(dz) === 2
      const ground = heightAt(x + dx, z + dz)
      for (let y = ground + 1; y < base; y += 1) put(x + dx, y, z + dz, wall ? ID.rubble : ID.rubble)
      for (let y = base; y < base + height; y += 1) {
        const level = y - base
        if (wall) {
          const top = y >= base + height - 2
          if (top && hash3(seed + 74, x + dx, y, z + dz) < 0.45) { put(x + dx, y, z + dz, ID.air); continue }
          const door = dz === 2 && dx === 0 && level < 2
          const window = (dx === 0 || dz === 0) && level % 4 === 2 && !door
          put(x + dx, y, z + dz, door ? ID.air : window ? ID.glass : ID.rubble)
        } else {
          put(x + dx, y, z + dz, level % 4 === 0 && level > 0 && !(dx === 1 && dz === 1) ? ID.timber : ID.air)
        }
      }
      if (!wall) put(x + dx, base - 1, z + dz, ID.timber)
    }
  }
  function structures(x, z, radius) {
    const out = []
    const r0x = Math.floor((x - radius) / TOWER_REGION), r1x = Math.floor((x + radius) / TOWER_REGION)
    const r0z = Math.floor((z - radius) / TOWER_REGION), r1z = Math.floor((z + radius) / TOWER_REGION)
    for (let rz = r0z; rz <= r1z; rz += 1) for (let rx = r0x; rx <= r1x; rx += 1) {
      const t = towerIn(rx, rz)
      if (t && Math.hypot(t.x + 0.5 - x, t.z + 0.5 - z) <= radius) out.push({ type: 'watchtower', x: t.x + 0.5, y: t.base, z: t.z + 0.5 })
    }
    return out
  }

  // ---- trees and other features on a grid; each returns its blocks for any chunk
  function treeAt(gx, gz, grid) {
    const x = gx * grid + Math.floor(hash2(seed + 11, gx, gz) * grid)
    const z = gz * grid + Math.floor(hash2(seed + 12, gx, gz) * grid)
    const col = column(x, z)
    const dens = { plains: 0.04, forest: 0.55, swamp: 0.2, tundra: 0.3, mountains: 0.08 }[col.biome] ?? 0
    if (hash2(seed + 13, gx, gz) >= dens) return null
    if (col.h < SEA_LEVEL + 1 || (col.biome === 'mountains' && col.h > 90)) return null
    if (nearTower(x, z, 4)) return null
    const near = wetNear(x, z)
    if (caveAt(x, col.h, z, col.h, near) || caveAt(x, col.h - 1, z, col.h, near)) return null
    const spruce = col.biome === 'tundra'
    const height = spruce ? 7 + Math.floor(hash2(seed + 14, gx, gz) * 4) : 4 + Math.floor(hash2(seed + 14, gx, gz) * 3)
    return { x, z, y: col.h + 1, height, spruce }
  }
  function treeBlocks(t, put) {
    const { x, y, z, height, spruce } = t
    const leaves = spruce ? ID.spruce_leaves : ID.oak_leaves
    if (spruce) {
      for (let dy = 2; dy <= height + 1; dy += 1) {
        const r = dy === height + 1 ? 0 : Math.max(1, Math.min(3, Math.round((height + 1 - dy) / 2.2))) - ((dy & 1) && dy < height ? 1 : 0)
        for (let dz = -r; dz <= r; dz += 1) for (let dx = -r; dx <= r; dx += 1) {
          if (Math.abs(dx) + Math.abs(dz) > r + 1) continue
          put(x + dx, y + dy, z + dz, leaves, false)
        }
      }
    } else {
      for (let dy = height - 2; dy <= height + 1; dy += 1) {
        const r = dy >= height ? 1 : 2
        for (let dz = -r; dz <= r; dz += 1) for (let dx = -r; dx <= r; dx += 1) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && (r === 1 ? dy === height + 1 : hash3(seed + 15, x + dx, y + dy, z + dz) < 0.5)) continue
          put(x + dx, y + dy, z + dz, leaves, false)
        }
      }
    }
    for (let dy = 0; dy < height; dy += 1) put(x, y + dy, z, spruce ? ID.spruce_log : ID.oak_log, true)
  }

  /** Generate one chunk: { blocks: Uint8Array, fluid: Uint8Array }. */
  function generate(cx, cz) {
    const blocks = new Uint8Array(S * S * HEIGHT)
    const fluid = new Uint8Array(S * S * HEIGHT)
    const x0 = cx * S, z0 = cz * S
    const heights = new Int16Array(S * S)
    const biomes = []
    for (let lz = 0; lz < S; lz += 1) for (let lx = 0; lx < S; lx += 1) {
      const x = x0 + lx, z = z0 + lz
      const col = column(x, z), h = col.h, b = col.biome
      heights[lx + lz * S] = h; biomes.push(b)
      const near = wetNear(x, z)
      near.tower = nearTower(x, z, 1)
      for (let y = 0; y <= h; y += 1) {
        let id = ID.stone
        const d = h - y
        if (y === 0 || (y <= 3 && hash3(seed + 1, x, y, z) < (4 - y) * 0.2)) id = ID.bedrock
        else if (b === 'desert') id = d < 4 ? ID.sand : d < 7 ? ID.sandstone : ID.stone
        else if (b === 'ashland') id = d < 2 ? ID.ash : d < 7 ? ID.basalt : ID.stone
        else if (b === 'ocean') id = d < 3 ? (nz.n2(x / 18, z / 18) > 0.35 ? ID.gravel : ID.sand) : ID.stone
        else if (b === 'swamp' && h < SEA_LEVEL - 1) id = d === 0 ? ID.mud : d < 4 ? ID.dirt : ID.stone
        else if (h <= SEA_LEVEL + 1 && b !== 'swamp') id = d < 3 ? (d === 0 && h < SEA_LEVEL - 1 && nz.n2(x / 9 + 40, z / 9) > 0.45 ? ID.clay : ID.sand) : ID.stone
        else if (b === 'mountains' && h > 95) id = d === 0 && h > 100 ? ID.snow : ID.stone
        else if (d === 0) id = b === 'tundra' ? ID.snow : b === 'swamp' && nz.n2(x / 7, z / 7) > 0.3 ? ID.mud : ID.grass
        else if (d < 4) id = ID.dirt
        if (id === ID.stone && y > 4) {
          const r = hash3(seed + 2, x, y, z)
          if (y <= 80 && r < 0.011) id = ID.coal_ore
          else if (y <= 60 && r > 0.994) id = ID.iron_ore
          else if (y <= 30 && r > 0.4 && r < 0.4025) id = ID.gold_ore
          else if (y < h - 5 && nCave.n3(x / 9, y / 9, z / 9) > 0.72) id = ID.gravel
        }
        if (id !== ID.bedrock && caveAt(x, y, z, h, near)) id = ID.air
        blocks[idx(lx, y, lz)] = id
      }
      for (let y = h + 1; y < SEA_LEVEL; y += 1) {
        const top = y === SEA_LEVEL - 1
        blocks[idx(lx, y, lz)] = top && b === 'tundra' ? ID.ice : ID.water
        if (!(top && b === 'tundra')) fluid[idx(lx, y, lz)] = 8
      }
    }
    const inChunk = (x, y, z) => x >= x0 && x < x0 + S && z >= z0 && z < z0 + S && y >= 0 && y < HEIGHT
    const put = (x, y, z, id, force) => {
      if (!inChunk(x, y, z)) return
      const i = idx(x - x0, y, z - z0)
      if (force || blocks[i] === ID.air) { blocks[i] = id; fluid[i] = 0 }
    }
    // Trees (from every grid cell whose crown can reach this chunk), leaves first, logs win.
    for (const grid of [5]) {
      const g0x = Math.floor((x0 - 4) / grid), g1x = Math.floor((x0 + S + 3) / grid)
      const g0z = Math.floor((z0 - 4) / grid), g1z = Math.floor((z0 + S + 3) / grid)
      const trees = []
      for (let gz = g0z; gz <= g1z; gz += 1) for (let gx = g0x; gx <= g1x; gx += 1) { const t = treeAt(gx, gz, grid); if (t) trees.push(t) }
      for (const t of trees) treeBlocks(t, (x, y, z, id, force) => { if (!force) put(x, y, z, id, false) })
      for (const t of trees) treeBlocks(t, (x, y, z, id, force) => { if (force) put(x, y, z, id, true) })
    }
    // Column features: plants, cactus, basalt columns, dead trees (all inside one column).
    for (let lz = 0; lz < S; lz += 1) for (let lx = 0; lx < S; lx += 1) {
      const x = x0 + lx, z = z0 + lz, h = heights[lx + lz * S], b = biomes[lx + lz * S]
      if (h + 1 >= HEIGHT || blocks[idx(lx, h + 1, lz)] !== ID.air) continue
      const ground = blocks[idx(lx, h, lz)]
      const r = hash2(seed + 21, x, z)
      if (nearTower(x, z, 4)) continue
      if (ground === ID.grass) {
        const p = { plains: [0.14, 0.025], forest: [0.09, 0.008], swamp: [0.06, 0.004], mountains: [0.05, 0.006] }[b] ?? [0.05, 0.005]
        if (r < p[0]) blocks[idx(lx, h + 1, lz)] = ID.tall_grass
        else if (r < p[0] + p[1]) blocks[idx(lx, h + 1, lz)] = ID.flower_red
        else if (r < p[0] + 2 * p[1]) blocks[idx(lx, h + 1, lz)] = ID.flower_yellow
      } else if (ground === ID.sand && b === 'desert' && r < 0.006) {
        let free = true
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (heightAt(x + dx, z + dz) !== h || biomeAt(x + dx, z + dz) !== 'desert') free = false
        if (free) { const n = 1 + Math.floor(hash2(seed + 22, x, z) * 3); for (let k = 1; k <= n; k += 1) blocks[idx(lx, h + k, lz)] = ID.cactus }
      } else if (ground === ID.ash && b === 'ashland') {
        if (r < 0.012) { const n = 3 + Math.floor(hash2(seed + 23, x, z) * 5); for (let k = 1; k <= n && h + k < HEIGHT; k += 1) blocks[idx(lx, h + k, lz)] = ID.basalt }
        else if (r > 0.995) { const n = 3 + Math.floor(hash2(seed + 24, x, z) * 3); for (let k = 1; k <= n && h + k < HEIGHT; k += 1) blocks[idx(lx, h + k, lz)] = ID.oak_log }
      }
    }
    // Watchtowers.
    const r0x = Math.floor((x0 - 8) / TOWER_REGION), r1x = Math.floor((x0 + S + 8) / TOWER_REGION)
    const r0z = Math.floor((z0 - 8) / TOWER_REGION), r1z = Math.floor((z0 + S + 8) / TOWER_REGION)
    for (let rz = r0z; rz <= r1z; rz += 1) for (let rx = r0x; rx <= r1x; rx += 1) {
      const t = towerIn(rx, rz)
      if (t) towerBlocks(t, (x, y, z, id) => { if (!inChunk(x, y, z)) return; const i = idx(x - x0, y, z - z0); blocks[i] = id; fluid[i] = 0 })
    }
    return { blocks, fluid }
  }
  return { generate, heightAt, biomeAt, structures, climate }
}
