#!/usr/bin/env python3
"""Print OpenCode Go usage (rolling 5 h, weekly, monthly) as percentages. Never prints the key.
  python3 eval/real/go-usage.py"""
import json, os, urllib.request
here = os.path.dirname(os.path.abspath(__file__))
env = dict(l.strip().split('=', 1) for l in open(os.path.join(here, '../results/runs/.secrets/ocgo.env')) if '=' in l)
req = urllib.request.Request('https://opencode.ai/inference/go/v1/usage', headers={'Authorization': f"Bearer {env['OCGO_API_KEY']}", 'User-Agent': 'dsh-eval/1.0'})
data = json.load(urllib.request.urlopen(req, timeout=30))
def walk(d, prefix=''):
    for k, v in d.items():
        if isinstance(v, dict): walk(v, f'{prefix}{k}.')
        elif any(w in k.lower() for w in ('percent', 'used', 'reset', 'limit')): print(f'{prefix}{k}: {v}')
walk(data if isinstance(data, dict) else {'data': data})
