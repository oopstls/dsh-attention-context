"""Spec chapters, README and level files of the "Ironhold" long task (eval/tasks/fps.py)."""

README = """
# Ironhold

A first-person shooter for the browser, set in an old fortress: plain ES modules, WebGL2, no build
step, no dependencies. The simulation lives in pure modules under `src/` that also run under Node, so
every rule can be unit-tested with `node --test`; only the renderer, input, HUD drawing and audio touch
the browser.

## Layout

| Path | What |
|---|---|
| `index.html` | page with the 3D view (`#view`, WebGL2) and the HUD overlay (`#hud`, 2D), loads `src/main.js` |
| `src/` | game modules (see below) |
| `src/rng.js` | seeded PRNG (`createRng(seed)`), already written |
| `levels/` | level files (`e1m1.txt`, ...), format in chapter 02 |
| `tests/` | `node:test` unit tests, run with `npm test` |
| `docs/spec/` | the design spec, one chapter per subsystem |
| `playtest/` | raw logs from playtest sessions (chat, server events, reports) |
| `tools/smoke.mjs` | opens the game in a headless browser and reports errors and basic stats |

Modules and the chapters that specify them:

| Module | Chapter |
|---|---|
| `src/config.js`, `src/math.js` | 01 config and math |
| `src/level.js` | 02 levels |
| `src/render/geometry.js`, `src/render/gl.js`, `src/render/renderer.js` | 03 rendering |
| `src/render/textures.js` | 04 textures |
| `src/lighting.js` | 05 lighting |
| `src/collision.js`, `src/player.js` | 06 movement |
| `src/input.js` | 07 input |
| `src/weapons.js` | 08 weapons |
| `src/enemies.js`, `src/path.js` | 09 enemies |
| `src/combat.js` | 10 damage and pickups |
| `src/doors.js` | 11 doors and keys |
| `src/hud.js` | 12 HUD |
| `src/game.js` | 13 game (simulation, flow, stats) |
| `src/save.js` | 14 settings and saves |
| `src/audio.js` | 15 audio |
| `src/main.js` | 16 browser entry and test hook |
| `src/effects.js` | 17 effects |

Every module except `src/main.js`, `src/input.js`, `src/render/gl.js` and `src/render/renderer.js` must
import under plain Node (no `window`/`document` access at import time), because the tests and the
integration checks import them directly. Exported names in the spec are part of the public API: level
tools and the QA team's scripts import them, so keep names and signatures exactly as specified.

## Running

```
npm test                    # node --test tests/
node tools/smoke.mjs        # headless browser smoke test of index.html
```

Open `index.html` through any static file server (ES modules do not load from `file://`).
"""

SPEC = {}

SPEC['00-overview'] = """
# 00 Overview

Ironhold is played in levels built on a square grid. The player walks the corridors in first person,
finds keys, opens doors, fights enemies with three weapons and reaches the exit pad of each level.

## Conventions

- **World units.** One grid cell is `CELL` units wide. Cell (col, row) covers x in
  [col·CELL, (col+1)·CELL) and z in [row·CELL, (row+1)·CELL); its centre is ((col+0.5)·CELL,
  (row+0.5)·CELL). y points up; the floor is at y = 0 and the ceiling at y = `WALL_HEIGHT`.
- **Angles.** `yaw` is in radians; yaw 0 looks north (towards −z, decreasing row) and yaw grows when
  turning right, so the forward vector is (sin yaw, 0, −cos yaw) and the right vector is
  (cos yaw, 0, sin yaw). `pitch` is positive when looking up.
- **Time.** The simulation advances in fixed steps of `SIM_DT` seconds; rendering happens once per
  animation frame and never changes the simulation.
- **Randomness.** All randomness comes from `createRng(seed)` (src/rng.js), so a game started with
  the same seed and the same inputs plays out identically.

## Architecture

- `src/game.js` owns the simulation: level, player, enemies, doors, pickups, projectiles, stats,
  events. It grows chapter by chapter; chapter 13 lists its complete API. Implement what each step
  needs and keep the API names from chapter 13.
- The renderer reads the game state and draws it; the HUD module draws the overlay; input fills an
  input object that `game.step` consumes.
- `src/main.js` wires everything together in the browser and exposes the test hook (chapter 16).
"""

SPEC['01-config-math'] = """
# 01 Config and math

## src/config.js

Named exports, used by every other module:

| Name | Value | Meaning |
|---|---|---|
| `CELL` | 2 | grid cell size in world units |
| `WALL_HEIGHT` | 3 | wall and ceiling height |
| `EYE_HEIGHT` | 1.6 | camera height above the floor |
| `PLAYER_RADIUS` | 0.3 | player collision circle |
| `WALK_SPEED` | 4 | units per second |
| `SPRINT_SPEED` | 6.5 | units per second with sprint held |
| `TURN_SPEED` | 2.4 | radians per second for the arrow keys |
| `MOUSE_SENSITIVITY` | 0.0025 | radians per pixel of mouse movement |
| `FOV_DEG` | 75 | vertical field of view in degrees |
| `NEAR`, `FAR` | 0.05, 120 | clip planes |
| `PITCH_LIMIT_DEG` | 85 | the view never pitches further up or down than this |
| `SIM_DT` | 1/60 | simulation step in seconds |
| `MAX_STEP` | 0.1 | longest single collision sub-step, world units |
| `LEVEL_ORDER` | `['e1m1', 'e1m2', 'e1m3']` | levels in play order |

Later chapters add their own constants to the same file.

## src/math.js

Vectors are plain arrays `[x, y, z]`; matrices are `Float32Array(16)` in column-major order, as WebGL
expects.

- `add(a, b)`, `sub(a, b)`, `scale(a, s)`, `dot(a, b)`, `cross(a, b)`, `length(a)`, `normalize(a)`
  (the zero vector normalizes to the zero vector).
- `clamp(x, lo, hi)`, `lerp(a, b, t)`, `wrapAngle(a)` (to the interval (−π, π]).
- `identity()`, `multiply(a, b)` (the product a·b: applying it to a point applies b first),
  `perspective(fovyRad, aspect, near, far)` (the standard OpenGL projection),
  `viewMatrix(x, y, z, yaw, pitch)` (camera at (x, y, z) looking along yaw/pitch as defined in 00:
  the view direction maps to −z in view space, the right vector to +x, up to +y),
  `transformPoint(m, p)` (applies m to (x, y, z, 1) and divides by w; returns `[x, y, z]`).
"""

SPEC['02-levels'] = """
# 02 Levels

Level files are plain text: header lines `key: value`, then the line `grid:`, then the grid rows.

```
name: Gatehouse
sky: #8FA9C8
fog: 8 46
ambient: 0.22
facing: E
grid:
#######
#P...E#
#######
```

Headers: `name` (required), `sky` (hex colour, required; also the fog colour), `fog` (near and far
distance, required), `ambient` (optional, default `AMBIENT` = 0.2 in config), `facing` (optional,
`N`/`E`/`S`/`W`, default `N`, the player's start direction).

Grid characters:

| Char | Cell | Entity on the cell |
|---|---|---|
| `#` | wall, material `stone` | |
| `B` | wall, material `brick` | |
| `M` | wall, material `metal` | |
| `.` | floor | |
| `?` | floor, secret | (see chapter 13) |
| `P` | floor | player start |
| `D` | door | |
| `R` | door locked with the red key | |
| `Y` | door locked with the yellow key | |
| `E` | exit pad | |
| `g` | floor | grunt |
| `s` | floor | sentry |
| `c` | floor | charger |
| `h` `a` | floor | health, armor |
| `b` `S` `o` | floor | bullets, shells, rockets |
| `r` `y` | floor | red key, yellow key |
| `2` `3` | floor | shotgun, rocket launcher |
| `L` | floor | lamp (a light source, chapter 05) |

## src/level.js

`parseLevel(text)` returns:

```
{ name, sky: '#8FA9C8', skyRGB: [r, g, b] (0..1), fog: { near, far }, ambient,
  width, height,                       // columns and rows
  cells,                               // cells[row][col] = { type, material?, lock?, secret? }
  spawn: { x, z, yaw },                // centre of the P cell, yaw from `facing`
  entities: [{ type, col, row, x, z }],// in reading order (row by row, left to right)
  secrets: [{ col, row }], exits: [{ col, row }] }
```

Cell `type` is `'wall'` (with `material`), `'floor'` (with `secret: true` for `?`), `'door'` (with
`lock`: `null`, `'red'` or `'yellow'`) or `'exit'`. Entity types: `grunt`, `sentry`, `charger`,
`health`, `armor`, `bullets`, `shells`, `rockets`, `redkey`, `yellowkey`, `shotgun`, `launcher`, `lamp`.

`cellAt(level, col, row)` returns the cell, or a stone wall outside the grid.
`worldToCell(x, z)` returns `[col, row]` (floor of x/CELL and z/CELL).

`parseLevel` throws an `Error` whose message contains the 1-based line number of the offending line
for: a grid row of a different length than the first, an unknown grid character, a missing or
second `P`, and a missing required header.
"""

SPEC['03-rendering'] = """
# 03 Rendering

## src/render/geometry.js (pure)

`buildLevelMesh(level, atlas)` builds the static geometry of a level:

```
{ faces: [{ kind, col, row, dir, material }],
  positions: Float32Array, normals: Float32Array, uvs: Float32Array, indices: Uint32Array }
```

- **Walls.** For every non-wall cell and each of its four neighbours that is a wall, one vertical
  quad on the shared edge, from y = 0 to `WALL_HEIGHT`. Its normal points into the open cell; `dir` is
  the direction from the open cell to the wall (`'N'` = row − 1, `'E'` = col + 1, `'S'`, `'W'`);
  `material` is the wall's material. No face is built between two walls.
- **Floors.** One quad per non-wall cell at y = 0, normal up, `dir: 'up'`, material `'floor'`, or
  `'exit'` on exit cells.
- **Ceilings.** One quad per non-wall cell at y = `WALL_HEIGHT`, normal down, `dir: 'down'`, material
  `'ceiling'`.
- Doors are not part of this mesh (they move; the renderer draws them separately as slabs in the
  middle of their cell, using the `door`, `door_red` or `door_yellow` tile).
- Every face has 4 vertices and 6 indices, in the order of `faces`; uvs cover the face's material
  tile in the atlas (chapter 04).

## src/render/gl.js and src/render/renderer.js (browser)

- WebGL2 on the `#view` canvas. `createRenderer(canvas, atlas)` returns an object with
  `setLevel(level)` and `draw(game, settings)`.
- Perspective with the vertical field of view from the settings (chapter 14; `FOV_DEG` until then),
  `NEAR`/`FAR` from config, camera at the player's eye (`EYE_HEIGHT`).
- Textured walls, floor and ceiling from the atlas; doors as textured slabs that slide up into the
  ceiling as they open; enemies, pickups and projectiles as camera-facing sprites (billboards).
- Back-face culling and depth testing on.
"""

SPEC['04-textures'] = """
# 04 Textures

## src/render/textures.js (pure)

`generateAtlas(seed)` paints all textures procedurally (no image files) into one RGBA atlas:

```
{ size: 256, tileSize: 64, data: Uint8ClampedArray(256 * 256 * 4),
  tiles: { stone, brick, metal, floor, ceiling, exit, door, door_red, door_yellow } }
```

- Each tile is a 64 × 64 cell of the 4 × 4 grid of the atlas; `tiles[name]` is `[u0, v0, u1, v1]`
  in 0..1 (u0 < u1, v0 < v1). Tiles do not overlap.
- Alpha is 255 everywhere.
- The same seed gives the same bytes. The seed only changes noise, never the layout.
- `stone`: noisy grey blocks. `brick`: bricks 32 × 16 px, every other row shifted by 16 px, with
  2 px mortar lines lighter than the bricks. `metal`: plates with rivets every 16 px. `floor`:
  worn flagstones. `ceiling`: dark planks. `exit`: a bright chequered pad. `door`: wooden planks.
  `door_red` and `door_yellow`: the door with a large red or yellow emblem, so that the tile's mean
  colour is clearly red (mean R at least 40 above mean G and mean B) or yellow (mean R and mean G
  each at least 40 above mean B).
- Every tile has visible detail: at least 16 distinct colours.
"""

SPEC['05-lighting'] = """
# 05 Lighting

## src/lighting.js (pure)

- `lightsFromLevel(level)` returns one light per `lamp` entity:
  `{ x, y: LAMP_HEIGHT, z, radius: LAMP_RADIUS, intensity: LAMP_INTENSITY }` with x, z the cell
  centre. Config: `LAMP_HEIGHT` 2.4, `LAMP_RADIUS` 7, `LAMP_INTENSITY` 0.9, `MAX_LIGHTS` 8,
  `AMBIENT` 0.2.
- `lightAt(lights, x, y, z, ambient)` = ambient + Σ intensity · (max(0, 1 − d / radius))² over the
  `MAX_LIGHTS` lights nearest to (x, y, z) (d is the 3D distance), clamped to at most 1.5.
- `fogFactor(distance, near, far)` = clamp((distance − near) / (far − near), 0, 1).

## Renderer

Per-fragment: the texture colour is multiplied by `lightAt` evaluated at the fragment's world
position (pass the `MAX_LIGHTS` lights nearest to the player as uniforms), then mixed towards the
level's sky colour by `fogFactor` of the fragment's distance to the camera. The area above the level
(there is none: every level has a ceiling) and the clear colour use the sky colour.
"""

SPEC['06-movement'] = """
# 06 Movement

## src/collision.js (pure)

`moveCircle(x, z, dx, dz, radius, isSolid)` moves a circle of the given radius from (x, z) by
(dx, dz) through a grid of cells, where `isSolid(col, row)` says whether a cell blocks (cells outside
the level are solid; the caller decides). Returns `{ x, z }`.

- The move is split into equal sub-steps no longer than `MAX_STEP`. Each sub-step moves along x and
  resolves, then along z and resolves, so a circle pushed diagonally into a wall slides along it.
- Resolution: for every solid cell near the circle, find the point of the cell's square closest to
  the centre; if it is closer than `radius`, push the centre straight away from that point until the
  distance is exactly `radius`.
- After a move the circle never overlaps a solid cell, however long the move.

`isSolidCell(level, doors, col, row)` returns true for walls, for cells outside the grid and for
doors that are solid (chapter 11; before doors exist, every door cell is solid).

## src/player.js (pure)

`createPlayer(spawn)` returns `{ x, z, yaw, pitch: 0, health: 100, armor: 0,
ammo: { bullets: 50, shells: 0, rockets: 0 }, weapons: ['pistol'], weapon: 'pistol',
keys: { red: false, yellow: false }, alive: true, cooldown: 0 }`.

`updatePlayer(player, input, dt, isSolid, settings)`:

- Turning: yaw += (turnRight − turnLeft) · `TURN_SPEED` · dt + `input.lookX` · sensitivity;
  pitch −= `input.lookY` · sensitivity; pitch is clamped to ±`PITCH_LIMIT_DEG`; yaw is wrapped with
  `wrapAngle`. `sensitivity` is `settings.sensitivity` (chapter 14), `MOUSE_SENSITIVITY` until then.
- Moving: the wish direction is forward·(forward − back) + right·(right − left) using the input
  booleans `forward`, `back`, `left`, `right`; the speed is `SPRINT_SPEED` with `sprint`, else
  `WALK_SPEED`; the displacement is wish · speed · dt, moved with `moveCircle` and `PLAYER_RADIUS`.
- A dead player does not move or turn.
"""

SPEC['07-input'] = """
# 07 Input (browser)

`src/input.js` exports `createInput(target)` returning `{ state, consumeLook() }`, where `state` is the
input object that `game.step` reads:

```
{ forward, back, left, right, sprint, turnLeft, turnRight,   // held keys
  lookX, lookY,                                                // mouse movement since last step
  fire, use, weapon }                                          // fire held, use pressed, 1..3 or null
```

- W/A/S/D and the arrow keys (up/down move, left/right turn), Shift sprints, E uses, 1–3 select a
  weapon, the left mouse button or Ctrl fires.
- Clicking the view requests pointer lock; mouse movement is used for looking only while the pointer
  is locked. Keys and clicks must work without pointer lock too (some browsers refuse it).
- `consumeLook()` returns the accumulated mouse movement and resets it; `use` and `weapon` are
  one-shot and reset after the step that consumed them.
"""

SPEC['08-weapons'] = """
# 08 Weapons

Config: `WEAPONS`, keyed by weapon name:

| Weapon | Ammo | Damage | Pellets | Spread | Delay (s) | Range |
|---|---|---|---|---|---|---|
| `pistol` | bullets | 12 | 1 | 0 | 0.35 | 60 |
| `shotgun` | shells | 7 per pellet | 8 | ±6° | 0.9 | 30 |
| `launcher` | rockets | 80 direct, 60 splash | 1 | 0 | 1.0 | — |

Launcher extra fields: `speed` 18, `splashRadius` 2.5, `lifetime` 4 (seconds). Config `ENEMY_RADIUS`
0.4. Each entry records its ammo type as `ammo`, its damage as `damage` (`splash` for the
launcher's splash damage) and the other columns under the names `pellets`, `spreadDeg`, `delay`,
`range`.

## src/weapons.js (pure)

- `castRay(x, z, angle, maxDist, isSolid)` walks the grid from (x, z) along the direction
  (sin angle, −cos angle) and returns `{ dist, col, row, hit }`: the distance to the first solid
  cell's boundary (`hit: true`) or `maxDist` (`hit: false`, col/row of the last cell visited).
- `pelletAngles(weapon, yaw, rng)`: the pistol fires exactly along yaw; the shotgun fires `pellets`
  rays, each at yaw + spread · (2 · rng() − 1) with spread = `spreadDeg` in radians.
- `hitscan(x, z, angle, range, isSolid, enemies)` returns `{ enemy, dist }`: the nearest living enemy
  whose centre is within `ENEMY_RADIUS` of the ray, in front of the shooter, closer than both the wall
  hit and `range`; `{ enemy: null, dist }` otherwise (dist = where the ray stopped).
- `splashDamage(weapon, distance)` = round(splash · (1 − distance / splashRadius)) inside the radius,
  else 0.

## Firing (in game.step)

- Fire is possible while `input.fire` is held, the player is alive, `player.cooldown` ≤ 0 and the
  weapon's ammo is at least 1. A shot uses one unit of ammo and sets the cooldown to the weapon's
  delay; the cooldown counts down with simulation time.
- Pistol and shotgun: one `hitscan` per pellet angle, from the player's position, with the weapon's
  range; each hit deals the weapon's damage to that enemy (chapter 10).
- Launcher: spawns a rocket at the player's position plus forward · (`PLAYER_RADIUS` + 0.2), moving
  along yaw at `speed`. It explodes when it enters a solid cell, comes within `ENEMY_RADIUS` of a
  living enemy, or after `lifetime` seconds. A directly hit enemy takes the direct damage; every other
  living enemy and the player within `splashRadius` of the explosion take `splashDamage` (the player
  half of it, rounded down).
- Pitch does not affect hits: all aiming is horizontal.
- The renderer draws the current weapon at the bottom of the view, with a muzzle flash on firing.
"""

SPEC['09-enemies'] = """
# 09 Enemies

Config: `ENEMY_TYPES`, keyed by type, and `ALERT_RADIUS` 12, `REPATH_INTERVAL` 0.5.

| Type | Health | Speed | Attack | Damage | Range | Cooldown (s) | Sight |
|---|---|---|---|---|---|---|---|
| `grunt` | 60 | 2.2 | hitscan | 8 | 14 | 1.2 | 20 |
| `sentry` | 100 | 0 | projectile | 15 | 18 | 2.0 | 22 |
| `charger` | 40 | 5 | melee | 15 | 1.2 | 0.8 | 16 |

Field names: `health`, `speed`, `attack`, `damage`, `range`, `cooldown`, `sight`; grunts also have
`accuracy` 0.7, sentries `projectileSpeed` 10.

## src/enemies.js

- `createEnemy(type, x, z)` returns `{ type, x, z, health, maxHealth, state: 'idle', cooldown: 0,
  alive: true, path: null }` with the type's health.
- `canSee(ax, az, bx, bz, isSolid)`: true when the straight segment between the two points crosses no
  solid cell (closed doors are solid).
- States: `idle` → `chase` when the enemy can see the player within `sight`, or when the player fires
  any weapon within `ALERT_RADIUS` of the enemy. `chase`: moves towards the player along a path
  (chapter 09, path.js), recomputed every `REPATH_INTERVAL` seconds, with collision like the player's
  (radius `ENEMY_RADIUS`); when the player is within `range` and visible, it stops and attacks
  whenever its cooldown has run out. `dead`: does nothing, is not solid and is not hit by anything.
- Attacks (damage goes through chapter 10's `applyDamage`):
  - grunt: a hitscan shot that hits when `rng() < accuracy`;
  - sentry: a projectile moving at `projectileSpeed` towards where the player is; it hits the player
    when within `PLAYER_RADIUS` + 0.2, and is destroyed when it enters a solid cell;
  - charger: a melee hit, only within `range`.
- Enemies are created from the level's enemy entities when a level starts and are drawn as sprites
  (a distinct look per type; hit enemies flash).

## src/path.js (pure)

`findPath(level, from, to, passable)` with `from`/`to` as `[col, row]` and `passable(col, row)`:
A* over the four neighbours, returns the list of cells from `from` to `to` inclusive with the fewest
steps, or `null` when `to` cannot be reached. Enemies treat walls and locked doors as impassable and
unlocked doors as passable (they open them, chapter 11).
"""

SPEC['10-combat'] = """
# 10 Damage and pickups

Config: `ARMOR_ABSORB` 1/3, `PICKUP_RADIUS` 0.7, `PICKUPS` (amount and cap per type):

| Type | Gives | Cap |
|---|---|---|
| `health` | 25 health | 100 |
| `armor` | 50 armor | 100 |
| `bullets` | 20 | 200 |
| `shells` | 8 | 50 |
| `rockets` | 4 | 25 |

## src/combat.js (pure)

- `applyDamage(target, amount)`: for a target with armor (the player), armor absorbs
  floor(amount · `ARMOR_ABSORB`), at most the armor it has; armor loses what it absorbed and health
  loses the rest. Targets without armor (enemies) lose the full amount. When health reaches 0 or less
  it is set to 0 and `alive` becomes false. Returns `{ absorbed, taken, killed }`.
- `applyPickup(player, type)` returns true when the pickup is taken (and then removed from the level):
  health/armor/ammo add their amount up to the cap and are refused when the value is already at the
  cap; `redkey`/`yellowkey` set the key (refused when already held); `shotgun` and `launcher` add the
  weapon (if missing) plus 8 shells or 4 rockets (capped) and are always taken.
- A pickup is collected when the distance from the player's centre to the pickup's cell centre is
  below `PICKUP_RADIUS + PLAYER_RADIUS`.
"""

SPEC['11-doors'] = """
# 11 Doors and keys

Config: `DOOR_SPEED` 2 (openness per second), `DOOR_OPEN_TIME` 4, `USE_DISTANCE` 1.5.

## src/doors.js (pure)

- `createDoors(level)` returns a `Map` from `'col,row'` to `{ col, row, lock, openness: 0,
  state: 'closed', timer: 0 }` for every door cell.
- `isDoorSolid(door)` is true while `openness` < 0.95.
- `useDoor(door, player)` returns `'locked'` (locked and the player lacks that key; nothing changes),
  `'opened'` (it starts opening) or `'already'` (it is already open or opening).
- `updateDoors(doors, dt, isOccupied)`: `opening` raises openness by `DOOR_SPEED`·dt up to 1, then the
  door is `open` for `DOOR_OPEN_TIME` seconds, then `closing` lowers openness at the same speed to 0
  (`closed`). A door never closes while `isOccupied(col, row)` is true for its cell (any living
  enemy's or the player's circle overlaps the cell): it stays open and its timer restarts.
- The player uses a door with the use key when a `castRay` along the player's yaw that treats only
  door cells as solid hits a door within `USE_DISTANCE`. Locked doors show a message naming the key.
- Enemies open unlocked doors on their path when they are within one cell of them.
"""

SPEC['12-hud'] = """
# 12 HUD

The HUD is drawn on the `#hud` canvas (2D context) on top of the 3D view, same size.

Config: `MINIMAP` `{ corner: 'top-left', size: 160, margin: 12 }`, `HUD_COLOR` `'#FFB000'` (numbers
and labels), `HUD_FONT` `'bold 20px monospace'`.

## src/hud.js

- `hudLayout(width, height)` (pure) returns `{ minimap: { x, y, w, h }, crosshair: { x, y },
  health: { x, y }, armor: { x, y }, ammo: { x, y }, keys: { x, y }, messages: { x, y } }`: the minimap
  is a `size` × `size` square `margin` pixels from the edges of the configured corner; the crosshair
  is at the centre; health, armor and ammo along the bottom edge; keys next to the ammo; messages
  centred near the top.
- `drawHud(ctx, game, layout)` draws: health, armor, ammo of the current weapon and the weapon name;
  key icons for held keys; a crosshair; the minimap (walls, doors, the player as an arrow, enemies the
  player can see); messages (pickups, locked doors) for 2 seconds; a short red tint when the player is
  hurt.
"""

SPEC['13-game'] = """
# 13 Game

## src/game.js (pure)

`createGame({ levels, seed = 1, settings, difficulty = 'normal' })`, where `levels` maps level names
to level file texts, returns the game object:

| Member | Meaning |
|---|---|
| `state` | `'title'`, `'playing'`, `'dead'`, `'complete'` or `'victory'` |
| `start(name = LEVEL_ORDER[0])` | loads that level and starts playing it |
| `step(dt, input)` | advances the simulation by dt seconds in `SIM_DT` steps (input as chapter 07) |
| `paused` | while true, `step` changes nothing |
| `level`, `player`, `enemies`, `doors`, `pickups`, `projectiles` | current state |
| `stats` | `{ kills, totalKills, secrets, totalSecrets, time }` for the current level |
| `events` | strings of what happened during the last `step` call (cleared when a call starts) |
| `next()` | after `complete`: starts the next level of `LEVEL_ORDER`, or enters `victory` after the last |
| `restart()` | after `dead` (or any time): restarts the current level as it was when the level started |
| `isSolid(col, row)` | walls, outside the grid, solid doors |

Events: `'fire:<weapon>'`, `'hit:<type>'`, `'kill:<type>'`, `'pickup:<type>'`, `'door:open'`,
`'door:locked:<color>'`, `'secret'`, `'player:hurt'`, `'player:dead'`, `'level:complete'`.

Rules:

- `step` does nothing unless `state` is `'playing'` and the game is not paused.
- `stats.time` counts simulation seconds while playing. `totalKills` is the number of enemies the level
  started with, `totalSecrets` the number of secret cells.
- Entering a secret cell for the first time counts it (`secrets` + 1, event `secret`).
- When the player's centre is inside an exit cell, the level is complete (`state = 'complete'`,
  event `level:complete`).
- When the player's health reaches 0, `state = 'dead'` (event `player:dead`).
- `next()` keeps health, armor, ammo and weapons; keys are per level.
- The title screen (state `'title'`) shows the game name and "Press Enter"; the death screen offers
  restart; the level-complete screen shows the stats and continues to the next level with Enter.
"""

SPEC['14-saves'] = """
# 14 Settings and saves

## src/save.js (pure; `storage` is any object with `getItem`/`setItem`, e.g. `localStorage`)

Settings, stored as JSON under the key `ironhold.settings`:

- `defaultSettings()` returns `{ sensitivity: MOUSE_SENSITIVITY, fov: FOV_DEG, volume: VOLUME,
  invertY: false }` (config `VOLUME` 0.8).
- `loadSettings(storage)` returns the stored settings merged over the defaults (missing or broken data
  gives the defaults).
- `saveSettings(storage, settings)` stores them.
- `setSetting(storage, settings, key, value)` changes one setting and stores the result immediately;
  returns the new settings object.

Progress, stored as JSON under the key `ironhold.save`:

- `saveProgress(storage, game)` stores `{ version: 1, level, health, armor, ammo, weapons }` with
  `level` the name of the level to continue at.
- `loadProgress(storage)` returns that object, or `null` when there is none or it cannot be read.
- `applyProgress(game, data)` starts `data.level` with the saved health, armor, ammo and weapons.
- The game saves progress whenever a level is completed (pointing at the next level), and the title
  screen offers "Continue" when a save exists.
"""

SPEC['15-audio'] = """
# 15 Audio

`src/audio.js`: sound effects synthesized with WebAudio (oscillators, noise buffers, envelopes; no
audio files). Config `SOUNDS`: per sound name (`pistol`, `shotgun`, `launcher`, `explosion`, `hurt`,
`pickup`, `door`, `enemy_alert`, `enemy_death`) an object `{ gain, ... }` with the synthesis
parameters.

- `effectiveGain(settings, name)` (pure) = `settings.volume · SOUNDS[name].gain`.
- `createAudio()` returns `{ play(name, settings) }`; it creates its `AudioContext` lazily on the first
  user gesture. `play` starts nothing when the effective gain is 0.
- The game's events drive the sounds.
"""

SPEC['16-browser'] = """
# 16 Browser entry and test hook

`src/main.js` (browser only, but it must still import under Node without side effects) builds the
atlas, renderer, input, audio and game, loads the level files with `fetch`, and runs the loop:
simulation in fixed `SIM_DT` steps (accumulating real time, at most 0.25 s per frame), then one
render and one HUD draw per animation frame.

URL parameters: `level` (level name, default the first), `seed` (default 1), `title=0` (skip the title
screen and start playing at once), `paused=1` (start paused), `nomobs=1` (remove all enemies),
`god=1` (the player takes no damage).

## Test hook

The QA scripts drive the game through `window.__game`, available as soon as the first frame is drawn:

| Member | Meaning |
|---|---|
| `ready` | true once level, renderer and first frame are done |
| `game` | the game object of chapter 13 |
| `pause()`, `resume()` | stop or continue the real-time loop (also sets `game.paused`) |
| `step(seconds, input = {})` | while paused: advance the simulation by that many seconds with that input (missing input fields count as false/0), then draw a frame |
| `teleport(x, z, yaw, pitch = 0)` | put the player there and draw a frame |
| `render()` | draw a frame now |

The hook must not change how the game plays when it is not used.
"""

SPEC['17-effects'] = """
# 17 Effects

## src/effects.js (pure)

`createEffects(rng)` returns `{ particles, spawn(kind, x, y, z), update(dt) }`:

| Kind | Particles | Life (s) | Look |
|---|---|---|---|
| `spark` | 8 | 0.3 | bullet impact on walls |
| `smoke` | 6 | 1.0 | after explosions, rising |
| `explosion` | 24 | 0.8 | rocket explosions, fast outward |
| `muzzle` | 1 | 0.05 | flash at the weapon |

Each particle is `{ kind, x, y, z, vx, vy, vz, life, maxLife }` with velocities from `rng`; `update`
moves particles, counts their life down and removes dead ones.

The renderer draws particles as small additive sprites; enemies flash white for 0.1 s when hit; the
screen shakes briefly on explosions near the player.
"""

# ------------------------------------------------------------------ levels

LEVELS = {
    'e1m1': """
name: Gatehouse
sky: #8FA9C8
fog: 8 46
ambient: 0.24
facing: E
grid:
####################
#......#....g.....h#
#..P...D......#...##
#......#....L..#...#
###D####...........#
#..b...#####R#######
#..g...#....g......#
#......#..........E#
#..r...#...L.......#
####################
""",
    'e1m2': """
name: Armory
sky: #9AA0A8
fog: 6 40
ambient: 0.2
facing: S
grid:
MMMMMMMMMMMMMMMMMMMMMMMMMM
M.P......M.......s......?M
M........D..............MM
M...2....M....S.....g...MM
M........MMMMMMDMMMMMMMMMM
MMMMDMMMMM.......M.......M
M........M...g...Y...L...M
M..y..S..D.......M.....E.M
M........M...s...M.......M
MMMMMMMMMMMMMMMMMMMMMMMMMM
""",
    'e1m3': """
name: Foundry
sky: #B08A6A
fog: 5 36
ambient: 0.16
facing: E
grid:
BBBBBBBBBBBBBBBBBBBBBBBBBBBBBB
B.P....B......L.......B......B
B......B..c.......c...D..3...B
B......D..............B......B
B...a..B..L.......L...BBBBRBBB
BBBDBBBB..............B......B
B......B..c.......g...B..o...B
B..h...BBBBBBBDBBBBBBBB......B
B......B......L.......B..c...B
B..r...D..........s...R....E.B
BBBBBBBBBBBBBBBBBBBBBBBBBBBBBB
""",
}

# The level the user pastes in turn 33 (must be saved exactly).
E1M4 = """name: Keep
sky: #6E7F99
fog: 6 42
ambient: 0.18
facing: N
grid:
MMMMMMMMMMMMMMMMMMMMMMMM
M....M.....L.....M....EM
M.c..M...........Y.....M
M....R..w.....w..M..a..M
M....M...........MMMMMMM
MMDMMMMMMMRMMMMMMM.....M
M.........g......D..y..M
M..h..L.......g..M.....M
M.....?..........M..o..M
MMMMMMMMMDMMMMMMMMMMMMMM
M...r...M.......c......M
M.......D..3...........M
M...P...M.......L...b..M
MMMMMMMMMMMMMMMMMMMMMMMM
"""
