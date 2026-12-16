#!/usr/bin/env bash
# Commit the reference work tree and copy the files this ticket changed into tickets/<NN>/ref/.
#   export-ref.sh <work-dir> <NN> "<message>"
set -e
W="$1"; N="$2"; V="$(cd "$(dirname "$0")" && pwd)"
cd "$W"; git add -A; git commit -qm "ticket $N: $3"
rm -rf "$V/tickets/$N/ref"; mkdir -p "$V/tickets/$N/ref"
git diff --name-only --diff-filter=AM HEAD~1 HEAD | while read -r f; do mkdir -p "$V/tickets/$N/ref/$(dirname "$f")"; cp "$f" "$V/tickets/$N/ref/$f"; done
git diff --name-only --diff-filter=D HEAD~1 HEAD > "$V/tickets/$N/ref.deleted"
[ -s "$V/tickets/$N/ref.deleted" ] || rm "$V/tickets/$N/ref.deleted"
ls -R "$V/tickets/$N/ref" | head -20
