#!/usr/bin/env python3
"""Re-run the task verifier on finished episodes after a verifier fix: reverify.py <run-dir>...
Keeps the original outcome as outcomeOriginal in result.json."""
import json, os, subprocess, sys
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for d in sys.argv[1:]:
    path = os.path.join(d, 'result.json')
    if not os.path.exists(path): continue
    r = json.load(open(path))
    out = subprocess.run(['python3', os.path.join(here, 'tasks', 'verify.py'), r['task'], os.path.join(d, 'workspace'), os.path.join(d, 'final.txt')], capture_output=True, text=True).stdout
    new = json.loads(out)
    if new != r['outcome']:
        r.setdefault('outcomeOriginal', r['outcome']); r['outcome'] = new
        json.dump(r, open(path, 'w'), indent=2)
        print(d, r['outcomeOriginal']['passed'], '->', new['passed'])
