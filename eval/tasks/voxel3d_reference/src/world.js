// Voxelvale: chunk store, block access, light propagation and flowing water.
import { CHUNK, HEIGHT, FLOW_RANGE, TORCH_LIGHT } from './config.js'
import { BLOCKS, ID, OPAQUE, SOLID, EMIT, DIMS_SKY, NEEDS_SUPPORT, REPLACEABLE } from './blocks.js'
import { createTerrain, idx } from './terrain.js'

const S = CHUNK
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
export const ckey = (cx, cz) => cx * 65536 + cz

/** The world of one seed. */
export class World {
  constructor(seed) {
    this.seed = seed
    this.terrain = createTerrain(seed)
    this.chunks = new Map()
    this.modified = new Set()
    this.active = new Map()
    this.flowClock = 0
    this.onDirty = () => {}
    this.cellOut = [null, 0]
    this.tops = new Map()
  }

  chunk(cx, cz) {
    const k = ckey(cx, cz)
    let c = this.chunks.get(k)
    if (c === undefined) {
      const g = this.terrain.generate(cx, cz)
      c = { cx, cz, key: k, blocks: g.blocks, fluid: g.fluid, sky: null, blk: null, lit: false, mesh: null, dirty: true, used: 0 }
      this.chunks.set(k, c)
    }
    return c
  }
  /** Add a chunk generated elsewhere (a worker); ignored when the chunk exists already. */
  install(cx, cz, blocks, fluid) {
    const k = ckey(cx, cz)
    if (this.chunks.has(k)) return
    this.chunks.set(k, { cx, cz, key: k, blocks, fluid, sky: null, blk: null, lit: false, mesh: null, dirty: true, used: 0 })
  }
  peek(cx, cz) {
    if (cx === this.lastCx && cz === this.lastCz && this.last !== undefined) return this.last
    const c = this.chunks.get(ckey(cx, cz))
    if (c !== undefined) { this.lastCx = cx; this.lastCz = cz; this.last = c }
    return c
  }
  drop(c) { this.chunks.delete(c.key); if (this.last === c) this.last = undefined }

  getId(x, y, z) {
    if (y < 0 || y >= HEIGHT) return ID.air
    const c = this.chunk(Math.floor(x / S), Math.floor(z / S))
    return c.blocks[idx(x - c.cx * S, y, z - c.cz * S)]
  }
  /** Block id without generating (0 when the chunk is missing). */
  peekId(x, y, z) {
    if (y < 0 || y >= HEIGHT) return ID.air
    const c = this.peek(Math.floor(x / S), Math.floor(z / S))
    return c === undefined ? ID.air : c.blocks[idx(x - c.cx * S, y, z - c.cz * S)]
  }
  fluidAt(x, y, z) {
    if (y < 0 || y >= HEIGHT) return 0
    const c = this.chunk(Math.floor(x / S), Math.floor(z / S))
    return c.fluid[idx(x - c.cx * S, y, z - c.cz * S)]
  }
  surfaceY(x, z) {
    for (let y = HEIGHT - 1; y >= 0; y -= 1) {
      const b = BLOCKS[this.getId(x, y, z)]
      if (b.kind !== 'air' && b.kind !== 'water' && b.kind !== 'cross' && b.kind !== 'torch') return y
    }
    return -1
  }
  light(x, y, z) {
    if (y >= HEIGHT) return { sky: 15, block: 0 }
    if (y < 0) return { sky: 0, block: 0 }
    const c = this.peek(Math.floor(x / S), Math.floor(z / S))
    if (c === undefined || !c.lit) return { sky: 15, block: 0 }
    const i = idx(x - c.cx * S, y, z - c.cz * S)
    return { sky: c.sky[i], block: c.blk[i] }
  }

  markDirtyAround(x, z) {
    const cx = Math.floor(x / S), cz = Math.floor(z / S), lx = x - cx * S, lz = z - cz * S
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
      if ((dx === -1 && lx > 1) || (dx === 1 && lx < S - 2) || (dz === -1 && lz > 1) || (dz === 1 && lz < S - 2)) continue
      const c = this.peek(cx + dx, cz + dz)
      if (c !== undefined) { c.dirty = true; this.onDirty(c) }
    }
  }

  /**
   * Change a block as the game does: light, water, support and meshes follow.
   * @returns the previous id.
   */
  setId(x, y, z, id, level) {
    if (y < 0 || y >= HEIGHT) return ID.air
    const c = this.chunk(Math.floor(x / S), Math.floor(z / S))
    const i = idx(x - c.cx * S, y, z - c.cz * S)
    const old = c.blocks[i]
    const oldLevel = c.fluid[i]
    if (old === id && (id !== ID.water || oldLevel === (level ?? 8))) return old
    c.blocks[i] = id
    c.fluid[i] = id === ID.water ? (level ?? 8) : 0
    this.modified.add(c.key); c.modified = true
    if (c.lit) this.relight(x, y, z, old, id)
    this.markDirtyAround(x, z)
    // Plants and torches go when their support goes.
    if (!SOLID[id] && y + 1 < HEIGHT && NEEDS_SUPPORT[this.getId(x, y + 1, z)]) this.setId(x, y + 1, z, ID.air)
    // Water near the change wakes up.
    this.wake(x, y, z)
    for (const [dx, dy, dz] of DIRS) this.wake(x + dx, y + dy, z + dz)
    return old
  }

  // ------------------------------------------------------------------ light
  lightReady(c) {
    for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) if (!this.chunks.has(ckey(c.cx + dx, c.cz + dz))) return false
    return true
  }
  cell(x, y, z) {
    if (y < 0 || y >= HEIGHT) return null
    const c = this.peek(x >> 4, z >> 4)
    if (c === undefined || !c.lit) return null
    this.cellOut[0] = c; this.cellOut[1] = (x & 15) + ((z & 15) << 4) + (y << 8)
    return this.cellOut
  }
  /** Initial light of a chunk whose neighbours all have data. */
  lightChunk(c) {
    const sky = new Uint8Array(S * S * HEIGHT), blk = new Uint8Array(S * S * HEIGHT)
    for (let z = 0; z < S; z += 1) for (let x = 0; x < S; x += 1) {
      let level = 15
      for (let y = HEIGHT - 1; y >= 0; y -= 1) {
        const i = idx(x, y, z), id = c.blocks[i]
        if (OPAQUE[id]) level = 0
        else if (DIMS_SKY[id] && level > 0) level -= 1
        sky[i] = level
        if (EMIT[id]) blk[i] = EMIT[id]
      }
    }
    c.sky = sky; c.blk = blk; c.lit = true
    const queues = [[], []]
    const x0 = c.cx * S, z0 = c.cz * S
    for (let y = 0; y < HEIGHT; y += 1) for (let z = -1; z <= S; z += 1) for (let x = -1; x <= S; x += 1) {
      const inside = x >= 0 && x < S && z >= 0 && z < S
      if (!inside && (x === -1 || x === S) && (z === -1 || z === S)) continue
      const cell = this.cell(x0 + x, y, z0 + z)
      if (cell === null) continue
      const [cc, i] = cell
      if (cc.sky[i] > 1) queues[0].push(x0 + x, y, z0 + z)
      if (cc.blk[i] > 1) queues[1].push(x0 + x, y, z0 + z)
    }
    this.spread(queues[0], 'sky')
    this.spread(queues[1], 'blk')
  }
  /** y of the highest opaque block of a column (-1 if none); cached for one light update. */
  topOpaque(x, z) {
    const k = x * 65536 + z
    let t = this.tops.get(k)
    if (t !== undefined) return t
    t = -1
    for (let y = HEIGHT - 1; y >= 0; y -= 1) { const c = this.cell(x, y, z); if (c !== null && OPAQUE[c[0].blocks[c[1]]]) { t = y; break } }
    this.tops.set(k, t)
    return t
  }
  spread(queue, ch) {
    const touched = new Set()
    this.tops = new Map()
    for (let q = 0; q < queue.length; q += 3) {
      const x = queue[q], y = queue[q + 1], z = queue[q + 2]
      const cell = this.cell(x, y, z)
      if (cell === null) continue
      const L = cell[0][ch][cell[1]]
      if (L <= 1) continue
      for (let d = 0; d < 6; d += 1) {
        const [dx, dy, dz] = DIRS[d]
        const n = this.cell(x + dx, y + dy, z + dz)
        if (n === null) continue
        const [nc, ni] = n
        const id = nc.blocks[ni]
        if (OPAQUE[id]) continue
        let v = L - 1
        // straight down from a cell open to the sky only leaves and water take light away
        if (ch === 'sky' && dy === -1 && y > this.topOpaque(x, z)) v = L - (DIMS_SKY[id] ? 1 : 0)
        if (nc[ch][ni] < v) { nc[ch][ni] = v; queue.push(x + dx, y + dy, z + dz); if (!touched.has(nc)) { touched.add(nc) } }
      }
    }
    for (const c of touched) { c.dirty = true; this.onDirty(c) }
  }
  unspread(x, y, z, ch) {
    const s0 = this.cell(x, y, z)
    if (s0 === null) return []
    const start = [s0[0], s0[1]]
    const refill = []
    const queue = [x, y, z, start[0][ch][start[1]]]
    start[0][ch][start[1]] = 0
    const touched = new Set([start[0]])
    for (let q = 0; q < queue.length; q += 4) {
      const qx = queue[q], qy = queue[q + 1], qz = queue[q + 2], L = queue[q + 3]
      for (let d = 0; d < 6; d += 1) {
        const [dx, dy, dz] = DIRS[d]
        const n = this.cell(qx + dx, qy + dy, qz + dz)
        if (n === null) continue
        const [nc, ni] = n
        const nl = nc[ch][ni]
        if (nl === 0) continue
        const dependent = nl < L || (ch === 'sky' && dy === -1 && nl === L)
        if (dependent && !(ch === 'blk' && EMIT[nc.blocks[ni]])) { nc[ch][ni] = 0; queue.push(qx + dx, qy + dy, qz + dz, nl); touched.add(nc) } else refill.push(qx + dx, qy + dy, qz + dz)
      }
    }
    for (const c of touched) { c.dirty = true; this.onDirty(c) }
    return refill
  }
  relight(x, y, z, oldId, newId) {
    for (const ch of ['sky', 'blk']) {
      const refill = this.unspread(x, y, z, ch)
      const c0 = this.cell(x, y, z)
      const cell = [c0[0], c0[1]]
      if (ch === 'blk' && EMIT[newId]) cell[0].blk[cell[1]] = EMIT[newId]
      if (ch === 'blk' && EMIT[newId]) refill.push(x, y, z)
      if (ch === 'sky' && !OPAQUE[newId]) {
        this.tops = new Map()
        const above = this.cell(x, y + 1, z)
        const open = y + 1 >= HEIGHT || this.topOpaque(x, z) < y
        const top = y + 1 >= HEIGHT ? 15 : above === null ? 0 : above[0].sky[above[1]]
        const c1 = this.cell(x, y, z); cell[0] = c1[0]; cell[1] = c1[1]
        if (open && top > 0) { cell[0].sky[cell[1]] = top - (DIMS_SKY[newId] ? 1 : 0); refill.push(x, y, z) }
      }
      for (const [dx, dy, dz] of DIRS) refill.push(x + dx, y + dy, z + dz)
      this.spread(refill, ch)
    }
  }

  // ------------------------------------------------------------------ flowing water
  wake(x, y, z) {
    if (y < 0 || y >= HEIGHT) return
    if (this.peek(Math.floor(x / S), Math.floor(z / S)) === undefined) return
    if (this.getId(x, y, z) !== ID.water) return
    this.active.set(`${x},${y},${z}`, [x, y, z])
  }
  levelOf(x, y, z) { return this.getId(x, y, z) === ID.water ? this.fluidAt(x, y, z) : 0 }
  /** What the level of a non-source cell should be, from its neighbours. */
  desired(x, y, z) {
    if (this.getId(x, y + 1, z) === ID.water) return 9
    let best = 0
    for (const [dx, , dz] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const l = this.levelOf(x + dx, y, z + dz)
      if (l === 0) continue
      const below = this.getId(x + dx, y - 1, z + dz)
      const canSpread = l === 8 || SOLID[below] || (below !== ID.water && !REPLACEABLE[below])
      if (!canSpread || (below === ID.water && l !== 8)) continue
      const v = l >= 8 ? FLOW_RANGE : l - 1
      if (v > best) best = v
    }
    return best
  }
  dropDirs(x, y, z) {
    const seen = new Set([`${x},${z}`])
    let frontier = [[x, z, -1]]
    for (let dist = 1; dist <= 4; dist += 1) {
      const next = [], found = new Set()
      for (const [fx, fz, first] of frontier) for (let d = 0; d < 4; d += 1) {
        const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][d]
        const nx = fx + dx, nz = fz + dz, k = `${nx},${nz}`
        if (seen.has(k)) continue
        seen.add(k)
        const id = this.getId(nx, y, nz)
        if (!REPLACEABLE[id] && id !== ID.water) continue
        const f = first < 0 ? d : first
        if (REPLACEABLE[this.getId(nx, y - 1, nz)] && this.getId(nx, y - 1, nz) !== ID.water) found.add(f)
        next.push([nx, nz, f])
      }
      if (found.size > 0) return [...found]
      frontier = next
    }
    return [0, 1, 2, 3]
  }
  tickFluids() {
    const cells = [...this.active.values()]
    this.active.clear()
    const changes = []
    for (const [x, y, z] of cells) {
      if (this.getId(x, y, z) !== ID.water) continue
      let level = this.fluidAt(x, y, z)
      if (level !== 8) {
        const want = this.desired(x, y, z)
        if (want !== level) { changes.push([x, y, z, want === 0 ? ID.air : ID.water, want, true]); if (want === 0) continue; level = want }
      }
      const below = this.getId(x, y - 1, z)
      if (y > 0 && REPLACEABLE[below] && below !== ID.water) { changes.push([x, y - 1, z, ID.water, 9]); continue }
      if (below === ID.water && level !== 8) continue
      const out = level >= 8 ? FLOW_RANGE : level - 1
      if (out < 1) continue
      for (const d of this.dropDirs(x, y, z)) {
        const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][d]
        const id = this.getId(x + dx, y, z + dz)
        if (REPLACEABLE[id] && id !== ID.water) changes.push([x + dx, y, z + dz, ID.water, out])
        else if (id === ID.water) { const l = this.fluidAt(x + dx, y, z + dz); if (l < out && l !== 8 && l !== 9) changes.push([x + dx, y, z + dz, ID.water, out]) }
      }
    }
    for (const [x, y, z, id, level, force] of changes) {
      const cur = this.getId(x, y, z)
      if (!force && id === ID.water && cur === ID.water && (this.fluidAt(x, y, z) >= level || this.fluidAt(x, y, z) === 9) && level !== 9) continue
      if (!force && id === ID.water && cur === ID.water && level === 9 && this.fluidAt(x, y, z) === 8) continue
      this.setId(x, y, z, id, level)
    }
  }
  stepFluids(dt, tick) {
    this.flowClock += dt
    while (this.flowClock >= tick) { this.flowClock -= tick; if (this.active.size > 0) this.tickFluids() }
  }
}

export { TORCH_LIGHT }
