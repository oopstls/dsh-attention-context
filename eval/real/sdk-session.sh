#!/usr/bin/env bash
# Wrapper: run sdk-session.mjs under the DSH checkout's TypeScript loader. Same arguments.
HERE="$(cd "$(dirname "$0")" && pwd)"
DSH_ROOT="${DSH_ROOT:-$(cd "$HERE/../../../deepseek-harness" && pwd)}"
export TSX_TSCONFIG_PATH="$DSH_ROOT/tsconfig.json"
exec node --import "$DSH_ROOT/node_modules/tsx/dist/esm/index.mjs" "$HERE/sdk-session.mjs" "$@"
