"""Mean / peak main-session context and request count over turns 1..UPTO, per run."""
import glob, json, os, subprocess, sys
UPTO = int(os.environ.get('UPTO', '99'))
for run in sys.argv[1:]:
    sid = open(os.path.join(run, 'session-id')).read().strip()
    p = [p for p in glob.glob(os.path.join(run, 'home/sessions/*/*/session.v4.jsonl.zstd')) if sid in p][0]
    out = subprocess.run(['zstd', '-dc', p], capture_output=True).stdout.decode('utf8', 'replace')
    cs = []
    for l in out.splitlines():
        if '"assistant/message"' not in l: continue
        d = json.loads(l)['data']
        if (d.get('turn') or 0) > UPTO: continue
        u = d.get('usage') or {}; c = (u.get('inputTokens') or 0) + (u.get('cacheReadTokens') or 0)
        if c: cs.append(c)
    print(f'{os.path.basename(run):22} T1-{UPTO}: {len(cs)} req, mean {sum(cs)/max(1,len(cs))/1000:.0f}K, peak {max(cs or [0])/1000:.0f}K')
