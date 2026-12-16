# Developer & Architecture Guide (`dsh-attention-context` v0.8.0)

English | [中文](architecture.zh.md)

Technical reference for developing, extending, debugging, and testing `dsh-attention-context`.

## 1. Module Map

| File | Responsibility |
|---|---|
| `src/index.ts` | `AttentionContext extends CompactionEngine`: dual-provides `ctx.attentionContext` and `ctx.compaction`; implements dual-track step anchoring, incremental `agent/pre-step` tidy harvest, multi-block global compaction (with 7 high-availability safeguards and L1/L2/L3 fallback), `compactIfNeeded` / `compactNow` / `compactRegion`, and user control methods. |
| `src/types.ts` | Configuration interface (`AttentionContextConfig`), durable `plugin:attention-context/*` record schemas, `AttentionContextWireView`, and DSH module augmentations (`SessionProjectionMap`, `PluginRecordMap`, `MessageSourceMap`, `LlmRequestPurposeMap`). |
| `src/projection.ts` | Pure event-log fold (`applyEvent`, `PROJECTION_KEY = 'attentionContext'`, `summary: false`, `WeakMap`-memoized for `Object.is` stability): tracks `lastStepCallId` (single tag per step), text-only step previews, `organizedThroughStep` watermark, unified `unfolded`/`folded`/`absorbed` block model, verbatim user quotes (`qs`) across nested folds/compactions, and fork inheritance. |
| `src/surface.ts` | `SurfaceMap` (node ownership & carried quotes), balanced segment resolution (`resolveSegments`), `planFold`, and `landFold` (per segment, a metering event immediately followed by its `surfaceOp: replace`: `compaction/prune`, except that the first replacement of a global compaction is metered by that compaction's one `compaction/summary`, which DSH's session-log reader requires inside every successful `compaction/start`…`compaction/end`). |
| `src/render.ts` | Model-facing placeholder template (anti-spoofing historical framing + verbatim `qs` user quotes + active job annotations + `Activity`/`Changed` lines), minimal system prompt section, and recall message renderer. |
| `src/tidy.ts` | Dual-track text-only step anchors (`unmarkedStepAnchors`), incremental tidy prompt (`fromStep..throughStep` only), multi-block compaction prompt (`compactInstruction`), deterministic fallback (`fallbackCompactSummary`), and resilient JSON parsers (`parseTidyAnswer`, `parseCompactionAnswer`). |
| `src/env.ts` | Command/tool side-effect extraction (`toolEffects`, `commandEffects`) and pre-step environment probes (`gitProbe`, `diffSnapshots`). |
| `src/validate.ts` | Normalized path matching (`pathMatches`), post-snapshot objection checks (`incrementObjection`: a later edit of the same file or the same failure again), and the rot signal (`rotSignal`). |
| `src/quotes.ts` | Verbatim excerpt locators for folds (`parseQuotes`, `resolveQuote`, `withExcerpts`) with per-quote and per-fold size limits. |
| `src/recall.ts` | Multi-level historical recall (`recallBlock`, `recallBlocks`, `absorbedChildren`, `expandDeepSeqs`): default returns covered child block summary directory for drill-down; `deep: true` recursively penetrates absorbed children to search/read leaf originals. |
| `src/tools.ts` | Model-facing tools: `context_tidy` (no-step-number trigger), `context_recall` (single/batch `blocks` + `deep` + `query` + `from`/`to`), `context_blocks`, `context_compact` (ask for an early re-organization). |
| `src/inspect.ts` | Live `inspectSession` snapshot (resolved strategy, cache stats, overhead spend) and `/attention` formatters. |
| `src/commands.ts` | Human `/attention` slash command registered optionally on `ctx.commands` (0 LLM tokens; shared by chat CLI/Web and `client.js`). |
| `src/debug.ts` | Structured single-line `[attention-context]` debug tracer (`config.debug` or `DSH_ATTENTION_CONTEXT_DEBUG=1`). |
| `client.js` | Self-contained Web Client plugin (`conversation.view` tab: proportional attention map, token spend ledger, fork divider, `--deep` recall search, and one-click manual fold via `/attention`). Uses only `React` and `--dsw-alias-*` theme tokens. |

## 2. State Machine & Core Invariants

### Block Lifecycle

```mermaid
stateDiagram-v2
    [*] --> unfolded: tidy / compaction materializes verbatim block
    [*] --> folded: tidy / compaction folds and lands immediately
    unfolded --> folded: global compaction or manual /attention fold
    folded --> absorbed: absorbed by outer fold or global compaction
    unfolded --> absorbed: absorbed by outer fold or global compaction
```

### Core Invariants

1. **Log is the sole source of truth**: Every block state, auxiliary token spend (`aux-usage`), carried user quote (`qs`), and fork inheritance boundary is derived purely by replaying the append-only session event log.
2. **Dual-track step anchoring**:
   - Each tool-calling step appends `[step N]` once as a separate text block on its **last** root `tool/result` (matched via `lastStepCallId` from `assistant/message`), avoiding duplication across parallel tool calls.
   - Text-only turn-closing steps carry no inline tag; `unmarkedStepAnchors` injects concise natural position anchors into tidy/compaction prompts only when unmarked steps exist in range.
3. **Open steps, fold-only tidy**: Routine background tidy is shown the *open steps* (finished steps not covered by any block, `openRanges`) and only proposes folds; it does not have to cover the tail. Steps it leaves alone stay verbatim and open, and are offered to the next tidy again — nothing is frozen into an `unfolded` block by tidy. A fold is dropped (the stretch stays open) if steps after the snapshot edit the same file again or repeat the same failure (`incrementObjection`). A fold may carry up to 4 verbatim excerpts chosen by locator (`quotes`: step / call / line range or start–end anchors), resolved by the plugin from the originals so the model does not have to write them out. Existing blocks are never re-folded by routine tidy, so prompt caches stay warm. While a turn is open, its own user messages are fold barriers: they stay verbatim in place rather than being quoted under the archived-history header.
4. **Owned `CompactionEngine` (`ctx.compaction`) with 7 High-Availability Safeguards**:
   - `cordis.patch.yml` disables `@deepseek-ai/dsh-compaction-basic` so `AttentionContext` owns `ctx.compaction` cleanly.
   - Safeguards: (1) physical ceiling `min(compactRatio * window, window - maxTokens - headroom)`, (2) automatic `CONTEXT_WINDOW_EXCEEDED` recovery retry via `agent/request-error`, (3) model-switch capacity pre-check via `agent/pre-step`, (4) `toolResultPruner` integration before compaction, (5) multi-block compaction with L1 → L2 target convergence → L3 zero-LLM deterministic fallback, (6) active `openJobs` annotated instead of deadlocking global compaction, (7) full `compactIfNeeded` / `compactNow` (`/compact`) / `compactRegion` contract.
5. **Early re-organization (opt-in)**: `context_compact` (model) or, with `rotRetidy`, a rot signal over the last 12 steps (`rotSignal`: the same failure ≥3 times, or the same file looked at ≥4 times without a change) runs one global compaction pass below the size threshold — at most once per 30 steps, and only above `rotMinTokens`. Folded blocks are never unfolded. The automatic threshold is also capped at `compactCapTokens` (400K) regardless of window size.
6. **Verbatim User Quote Survival**: Mid-session user instructions (`preserveSourceKinds`) are captured on placeholders and carried via `node.qs` across nested folds and repeated global compactions.

## 3. Debugging & Verification

```bash
# Strict typecheck (src/, tests/, eval/) + build lib/ + full 53-test suite
npm run check

# Inspect any persisted DSH JSONL session log offline (0 LLM tokens)
npm run inspect -- /path/to/session.jsonl --timeline
npm run inspect -- /path/to/session.jsonl --json

# Enable live structured single-line traces
DSH_ATTENTION_CONTEXT_DEBUG=1 pnpm dsh web --patch /abs/path/to/dsh-attention-context/cordis.patch.yml
```
