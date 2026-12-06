# dsh-attention-context

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

English | [中文](README.zh.md) · [Architecture Guide](docs/architecture.md)

Model-driven **Attention Context** manager and `CompactionEngine` (`ctx.compaction`) for [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Built as a standalone plugin without modifying DSH source code.

## Core Design (v0.8.0)

- **Unified All-Blocks Model (`unfolded` / `folded` + historical `absorbed`)**: All organized history is seamlessly partitioned into contiguous blocks — no `candidate`, `queued`, `high/medium/low` importance tiers, payback formulas, or veto delays.
- **Dual-Track Step Anchoring**: A single `[step N]` content block is appended only to the **last** root tool result of each tool-calling step (zero parallel duplication), while text-only turn-closing replies are anchored naturally in tidy/compaction instructions without `tool_call_id` dependency. The main model only sees a minimal `context_tidy` trigger tool (no step numbers required).
- **Incremental Background Tidy**: Shares the exact conversation prefix (prompt cache hit) and strictly organizes **newly added steps after `organizedThroughStep`**, leaving earlier `unfolded` blocks untouched to preserve prefix caches. Folds land immediately before the next step.
- **Owned `CompactionEngine` (`ctx.compaction`) with 7 High-Availability Safeguards**: Disables stock `compaction-basic` via `cordis.patch.yml`, supports **multi-block global compaction** (forming multiple checkpoints while keeping critical blocks unfolded verbatim), enforces physical window bounds (`window - maxTokens - headroom`), handles `CONTEXT_WINDOW_EXCEEDED` auto-retry, model-switch pre-check, `toolResultPruner` integration, 3-tier deterministic fallback (L1 multi-block LLM → L2 target convergence → L3 zero-LLM fallback), non-deadlocking background job annotations, and full `/compact` support.
- **Multi-Level Recall (`context_recall`)**: Supports single `block` or batch `blocks: [...]`, smart `query` matching-line excerpts, and model-controlled `deep: boolean` (`false` returns covered child block summaries for layered drill-down; `true` penetrates to leaf originals).
- **Zero-LLM Human Controls**: Web UI **Attention context** tab and `/attention` slash command (`status`, `strategy`, `show`, `recall [--deep]`, `fold`, `tidy`). Fork subagents retain natural inherited block visibility and independent spend accounting.

## Installation

```sh
# Install directly from GitHub (ships prebuilt lib/, no build-script permission required)
dsh plugin --profile <profile> add github:oopstls/dsh-attention-context
```

## Verification

```sh
npm run check                                       # strict typecheck + build + all tests
npm run inspect -- /path/to/session.v4.jsonl.zstd   # replay and inspect any session log
```
