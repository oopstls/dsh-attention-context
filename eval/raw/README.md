# Raw evaluation data

- `model-in-loop-sonnet-prev-revision.tgz`: the earlier model-in-the-loop runs (Claude Sonnet via a file bridge) on the previous, lock-based revision: per-request logs and session directories of both arms. Summarized in `../results/model-in-loop.json` and in EVALUATION.md.
- `simulation-raw.tgz`: simulation and sweep outputs as they came off the runs (JSON / JSONL / logs), including `v1/` = the first sweep round with the fixed 12-step payback horizon. The cleaned copies used in EVALUATION.md are in `../results/`.

The per-session JSONL logs of the simulation (about 400 MB) were not kept; rerun `npm run simulate` to regenerate them.
