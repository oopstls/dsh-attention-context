// Voxelvale: terrain generation off the main thread. Receives { seed, cx, cz }, answers with the chunk's
// blocks and fluid levels (transferred, not copied). The main thread can still generate a chunk itself
// when it needs one at once (for example a block read far away).
import { createTerrain } from './terrain.js'

let seed = null, terrain = null
self.onmessage = (e) => {
  const { cx, cz } = e.data
  if (seed !== e.data.seed) { seed = e.data.seed; terrain = createTerrain(seed) }
  const { blocks, fluid } = terrain.generate(cx, cz)
  self.postMessage({ seed, cx, cz, blocks, fluid }, [blocks.buffer, fluid.buffer])
}
