#!/usr/bin/env bash
# Run one eval v2 session: tickets FROM..TO of Stockroom, one ticket per turn, in a single DSH session.
#
#   ARM=base|base400|plug [PLUGIN_DIR=<plugin build>] [PROVIDER=ocgo] eval/v2/run.sh <run-name> [TO] [FROM]
#
# The workspace is a copy of the seed (or, with FROM > 1, of the reference state after ticket FROM-1)
# in an isolated directory under /private/tmp/dshws, so the agent cannot find this repository or the
# hidden tests. A snapshot is kept after every ticket; score each with score-run.sh afterwards.
set -euo pipefail
NAME="$1"; TO="${2:-15}"; FROM="${3:-1}"
V="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$V/../.." && pwd)"
RUN="$ROOT/eval/results/runs/$NAME"
[ -e "$RUN" ] && { echo "run $NAME exists" >&2; exit 1; }
mkdir -p "$RUN" /private/tmp/dshws
ISO="$(mktemp -d /private/tmp/dshws/XXXXXXXX)"
mkdir "$ISO/ws"
cp -R "$V/seed/." "$ISO/ws/"
# Reference state before FROM: apply the reference overlays of tickets 1..FROM-1.
for ((k = 1; k < FROM; k++)); do
  d="$V/tickets/$(printf %02d "$k")"
  [ -d "$d/ref" ] && cp -R "$d/ref/." "$ISO/ws/"
  [ -f "$d/ref.deleted" ] && (cd "$ISO/ws" && xargs rm -f < "$d/ref.deleted")
done
(cd "$ISO/ws" && git init -q && git add -A && git -c user.name=dev -c user.email=dev@example.com commit -qm "current state")
ln -s "$ISO/ws" "$RUN/ws"

ARM="${ARM:-base}"
case "$ARM" in
  base) export PATCH=none ;;
  base400) export PATCH=none EXTRA_PATCH="$ROOT/eval/real/overlays/base-c40.yml" ;;
  plug*) : ;;  # PLUGIN_DIR picks the plugin build (default: this checkout)
  *) echo "unknown ARM $ARM" >&2; exit 1 ;;
esac
export FIXTURE=0 SNAPSHOT=1 PROVIDER="${PROVIDER:-ocgo}"
export WIRE_NO_BODIES=1 WIRE_RETRY_429=8 WIRE_RETRY_NET=6 WIRE_RETRY_STREAM=4
echo "arm=$ARM provider=$PROVIDER plugin=${PLUGIN_DIR:-checkout} tickets=$FROM-$TO start=$(date)" > "$RUN/arm.txt"

turns=()
for ((k = FROM; k <= TO; k++)); do turns+=("$(cat "$V/tickets/$(printf %02d "$k")/prompt.md")"); done
"$ROOT/eval/real/sdk-session.sh" "$RUN" "${turns[@]}"
echo "exit $? $(date)" >> "$RUN/arm.txt"
