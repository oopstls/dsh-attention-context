#!/usr/bin/env bash
# Run several arms of one task against the DeepSeek API in parallel:
#
#   bash eval/run-arms.sh <task> <out-dir> <arm-spec>...
#
# An arm spec is NAME[:cold]=CONFIG: NAME "base..." runs without the plugin; any other name runs the
# plugin with CONFIG (JSON, may be {}) as its configuration. ":cold" tells the plugin the user was away
# for two hours before every later turn (its directories get a "c" suffix). REPS=n runs every arm n times (dirs NAME-1..n);
# NAME@VARIANT loads the plugin from $VARIANTS/VARIANT/src (a patched copy, see eval/variant.py).
# MODEL (default deepseek-flash) and MAX (requests per episode, default 400) apply to all.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$HERE/../.env" ]; then set -a; . "$HERE/../.env"; set +a; fi
: "${DEEPSEEK_API_KEY:?set DEEPSEEK_API_KEY or put it in .env}"
export DEEPSEEK_API_KEY
TASK="$1"; OUT="$2"; shift 2
VARIANTS="${VARIANTS:-/Users/tls/project/learn_dsh/.dsh-test/variants}"
MODEL="${MODEL:-deepseek-flash}"; MAX="${MAX:-400}"; REPS="${REPS:-1}"
mkdir -p "$OUT"
for spec in "$@"; do
  head="${spec%%=*}"; config="${spec#*=}"; [ "$head" = "$spec" ] && config='{}'
  name="${head%%:*}"; cold=false; [ "$head" != "$name" ] && cold=true
  arm=blocks; case "$name" in base*) arm=baseline ;; esac
  entry=""; if [[ "$name" == *@* ]]; then entry="$VARIANTS/${name#*@}/src/index.ts"; [ -f "$entry" ] || { echo "no variant $entry"; exit 1; }; fi
  [ "$cold" = true ] && name="${name%%@*}c${name#"${name%%@*}"}"
  for rep in $(seq 1 "$REPS"); do
    dir="$OUT/$name-$rep"
    [ -f "$dir/result.json" ] && continue
    rm -rf "$dir"; mkdir -p "$dir"
    echo "$spec" > "$dir/spec.txt"
    CONTEXT_BLOCKS_ENTRY="$entry" node --no-warnings --import "$HERE/loader/register.mjs" "$HERE/episode.ts" \
      --task "$TASK" --arm "$arm" --dir "$dir" --max "$MAX" --deepseek-model "$MODEL" --cold-turns "$cold" \
      --blocks-config "$config" > "$dir.log" 2>&1 || echo "$dir failed; see $dir.log" &
  done
done
wait
echo "done: $OUT"
