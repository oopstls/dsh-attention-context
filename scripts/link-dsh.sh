#!/usr/bin/env bash
# Connect this plugin directory to a deepseek-harness checkout:
#
#   bash scripts/link-dsh.sh [path-to-deepseek-harness]
#
# The plugin is source-only and imports the harness packages by name, so it needs to resolve them
# from that checkout. This links ./node_modules to the checkout's node_modules (run `pnpm install`
# there first) and prints the command that loads the plugin. Nothing in the checkout is changed.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${1:-${DSH_ROOT:-}}"
if [ -z "$ROOT" ]; then
  for candidate in "$HERE/../deepseek-harness" "$HERE/../dsh"; do
    if [ -f "$candidate/tsconfig.base.json" ]; then ROOT="$candidate"; break; fi
  done
fi
if [ -z "$ROOT" ] || [ ! -f "$ROOT/tsconfig.base.json" ]; then
  echo "deepseek-harness checkout not found; pass its path: bash scripts/link-dsh.sh /path/to/deepseek-harness" >&2
  exit 1
fi
ROOT="$(cd "$ROOT" && pwd)"
if [ ! -d "$ROOT/node_modules" ]; then
  echo "$ROOT has no node_modules; run 'pnpm install' there first" >&2
  exit 1
fi
# A relative link survives the directory pair being moved or mounted elsewhere.
TARGET="$(python3 -c 'import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))' "$ROOT/node_modules" "$HERE" 2>/dev/null || echo "$ROOT/node_modules")"
ln -sfn "$TARGET" "$HERE/node_modules"
echo "linked $HERE/node_modules -> $TARGET"
echo
echo "Run the tests:      DSH_ROOT=$ROOT npm test"
echo "Load the plugin:    cd $ROOT && pnpm dsh web --patch $HERE/cordis.patch.yml"
