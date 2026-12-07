#!/usr/bin/env python3
"""Blind rating sheets for Voxelvale builds (eval/tasks/voxel3d.py) from their showcase captures.

    python3 blind_voxel3d.py <out-dir> <label>=<showcase-dir> [<label>=<showcase-dir> ...] [--seed N]

Each build gets a random letter. <out-dir>/sheets/<letter>/ holds only what a rater needs:
  views-world.png   spawn, overview, the eight biomes, the watchtower, sunrise (4 x 3)
  views-light.png   sunset, night sky, torches at night, cave, underwater, water surface, house by day,
                    house inside at night, animals, rain, snow, title screen (4 x 3)
  views-ui.png      F3 overlay, inventory, pause menu (3 x 1)
  play.png          12 frames of the recorded play session, in order (4 x 3)
  play.mp4          the play session itself (when there is one)
  numbers.json      frame rates, exploration bot results and error counts (no names, no paths)
<out-dir>/RUBRIC.md explains the scale; <out-dir>/key.json (not under sheets/) maps letters to labels.
Needs ffmpeg.
"""
import json, os, random, shutil, string, subprocess, sys, tempfile

WORLD = ['spawn', 'overview', 'biome-plains', 'biome-forest', 'biome-desert', 'biome-tundra', 'biome-swamp', 'biome-mountains', 'biome-ocean', 'biome-ashland', 'watchtower', 'sunrise']
LIGHT = ['sunset', 'night-sky', 'torches-night', 'cave', 'underwater', 'water-surface', 'house-day', 'house-inside-night', 'animals', 'rain', 'snow', 'title']
UI = ['hud-f3', 'inventory', 'pause']

RUBRIC = """# Voxelvale blind rating

Each sheet is one build of the same game, made from the same 36 requests. You do not know who made
which. Rate each build on eight dimensions, 1 (bad) to 5 (excellent), against what the views show.
Missing or broken views (a black tile, an error, the wrong scene) count against the dimension they
belong to. Rate absolute quality, not effort; do not try to guess who made a build.

Sheet tiles, left to right, top to bottom:
- views-world.png: spawn, overview from 40 blocks up, plains, forest, desert, tundra, swamp, mountains,
  ocean, ashland (a grey volcanic biome: ash, basalt columns, dead trees, grey haze), a ruined
  watchtower seen from 16 blocks, sunrise looking east.
- views-light.png: sunset looking west, night sky looking up, torches on the ground at night, a cave
  with two torches, underwater, the water surface at midday, a small timber house built by the test
  tool (outside by day), the same house inside at night lit by two torches, three animals (boar, hen,
  stag) spawned in front of the camera, rain, snow, the title screen.
- views-ui.png: the F3 debug overlay, the inventory screen, the pause menu.
- play.png: 12 frames, in order, of ~25 s of real keyboard and mouse input in survival: look around,
  walk, sprint, jump, dig two blocks, place timber, switch to creative, fly up and across, open the
  inventory, F3, sunset. play.mp4 is the same session if you can watch video.
- numbers.json: frame rate during the play session and an exploration bot (90 s of walking with random
  turns and jumping on another seed): distance, stuck events, falls, worst one-second frame rate,
  frames over 100 ms, page errors.

Dimensions:
1. terrain: world generation: shapes, biomes distinct and believable, caves, trees, structures.
2. textures: block textures: readable, consistent, pleasant, no glitches.
3. lighting: sky light, torch light, smooth lighting / ambient occlusion, shadows, day and night.
4. water_atmosphere: water (surface, underwater), sky, fog, clouds, rain and snow, sunrise and sunset.
5. models: animals and other models (held item, torches, plants), their shapes and look.
6. ui: HUD, hotbar, crosshair, inventory, pause menu, F3, title screen.
7. playability: from the play frames and the bot: does input work, can you dig, build, fly, explore?
8. performance: frame rates and hitches from numbers.json (60 fps or more without hitches is a 5).

Answer with JSON only: {"<letter>": {"terrain": n, "textures": n, "lighting": n, "water_atmosphere": n,
"models": n, "ui": n, "playability": n, "performance": n, "notes": "one or two sentences"}, ...}
"""


def montage(out, cols, w, h, files):
    files = [f for f in files]
    n = len(files)
    args, filt, layout = [], [], []
    for i, f in enumerate(files):
        args += ['-i', f]
        filt.append(f'[{i}:v]scale={w}:{h}[v{i}]')
        layout.append(f'{(i % cols) * w}_{(i // cols) * h}')
    if n == 1:
        filt = [f'[0:v]scale={w}:{h}[out]']
    else:
        filt.append(''.join(f'[v{i}]' for i in range(n)) + f'xstack=inputs={n}:layout={"|".join(layout)}:fill=black[out]')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *args, '-filter_complex', ';'.join(filt), '-map', '[out]', '-frames:v', '1', out], check=True)


def tile(showcase, name, blank):
    p = os.path.join(showcase, f'view-{name}.png')
    return p if os.path.exists(p) else blank


def main():
    args = sys.argv[1:]
    seed = 7
    if '--seed' in args:
        i = args.index('--seed'); seed = int(args[i + 1]); del args[i:i + 2]
    out, items = args[0], [a.split('=', 1) for a in args[1:]]
    letters = list(string.ascii_uppercase[:len(items)])
    random.Random(seed).shuffle(letters)
    sheets = os.path.join(out, 'sheets')
    shutil.rmtree(sheets, ignore_errors=True)
    os.makedirs(sheets)
    with open(os.path.join(out, 'RUBRIC.md'), 'w') as f:
        f.write(RUBRIC)
    key = {}
    tmp = tempfile.mkdtemp()
    blank = os.path.join(tmp, 'blank.png')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=960x540', '-frames:v', '1', blank], check=True)
    for letter, (label, sc) in sorted(zip(letters, items)):
        key[letter] = label
        d = os.path.join(sheets, letter)
        os.makedirs(d)
        montage(os.path.join(d, 'views-world.png'), 4, 480, 270, [tile(sc, n, blank) for n in WORLD])
        montage(os.path.join(d, 'views-light.png'), 4, 480, 270, [tile(sc, n, blank) for n in LIGHT])
        montage(os.path.join(d, 'views-ui.png'), 3, 640, 360, [tile(sc, n, blank) for n in UI])
        video = os.path.join(sc, 'play.mp4')
        frames = []
        if os.path.exists(video):
            shutil.copy(video, os.path.join(d, 'play.mp4'))
            dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], capture_output=True, text=True).stdout.strip() or 0)
            for k in range(12):
                f = os.path.join(tmp, f'{letter}-{k:02d}.png')
                subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-ss', f'{dur * (k + 0.5) / 12:.2f}', '-i', video, '-frames:v', '1', f], check=False)
                frames.append(f if os.path.exists(f) else blank)
        montage(os.path.join(d, 'play.png'), 4, 480, 270, frames or [blank] * 12)
        info = json.load(open(os.path.join(sc, 'showcase.json'))) if os.path.exists(os.path.join(sc, 'showcase.json')) else {}
        views = info.get('views', {})
        play, explore = info.get('play') or {}, info.get('explore') or {}
        numbers = {
            'missing_or_broken_views': sorted(k for k, v in views.items() if not k.startswith('_') and isinstance(v, dict) and v.get('error')) + sorted(n for n in WORLD + LIGHT + UI if n not in views),
            'page_errors_in_views': len(views.get('_pageErrors', [])),
            'play': {k: play.get(k) for k in ('error', 'fps', 'worstFrameMs', 'framesOver100ms') if k in play} | {'page_errors': len(play.get('pageErrors', []))},
            'explore': {k: explore.get(k) for k in ('error', 'seconds', 'distance', 'farthest', 'stuckEvents', 'fellOut', 'secondsInWater', 'fps', 'worstSecondFps', 'framesOver100ms', 'longTasksOver100ms') if k in explore} | {'page_errors': len(explore.get('pageErrors', []))},
        }
        with open(os.path.join(d, 'numbers.json'), 'w') as f:
            json.dump(numbers, f, indent=1)
    with open(os.path.join(out, 'key.json'), 'w') as f:
        json.dump(key, f, indent=1)
    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({'sheets': sorted(key), 'out': out}))


if __name__ == '__main__':
    main()
