// Voxelvale: seeded random numbers (mulberry32 and integer hashes).

/**
 * Create a deterministic random number generator.
 * @param {number} seed - any 32-bit integer.
 * @returns {() => number} a function returning floats in [0, 1).
 */
export function createRng(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mix(h) {
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}

/** A float in [0, 1) that depends only on (seed, x, z). */
export function hash2(seed, x, z) {
  return mix(mix(mix(seed | 0) ^ (x | 0)) ^ Math.imul(z | 0, 0x9e3779b1)) / 4294967296
}

/** A float in [0, 1) that depends only on (seed, x, y, z). */
export function hash3(seed, x, y, z) {
  return mix(mix(mix(mix(seed | 0) ^ (x | 0)) ^ Math.imul(y | 0, 0x85ebca6b)) ^ Math.imul(z | 0, 0x9e3779b1)) / 4294967296
}
