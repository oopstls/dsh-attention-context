// Voxelvale: chunk meshing (hidden-face removal, smooth light, ambient occlusion, plants, torches, water).
import { CHUNK, HEIGHT } from './config.js'
import { BLOCKS, ID, OPAQUE } from './blocks.js'
import { tileOrigin } from './textures.js'
import { BIOME_TINT } from './terrain.js'

const S = CHUNK, P = S + 2
export const STRIDE = 20
// face: 0 +x east, 1 -x west, 2 +y up, 3 -y down, 4 +z south, 5 -z north
const FACES = [
  { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], u: [1, 0, 0], v: [0, 0, -1] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], u: [-1, 0, 0], v: [0, 1, 0] },
]
const KIND = BLOCKS.map(b => b.kind)
const TEX = BLOCKS.map(b => (b.tex ? [b.tex.side, b.tex.side, b.tex.top, b.tex.bottom, b.tex.side, b.tex.side].map(tileOrigin) : null))

class Buf {
  constructor() { this.buf = new ArrayBuffer(1 << 16); this.n = 0; this.idx = [] }
  vert(x, y, z, u, v, sky, blk, ao, face, tint, flag) {
    if ((this.n + 1) * STRIDE > this.buf.byteLength) { const nb = new ArrayBuffer(this.buf.byteLength * 2); new Uint8Array(nb).set(new Uint8Array(this.buf)); this.buf = nb }
    const dv = new DataView(this.buf, this.n * STRIDE, STRIDE)
    dv.setInt16(0, Math.round(x * 16), true); dv.setInt16(2, Math.round(y * 16), true); dv.setInt16(4, Math.round(z * 16), true)
    dv.setUint16(6, Math.round(u * 16), true); dv.setUint16(8, Math.round(v * 16), true)
    dv.setUint8(10, sky); dv.setUint8(11, blk); dv.setUint8(12, ao); dv.setUint8(13, face)
    dv.setUint8(14, tint[0]); dv.setUint8(15, tint[1]); dv.setUint8(16, tint[2]); dv.setUint8(17, flag)
    return this.n++
  }
  quad(a, b, c, d, flip) { if (flip) this.idx.push(b, c, d, b, d, a); else this.idx.push(a, b, c, a, c, d) }
  out() { return { vertices: new Uint8Array(this.buf, 0, this.n * STRIDE).slice(), indices: Uint32Array.from(this.idx), count: this.idx.length } }
}

/**
 * Mesh one chunk. `world` must have the chunk and its 8 neighbours lit.
 * @returns {{ solid, water }} vertex/index arrays.
 */
export function meshChunk(world, c, smooth = true) {
  const ids = new Uint8Array(P * P * HEIGHT), sky = new Uint8Array(P * P * HEIGHT), blk = new Uint8Array(P * P * HEIGHT), lvl = new Uint8Array(P * P * HEIGHT)
  const pi = (x, y, z) => (x + 1) + (z + 1) * P + y * P * P
  for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
    const n = world.peek(c.cx + dx, c.cz + dz)
    if (n === undefined) continue
    const xs = dx === -1 ? S - 1 : 0, xe = dx === 1 ? 1 : S, zs = dz === -1 ? S - 1 : 0, ze = dz === 1 ? 1 : S
    for (let y = 0; y < HEIGHT; y += 1) for (let z = zs; z < ze; z += 1) for (let x = xs; x < xe; x += 1) {
      const si = x + z * S + y * S * S, di = pi(x + dx * S, y, z + dz * S)
      ids[di] = n.blocks[si]; lvl[di] = n.fluid[si]
      sky[di] = n.lit ? n.sky[si] : 15; blk[di] = n.lit ? n.blk[si] : 0
    }
  }
  const solid = new Buf(), water = new Buf()
  const tintAt = []
  for (let z = 0; z < S; z += 1) for (let x = 0; x < S; x += 1) {
    const b = world.terrain.biomeAt(c.cx * S + x, c.cz * S + z)
    tintAt.push(BIOME_TINT[b])
  }
  const WHITE = [255, 255, 255]
  const tint255 = (t) => [Math.round(t[0] * 255), Math.round(t[1] * 255), Math.round(t[2] * 255)]
  const isOpaque = (x, y, z) => (y < 0 ? 1 : y >= HEIGHT ? 0 : OPAQUE[ids[pi(x, y, z)]])
  const lightOf = (x, y, z) => (y >= HEIGHT ? [15, 0] : y < 0 ? [0, 0] : [sky[pi(x, y, z)], blk[pi(x, y, z)]])

  for (let y = 0; y < HEIGHT; y += 1) for (let z = 0; z < S; z += 1) for (let x = 0; x < S; x += 1) {
    const id = ids[pi(x, y, z)]
    if (id === ID.air) continue
    const kind = KIND[id]
    if (kind === 'water') { waterCell(x, y, z); continue }
    if (kind === 'cross') { crossCell(x, y, z, id); continue }
    if (kind === 'torch') { torchCell(x, y, z, id); continue }
    const tintKind = BLOCKS[id].tint
    for (let f = 0; f < 6; f += 1) {
      const F = FACES[f]
      const nx = x + F.n[0], ny = y + F.n[1], nz = z + F.n[2]
      const nid = ny < 0 ? ID.stone : ny >= HEIGHT ? ID.air : ids[pi(nx, ny, nz)]
      if (OPAQUE[nid]) continue
      if ((kind === 'glass') && nid === id) continue
      const [tu, tv] = TEX[id][f]
      const tint = tintKind === 'leaves' || (tintKind === 'grass' && f === 2) ? tint255(tintAt[x + z * S][tintKind]) : WHITE
      const vs = [], aos = []
      for (let k = 0; k < 4; k += 1) {
        const cc = F.c[k]
        // in-plane directions toward this corner
        const du = F.u.map((u, i) => (u !== 0 ? (cc[i] === 1 ? 1 : -1) : 0))
        const dvv = F.v.map((v, i) => (v !== 0 ? (cc[i] === 1 ? 1 : -1) : 0))
        let s, bl, ao
        if (smooth) {
          const s1 = isOpaque(nx + du[0], ny + du[1], nz + du[2]), s2 = isOpaque(nx + dvv[0], ny + dvv[1], nz + dvv[2])
          const cr = isOpaque(nx + du[0] + dvv[0], ny + du[1] + dvv[1], nz + du[2] + dvv[2])
          ao = s1 && s2 ? 0 : 3 - (s1 + s2 + cr)
          let ss = 0, bb = 0, n = 0
          const cells = [[nx, ny, nz], [nx + du[0], ny + du[1], nz + du[2]], [nx + dvv[0], ny + dvv[1], nz + dvv[2]]]
          if (!(s1 && s2)) cells.push([nx + du[0] + dvv[0], ny + du[1] + dvv[1], nz + du[2] + dvv[2]])
          for (const [qx, qy, qz] of cells) { if (isOpaque(qx, qy, qz)) continue; const l = lightOf(qx, qy, qz); ss += l[0]; bb += l[1]; n += 1 }
          s = n ? ss / n : 0; bl = n ? bb / n : 0
        } else { const l = lightOf(nx, ny, nz); s = l[0]; bl = l[1]; ao = 3 }
        const uu = (k === 1 || k === 2) ? 16 : 0, vv = (k === 2 || k === 3) ? 0 : 16
        vs.push(solid.vert(x + cc[0], y + cc[1], z + cc[2], tu + uu, tv + vv, Math.round(s * 17), Math.round(bl * 17), ao * 85, f, tint, kind === 'leaves' ? 1 : 0))
        aos.push(ao)
      }
      solid.quad(vs[0], vs[1], vs[2], vs[3], aos[0] + aos[2] < aos[1] + aos[3])
    }
  }

  function crossCell(x, y, z, id) {
    const [tu, tv] = TEX[id][0]
    const [s, bl] = lightOf(x, y, z)
    const tint = BLOCKS[id].tint ? tint255(tintAt[x + z * S].grass) : WHITE
    const quads = [[[0.15, 0.15], [0.85, 0.85]], [[0.85, 0.15], [0.15, 0.85]]]
    for (const [[ax, az], [bx, bz]] of quads) {
      const v0 = solid.vert(x + ax, y, z + az, tu, tv + 16, s * 17, bl * 17, 255, 6, tint, 2)
      const v1 = solid.vert(x + bx, y, z + bz, tu + 16, tv + 16, s * 17, bl * 17, 255, 6, tint, 2)
      const v2 = solid.vert(x + bx, y + 1, z + bz, tu + 16, tv, s * 17, bl * 17, 255, 6, tint, 2)
      const v3 = solid.vert(x + ax, y + 1, z + az, tu, tv, s * 17, bl * 17, 255, 6, tint, 2)
      solid.quad(v0, v1, v2, v3, false); solid.quad(v1, v0, v3, v2, false)
    }
  }
  function torchCell(x, y, z, id) {
    const [tu, tv] = TEX[id][0]
    const [s, bl] = lightOf(x, y, z)
    const w = 1 / 16, x0 = x + 0.5 - w, x1 = x + 0.5 + w, z0 = z + 0.5 - w, z1 = z + 0.5 + w, y1 = y + 10 / 16
    const box = [[x1, z1, x1, z0], [x0, z0, x0, z1], [x0, z1, x1, z1], [x1, z0, x0, z0]]
    for (const [ax, az, bx, bz] of box) {
      const v0 = solid.vert(ax, y, az, tu + 7, tv + 16, s * 17, bl * 17, 255, 6, WHITE, 3)
      const v1 = solid.vert(bx, y, bz, tu + 9, tv + 16, s * 17, bl * 17, 255, 6, WHITE, 3)
      const v2 = solid.vert(bx, y1, bz, tu + 9, tv + 3, s * 17, bl * 17, 255, 6, WHITE, 3)
      const v3 = solid.vert(ax, y1, az, tu + 7, tv + 3, s * 17, bl * 17, 255, 6, WHITE, 3)
      solid.quad(v0, v1, v2, v3, false)
    }
    const t0 = solid.vert(x0, y1, z1, tu + 7, tv + 5, 255, 255, 255, 2, WHITE, 3), t1 = solid.vert(x1, y1, z1, tu + 9, tv + 5, 255, 255, 255, 2, WHITE, 3)
    const t2 = solid.vert(x1, y1, z0, tu + 9, tv + 3, 255, 255, 255, 2, WHITE, 3), t3 = solid.vert(x0, y1, z0, tu + 7, tv + 3, 255, 255, 255, 2, WHITE, 3)
    solid.quad(t0, t1, t2, t3, false)
  }
  function waterHeight(x, y, z) {
    if (y + 1 < HEIGHT && KIND[ids[pi(x, y + 1, z)]] === 'water') return 1
    const l = lvl[pi(x, y, z)]
    return l >= 8 ? 0.875 : Math.max(0.12, (l / 8) * 0.875)
  }
  function waterCell(x, y, z) {
    const [tu, tv] = TEX[ID.water][0]
    const h = waterHeight(x, y, z)
    for (let f = 0; f < 6; f += 1) {
      const F = FACES[f]
      const nx = x + F.n[0], ny = y + F.n[1], nz = z + F.n[2]
      const nid = ny < 0 ? ID.stone : ny >= HEIGHT ? ID.air : ids[pi(nx, ny, nz)]
      if (KIND[nid] === 'water') continue
      if (f === 3) { if (KIND[nid] !== 'air') continue } else if (f === 2) { if (OPAQUE[nid] && h >= 1) continue } else if (OPAQUE[nid]) continue
      const [s, bl] = lightOf(nx, Math.max(0, Math.min(ny, HEIGHT - 1)), nz)
      const vs = []
      for (let k = 0; k < 4; k += 1) {
        const cc = F.c[k]
        const yy = cc[1] === 1 ? h : 0
        vs.push(water.vert(x + cc[0], y + yy, z + cc[2], tu + ((k === 1 || k === 2) ? 16 : 0), tv + ((k === 2 || k === 3) ? 0 : 16), s * 17, bl * 17, 255, f, WHITE, f === 2 && h === 0.875 ? 1 : 0))
      }
      water.quad(vs[0], vs[1], vs[2], vs[3], false)
    }
  }
  return { solid: solid.out(), water: water.out() }
}
