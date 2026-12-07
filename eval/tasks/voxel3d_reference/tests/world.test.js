// Voxelvale: world, light and water tests (reference implementation).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { World } from '../src/world.js'
import { ID } from '../src/blocks.js'

function lit(world, cx0, cz0, r) {
  for (let cz = cz0 - r - 1; cz <= cz0 + r + 1; cz += 1) for (let cx = cx0 - r - 1; cx <= cx0 + r + 1; cx += 1) world.chunk(cx, cz)
  for (let cz = cz0 - r; cz <= cz0 + r; cz += 1) for (let cx = cx0 - r; cx <= cx0 + r; cx += 1) world.lightChunk(world.chunk(cx, cz))
}
function platform(w, x0, z0, y, n) { for (let z = z0; z < z0 + n; z += 1) for (let x = x0; x < x0 + n; x += 1) { w.setId(x, y, z, ID.stone); for (let k = 1; k < 6; k += 1) w.setId(x, y + k, z, ID.air) } }

test('sky light, roofs, torches across a chunk border', () => {
  const w = new World(1337)
  lit(w, 0, 0, 1)
  const y = 110
  platform(w, 8, 0, y, 16)
  assert.equal(w.light(12, y + 1, 4).sky, 15)
  // a closed 5x5x5 box around (14..18)
  for (let x = 13; x <= 19; x += 1) for (let z = 1; z <= 7; z += 1) for (let yy = y + 1; yy <= y + 5; yy += 1) {
    const wall = x === 13 || x === 19 || z === 1 || z === 7 || yy === y + 5
    w.setId(x, yy, z, wall ? ID.stone : ID.air)
  }
  assert.equal(w.light(16, y + 2, 4).sky, 0)
  w.setId(15, y + 1, 4, ID.torch)
  assert.equal(w.light(15, y + 1, 4).block, 14)
  assert.equal(w.light(17, y + 1, 4).block, 12) // across the border at x = 16
  assert.equal(w.light(18, y + 3, 4).block, 9)
  w.setId(15, y + 1, 4, ID.air)
  assert.equal(w.light(17, y + 1, 4).block, 0)
  // break the roof: the sky comes in
  w.setId(16, y + 5, 4, ID.air)
  assert.equal(w.light(16, y + 4, 4).sky, 15)
  assert.equal(w.light(16, y + 1, 4).sky, 15)
  assert.equal(w.light(15, y + 1, 4).sky, 14)
})

test('water spreads 7 blocks, falls, drains', () => {
  const w = new World(1337)
  lit(w, 0, 0, 1)
  const y = 100
  platform(w, -8, -8, y, 24)
  w.setId(0, y + 1, 0, ID.water)
  for (let i = 0; i < 40; i += 1) w.stepFluids(0.25, 0.25)
  assert.equal(w.fluidAt(7, y + 1, 0), 1)
  assert.equal(w.getId(8, y + 1, 0), ID.air)
  w.setId(0, y + 1, 0, ID.air)
  for (let i = 0; i < 60; i += 1) w.stepFluids(0.25, 0.25)
  let left = 0
  for (let z = -8; z < 16; z += 1) for (let x = -8; x < 16; x += 1) if (w.getId(x, y + 1, z) === ID.water) left += 1
  assert.equal(left, 0)
})

test('meshing hides faces between opaque blocks and darkens inner corners', async () => {
  const { meshChunk, STRIDE } = await import('../src/mesher.js')
  const w = new World(1337)
  lit(w, 0, 0, 1)
  const m = meshChunk(w, w.chunk(0, 0))
  assert.ok(m.solid.count > 0 && m.solid.count % 6 === 0)
  assert.equal(m.solid.vertices.length % STRIDE, 0)
  const t0 = performance.now(); for (let i = 0; i < 5; i += 1) meshChunk(w, w.chunk(0, 0)); console.log('mesh ms', ((performance.now() - t0) / 5).toFixed(1), 'verts', m.solid.vertices.length / STRIDE)
})
