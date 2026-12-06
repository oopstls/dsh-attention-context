// Ironhold: procedural texture atlas.
import { createRng } from '../rng.js'
import { INK_RGB } from '../config.js'

const SIZE = 256, TILE = 64
const LAYOUT = ['stone', 'brick', 'metal', 'floor', 'ceiling', 'exit', 'door', 'door_red', 'door_yellow']

export function generateAtlas(seed) {
  const rng = createRng(seed)
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  const tiles = {}
  LAYOUT.forEach((name, i) => {
    const tx = (i % 4) * TILE, ty = Math.floor(i / 4) * TILE
    tiles[name] = [tx / SIZE, ty / SIZE, (tx + TILE) / SIZE, (ty + TILE) / SIZE]
    const noise = new Float32Array(TILE * TILE).map(() => rng())
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
      const n = noise[y * TILE + x]
      let c = paint(name, x, y, n)
      c = c.map((v, k) => Math.max(INK_RGB[k], Math.min(255, Math.round(v))))
      const o = ((ty + y) * SIZE + tx + x) * 4
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255
    }
  })
  for (let o = 3; o < data.length; o += 4) if (data[o] === 0) { data[o - 3] = INK_RGB[0]; data[o - 2] = INK_RGB[1]; data[o - 1] = INK_RGB[2]; data[o] = 255 }
  return { size: SIZE, tileSize: TILE, data, tiles }
}

function paint(name, x, y, n) {
  const g = (v, j = 18) => [v + n * j, v + n * j, v + n * j + 4]
  switch (name) {
    case 'stone': { const edge = x % 32 === 0 || y % 21 === 0; return edge ? g(70) : g(112, 40) }
    case 'brick': {
      const row = Math.floor(y / 16), off = row % 2 ? 16 : 0
      const mortar = y % 16 < 2 || (x + off) % 32 < 2
      return mortar ? [178 + n * 10, 170 + n * 10, 160 + n * 10] : [150 + n * 40, 62 + n * 20, 44 + n * 14]
    }
    case 'metal': { const rivet = (x % 16 - 8) ** 2 + (y % 16 - 8) ** 2 < 4; const seam = x % 32 === 0 || y % 32 === 0; return rivet ? [200, 205, 212] : seam ? [60, 66, 74] : [104 + n * 22, 112 + n * 22, 122 + n * 22] }
    case 'floor': { const seam = x % 21 === 0 || y % 16 === 0; return seam ? [52, 48, 44] : [96 + n * 30, 88 + n * 26, 78 + n * 22] }
    case 'ceiling': { const seam = y % 8 === 0; return seam ? [34, 28, 24] : [70 + n * 20, 54 + n * 16, 40 + n * 12] }
    case 'exit': { const check = (Math.floor(x / 8) + Math.floor(y / 8)) % 2; return check ? [230 + n * 20, 210 + n * 20, 60] : [40 + n * 20, 150 + n * 30, 70] }
    default: {
      const plank = x % 16 === 0 ? [70, 46, 30] : [128 + n * 30, 88 + n * 22, 52 + n * 16]
      const dx = x - 32, dy = y - 32
      if (name === 'door_red' && Math.abs(dx) + Math.abs(dy) < 30) return [210 + n * 30, 40, 36]
      if (name === 'door_yellow' && dx * dx + dy * dy < 26 * 26) return [232 + n * 20, 200 + n * 20, 40]
      return plank
    }
  }
}
