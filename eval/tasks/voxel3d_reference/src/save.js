// Voxelvale: world saves (version 2 with a block palette; version 1 still loads) and settings.
import { SAVE_VERSION, RENDER_DISTANCE, FOV, SENSITIVITY } from './config.js'
import { NAMES, ID, RENAMED } from './blocks.js'

export const worldKey = (seed) => `voxelvale:world:${seed}`
export const SETTINGS_KEY = 'voxelvale:settings'

function rle(arr) {
  const out = []
  for (let i = 0; i < arr.length;) { let j = i; while (j < arr.length && arr[j] === arr[i]) j += 1; out.push(arr[i], j - i); i = j }
  return out
}
function unrle(runs, n) {
  const a = new Uint8Array(n)
  let k = 0
  for (let i = 0; i < runs.length; i += 2) { a.fill(runs[i], k, k + runs[i + 1]); k += runs[i + 1] }
  return a
}

/** Serialize the changed chunks and the player state. */
export function serialize(g) {
  const palette = [...NAMES]
  const chunks = {}
  for (const key of g.world.modified) {
    const c = g.world.chunks.get(key)
    if (c !== undefined) chunks[`${c.cx},${c.cz}`] = { blocks: rle(c.blocks), fluid: rle(c.fluid) }
  }
  const p = g.player
  return JSON.stringify({
    version: SAVE_VERSION, seed: g.seed, palette, chunks,
    player: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, flying: p.flying },
    inventory: g.inventory, mode: g.mode, time: g.time,
  })
}

/** Parse a save of version 1 or 2 into { chunks: Map key -> {blocks, fluid}, player, inventory, mode, time }. */
export function parse(text) {
  const doc = JSON.parse(text)
  const out = { player: doc.player, inventory: doc.inventory, mode: doc.mode ?? 'survival', time: doc.time, chunks: new Map() }
  const fix = (name) => RENAMED[name] ?? name
  if (doc.version === 1) {
    // version 1: { chunks: { "cx,cz": [[name, count], ...] } } block names directly
    for (const [k, runs] of Object.entries(doc.chunks ?? {})) {
      const ids = []
      for (const [name, n] of runs) ids.push(ID[fix(name)] ?? 0, n)
      out.chunks.set(k, { blocks: unrle(ids, 16 * 16 * 128), fluid: null })
    }
    for (const s of [...(out.inventory?.hotbar ?? []), ...(out.inventory?.storage ?? [])]) if (s) s.id = fix(s.id)
  } else {
    const map = (doc.palette ?? NAMES).map(n => ID[fix(n)] ?? 0)
    for (const [k, v] of Object.entries(doc.chunks ?? {})) {
      if (!v) continue
      const ids = v.blocks.slice()
      for (let i = 0; i < ids.length; i += 2) ids[i] = map[ids[i]]
      out.chunks.set(k, { blocks: unrle(ids, 16 * 16 * 128), fluid: v.fluid ? unrle(v.fluid, 16 * 16 * 128) : null })
    }
    for (const s of [...(out.inventory?.hotbar ?? []), ...(out.inventory?.storage ?? [])]) if (s) s.id = fix(s.id)
  }
  return out
}

export function defaultSettings() {
  return { renderDistance: RENDER_DISTANCE, fov: FOV, sensitivity: SENSITIVITY, volume: 0.8, smoothLighting: true, shadows: true, reflections: true, clouds: true }
}
export function loadSettings(storage) {
  try { return { ...defaultSettings(), ...JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}') } } catch { return defaultSettings() }
}
export function saveSettings(storage, s) { storage.setItem(SETTINGS_KEY, JSON.stringify(s)) }
