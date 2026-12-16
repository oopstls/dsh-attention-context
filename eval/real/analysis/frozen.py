"""Blocks the plugin left unfolded for good, per run: objected folds (tidy proposed fold, harvest kept it
unfolded) vs the tidy model's own 'unfolded' choices, with a token estimate (steps x the run's average
tokens per folded step). UPTO=<turn> limits to events up to the end of that turn.
  python3 frozen.py <run-dir>..."""
import glob, json, os, subprocess, sys
UPTO = int(os.environ.get('UPTO', '999'))
for run in sys.argv[1:]:
    sid = open(os.path.join(run, 'session-id')).read().strip()
    p = [p for p in glob.glob(os.path.join(run, 'home/sessions/*/*/session.v4.jsonl.zstd')) if sid in p][0]
    out = subprocess.run(['zstd', '-dc', p], capture_output=True).stdout.decode('utf8', 'replace')
    proposed_fold, blocks, folded_tok, folded_steps, turn = set(), {}, 0, 0, 0
    for l in out.splitlines():
        if '"turn/end"' in l:
            turn = json.loads(l)['data'].get('turn', turn)
            if turn >= UPTO: break
            continue
        if '"plugin:attention-context/' not in l: continue
        d = json.loads(l); t = d['type'].split('/')[-1]; x = d['data']
        if t == 'tidy-result':
            for pr in x.get('proposals') or []:
                if pr.get('decision') == 'fold': proposed_fold.add((pr['from'], pr['to']))
        elif t == 'block':
            blocks[x['blockId']] = x
        elif t == 'folded' and x.get('trigger') == 'tidy':
            b = blocks.get(x['blockId'])
            if b: folded_tok += x.get('shadowedTokens', 0); folded_steps += b['to'] - b['from'] + 1
    per = folded_tok / folded_steps if folded_steps else 0
    obj = [b for b in blocks.values() if b.get('decision') == 'unfolded' and (b['from'], b['to']) in proposed_fold]
    own = [b for b in blocks.values() if b.get('decision') == 'unfolded' and (b['from'], b['to']) not in proposed_fold]
    st = lambda bs: sum(b['to'] - b['from'] + 1 for b in bs)
    print(f"{os.path.basename(run):22} T{turn:<3} folded {len([b for b in blocks.values() if b.get('decision') == 'fold'])} | "
          f"objected {len(obj)} blk {st(obj)} steps ~{st(obj) * per / 1000:.0f}K | model-unfolded {len(own)} blk {st(own)} steps ~{st(own) * per / 1000:.0f}K | {per:.0f} tok/step")
