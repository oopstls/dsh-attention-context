"""Looks at files (bash cat/sed/grep/... or read) classified by the file's previous appearance in the session
(any turn): a write/edit/look the model can still see, one the plugin has folded, or none (first look).
The base arm has no folds; its 'visible' covers everything until a host compaction.
  python3 refold2.py <run-dir>..."""
import glob, json, os, re, subprocess, sys
LOOK = ('cat', 'sed', 'head', 'tail', 'grep', 'rg', 'awk', 'nl', 'wc', 'ls', 'find', 'git')
FILE = r'[\w./-]+\.(?:js|mjs|ts|json|md|html|css|log|txt)\b'
for run in sys.argv[1:]:
    sid = open(os.path.join(run, 'session-id')).read().strip()
    p = [p for p in glob.glob(os.path.join(run, 'home/sessions/*/*/session.v4.jsonl.zstd')) if sid in p][0]
    events = [json.loads(l) for l in subprocess.run(['zstd', '-dc', p], capture_output=True).stdout.decode('utf8', 'replace').splitlines() if l.startswith('{')]
    rseq = {}
    for e in events:
        if e.get('type') == 'tool/result':
            m = (e.get('data') or {}).get('message') or {}
            rseq[m.get('toolCallId') or (m.get('source') or {}).get('callId')] = e['seq']
    hidden, last = set(), {}
    n = {'first': 0, 'visible': 0, 'folded': 0}; compactions = 0
    for e in events:
        t, d = e.get('type'), e.get('data') or {}
        if t == 'plugin:attention-context/folded': hidden.update(d.get('shadowedSeqs') or []); continue
        if t == 'compaction/summary': compactions += 1; last = {f: None for f in last}; continue  # all earlier detail summarized away
        if t != 'tool/call': continue
        try: a = json.loads(d.get('arguments') or '{}')
        except ValueError: a = {}
        name = d.get('name'); here = (e['seq'], rseq.get(d.get('callId'))); looks = set()
        if name == 'bash':
            cmd = re.sub(r'^(cd\s+\S+\s*(&&|;)\s*)+', '', (a.get('command') or '').strip())
            if (cmd.split() or [''])[0] in LOOK: looks = {f.lstrip('./') for f in re.findall(FILE, cmd)}
        elif name == 'read' and (a.get('file_path') or a.get('path')): looks = {(a.get('file_path') or a.get('path')).lstrip('./')}
        elif name in ('edit', 'write') and (a.get('file_path') or a.get('path')):
            last[(a.get('file_path') or a.get('path')).lstrip('./')] = here; continue
        for f in looks:
            if f not in last: n['first'] += 1
            elif last[f] is None or last[f][0] in hidden or (last[f][1] is not None and last[f][1] in hidden): n['folded'] += 1
            else: n['visible'] += 1
            last[f] = here
    tot = sum(n.values())
    print(f"{os.path.basename(run):18} file-looks {tot:5} | first {n['first']:4} | prev still visible {n['visible']:4} | prev folded/compacted {n['folded']:4} ({n['folded'] / max(tot, 1):.0%}) | compactions {compactions}")
