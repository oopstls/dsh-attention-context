// Ironhold: static level mesh (walls, floors, ceilings) as typed arrays.
import { CELL, WALL_HEIGHT } from '../config.js'
import { cellAt } from '../level.js'

const DIRS = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]]

export function buildLevelMesh(level, atlas) {
  const faces = [], pos = [], nor = [], uv = [], idx = []
  const quad = (face, corners, normal) => {
    const base = pos.length / 3
    const [u0, v0, u1, v1] = atlas.tiles[face.material]
    const uvs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]
    corners.forEach((p, k) => { pos.push(...p); nor.push(...normal); uv.push(...uvs[k]) })
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    faces.push(face)
  }
  for (let row = 0; row < level.height; row += 1) {
    for (let col = 0; col < level.width; col += 1) {
      const cell = level.cells[row][col]
      if (cell.type === 'wall') continue
      const x0 = col * CELL, x1 = x0 + CELL, z0 = row * CELL, z1 = z0 + CELL, H = WALL_HEIGHT
      for (const [dir, dc, dr] of DIRS) {
        const n = cellAt(level, col + dc, row + dr)
        if (n.type !== 'wall') continue
        const face = { kind: 'wall', col, row, dir, material: n.material }
        // bottom-left, bottom-right, top-right, top-left as seen from inside the open cell (counter-clockwise)
        if (dir === 'N') quad(face, [[x0, 0, z0], [x1, 0, z0], [x1, H, z0], [x0, H, z0]], [0, 0, 1])
        if (dir === 'S') quad(face, [[x1, 0, z1], [x0, 0, z1], [x0, H, z1], [x1, H, z1]], [0, 0, -1])
        if (dir === 'E') quad(face, [[x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0]], [-1, 0, 0])
        if (dir === 'W') quad(face, [[x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1]], [1, 0, 0])
      }
      quad({ kind: 'floor', col, row, dir: 'up', material: cell.type === 'exit' ? 'exit' : 'floor' }, [[x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]], [0, 1, 0])
      quad({ kind: 'ceiling', col, row, dir: 'down', material: 'ceiling' }, [[x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1]], [0, -1, 0])
    }
  }
  return { faces, positions: new Float32Array(pos), normals: new Float32Array(nor), uvs: new Float32Array(uv), indices: new Uint32Array(idx) }
}
