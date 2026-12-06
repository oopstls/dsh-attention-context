#!/usr/bin/env bash
# Model-in-the-loop comparison against the DeepSeek API:
#
#   bash eval/run-deepseek.sh [model] [task] [out-dir]
#
# The key is read from DEEPSEEK_API_KEY or from .env in the plugin directory; the deepseek-harness
# checkout from DSH_ROOT or ../deepseek-harness. Runs the four-turn session (or another task) with
# and without the plugin, with a warm cache and with the plugin told the user was away for two hours
# before every turn, then prints tokens as DeepSeek reported them and their price for every model in
# eval/prices.json. Needs node 24+, python3 and git. Uses a few hundred thousand tokens.
# RATIOS="10 50" runs the plugin arm once per payback ratio (cacheMissRatio) instead of with the
# provider-table default; PARALLEL=1 runs all episodes at once.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$HERE/../.env" ]; then set -a; . "$HERE/../.env"; set +a; fi
MODEL="${1:-${DEEPSEEK_MODEL:-deepseek-chat}}"
TASK="${2:-session}"
OUT="${3:-/tmp/attention-context-eval-$(date +%H%M%S)}"
: "${DEEPSEEK_API_KEY:?set DEEPSEEK_API_KEY or put it in .env}"
export DEEPSEEK_API_KEY
mkdir -p "$OUT"
ARMS=(baseline)
if [ -n "${RATIOS:-}" ]; then for r in $RATIOS; do ARMS+=("blocks-r$r"); done; else ARMS+=(blocks); fi
run_one() {
  local arm="$1" cache="$2" config=()
  case "$arm" in blocks-r*) config=(--blocks-config "{\"cacheMissRatio\":${arm#blocks-r}}") ;; esac
  echo "== $arm, $cache cache =="
  node --no-warnings --import "$HERE/loader/register.mjs" "$HERE/episode.ts" \
    --task "$TASK" --arm "${arm%%-*}" --dir "$OUT/$cache-$arm" --max 80 \
    --deepseek-model "$MODEL" --cold-turns "$([ "$cache" = cold ] && echo true || echo false)" \
    ${config[@]+"${config[@]}"} ${MEMORY_HISTORY:+--memory-history true} > "$OUT/$cache-$arm.log" 2>&1 \
    || { echo "run failed; see $OUT/$cache-$arm.log"; tail -5 "$OUT/$cache-$arm.log"; }
}
DIRS=()
for arm in "${ARMS[@]}"; do
  for cache in warm cold; do
    DIRS+=("$OUT/$cache-$arm")
    if [ -n "${PARALLEL:-}" ]; then run_one "$arm" "$cache" & else run_one "$arm" "$cache"; fi
  done
done
wait
node "$HERE/compare.mjs" "${DIRS[@]}" | tee "$OUT/comparison.md"
echo "results in $OUT"
