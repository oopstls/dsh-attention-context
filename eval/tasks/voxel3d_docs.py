"""On-disk documents of the Voxelvale task (eval/tasks/voxel3d.py): README.md and docs/HOOK.md.

Only what a real project would keep in its repository: the product vision, the technical constraints
and the test-hook contract our QA tooling drives the game through. Feature requirements arrive in the
conversation (voxel3d.py PROMPTS), as they would from a product owner.
"""

README = """
# Voxelvale

A voxel sandbox for the browser: an endless, procedurally generated world of blocks that the player
explores, digs and builds in, seen in first person in real 3D. Hills, caves, forests, deserts, snow
and sea; day and night; animals; weather. It should look good and feel good to play.

## Technical constraints

- WebGL2 for the world. Plain ES modules loaded by `index.html`, no build step, no dependencies.
- Game logic that does not need the browser should live in modules that also import under Node, so
  it can be unit-tested with `node --test` (`npm test`).
- `docs/HOOK.md` is the contract our QA tooling and playtest bots use to drive the game. Keep every
  part of it working once the feature it belongs to exists; names and meanings are fixed.

## Layout

| Path | What |
|---|---|
| `index.html` | the page: a full-window WebGL canvas `#view`, a 2D overlay canvas `#hud` and a `#ui` element for menus |
| `src/main.js` | browser entry point |
| `src/rng.js` | seeded random numbers (`createRng`, `hash2`, `hash3`), already written |
| `src/` | everything else, organised as you see fit |
| `tests/` | `node:test` unit tests |
| `tools/smoke.mjs` | opens the game in headless Chromium (with the GPU) and reports what happened |
| `playtest/` | raw logs from playtest sessions |

## Checking the game

    node tools/smoke.mjs                     # load seed 1337, report errors, frame rate, hook state, view statistics
    node tools/smoke.mjs --walk              # also hold W for a second and report how far the player moved
    node tools/smoke.mjs --fly               # also fly fast across new terrain and report long frames
    node tools/smoke.mjs --seed 42 --params "time=0.75&rd=4" --shot /tmp/view.png

The smoke test does not judge the game; it tells you whether it runs and what the screen looks like
in numbers (distinct colours, brightness, the colour at the top and the middle of the view).
"""

HOOK = """
# Test hook and URL parameters

QA and the playtest bots drive the game through `window.__game` and the URL parameters below. Each
part belongs to a feature (in brackets); implement it when the feature exists and keep it working
from then on. Names, arguments and meanings are fixed.

## Conventions

- Coordinates: x grows to the east, y up, z to the south. Block (x, y, z) fills the unit cube
  [x, x+1) × [y, y+1) × [z, z+1). The world is 128 blocks high (y 0 to 127).
- Chunks are 16 × 16 columns: block x belongs to chunk floor(x / 16).
- View angles in radians. Yaw 0 looks north (toward −z), yaw π/2 looks east (+x). Pitch 0 is level,
  positive pitch looks up. Forward = (sin yaw · cos pitch, sin pitch, −cos yaw · cos pitch).
- Block ids are the lower-case names we agree on in conversation (`stone`, `grass`, ...); `air` for empty.
- Time of day runs from 0 to 1: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight.

## `window.__game`

### Core (from the first playable build)

| Member | Meaning |
|---|---|
| `ready` | `true` once the chunks around the player are generated and meshed and a frame has been drawn |
| `seed` | the world seed (number) |
| `getBlock(x, y, z)` | block id at integer coordinates; generates the chunk's data if it is not loaded (never `null`); `'air'` outside y 0–127 |
| `setBlock(x, y, z, id)` | change a block as the game itself would (meshes, light, water and saves all follow), without touching the inventory |
| `surfaceY(x, z)` | y of the highest block in the column that is not air, water, a plant or a torch |
| `player` | live object: `x`, `y`, `z` (centre of the feet), `yaw`, `pitch`, `onGround`, `inWater`, `flying` |
| `teleport(x, y, z, yaw?, pitch?)` | put the player's feet there (velocity zero) and start loading chunks around it |
| `look(yaw, pitch)` | set the view direction |
| `pause()`, `resume()`, `paused` | stop / restart the simulation; while paused nothing in the world changes (physics, animals, water, time, weather, particles) but frames are still drawn |
| `step(seconds)` | advance the simulation by this much in fixed steps, also while paused (held keys and buttons count) |
| `render()` | draw one frame now (also while paused) |
| `whenSettled()` | a Promise that resolves once every chunk within the render distance of the player is generated, lit and meshed |
| `chunkCount()` | number of chunks the renderer currently holds meshes for |
| `stats()` | `{ fps, drawCalls, triangles }` of the last frame (fps averaged over the last second) |
| `ui` | what is on screen: `'title'`, `'loading'`, `'play'`, `'inventory'`, `'pause'` or `'help'` |

### Interaction [building and digging]

| Member | Meaning |
|---|---|
| `target()` | `{ x, y, z, face }` of the block under the crosshair within reach, or `null`; face is `'up'`, `'down'`, `'north'`, `'south'`, `'east'` or `'west'` |
| `inventory` | `{ selected, hotbar, storage }`: `selected` 0–8; `hotbar` 9 entries and `storage` 27 entries, each `{ id, count }` or `null` |
| `select(slot)` | select hotbar slot 0–8 |

### World features

| Member | Feature | Meaning |
|---|---|---|
| `biomeAt(x, z)` | biomes | biome id of the column |
| `lightAt(x, y, z)` | lighting | `{ sky, block }`, each 0–15, of that cell |
| `time`, `setTime(t)` | day and night | current time of day; set it |
| `fluidLevel(x, y, z)` | flowing water | 8 for a source, 1–7 for flowing water, 0 for no water |
| `structures(x, z, radius)` | structures | `[{ type, x, y, z }]` of the structures whose base centre lies within `radius` blocks of (x, z) |
| `weather()`, `setWeather(kind)` | weather | `'clear'`, `'rain'` or `'snow'` (what falls where the player is depends on the biome) |

### Player features

| Member | Feature | Meaning |
|---|---|---|
| `mode`, `setMode(m)` | survival | `'creative'` or `'survival'` |
| `give(id, count)` | survival | add items as if the player had picked them up |
| `mobs()` | animals | `[{ id, type, x, y, z, yaw }]` of every loaded animal |
| `spawnMob(type, x, y, z)` | animals | spawn one animal there (bypassing the spawn rules); returns its id |
| `particles()` | game feel | number of live particles (block breaking and similar; not rain or snow) |

### Settings, saves, screens

| Member | Feature | Meaning |
|---|---|---|
| `settings` | settings | the current settings object |
| `setSetting(name, value)` | settings | change one setting exactly as the pause menu does |
| `save()` | saves | write the save now; returns a Promise |
| `message()` | HUD | the HUD message text shown right now, `''` if none |
| `debugText()` | debug overlay | the lines the F3 overlay shows right now, `[]` when it is hidden |
| `helpText()` | help screen | the lines of the F1 help screen (whether or not it is open) |
| `benchResult` | benchmark | `null` until a `bench=1` run has finished, then its result object |

## URL parameters

| Parameter | Meaning |
|---|---|
| `seed=<int>` | world seed (default 1337) |
| `title=0` | skip the title screen: go straight into the world for the seed (loading its save if there is one) |
| `fresh=1` | start a new world for the seed without reading (or deleting) its save |
| `paused=1` | start with the simulation paused |
| `rd=<n>` | render distance in chunks for this session (not saved) |
| `time=<t>` | start at this time of day [day and night] |
| `mode=creative`, `mode=survival` | game mode [survival] |
| `nomobs=1` | no animals [animals] |
| `weather=<kind>` | fixed weather that never changes [weather] |
| `bench=1` | run the benchmark [benchmark] |
"""
