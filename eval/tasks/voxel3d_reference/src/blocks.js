// Voxelvale: block registry (ids, physical and render properties, textures, drops).

/** kind: cube | leaves | glass | cross | torch | water | air. Solid = collides. Opaque = stops light and hides faces. */
const DEFS = [
  ['air', { kind: 'air' }],
  ['bedrock', { tex: 'bedrock' }],
  ['stone', { tex: 'stone', drop: 'rubble' }],
  ['dirt', { tex: 'dirt' }],
  ['grass', { tex: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, tint: 'grass', drop: 'dirt' }],
  ['sand', { tex: 'sand' }],
  ['water', { kind: 'water', tex: 'water' }],
  ['rubble', { tex: 'rubble' }],
  ['timber', { tex: 'timber' }],
  ['brick', { tex: 'brick' }],
  ['glass', { kind: 'glass', tex: 'glass', drop: null }],
  ['gravel', { tex: 'gravel' }],
  ['clay', { tex: 'clay' }],
  ['coal_ore', { tex: 'coal_ore' }],
  ['iron_ore', { tex: 'iron_ore' }],
  ['gold_ore', { tex: 'gold_ore' }],
  ['oak_log', { tex: { top: 'oak_log_top', side: 'oak_log', bottom: 'oak_log_top' } }],
  ['oak_leaves', { kind: 'leaves', tex: 'oak_leaves', tint: 'leaves', drop: null }],
  ['tall_grass', { kind: 'cross', tex: 'tall_grass', tint: 'grass', drop: null }],
  ['flower_red', { kind: 'cross', tex: 'flower_red' }],
  ['flower_yellow', { kind: 'cross', tex: 'flower_yellow' }],
  ['sandstone', { tex: { top: 'sandstone_top', side: 'sandstone', bottom: 'sandstone_top' } }],
  ['cactus', { tex: { top: 'cactus_top', side: 'cactus', bottom: 'cactus_top' } }],
  ['snow', { tex: 'snow' }],
  ['ice', { kind: 'glass', tex: 'ice', drop: null }],
  ['spruce_log', { tex: { top: 'spruce_log_top', side: 'spruce_log', bottom: 'spruce_log_top' } }],
  ['spruce_leaves', { kind: 'leaves', tex: 'spruce_leaves', tint: 'leaves', drop: null }],
  ['mud', { tex: 'mud', drop: 'dirt' }],
  ['torch', { kind: 'torch', tex: 'torch', light: 14 }],
  ['ash', { tex: 'ash' }],
  ['basalt', { tex: { top: 'basalt_top', side: 'basalt', bottom: 'basalt_top' } }],
]

export const BLOCKS = DEFS.map(([name, d], id) => {
  const kind = d.kind ?? 'cube'
  const tex = typeof d.tex === 'string' ? { top: d.tex, side: d.tex, bottom: d.tex } : d.tex ?? null
  return {
    id, name, kind, tex, tint: d.tint ?? null, light: d.light ?? 0,
    solid: kind === 'cube' || kind === 'leaves' || kind === 'glass',
    opaque: kind === 'cube',
    // Faces of this block are hidden next to these neighbours.
    drop: d.drop === undefined ? name : d.drop,
  }
})
export const ID = Object.fromEntries(BLOCKS.map(b => [b.name, b.id]))
export const NAMES = BLOCKS.map(b => b.name)
export const SOLID = Uint8Array.from(BLOCKS, b => (b.solid ? 1 : 0))
export const OPAQUE = Uint8Array.from(BLOCKS, b => (b.opaque ? 1 : 0))
export const EMIT = Uint8Array.from(BLOCKS, b => b.light)
/** Blocks that need a solid block under them. */
export const NEEDS_SUPPORT = Uint8Array.from(BLOCKS, b => (b.kind === 'cross' || b.kind === 'torch' ? 1 : 0))
/** Sky light loses one extra level going down through these. */
export const DIMS_SKY = Uint8Array.from(BLOCKS, b => (b.kind === 'leaves' || b.kind === 'water' ? 1 : 0))
/** Blocks a placed block may replace. */
export const REPLACEABLE = Uint8Array.from(BLOCKS, b => (b.kind === 'air' || b.kind === 'water' || b.kind === 'cross' ? 1 : 0))
/** Version 1 saves used these names. */
export const RENAMED = { cobblestone: 'rubble', planks: 'timber' }

/** Display name of a block id. */
export function label(name) {
  return name.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
}
