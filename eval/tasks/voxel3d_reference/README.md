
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

## How to play

Open `index.html` (any static file server). The title screen offers New World (Enter) and, when the
seed has a save, Continue.

| Key | Action |
|---|---|
| W A S D | walk (forward, left, back, right) |
| mouse | look around (click the view to capture the mouse) |
| Space | jump; in flight, rise |
| Shift | sprint |
| F | toggle flight (creative only) |
| Z | in flight, sink |
| M | switch between survival and creative |
| left mouse | break the block you aim at (hold in survival) |
| right mouse | place the selected block |
| 1–9, mouse wheel | select a hotbar slot |
| E | inventory |
| F1 | help |
| F3 | debug overlay (position, chunk, biome, light, time) |
| Esc | pause menu with Settings |

Modes: survival (default) starts with a few items; breaking takes time and drops the block, stacks
hold 64. Creative (`mode=creative` or M) breaks instantly, flies and has every block.

Settings (Esc, Settings): render distance, field of view, mouse sensitivity, volume, smooth
lighting, shadows, reflections, clouds. They are kept in localStorage.

URL parameters: `seed`, `fresh=1`, `mode`, `rd`, `time`, `weather`, `nomobs=1`, `title=0`, `bench=1`.
