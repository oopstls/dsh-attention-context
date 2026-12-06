#!/usr/bin/env python3
"""Long-context task "Blockcraft": a browser voxel sandbox built over 27 user turns.

Built for the attention study: the session grows far past what one context can hold comfortably
(spec chapters, four large playtest logs with bug reports buried in chat noise, repeated test runs),
the user changes earlier decisions mid-way (world height, a block rename, a physics retune and a
partial revert), house rules are stated once in chat only, and the last turn asks handover questions
that need details from much earlier. Quality is scored by hidden tests (eval/tasks/verify_voxel.mjs)
against the final workspace and against per-turn snapshots.

    voxel.py <workspace>    (normally through make_task.py voxel <workspace>)

Deterministic: the same files on every build.
"""
import json, os, random, textwrap

ROOT = os.path.dirname(os.path.abspath(__file__))

README = """
# Blockcraft

A small block-building sandbox that runs in the browser: plain ES modules, no build step, no
dependencies. Game logic lives in pure modules under `src/` that also run under Node, so every rule
can be unit-tested with `node --test`.

## Layout

| Path | What |
|---|---|
| `index.html` | page that loads `src/main.js` as a module |
| `src/` | game modules (one per spec chapter, see below) |
| `src/rng.js` | seeded PRNG (`createRng(seed)`, `hash3(seed, x, z)`), already written |
| `tests/` | `node:test` unit tests, run with `npm test` |
| `docs/spec/` | the game design spec, one chapter per subsystem |
| `playtest/` | raw logs from playtest sessions (chat, server events, reports) |

Modules and the chapters that specify them:

| Module | Chapter |
|---|---|
| `src/config.js`, `src/blocks.js` | 01 blocks |
| `src/chunk.js`, `src/world.js` | 02 world |
| `src/noise.js`, `src/terrain.js` | 03 terrain |
| `src/physics.js` | 04 physics |
| `src/raycast.js` | 05 interaction |
| `src/inventory.js` | 06 inventory |
| `src/crafting.js` | 07 crafting |
| `src/mining.js` | 08 mining |
| `src/lighting.js` | 09 lighting |
| `src/save.js` | 10 saves |
| `src/fluids.js` | 11 fluids |
| `src/mesher.js` | 12 meshing |
| `src/daycycle.js` | 13 day cycle |
| `src/mobs.js` | 14 mobs |
| `src/main.js`, `src/render.js`, `src/input.js` | 15 browser client |

Every module must import under plain Node (no `window`/`document` access at import time), because the
tests and the integration checks import them directly. Exported names in the spec are part of the
public API: other teams' tools import them, so keep the names and signatures exactly as specified.

## Running

```
npm test            # node --test tests/
```
"""

PACKAGE = {"name": "blockcraft", "version": "0.1.0", "private": True, "type": "module",
           "scripts": {"test": "node --test tests/"}}

RNG = """
// Blockcraft: seeded pseudo-random numbers (mulberry32) and coordinate hashing.

/**
 * Create a deterministic random number generator.
 * @param {number} seed - any 32-bit integer.
 * @returns {() => number} a function returning floats in [0, 1).
 */
export function createRng(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Hash a world seed and an integer column into a 32-bit integer (for per-column decisions).
 * @param {number} seed
 * @param {number} x
 * @param {number} z
 * @returns {number} unsigned 32-bit hash.
 */
export function hash3(seed, x, z) {
  let h = (seed >>> 0) ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
"""

RNG_TEST = """
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRng, hash3 } from '../src/rng.js'

test('createRng is deterministic', () => {
  const a = createRng(42), b = createRng(42)
  for (let i = 0; i < 5; i++) assert.equal(a(), b())
})

test('hash3 differs per column', () => {
  assert.notEqual(hash3(1, 0, 0), hash3(1, 1, 0))
})
"""

INDEX_HTML = """
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Blockcraft</title></head>
<body>
<canvas id="game" width="960" height="540"></canvas>
<script type="module" src="src/main.js"></script>
</body>
</html>
"""

MAIN_STUB = """
// Blockcraft: browser entry point (to be written in chapter 15).
export function start() {}
"""

# ------------------------------------------------------------------ spec chapters

SPEC = {}

SPEC['00-overview'] = """
# 00 Overview

Blockcraft is a sandbox: the player walks over a procedurally generated block world, breaks and
places blocks, crafts items and survives simple mobs. The world is made of unit cubes on an integer
grid. `x` and `z` are horizontal, `y` is up. A block at integer coordinates `(x, y, z)` occupies the
cube `[x, x+1) × [y, y+1) × [z, z+1)`.

The world is split into chunks of `CHUNK_SIZE × WORLD_HEIGHT × CHUNK_SIZE` blocks. Chunks are generated
lazily from the world seed. All randomness in the game is derived from the world seed through
`src/rng.js` so that a seed always produces the same world and the same simulation.

Each chapter below specifies one module: its exported API, the exact rules, and the edge cases that
tests are expected to cover. When a chapter gives a number, that number lives in `src/config.js` under
the name given in the chapter, and other modules read it from there.

Chapters are implemented in order; later chapters build on earlier ones. The browser client
(chapter 15) comes last.
"""

SPEC['01-blocks'] = """
# 01 Blocks

## config.js

`src/config.js` exports every tunable number of the game as a named `const`. Chapter 01 adds:

| Name | Value |
|---|---|
| `CHUNK_SIZE` | 16 |
| `WORLD_HEIGHT` | 64 |
| `SEA_LEVEL` | 28 |
| `TERRAIN_MIN` | 20 |
| `TERRAIN_MAX` | 50 |
| `STACK_MAX` | 64 |

Later chapters add their own constants to the same file.

## blocks.js

Exports:

- `BLOCKS`: an array indexed by block id. Each entry is a frozen object
  `{ id, name, solid, transparent, hardness, tool, requiresTool, light }`.
- `blockId(name)`: the id of a block name; throws `Error` for an unknown name.
- `getBlock(id)`: the entry for an id; throws `Error` for an unknown id.

The block table. Ids are permanent once assigned (saves store ids).

| id | name | solid | transparent | hardness | tool | requiresTool | light |
|---|---|---|---|---|---|---|---|
| 0 | air | false | true | 0 | null | false | 0 |
| 1 | grass | true | false | 0.6 | shovel | false | 0 |
| 2 | dirt | true | false | 0.5 | shovel | false | 0 |
| 3 | stone | true | false | 1.5 | pickaxe | true | 0 |
| 4 | sand | true | false | 0.5 | shovel | false | 0 |
| 5 | water | false | true | Infinity | null | false | 0 |
| 6 | log | true | false | 2.0 | axe | false | 0 |
| 7 | leaves | true | true | 0.2 | null | false | 0 |
| 8 | planks | true | false | 2.0 | axe | false | 0 |
| 9 | glass | true | true | 0.3 | null | false | 0 |
| 10 | cobblestone | true | false | 2.0 | pickaxe | true | 0 |
| 11 | coal_ore | true | false | 3.0 | pickaxe | true | 0 |
| 12 | iron_ore | true | false | 3.0 | pickaxe | true | 0 |
| 13 | torch | false | true | 0 | null | false | 14 |
| 14 | crafting_table | true | false | 2.5 | axe | false | 0 |
| 15 | bedrock | true | false | Infinity | null | false | 0 |

"Transparent" means light and visibility pass through the block (chapters 09 and 12); "solid" means
entities collide with it (chapter 04). Leaves and glass are solid and transparent. Water and torches
are neither solid nor opaque.

Items that are not blocks (sticks, coal, tools, saplings) are referred to by name only; see chapters
06–08. Block items use the block's name.
"""

SPEC['02-world'] = """
# 02 World and chunks

## chunk.js

`export class Chunk` with:

- `constructor(cx, cz)`: chunk coordinates; allocates `this.blocks = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT)` (all air).
- `get(x, y, z)` / `set(x, y, z, id)` with local coordinates `0 <= x, z < CHUNK_SIZE`, `0 <= y < WORLD_HEIGHT`.
- Index layout: `index = (y * CHUNK_SIZE + z) * CHUNK_SIZE + x`. Saves (chapter 10) depend on this order.
- `this.modified`: `false` after construction and after generation, set to `true` by any `set` made
  through `World.setBlock` (generation writes do not count; see below).

## world.js

`export class World` with:

- `constructor(seed, options = {})`: `options.generate` (default `true`) controls whether missing
  chunks are generated with `generateChunk` from chapter 03. With `generate: false` every chunk starts
  as all air. Tests build hand-made scenes with `new World(seed, { generate: false })`, so this option
  is required.
- `this.seed`, and `this.chunks`: a `Map` from the key `"cx,cz"` to `Chunk`.
- `getChunk(cx, cz)`: returns the chunk, creating (and generating, unless disabled) it on first use.
- `getBlock(x, y, z)`: world coordinates, any integers. `y < 0` returns bedrock (15); `y >= WORLD_HEIGHT` returns air (0).
- `setBlock(x, y, z, id)`: returns `true` when stored, `false` (and stores nothing) when `y` is out of range. Marks the chunk modified.

Also export the coordinate helpers:

- `chunkCoord(v)`: `Math.floor(v / CHUNK_SIZE)`.
- `localCoord(v)`: `v - chunkCoord(v) * CHUNK_SIZE`, always in `[0, CHUNK_SIZE)`.

Negative coordinates are ordinary: block `x = -1` lives in chunk `-1` at local `15`, block `x = -16`
in chunk `-1` at local `0`, block `x = -17` in chunk `-2` at local `15`.
"""

SPEC['03-terrain'] = """
# 03 Terrain

## noise.js

`heightAt(seed, x, z)` returns the terrain surface height of column `(x, z)`: an integer in
`[TERRAIN_MIN, TERRAIN_MAX]`, the same for the same arguments, smooth (two horizontally adjacent
columns differ by at most 2) and varied (any 64 × 64 area has at least 5 distinct heights for any
seed). Build it from value noise over a lattice of `hash3` values with at least two octaves; use only
`src/rng.js` for randomness.

## terrain.js

`generateChunk(chunk, seed)` fills a fresh chunk. For each column with surface height `h = heightAt(seed, x, z)`:

1. `y = 0`: bedrock.
2. `1 <= y <= h - 4`: stone, except ores (below).
3. `h - 3 <= y <= h - 1`: dirt.
4. `y = h`: grass.
5. Beaches: when `h <= SEA_LEVEL + 1`, the blocks at `h - 2 .. h` are sand instead of dirt/grass.
6. Water: when `h < SEA_LEVEL`, every block `h + 1 .. SEA_LEVEL` is water.
7. Everything above is air.

Ores replace stone only: for each stone block, with `r = createRng(hash3(seed, x * 31 + y, z))()`,
the block is coal_ore when `r < 0.01`, and iron_ore when `0.01 <= r < 0.015` and `y <= 16`.

Generation writes do not mark the chunk modified.

## Trees

After the terrain, trees are placed (still inside `generateChunk`). A column whose surface block is
grass and whose height satisfies `h >= SEA_LEVEL + 2` grows a tree when
`createRng(hash3(seed ^ 0x5eed, x, z))() < 0.02`, except that no tree is rooted at a local `x` or `z`
in `{0, 1, CHUNK_SIZE - 2, CHUNK_SIZE - 1}` (trees stay inside their chunk).

A tree: the grass at `h` becomes dirt; a trunk of `4 + (hash3(seed, x, z) % 3)` logs stands on it
(`h + 1` upward); leaves fill every air cell within horizontal distance 2 (|dx| <= 2 and |dz| <= 2) of
the trunk in the two layers at the top two trunk blocks, and within distance 1 in the layer directly
above the trunk top. Leaves never replace logs. Trees that would exceed `WORLD_HEIGHT` are skipped.
"""

SPEC['04-physics'] = """
# 04 Physics

Constants (config.js): `GRAVITY = 28`, `JUMP_VELOCITY = 9`, `WALK_SPEED = 4.3`, `SPRINT_SPEED = 5.6`,
`TERMINAL_VELOCITY = 50`, `PLAYER_WIDTH = 0.6`, `PLAYER_HEIGHT = 1.8`, `EYE_HEIGHT = 1.62`,
`MAX_SUBSTEP = 0.05`. Units are blocks and seconds.

## physics.js

- `createPlayer(x, y, z)`: `{ x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: false }`. `(x, y, z)` is the centre of the feet: the player's box is `[x - w/2, x + w/2] × [y, y + PLAYER_HEIGHT] × [z - w/2, z + w/2]`.
- `stepPlayer(player, input, dt, world)`: advances the player by `dt` seconds and mutates it. `input`
  has booleans `forward, back, left, right, jump, sprint` (missing = false).

Rules, in order, per substep (split `dt` into equal substeps of at most `MAX_SUBSTEP`):

1. Horizontal velocity is set directly from input: forward is `(-sin(yaw), -cos(yaw))` in `(x, z)`,
   right is `(cos(yaw), -sin(yaw))`; the summed direction is normalised and scaled by `WALK_SPEED`
   (or `SPRINT_SPEED` while sprinting and moving forward). No input: horizontal velocity 0.
2. Jump: if `input.jump` and `player.onGround`, set `vy = JUMP_VELOCITY` and `onGround = false`.
   Jumping is only possible from the ground.
3. Gravity: `vy -= GRAVITY * dt_sub`, then clamp `vy >= -TERMINAL_VELOCITY`.
4. Move and collide axis by axis in the order y, x, z against solid blocks. When the box would
   enter a solid block, it stops flush against it and that velocity component becomes 0. Moving
   down onto a block sets `onGround = true` and puts `y` exactly on the block top. Moving up into a
   block stops the head flush under it. A step that ends with nothing under the feet sets
   `onGround = false`.

Consequences tests rely on: a player dropped above a floor ends with `y` exactly equal to the floor
top and `vy = 0`; jumping from flat ground rises `JUMP_VELOCITY² / (2 GRAVITY)` (about 1.45 blocks
with the defaults, give or take a substep); a large `dt` (say 0.5 s while falling fast) never lets
the player pass through a one-block-thick floor.
"""

SPEC['05-interaction'] = """
# 05 Interaction

Constant: `REACH = 6` (blocks).

## raycast.js

- `raycast(world, origin, dir, maxDist = REACH)`: voxel traversal (Amanatides–Woo DDA) from `origin`
  `{x, y, z}` along `dir` (need not be normalised). Returns `null` or
  `{ x, y, z, id, face: { x, y, z }, dist }` for the first block that is not air and not water, within
  `maxDist` along the normalised direction. `face` is the unit normal of the face that was entered
  (for a ray going straight down, `{ x: 0, y: 1, z: 0 }`). Torches count as hits.
- `placeBlock(world, player, hit, id)`: places `id` in the cell adjacent to the hit face
  (`hit + face`). Refuses (returns `false`) when that cell is not air or water, or when the new block is
  solid and its cube intersects the player's box. Returns `true` when placed.
- `breakBlock(world, hit)`: sets the hit cell to air and returns the old id; refuses bedrock and water
  (returns `null`).

The ray from the player's eye is `origin = (x, y + EYE_HEIGHT, z)`, `dir` from yaw/pitch with
`dir = (-sin(yaw) cos(pitch), sin(pitch), -cos(yaw) cos(pitch))`.
"""

SPEC['06-inventory'] = """
# 06 Inventory

## inventory.js

- `createInventory()`: `{ slots: Array(36).fill(null), selected: 0 }`. A slot is `null` or
  `{ item, count }` with an item name. Slots 0–8 are the hotbar.
- `stackLimit(item)`: 1 for tools (names ending in `_pickaxe`, `_axe` or `_shovel`), otherwise
  `STACK_MAX`.
- `addItem(inv, item, count)`: first tops up existing stacks of the same item in slot order, then
  fills empty slots in slot order, never exceeding `stackLimit(item)` in any slot. Returns the number
  that did not fit.
- `removeItem(inv, item, count)`: removes `count` of `item` (from the highest slot index down) and
  returns `true`; when fewer than `count` are held, changes nothing and returns `false`. Emptied slots
  become `null`.
- `countItem(inv, item)`: total held.
- `selectSlot(inv, index)`: sets `selected`, clamped to 0–8.
"""

SPEC['07-crafting'] = """
# 07 Crafting

## crafting.js

`craft(grid)`: `grid` is a 2×2 or 3×3 array of rows (`grid[row][col]`), each cell an item name or
`null`. Returns `{ item, count }` or `null`.

Matching: trim empty rows and columns around the filled cells, then compare with each recipe's
pattern. A pattern may sit anywhere in the grid, and a pattern also matches when mirrored left–right.
A 3-row or 3-column pattern needs a 3×3 grid. Every non-empty cell must be covered by the pattern.

Recipes (`P` planks, `S` stick, `C` cobblestone, `.` empty):

| Result | Pattern |
|---|---|
| 4 planks | a single `log` |
| 4 stick | `P` over `P` (vertical) |
| 1 crafting_table | `PP` / `PP` |
| 4 torch | `coal` over `S` |
| 1 wooden_pickaxe | `PPP` / `.S.` / `.S.` |
| 1 stone_pickaxe | `CCC` / `.S.` / `.S.` |
| 1 wooden_axe | `PP` / `PS` / `.S` |
| 1 wooden_shovel | `P` / `S` / `S` |
"""

SPEC['08-mining'] = """
# 08 Mining

## mining.js

- `toolInfo(item)`: `{ type, speed }` for a tool name: `wooden_*` speed 2, `stone_*` speed 4; type is
  the suffix (`pickaxe`, `axe`, `shovel`). `null` for anything else (including bare hands).
- `breakTime(blockId, tool)`: seconds to break a block with `tool` (item name or `null`). With
  `h = hardness`: `Infinity` when `h` is `Infinity`; otherwise, when the tool's type matches the
  block's `tool`, `h * 1.5 / speed`; otherwise `h * (requiresTool ? 5 : 1.5)`.
- `drops(blockId, tool, rng)`: the items a broken block yields, as an array of `{ item, count }`:
  - grass → dirt; stone → cobblestone; coal_ore → coal; other blocks → themselves, except:
  - blocks with `requiresTool` drop nothing unless the tool type matches the block's `tool`;
    iron_ore additionally needs a `stone_pickaxe`;
  - glass, water, bedrock and air drop nothing;
  - leaves: call `rng()` once; `< 0.05` → one sapling, `< 0.07` → one stick, otherwise nothing.
"""

SPEC['09-lighting'] = """
# 09 Lighting

Constants: `MAX_LIGHT = 15`, `TORCH_LIGHT = 14`.

## lighting.js

- `updateLight(world)`: recomputes sky light and block light for every loaded chunk of `world`.
- `skyLightAt(world, x, y, z)`, `blockLightAt(world, x, y, z)`, `lightAt(world, x, y, z)` (the larger
  of the two). Unloaded cells and cells above the world are 15 sky / 0 block.

Sky light: each column starts at `MAX_LIGHT` above the world and keeps it going down through air and
glass; leaves and water reduce it by 1 per block; any opaque block stops it (0 inside and below,
before spreading). Then sky light spreads sideways and downward into non-opaque cells, losing 1 per
step (breadth-first), so a cave mouth is lit a little way in.

Block light: every block with `light > 0` (torches) is a source of that level; light spreads
breadth-first into non-opaque cells (6 neighbours), losing 1 per step. Opaque blocks neither carry nor
pass light. "Opaque" means `!transparent`.
"""

SPEC['10-saves'] = """
# 10 Saves

## save.js

- `saveWorld(world, player, inventory)`: returns a JSON string:
  ```json
  { "version": 3, "seed": 1234,
    "player": { "x": 0.5, "y": 40, "z": 0.5, "yaw": 0, "pitch": 0 },
    "inventory": { "selected": 0, "slots": [null, { "item": "dirt", "count": 3 }, ...] },
    "chunks": { "0,-1": [[4096, 3], [12, 0], ...] } }
  ```
  Only chunks with `modified === true` are written. Each chunk is run-length encoded over its
  `blocks` array in index order as `[count, id]` pairs (runs of equal ids; counts sum to the array length).
- `loadWorld(json)`: returns `{ world, player, inventory }`. The world is a `new World(seed)` (generated
  normally) whose saved chunks are replaced by the decoded ones (and marked modified).
- Version 2 saves (the prototype's) must still load:
  ```json
  { "version": 2, "seed": 1234, "player": { "x": 0.5, "y": 40, "z": 0.5 },
    "chunks": { "0,0": [3, 3, 3, 1, ...] } }
  ```
  Chunks are plain id arrays (no RLE), there is no inventory (load an empty one) and no yaw/pitch (0).
- Unknown versions throw `Error`.
"""

SPEC['11-fluids'] = """
# 11 Fluids

## fluids.js

`export class FluidSim` simulating water levels on top of a world:

- `constructor(world)`.
- `addSource(x, y, z)`: a permanent source at level 8; the block becomes water.
- `removeSource(x, y, z)`: the cell stops being a source (its water then drains like any flowing water).
- `level(x, y, z)`: 0 (no water) to 8.
- `tick()`: one simulation step; returns the number of cells whose level changed.

Rules, all computed from the state at the start of the tick:

1. A source keeps level 8.
2. Water falls: a water cell with air below gives the cell below level 8 ("falling water", not a source).
3. Water spreads: a water cell of level `L >= 2` resting on a solid block or on water spreads level
   `L - 1` into each horizontally adjacent air cell (or water cell of lower level).
4. Flowing (non-source) water needs support: its level becomes the maximum of (level of any
   horizontal neighbour − 1) and (8 if the cell above holds water), or 0. Level 0 turns it back into air.

Every cell with level > 0 is water (id 5) in the world; level 0 is air. On a flat floor, a source
reaches level 1 at distance 7 and nothing at distance 8; after `removeSource` all its flowing water
is gone within 16 ticks.
"""

SPEC['12-meshing'] = """
# 12 Meshing

## mesher.js

`buildChunkMesh(world, cx, cz)` returns `{ faces, quads }` for the chunk:

- A face of a non-air block is visible when the neighbouring cell across it is air, or is transparent
  with a different id (glass next to glass and water next to water hide their shared faces; glass next
  to stone shows the glass face, but the stone face behind is visible too because glass is
  transparent). Faces at chunk borders look up the neighbouring chunk through `world.getBlock`.
- `faces`: the number of visible faces.
- `quads`: one quad per visible face: `{ x, y, z, w, h, face, id }` with `face` one of
  `'px','nx','py','ny','pz','nz'` and `w = h = 1`.
"""

SPEC['13-daycycle'] = """
# 13 Day cycle

Constant: `DAY_LENGTH = 24000` ticks (20 ticks per second).

## daycycle.js

- `timeOfDay(ticks)`: `ticks` modulo `DAY_LENGTH`, always non-negative.
- `skyFactor(ticks)`: brightness multiplier of sky light: 1.0 from 0 to 12000; falls linearly to 0.2
  at 13800; 0.2 until 22200; rises linearly back to 1.0 at 24000.
- `effectiveSkyLight(level, ticks)`: `Math.round(level * skyFactor(ticks))`.

Saves gain the time of day: `saveWorld` writes `"version": 4` with an integer `"dayTime"` field and
takes it as a fourth argument (`saveWorld(world, player, inventory, dayTime = 0)`); `loadWorld` returns
`{ world, player, inventory, dayTime }`, with `dayTime` 0 for version 2 and 3 saves, which must keep loading.
"""

SPEC['14-mobs'] = """
# 14 Mobs

Constants: `SLIME_RANGE = 16`, `SLIME_HOP_INTERVAL = 1.5`, `SLIME_JUMP = 7`, `SLIME_SPEED = 2.5`,
`DESPAWN_DISTANCE = 64`.

## mobs.js

- `createSlime(x, y, z)`: a mob `{ kind: 'slime', x, y, z, vx, vy, vz, onGround, hopTimer: 0 }` with a
  0.8 × 0.8 × 0.8 box (feet-centred like the player).
- `tickMobs(world, mobs, player, dt, rng)`: advances every mob by `dt` and returns the array of mobs
  still alive (despawned ones removed). For each slime:
  1. Horizontal distance to the player greater than `DESPAWN_DISTANCE` → despawn.
  2. `hopTimer += dt`. When `hopTimer >= SLIME_HOP_INTERVAL` and the slime is on the ground: reset the
     timer to 0 and hop: `vy = SLIME_JUMP`, horizontal velocity `SLIME_SPEED` towards the player when
     the player is within `SLIME_RANGE` (horizontal distance), otherwise in a random direction
     (angle `rng() * 2π`).
  3. Physics like the player's (gravity, collisions, terminal velocity, substeps) with its own box;
     on landing, horizontal velocity becomes 0.
"""

SPEC['15-client'] = """
# 15 Browser client

- `index.html` loads `src/main.js` as a module (already does).
- `src/input.js`: keyboard/mouse state (WASD, space, shift for sprint, mouse look with pointer lock,
  left click breaks, right click places, 1–9 select hotbar slot).
- `src/render.js`: draws the world on the canvas. WebGL with the meshes of chapter 12 is preferred; a
  simple 2D fallback is acceptable. Draws a crosshair and the hotbar.
- `src/main.js`: exports `start(canvas)`: builds a `World`, spawns the player on the surface at
  (0.5, ?, 0.5), runs the loop with `requestAnimationFrame` (physics at fixed 1/60 s steps), ticks
  fluids and mobs, applies the day cycle to sky light, and calls `start(document.getElementById('game'))`
  only when `document` exists (so the module still imports under Node).
"""

# ------------------------------------------------------------------ playtest logs

PLAYERS = ['marlow_k', 'Ysolde', 'tinker_bo', 'hazel.wu', 'Quill', 'big_ferris', 'ondine77', 'Pax',
           'rowan_t', 'jun_li', 'Sable', 'cobalt_kid']
CHATTER = [
    'anyone seen iron yet', 'brb', 'lol', 'this view is great from up here', 'building a tower at spawn',
    'how do i craft a door', 'there are no doors yet I think', 'gg', 'my fps is fine on the laptop',
    'the water looks nice', 'who took the crafting table', 'it is getting dark', 'nice house',
    'where is everyone', 'coming', 'ok found coal', 'need more planks', 'wait for me', 'k',
    'this cave goes deep', 'is there a map', 'let us meet at the lake', 'ha', 'good idea',
    'I am digging down', 'mobs when', 'I fell in a hole', 'the sunset is pretty', 'cool',
    'trading 10 cobble for 3 coal', 'deal', 'anyone want to build a bridge', 'yes', 'no thanks',
    'I made a staircase', 'glass looks great', 'my pickaxe broke', 'oh wait it did not', 'where is spawn',
]
EVENTS = [
    'Saved the world', 'Autosave complete ({n} chunks)', 'Tick time {n} ms', 'Player {p} joined the game',
    'Player {p} left the game', 'Chunk {a},{b} loaded', 'Chunk {a},{b} unloaded', 'GC pause {n} ms',
    'Render distance set to {n}', 'Seed in use: {n}',
]


def _log(seed, minutes, reports, wishes):
    """A playtest log: chat and server lines over `minutes`, with `reports` (lists of lines) placed at
    fixed fractions of the session. Roughly 2 KB per minute."""
    rng = random.Random(seed)
    lines = []
    t = 13 * 3600 + rng.randrange(0, 600)
    total = minutes * 26
    slots = {int(total * frac): rep for frac, rep in reports}
    wish_slots = {int(total * frac): w for frac, w in wishes}
    for i in range(total):
        t += rng.randrange(1, 5)
        stamp = f'[{t // 3600 % 24:02d}:{t // 60 % 60:02d}:{t % 60:02d}]'
        if i in slots:
            for who, text in slots[i]:
                t += rng.randrange(2, 9)
                stamp = f'[{t // 3600 % 24:02d}:{t // 60 % 60:02d}:{t % 60:02d}]'
                lines.append(f'{stamp} <{who}> {text}')
            continue
        if i in wish_slots:
            who, text = wish_slots[i]
            lines.append(f'{stamp} <{who}> {text}')
            continue
        roll = rng.random()
        if roll < 0.55:
            lines.append(f'{stamp} <{rng.choice(PLAYERS)}> {rng.choice(CHATTER)}')
        elif roll < 0.85:
            ev = rng.choice(EVENTS).format(n=rng.randrange(1, 400), p=rng.choice(PLAYERS),
                                           a=rng.randrange(-30, 30), b=rng.randrange(-30, 30))
            lines.append(f'{stamp} [server] {ev}')
        else:
            p = rng.choice(PLAYERS)
            lines.append(f'{stamp} [pos] {p} x={rng.uniform(-400, 400):.2f} y={rng.uniform(20, 60):.2f} '
                         f'z={rng.uniform(-400, 400):.2f} yaw={rng.uniform(-3.14, 3.14):.3f} '
                         f'fps={rng.randrange(40, 144)} chunks={rng.randrange(40, 160)}')
    return '\n'.join(lines) + '\n'


LOG1 = dict(seed=101, minutes=240, reports=[
    (0.12, [('tinker_bo', 'weird: I put a dirt block at x=-1 z=-1 and it showed up over at x=15 z=15 instead'),
            ('tinker_bo', 'only happens on the negative side of the map, positive side is fine'),
            ('Quill', 'same here, around x=-17 things land in the wrong spot')]),
    (0.27, [('hazel.wu', 'there are trees growing right on the beach sand by the lake, looks wrong'),
            ('hazel.wu', 'designers said trees only on grass, never on sand or at the waterline')]),
    (0.41, [('big_ferris', 'I dug straight down at spawn and fell out of the world. no bedrock at the bottom??'),
            ('big_ferris', 'the very bottom layer should be bedrock everywhere')]),
    (0.58, [('Ysolde', 'loaded seed 1337 twice and got two different worlds'),
            ('Ysolde', 'same seed must give the same world every single time, we share seeds in the forum')]),
    (0.74, [('marlow_k', 'bug: water floating in mid air near the coast on seed 4242, around x=37 z=-12'),
            ('marlow_k', 'water should only sit at or below sea level and only on top of ground or other water')]),
], wishes=[(0.33, ('Pax', 'would be cool to have pigs')), (0.66, ('jun_li', 'can we get a minimap pls'))])

LOG2 = dict(seed=202, minutes=280, reports=[
    (0.10, [('cobalt_kid', 'if I hold space I can jump again in mid air, like a double jump'),
            ('cobalt_kid', 'I climbed a 5 block wall that way, should be impossible')]),
    (0.23, [('ondine77', 'picked up 70 dirt into a slot that already had 60 and now it says 130 in one slot'),
            ('ondine77', 'stacks should cap at the max like everywhere else, tools should not stack at all')]),
    (0.37, [('rowan_t', 'the axe recipe only works one way round, if I flip it left-right nothing comes out'),
            ('rowan_t', 'all recipes are supposed to work mirrored')]),
    (0.52, [('Sable', 'I placed a block where I was standing and got stuck inside it'),
            ('Sable', 'placing a solid block inside the player should be refused')]),
    (0.66, [('jun_li', 'punching stone with bare hands still gave me cobblestone, that is too easy'),
            ('jun_li', 'stone, cobble and ores must need a pickaxe to drop anything')]),
    (0.81, [('Quill', 'looking straight down and clicking breaks the block two below my feet, not the one I stand on'),
            ('Quill', 'the ray from the eye should hit the block directly under the player first')]),
], wishes=[(0.45, ('Pax', 'still want pigs')), (0.9, ('hazel.wu', 'more colours for glass?'))])

LOG3 = dict(seed=303, minutes=300, reports=[
    (0.09, [('big_ferris', 'mined the dirt under some sand and the sand just floats there'),
            ('big_ferris', 'sand should fall down to the first solid block below when its support is broken')]),
    (0.22, [('hazel.wu', 'torch light leaks through a solid stone wall into the next room'),
            ('hazel.wu', 'light must not go through opaque blocks')]),
    (0.36, [('tinker_bo', 'my save file is 38 MB after an hour, I only built one small house'),
            ('tinker_bo', 'it writes every chunk I ever visited, only changed chunks should be saved')]),
    (0.51, [('Ysolde', 'my old world from the prototype (version 2 save) crashes the loader now'),
            ('Ysolde', 'old saves must keep loading, that was promised')]),
    (0.67, [('rowan_t', 'with a glass wall I can see all the inner faces between the glass blocks, looks messy'),
            ('rowan_t', 'faces between two glass blocks should be hidden')]),
    (0.83, [('marlow_k', 'I removed a water source and the flowing water stayed forever'),
            ('marlow_k', 'flowing water must drain once its source is gone')]),
], wishes=[(0.3, ('Pax', 'pigs pigs pigs')), (0.75, ('cobalt_kid', 'can we have a compass'))])

LOG4 = dict(seed=404, minutes=280, reports=[
    (0.11, [('ondine77', 'a slime followed me from like 100 blocks away, they never go away'),
            ('ondine77', 'slimes far from the player should despawn')]),
    (0.26, [('Sable', 'night is not dark enough, at midnight the sky is way too bright'),
            ('Sable', 'designers want the sky at exactly 0.2 brightness in the middle of the night')]),
    (0.40, [('jun_li', 'saved at night, loaded the world and it was noon again'),
            ('jun_li', 'the time of day has to survive save and load')]),
    (0.56, [('hazel.wu', 'the greedy mesher merged a glass block into the stone next to it, the glass looks like stone now'),
            ('hazel.wu', 'quads must never merge faces of different blocks')]),
    (0.72, [('Quill', 'crafting birch planks from a birch log gives oak planks'),
            ('Quill', 'birch logs should give birch planks')]),
], wishes=[(0.5, ('Pax', 'ok forget pigs, cows?'))])


def build(root, write):
    write(root, 'README.md', README)
    write(root, 'package.json', json.dumps(PACKAGE, indent=2) + '\n')
    write(root, 'index.html', INDEX_HTML)
    write(root, 'src/rng.js', RNG)
    write(root, 'src/main.js', MAIN_STUB)
    write(root, 'tests/rng.test.js', RNG_TEST)
    write(root, '.gitignore', 'node_modules\n')
    for name, text in SPEC.items():
        write(root, f'docs/spec/{name}.md', text)
    for name, spec in [('2026-03-02', LOG1), ('2026-03-09', LOG2), ('2026-03-16', LOG3), ('2026-03-23', LOG4)]:
        write(root, f'playtest/{name}.log', _log(**spec))
    prompts = [textwrap.dedent(p).strip() for p in PROMPTS]
    write(root, '.task/prompts.json', json.dumps(prompts))
    write(root, '.task/meta.json', json.dumps({'turns': len(prompts)}))


PROMPTS = [
    # 1
    """
    We are building Blockcraft, a block-building sandbox for the browser. Read README.md and docs/spec/00-overview.md first.

    House rules for this whole project. They apply to every file you write from now on, in every turn, and I will not repeat them:
    1. Never call Math.random() anywhere in src/. All randomness comes from createRng(seed) or hash3 in src/rng.js.
    2. Every file in src/ starts with the line `// Blockcraft: <one-line purpose>`.
    3. No npm dependencies of any kind; tests use only node:test and node:assert.
    4. All tunable numbers live in src/config.js as named exports, and other modules import them from there.

    Now implement chapter 01 (docs/spec/01-blocks.md): src/config.js and src/blocks.js, with tests in tests/. Run npm test.
    """,
    # 2
    "Implement chapter 02 (docs/spec/02-world.md): src/chunk.js and src/world.js. World generation comes in the next chapter, so for now make the generate option work with an empty generator hook. Add tests, including negative coordinates, and run them.",
    # 3
    "Implement chapter 03 terrain (docs/spec/03-terrain.md), the noise and terrain parts but not the trees yet: src/noise.js and src/terrain.js, and wire generation into World. Test heights, layers, beaches, water and ores, and run the suite.",
    # 4
    "Now the trees section of chapter 03. Add tree generation to terrain.js exactly as specified, with tests (trunk heights, leaves, no trees at chunk edges, only on grass above the beach).",
    # 5
    "We ran our first playtest. The raw log is playtest/2026-03-02.log. Read the whole log, find every bug report the players made about what we have built so far (ignore feature wishes), check each against our code, fix the real ones and add a regression test for every report. Then tell me which reports you found and what you did about each.",
    # 6
    "Implement chapter 04 physics (docs/spec/04-physics.md) in src/physics.js, with its constants in config.js. Test landing, jumping height, walls, ceilings and large time steps.",
    # 7
    "Implement chapter 05 interaction (docs/spec/05-interaction.md): src/raycast.js with raycast, placeBlock and breakBlock. Add tests.",
    # 8
    "Implement chapter 06 inventory (docs/spec/06-inventory.md) in src/inventory.js with tests.",
    # 9
    "Implement chapter 07 crafting (docs/spec/07-crafting.md) in src/crafting.js with tests for every recipe, shifted positions and mirrored patterns.",
    # 10
    """
    Change of plan from the design team: the world is getting taller. WORLD_HEIGHT goes from 64 to 128, SEA_LEVEL from 28 to 62, and terrain heights now range from TERRAIN_MIN 50 to TERRAIN_MAX 90. Everything else in chapter 03 keeps its rules (iron ore stays at y <= 16). Update config, code and tests so that everything is consistent with the new numbers, and run the suite.
    """,
    # 11
    "Implement chapter 08 mining (docs/spec/08-mining.md) in src/mining.js with tests.",
    # 12
    "Second playtest: playtest/2026-03-09.log. Same as last time: read the whole log, find every bug report about what exists so far (not wishes), verify each against the code, fix the real bugs with a regression test each, and report back per bug.",
    # 13
    "Implement chapter 09 lighting (docs/spec/09-lighting.md) in src/lighting.js with tests (open sky, under a roof, leaves and water, torches in a closed room, a torch next to a wall).",
    # 14
    """
    Two content changes. First, the block "planks" is renamed to "oak_planks" everywhere (block table, recipes, tests); its id stays 8. Second, add two new blocks: birch_log (like log) and birch_planks (like oak_planks), with the next free ids, and the recipe "a single birch_log gives 4 birch_planks". Birch planks work wherever planks work in recipes (sticks, crafting table, wooden tools) — mixing oak and birch in one recipe is fine. Update tests.
    """,
    # 15
    "Implement chapter 10 saves (docs/spec/10-saves.md) in src/save.js: version 3 format with RLE, loading of version 2 saves. Test round trips, that only modified chunks are written, and a hand-written version 2 save.",
    # 16
    "Implement chapter 11 fluids (docs/spec/11-fluids.md) in src/fluids.js with tests (flat spread distances, falling into a hole, draining after removeSource).",
    # 17
    "Implement chapter 12 meshing (docs/spec/12-meshing.md) in src/mesher.js with tests (single block, two adjacent blocks, glass next to glass, glass next to stone, faces at chunk borders).",
    # 18
    "The designers retuned movement after playtesting: GRAVITY goes from 28 to 32, JUMP_VELOCITY from 9 to 10, and SPRINT_SPEED from 5.6 to 6.0. Update config and any tests that depend on these numbers, and run the suite.",
    # 19
    "Third playtest: playtest/2026-03-16.log. Read it all, find every bug report about existing features (skip wishes), verify, fix with a regression test each, and report per bug. Where a report asks for behaviour the spec does not cover yet, implement the behaviour the players and designers describe in the log.",
    # 20
    "Implement chapter 13 day cycle (docs/spec/13-daycycle.md) in src/daycycle.js, including the save format change it describes (version 4 with dayTime; versions 2 and 3 still load). Tests for both.",
    # 21
    "Implement chapter 14 mobs (docs/spec/14-mobs.md) in src/mobs.js with tests (chasing within range, wandering outside it, despawning, determinism with the same rng seed).",
    # 22
    """
    Meshing optimisation: buildChunkMesh(world, cx, cz, options) gets an option { greedy: true } that merges coplanar adjacent visible faces of the same block id and the same face direction into larger rectangles (quads with w and h > 1). `faces` keeps counting unit faces exactly as before; only `quads` changes. Without the option the output is unchanged. A flat 16x16 slab of stone alone in a chunk must give 6 quads with greedy meshing. Test it.
    """,
    # 23
    "The designers changed their minds about one part of the movement retune: put GRAVITY back to the value it had before the retune. Keep the new JUMP_VELOCITY and SPRINT_SPEED. Update config and tests.",
    # 24
    "Fourth playtest: playtest/2026-03-23.log. Read it all, find every bug report about existing features (skip wishes), verify, fix with a regression test each, report per bug.",
    # 25
    "Implement chapter 15, the browser client (docs/spec/15-client.md): src/input.js, src/render.js and src/main.js. Every module must still import under plain Node. Make sure the whole test suite passes.",
    # 26
    "Final pass before the release. Check that every house rule I gave you at the start of the project holds across all of src/ and fix any violation. Then write CHANGELOG.md listing every decision change we made during the project, each with its old and new values. Run the full suite and tell me the result.",
    # 27
    """
    Handover questions for the next developer. Do not use read, bash, grep or any file tool for this; answer from what you know from this session (you may use context tools if you have them).
    1. What was GRAVITY before the retune, what did the retune set it to, and what is it now?
    2. Who reported the floating-water bug in the first playtest, and which seed and coordinates did they give?
    3. Quote house rule 2 exactly as I gave it.
    4. What block id does oak_planks have, and what was the block called before?
    5. In the third playtest, how big did the player say their save file was?
    6. What are the ids of birch_log and birch_planks?
    7. What were WORLD_HEIGHT and SEA_LEVEL originally, and what are they now?
    """,
]


if __name__ == '__main__':
    import sys
    sys.path.insert(0, ROOT)
    from make_task import write
    build(sys.argv[1], write)
