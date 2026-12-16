#!/usr/bin/env python3
"""Offline rot-signal scan of runs, with the plugin's rule (validate.ts rotSignal): in the last 12 steps,
the same failing command kind 3+ times, or the same file looked at 4+ times without being changed.
Prints how often it fires (30-step cooldown) and the request context at those points.
  python3 rotscan.py <run-dir>..."""
import glob, json, os, re, subprocess, sys
PATH = re.compile(r'(?:[\w.-]+/)+[\w.-]+|\b[\w-]+\.[A-Za-z][A-Za-z0-9]{0,5}\b')
WRITE = ('write', 'edit', 'apply_patch', 'multi_edit')
for run in sys.argv[1:]:
    sid = open(os.path.join(run, 'session-id')).read().strip()
    p = [p for p in glob.glob(os.path.join(run, 'home/sessions/*/*/session.v4.jsonl.zstd')) if sid in p][0]
    ev = [json.loads(l) for l in subprocess.run(['zstd', '-dc', p], capture_output=True).stdout.decode('utf8', 'replace').splitlines() if l.startswith('{')]
    steps, cur, calls, failed = [], None, {}, set()
    ctx = []
    for e in ev:
        t, d = e.get('type'), e.get('data') or {}
        if t == 'step/start':
            cur = []; steps.append(cur)
        elif t == 'tool/call' and cur is not None:
            try: a = json.loads(d.get('arguments') or '{}')
            except ValueError: a = {}
            brief = a.get('command') or a.get('file_path') or a.get('path') or ''
            c = {'name': d.get('name'), 'brief': str(brief), 'id': d.get('callId'), 'failed': False}
            calls[d.get('callId')] = c; cur.append(c)
        elif t == 'tool/result':
            m = d.get('message') or {}
            cid = m.get('toolCallId') or (m.get('source') or {}).get('callId')
            if m.get('isError') and cid in calls: calls[cid]['failed'] = True
        elif t == 'assistant/message':
            u = (d.get('message') or {}).get('usage') or {}
            ctx.append((len(steps), (u.get('inputTokens') or 0) + (u.get('cacheReadTokens') or u.get('cachedInputTokens') or 0)))
    def sig(i):
        cs = [c for s in steps[max(0, i - 12):i] for c in s if not (c['name'] or '').startswith('context_')]
        fails = {}
        for c in cs:
            if c['failed']:
                k = re.sub(r'^cd\s+\S+\s*(&&|;)\s*', '', c['brief']).split(' ')[:2]
                k = c['name'] + ' ' + ' '.join(k); fails[k] = fails.get(k, 0) + 1
        if any(v >= 3 for v in fails.values()): return 'fail'
        looks = {}
        for c in cs:
            for f in PATH.findall(c['brief']):
                if len(f) < 4: continue
                if (c['name'] or '') in WRITE: looks.pop(f, None)
                else: looks[f] = looks.get(f, 0) + 1
        return 'look' if any(v >= 4 for v in looks.values()) else None
    fired, last = [], -99
    for i in range(1, len(steps) + 1):
        if i - last < 30: continue
        s = sig(i)
        if s:
            near = [c for st, c in ctx if st <= i]
            fired.append((i, s, (near[-1] // 1000) if near else 0)); last = i
    print(f'{os.path.basename(run):18} steps {len(steps):4} fired {len(fired)}: ' + ', '.join(f'step {i} {s} @{k}K' for i, s, k in fired))
