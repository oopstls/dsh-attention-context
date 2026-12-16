# dsh-attention-context

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

English | [中文](README.zh.md) · [Architecture Guide](docs/architecture.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) plugin that **lets the model itself decide how its context is partitioned — what stays verbatim and what gets folded into a summary** — so the context stays clean and relevant throughout long tasks.

## Why

During long tasks, an agent's context keeps piling up: large files that were read once and never needed again, errors that have already been fixed, exploratory command output. None of it goes away on its own, and all of it keeps competing for the model's attention.

The usual remedy is "compact when full": once the window is nearly exhausted, everything before a cutoff is squashed into one summary. That approach has three problems:

- **It comes too late** — the model has already been working through a lot of noise before it triggers.
- **It treats everything alike** — critical specs and throwaway logs are compressed together and hard to recover.
- **It is one-way** — once compacted, the originals are gone and lost details stay lost.

dsh-attention-context takes a different route: **instead of compressing mechanically at a fixed threshold, it hands the judgement of "what still deserves attention" back to the model.**

## Design

### 1. The model decides how to partition

At natural points (a phase of work finishes, the context grows by a certain amount, or a turn ends) the plugin issues a background *tidy* call. That call **reuses the exact same prefix as the live conversation** and only appends a short instruction at the end, so nearly all of its input **hits the provider's prompt cache** and the extra cost is small.

The model reviews the steps that are not folded yet (the *open steps*) and picks only the stretches that are finished to fold into blocks. Work in progress, a spec being followed, or code under comparison can simply be left alone: those steps stay verbatim and open, and the next tidy considers them again. A tidy does not have to cover the newest steps and never freezes what it leaves unfolded. If, while the tidy runs, the agent edits the same file again or hits the same failure again, that fold is dropped and the stretch stays verbatim.

A folded placeholder holds the conclusion (Summary), facts that must stay exact (Keep — paths, versions, key numbers), unfinished items (Open), plus tool activity and file changes counted by the plugin itself. The model may also point at up to 4 excerpts to keep word for word — by step, call, and line range or start/end anchors — and the plugin copies them from the originals, so the model does not have to write them out. Anything the user said inside the block is **quoted word for word** and never rewritten by a model.

### 2. Originals are always recoverable

Folding only changes what the model *sees*, not what *happened*. Every original record stays in DSH's append-only session log. The model can call `context_recall` at any time to read a block back — by keyword, by step range, or page by page. For blocks produced by multi-level compaction it can browse the child-block directory first and drill down, or penetrate straight to the leaf originals.

### 3. Existing caches are preserved

Routine tidying **only touches steps added since the last pass**; blocks that already exist are not rewritten. The conversation prefix stays stable, so subsequent requests keep hitting the cache.

### 4. Global compaction as a safety net

If the context still approaches the window limit, the plugin takes over DSH's compaction engine (`ctx.compaction`). Unlike conventional compaction, it can split history into **multiple** compacted blocks and lets the model **keep critical blocks verbatim**. It also guards against failure modes: a safe threshold derived from the physical window, automatic compact-and-retry when the API reports the context is too long, pre-compaction before switching to a smaller-window model, and deterministic fallbacks when the compaction model fails — so a session never gets stuck on context size. The built-in `/compact` command is handled by this plugin as well.

The automatic threshold is the smaller of the window fraction and `compactCapTokens` (400K by default), so a very large window does not let the context grow without bound. The model can call `context_compact` to ask for an early re-organization, and with `rotRetidy` on, the plugin does one itself when recent steps show signs of losing track (the same failure again and again, or the same file looked at repeatedly without a change). This is off by default; see the evaluation below.

## Effect

**Primary benefit: context quality.** What remains in context is what still matters for the task at hand; finished work leaves behind only its conclusions. The model no longer has to dig through ever-growing history, so it stays focused and is less likely to forget constraints, repeat mistakes, or drift from the goal late in a long task.

**Secondary benefit: it can save tokens — but not always.** Each tidy pass is an extra model call. Most of its input is cached, but its output and any uncached input are real cost. The savings from folding accumulate on every later request, so:

- **Short tasks:** tidying may cost more than it saves; total usage stays flat or rises slightly.
- **Long tasks:** every step sends far less folded-away content, savings compound with the number of steps, and total usage usually drops noticeably.

In the v2 evaluation (maintaining an order/inventory service through 30 tickets with 99 hidden tests, DeepSeek V4.1 Flash, 2 runs per arm), the no-plugin baseline peaked at 420–560K context. v0.9.0 scored the same as the baseline (97/99) and cost about 22% less at DeepSeek prices and about 40% less at Sonnet prices (v0.8.0: 13% and 30%). On short and medium tasks that stay under about 400K, the plugin costs the same or slightly more. With only 2 runs per arm, the percentages show direction only. Details (Chinese): [docs/eval-v2-results.zh.md](docs/eval-v2-results.zh.md).

To keep this accounting transparent, the Web UI shows both "context saved by folding" and "extra tokens spent on tidying/compaction", with cached and truly billed portions shown separately.

## Installation

**From GitHub** (the repository ships prebuilt `lib/`, so no build-script permission is needed):

```sh
dsh plugin --profile <profile> add github:oopstls/dsh-attention-context
```

Or open **Plugins → Add plugin** in the Web UI and enter `github:oopstls/dsh-attention-context`.

**Load directly from a DSH source checkout** (without installing):

```sh
pnpm dsh web --patch /abs/path/to/dsh-attention-context/cordis.patch.yml
```

> [!NOTE]
> This plugin owns `ctx.compaction`; its install patch disables DSH's bundled `compaction-basic` automatically.

## Usage

Nothing is required after installation — the plugin works in the background. To observe or intervene:

### Web UI

Open the **Attention Context** tab of a session to see:

- current context usage and how far it is from the global compaction line;
- how the whole session is partitioned (by token share or by step order);
- tokens saved by folding, extra tokens spent, and cache hit rates;
- each block's summary, kept facts, and tool activity, with buttons to view or search originals and fold manually;
- quick **Run tidy** and **Compact** actions in the header.

The page follows the width of DSH's conversation column as you resize it.

### `/attention` command

Runs in chat with zero model tokens:

| Command | Purpose |
|---|---|
| `/attention` | Session overview: blocks, savings, and spend |
| `/attention strategy` | Active tidy and compaction strategy |
| `/attention B2` | Details of one block |
| `/attention recall B2 [--deep] [query]` | View or search a block's originals |
| `/attention fold B2` | Fold a verbatim block now |
| `/attention fold 12-18` | Fold a stretch of open steps now |
| `/attention tidy` | Tidy newly added steps now |
| `/compact` | Run global compaction now |

### Tools available to the model

| Tool | Purpose |
|---|---|
| `context_tidy` | Trigger tidying after finishing a phase of work (no step range required) |
| `context_recall` | Read back the originals of a folded or compacted block |
| `context_blocks` | List all blocks and the open steps |
| `context_compact` | Ask for an early re-organization of history (no-op below `rotMinTokens`) |

## Configuration

Every field has a default and rarely needs changing. Override them in your profile's `cordis.patch.yml` under `id: attention-context`.

| Field | Default | Description |
|---|---|---|
| `backgroundTidy` | `true` | Enable background tidying |
| `tidyEveryTokens` | `50000` | Tidy when context grows by this much within a turn (`0` disables) |
| `idleTidyTokens` | `4000` | Tidy at turn end when this much was added (`0` disables) |
| `tidyMaxTokens` | `16000` | Output cap of one tidy call (reasoning included) |
| `compactRatio` | `0.7` | Trigger global compaction at this fraction of the window (`0` disables automatic trigger) |
| `compactTargetRatio` | `0.55` | Target size after compaction, as a fraction of the trigger threshold |
| `compactKeepRatio` | `0.1` | Fraction of the newest content kept verbatim during compaction |
| `compactHeadroomTokens` | `32768` | Safety headroom reserved when computing the compaction threshold |
| `compactMaxTokens` | `32000` | Output cap of one compaction call (reasoning included) |
| `compactCapTokens` | `400000` | Absolute cap on the automatic compaction threshold (tokens) |
| `rotRetidy` | `false` | Re-organize history early when signs of context rot appear |
| `rotMinTokens` | `120000` | Minimum context size for an early re-organization (including `context_compact`) |
| `maxOverflowRetries` | `2` | Max automatic retries when the provider reports the context is too long |
| `recallMaxTokens` | `20000` | Token budget of one recall page |
| `recallCollapseSteps` | `10` | Collapse bookkeeping-only steps to one line after N steps (`0` disables) |
| `stepFooter` | `true` | Tag tool results with step numbers so tidy calls can locate boundaries precisely |
| `preserveSourceKinds` | `['user', 'user-question-reply', 'compact-checkpoint']` | Message sources always kept word for word, never rewritten by a model |
| `envProbes` | `['git']` | Environment probes run before each step to record environment changes in summaries |
| `debug` | `false` | Emit debug traces (or set `DSH_ATTENTION_CONTEXT_DEBUG=1`) |

## Development

```sh
npm run check                                  # typecheck + build + all tests
npm run inspect -- /path/to/session.jsonl      # replay any session log offline and inspect its blocks
```

See the [Architecture Guide](docs/architecture.md) for the module map, state machine, and internal invariants.

## License

MIT
