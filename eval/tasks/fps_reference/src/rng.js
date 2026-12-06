// Ironhold: seeded pseudo-random numbers (mulberry32).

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
