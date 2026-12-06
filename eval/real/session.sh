#!/usr/bin/env bash
# Drive one multi-turn scenario through a real DSH with the plugin, recording every request.
#
#   session.sh <run-dir> <turn text>...        (a turn "@sleep N" pauses N seconds instead)
#
# Env: DSH_ROOT (default ../../../deepseek-harness), PATCH (plugin patch; default ../../cordis.patch.yml;
# "none" runs without the plugin), EXTRA_PATCH (an overlay, e.g. a config override), PORT (proxy port,
# default random), FIXTURE (report count for the workspace; 0 = none), DSH_HOME (default <run-dir>/home),
# SESSION (continue this session id instead of starting a new one).
# Writes <run-dir>/wire/ (requests, see scripts/wire-proxy.mjs), <run-dir>/turns/N.jsonl, <run-dir>/session-id.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$(cd "$HERE/../.." && pwd)"
DSH_ROOT="${DSH_ROOT:-$(cd "$PLUGIN/../deepseek-harness" && pwd)}"
RUN="$1"; shift
mkdir -p "$RUN/turns" "$RUN/ws"; RUN="$(cd "$RUN" && pwd)"
set -a; . "$PLUGIN/.env"; set +a
export DSH_HOME="${DSH_HOME:-$RUN/home}"
mkdir -p "$DSH_HOME"
PORT="${PORT:-$((20000 + RANDOM % 20000))}"
FIXTURE="${FIXTURE:-6}"
[ "$FIXTURE" != 0 ] && [ ! -d "$RUN/ws/reports" ] && node "$HERE/fixture.mjs" "$RUN/ws" "$FIXTURE" >/dev/null
node "$PLUGIN/scripts/wire-proxy.mjs" "$RUN/wire" "$PORT" 2>"$RUN/proxy.log" &
PROXY=$!
trap 'kill $PROXY 2>/dev/null' EXIT
for _ in $(seq 50); do grep -q wire-proxy "$RUN/proxy.log" 2>/dev/null && break; sleep 0.1; done
export DEEPSEEK_BASE_URL="http://127.0.0.1:$PORT/anthropic"
export TSX_TSCONFIG_PATH="$DSH_ROOT/tsconfig.json"
PATCHES=()
PATCH="${PATCH:-$PLUGIN/cordis.patch.yml}"
[ "$PATCH" != none ] && PATCHES+=(--patch "$PATCH")
[ -n "${EXTRA_PATCH:-}" ] && PATCHES+=(--patch "$EXTRA_PATCH")
SESSION="${SESSION:-$(cat "$RUN/session-id" 2>/dev/null || true)}"
n=$(ls "$RUN/turns" | grep -c "jsonl$" || true)
cd "$RUN/ws"
for turn in "$@"; do
  if [[ "$turn" == @sleep* ]]; then sleep "${turn#@sleep }"; continue; fi
  n=$((n + 1))
  args=(headless "${PATCHES[@]}" --json)
  [ -n "$SESSION" ] && args+=(--session-id "$SESSION")
  echo "== turn $n: ${turn:0:100}" >&2
  node --import "$DSH_ROOT/node_modules/tsx/dist/esm/index.mjs" "$DSH_ROOT/apps/cli/src/bin.ts" \
    "${args[@]}" "$turn" > "$RUN/turns/$n.jsonl" 2> "$RUN/turns/$n.err" || echo "turn $n exited $?" >&2
  if [ -z "$SESSION" ]; then
    SESSION=$(head -1 "$RUN/turns/$n.jsonl" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).sessionId??"")}catch{console.log("")}})')
    echo "$SESSION" > "$RUN/session-id"
  fi
  grep '"type":"final"' "$RUN/turns/$n.jsonl" | cut -c1-400 >&2 || tail -3 "$RUN/turns/$n.err" >&2
done
sleep 1
