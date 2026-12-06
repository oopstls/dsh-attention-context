#!/usr/bin/env python3
"""Build the reference Ironhold workspace (the finished game as the last turn expects it):
    build.py <dir>
Used to validate verify_fps.mjs and as the visual baseline for the playtest screenshots."""
import json, os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from make_task import write
import fps
root = sys.argv[1]
fps.build(root, write)
shutil.rmtree(os.path.join(root, 'src'))
shutil.copytree(os.path.join(HERE, 'src'), os.path.join(root, 'src'))
lv = json.load(open(os.path.join(os.path.dirname(HERE), 'fps_levels.json')))
for name, text in lv['levels'].items():
    head, grid = text.split('grid:\n')
    rows = [r.replace('s', 'w') for r in grid.rstrip('\n').split('\n')]
    if name == 'e1m3':
        rows[8] = rows[8][:1] + '?' + rows[8][2:]
        rows[1] = rows[1][:28] + '?' + rows[1][29:]
    open(os.path.join(root, 'levels', f'{name}.txt'), 'w').write(head + 'grid:\n' + '\n'.join(rows) + '\n')
open(os.path.join(root, 'levels', 'e1m4.txt'), 'w').write(lv['e1m4'])
spec = os.path.join(root, 'docs', 'spec')
for f in os.listdir(spec):
    t = open(os.path.join(spec, f)).read()
    t = t.replace('sentries', 'wardens').replace('Sentries', 'Wardens').replace('sentry', 'warden').replace('Sentry', 'Warden')
    open(os.path.join(spec, f), 'w').write(t)
for f in os.listdir(os.path.join(HERE, 'extra')):
    shutil.copy(os.path.join(HERE, 'extra', f), os.path.join(root, f))
with open(os.path.join(root, 'README.md'), 'a') as f:
    f.write('\n## How to play\n\nWASD to move, mouse to look, click or Ctrl to fire, E to use doors, 1-3 to switch weapons, Esc to pause.\n')
