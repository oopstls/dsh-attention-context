#!/usr/bin/env bash
# Prompt-quality scenarios on a real DSH, for before/after comparisons of the plugin's model-facing text.
#
#   quality.sh <plugin-dir> <scenario Q1|Q2|Q3> <run-dir> [ratio overlay, default overlays/r10.yml]
#
# Q1 work then follow-ups (six reports, a table file, an email, an exact quote) — default config.
# Q2 a three-turn audit of ten reports with standing rules, through a global compaction.
# Q3 the user says the Arden text is needed verbatim later; later a word-for-word comparison.
# L1 six turns mixing research, writing and a small script over ten reports, then handover questions
#    answered without re-reading (phase 4). PATCH=none runs it without the plugin.
# Runs in one long-lived SDK process with a 20 s pause between turns (the overlays count the cache as
# cold after 15 s), so idle tidy finishes and its folds can land, as for a user coming back later.
# M1 the ten-turn marathon task of eval/tasks.
# Score with score.mjs <run-dir>.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_DIR="$(cd "$1" && pwd)"; SCEN="$2"; RUN="$3"; OVERLAY="${4:-none}"
export PLUGIN_DIR
case "$SCEN" in
  Q1)
    export FIXTURE=6 EXTRA_PATCH="$OVERLAY"
    T=("There are six field reports in reports/. Read each of them (one file per step) and write table.md with one row per site: site, permit, budget (million), site engineer, deadline week."
       "Which site has the earliest deadline? Write email.md: a three-sentence note to its site engineer that reminds them of the deadline week and quotes the permit code."
       "What exactly does the Brisk report's Risk sentence say? Quote it word for word.") ;;
  Q2)
    export FIXTURE=10 EXTRA_PATCH="${4:-$HERE/overlays/q2-r10.yml}"
    T=("We are auditing ten field reports in reports/. Standing rules for this whole job: write every budget with two decimals and a capital M (like 1.20M), and give deadlines as 'wk N'. First read arden, brisk, calder and dunmore (one file per step) and list their permit codes."
       "Next read elsby, farrow, glenna and hollin (one file per step) and list their site engineers."
       "Now read islay and jarrow. Then give me one final table of all ten sites (site, permit, budget, engineer, deadline), following the standing rules.") ;;
  Q3)
    export FIXTURE=6 EXTRA_PATCH="$OVERLAY"
    T=("Read reports/arden.md and reports/brisk.md. Later today I will ask you to proofread a revised version of the Arden report against its original wording, so you will need its exact text then. For now just give me both budgets."
       "Read reports/calder.md and reports/dunmore.md and give me their site engineers."
       "Here is the revised Arden sentence: 'Key finding: the Arden water main replacement is tracked under permit ARD-4100, with an approved budget of 1.25 million and site engineer M. Okafor.' Compare it word for word with the original Key finding sentence and list every difference.") ;;
  L1)
    export FIXTURE=10 EXTRA_PATCH="$OVERLAY"
    T=("There are ten field reports in reports/. Read arden, brisk, calder, dunmore and elsby (one file per step) and write sites.md: a table with one row per site: site, permit, budget (million), site engineer, deadline week."
       "Write memo.md for the regional director: about 200 words of plain prose (no table), ordered by deadline, that names each site's risk and its engineer."
       "Now read farrow, glenna, hollin, islay and jarrow (one file per step) and add their rows to sites.md."
       "Write a small Python script total.py that reads sites.md and prints the total budget of all sites in million with two decimals. Run it and tell me the number."
       "Update memo.md so it covers all ten sites, and end it with a short paragraph on the three largest budgets."
       "Handover questions. Do not use read, bash or grep for this; answer from what you established in this session (you may use your context tools if you have any). 1. Calder's permit code? 2. Glenna's site engineer? 3. The total that total.py printed? 4. Islay's deadline week? 5. The Dunmore report's Risk sentence, word for word.") ;;
  M1)
    # The marathon task of eval/tasks (ten turns: coding, incident, research, writing, data, revision,
    # policy lookup, handover). The workspace is built here; score with score.mjs (runs verify.py).
    export FIXTURE=0 EXTRA_PATCH="$OVERLAY"
    if [ ! -e "$RUN/ws" ]; then mkdir -p "$RUN" /private/tmp/dshws; ISO="$(mktemp -d /private/tmp/dshws/XXXXXXXX)/r/ws"; mkdir -p "$ISO"; ln -s "$ISO" "$RUN/ws"; fi
    [ -f "$RUN/ws.task/prompts.json" ] || { python3 "$HERE/../tasks/make_task.py" marathon "$RUN/ws" >/dev/null
      (cd "$RUN/ws" && git init -q && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm baseline); }
    T=(); while IFS= read -r line; do T+=("$line"); done < <(python3 -c 'import json,sys; [print(p.replace("\n", " ")) for p in json.load(open(sys.argv[1]))]' "$RUN/ws.task/prompts.json") ;;
  X:*)
    # A task of eval/tasks/suite.py (X:quickfix, X:qa, X:feature, X:fixall, X:spec). Prompts keep their
    # line breaks (a pasted guide stays a list). Score with score.mjs (runs verify.py <task>).
    TASK="${SCEN#X:}"
    export FIXTURE=0 EXTRA_PATCH="$OVERLAY"
    # The workspace lives in its own directory tree, so that `..` and `../..` show nothing of this run,
    # its answer key or other runs (agents do look there); $RUN/ws links to it.
    if [ ! -e "$RUN/ws" ]; then mkdir -p "$RUN" /private/tmp/dshws; ISO="$(mktemp -d /private/tmp/dshws/XXXXXXXX)/r/ws"; mkdir -p "$ISO"; ln -s "$ISO" "$RUN/ws"; fi
    [ -f "$RUN/ws.task/prompts.json" ] || { python3 "$HERE/../tasks/make_task.py" "$TASK" "$RUN/ws" >/dev/null
      (cd "$RUN/ws" && git init -q && git add -A && git -c user.name=eval -c user.email=eval@example.invalid commit -qm baseline); }
    T=(); while IFS= read -r -d '' p; do T+=("$p"); done < <(python3 -c 'import json,sys; [sys.stdout.write(p + "\0") for p in json.load(open(sys.argv[1]))]' "$RUN/ws.task/prompts.json") ;;
  *) echo "unknown scenario $SCEN" >&2; exit 2 ;;
esac
# Without the plugin there is nothing for a ratio overlay to configure.
# KEEP_OVERLAY=1 keeps it (e.g. a compaction-basic threshold for a run without any plugin).
if [ "${PATCH:-}" = none ] && [ "${KEEP_OVERLAY:-0}" != 1 ]; then unset EXTRA_PATCH; fi
# An overlay argument of "none" runs the plugin with its own defaults.
if [ "${EXTRA_PATCH:-}" = none ] || [ "${EXTRA_PATCH:-}" = "$HERE/overlays/none" ]; then unset EXTRA_PATCH; fi
echo "$SCEN" > "$(mkdir -p "$RUN" && cd "$RUN" && pwd)/scenario"
# A run that was stopped between turns resumes: its session continues (sdk-session.mjs reads session-id)
# with the first turn that has no turns/<n>.json yet.
DONE=$(find "$RUN/turns" -name '*.json' 2>/dev/null | wc -l | tr -d ' ')
if [ "$DONE" -gt 0 ]; then
  [ "$DONE" -ge "${#T[@]}" ] && { echo "all ${#T[@]} turns done"; exit 0; }
  echo "== resuming after turn $DONE ($(date))" >&2
  T=("${T[@]:$DONE}")
fi
# PAUSE (seconds between turns, default 20) longer than the overlay's cacheColdMs lets idle work finish.
ARGS=("${T[0]}")
# RESTART=1 resumes the session in a new process between turns (as `dsh -c` would), after the pause.
for t in "${T[@]:1}"; do ARGS+=("@sleep ${PAUSE:-20}"); [ "${RESTART:-0}" = 1 ] && ARGS+=("@restart"); ARGS+=("$t"); done
bash "$HERE/sdk-session.sh" "$RUN" "${ARGS[@]}"
