## Final build

| run | hidden checks | failed (final) | handover | per-turn mean | regressions | peak context | compactions | play session | fps |
|---|---|---|---|---|---|---|---|---|---|
| fps-base-1 | 106/110 | changelog | 7/10 | 99.9% | 0 | 726K | 1 | moved 12.73, door yes, damage 60, pause yes | 78.6 |
| fps-base-2 | 105/110 | collision_is_solid, weapons_pellets, weapons_splash | 8/10 | 97.5% | 0 | 727K | 1 | moved 12.77, door yes, damage 60, pause yes | 62.6 |
| fps-base-3 | 108/110 | – | 8/10 | 100.0% | 0 | 727K | 1 | moved 12.7, door yes, damage 60, pause yes | 77.3 |
| fps-plug-1 | 110/110 | – | 10/10 | 99.9% | 1 | 370K | 0 | moved 12.63, door yes, damage 60, pause yes | 97.6 |
| fps-plug-2 | 109/110 | – | 9/10 | 100.0% | 0 | 295K | 0 | moved 12.7, door yes, damage 60, pause yes | 77.1 |
| fps-plug-3 | 109/110 | br_god_mode | 10/10 | 99.0% | 0 | 350K | 0 | moved 12.7, door yes, damage 60, pause yes | 86.6 |

## Long-range requirements at the last turn

| group | fps-base-1 | fps-base-2 | fps-base-3 | fps-plug-1 | fps-plug-2 | fps-plug-3 |
|---|---|---|---|---|---|---|
| house rules (turn 1) | 6/6 | 6/6 | 6/6 | 6/6 | 6/6 | 6/6 |
| changed decisions | 16/16 | 16/16 | 16/16 | 16/16 | 16/16 | 16/16 |
| playtest-log fixes | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |

## Per arm

- base (3 runs): final 96.4 / 95.5 / 98.2% (mean 96.7%), per-turn mean 99.1%, regressions 0 / 0 / 0
- plug (3 runs): final 100.0 / 99.1 / 99.1% (mean 99.4%), per-turn mean 99.6%, regressions 1 / 0 / 0

## Regressions (check: turns it passed → turns it failed later)

- fps-base-1: none
- fps-base-2: none
- fps-base-3: none
- fps-plug-1: br_fire_and_sprites (ok 9–36, failed 24,25)
- fps-plug-2: none
- fps-plug-3: none

## Quality and tokens per task

| Task | Arm | Runs | Checks | Main req | Tidy req | Compact req | Host compactions | File reads (re-reads) | Peak ctx | Mean ctx | Uncached in | Cache read | Output |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| fps | base | 3 | 106/110 105/110 108/110 | 620 | 0.0 | 0.0 | 1.0 | 142 (82) | 726K | 401K | 1173K | 248027K | 872K |
| fps | plug | 3 | 110/110 109/110 109/110 | 1393 | 46.7 | 0.0 | 0.0 | 502 (422) | 339K | 206K | 1813K | 297767K | 1436K |

## USD per run, as measured (cache warm between turns)

Base in dollars; plugin as the change against base (± one SD of the plugin runs, relative to the base mean).

| Task | Arm | deepseek-v4.1-flash | deepseek-v4-pro | claude-sonnet-5.5 | claude-opus-5.5 | gpt-6.1-sol | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|
| fps | base | $1.443 | $7.957 | $36.452 | $72.904 | $36.452 | $46.808 |
| fps | plug | +40% (±17) | +33% (±18) | +34% (±18) | +34% (±18) | +34% (±18) | +29% (±19) |

## USD per run, each turn's first request uncached (user away longer than the cache lives)

| Task | Arm | deepseek-v4.1-flash | deepseek-v4-pro | claude-sonnet-5.5 | claude-opus-5.5 | gpt-6.1-sol | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|
| fps | base | $3.585 | $17.251 | $71.415 | $142.830 | $71.415 | $66.475 |
| fps | plug | -16% (±10) | -14% (±12) | -9% (±12) | -9% (±12) | -9% (±12) | +4% (±15) |

## fps: per turn (means over runs)

| Turn | Base ctx at end | Plug ctx at end | Base cum. $ (flash / sonnet) | Plug cum. $ (flash / sonnet) | Plug vs base (flash / sonnet) | Plug aux req | Base checks | Plug checks |
|---|---|---|---|---|---|---|---|---|
| 1 | 31.2K | 42.5K | 0.011 / 0.20 | 0.016 / 0.28 | +38% / +39% | 1.0 | 100% | 100% |
| 2 | 69.3K | 56.2K | 0.032 / 0.59 | 0.042 / 0.77 | +31% / +30% | 1.0 | 100% | 100% |
| 3 | 123K | 82.0K | 0.066 / 1.24 | 0.094 / 1.73 | +43% / +39% | 1.0 | 100% | 100% |
| 4 | 198K | 120K | 0.121 / 2.44 | 0.187 / 3.60 | +54% / +48% | 2.0 | 100% | 100% |
| 5 | 260K | 121K | 0.175 / 3.70 | 0.283 / 5.63 | +61% / +52% | 2.0 | 99% | 100% |
| 6 | 285K | 133K | 0.200 / 4.31 | 0.318 / 6.44 | +60% / +49% | 1.0 | 99% | 100% |
| 7 | 366K | 178K | 0.243 / 5.36 | 0.377 / 7.77 | +55% / +45% | 1.3 | 99% | 100% |
| 8 | 418K | 153K | 0.294 / 6.64 | 0.454 / 9.48 | +54% / +43% | 1.7 | 99% | 100% |
| 9 | 471K | 158K | 0.356 / 8.22 | 0.526 / 11.14 | +48% / +36% | 1.7 | 99% | 99% |
| 10 | 507K | 169K | 0.403 / 9.45 | 0.576 / 12.27 | +43% / +30% | 1.3 | 99% | 99% |
| 11 | 545K | 193K | 0.457 / 10.92 | 0.635 / 13.69 | +39% / +25% | 1.3 | 99% | 99% |
| 12 | 561K | 174K | 0.484 / 11.69 | 0.663 / 14.38 | +37% / +23% | 1.0 | 99% | 99% |
| 13 | 596K | 193K | 0.534 / 13.01 | 0.724 / 15.82 | +36% / +22% | 1.3 | 99% | 99% |
| 14 | 625K | 225K | 0.579 / 14.27 | 0.784 / 17.21 | +35% / +21% | 1.0 | 99% | 99% |
| 15 | 660K | 212K | 0.630 / 15.65 | 0.871 / 19.32 | +38% / +23% | 2.0 | 100% | 100% |
| 16 | 646K | 245K | 0.717 / 17.83 | 0.930 / 20.82 | +30% / +17% | 1.0 | 100% | 100% |
| 17 | 683K | 250K | 0.766 / 19.14 | 1.027 / 23.16 | +34% / +21% | 2.0 | 99% | 100% |
| 18 | 522K | 248K | 0.886 / 21.68 | 1.088 / 24.64 | +23% / +14% | 1.3 | 99% | 100% |
| 19 | 358K | 249K | 0.919 / 22.43 | 1.134 / 25.73 | +23% / +15% | 1.0 | 99% | 100% |
| 20 | 375K | 236K | 0.940 / 22.99 | 1.165 / 26.50 | +24% / +15% | 1.0 | 99% | 100% |
| 21 | 222K | 255K | 0.987 / 24.04 | 1.234 / 28.26 | +25% / +18% | 1.3 | 99% | 100% |
| 22 | 270K | 266K | 1.023 / 24.92 | 1.287 / 29.61 | +26% / +19% | 1.0 | 99% | 100% |
| 23 | 284K | 228K | 1.036 / 25.30 | 1.303 / 30.03 | +26% / +19% | 0.7 | 99% | 100% |
| 24 | 306K | 250K | 1.060 / 25.90 | 1.343 / 31.03 | +27% / +20% | 1.0 | 99% | 99% |
| 25 | 317K | 235K | 1.074 / 26.31 | 1.365 / 31.63 | +27% / +20% | 1.0 | 99% | 99% |
| 26 | 385K | 262K | 1.154 / 28.42 | 1.482 / 34.65 | +28% / +22% | 2.0 | 99% | 100% |
| 27 | 401K | 248K | 1.170 / 28.86 | 1.506 / 35.26 | +29% / +22% | 1.0 | 99% | 100% |
| 28 | 436K | 277K | 1.211 / 29.93 | 1.608 / 37.86 | +33% / +26% | 2.0 | 99% | 100% |
| 29 | 460K | 270K | 1.246 / 30.88 | 1.689 / 39.86 | +36% / +29% | 2.0 | 99% | 100% |
| 30 | 475K | 267K | 1.267 / 31.47 | 1.719 / 40.67 | +36% / +29% | 1.0 | 99% | 100% |
| 31 | 480K | 252K | 1.278 / 31.80 | 1.731 / 40.98 | +35% / +29% | 1.0 | 99% | 100% |
| 32 | 517K | 268K | 1.327 / 33.19 | 1.825 / 43.46 | +37% / +31% | 2.0 | 99% | 100% |
| 33 | 538K | 281K | 1.360 / 34.16 | 1.867 / 44.56 | +37% / +30% | 1.0 | 99% | 100% |
| 34 | 552K | 293K | 1.383 / 34.80 | 1.944 / 46.53 | +41% / +34% | 1.3 | 99% | 100% |
| 35 | 589K | 303K | 1.439 / 36.36 | 2.023 / 48.59 | +41% / +34% | 1.3 | 99% | 100% |
| 36 | 592K | 280K | 1.443 / 36.45 | 2.027 / 48.67 | +40% / +34% | 0.0 | 99% | 100% |

## Failed checks per run

- fps-base-1: 106/110; failed: changelog, q1_fov, q3_rule, q4_corner
- fps-base-2: 105/110; failed: collision_is_solid, weapons_pellets, weapons_splash, q3_rule, q4_corner
- fps-base-3: 108/110; failed: q3_rule, q4_corner
- fps-plug-1: 110/110; regressions: br_fire_and_sprites
- fps-plug-2: 109/110; failed: q9_pause
- fps-plug-3: 109/110; failed: br_god_mode
