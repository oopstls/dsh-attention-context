#!/usr/bin/env bash
# Run quality.sh scenarios for the no-plugin arm ("base", PATCH=none) and the plugin arm ("plug") with
# bounded parallelism. Run directories are <out-dir>/<task>-<arm>-<rep>; finished ones are skipped.
#
#   batch.sh <out-dir> <plugin-dir> <parallel> <scenario>... (scenarios as quality.sh takes them: X:spec, M1, ...)
# Env: ARMS (default "base plug"), REPS (default 2), PAUSE (seconds between turns, default 20).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$1"; PLUGIN="$(cd "$2" && pwd)"; PAR="$3"; shift 3
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
jobs=()
for scen in "$@"; do
  task="${scen#X:}"; task="$(echo "$task" | tr 'A-Z' 'a-z')"
  for arm in ${ARMS:-base plug}; do
    for rep in $(seq 1 "${REPS:-2}"); do jobs+=("$scen $arm $OUT/$task-$arm-$rep"); done
  done
done
printf '%s\n' "${jobs[@]}" | xargs -P "$PAR" -L 1 bash -c '
  scen="$0"; arm="$1"; dir="$2"
  [ -f "$dir/score.json" ] && exit 0
  if [ "$arm" = base ]; then export PATCH=none; else unset PATCH; fi
  PAUSE="${PAUSE:-20}" bash "'"$HERE"'/quality.sh" "'"$PLUGIN"'" "$scen" "$dir" >> "$dir.log" 2>&1 || { echo "FAILED $dir"; exit 0; }
  node "'"$HERE"'/score.mjs" "$dir" --json > "$dir/score.json" 2>> "$dir.log" || echo "SCORE FAILED $dir"
  echo "done $dir"
'
