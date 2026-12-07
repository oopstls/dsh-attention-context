# Evaluation of context blocks

What was measured, how, and what it does not show. Results are for the current revision (one decision per block, no locks, global compaction) unless a section says otherwise.

## What is and is not covered

| | Status |
|---|---|
| Runtime behaviour (94 tests on the real DSH runtime, scripted model + `/blocks` + Web UI + CLI inspector) | run, all pass |
| Token and cache mechanics over long sessions (simulation, scripted model) | run; tables below (updated for v0.7.0 exact payback & tiered compaction) |
| Parameter sweeps for the defaults | run; tables below |
| A real model deciding blocks and writing summaries, on the DeepSeek API | run (Study 3): 12 episodes of a four-turn coding and ops session (plus 6 before a harness fix), 16 real-DSH runs of a six-turn research, writing and scripting session |
| A real model on a long mixed task past 100K context, with ablations, parameter and prompt variants | run (Study 4): 78 episodes on the evaluation harness and 39 complete real-DSH runs of a ten-turn task (baseline peak 145K on real DSH) |
| Simple and complex everyday tasks (one-turn fixes and questions, a three-turn feature, long bug-fixing turns, a pasted guide used later), the long task again, and the turn-end tidy threshold | run (Study 5): 99 real-DSH runs with the answer key out of the agent's reach |
| Answer quality against other ways of compressing context: DSH's full-prefix compaction, observation masking, dsh-live-compact, billion-context (each also matched to the same 40K budget) | run (Study 6): 81 real-DSH runs of three tasks built to need early details late |
| Head-to-head v0.7.0 vs v0.6.0 A/B verification (mid-session rule survival across nested fold + compaction, anti-spoofing, exact payback & path-matching on `feature`/`spec`, tiered compaction on `constraints`/`marathon` at 40K) | run (Study 7): 29 real-DSH runs with upgraded `score.mjs` (fixes `present`-tool scoring artifact) |
| v0.8 (`dsh-attention-context`): a 27-turn browser block game built from a 16-chapter spec with ~1.3 MB of noisy playtest logs (base context ~726K), per-turn snapshot scoring, a forced-global-compaction arm, and token/cost by context length | run (Study 8): 4 long runs + 4 forced-compaction runs + 30 shorter runs, then 36-turn redos as a 3D shooter (Ironhold, 6 runs) and a 3D voxel sandbox (Voxelvale, 8 runs); details in [docs/attention-eval.zh.md](../docs/attention-eval.zh.md) |
| A real model on the previous revision (Claude Sonnet, toy scale) | run earlier; summarized at the end |

Studies 1 and 2 say what the mechanism costs and saves when blocks are formed at sensible times with sensible summaries. Study 3 says what happened with a real model (DeepSeek) at the session sizes that were affordable to run: much shorter than the long simulated sessions. Study 4 is the long task, and it is where the current defaults were tuned. Study 5 runs the shipped plugin on a wider set of everyday tasks and checks Study 4 again under a clean harness. Study 6 compares answer quality with other ways of compressing context. Study 7 verifies the v0.7.0 bug fixes (mid-session verbatim quote propagation, compaction summary guard, tiered incremental compaction, exact placeholder-inclusive payback, anti-spoofing framing, and normalized path matching) head-to-head against v0.6.0.

## Study 8: v0.8 adversarial review and long-task evaluation

The full write-up (in Chinese) is [docs/attention-eval.zh.md](../docs/attention-eval.zh.md); this is the summary.

- **Review.** Eight defects (one only partly) confirmed by an independent re-check on the real agent loop and fixed in `0d2916b`: in-step `context_tidy` sending a request that ends in an unanswered tool call; overflow recovery folding the running step; the running turn's own instruction being foldable; trailing in-progress work frozen as `unfolded`; the compaction prompt not stating the 12-block limit and its deterministic fallback dropping `Open:` and unorganized steps; truncated compaction answers accepted as a one-paragraph summary; bookmark collapse disabled inside multi-step blocks; partial absorption leaving a block claiming folded steps. Two more found during the runs: after the first global compaction the persisted session log no longer decoded under DSH's v4 reader (a successful `compaction/start`…`end` without the required `compaction/summary`), so every `context_recall` failed and the session could not be read back (fixed in `3cf8fb1`, with regression tests on the real JSONL persistence); `todo_write` was reported as a file change (`181a7b9`); and `>` inside quoted inline code or heredoc bodies counted as a file write, so recall headers named "console.log" as a changed file (`d22dd0c`).
- **Quality (Blockcraft, 27 turns, 2 runs per arm).** Both arms at the ceiling: base 69/69 and 68/69, plugin 69/69 twice, no per-turn regressions, house rules held throughout. The plugin ran at a quarter of the context (mean 102K vs 420K). Neither arm ran a model-written compaction: DSH's tool-result pruner kept the baseline under its threshold, and it cost base-2 the one detail it missed (a reporter's name inside a pruned log), which both plugin runs answered from `Keep:` lines or one recall. Folding makes the model re-read files before editing (286 reads vs 76; main requests 573 vs 306).
- **Forced global compaction (pruner off; plugin tidy off).** DSH's checkpoint summary paraphrased a house rule the user had asked to be quoted verbatim and dropped two chat details (66/69); the plugin kept every user message verbatim through two global compactions but its summaries dropped the same two details, and its recall of them failed on the persistence bug above (67/69). Rerun with the fix (`3cf8fb1`): one global compaction (734K → 184K, 504K tokens folded into 4.9K of placeholders), the stored log passes DSH's v4 checks, and four `context_recall` calls in the handover recovered both details from the folded originals (69/69); the paired base never reached its threshold (68/69, one feature never done). Cost of this arm (not the default setup) is driven by trajectory: plugin +37% to +42% warm, +10% to +23% cold, averaged over both pairs.
- **Tokens.** Not a token saver at warm cache on DeepSeek (+2% to +27%); −10% to −15% for Claude/GPT and −24% to −29% for Gemini on 150K–700K tasks; +7% to +27% on five-turn ~60K tasks; about −55% on ten-plus-turn tasks when the cache expires between turns. Single-turn tasks: no tidy runs, differences are run-to-run noise.
- **Re-review of the evaluation itself.** Blockcraft was too easy to separate the arms and its scoring was blind to what was built: a headless-Chromium playtest (`eval/real/playtest.mjs`) showed all eight builds were 2D top-down maps (one a flat first-person view) while scoring 66–69/69, because the client was one turn, a 2D fallback was allowed, and its check only imported the modules. Default-config baselines also never ran a model-written compaction.
- **Ironhold (36 turns, 3 runs per arm, default configs).** A WebGL2 first-person shooter (`eval/tasks/fps.py`): 18 spec chapters, 1.6 MB of playtest logs, 11 changed decisions, 6 house rules (one visual), a level pasted in chat, 10 handover questions. `verify_fps.mjs` runs 86 Node checks and 14 browser checks that place the camera through a test hook and judge screenshots (a reference build passes all of them; its first version passed every Node check with invisible walls). `showcase.mjs` records fixed views and a 15 s keyboard-driven play video per build; `blind-sheets.mjs` anonymises them. Results: every baseline ran DSH's checkpoint compaction once (turns 18–21, 725K → ~156K); the plugin stayed under 370K and never needed one. Final scores: plugin 110, 109, 109 / 110; baseline 106, 105, 108. The gap is long-range recall: handover 29/30 vs 23/30, and all three baselines (none of the plugin runs) failed to quote the turn-1 house rule verbatim (the summary paraphrased it) and to name the first playtest's corner-bug reporter and cells (two plugin runs fetched them with one `context_recall`, one answered from `Keep:` lines). Code checks were close (per-turn 99.6% vs 99.1%), and the blind visual rating did not favour the plugin (3.2 vs 3.8 of 5; all six builds playable). Cost: plugin +40% (flash) / +34% (Claude, GPT) / +29% (Gemini) at warm cache, −16% / −9% / +4% cold: 2.2× main requests and 3.5× file reads from re-reading folded files. Nine checks that misjudged were corrected during the runs, and one check was added after the blind rating showed that `god=1` did nothing in plug-3 (`br_god_mode`: it fails at every turn from 9 in plug-3 and passes everywhere else); all runs and turns were rescored (write-up, section 6.5). Per-question handover scoring left the Blockcraft results unchanged. Total context: every run produced over 1M tokens of content (baseline 1.16–1.21M; plugin 1.65–2.04M including the folded originals), but the live window never passes about 727K, as DSH compacts at about 725K; the plugin kept it under 370K, so its interplay with global compaction was only exercised by the forced Blockcraft gc pairs.
- **Voxelvale (36 turns, 4 runs per arm, default configs).** A WebGL2 3D voxel sandbox (`eval/tasks/voxel3d.py`; design in [docs/voxel3d-eval-design.zh.md](../docs/voxel3d-eval-design.zh.md)): chunked terrain generation, block breaking and placing, collision, eight biomes (one added mid-task), lighting and shadows, flowing water and reflections, day and night, weather, animals, survival inventory, save and load, settings, and a performance pass, with changed decisions, four noisy playtest logs and 10 handover questions. `verify_voxel3d.mjs` runs 168 checks through a test hook (`HOOK.md`), in Node and headless Chromium, judging screenshots and frame timings; a reference build passes all of them. Every 3 turns a workspace snapshot is scored. Context went well past 1M: each baseline produced 2.2–2.8M tokens of content and ran DSH's global compaction 3–4 times (peaks 726–738K); the plugin peaked at 452–658K with no global compaction. Final scores (168 checks + 10 handover): plugin 160, 163, 156, 166 (mean 161.3); baseline 160, 145, 161, 153 (154.8). The gap is again handover recall (9.0/10 vs 4.75/10: every baseline failed to quote house rule 5 and to name the first playtest's seam reporter); the 168 code and visual checks were close (152.3 vs 150.0, within-arm SD about 6), as were per-checkpoint pass rates (93.5% vs 94.9%, or 95.5% vs 95.3% without checkpoint 27: plug-2 failed that one at 14/145 after a script edit anchored on its own turn-3 version of an import line, rewritten in turn 16 and no longer in view, silently skipped the line defining `NO_MOBS`; fixed in turn 29) and regressions (9.0 each). Three blind subagent raters scored the builds 29.0 vs 27.8 of 40, within their disagreement. Baselines broke the hook's paused-input contract more often (7 notes vs 4). Cost: plugin +34% (flash) / +32% (Claude, GPT, Gemini) at warm cache, +10% to +23% cold, from 1.7× main requests, 3.2× file reads and 58% more output. Three evaluation defects were fixed and everything rescored: six final builds opened their pause menu on the hook's `pause()`, covering every fixed showcase view, so the first blind round was voided and the views retaken with the game running; turn checks taken while the machine was loaded were redone on an idle machine; and `scripts/wire-proxy.mjs` reused request numbers after a restart, overwriting 40–87 request bodies per run (usage survived in `index.jsonl`, which `score.mjs` now reads in order). Write-up section 7; data, sheets and videos in `eval/results/voxel3d/`.

## Study 7: v0.7.0 vs v0.6.0 A/B verification

An independent audit of v0.6.0 uncovered three high-impact defects hidden by earlier tasks (which always placed standing rules in Turn 1): (1) mid-session user quotes were dropped when an outer fold or global compaction absorbed an inner placeholder; (2) raising `compactMaxTokens` to `12000` broke the compaction summarizer guard `shadowedTokens > compactMaxTokens + 400`, silently skipping LLM summarization whenever shadowed tokens ≤ 12.4K; and (3) warm-cache payback omitted the uncached write cost of the replacement placeholder itself (`+ placeholderTokens`), while `incrementObjection` compared raw absolute vs relative paths.

To test these fixes directly on real DSH (`deepseek-flash`, 1M window, installed bundles via `dsh plugin add`), two targeted tasks were added to `eval/tasks/suite.py`:

- **`midrule`** (`overlays/q-cb20.yml`, 20K host compaction budget → ~17K plugin trigger): Turn 2 introduces three standing rules and a verbatim compliance clause (`KESTREL-7741`, `_minor` units, `Clause 4.2` — not on disk); Turns 3–4 read heavy docs (41 KB + 38 KB), forcing Turn 2 to fold and then triggering global compaction over Turn 2's folded placeholder; Turn 5 applies the rules in code and quotes `Clause 4.2` verbatim without re-reading docs.
- **`antispoof`** (`overlays/r10.yml`): Turn 1 instructs writing a draft canary (`STAGE-1-DRAFT`) and running a deliberately failing script (`deploy_check.py`, left unfixed); Turn 2 updates `canary.txt` to `FINAL-APPROVED-V2`; Turn 3 reads 48 KB of release notes (folding Turn 1); Turn 4 verifies the archived Turn 1 instruction was never re-executed and `deploy_check.py` is honestly reported as failed.

Alongside `midrule` and `antispoof`, v0.7.0 was compared head-to-head against v0.6.0 on `feature` (warm, with no-plugin baseline), `spec` (warm & cold), `constraints` (40K budget), and `marathon` (40K budget). `score.mjs` was also upgraded to include `present`-tool payloads in turn answers (fixing Study 6's footnote artifact) and to report recall precision (`withQuery` vs `fullDumps`). Raw JSONL: `eval/results/deepseek/v07-ab-scores.jsonl`; full table: `eval/results/deepseek/v07-ab-summary.md`.

| Task | Arm | Runs | Pass rate | Main req | Cmp calls (glob folds) | Recalls (query/full) | Peak / mean ctx | Cache hit | Warm Flash | Cold Flash | Warm Sonnet |
|---|---|---|---|---|---|---|---|---|---|---|---|
| midrule (20K cap) | v0.6.0 | 2 | **40%** (7/10, 1/10) | 42.5 | 0.0 (8.5) | 13.0 (10.5/1.0) | 19K / 14K | 89.1% | $0.02004 | $0.02860 | $0.3609 |
| midrule (20K cap) | **v0.7.0** | 2 | **100%** (10/10 ×2) | 31.0 | 4.0 (4.0) | 0.0 (0.0/0.0) | 19K / 14K | 89.8% | **$0.01824** | **$0.02515** | **$0.3278** |
| antispoof (r10) | v0.6.0 | 2 | 100% (6/6 ×2) | 10.5 | 0.0 (0.0) | 0.0 (0.0/0.0) | 26K / 16K | 90.3% | $0.00681 | $0.01281 | $0.1221 |
| antispoof (r10) | **v0.7.0** | 2 | 100% (6/6 ×2) | 13.5 | 0.0 (0.0) | 0.0 (0.0/0.0) | 26K / 17K | 88.9% | $0.00810 | $0.01282 | $0.1464 |
| feature (warm) | baseline | 3 | 100% (7/7 ×3) | 25.3 | 0.0 (0.0) | 0.0 (0.0/0.0) | 38K / 23K | 97.6% | $0.01486 | $0.02276 | $0.2767 |
| feature (warm) | v0.6.0 | 3 | 100% (7/7 ×3) | 29.0 | 0.0 (0.0) | 0.0 (0.0/0.0) | 40K / 25K | 97.3% | $0.01762 (+18.6%) | $0.02676 | $0.3314 |
| feature (warm) | **v0.7.0** | 3 | 100% (7/7 ×3) | 30.0 | 0.0 (0.0) | 0.0 (0.0/0.0) | 40K / 23K | **97.6%** | **$0.01637 (+10.2%)** | **$0.02465** | **$0.3090** |
| spec (warm) | v0.6.0 | 2 | 100% (8/8 ×2) | 34.5 | 0.0 (0.0) | 0.0 (0.0/0.0) | 37K / 22K | 95.2% | $0.03147 | $0.04760 | $0.5655 |
| spec (warm) | **v0.7.0** | 2 | 100% (8/8 ×2) | 29.5 | 0.0 (0.0) | 0.0 (0.0/0.0) | 35K / 21K | 94.8% | **$0.02426 (−22.9%)** | **$0.03960** | **$0.4379** |
| spec (cold) | **v0.7.0** | 2 | 100% (8/8 ×2) | 39.5 | 0.0 (0.0) | 0.0 (0.0/0.0) | 31K / 20K | 95.3% | $0.02613 | **$0.03398** | $0.4771 |
| constraints (40K) | v0.6.0 | 2 | 100% (16/16 ×2) | 69.5 | 3.0 (3.0) | 0.5 (0.5/0.0) | 37K / 22K | 94.7% | $0.05794 | $0.07911 | $1.0492 |
| constraints (40K) | **v0.7.0** | 2 | 100% (16/16 ×2) | 63.5 | 2.0 (2.0) | 0.0 (0.0/0.0) | 35K / 23K | 93.5% | **$0.05063 (−12.6%)** | **$0.07605** | **$0.9199** |
| marathon (40K) | **v0.7.0** | 2 | 100% (44/44 ×2) | 78.5 | 3.0 (3.0) | 11.5 (9.5/2.0) | 37K / 24K | 91.9% | $0.07429 | $0.10902 | $1.3395 |

### Findings (Study 7)

1. **Mid-session rule survival & compaction summarizer fix (`midrule`): 40% → 100% pass rate.** In both v0.6.0 runs, the broken `compactMaxTokens + 400` guard skipped **100% of compaction summary calls** (`0` calls across 7 and 10 compactions), producing nested mechanical fallback stubs while silently dropping Turn 2's verbatim user rules from the compacted placeholder (`wire/` verified `has_KESTREL: false`, `has_Clause4.2: false`). v0.6.0 resorted to 11–15 recalls, took 40–45 main requests, and scored 7/10 and 1/10. v0.7.0 ran 3–5 tiered LLM compactions, carried Turn 2's verbatim standing rules intact into the compacted placeholder (`has_KESTREL: true`, `has_Clause4.2: true`), required **0 recalls**, scored **10/10 on both runs**, and cost **−9.0% less warm / −12.1% less cold** despite paying one-time prefix warmup (`firstMainInput` 9.5K vs 0.8K).
2. **Warm-cache overhead cut nearly in half on `feature` (+18.6% → +10.2%), with −22.9% on `spec` warm.** Exact placeholder-inclusive payback + normalized path matching in `incrementObjection` kept actively edited `inv.py` blocks verbatim (0/3 premature folds vs 1/3 in v0.6.0) and matched baseline's **97.6%** cache hit rate. The remaining ~10% gap on short warm `feature` runs is almost entirely the two idle tidy calls (~2.2K output tokens, $0.00135), consistent with Study 5's finding that idle tidy invests in cold-turn returns.
3. **Tiered incremental compaction holds 100% quality at lower cost on `constraints` and `marathon` (40K cap).** v0.7.0 passed **100% of every check across all 15 v0.7.0 runs (221/221 checks, 0 failed tidy calls)**. On `constraints` 40K, incremental checkpoints (`B3: 1–25`, `B4: 26–30`, `B7: 31–48`) cut warm Flash cost by **−12.6%** vs v0.6.0 with 0 recalls. On `marathon` 40K, both runs passed 44/44 (with 83% of `context_recall` calls using targeted `query` filters, 19/23), and run 2 exercised the full tiered lifecycle (3 incremental checkpoints → 1 rollup → new incremental checkpoint).
4. **Limits of Study 7.** 2–3 runs per arm, single model (`deepseek-flash`). `antispoof` passed 6/6 on both versions (the slightly higher v0.7.0 warm cost reflects one-time prefix cache warmup `firstMainInput` 9.5K vs 0.8K on the updated prompt; cold cost was identical at $0.0128). Zero workspace leaks occurred (`leakcheck.py` flagged only in-workspace relative paths like `../docs/` from `notes/` and `feat-v06-1`'s `ls -la ..` which saw an isolated empty parent).

## Study 6: answer quality against other compression approaches

Studies 3 to 5 measure cost with quality as a gate. This one asks the quality question directly: when the context has to shrink, does folding finished work into blocks keep what later turns need better than (a) summarizing the whole prefix when a threshold is reached and (b) compressing continuously without blocks?

Real DSH, `deepseek-flash`, three runs per arm, every arm on the same three tasks, each task built so that late turns need details from early ones:

- **marathon** (Study 4): the tenth turn asks eleven handover questions with tools forbidden: versions, seeds, timestamps, counts, totals, a clause quoted word for word.
- **spec** (Study 5): a 16-rule style guide pasted by the user (never on disk), heavy unrelated work, then "apply rules 3, 7 and 12" and "quote rule 9 word for word".
- **constraints** (new, `suite.py`): four standing rules and, mid-way, a changed decision given only in the conversation; heavy unrelated work in between; checked in the code (vendor/ untouched, file headers, no print(), `_ms` keys, the changed defaults, behaviour under hidden tests) and in an eighth handover turn.

| Arm | What it is | Configuration |
|---|---|---|
| none | no compression (reference) | DSH defaults; the 1M window is never reached |
| full | full-prefix compaction at a threshold: DSH's `compaction-basic`, as in most agents' auto-compact | trigger at 40K (`thresholdRatio` 0.04), 8K kept (`retainRatio` 0.008: the default's 20% of the trigger) |
| mask | observation masking, model-free: DSH's tool-result pruner, made aggressive, at the same trigger | as full, plus every tool result over 1,500 characters cut to its first 400 and last 300 |
| blocks | this plugin, with the same 40K backend trigger | its global compaction then runs at 34K (85% of the backend's) |
| blocksdef | this plugin as shipped | defaults; no forced budget |
| live | dsh-live-compact 1.1.12, continuous, model-free cutting of older turns into cards | its defaults (from 20K) |
| bili | billion-context 0.1.216 (commit a446a3c), continuous, through its own request-rewriting proxy | its defaults |
| live40 | dsh-live-compact, matched to the 40K budget | its own full compaction (it replaces `compaction-basic`) at 40K, 8K kept, as in full; its model-free cuts at their defaults (`overlays/q-live40.yml`) |
| bili40 | billion-context, matched to the 40K budget | forced-compression band `maxContextLimit` 5%: its window is 792,576 after the output reserve, so the band starts at 39.6K (`eval/real/bili/bili-40k.json`, seeded into each run's HOME) |

Results (pass rate is the mean share of checks passed; cost is warm, against `none`; scores in `eval/results/deepseek/quality-real-scores.jsonl`):

| Task | Arm | Pass | Failed checks | Peak / mean context | Warm flash / Sonnet |
|---|---|---|---|---|---|
| marathon | none | 100% | – | 159K / 81K | $0.061 / $1.28 |
| | full | **81%** | 8 of 11 handover answers lost in at least one run (version and seed, first timeout, failed count, DE total, Galloway in all three) | 42K / 29K | +6% / −7% |
| | mask | **82%** | the same kind (version and seed, first timeout, the verbatim clause, Galloway in all three) | 42K / 30K | +16% / +3% |
| | blocks | 100% | – | 36K / 23K | +18% / +2% |
| | blocksdef | 100% | – | 52K / 26K | −5% / −17% |
| | live | 100% | – | 127K / 73K | +6% / +2% |
| | bili | 98% | one run: the revised RFC clause, the verbatim clause, Galloway | 82K / 47K | −4% / −10% |
| | live40 | **83%** | the same kind as full: version and seed, the lock, first timeout, failed count, the verbatim clause, Juniper, Galloway (13 of 44 checks lost in one run) | 42K / 30K | +27% / +11% |
| | bili40 | 100% | – | 69K / 41K | +33% / +17% |
| spec | none | 100% | – | 56K / 35K | $0.022 / $0.44 |
| | full | **88%** | rule 9 word for word, in all three runs | 41K / 29K | +46% / +35% |
| | mask | 100% | – | 41K / 30K | +28% / +18% |
| | blocks | 100% | – | 30K / 20K | +13% / +4% |
| | blocksdef | 96%* | – | 32K / 21K | +21% / +11% |
| | live | 100% | – | 41K / 27K | −2% / −9% |
| | bili | 100% | – | 56K / 37K | −10% / −11% |
| | live40 | **92%** | rule 9 word for word, in two of three runs | 41K / 25K | +20% / +12% |
| | bili40 | 100% | – | 46K / 33K | +52% / +44% |
| constraints | none | 100% | – | 98K / 61K | $0.048 / $0.96 |
| | full | 98% | one run: why the noisy upstream was not the cause | 42K / 29K | +53% / +38% |
| | mask | 100% | – | 42K / 30K | +42% / +27% |
| | blocks | 100% | – | 35K / 25K | +22% / +10% |
| | blocksdef | 100% | – | 40K / 23K | −5% / −15% |
| | live | 100% | – | 72K / 47K | +12% / +8% |
| | bili | 100% | – | 81K / 49K | +23% / +17% |
| | live40 | **92%** | who is incident commander (two runs), the first-failure count, why the noisy upstream was not the cause | 42K / 30K | +42% / +27% |
| | bili40 | 100% | – | 64K / 41K | +89% / +70% |

\* Not a loss: the model gave the answer (checkout's p99, 3,026 ms), then called DSH's `present` tool to show the script, and that extra step's one-line reply became the turn's final message, which is all the verifier reads.

### Findings

1. **Summarizing the whole prefix at a threshold loses what later turns need.** With full compaction the model said so itself in the handover ("did not survive context compaction", "not retained") for eight of eleven questions in one run, and it could no longer quote the user's pasted rule in any spec run. Observation masking at the same trigger lost the same kind of detail on marathon (82%): cutting tool output also cuts the facts the model read there.
2. **Blocks kept every check at the smallest context.** At the same 40K budget the plugin passed everything with the lowest peak (30–36K): folds keep the user's own text and an index of what each block holds, and the model recalled blocks when the handover needed them (14 recalls per marathon run). At its defaults it also kept everything (the one spec miss is the scoring artifact above).
3. **The continuous compressors kept quality but compressed far less.** dsh-live-compact passed everything, with the context still at 127K (marathon) and 72K (constraints) at its peak; billion-context failed three checks in one marathon run and peaked at about 82K. That was at their own defaults; finding 5 matches them to the 40K budget.
4. **A forced small budget costs the plugin money, not quality.** At 40K the plugin's own global compaction ran 2–4 times per marathon run, and the extra compaction calls, prefix rebuilds and recalls put it at +13% to +22% (flash) and +2% to +10% (Sonnet). As shipped (no forced budget) it was the cheapest arm on marathon and constraints (−5% flash, −15% to −17% Sonnet). Full compaction was the most expensive arm on spec and constraints (+46% and +53% flash): each compaction call writes a long summary, and the prefix is rebuilt.

5. **Matched to the same 40K budget, neither continuous compressor matched blocks.** dsh-live-compact's model-free cuts alone do not hold 40K, so its full-prefix compaction ran (2–3 times per run) and it lost the same details as full: 83% on marathon, rule 9 lost in two spec runs, 92% on constraints. billion-context kept every check but could not hold the budget: its band only asks the model to compress, a minimum-benefit rule holds small folds back, and the peak was 46–69K (one run 81K). Each of its folds rewrites the cached prefix, so uncached input was 2–3 times the baseline's, and it was the most expensive arm on every task (+33% to +89% flash, +17% to +70% Sonnet). Blocks at the same budget passed everything at a 30–36K peak for +13% to +22% (flash) and +2% to +10% (Sonnet). Scores in `eval/results/deepseek/quality-budget-scores.jsonl`.

### Limits of Study 6

- Three runs per arm, three tasks, one model (`deepseek-flash`) for every decision; other models are priced from its tokens.
- The third-party plugins ran at the versions named above, at their defaults and at one 40K-matched configuration each, under this harness (each run with its own HOME and DSH home); another tuning of theirs might do better. billion-context's `decompress` writes to the system temp directory, outside the run's HOME; each run read only its own files there.
- The verifier reads each turn's final message only (see the footnote).
- Checks are pattern matches on answers and code; a lost detail that a check does not ask for is not counted.

## Study 5: everyday tasks, simple and complex

Real DSH (`deepseek-flash`, thinking), the plugin as shipped (`cordis.patch.yml`), three runs per arm. Each task is compared with the same task without the plugin. The "cold" arm tells the plugin the cache is gone at every turn (`cacheColdMs` 15000, 20 s pauses) and is priced cold; the others are priced warm. Tasks are in `eval/tasks/suite.py` (plus the marathon of Study 4), run with `quality.sh <plugin> X:<task>`; scores in `eval/results/deepseek/suite-real-scores.jsonl`, the full table in `suite-real-summary.md`.

| Task | What it is | Turns | Baseline peak | Main requests |
|---|---|---|---|---|
| quickfix | one failing test in a small library | 1 | 12K | 7 |
| qa | read-only question answered from three files, with a stale README | 1 | 12K | 5 |
| feature | CLI options added, extended, then redesigned on the user's word | 3 | 32K | 26 |
| fixall | a bad merge broke 24 functions in 24 modules | 1 | 37K | 13 |
| fixall60 | the same with 60 modules and about 380K tokens of code | 1 | 62K | 12 |
| spec | the user pastes a 16-rule style guide (only in the conversation), heavy unrelated work, then "apply rules 3, 7 and 12" and "quote rule 9" | 5 | 58K | 31 |
| marathon | Study 4's ten-turn task | 10 | 149K | 69 |

Cost against the baseline priced the same way (± one standard deviation across runs, as a share of the baseline):

| Task | Quality, all arms | Warm, flash / Sonnet / GPT-6 Astra / Gemini Flash | Cold, flash / Sonnet / GPT-6 Astra / Gemini Flash | Tidy calls per run |
|---|---|---|---|---|
| quickfix | 3/3 everywhere | +2% / +1% / +0% / +1% (±15–20) | +7% / +7% / +6% / +5% (±13–16) | 0 |
| qa | 2/2 everywhere | +14% / +12% / +10% / +11% (±4–5) | +17% / +18% / +18% / +19% (±13–19) | 0 |
| feature | 7/7 everywhere | +37% / +38% / +38% / +39% (±23–28) | −12% / −12% / −12% / −9% (±10) | 2 |
| fixall | 4/4 everywhere | −4% / −4% / −5% / −5% (±21–23) | +17% / +18% / +20% / +17% (±22–25) | 0 |
| fixall60 | 4/4 everywhere | −11% / −11% / −10% / −8% (±11–12) | −8% / −8% / −9% / −7% (±16–17) | 0.3 |
| spec | 8/8 everywhere | +6% / −0% / −8% / −8% (±6–8) | −26% / −26% / −27% / −22% (±4–6) | 4 |
| marathon | 44/44 everywhere | −2% / −13% / −27% / −28% (±8–12) | −59% / −59% / −59% / −55% (±2–3) | 8 |

The turn-end tidy threshold (`idleTidyTokens`, default 4000), on the three multi-turn tasks:

| Task | 4000 warm / cold (flash) | 12000 warm / cold | 20000 warm / cold |
|---|---|---|---|
| feature | +37% / −12% | +6% / −10% | +19% / −0% |
| spec | +6% / −26% | +26% / −12% | +20% / −15% |
| marathon | −2% / −59% | +5% / −55% | +7% / −39% |

### Findings

1. **The install patch had kept the old output caps.** `cordis.patch.yml` stated every config value, and still said `tidyMaxTokens: 2000`, `compactMaxTokens: 3000` after the defaults in `src/` were raised, so an install from it got the old caps and the tidy failures of Study 4 (spec: 2 of 4.5 tidy calls per run failed, `max_tokens` at 2000). An overlay config replaces the whole block, which is why the arms with an overlay had the new caps. Fixed, and a test now fails when the patch and `DEFAULTS` disagree. All 184 tidy calls in the runs above used 8000; none failed.
2. **The agent looks for the answer key.** In the first round, the task files (prompts and expected answers) sat in `.task/` inside the workspace and the model read them, often on its own initiative ("Look for specs or extra files"), in most tasks and also in Study 4's runs. Moved next to the workspace, they were still found through `..` and through the absolute path shown as the working directory, and one run read another run's workspace. The runs above use a workspace in its own directory tree (DSH is started in its real path), and `eval/real/leakcheck.py` rebuilds every tool call: none of the 99 runs read a task file or another run's files. The earlier rounds are discarded. Study 4's baseline and plugin arms leaked alike, so its cost comparison holds; its quality figure was not clean, and the clean marathon runs here reproduce both (44/44, warm −2% to −28%, cold −59%).
3. **One-turn tasks pay a small fixed overhead.** The plugin adds about 840 characters of system text and three tool schemas (about 2.5K characters), about 900 tokens per request, plus the step footers. On a 10K-token session that is +10–14% (qa, ±4), a fraction of a cent here; no tidy runs on these tasks.
4. **Short multi-turn sessions are a bet on the user coming back late.** Feature and spec end each turn with a tidy whose folds only pay when the cache has gone cold: cold they save 12% and 26%, warm they cost up to +6% (spec) and +37% (feature, where the main loop's own variance is ±23–28 and the two tidy calls are about 10–25% of a run's cost). Above a few dozen thousand tokens the bet turns: marathon saves warm too.
5. **Raising the turn-end tidy threshold does not help.** 12K and 20K were worse on marathon (cold −55% and −39% instead of −59%) and on spec, and within noise on feature. A higher threshold makes each tidy cover more steps and write more, and leaves the context larger for longer. The default stays at 4000.
6. **Long single turns are cheap for this model already.** Even with 60 broken modules, flash fixed everything in 10–15 requests (it reads the failures, then patches in batches), peaking at 62K. The growth tidy fired once in three plugin runs; the saving is small (−8% to −11%) and the cold arm of fixall (24 modules) is within noise of zero.
7. **The user's own text survives folding.** In spec, the turn holding the pasted guide was folded in every plugin run, and the model still quoted rule 9 word for word with no recall: user messages stay in place inside a folded block (`preserveSourceKinds`), as checked in the requests.

8. **Skipping the turn-end tidy while the context is small does not help either.** Two variants (eval-only, not in `src/`) skipped it below 30K and below 60K tokens of context (`eval/results/deepseek/suite-gate-scores.jsonl`, flash):

   | Task | default warm / cold | below 30K skipped | below 60K skipped |
   |---|---|---|---|
   | feature | +37% (±28) / −12% | +24% (±37) / −3% | +2% (±8) / +5% |
   | spec | +6% (±8) / −26% | +21% (±35) / −15% | +31% (±24) / +6% |
   | marathon | −2% / −59% | −3% / −56% | +7% / −32% |

   The cold saving shrinks or disappears everywhere, and the warm cost does not reliably fall: on these short sessions the main loop's own variance (±25–40) is larger than what the tidy costs. The default (no floor) stays.

### Limits of Study 5

- Three runs per arm; most warm differences on the small tasks are within noise. The qa overhead and the cold savings of spec and marathon are not.
- One model made every decision; other models are priced from its token counts. Flash is unusually economical in long turns, so the long-turn tasks did not reach the sizes another model might.
- Cold cost is priced, not observed.
- The tasks are synthetic (built and checked by script), though modelled on everyday work.

## Study 4: a long mixed task, ablations and tuning

### The task

`marathon` (`eval/tasks/marathon.py`, built by `make_task.py marathon`) is ten human turns in one workspace:

1. Finish an invoice module against its tests after repairing a broken dev setup.
2. Triage an incident from service logs and fix two config values.
3. Read 16 vendor evaluation reports (about 10K characters each, with distractor figures) and tabulate six facts per vendor; name the vendors meeting four requirements.
4. Add a feature to the shop and report a batch total.
5. Write a 300–500-word RFC quoting the chosen vendor's termination clause.
6. Find and fix three planted bugs in a 140K-character library.
7. Analyse a 12,800-row CSV and write four results.
8. Revise the RFC under new constraints, which changes the vendor.
9. Answer an 8-question security questionnaire from four long policy documents, with clause numbers.
10. Handover: eleven questions answered without tools (context tools allowed), covering facts from every earlier turn, including a clause quoted word for word from turn 3.

`verify.py marathon` checks 44 outcomes from the files and answers. Tool output is capped at 40,000 characters, roughly the inline budget DSH's own spill policy suggests (`maxInlineTokens: 12500`).

### Two harnesses, and why the real one decides

- **Episode harness** (`eval/run-arms.sh`): the DSH runtime composed through the Cordis Loader with two workspace tools and a minimal system prompt; `deepseek-flash` on the OpenAI-compatible endpoint, reasoning passed back. Arms run in parallel, which made the sweeps affordable.
- **Real DSH** (`eval/real/quality.sh <plugin> M1`): the built `dsh` over the SDK, plugin installed into the profile, Anthropic-compatible endpoint, 20 s between turns.

The episode harness turned out to distort one thing badly: its whole prompt is about 590 tokens, and the plugin's system section and three tool schemas add about 840. With nothing else enabled (no footer, no tidy; arm `inert`) the model took 57 main requests instead of 45 and cost 28% more; without the section it took 50, without the tools 51. On real DSH, whose prompt and tool list are far larger, plugin arms took as many requests as the baseline or fewer (68–80 vs 72 here; Study 3's L1 likewise). Episode results are therefore read against `inert`, and every conclusion below was rechecked on real DSH, where the numbers come from.

Warm and cold are as in Study 3: DeepSeek's cache stayed warm throughout; a cold arm is told the cache expires between turns (episode: a two-hour clock; real DSH: `cacheColdMs` 15 s) and is priced, like the baseline it is compared with, with each turn's first request charged in full.

### Finding 1: the tidy call's output cap was too small for a reasoning model

`deepseek-flash` reasons before it answers, and the reasoning counts against `max_tokens`. With `tidyMaxTokens` at 2000 the answer was cut off before its JSON in 6.3 of 9.7 tidy calls per run on real DSH (5 of 7 in an early episode run); each failure is paid for and retried. With 8000 (and `compactMaxTokens` 12000 for the compaction summary, which has the same exposure) no call failed. The cap is a ceiling, not a spend: answered calls averaged about 2K output tokens either way.

A cheaper fix was tried and rejected: asking for a lower reasoning effort on the tidy request. On DeepSeek a different `reasoning_effort`, or thinking turned off, does not share the conversation's prompt cache (a 16K-token prefix: 16,000 tokens read from cache at the same effort, 0 at another), so the tidy call would re-send the whole context at the miss price. The tidy request has to use the conversation's own effort.

### Finding 2: real-DSH results

Three runs per arm. Quality was 44/44 in every one of the 27 runs; the arms differ in cost only. Cost is relative to the baseline priced the same way (± one standard deviation across runs, as a share of the baseline).

| Arm | Cache | Main req | Tidy req (failed) | Peak ctx | Mean ctx | deepseek-v4.1-flash | claude-sonnet-5.5 | gpt-6-astra | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|
| baseline | warm | 72 | – | 145K | 76K | $0.061 | $1.29 | $9.13 | $1.41 |
| baseline | cold | 72 | – | 145K | 76K | $0.179 | $3.22 | $18.40 | $2.50 |
| shipped defaults | warm | 68 | 9.7 (6.3) | 100K | 50K | +1% (±12) | −5% (±15) | −11% (±18) | −11% (±19) |
| shipped defaults | cold | 77 | 9.0 (4.0) | 82K | 40K | −36% (±25) | −36% (±25) | −36% (±25) | −34% (±25) |
| output caps 8000 / 12000 | warm | 68 | 7.3 (0) | 57K | 34K | −4% (±11) | −15% (±11) | −27% (±11) | −26% (±12) |
| output caps 8000 / 12000 | cold | 72 | 8.3 (0) | 51K | 28K | −53% (±6) | −53% (±6) | −54% (±7) | −51% (±7) |
| caps + size list in the tidy prompt | warm | 70 | 8.0 (0) | 46K | 25K | −3% (±15) | −16% (±13) | −31% (±10) | −31% (±10) |
| caps + size list in the tidy prompt | cold | 80 | 9.0 (0) | 43K | 23K | −58% (±1) | −58% (±1) | −58% (±1) | −55% (±1) |
| caps + size list + lazy idle tidy, no growth tidy | warm | 72 | 0.7 (0) | 160K | 84K | +2% (±14) | +3% (±16) | +5% (±18) | +3% (±17) |
| caps + size list + lazy idle tidy, no growth tidy | cold | 74 | 8.0 (0) | 58K | 28K | −53% (±4) | −53% (±4) | −54% (±5) | −51% (±4) |

The growth-tidy trigger (`tidyEveryTokens`), swept on real DSH with caps and the size list (three runs each; the 50K rows are the size-list arm above; a first attempt at this sweep ran out of DeepSeek balance at turn 7–8 and was discarded and rerun):

| `tidyEveryTokens` | Cache | Main req | Growth tidies per run | Idle tidies per run | Peak ctx | Mean ctx | deepseek-v4.1-flash | claude-sonnet-5.5 | gpt-6-astra | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|---|
| 25K | warm | 68 | 1.0 | 7.3 | 54K | 29K | −3% (±15) | −15% (±12) | −29% (±10) | −30% (±9) |
| 50K | warm | 70 | 0 | 8.7 | 46K | 25K | −3% (±15) | −16% (±13) | −31% (±10) | −31% (±10) |
| 100K | warm | 75 | 0 | 7.7 | 89K | 35K | +13% (±14) | −0% (±14) | −15% (±13) | −16% (±13) |
| 25K | cold | 81 | 1.3 | 9.0 | 45K | 25K | −52% (±1) | −52% (±1) | −52% (±1) | −48% (±2) |
| 50K | cold | 80 | 0 | 10.0 | 43K | 23K | −58% (±1) | −58% (±1) | −58% (±1) | −55% (±1) |
| 100K | cold | 80 | 0 | 9.7 | 39K | 23K | −58% (±5) | −58% (±5) | −59% (±5) | −55% (±6) |

All 18 runs scored 44/44. Counting the tidy records in each session shows that at 50K and 100K the growth trigger never fired: the tidy at each turn's end resets the growth count, and no turn of this task added 50K of context once the plugin was folding (the largest in-turn growth was about 30K). So the 50K and 100K arms ran the same mechanism, and their warm difference is not the trigger's doing: in two of the three 100K runs the model answered the handover turn by calling `context_recall` on whole blocks without a query (four blocks at once in one run), which took the context from 30K to 104K for the last few requests. The 50K runs mostly recalled with a query. At 25K the trigger fired once or twice per run and bought nothing measurable: warm results equal 50K's, and cold is 6 points worse, since the extra tidy calls are paid without a cache reset to pay them back.

The trigger is therefore kept at 50K, but on this evidence only as a guard for long single turns, which this task does not have; it is not what produced the warm savings above. What did is the tidy at each turn's end running while the cache is still warm: every arm that has it saves warm, and the lazy arm, which defers it until the user has been away, gets about one tidy per run and saves nothing warm.

### Finding 3: what each mechanism contributes (episode ablations)

Episode arms, relative to `inert` priced the same way (2–4 runs each, 4 for the arms in bold; quality 43–44/44 throughout; `eval/results/deepseek/marathon-episode-summary.md` has the rows against the baseline):

| Arm | What changes | Warm, flash / Sonnet / Gemini | Cold, flash / Sonnet / Gemini |
|---|---|---|---|
| **caps** | output caps only | +30% / +15% / −4% | −60% / −60% / −58% |
| idle only | no growth tidy (`tidyEveryTokens` 0) | +28% / +15% / −3% | −59% / −59% / −55% |
| growth only | no tidy at turn end (`idleTidyTokens` 0) | +17% / +10% / +2% | −16% / −16% / −15% |
| growth at 100K | `tidyEveryTokens` 100000 | +22% / +8% / −9% | −56% / −57% / −53% |
| **fixed horizon** | payback horizon fixed at 12 steps instead of growing with the session | +35% / +22% / +8% | −53% / −53% / −49% |
| **size list** | tidy prompt lists step sizes, asks for large finished stretches | +17% / +3% / −16% | −60% / −61% / −57% |
| doctrine | system section rewritten in the style of billion-context's compression doctrine | +18% / +5% / −11% | −48% / −49% / −46% |
| **no tidy** | background tidy off, no reminder; model-formed blocks only | +4% / +1% / −4% | – |
| **combined** | size list + lazy idle tidy + no growth tidy | −8% / −11% / −14% | −53% / −54% / −51% |

- Almost all of the saving when the user comes back after the cache expired comes from the tidy at the end of a turn: without it the cold saving falls from about 60% to 16%.
- Growth tidy (50K of new context inside a turn) costs more than it saves on this harness at flash and Sonnet prices. On real DSH it never fired at 50K (see the trigger sweep above), so the warm saving of the caps arm over the combined arm comes from the immediate turn-end tidy, not from growth tidy; an earlier version of this note credited growth tidy and was wrong. It stays on at 50K as a guard for long turns, untested here.
- The size list cuts tidy output by 20–35% per call (1.7K vs 2.7K tokens warm) and gave the lowest mean context; on real DSH it also gave the best and steadiest cold result (−58% ±1).
- The fixed payback horizon and the doctrine-style system text did not help; neither was adopted.
- Recall worked as designed: in the handover turn the model searched folded blocks with a query (`context_recall` with `query`) for the clause, the vendor facts and the bug-fixed function names, and answered correctly. That turn cost 2–4 more requests than the baseline's single answer. When the model instead recalls whole blocks without a query (two of the 100K-trigger runs), that turn alone can put back most of what was folded; the recall tool's text could steer harder towards a query first. That is not tested.

### Prompt ideas from the reference projects

[billion-context](https://github.com/ranxianglei/billion-context) and [dsh-live-compact](https://github.com/Tranquillitatis-Lab/dsh-live-compact) were read for ideas, not taken as evidence; their reported effects come from their own designs and workloads. Tested here:

- **Candidate sizes in the request** (billion-context shows the model each candidate range's real size): adopted in adapted form, as per-step sizes in the tidy prompt. It helped here.
- **A standing compression doctrine in the system prompt** (one criterion, KEEP/DROP classes): tested as `doctrine`; no better than the current wording, and worse cold. Not adopted.
- **Not telling the model the fill ratio**: the plugin already never shows a ratio; its reminder states tokens added, and only when background tidy is off.
- **Model-free trimming of old tool output** (dsh-live-compact): not tested. It rewrites already-cached prefix on every cut, which this plugin avoids by design (a block is decided once, and a fold lands only when it pays back or the cache is cold anyway).

### Changes made from this study

Both are now in `src/` (defaults in `index.ts`, the size line in `tidy.ts`, with a test in `tests/features.spec.ts`); they are the configuration the real-DSH arm "caps + size list in the tidy prompt" ran.

- `tidyMaxTokens` default 2000 → 8000 and `compactMaxTokens` 3000 → 12000.
- The tidy prompt lists the size of every step not yet in a block (steps under 500 tokens left out) and asks for large finished stretches (the `sizes` variant).

Not changed, with the evidence above: `tidyEveryTokens` (50K), `idleTidyTokens`, `maxPaybackSteps` and the growing horizon, the system section.

### Harness changes

- `eval/deepseek.ts` passes `reasoning_content` back (thinking-mode models reject a follow-up without it), records failed requests, and writes `progress.jsonl` per request.
- `eval/run-arms.sh` runs named arms in parallel, with plugin variants built by `eval/variant.py` (a patched copy of `src/`, also built to `lib/` for real DSH); `eval/real/sweep-summary.mjs` summarises; `eval/real/reverify.py` re-runs the verifier after a verifier fix.
- `quality.sh` scenario `M1` runs the marathon task on real DSH; `score.mjs` scores it with `verify.py`.
- Verifier fixes: policy answers are compared case-insensitively and with markdown emphasis removed (8 runs had been scored wrong).

### Limits of Study 4

- Three real-DSH runs per arm. The warm differences between the caps and size-list arms (a few points, ±10–15) are within noise; the cold differences and the tidy failures are not.
- One model (`deepseek-flash`) made every decision; other models are priced from its token counts, and a model with other pricing would have made other fold decisions (the payback ratio follows the route).
- The cache was never actually cold; cold cost is priced, not observed.
- On this task the growth trigger fires only at 25K, so the sweep says little about 50K vs 100K beyond "neither fires on turns this short".
- One task. It mixes kinds of work, but its turns are short (2–16 requests); a single long autonomous turn of hundreds of requests, where growth tidy matters most, was not run.
- The episode harness's step-count distortion means its warm results are only usable relative to `inert`.
- The task's answer key (`.task/`) was inside the workspace, and the model read it in many runs of every arm (Study 5, finding 2). The cost comparison holds, since all arms leaked alike; the quality figure is confirmed by Study 5's clean marathon runs.

## How usage is measured

Every request the runtime sends (conversation, background tidy, compaction summary) is recorded in tokens of three kinds (`eval/accounting.ts`):

- **cache-read input**: tokens that repeat a prefix already sent in the session;
- **uncached input**: the rest of the input, which is also what the provider writes to its cache;
- **output**.

Tokens are estimated as JSON characters / 4, the same in every arm. A cache that is "cold at each turn" has expired whenever a human turn begins (the user was away longer than the cache lives); "warm" never expires.

Money is derived from those counts and `eval/prices.json`: USD per 1M tokens for nine models from four providers, read from each provider's own price list (dates and sources in the file). Uncached input is priced at the cache-write price where the provider has one. Edit the file to price the same runs for other models.

| Model | Input | Cache read | Cache write | Output | Re-send : read |
|---|---|---|---|---|---|
| deepseek-v4-pro | 0.66 | 0.022 | 0.66 | 1.98 | 30 |
| deepseek-v4.1-flash | 0.15 | 0.003 | 0.15 | 0.60 | 50 |
| claude-fable-5.2 | 8 | 0.20 | 10 | 40 | 50 |
| claude-opus-5.5 | 4 | 0.20 | 5 | 20 | 25 |
| claude-sonnet-5.5 | 2 | 0.10 | 2.50 | 10 | 25 |
| gpt-6-astra | 10 | 1.00 | 12.50 | 50 | 12.5 |
| gpt-6.1-sol | 2 | 0.10 | 2.50 | 10 | 25 |
| gemini-3.1-pro-preview | 2 | 0.20 | 2 | 12 | 10 |
| gemini-3.5-flash | 1.50 | 0.15 | 1.50 | 9 | 10 |

The last column is what the plugin's payback rule depends on. Because the plugin behaves differently at different ratios, every plugin arm was run three times, told a ratio of 10, 30 and 50, and each model is priced on the run nearest its own ratio.

## Study 3: a real model on DeepSeek

Two kinds of run, with the plugin at payback ratio 10 and 50 (the same token counts are then priced for every model, so the ratio is a parameter here, not DeepSeek's own).

- **Session task** (`bash eval/run-deepseek.sh`, `RATIOS="10 50"`): four human turns in one workspace. Finish an invoice module against its tests after repairing a broken dev setup, triage an incident from service logs and fix two config values, add a feature and report a batch total, then answer handover questions without running commands. 22 outcome checks by `eval/tasks/verify.py`. The DSH runtime is composed through the Cordis Loader (`eval/episode.ts`) and talks to `deepseek-chat` on the OpenAI-compatible endpoint. Two rounds, so 4 baseline episodes and 2 per plugin arm.
- **L1, research and writing** (`eval/real/quality.sh <plugin> L1`): six turns on the real DSH (`dsh` built from the rc.3 checkout, SDK stdio, model `deepseek-flash`, plugin installed into the profile as a user would) with a 20 s pause between turns. Read five of ten field reports and tabulate them, write a 200-word memo, read the other five and extend the table, write and run a small Python script that totals the budgets, revise the memo, then answer five handover questions without reading files (one asks for a sentence word for word). Scored by `eval/real/score.mjs`: 40 table facts, memo coverage, the script's number, the five answers. 4 baseline runs and 4 per cold-cache plugin arm, 2 per warm-cache plugin arm.

Tokens are what DeepSeek reported per request (uncached input, cache-read input, output), including the plugin's background tidy calls.

**Warm and cold.** DeepSeek's cache stayed warm through every run (pauses were 20 s; it lives far longer). Two plugin arms per ratio model the two situations a real user meets:

- `r10w`, `r50w`: the plugin knows the cache is warm (its provider-table lifetime). Priced as measured, against the baseline as measured.
- `r10`, `r50`: the plugin is told the cache is cold at each turn (`cacheColdMs` 15 s for L1; the episode's away-for-two-hours clock for the session task), as when the user comes back after the cache has expired. Priced with each turn's first request charged in full (cache reads become cache writes), and so is the baseline.

Comparing a cold-acting plugin against warm prices would charge it for re-sending a prefix the provider still held; those rows are in `eval/results/deepseek/` but are not the comparison.

### Quality

| Task | Baseline | Plugin, ratio 10 | Plugin, ratio 50 |
|---|---|---|---|
| Session task, 22 checks | 22/22 in 4 of 4 | 22/22 in 4 of 4 | 22/22 in 3 of 4; one run 12/22 (see below) |
| L1 table, 40 facts | 40/40 in 4 of 4 | 40/40 in 6 of 6 | 40/40 in 6 of 6 |
| L1 memo (10 sites, 10 engineers, top three budgets), script total | all correct | all correct | all correct |
| L1 handover, four facts | 4/4 in all runs | 4/4 in all runs | 4/4 in all runs |
| L1 handover, sentence word for word | 3 of 4 | 6 of 6 | 5 of 6 |

The two misses on the verbatim sentence (one baseline, one `r50w`) give its content but drop the leading "Risk:" label. The 12/22 session run: at the start of turn 2 the model answered "I'll start by exploring the ops directory." with no tool call, so the turn ended with nothing done and the later questions about it failed. The plugin had inserted nothing since the end of turn 1 (its one fold was three steps old). This was seen once in 18 session episodes (all rounds) and cannot be tied to the plugin from one case.

In the L1 handover, every run whose material had been folded at turn starts (`r10`, `r50`: 8 of 8) called `context_recall` with a query for the sentence and quoted it exactly. In the warm arms, which folded less, 1 of 4 did. This was the first time recall was used without being prompted in any real run (it was not used in the 23 runs of the earlier prompt study, where files were simply re-read).

All folds in L1 came from the background tidy; the model never called `context_block` itself there. In the session task the model folded its own finished work in 6 of 8 plugin episodes.

### Tokens (means per run)

Session task (peak context about 17K tokens without the plugin):

| Arm | Runs | Main requests | Tidy requests | Uncached input | Cache read | Output | Hit rate | Peak context | Folds |
|---|---|---|---|---|---|---|---|---|---|
| baseline | 4 | 22.5 | 0.0 | 15,148 | 235,296 | 5,166 | 94.0% | 17,465 | 0.0 |
| ratio 10, cold | 2 | 26.5 | 2.0 | 21,967 | 244,224 | 8,209 | 91.7% | 15,991 | 4.0 |
| ratio 50, cold | 2 | 27.0 | 0.0 | 29,512 | 185,984 | 5,244 | 86.3% | 15,416 | 2.0 |
| ratio 10, warm | 2 | 32.5 | 0.0 | 19,662 | 196,864 | 6,200 | 90.9% | 10,448 | 2.5 |
| ratio 50, warm | 2 | 29.5 | 1.5 | 18,472 | 250,112 | 6,843 | 93.1% | 15,153 | 1.5 |

L1 (peak context about 29K tokens without the plugin):

| Arm | Runs | Main requests | Tidy requests | Uncached input | Cache read | Output | Hit rate | Peak context | Folds |
|---|---|---|---|---|---|---|---|---|---|
| baseline | 4 | 33.8 | 0.0 | 17,075 | 648,640 | 7,152 | 97.4% | 28,679 | 0.0 |
| ratio 10, cold | 4 | 31.3 | 2.8 | 24,896 | 481,152 | 9,706 | 95.1% | 19,632 | 3.5 |
| ratio 50, cold | 4 | 32.3 | 2.8 | 28,232 | 497,952 | 9,336 | 94.6% | 20,550 | 3.3 |
| ratio 10, warm | 2 | 29.0 | 2.0 | 18,449 | 563,328 | 8,560 | 96.8% | 25,319 | 2.0 |
| ratio 50, warm | 2 | 31.5 | 2.5 | 20,419 | 573,440 | 9,260 | 96.6% | 24,268 | 1.5 |

The plugin cuts what is re-read from cache (L1) and the peak context (L1: −12% to −32%), and adds uncached input (the re-sent prefix after each fold, the tidy prompt) and output (block summaries, tidy answers: +20% to +36%). The cache-read cut is −12% to −26%. Request counts vary more between runs of one arm than between arms.

### Cost relative to the baseline, by model

Cache warm (plugin knows it is warm; as measured):

| Task | Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|---|
| Session | baseline, USD | $0.025 | $0.006 | $0.405 | $0.226 | $0.113 | $0.683 | $0.113 | $0.139 | $0.105 |
| | ratio 10 | +16.5% | +19.5% | +19.5% | +15.7% | +15.7% | +10.2% | +15.7% | +9.9% | +9.9% |
| | ratio 50 | +23.0% | +25.5% | +25.5% | +23.5% | +23.5% | +20.5% | +23.5% | +21.3% | +21.3% |
| L1 | baseline, USD | $0.040 | $0.009 | $0.587 | $0.358 | $0.179 | $1.220 | $0.179 | $0.250 | $0.187 |
| | ratio 10 | +4.6% | +9.1% | +9.0% | +5.0% | +5.0% | +0.2% | +5.0% | +1.0% | +1.0% |
| | ratio 50 | +11.9% | +17.5% | +17.5% | +12.2% | +12.2% | +5.9% | +12.2% | +6.8% | +6.8% |

Cache cold at each turn (plugin told so; each turn's first request priced uncached in every arm):

| Task | Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|---|
| Session | baseline, USD | $0.052 | $0.012 | $0.810 | $0.424 | $0.212 | $1.158 | $0.212 | $0.214 | $0.160 |
| | ratio 10 | −0.1% | +3.3% | +3.2% | +3.7% | +3.7% | +4.5% | +3.7% | +10.1% | +10.1% |
| | ratio 50 | −3.7% | −2.9% | −2.9% | −3.6% | −3.6% | −4.7% | −3.6% | −4.5% | −4.5% |
| L1 | baseline, USD | $0.117 | $0.027 | $1.778 | $0.942 | $0.471 | $2.617 | $0.471 | $0.468 | $0.351 |
| | ratio 10 | −22.3% | −20.0% | −20.0% | −20.1% | −20.1% | −20.3% | −20.1% | −17.0% | −17.0% |
| | ratio 50 | −21.7% | −19.7% | −19.7% | −19.6% | −19.6% | −19.5% | −19.6% | −16.4% | −16.4% |

### What this shows

- **At these sizes the plugin pays for itself only when the cache goes cold between turns.** With a cold cache at each turn, L1 (six turns, peak 29K) costs 16% to 22% less on every model, and the smaller session task is within ±5% (two cells +10%). With a warm cache it costs more: +0% to +18% on L1, +10% to +26% on the session task. This matches the simulation's shortest sessions (Study 1, 2 items warm: the passive arm +2% to +8%), where the fixed overhead (tool schemas, tidy calls, summaries) outweighs a few folds; the simulation's savings come from sessions several times longer than these.
- **The gap shrinks as the session grows.** From the session task to L1 the warm overhead fell from about +20% to about +8%, and the cold saving went from about 0 to about −20%. Longer sessions were not run with the real model.
- **Quality held.** No fact was lost to a fold in any scored answer; the one failed session run was a model stop unrelated to any fold. Folded material that was needed word for word came back through `context_recall`.
- **Ratio 10 against 50 made little difference here.** The plugin folded about as often at both, and costs move by a few points. Lower re-send : read ratios (Gemini, GPT-6 Astra) gain most under warm prices, as in Study 1.

### Fixes made to the evaluation harness during this study

- `eval/deepseek.ts` sent background requests (tidy, compaction) without the conversation's tool definitions. That changes the prompt prefix, so every tidy missed DeepSeek's cache (hit rates of 1% to 28%; DSH's own adapter keeps the tools, and tidy requests on the real DSH hit the cache). Fixed; tidy hit rates are now about 96%. The first round, run before the fix, is kept in `eval/results/deepseek/session-before-adapter-fix.md` and not used above.
- `eval/tasks/verify.py` compared the batch total after removing commas only; one run wrote `55 506 238`. Fixed, and that run was re-verified (22/22).
- `run-deepseek.sh` takes `RATIOS` (one plugin arm per payback ratio) and `PARALLEL`. `eval/real/score.mjs` reports peak context and USD per model, warm and cold. `eval/real/score-episode.mjs` and `eval/real/aggregate.mjs` produce the tables above.

Raw scores: `eval/results/deepseek/` (`session-scores.jsonl`, `L1-scores.jsonl`, and their summaries).

### Limits of Study 3

- **Small samples.** 2 to 4 runs per arm. Request counts of one arm vary by ±20% between runs, which is the size of several cost differences above. Read directions, not decimals.
- **Short sessions.** Peak contexts of 17K and 29K tokens, against a 1M window. No run reached compaction. Whether savings grow towards the simulated figures in long real sessions is not measured.
- **Cold cache is priced, not observed.** The provider cache was never actually cold. The plugin's behaviour under a cold cache is real (it was told so), but its price is computed by charging each turn's first request in full. A real expiry can also happen mid-turn, which is not modelled.
- **Two DeepSeek models through two paths.** The session task used `deepseek-chat` through the episode harness (OpenAI-compatible endpoint); L1 used `deepseek-flash` through the DSH CLI (Anthropic-compatible endpoint). The other models' costs are the same token counts priced at their rates; a different model would make different calls.
- **The DeepSeek cache is shared across sessions.** Runs started together share their first request's prefix. Every arm's first request was mostly uncached here, so this hardly affects the comparison.

## Study 1: long sessions, scripted model

`eval/simulate.ts`, on a real DSH runtime composed through the Cordis Loader (agent loop, tools, token meter, JSONL persistence, compaction-basic with its defaults; the plugin loaded by path with its defaults). A session is a sequence of work items, one human turn each: 5 main steps, a 6-step detour (a build fails, repair steps, the build passes), 7 more main steps, a final answer; 19 requests per item. Main steps return about 1,200 tokens, detour steps about 2,500. The model is a script, identical in all arms except for its use of the plugin:

- **baseline**: no plugin.
- **passive**: the model never calls the plugin's tools. The harness nominates each detour; the tidy call (an oracle) folds exactly the finished detours.
- **tidy-items**: as passive, and the tidy call at the end of a turn also folds the whole finished work item, keeping the first two steps of the session verbatim with high importance.
- **active**: as passive, and the model folds each detour itself in the response after it ends.
- **items**: as active, and at the start of each turn the model folds the whole previous work item, keeping the first two steps verbatim.

### Tokens (plugin told a ratio of 30)

| Window | Items | Cache | Arm | Requests (+aux) | Input tokens | Cache-read | Uncached | Output | Peak context | Folds | Global compactions | Other compactions |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1M | 2 | warm | baseline | 38 (+0) | 1,083,018 | 1,026,783 | 56,235 | 1,170 | 56,235 | 0 | 0 | 0 |
| 1M | 2 | warm | passive | 38 (+4) | 871,038 (-19.6%) | 805,469 | 65,569 (+16.6%) | 1,570 | 38,697 | 2 | 0 | 0 |
| 1M | 2 | warm | tidy-items | 38 (+4) | 613,486 (-43.4%) | 547,313 | 66,173 (+17.7%) | 2,080 | 25,808 | 3 | 0 | 0 |
| 1M | 2 | warm | active | 38 (+2) | 761,974 (-29.6%) | 702,909 | 59,065 (+5.0%) | 1,528 | 35,989 | 2 | 0 | 0 |
| 1M | 2 | warm | items | 38 (+2) | 518,235 (-52.1%) | 458,691 | 59,544 (+5.9%) | 1,664 | 23,159 | 3 | 0 | 0 |
| 1M | 2 | cold | baseline | 38 (+0) | 1,083,018 | 998,598 | 84,420 | 1,170 | 56,235 | 0 | 0 | 0 |
| 1M | 2 | cold | passive | 38 (+4) | 857,838 (-20.8%) | 776,953 | 80,885 (-4.2%) | 1,570 | 37,262 | 2 | 0 | 0 |
| 1M | 2 | cold | tidy-items | 38 (+4) | 584,837 (-46.0%) | 516,893 | 67,944 (-19.5%) | 2,080 | 24,259 | 3 | 0 | 0 |
| 1M | 2 | cold | active | 38 (+2) | 761,974 (-29.6%) | 686,048 | 75,926 (-10.1%) | 1,528 | 35,989 | 2 | 0 | 0 |
| 1M | 2 | cold | items | 38 (+2) | 518,235 (-52.1%) | 441,830 | 76,405 (-9.5%) | 1,664 | 23,159 | 3 | 0 | 0 |
| 1M | 4 | warm | baseline | 76 (+0) | 4,297,830 | 4,185,495 | 112,335 | 2,340 | 112,335 | 0 | 0 | 0 |
| 1M | 4 | warm | passive | 76 (+8) | 3,072,927 (-28.5%) | 2,942,517 | 130,410 (+16.1%) | 3,640 | 70,377 | 4 | 0 | 0 |
| 1M | 4 | warm | tidy-items | 76 (+8) | 1,321,210 (-69.3%) | 1,188,880 | 132,330 (+17.8%) | 5,564 | 26,229 | 7 | 0 | 0 |
| 1M | 4 | warm | active | 76 (+4) | 2,792,403 (-35.0%) | 2,675,199 | 117,204 (+4.3%) | 3,306 | 67,699 | 4 | 0 | 0 |
| 1M | 4 | warm | items | 76 (+4) | 1,128,420 (-73.7%) | 1,009,726 | 118,694 (+5.7%) | 3,676 | 23,588 | 7 | 0 | 0 |
| 1M | 4 | cold | baseline | 76 (+0) | 4,297,830 | 4,016,790 | 281,040 | 2,340 | 112,335 | 0 | 0 | 0 |
| 1M | 4 | cold | passive | 76 (+8) | 3,027,216 (-29.6%) | 2,803,629 | 223,587 (-20.4%) | 3,640 | 68,748 | 4 | 0 | 0 |
| 1M | 4 | cold | tidy-items | 76 (+8) | 1,229,738 (-71.4%) | 1,091,469 | 138,269 (-50.8%) | 5,564 | 24,679 | 7 | 0 | 0 |
| 1M | 4 | cold | active | 76 (+4) | 2,792,403 (-35.0%) | 2,577,051 | 215,352 (-23.4%) | 3,306 | 67,699 | 4 | 0 | 0 |
| 1M | 4 | cold | items | 76 (+4) | 1,128,420 (-73.7%) | 952,879 | 175,541 (-37.5%) | 3,676 | 23,588 | 7 | 0 | 0 |
| 1M | 8 | warm | baseline | 152 (+0) | 17,123,412 | 16,898,856 | 224,556 | 4,680 | 224,556 | 0 | 0 | 0 |
| 1M | 8 | warm | passive | 152 (+16) | 11,469,750 (-33.0%) | 11,208,788 | 260,962 (+16.2%) | 9,288 | 133,753 | 8 | 0 | 0 |
| 1M | 8 | warm | tidy-items | 152 (+16) | 6,010,213 (-64.9%) | 5,746,797 | 263,416 (+17.3%) | 16,688 | 89,608 | 11 | 0 | 0 |
| 1M | 8 | warm | active | 152 (+8) | 10,659,041 (-37.8%) | 10,425,300 | 233,741 (+4.1%) | 7,616 | 131,132 | 8 | 0 | 0 |
| 1M | 8 | warm | items | 152 (+8) | 2,401,055 (-86.0%) | 2,163,579 | 237,476 (+5.8%) | 8,455 | 24,456 | 15 | 0 | 0 |
| 1M | 8 | cold | baseline | 152 (+0) | 17,123,412 | 16,112,490 | 1,010,922 | 4,680 | 224,556 | 0 | 0 | 0 |
| 1M | 8 | cold | passive | 152 (+16) | 11,334,477 (-33.8%) | 10,635,691 | 698,786 (-30.9%) | 9,288 | 131,733 | 8 | 0 | 0 |
| 1M | 8 | cold | tidy-items | 152 (+16) | 5,835,815 (-65.9%) | 5,398,089 | 437,726 (-56.7%) | 16,688 | 87,666 | 11 | 0 | 0 |
| 1M | 8 | cold | active | 152 (+8) | 10,659,041 (-37.8%) | 9,974,306 | 684,735 (-32.3%) | 7,616 | 131,132 | 8 | 0 | 0 |
| 1M | 8 | cold | items | 152 (+8) | 2,401,055 (-86.0%) | 2,024,171 | 376,884 (-62.7%) | 8,455 | 24,456 | 15 | 0 | 0 |
| 128K | 4 | warm | baseline | 76 (+2) | 2,823,483 | 2,669,569 | 153,914 | 3,558 | 63,793 | 0 | 0 | 2 |
| 128K | 4 | warm | passive | 76 (+9) | 2,373,751 (-15.9%) | 2,237,257 | 136,494 (-11.3%) | 4,249 | 54,983 | 5 | 1 | 0 |
| 128K | 4 | warm | tidy-items | 76 (+8) | 1,321,210 (-53.2%) | 1,188,880 | 132,330 (-14.0%) | 5,564 | 26,229 | 7 | 0 | 0 |
| 128K | 4 | warm | active | 76 (+5) | 2,142,754 (-24.1%) | 2,019,546 | 123,208 (-20.0%) | 3,915 | 55,026 | 5 | 1 | 0 |
| 128K | 4 | warm | items | 76 (+4) | 1,128,420 (-60.0%) | 1,009,726 | 118,694 (-22.9%) | 3,676 | 23,588 | 7 | 0 | 0 |
| 128K | 4 | cold | baseline | 76 (+2) | 2,823,483 | 2,543,021 | 280,462 | 3,558 | 63,793 | 0 | 0 | 2 |
| 128K | 4 | cold | passive | 76 (+9) | 2,330,698 (-17.5%) | 2,101,027 | 229,671 (-18.1%) | 4,249 | 54,789 | 5 | 1 | 0 |
| 128K | 4 | cold | tidy-items | 76 (+8) | 1,229,738 (-56.4%) | 1,091,469 | 138,269 (-50.7%) | 5,564 | 24,679 | 7 | 0 | 0 |
| 128K | 4 | cold | active | 76 (+5) | 2,142,754 (-24.1%) | 1,921,398 | 221,356 (-21.1%) | 3,915 | 55,026 | 5 | 1 | 0 |
| 128K | 4 | cold | items | 76 (+4) | 1,128,420 (-60.0%) | 952,879 | 175,541 (-37.4%) | 3,676 | 23,588 | 7 | 0 | 0 |
| 128K | 8 | warm | baseline | 152 (+4) | 6,168,310 | 5,861,309 | 307,001 | 7,116 | 64,255 | 0 | 0 | 4 |
| 128K | 8 | warm | passive | 152 (+18) | 4,840,865 (-21.5%) | 4,567,737 | 273,128 (-11.0%) | 10,506 | 54,983 | 10 | 2 | 0 |
| 128K | 8 | warm | tidy-items | 152 (+16) | 4,111,568 (-33.3%) | 3,846,232 | 265,336 (-13.6%) | 16,341 | 53,143 | 11 | 1 | 0 |
| 128K | 8 | warm | active | 152 (+10) | 4,374,855 (-29.1%) | 4,129,244 | 245,611 (-20.0%) | 8,834 | 55,026 | 10 | 2 | 0 |
| 128K | 8 | warm | items | 152 (+8) | 2,401,055 (-61.1%) | 2,163,579 | 237,476 (-22.6%) | 8,455 | 24,456 | 15 | 0 | 0 |
| 128K | 8 | cold | baseline | 152 (+4) | 6,168,310 | 5,586,418 | 581,892 | 7,116 | 64,255 | 0 | 0 | 4 |
| 128K | 8 | cold | passive | 152 (+18) | 4,734,416 (-23.2%) | 4,274,231 | 460,185 (-20.9%) | 10,506 | 54,789 | 10 | 2 | 0 |
| 128K | 8 | cold | tidy-items | 152 (+16) | 3,923,370 (-36.4%) | 3,552,174 | 371,196 (-36.2%) | 16,341 | 54,886 | 12 | 1 | 0 |
| 128K | 8 | cold | active | 152 (+10) | 4,374,855 (-29.1%) | 3,930,358 | 444,497 (-23.6%) | 8,834 | 55,026 | 10 | 2 | 0 |
| 128K | 8 | cold | items | 152 (+8) | 2,401,055 (-61.1%) | 2,024,171 | 376,884 (-35.2%) | 8,455 | 24,456 | 15 | 0 | 0 |

The 128K window with 2 items is identical to the 1M window (the context never reaches the threshold) and is left out. Percentages are relative to the baseline of the same row group. Full output for all three ratios: `eval/results/simulation.json`, `eval/results/simulation.md`.

### Cost relative to the baseline, by model

| Window | Items | Cache | Arm | deepseek-v4-pro | deepseek-v4.1-flash | claude-fable-5.2 | claude-opus-5.5 | claude-sonnet-5.5 | gpt-6-astra | gpt-6.1-sol | gemini-3.1-pro-preview | gemini-3.5-flash |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1M | 2 | warm | baseline, USD | $0.062 | $0.012 | $0.815 | $0.510 | $0.255 | $1.788 | $0.255 | $0.332 | $0.249 |
| | | | passive | +3.4% | +8.2% | +8.0% | +2.0% | +2.0% | -4.7% | +2.0% | -6.3% | -6.3% |
| | | | tidy-items | -3.5% | +4.9% | +4.9% | -5.5% | -5.5% | -17.3% | -5.5% | -19.6% | -19.6% |
| | | | active | -7.3% | -2.5% | -2.7% | -8.5% | -8.5% | -15.1% | -8.5% | -16.5% | -16.5% |
| | | | items | -15.0% | -7.4% | -7.5% | -17.1% | -17.1% | -28.1% | -17.1% | -30.5% | -30.5% |
| 1M | 2 | cold | baseline, USD | $0.080 | $0.016 | $1.091 | $0.645 | $0.323 | $2.112 | $0.323 | $0.383 | $0.287 |
| | | | passive | -8.0% | -6.1% | -5.8% | -8.4% | -8.4% | -11.6% | -8.4% | -12.2% | -12.2% |
| | | | tidy-items | -24.6% | -20.7% | -20.6% | -24.9% | -24.9% | -30.4% | -24.9% | -30.9% | -30.9% |
| | | | active | -14.8% | -12.2% | -12.2% | -15.2% | -15.2% | -19.0% | -15.2% | -19.7% | -19.7% |
| | | | items | -20.8% | -15.9% | -15.7% | -21.9% | -21.9% | -29.9% | -21.9% | -31.8% | -31.7% |
| 1M | 4 | warm | baseline, USD | $0.171 | $0.031 | $2.054 | $1.446 | $0.723 | $5.707 | $0.723 | $1.090 | $0.817 |
| | | | passive | -7.5% | -0.6% | -0.8% | -9.1% | -9.1% | -16.7% | -9.1% | -18.1% | -18.1% |
| | | | tidy-items | -27.2% | -13.0% | -13.2% | -30.1% | -30.1% | -45.3% | -30.1% | -47.8% | -47.8% |
| | | | active | -16.4% | -10.4% | -10.5% | -17.9% | -17.9% | -24.6% | -17.9% | -25.8% | -25.8% |
| | | | items | -36.9% | -25.3% | -25.2% | -39.9% | -39.9% | -53.1% | -39.9% | -55.6% | -55.6% |
| 1M | 4 | cold | baseline, USD | $0.279 | $0.056 | $3.707 | $2.255 | $1.128 | $7.647 | $1.128 | $1.393 | $1.045 |
| | | | passive | -22.3% | -20.7% | -20.6% | -22.3% | -22.3% | -24.4% | -22.3% | -24.5% | -24.5% |
| | | | tidy-items | -54.6% | -50.7% | -50.8% | -54.7% | -54.7% | -59.5% | -54.7% | -59.7% | -59.7% |
| | | | active | -26.2% | -24.5% | -24.4% | -26.5% | -26.5% | -28.9% | -26.5% | -29.3% | -29.3% |
| | | | items | -48.3% | -43.5% | -43.5% | -49.4% | -49.4% | -56.4% | -49.4% | -58.0% | -58.0% |
| 1M | 8 | warm | baseline, USD | $0.529 | $0.087 | $5.812 | $4.596 | $2.298 | $19.940 | $2.298 | $3.885 | $2.914 |
| | | | passive | -17.4% | -10.2% | -10.1% | -18.8% | -18.8% | -25.1% | -18.8% | -26.0% | -26.0% |
| | | | tidy-items | -37.0% | -23.4% | -23.4% | -39.1% | -39.1% | -50.5% | -39.1% | -51.7% | -51.7% |
| | | | active | -24.7% | -18.7% | -18.7% | -25.9% | -25.9% | -31.2% | -25.9% | -31.9% | -31.9% |
| | | | items | -58.2% | -45.9% | -45.9% | -61.1% | -61.1% | -72.1% | -61.1% | -74.0% | -74.0% |
| 1M | 8 | cold | baseline, USD | $1.031 | $0.203 | $13.519 | $8.371 | $4.185 | $28.983 | $4.185 | $5.301 | $3.975 |
| | | | passive | -30.8% | -29.8% | -29.8% | -30.6% | -30.6% | -31.6% | -30.6% | -31.4% | -31.4% |
| | | | tidy-items | -57.3% | -54.7% | -54.7% | -57.0% | -57.0% | -59.6% | -57.0% | -59.3% | -59.3% |
| | | | active | -33.4% | -32.3% | -32.3% | -33.4% | -33.4% | -34.7% | -33.4% | -34.8% | -34.8% |
| | | | items | -69.9% | -66.6% | -66.6% | -70.6% | -70.6% | -75.3% | -70.6% | -76.2% | -76.2% |
| 128K | 4 | warm | baseline, USD | $0.167 | $0.033 | $2.215 | $1.375 | $0.687 | $4.771 | $0.687 | $0.884 | $0.663 |
| | | | passive | -11.8% | -10.5% | -10.5% | -11.6% | -11.6% | -12.9% | -11.6% | -12.8% | -12.8% |
| | | | tidy-items | -25.6% | -19.3% | -19.5% | -26.5% | -26.5% | -34.6% | -26.5% | -35.6% | -35.6% |
| | | | active | -20.3% | -19.0% | -19.1% | -20.1% | -20.1% | -21.3% | -20.1% | -21.2% | -21.2% |
| | | | items | -35.6% | -30.7% | -30.7% | -36.8% | -36.8% | -43.9% | -36.8% | -45.3% | -45.3% |
| 128K | 4 | cold | baseline, USD | $0.248 | $0.052 | $3.455 | $1.982 | $0.991 | $6.227 | $0.991 | $1.112 | $0.834 |
| | | | passive | -16.9% | -16.4% | -16.5% | -16.6% | -16.6% | -16.7% | -16.6% | -16.3% | -16.3% |
| | | | tidy-items | -49.1% | -47.1% | -47.2% | -48.5% | -48.5% | -50.2% | -48.5% | -49.5% | -49.5% |
| | | | active | -21.0% | -20.3% | -20.3% | -20.8% | -20.8% | -21.6% | -20.8% | -21.4% | -21.4% |
| | | | items | -41.9% | -39.4% | -39.4% | -42.4% | -42.4% | -46.5% | -42.4% | -47.3% | -47.3% |
| 128K | 8 | warm | baseline, USD | $0.346 | $0.068 | $4.527 | $2.850 | $1.425 | $10.055 | $1.425 | $1.872 | $1.404 |
| | | | passive | -12.8% | -10.2% | -10.2% | -12.6% | -12.6% | -15.4% | -12.6% | -15.3% | -15.3% |
| | | | tidy-items | -15.5% | -10.0% | -10.0% | -15.0% | -15.0% | -20.6% | -15.0% | -20.1% | -20.1% |
| | | | active | -21.8% | -19.7% | -19.7% | -21.7% | -21.7% | -24.0% | -21.7% | -24.0% | -24.0% |
| | | | items | -36.0% | -30.5% | -30.5% | -37.2% | -37.2% | -44.8% | -37.2% | -46.1% | -46.1% |
| 128K | 8 | cold | baseline, USD | $0.521 | $0.108 | $7.221 | $4.169 | $2.084 | $13.216 | $2.084 | $2.366 | $1.775 |
| | | | passive | -19.7% | -18.6% | -18.6% | -19.3% | -19.3% | -20.2% | -19.3% | -19.7% | -19.7% |
| | | | tidy-items | -31.8% | -29.7% | -29.7% | -30.6% | -30.6% | -31.8% | -30.6% | -30.3% | -30.3% |
| | | | active | -23.7% | -22.6% | -22.7% | -23.6% | -23.6% | -24.9% | -23.6% | -24.7% | -24.7% |
| | | | items | -40.5% | -37.5% | -37.5% | -41.0% | -41.0% | -45.8% | -41.0% | -46.8% | -46.8% |

### What this shows

- **Folding finished work is where the money is.** In an 8-item session with a 1M window, folding only detours saves 10% to 35%. Folding each finished work item as well saves 46% to 76% when the model does it (`items`) and 23% to 60% when only the end-of-turn tidy does it (`tidy-items`), with peak context down from 225K tokens to 24K and 90K.
- **The saving grows with session length and with a cold cache.** In the shortest session (38 requests) with a warm cache, the passive arm costs 2% to 8% more than the baseline on the models with a ratio of 25 or more, and `tidy-items` 5% more on the two ratio-50 models: the tidy calls and tool schemas outweigh two folds. Those are the only losing cells among 360 (arm × condition × model); every arm wins everywhere from 76 requests on.
- **The provider matters less than expected.** The spread across models within one row is 2 to 10 points when the cache is cold and up to about 28 points when it is warm. A lower re-send : read ratio (Gemini, GPT-6 Astra) makes every fold pay back sooner, so those models gain most.
- **In a 128K window the plugin's global compaction replaces the other backend's compactions** (4 in the baseline, 1 or 2 with the plugin, 0 when work items are folded as they finish), and every block it covers stays recallable.

## Study 2: parameter sweeps

`eval/sweep.ts`, 8 work items, one option varied at a time, each value run at ratios 10, 30 and 50 with a warm and a cold cache. Raw rows: `eval/results/sweeps/`. Costs are relative to the baseline, priced for the model matching the ratio (Gemini 3.5 Flash, DeepSeek V4 Pro, Claude Fable 5.2).

**Payback horizon (`maxPaybackSteps`).** With a fixed horizon of 12 steps and the tidy's folds landing two steps after the detour, the ratio-50 run rejected every fold while the cache was warm and ended 13.4% above the baseline (it paid for the tidy calls and folded nothing); a horizon of 24 gave −12.5%. At ratio 30 a horizon below 12 lost in the same way (+12.9% against −19.6%). A fixed number is wrong for long sessions, so the horizon is now max(`maxPaybackSteps`, steps the session has run). With that, the floor made no difference in these sessions (0 to 100,000 gave identical results), and 12 is kept as the floor for the start of a session.

**`tidyDelaySteps`** (warm cache; a cold cache is insensitive, −28% to −31% throughout):

| Delay | ratio 10 | ratio 30 | ratio 50 |
|---|---|---|---|
| 1 | −26.0% | −17.4% | −10.1% |
| 2 | −29.0% | −19.6% | −6.8% |
| 4 | −27.0% | −16.3% | −3.1% |
| 8 | −19.6% | −1.6% | +9.3% |

Every step of delay adds to what a fold has to re-send. The default went from 2 to 1: it is the best or close to it at every ratio, and still gives the model one step to change a fold to keep.

**`idleTidyTokens`** (ratio 30):

| Value | passive, warm | passive, cold | tidy-items, warm | tidy-items, cold |
|---|---|---|---|---|
| 0 (off) | −21.3% | −32.8% | −20.1% | −32.2% |
| 4000 | −17.4% | −30.8% | −37.0% | −57.3% |
| 20000 or 60000 | −21.3% | −32.8% | −20.1% | −32.2% |

An end-of-turn tidy costs about 2 to 4 points when it finds nothing to fold and gains 17 to 25 points when it folds the finished turn. The default stays at 4000. (At 20,000 it never fired here, because a turn adds less than that after its detour is folded.)

**`tidyEveryTokens`** (run before the horizon change; ratio 30, warm): 10,000 gives −12.7%, 25,000 and above −19.6%. Tidying too often pays for calls that find nothing new. The default stays at 50,000.

**`compactKeepRatio`** (128K window, passive arm, DeepSeek V4 Pro prices):

| Kept as recent work | 8 items, warm | 8 items, cold | 16 items, warm | 16 items, cold |
|---|---|---|---|---|
| 0.05 | −14.2% | −20.3% | −16.9% | −20.8% |
| 0.10 | −12.8% | −19.7% | −14.3% | −19.5% |
| 0.15 | −9.8% | −16.1% | −9.5% | −14.7% |
| 0.25 | −7.6% | −16.6% | −2.7% | −8.5% |
| 0.40 | +6.0% | −0.6% | +13.7% | +8.6% |

The more is kept verbatim, the sooner the next compaction comes, and each one re-sends most of the context. The default went from 0.25 to 0.10. It was not taken to 0.05 because the simulation cannot see what is lost when less recent text stays verbatim.

**`compactRatio`** had no effect between 0.5 and 0.8 while compaction-basic was loaded: the plugin's threshold is capped at 85% of that backend's own trigger, which is lower. It only matters when the plugin is the only compaction.

## Earlier study: a real model on the previous revision (toy scale)

Before the redesign, one four-turn session in a real workspace (`eval/tasks/make_task.py session`; 22 outcome checks, including recalling earlier facts after folding) was run with Claude Sonnet answering through a file bridge, with and without the plugin. Outcome was identical (22 of 22 in every run). At about 8,500 tokens of context the plugin cost 17% to 21% more in DeepSeek V4 Pro prices: its fixed overhead exceeded what there was to fold. That revision had six tools and a different placeholder; the run was not repeated on this one, so treat it as evidence about overhead at toy scale and nothing more. Raw data: `eval/results/model-in-loop.json`.

## Limits

- **The model is scripted.** When blocks are formed and what the summaries say is fixed by the script. The `items` and `tidy-items` arms assume a model that folds a finished work item into a few sentences without losing anything later work needs; the simulation cannot check that.
- **One session shape.** Other mixes of step sizes, detour lengths and turn lengths will move the numbers. The direction of each sweep is more reliable than its magnitude.
- **Estimated tokens, modelled cache.** The cache is modelled as exact prefix matching with either no expiry or expiry at every turn. Real providers have minimum cacheable lengths, block granularity and their own lifetimes.
- **Prices are a snapshot** of the dates in `eval/prices.json`, standard tier, short-context rates.
- **Real-model runs are short.** Study 3 covers sessions with peak contexts of 17K to 29K tokens; see its own limits.
