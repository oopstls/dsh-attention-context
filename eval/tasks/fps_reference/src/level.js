// Ironhold: level file parsing and grid queries.
import { AMBIENT, CELL } from './config.js'

const WALLS = { '#': 'stone', B: 'brick', M: 'metal' }
const ENTITY = { g: 'grunt', w: 'warden', c: 'charger', h: 'health', a: 'armor', b: 'bullets', S: 'shells', o: 'rockets', r: 'redkey', y: 'yellowkey', 2: 'shotgun', 3: 'launcher', L: 'lamp' }
const FACING = { N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 }

function hexToRGB(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] }

export function parseLevel(text) {
  const lines = text.replace(/\r/gu, '').split('\n')
  const headers = {}
  let i = 0
  for (; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (line === 'grid:') break
    if (line === '') continue
    const m = /^(\w+):\s*(.*)$/u.exec(line)
    if (!m) throw new Error(`line ${i + 1}: expected "key: value"`)
    headers[m[1]] = m[2].trim()
  }
  if (i >= lines.length) throw new Error(`line ${lines.length}: missing "grid:"`)
  for (const key of ['name', 'sky', 'fog']) if (headers[key] === undefined) throw new Error(`line ${i + 1}: missing header "${key}"`)
  const rows = []
  for (let j = i + 1; j < lines.length; j += 1) { if (lines[j].trim() !== '') rows.push({ text: lines[j].replace(/\s+$/u, ''), line: j + 1 }) }
  if (rows.length === 0) throw new Error(`line ${i + 2}: empty grid`)
  const width = rows[0].text.length
  const cells = [], entities = [], secrets = [], exits = []
  let spawn = null
  rows.forEach(({ text: row, line }, r) => {
    if (row.length !== width) throw new Error(`line ${line}: row has ${row.length} cells, expected ${width}`)
    const out = []
    for (let c = 0; c < width; c += 1) {
      const ch = row[c]
      const x = (c + 0.5) * CELL, z = (r + 0.5) * CELL
      if (WALLS[ch]) out.push({ type: 'wall', material: WALLS[ch] })
      else if (ch === 'D' || ch === 'R' || ch === 'Y') out.push({ type: 'door', lock: ch === 'R' ? 'red' : ch === 'Y' ? 'yellow' : null })
      else if (ch === 'E') { out.push({ type: 'exit' }); exits.push({ col: c, row: r }) }
      else if (ch === '?') { out.push({ type: 'floor', secret: true }); secrets.push({ col: c, row: r }) }
      else if (ch === '.') out.push({ type: 'floor' })
      else if (ch === 'P') {
        if (spawn) throw new Error(`line ${line}: second player start`)
        spawn = { x, z, yaw: FACING[headers.facing ?? 'N'] ?? 0 }
        out.push({ type: 'floor' })
      } else if (ENTITY[ch]) { out.push({ type: 'floor' }); entities.push({ type: ENTITY[ch], col: c, row: r, x, z }) }
      else throw new Error(`line ${line}: unknown grid character "${ch}"`)
    }
    cells.push(out)
    const edge = r === 0 || r === rows.length - 1
    if (out.some((cell, c) => (edge || c === 0 || c === width - 1) && cell.type !== 'wall')) throw new Error(`line ${line}: the outer border of the level must be wall`)
  })
  if (!spawn) throw new Error(`line ${rows.at(-1).line}: no player start (P)`)
  const [near, far] = headers.fog.split(/\s+/u).map(Number)
  return { name: headers.name, sky: headers.sky, skyRGB: hexToRGB(headers.sky), fog: { near, far }, ambient: headers.ambient === undefined ? AMBIENT : Number(headers.ambient), width, height: rows.length, cells, spawn, entities, secrets, exits }
}

export function cellAt(level, col, row) {
  if (row < 0 || col < 0 || row >= level.height || col >= level.width) return { type: 'wall', material: 'stone' }
  return level.cells[row][col]
}
export const worldToCell = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)]
