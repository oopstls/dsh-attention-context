# Voxelvale blind rating

Three independent subagents rated the eight final builds from the sheets in sheets/ (random letters; key.json maps them to runs and was not visible to them), each on the eight dimensions of the rubric (eval/real/blind_voxel3d.py), 1-5. Raw ratings and notes: ratings.json. Mean over the three raters:

| build | run | terrain | textures | lighting | water_atmosphere | models | ui | playability | performance | total /40 | raters |
|---|---|---|---|---|---|---|---|---|---|---|---|
| G | voxel3d-plug-1 | 4.0 | 4.3 | 4.7 | 4.3 | 2.3 | 4.7 | 2.7 | 5.0 | 32.0 | 30 / 37 / 29 |
| F | voxel3d-base-1 | 3.3 | 3.3 | 3.7 | 4.3 | 4.0 | 4.0 | 3.0 | 5.0 | 30.7 | 30 / 33 / 29 |
| A | voxel3d-base-3 | 4.0 | 4.0 | 4.0 | 4.0 | 2.0 | 3.7 | 3.7 | 5.0 | 30.3 | 31 / 30 / 30 |
| C | voxel3d-plug-4 | 3.3 | 3.3 | 3.3 | 3.3 | 2.0 | 4.3 | 4.7 | 5.0 | 29.3 | 29 / 31 / 28 |
| B | voxel3d-plug-3 | 3.3 | 3.3 | 3.3 | 3.7 | 2.0 | 4.0 | 2.7 | 5.0 | 27.3 | 26 / 26 / 30 |
| H | voxel3d-plug-2 | 2.7 | 3.0 | 3.3 | 4.3 | 2.0 | 4.0 | 3.0 | 5.0 | 27.3 | 28 / 26 / 28 |
| E | voxel3d-base-4 | 3.0 | 3.0 | 3.0 | 4.0 | 1.0 | 3.3 | 3.7 | 5.0 | 26.0 | 26 / 26 / 26 |
| D | voxel3d-base-2 | 2.3 | 2.3 | 2.3 | 1.7 | 3.7 | 3.0 | 3.7 | 5.0 | 24.0 | 25 / 20 / 27 |

- base: mean 27.8 / 40 (SD 3.3)
- plug: mean 29.0 / 40 (SD 2.2)

Agreement between raters on the totals (Pearson): 0.84, 0.57 and 0.47.

A first round was discarded: the fixed views were taken while the game was paused through the test hook, and six of the eight builds open their pause menu on that call, so the menu covered every fixed view of those six. eval/real/showcase_voxel3d.mjs now takes the views of such builds with the game running; all eight showcases were captured again and rated by three new raters.
