#!/usr/bin/env bash
# Wrapper kept for compatibility: delegates to scripts/typecheck.mjs (strict exit codes).
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/typecheck.mjs" "$@"
