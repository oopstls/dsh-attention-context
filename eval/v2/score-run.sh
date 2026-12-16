#!/usr/bin/env bash
# Score every snapshot of an eval v2 run and print one line per ticket checkpoint, then the cost.
#   eval/v2/score-run.sh <run-name>
# Snapshot n of a run that started at ticket FROM is the state after ticket FROM+n-1.
set -euo pipefail
V="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$V/../.." && pwd)"
RUN="$ROOT/eval/results/runs/$1"
FROM="$(sed -n 's/.*tickets=\([0-9]*\)-.*/\1/p' "$RUN/arm.txt")"
: > "$RUN/scores.jsonl"
for snap in $(ls "$RUN/snapshots" | sort -n); do
  k=$((FROM + snap - 1))
  node "$V/score.mjs" "$RUN/snapshots/$snap" "$k" | python3 -c "
import json, sys
s = json.load(sys.stdin)
print(json.dumps(s), file=open('$RUN/scores.jsonl', 'a'))
failed = '; '.join(f'{t}:{len(v[\"failed\"])}' for t, v in sorted(s['byTicket'].items()) if v['failed'])
print(f\"after t{s['k']:02d}: {s['pass']}/{s['total']}  context-dependent {s['contextDep']['pass']}/{s['contextDep']['total']}  failing {failed or '-'}\")"
done
python3 "$ROOT/eval/real/runcost.py" "$RUN"
