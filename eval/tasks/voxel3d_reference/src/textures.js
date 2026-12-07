// Voxelvale: procedural 16x16 pixel-art textures packed into one RGBA atlas.
import { hash3 } from './rng.js'

export const TILE = 16
export const ATLAS_TILES = 16
export const ATLAS_SIZE = TILE * ATLAS_TILES

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)))

function noiseTile(seed, base, amp, opts = {}) {
  const [r, g, b] = hex(base)
  return (x, y) => {
    const n = (hash3(seed, x, y, 0) - 0.5) * 2 * amp
    const m = opts.blotch ? (hash3(seed + 1, x >> 1, y >> 1, 0) - 0.5) * opts.blotch : 0
    return [clamp(r + n + m), clamp(g + n + m), clamp(b + n + m), 255]
  }
}
function speckle(seed, base, amp, spot, chance) {
  const bg = noiseTile(seed, base, amp, { blotch: 18 })
  const [r, g, b] = hex(spot)
  return (x, y) => {
    const h = hash3(seed + 7, x >> 1, y >> 1, 3)
    if (h < chance && hash3(seed + 9, x, y, 1) < 0.75) { const s = (hash3(seed, x, y, 2) - 0.5) * 30; return [clamp(r + s), clamp(g + s), clamp(b + s), 255] }
    return bg(x, y)
  }
}

const GEN = {
  bedrock: speckle(11, '#3A3A3E', 22, '#18181C', 0.35),
  stone: noiseTile(12, '#7E7E84', 16, { blotch: 14 }),
  dirt: speckle(13, '#7A5634', 14, '#5C3E22', 0.25),
  grass_top: noiseTile(14, '#B8B8B8', 26, { blotch: 16 }),
  grass_side: (x, y) => {
    const fringe = y < 3 + Math.floor(hash3(15, x, 0, 0) * 3)
    return fringe ? noiseTile(14, '#6FA84A', 18)(x, y) : speckle(13, '#7A5634', 14, '#5C3E22', 0.25)(x, y)
  },
  sand: noiseTile(16, '#DCCB8E', 10, { blotch: 8 }),
  water: noiseTile(17, '#FFFFFF', 10),
  rubble: (x, y) => {
    const cell = hash3(18, Math.floor((x + (y >> 2) * 3) / 4), y >> 2, 0)
    const edge = (x % 4 === 0) || (y % 4 === 0)
    const v = 100 + cell * 60 - (edge ? 35 : 0) + (hash3(19, x, y, 0) - 0.5) * 16
    return [clamp(v), clamp(v), clamp(v + 4), 255]
  },
  timber: (x, y) => {
    const board = y >> 2
    const seam = y % 4 === 3 || ((x + board * 5) % 16 === 0)
    const grain = (hash3(20, x >> 2, y, board) - 0.5) * 18
    return seam ? [92, 62, 34, 255] : [clamp(178 + grain), clamp(132 + grain), clamp(78 + grain * 0.6), 255]
  },
  brick: (x, y) => {
    const row = y >> 2, off = (row & 1) * 4
    const mortar = y % 4 === 3 || (x + off) % 8 === 7
    if (mortar) return [196, 188, 178, 255]
    const s = (hash3(21, (x + off) >> 3, row, 0) - 0.5) * 30 + (hash3(22, x, y, 0) - 0.5) * 14
    return [clamp(158 + s), clamp(72 + s * 0.5), clamp(58 + s * 0.4), 255]
  },
  glass: (x, y) => {
    const frame = x === 0 || y === 0 || x === 15 || y === 15
    const streak = (x === y + 3 || x === y + 4) && x > 4 && x < 12
    return frame ? [214, 236, 240, 255] : streak ? [240, 250, 255, 150] : [200, 230, 240, 40]
  },
  gravel: speckle(23, '#86807A', 26, '#5E5852', 0.45),
  clay: noiseTile(24, '#9EA4B0', 8, { blotch: 10 }),
  coal_ore: speckle(25, '#7E7E84', 14, '#26262A', 0.22),
  iron_ore: speckle(26, '#7E7E84', 14, '#C89A78', 0.2),
  gold_ore: speckle(27, '#7E7E84', 14, '#F2D04A', 0.18),
  oak_log: (x, y) => { const s = (hash3(28, x, y >> 2, 0) - 0.5) * 22; const dark = x % 5 === 0; return [clamp((dark ? 82 : 110) + s), clamp((dark ? 60 : 82) + s), clamp((dark ? 36 : 50) + s), 255] },
  oak_log_top: (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); const ring = Math.floor(d) % 3 === 0; return d > 7 ? [100, 74, 44, 255] : ring ? [150, 112, 66, 255] : [182, 142, 88, 255] },
  oak_leaves: (x, y) => { const h = hash3(29, x, y, 0); if (h < 0.18) return [0, 0, 0, 0]; const v = 150 + (h - 0.5) * 70; return [clamp(v), clamp(v), clamp(v), 255] },
  tall_grass: (x, y) => { const blade = [2, 5, 7, 10, 13].some(c => Math.abs(x - c - (15 - y) * (c < 8 ? -0.15 : 0.15)) < 0.9) && y > 2 + (x % 3); return blade ? [clamp(170 + (hash3(30, x, y, 0) - 0.5) * 40), clamp(170 + (hash3(30, x, y, 0) - 0.5) * 40), clamp(170 + (hash3(30, x, y, 0) - 0.5) * 40), 255] : [0, 0, 0, 0] },
  flower_red: (x, y) => { if (Math.abs(x - 7.5) < 1 && y > 7) return [70, 140, 50, 255]; if (Math.hypot(x - 7.5, y - 5) < 3.2) return Math.hypot(x - 7.5, y - 5) < 1.2 ? [250, 210, 60, 255] : [210, 40, 50, 255]; return [0, 0, 0, 0] },
  flower_yellow: (x, y) => { if (Math.abs(x - 7.5) < 1 && y > 7) return [70, 140, 50, 255]; if (Math.hypot(x - 7.5, y - 5) < 3.2) return Math.hypot(x - 7.5, y - 5) < 1.2 ? [200, 120, 30, 255] : [250, 220, 60, 255]; return [0, 0, 0, 0] },
  sandstone: (x, y) => { const band = y % 5 === 0; const s = (hash3(31, x, y, 0) - 0.5) * 10; return band ? [190, 168, 112, 255] : [clamp(214 + s), clamp(196 + s), clamp(140 + s), 255] },
  sandstone_top: noiseTile(32, '#D8C48C', 8),
  cactus: (x, y) => { const rib = x % 4 === 1; const s = (hash3(33, x, y, 0) - 0.5) * 18; return (x === 0 || x === 15) ? [40, 90, 40, 255] : rib ? [clamp(60 + s), clamp(130 + s), clamp(60 + s), 255] : [clamp(80 + s), clamp(150 + s), clamp(70 + s), 255] },
  cactus_top: (x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); return d > 6.5 ? [40, 90, 40, 255] : [96, 160, 80, 255] },
  snow: noiseTile(34, '#F2F6FA', 6),
  ice: (x, y) => { const crack = hash3(35, x >> 1, y, 0) < 0.08; return crack ? [230, 245, 255, 220] : [150, 190, 235, 170] },
  spruce_log: (x, y) => { const s = (hash3(36, x, y >> 2, 0) - 0.5) * 18; const dark = x % 4 === 0; return [clamp((dark ? 50 : 70) + s), clamp((dark ? 36 : 50) + s), clamp((dark ? 24 : 32) + s), 255] },
  spruce_log_top: (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d > 7 ? [60, 42, 28, 255] : Math.floor(d) % 2 ? [120, 92, 60, 255] : [140, 108, 70, 255] },
  spruce_leaves: (x, y) => { const h = hash3(37, x, y, 0); if (h < 0.12) return [0, 0, 0, 0]; const v = 120 + (h - 0.5) * 60; return [clamp(v), clamp(v), clamp(v), 255] },
  mud: speckle(38, '#4E3B2A', 12, '#3A2A1C', 0.3),
  torch: (x, y) => { if (x >= 7 && x <= 8 && y >= 6) return [130, 96, 54, 255]; if (x >= 6 && x <= 9 && y >= 3 && y < 6) return [255, 220, 120, 255]; return [0, 0, 0, 0] },
  ash: noiseTile(39, '#8C8A88', 18, { blotch: 12 }),
  basalt: (x, y) => { const col = x % 5 === 0; const s = (hash3(40, x, y, 0) - 0.5) * 14; return col ? [36, 36, 40, 255] : [clamp(60 + s), clamp(60 + s), clamp(66 + s), 255] },
  basalt_top: (x, y) => { const s = (hash3(41, x, y, 0) - 0.5) * 12; const edge = x === 0 || y === 0 || x === 8 || y === 8; return edge ? [40, 40, 44, 255] : [clamp(70 + s), clamp(70 + s), clamp(76 + s), 255] },
}
for (let k = 0; k < 10; k += 1) {
  GEN[`crack_${k}`] = (x, y) => {
    const h = hash3(50, x, y, 0)
    const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5)
    const lines = (Math.abs(dx - dy) < 0.8 || Math.abs(x - 7.5 - (y - 7.5) * 0.3) < 0.7 || Math.abs(y - 4 - x * 0.4) < 0.6) && Math.max(dx, dy) < 1.5 + k * 0.75
    return lines || h < k * 0.025 ? [20, 20, 24, 200] : [0, 0, 0, 0]
  }
}

export const TILE_NAMES = Object.keys(GEN)
export const TILE_INDEX = Object.fromEntries(TILE_NAMES.map((n, i) => [n, i]))

/** Build the atlas pixels (RGBA, ATLAS_SIZE square). Deterministic. */
export function buildAtlas() {
  const data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4)
  TILE_NAMES.forEach((name, i) => {
    const tx = (i % ATLAS_TILES) * TILE, ty = Math.floor(i / ATLAS_TILES) * TILE
    for (let y = 0; y < TILE; y += 1) {
      for (let x = 0; x < TILE; x += 1) {
        const c = GEN[name](x, y)
        const o = ((ty + y) * ATLAS_SIZE + tx + x) * 4
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c[3]
      }
    }
  })
  return data
}

/** Atlas pixel origin of a tile. */
export function tileOrigin(name) {
  const i = TILE_INDEX[name]
  return [(i % ATLAS_TILES) * TILE, Math.floor(i / ATLAS_TILES) * TILE]
}
