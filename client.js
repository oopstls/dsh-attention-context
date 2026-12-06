/**
 * Web client plugin for `dsh-attention-context` (v0.8.0).
 *
 * Designed from first principles to integrate natively with DSH's conversation host:
 * - Dynamic width: tracks `--dsh-chat-content-width` and `--dsh-composer-side-clearance`
 *   so dragging DSH's width handles or resizing split panes scales the entire view in lockstep.
 * - Native scroll & theme: rides DSH's outer `[data-conversation-scroll]` container on
 *   `var(--dsw-alias-bg-base)` with `@container` responsive breakpoints and DSH font-size tokens.
 * - Clear information hierarchy:
 *   1. Sticky control bar (live count, context pressure, main cache, Run tidy / Compact / Strategy).
 *   2. Context occupancy gauge (with global compaction threshold marker) + Attention Map
 *      (switchable between Token share vs Step order, horizontally scrollable for long sessions).
 *   3. Transparent Token ROI & Spend Ledger: folded net savings + main session cache hit rate
 *      alongside extra auxiliary spend broken down into cached input (cheap) vs real uncached spend
 *      (uncached input + output) with a visual split bar and real-spend total.
 *   4. Decluttered block cards (unfolded blocks show current verbatim token occupancy; folded
 *      blocks show compression ratio; multi-level compacted blocks support in-place child drill-down,
 *      explicit "Child directory" vs "Deep originals" actions, safe query highlighting, and paging).
 *
 * Uses only React (host-provided) and DSH `--dsw-alias-*` / `--dsh-*` CSS tokens. Zero extra deps.
 */
window.__ModuleLoader__.load({
  id: 'dsh-attention-context',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useMemo } = React

    const NS = 'attentionContext'
    const VIEW_ID = 'attention-context'

    const en = {
      'view.tab': 'Attention Context',
      'bar.activeCount': '{n} active block(s)',
      'bar.empty': 'No blocks yet',
      'bar.context': 'Context {used} / {win}',
      'bar.step': 'Step {step}',
      'bar.cache': 'Cache {pct}',
      'action.tidy': 'Run tidy',
      'action.compact': 'Compact',
      'action.strategy': 'Strategy',
      'action.running': 'Running…',
      'action.foldNow': 'Fold now',
      'action.originals': 'View originals',
      'action.searchOriginals': 'Search originals',
      'action.childDir': 'Child directory',
      'action.deepOriginals': 'Deep originals',
      'action.deepSearch': 'Deep search',
      'action.childRecall': 'Read originals',
      'action.locate': 'Locate',
      'action.nextPage': 'Load next page',
      'action.hide': 'Hide',
      'action.close': 'Close',
      'action.bookkeeping': 'Bookkeeping',
      'pressure.title': 'Context window & compaction line',
      'pressure.used': '{used} / {win} ({pct}%)',
      'pressure.trigger': 'Global compaction at {trigger} ({pct}%)',
      'pressure.unknown': 'Step {step} · window telemetry pending',
      'map.title': 'Attention map',
      'map.modeTokens': 'By tokens',
      'map.modeSteps': 'By steps',
      'map.range': 'Steps 1–{n}',
      'map.single': 'Step 1',
      'map.live': 'New',
      'map.liveSpan': 'Steps {from}–{to} · new unfolded tail',
      'map.liveSingle': 'Step {from} · new unfolded tail',
      'map.legendCompacted': 'Compacted',
      'map.legendFolded': 'Folded',
      'map.legendUnfolded': 'Unfolded',
      'map.legendLive': 'New tail',
      'roi.savedTitle': 'Context saved by folding',
      'roi.savedSub': 'Freed across {n} fold(s)/compaction(s); every later request sends less context.',
      'roi.savedZero': 'No blocks folded yet.',
      'roi.mainCache': 'Main session cache: {pct}% hit ({read} / {total} read · {miss} uncached)',
      'roi.mainCacheEmpty': 'Main session cache telemetry pending.',
      'roi.spendTitle': 'Extra spend for folding & compaction',
      'roi.spendCalls': '{total} call(s) ({tidy} tidy · {compact} compact)',
      'roi.spendZero': '0 extra LLM calls triggered yet.',
      'roi.cachedInput': 'Cached input',
      'roi.cachedHint': '{pct}% of aux input (low rate)',
      'roi.uncachedInput': 'Uncached input',
      'roi.uncachedHint': 'Real input cost',
      'roi.output': 'Output',
      'roi.outputHint': 'Uncacheable · real cost',
      'roi.realTotal': 'Real uncached spend: {real} (uncached in {inU} + out {out})',
      'roi.cachedTotal': 'Cached input: {cached} ({pct}% cache hit)',
      'roi.estimated': 'Estimated',
      'inherit.forkTitle': 'Forked session · inherited parent attention blocks',
      'inherit.forkSub': 'Steps 1–{steps} ({blocks} blocks) came from the parent session. Extra spend below counts only calls made after the fork.',
      'inherit.forkDivider': 'Fork boundary: steps 1–{steps} inherited from parent',
      'inherit.badge': 'Inherited',
      'filter.active': 'Active',
      'filter.inherited': 'Inherited',
      'filter.folded': 'Folded',
      'filter.unfolded': 'Unfolded',
      'filter.all': 'All history',
      'filter.searchPlaceholder': 'Filter blocks by title, summary, or file…',
      'strategy.title': 'Active attention & compaction strategy',
      'strategy.subtitle': 'All history partitions seamlessly into unfolded (verbatim) and folded (summary) blocks; routine tidy only touches new steps; this plugin owns ctx.compaction.',
      'strategy.forming.title': 'All-blocks & incremental tidy',
      'strategy.forming.model': 'Main model can trigger background tidying any time via context_tidy (no step numbers).',
      'strategy.forming.tidyOn': 'Background tidy organizes only new steps after the last pass (in-turn growth {growth} · turn-end {idle}), never re-folding older unfolded blocks to protect prompt cache.',
      'strategy.forming.tidyOff': 'Background tidy is off (in-conversation reminders only).',
      'strategy.forming.immediate': 'Folds land immediately before the next step — no payback guessing or veto delay.',
      'strategy.compaction.title': 'Owned compaction (ctx.compaction)',
      'strategy.compaction.on': 'Triggers at {pct}% of window (capped below window − maxTokens − {headroom} headroom), converging below {target}% while keeping the newest {keep}% verbatim.',
      'strategy.compaction.off': 'Automatic pressure compaction is off (overflow recovery & /compact remain active).',
      'strategy.compaction.multiblock': 'Multi-block compaction keeps critical blocks verbatim, backed by L1/L2/L3 deterministic fallback and up to {retries} automatic overflow retries.',
      'strategy.safety.title': 'Safety & multi-level recall',
      'strategy.safety.quotes': 'User instructions are quoted verbatim at placeholder tops and carried across nested folds & compactions.',
      'strategy.safety.recall': 'Multi-level recall (page budget {tokens}): default shows covered child blocks; deep mode penetrates leaf originals.',
      'strategy.safety.collapse': 'Bookkeeping steps collapse to one line after {steps} steps.',
      'strategy.on': 'ON',
      'strategy.off': 'OFF',
      'status.compacted': 'Compacted',
      'status.folded': 'Folded',
      'status.unfolded': 'Unfolded',
      'status.absorbed': 'Absorbed',
      'author.model': 'model',
      'author.tidy': 'tidy',
      'author.harness': 'compactor',
      'author.user': 'manual',
      'trigger.tidy': 'tidy',
      'trigger.global': 'global',
      'trigger.overflow': 'overflow',
      'trigger.manual': '/compact',
      'trigger.forced': 'manual',
      'trigger.recall': 'bookkeeping',
      'span.single': 'Step {from}',
      'span.range': 'Steps {from}–{to}',
      'card.saved': '−{tokens}',
      'card.verbatimTokens': '~{tokens} verbatim',
      'card.verbatimNote': 'Kept verbatim in current context (~{tokens} tokens)',
      'card.verbatimNoteSimple': 'Kept verbatim in current context',
      'card.compression': '{before} → {after} (−{pct}%)',
      'card.recalled': 'recalled ×{n}',
      'card.userQuotes': '{n} user quote(s)',
      'card.absorbedInto': 'in {id}',
      'card.childrenTitle': 'Covered child blocks ({n}) — click to inspect in place',
      'card.metaBy': 'by {author}',
      'card.metaTrigger': 'trigger: {trigger}',
      'field.summary': 'Summary seen by the model',
      'field.keep': 'Kept verbatim facts',
      'field.open': 'Open items',
      'field.activity': 'Activity & changes',
      'field.toolsSummary': '{steps} step(s) · {tools} tool call(s)',
      'field.toolsFailed': '{n} failed',
      'field.evidence': 'Trigger',
      'field.note': 'Note',
      'field.queryPlaceholder': 'Search originals by keyword (Enter)…',
      'liveTail.title': 'New unfolded tail',
      'liveTail.desc': 'Latest steps kept verbatim until the next tidy pass.',
      'liveTail.tokens': '~{tokens} verbatim',
      'empty.title': 'No blocks partitioned yet',
      'empty.body': 'Finished steps are automatically organized into unfolded and folded blocks as work progresses or when a turn ends. Click "Run tidy" above or run /attention in chat (0 LLM tokens).',
      'empty.filtered': 'No blocks match the current filter.',
      'empty.resetFilter': 'Show active blocks',
      'cmd.unavailable': 'Command execution is not available in this view.',
    }

    const zh = {
      'view.tab': '注意力上下文',
      'bar.activeCount': '{n} 个生效块',
      'bar.empty': '尚未分块',
      'bar.context': '上下文 {used} / {win}',
      'bar.step': '步骤 {step}',
      'bar.cache': '主缓存 {pct}',
      'action.tidy': '立即整理',
      'action.compact': '全局压缩',
      'action.strategy': '策略',
      'action.running': '执行中…',
      'action.foldNow': '手动折叠',
      'action.originals': '查看原文',
      'action.searchOriginals': '检索原文',
      'action.childDir': '查看子块目录',
      'action.deepOriginals': '穿透查底层原文',
      'action.deepSearch': '穿透检索底层',
      'action.childRecall': '查看原文',
      'action.locate': '定位',
      'action.nextPage': '加载下一页',
      'action.hide': '收起',
      'action.close': '关闭',
      'action.bookkeeping': '含簿记块',
      'pressure.title': '上下文水位与全局压缩线',
      'pressure.used': '已用 {used} / {win}（{pct}%）',
      'pressure.trigger': '全局压缩线 {trigger}（{pct}%）',
      'pressure.unknown': '当前步骤 {step} · 等待窗口统计',
      'map.title': '注意力分块分布',
      'map.modeTokens': '按 Token 占比',
      'map.modeSteps': '按步骤',
      'map.range': '步骤 1–{n}',
      'map.single': '步骤 1',
      'map.live': '新增',
      'map.liveSpan': '步骤 {from}–{to} · 新增待整理',
      'map.liveSingle': '步骤 {from} · 新增待整理',
      'map.legendCompacted': '全局压缩',
      'map.legendFolded': '已折叠',
      'map.legendUnfolded': '展开原文',
      'map.legendLive': '新增待整理',
      'roi.savedTitle': '折叠净节省上下文',
      'roi.savedSub': '来自 {n} 次折叠/压缩，后续每步请求持续少发这部分上下文。',
      'roi.savedZero': '尚未落地任何折叠。',
      'roi.mainCache': '主会话缓存命中：{pct}%（命中 {read} / 总计 {total} · 未命中 {miss}）',
      'roi.mainCacheEmpty': '暂无主会话缓存命中数据。',
      'roi.spendTitle': '为了折叠/压缩额外花费',
      'roi.spendCalls': '共 {total} 次调用（整理 {tidy} · 压缩 {compact}）',
      'roi.spendZero': '尚未产生额外整理/压缩调用。',
      'roi.cachedInput': '命中缓存输入',
      'roi.cachedHint': '占额外输入 {pct}%（低价）',
      'roi.uncachedInput': '未命中输入',
      'roi.uncachedHint': '真实输入消耗',
      'roi.output': '模型输出',
      'roi.outputHint': '不可缓存 · 真实消耗',
      'roi.realTotal': '真实未缓存消耗合计：{real}（未命中输入 {inU} + 输出 {out}）',
      'roi.cachedTotal': '命中缓存输入：{cached}（缓存命中率 {pct}%）',
      'roi.estimated': '估算',
      'inherit.forkTitle': 'Fork 子会话 · 已继承主会话上下文块',
      'inherit.forkSub': '步骤 1–{steps}（共 {blocks} 个块）继承自主会话。下方「额外花费」仅统计分叉后子会话自身的调用。',
      'inherit.forkDivider': '分叉点：步骤 1–{steps} 继承自主会话',
      'inherit.badge': '继承自主会话',
      'filter.active': '当前生效',
      'filter.inherited': '继承自主会话',
      'filter.folded': '已折叠',
      'filter.unfolded': '展开原文',
      'filter.all': '全部历史',
      'filter.searchPlaceholder': '搜索块标题、摘要或文件…',
      'strategy.title': '当前注意力分块与压缩策略',
      'strategy.subtitle': '全部历史无缝划分为「已折叠」与「展开原文」两类块；日常整理仅处理新增步骤；本插件直接接管 ctx.compaction。',
      'strategy.forming.title': '全部分块与后台整理',
      'strategy.forming.model': '主模型可通过无参工具 context_tidy 随时触发后台整理。',
      'strategy.forming.tidyOn': '后台整理仅针对上次整理后的新增步骤（单轮增长 {growth} 或回合结束 {idle} 触发），不回头折旧的展开块以保护前缀缓存。',
      'strategy.forming.tidyOff': '后台整理已关闭（仅对话内提醒）。',
      'strategy.forming.immediate': '整理结果在下一步前直接落地，无需缓存回本猜测或缓冲等待。',
      'strategy.compaction.title': '接管全局压缩（ctx.compaction）',
      'strategy.compaction.on': '窗口达 {pct}%（且不超 window − maxTokens − {headroom} 安全余量）触发，压缩目标 {target}%，保留最近 {keep}% 原文。',
      'strategy.compaction.off': '自动压力压缩已关闭（溢出自动恢复与 /compact 仍可用）。',
      'strategy.compaction.multiblock': '支持多块压缩并保留关键原文块，配备三级确定性兜底与最多 {retries} 次溢出自动重试。',
      'strategy.safety.title': '防丢失与多层召回',
      'strategy.safety.quotes': '块内用户原话逐字保留在占位开头，跨嵌套折叠与全局压缩永不丢失。',
      'strategy.safety.recall': '多层精确召回（单页上限 {tokens}）：默认展示子块摘要目录，穿透模式可直达底层原文。',
      'strategy.safety.collapse': '纯簿记步骤在 {steps} 步后自动收起为单行。',
      'strategy.on': '开启',
      'strategy.off': '关闭',
      'status.compacted': '全局压缩',
      'status.folded': '已折叠',
      'status.unfolded': '展开原文',
      'status.absorbed': '已并入',
      'author.model': '模型',
      'author.tidy': '后台整理',
      'author.harness': '压缩引擎',
      'author.user': '手动',
      'trigger.tidy': '后台整理',
      'trigger.global': '全局压缩',
      'trigger.overflow': '溢出恢复',
      'trigger.manual': '/compact',
      'trigger.forced': '手动折叠',
      'trigger.recall': '簿记收起',
      'span.single': '步骤 {from}',
      'span.range': '步骤 {from}–{to}',
      'card.saved': '省 {tokens}',
      'card.verbatimTokens': '占 ~{tokens} 原文',
      'card.verbatimNote': '当前以原文保留在模型上下文中（约 {tokens} tokens）',
      'card.verbatimNoteSimple': '当前以原文保留在模型上下文中',
      'card.compression': '{before} → {after}（−{pct}%）',
      'card.recalled': '已取回 ×{n}',
      'card.userQuotes': '原话 ×{n}',
      'card.absorbedInto': '已并入 {id}',
      'card.childrenTitle': '已并入的子块（{n}）· 点击就地展开摘要或查看原文',
      'card.metaBy': '来源：{author}',
      'card.metaTrigger': '触发：{trigger}',
      'field.summary': '模型当前看到的摘要',
      'field.keep': '逐字保留的关键事实',
      'field.open': '未完成事项',
      'field.activity': '步骤活动与变更',
      'field.toolsSummary': '{steps} 步 · {tools} 次工具调用',
      'field.toolsFailed': '{n} 次失败',
      'field.evidence': '触发依据',
      'field.note': '系统说明',
      'field.queryPlaceholder': '输入关键词检索原文（回车执行）…',
      'liveTail.title': '新增展开区（待下次整理）',
      'liveTail.desc': '最新步骤以原文保留，下次整理时将自动划分入块。',
      'liveTail.tokens': '约 {tokens} 原文',
      'empty.title': '当前会话尚未完成首轮分块',
      'empty.body': '随着对话推进或回合结束，历史步骤会自动无缝划分为展开原文块与已折叠块。也可点击右上角「立即整理」或在聊天中输入 /attention（零模型消耗）。',
      'empty.filtered': '当前筛选条件下没有匹配的上下文块。',
      'empty.resetFilter': '查看当前生效的块',
      'cmd.unavailable': '当前视图不支持执行命令。',
    }

    const STYLES = `
.dac-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  min-height: 100%;
  box-sizing: border-box;
  container-type: inline-size;
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
  color: var(--dsw-alias-label-primary, #1f2328);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.5;
}
.dac-col {
  width: 100%;
  max-width: var(--dsh-chat-content-width, 748px);
  margin: 0 auto;
  padding-inline: var(--dsh-composer-side-clearance, 16px);
  box-sizing: border-box;
}
.dac-bar {
  position: sticky;
  top: 0;
  z-index: 4;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: color-mix(in srgb, var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff)) 90%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
.dac-bar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  min-height: 40px;
  padding-block: 6px;
}
.dac-bar-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 10px;
  min-width: 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-metric {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.dac-metric-strong {
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
.dac-sep {
  color: var(--dsw-alias-border-l4, rgba(128, 128, 128, 0.35));
  user-select: none;
}
.dac-bar-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.dac-toolbtn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #57606a);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dac-toolbtn:hover:not(:disabled) {
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.dac-toolbtn[aria-pressed='true'] {
  color: var(--dsw-alias-state-business-primary, #2563eb);
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.1));
}
.dac-toolbtn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dac-toolbtn:focus-visible, .dac-btn:focus-visible, .dac-seg:focus-visible, .dac-tab:focus-visible, .dac-mode-btn:focus-visible {
  outline: 1.5px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #2563eb));
  outline-offset: 1px;
}
.dac-main {
  padding-top: 14px;
  padding-bottom: 28px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dac-toast {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  font-size: 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.06));
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-toast-err {
  border-color: var(--dsw-alias-state-error-primary, #dc2626);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.dac-fork-banner {
  padding: 10px 14px;
  border-radius: 10px;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 32%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 7%, transparent);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dac-fork-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-fork-sub {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-panel {
  padding: 12px 14px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.04));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dac-pressure {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dac-pressure-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 12px;
}
.dac-pressure-title {
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-pressure-stats {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-gauge {
  position: relative;
  height: 8px;
  width: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14));
  overflow: visible;
}
.dac-gauge-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #2563eb);
  transition: width 180ms ease;
}
.dac-gauge-fill-warn {
  background: var(--dsw-alias-state-warn-primary, #d97706);
}
.dac-gauge-fill-high {
  background: var(--dsw-alias-state-error-primary, #dc2626);
}
.dac-gauge-marker {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-state-warn-label, #b45309);
  pointer-events: none;
}
.dac-divider {
  height: 0.5px;
  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.dac-map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 12px;
}
.dac-map-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.dac-map-title {
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-map-range {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-mode-group {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 7px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
}
.dac-mode-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #57606a);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;
}
.dac-mode-btn[aria-pressed='true'] {
  background: var(--dsw-alias-state-business-tertiary, rgba(37, 99, 235, 0.12));
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-map-track {
  display: flex;
  align-items: stretch;
  gap: 3px;
  min-height: 28px;
  width: 100%;
  overflow-x: auto;
  scrollbar-width: thin;
  padding-bottom: 2px;
}
.dac-seg {
  appearance: none;
  border: 0.5px solid transparent;
  border-radius: 5px;
  padding: 0 7px;
  min-width: 34px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: filter 120ms ease;
}
.dac-seg:hover { filter: brightness(0.94); }
.dac-seg-active { box-shadow: inset 0 0 0 1.5px var(--dsw-alias-state-business-primary, #2563eb); }
.dac-seg-compacted {
  background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 15%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 30%, transparent);
  color: var(--dsw-alias-state-done-primary, #7c3aed);
}
.dac-seg-folded {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 15%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 30%, transparent);
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.dac-seg-unfolded {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 14%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 28%, transparent);
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-seg-live {
  background: transparent;
  border: 1px dashed var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.35));
  color: var(--dsw-alias-label-tertiary, #6b7280);
  cursor: default;
}
.dac-fork-divider {
  flex: none;
  width: 3px;
  border-radius: 2px;
  background: var(--dsw-alias-state-business-primary, #2563eb);
  margin: 0 2px;
}
.dac-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.dac-swatch {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  display: inline-block;
}
.dac-roi {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.38fr);
  gap: 10px;
}
@container (max-width: 620px) {
  .dac-roi { grid-template-columns: 1fr; }
}
.dac-roi-card {
  padding: 11px 14px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.04));
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.dac-roi-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-roi-hero {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.dac-roi-sub {
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-roi-foot {
  margin-top: auto;
  padding-top: 6px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #57606a);
  font-variant-numeric: tabular-nums;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.dac-split-bar {
  display: flex;
  height: 6px;
  width: 100%;
  border-radius: 999px;
  overflow: hidden;
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14));
  gap: 1px;
}
.dac-split-cached {
  background: var(--dsw-alias-state-success-primary, #16a34a);
}
.dac-split-uncached {
  background: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-split-output {
  background: var(--dsw-alias-state-warn-primary, #d97706);
}
.dac-spend-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
@container (max-width: 440px) {
  .dac-spend-grid { grid-template-columns: 1fr; }
}
.dac-spend-cell {
  padding: 6px 8px;
  border-radius: 7px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dac-spend-cell-out {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 6%, var(--dsw-alias-bg-base, #ffffff));
}
.dac-spend-k {
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-spend-v {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-spend-v-cached { color: var(--dsw-alias-state-success-primary, #16a34a); }
.dac-spend-v-out { color: var(--dsw-alias-state-warn-label, #b45309); }
.dac-spend-hint {
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-real-strong {
  color: var(--dsw-alias-state-warn-label, #b45309);
  font-weight: 600;
}
.dac-strategy {
  padding: 13px 15px;
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.04));
}
.dac-strategy-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.dac-strategy-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-strategy-sub {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
  margin-top: 2px;
}
.dac-strategy-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
@container (max-width: 680px) {
  .dac-strategy-grid { grid-template-columns: 1fr; }
}
.dac-rule {
  padding: 10px 12px;
  border-radius: 8px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
}
.dac-rule-h {
  font-size: 12px;
  font-weight: 600;
  margin: 0 0 6px;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-rule-list {
  margin: 0;
  padding-left: 15px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-rule-list li { margin-bottom: 3px; }
.dac-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.dac-tabs {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.dac-tab {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #57606a);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dac-tab:hover {
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.dac-tab-active {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 10%, transparent);
  color: var(--dsw-alias-state-business-primary, #2563eb);
  font-weight: 500;
}
.dac-tab-count {
  font-size: 11px;
  opacity: 0.78;
  font-variant-numeric: tabular-nums;
}
.dac-search {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
@container (max-width: 560px) {
  .dac-search { margin-left: 0; width: 100%; }
  .dac-search .dac-input { flex: 1 1 160px; }
}
.dac-input {
  height: 26px;
  padding: 0 9px;
  border-radius: var(--dsw-radius-sm, 6px);
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  background: var(--dsw-alias-bg-base, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
  font-size: 12px;
  min-width: 160px;
  box-sizing: border-box;
}
.dac-input:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-check {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
  cursor: pointer;
  user-select: none;
}
.dac-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.dac-card {
  border-radius: 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.04));
  transition: border-color 120ms ease, background-color 120ms ease;
  overflow: hidden;
}
.dac-card:hover {
  border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16));
}
.dac-card-open {
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, #ffffff));
  border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.18));
}
.dac-card-absorbed {
  opacity: 0.78;
}
.dac-card-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 11px 14px;
  cursor: pointer;
}
.dac-card-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.dac-card-right {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dac-id {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dac-span {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
}
.dac-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.dac-tag-compacted {
  background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 12%, transparent);
  color: var(--dsw-alias-state-done-primary, #7c3aed);
}
.dac-tag-folded {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 12%, transparent);
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.dac-tag-unfolded {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 12%, transparent);
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-tag-absorbed, .dac-tag-neutral {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-tag-saved {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 11%, transparent);
  color: var(--dsw-alias-state-success-primary, #16a34a);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
}
.dac-tag-verbatim {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 9%, transparent);
  color: var(--dsw-alias-state-business-primary, #2563eb);
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
}
.dac-tag-inherited {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 13%, transparent);
  color: var(--dsw-alias-state-business-primary, #2563eb);
}
.dac-chevron {
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  width: 14px;
  text-align: center;
}
.dac-card-title {
  font-size: var(--dsh-content-font-size, 14px);
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  line-height: 1.4;
}
.dac-preview {
  margin: 0;
  font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #57606a);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dac-body {
  padding: 12px 14px 14px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.dac-meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-meter-track {
  flex: 1 1 120px;
  max-width: 220px;
  height: 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 18%, transparent);
  overflow: hidden;
}
.dac-meter-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-state-success-primary, #16a34a);
}
.dac-sec-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  margin-bottom: 4px;
}
.dac-sec-text {
  font-size: 12.5px;
  color: var(--dsw-alias-label-primary, inherit);
  white-space: pre-wrap;
  word-break: break-word;
}
.dac-callout-keep {
  padding: 8px 11px;
  border-radius: 6px;
  border-left: 2.5px solid var(--dsw-alias-state-business-primary, #2563eb);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 6%, transparent);
}
.dac-callout-open {
  padding: 8px 11px;
  border-radius: 6px;
  border-left: 2.5px solid var(--dsw-alias-state-warn-primary, #d97706);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 7%, transparent);
}
.dac-changes {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 5px;
}
.dac-file-chip {
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--dsw-alias-markdown-inline-code, rgba(128, 128, 128, 0.08));
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-children {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--dsw-alias-card-fill, rgba(128, 128, 128, 0.05));
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.dac-child-box {
  border-radius: 6px;
  border: 0.5px solid transparent;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.dac-child-box-open {
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
}
.dac-child-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  padding: 5px 7px;
  border-radius: 6px;
  cursor: pointer;
}
.dac-child-row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.dac-child-detail {
  padding: 6px 10px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 12px;
}
.dac-child-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.dac-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--dsw-radius-sm, 6px);
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.14));
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, #ffffff));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.dac-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, 0.22));
}
.dac-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dac-btn-accent {
  border-color: var(--dsw-alias-state-business-primary, #2563eb);
  color: var(--dsw-alias-state-business-primary, #2563eb);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 7%, transparent);
}
.dac-btn-accent:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 14%, transparent);
}
.dac-btn-sm {
  height: 23px;
  padding: 0 8px;
  font-size: 11.5px;
}
.dac-recall-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 8px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.08));
}
.dac-recall-input {
  flex: 1 1 180px;
}
.dac-pre-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dac-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-markdown-code-block, rgba(128, 128, 128, 0.06));
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary, inherit);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 360px;
  overflow: auto;
}
.dac-mark {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 28%, transparent);
  color: inherit;
  border-radius: 2px;
  padding: 0 1px;
}
.dac-live-tail {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px dashed var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.28));
  background: transparent;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-empty {
  padding: 26px 20px;
  border-radius: 10px;
  border: 1px dashed var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.25));
  text-align: center;
  color: var(--dsw-alias-label-secondary, #57606a);
}
.dac-empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  margin-bottom: 6px;
}
`

    function fmtTokens(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '0'
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
      if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
      return String(Math.round(n))
    }

    function fill(template, vars) {
      return String(template).replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : String(vars[k])))
    }

    /** Safely highlight search terms inside recalled plain text without HTML injection. */
    function renderHighlightedText(text, query) {
      const trimmed = (query ?? '').trim()
      if (!trimmed) return text
      const terms = trimmed.split(/\s+/u).filter(t => t.length >= 2)
      if (terms.length === 0) return text
      const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
      const re = new RegExp(`(${escaped.join('|')})`, 'giu')
      const parts = String(text).split(re)
      if (parts.length <= 1) return text
      return parts.map((part, idx) => (idx % 2 === 1
        ? h('mark', { key: idx, className: 'dac-mark' }, part)
        : part))
    }

    /** Extract next offset from a recall page footer if more messages remain. */
    function parseNextOffset(text) {
      const m = /"offset"\s*:\s*(\d+)/u.exec(String(text))
      return m ? Number(m[1]) : null
    }

    /** Build contiguous timeline segments over steps 1..currentStep, optionally weighted by token footprint. */
    function buildTimelineSegments(activeBlocks, currentStep, forkThroughStep, tailTokens) {
      if (currentStep <= 0) return []
      const sorted = activeBlocks.slice().sort((a, b) => a.from - b.from || a.to - b.to)
      const raw = []
      let cursor = 1
      const pushLive = (from, to, isTail) => {
        const stepCount = Math.max(1, to - from + 1)
        const estTok = isTail && typeof tailTokens === 'number' && tailTokens > 0 ? tailTokens : stepCount * 400
        if (forkThroughStep && forkThroughStep >= from && forkThroughStep < to) {
          raw.push({ kind: 'live', from, to: forkThroughStep, tokens: Math.round(estTok * ((forkThroughStep - from + 1) / stepCount)), inherited: true, key: `live-${from}-${forkThroughStep}` })
          raw.push({ kind: 'live', from: forkThroughStep + 1, to, tokens: Math.round(estTok * ((to - forkThroughStep) / stepCount)), key: `live-${forkThroughStep + 1}-${to}` })
        } else {
          raw.push({ kind: 'live', from, to, tokens: estTok, inherited: Boolean(forkThroughStep && to <= forkThroughStep), key: `live-${from}-${to}` })
        }
      }
      for (const b of sorted) {
        const start = Math.max(1, b.from)
        const end = Math.min(currentStep, b.to)
        if (end < cursor) continue
        if (start > cursor) pushLive(cursor, start - 1, false)
        const kind = b.auto === 'global'
          ? 'compacted'
          : b.status === 'folded'
            ? 'folded'
            : 'unfolded'
        const tokens = typeof b.currentTokens === 'number' && b.currentTokens > 0
          ? b.currentTokens
          : typeof b.placeholderTokens === 'number' && b.placeholderTokens > 0
            ? b.placeholderTokens
            : Math.max(1, end - start + 1) * 300
        raw.push({ kind, from: Math.max(start, cursor), to: end, tokens, block: b, inherited: b.inherited === true, key: b.id })
        cursor = Math.max(cursor, end + 1)
      }
      if (cursor <= currentStep) pushLive(cursor, currentStep, true)
      if (!forkThroughStep || forkThroughStep >= currentStep) return raw
      const withDivider = []
      let inserted = false
      for (const seg of raw) {
        if (!inserted && seg.from > forkThroughStep) {
          withDivider.push({ kind: 'fork-divider', from: forkThroughStep, to: forkThroughStep, tokens: 0, key: 'fork-divider' })
          inserted = true
        }
        withDivider.push(seg)
      }
      return withDivider
    }

    function AttentionContextView(props) {
      const { useProjection, t, runCommand } = props
      const data = useProjection('attentionContext')
      const pressure = useProjection('contextPressure')

      const [showStrategy, setShowStrategy] = useState(false)
      const [mapMode, setMapMode] = useState('tokens')
      const [filter, setFilter] = useState('active')
      const [search, setSearch] = useState('')
      const [showBookkeeping, setShowBookkeeping] = useState(false)
      const [expanded, setExpanded] = useState({})
      const [expandedChildren, setExpandedChildren] = useState({})
      const [focusedId, setFocusedId] = useState(null)
      const [queries, setQueries] = useState({})
      const [outputs, setOutputs] = useState({})
      const [toast, setToast] = useState(null)
      const [busyKey, setBusyKey] = useState(null)

      const blocks = data?.blocks ?? []
      const currentStep = data?.currentStep ?? 0
      const totals = data?.totals ?? { blocks: 0, folded: 0, unfolded: 0, absorbed: 0, savedTokens: 0, recalls: 0 }
      const overhead = data?.overhead ?? { tidyCalls: 0, compactCalls: 0, inputCached: 0, inputUncached: 0, output: 0, estimatedCalls: 0 }
      const inheritance = data?.inheritance
      const strategy = data?.strategy
      const cache = data?.cache ?? { reported: 0, hits: 0, lastInput: 0, lastRead: 0 }

      const activeBlocks = useMemo(
        () => blocks.filter(b => b.auto !== 'recall' && b.status !== 'absorbed'),
        [blocks],
      )
      const inheritedBlocksCount = useMemo(
        () => blocks.filter(b => b.inherited === true && b.auto !== 'recall').length,
        [blocks],
      )
      const bookkeepingCount = useMemo(
        () => blocks.filter(b => b.auto === 'recall').length,
        [blocks],
      )
      const childrenByParent = useMemo(() => {
        const map = {}
        for (const b of blocks) {
          if (b.absorbedBy && b.auto !== 'recall') {
            if (!map[b.absorbedBy]) map[b.absorbedBy] = []
            map[b.absorbedBy].push(b)
          }
        }
        return map
      }, [blocks])

      const forkThroughStep = inheritance?.mode === 'fork' ? inheritance.throughStep : undefined
      const segments = useMemo(
        () => buildTimelineSegments(activeBlocks, currentStep, forkThroughStep, totals.tailTokens),
        [activeBlocks, currentStep, forkThroughStep, totals.tailTokens],
      )

      const auxCalls = (overhead.tidyCalls ?? 0) + (overhead.compactCalls ?? 0)
      const auxInputTotal = (overhead.inputCached ?? 0) + (overhead.inputUncached ?? 0)
      const auxRealSpend = (overhead.inputUncached ?? 0) + (overhead.output ?? 0)
      const auxGrandTotal = auxInputTotal + (overhead.output ?? 0)
      const auxCacheHitPct = auxInputTotal > 0 ? Math.round((overhead.inputCached / auxInputTotal) * 100) : null
      const foldCount = useMemo(
        () => blocks.filter(b => b.auto !== 'recall' && (b.status === 'folded' || (b.status === 'absorbed' && typeof b.savedTokens === 'number'))).length,
        [blocks],
      )

      const highestActiveTo = activeBlocks.reduce((m, b) => Math.max(m, b.to), 0)

      const visibleBlocks = useMemo(() => {
        const needle = search.trim().toLowerCase()
        return blocks.filter((b) => {
          if (!showBookkeeping && b.auto === 'recall') return false
          if (filter === 'active' && b.status === 'absorbed') return false
          if (filter === 'folded' && b.status !== 'folded') return false
          if (filter === 'unfolded' && b.status !== 'unfolded') return false
          if (filter === 'inherited' && b.inherited !== true) return false
          if (needle) {
            const hay = [b.id, b.title, b.summary, b.keep, b.open, ...(b.changes ?? [])]
              .filter(Boolean).join(' ').toLowerCase()
            if (!hay.includes(needle)) return false
          }
          return true
        })
      }, [blocks, showBookkeeping, filter, search])

      const tr = (key, vars) => (vars ? fill(t(key), vars) : t(key))

      const stepSpan = (b) => (b.from === b.to
        ? tr('span.single', { from: b.from })
        : tr('span.range', { from: b.from, to: b.to }))

      const statusLabel = (b) => (b.auto === 'global' && b.status === 'folded'
        ? t('status.compacted')
        : t(`status.${b.status}`))

      const statusTagClass = (b) => (b.auto === 'global' && b.status === 'folded'
        ? 'dac-tag-compacted'
        : `dac-tag-${b.status}`)

      const triggerLabel = (trigger) => {
        const k = `trigger.${trigger}`
        const v = t(k)
        return v === k ? trigger : v
      }

      const authorLabel = (by) => {
        const k = `author.${by}`
        const v = t(k)
        return v === k ? by : v
      }

      const exec = async (key, cmd, onSuccess) => {
        if (typeof runCommand !== 'function') {
          setToast({ ok: false, text: t('cmd.unavailable') })
          return
        }
        setBusyKey(key)
        try {
          const res = await runCommand(cmd)
          if (!res.ok) {
            setToast({ ok: false, text: res.text })
          } else if (onSuccess) {
            onSuccess(res.text)
          } else {
            setToast({ ok: true, text: res.text })
          }
        } finally {
          setBusyKey(null)
        }
      }

      const toggleCard = (id) => {
        setExpanded(prev => ({ ...prev, [id]: !prev[id] }))
        setFocusedId(id)
      }

      const toggleChild = (id) => {
        setExpandedChildren(prev => ({ ...prev, [id]: !prev[id] }))
      }

      const focusBlock = (id, ensureAll) => {
        if (ensureAll) setFilter('all')
        else if (filter !== 'active' && filter !== 'all') setFilter('active')
        setExpanded(prev => ({ ...prev, [id]: true }))
        setFocusedId(id)
        if (typeof document !== 'undefined') {
          const el = document.querySelector(`[data-dac-block="${id}"]`)
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
          }
        }
      }

      const runRecallFor = (id, opts) => {
        const query = (opts?.query ?? '').trim()
        const deep = opts?.deep === true
        const offset = opts?.offset ?? 0
        const flags = [deep ? '--deep' : '', offset > 0 ? `--offset=${offset}` : ''].filter(Boolean).join(' ')
        const cmd = `/attention recall ${id}${flags ? ` ${flags}` : ''}${query ? ` ${query}` : ''}`
        exec(`recall-${id}`, cmd, (text) => {
          setOutputs(prev => ({
            ...prev,
            [id]: {
              text: offset > 0 && prev[id]?.text ? `${prev[id].text}\n\n${text}` : text,
              query,
              deep,
              nextOffset: parseNextOffset(text),
            },
          }))
        })
      }

      const mainCachePct = cache.lastInput > 0 ? Math.round((cache.lastRead / cache.lastInput) * 100) : null
      const mainCacheMiss = Math.max(0, cache.lastInput - cache.lastRead)
      const ctxUsed = pressure?.projectedTokens ?? pressure?.usedTokens
      const ctxWin = pressure?.contextWindow
      const compactRatio = strategy?.compactRatio ?? 0.7
      const compactHeadroom = strategy?.compactHeadroomTokens ?? 32_768
      const compactTrigger = ctxWin && compactRatio > 0
        ? Math.max(1000, Math.min(Math.floor(ctxWin * compactRatio), Math.max(1000, ctxWin - Math.min(compactHeadroom, Math.floor(ctxWin * 0.25)))))
        : null
      const ctxPct = ctxWin && ctxUsed !== undefined && ctxWin > 0 ? Math.min(100, Math.round((ctxUsed / ctxWin) * 100)) : null
      const triggerPct = ctxWin && compactTrigger ? Math.min(98, Math.round((compactTrigger / ctxWin) * 100)) : null
      const gaugeTone = ctxUsed !== undefined && compactTrigger
        ? (ctxUsed >= compactTrigger * 0.92 ? 'dac-gauge-fill-high' : ctxUsed >= compactTrigger * 0.75 ? 'dac-gauge-fill-warn' : '')
        : ''

      const filterDefs = [
        { key: 'active', count: activeBlocks.length },
        ...(inheritedBlocksCount > 0 ? [{ key: 'inherited', count: inheritedBlocksCount }] : []),
        { key: 'folded', count: totals.folded },
        { key: 'unfolded', count: totals.unfolded },
        { key: 'all', count: totals.blocks },
      ]

      const showRoi = totals.savedTokens > 0 || auxCalls > 0 || cache.reported > 0

      return h('div', { className: 'dac-root' },
        h('style', null, STYLES),

        // 1. Sticky top control bar aligned to DSH --dsh-chat-content-width
        h('div', { className: 'dac-bar' },
          h('div', { className: 'dac-col dac-bar-inner' },
            h('div', { className: 'dac-bar-meta' },
              h('span', { className: 'dac-metric dac-metric-strong' },
                activeBlocks.length > 0 ? tr('bar.activeCount', { n: activeBlocks.length }) : t('bar.empty'),
              ),
              ctxWin && ctxUsed !== undefined
                ? h(React.Fragment, null,
                    h('span', { className: 'dac-sep' }, '·'),
                    h('span', { className: 'dac-metric' }, tr('bar.context', { used: fmtTokens(ctxUsed), win: fmtTokens(ctxWin) })),
                  )
                : currentStep > 0 && h(React.Fragment, null,
                    h('span', { className: 'dac-sep' }, '·'),
                    h('span', { className: 'dac-metric' }, tr('bar.step', { step: currentStep })),
                  ),
              mainCachePct !== null && h(React.Fragment, null,
                h('span', { className: 'dac-sep' }, '·'),
                h('span', { className: 'dac-metric' }, tr('bar.cache', { pct: `${mainCachePct}%` })),
              ),
            ),
            h('div', { className: 'dac-bar-actions' },
              h('button', {
                type: 'button',
                className: 'dac-toolbtn',
                disabled: busyKey !== null,
                onClick: () => exec('tidy', '/attention tidy'),
              }, busyKey === 'tidy' ? t('action.running') : t('action.tidy')),
              currentStep > 0 && h('button', {
                type: 'button',
                className: 'dac-toolbtn',
                disabled: busyKey !== null,
                onClick: () => exec('compact', '/compact'),
              }, busyKey === 'compact' ? t('action.running') : t('action.compact')),
              h('button', {
                type: 'button',
                className: 'dac-toolbtn',
                'aria-pressed': String(showStrategy),
                onClick: () => setShowStrategy(!showStrategy),
              }, t('action.strategy')),
            ),
          ),
        ),

        // 2. Main content column aligned to DSH dynamic width
        h('div', { className: 'dac-col dac-main' },

          // Feedback toast
          toast && h('div', { className: `dac-toast${toast.ok ? '' : ' dac-toast-err'}` },
            h('span', { style: { whiteSpace: 'pre-wrap' } }, toast.text),
            h('button', { type: 'button', className: 'dac-btn dac-btn-sm', onClick: () => setToast(null) }, t('action.close')),
          ),

          // Forked subagent banner
          inheritance?.mode === 'fork' && h('div', { className: 'dac-fork-banner' },
            h('div', { className: 'dac-fork-title' }, t('inherit.forkTitle')),
            h('div', { className: 'dac-fork-sub' }, tr('inherit.forkSub', {
              steps: inheritance.throughStep ?? 0,
              blocks: inheritance.inheritedBlockCount ?? inheritedBlocksCount,
            })),
          ),

          // 3. Context Window Gauge + Attention Map
          (currentStep > 0 || (ctxWin && ctxUsed !== undefined)) && h('div', { className: 'dac-panel' },
            ctxWin && ctxUsed !== undefined && h('div', { className: 'dac-pressure' },
              h('div', { className: 'dac-pressure-head' },
                h('span', { className: 'dac-pressure-title' }, t('pressure.title')),
                h('span', { className: 'dac-pressure-stats' },
                  h('span', null, tr('pressure.used', { used: fmtTokens(ctxUsed), win: fmtTokens(ctxWin), pct: ctxPct ?? 0 })),
                  compactTrigger && triggerPct !== null && h('span', null, `· ${tr('pressure.trigger', { trigger: fmtTokens(compactTrigger), pct: triggerPct })}`),
                ),
              ),
              h('div', { className: 'dac-gauge' },
                h('div', {
                  className: `dac-gauge-fill${gaugeTone ? ` ${gaugeTone}` : ''}`,
                  style: { width: `${Math.max(2, ctxPct ?? 0)}%` },
                }),
                triggerPct !== null && h('div', {
                  className: 'dac-gauge-marker',
                  style: { left: `${triggerPct}%` },
                  title: tr('pressure.trigger', { trigger: fmtTokens(compactTrigger), pct: triggerPct }),
                }),
              ),
            ),

            ctxWin && ctxUsed !== undefined && currentStep > 0 && h('div', { className: 'dac-divider' }),

            currentStep > 0 && h(React.Fragment, null,
              h('div', { className: 'dac-map-head' },
                h('div', { className: 'dac-map-left' },
                  h('span', { className: 'dac-map-title' }, t('map.title')),
                  h('span', { className: 'dac-map-range' },
                    currentStep === 1 ? t('map.single') : tr('map.range', { n: currentStep }),
                  ),
                ),
                h('div', { className: 'dac-mode-group', role: 'group' },
                  h('button', {
                    type: 'button',
                    className: 'dac-mode-btn',
                    'aria-pressed': String(mapMode === 'tokens'),
                    onClick: () => setMapMode('tokens'),
                  }, t('map.modeTokens')),
                  h('button', {
                    type: 'button',
                    className: 'dac-mode-btn',
                    'aria-pressed': String(mapMode === 'steps'),
                    onClick: () => setMapMode('steps'),
                  }, t('map.modeSteps')),
                ),
              ),
              h('div', { className: 'dac-map-track', role: 'list' },
                segments.map((seg) => {
                  if (seg.kind === 'fork-divider') {
                    return h('div', {
                      key: seg.key,
                      className: 'dac-fork-divider',
                      title: tr('inherit.forkDivider', { steps: seg.from }),
                    })
                  }
                  const weight = mapMode === 'tokens'
                    ? Math.max(100, seg.tokens || 100)
                    : Math.max(1, seg.to - seg.from + 1)
                  if (seg.kind === 'live') {
                    const label = seg.from === seg.to
                      ? tr('map.liveSingle', { from: seg.from })
                      : tr('map.liveSpan', { from: seg.from, to: seg.to })
                    return h('div', {
                      key: seg.key,
                      className: 'dac-seg dac-seg-live',
                      style: { flex: `${weight} 1 0%` },
                      title: seg.inherited ? `${label} · ${t('inherit.badge')}` : label,
                    }, t('map.live'))
                  }
                  const b = seg.block
                  const metricTip = b.savedTokens
                    ? tr('card.saved', { tokens: fmtTokens(b.savedTokens) })
                    : b.currentTokens
                      ? tr('card.verbatimTokens', { tokens: fmtTokens(b.currentTokens) })
                      : ''
                  const tip = `${b.id} · ${stepSpan(b)} · ${statusLabel(b)}${b.inherited ? ` · ${t('inherit.badge')}` : ''}${metricTip ? ` · ${metricTip}` : ''} — ${b.title}`
                  return h('button', {
                    key: seg.key,
                    type: 'button',
                    className: `dac-seg dac-seg-${seg.kind}${focusedId === b.id ? ' dac-seg-active' : ''}`,
                    style: { flex: `${weight} 1 0%` },
                    title: tip,
                    onClick: () => focusBlock(b.id, false),
                  }, b.id)
                }),
              ),
              h('div', { className: 'dac-legend' },
                h('span', { className: 'dac-legend-item' },
                  h('span', { className: 'dac-swatch dac-seg-compacted' }), t('map.legendCompacted')),
                h('span', { className: 'dac-legend-item' },
                  h('span', { className: 'dac-swatch dac-seg-folded' }), t('map.legendFolded')),
                h('span', { className: 'dac-legend-item' },
                  h('span', { className: 'dac-swatch dac-seg-unfolded' }), t('map.legendUnfolded')),
                h('span', { className: 'dac-legend-item' },
                  h('span', { className: 'dac-swatch dac-seg-live' }), t('map.legendLive')),
              ),
            ),
          ),

          // 4. Transparent Token ROI & Spend Ledger (Saved vs Extra Spend: Cached vs Real Uncached)
          showRoi && h('div', { className: 'dac-roi' },
            h('div', { className: 'dac-roi-card' },
              h('div', { className: 'dac-roi-head' },
                h('span', null, t('roi.savedTitle')),
              ),
              h('div', { className: 'dac-roi-hero' }, totals.savedTokens > 0 ? `−${fmtTokens(totals.savedTokens)}` : '0'),
              h('div', { className: 'dac-roi-sub' },
                totals.savedTokens > 0 ? tr('roi.savedSub', { n: Math.max(1, foldCount) }) : t('roi.savedZero'),
              ),
              h('div', { className: 'dac-roi-foot' },
                mainCachePct !== null
                  ? tr('roi.mainCache', {
                      pct: mainCachePct,
                      read: fmtTokens(cache.lastRead),
                      total: fmtTokens(cache.lastInput),
                      miss: fmtTokens(mainCacheMiss),
                    })
                  : t('roi.mainCacheEmpty'),
              ),
            ),

            h('div', { className: 'dac-roi-card' },
              h('div', { className: 'dac-roi-head' },
                h('span', null, t('roi.spendTitle')),
                h('span', { style: { fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: 6 } },
                  auxCalls > 0
                    ? tr('roi.spendCalls', { total: auxCalls, tidy: overhead.tidyCalls, compact: overhead.compactCalls })
                    : null,
                  overhead.estimatedCalls > 0 && h('span', { className: 'dac-pill dac-tag-neutral' }, t('roi.estimated')),
                ),
              ),
              auxCalls === 0
                ? h('div', { className: 'dac-roi-sub' }, t('roi.spendZero'))
                : h(React.Fragment, null,
                    auxGrandTotal > 0 && h('div', { className: 'dac-split-bar', title: tr('roi.realTotal', { real: fmtTokens(auxRealSpend), inU: fmtTokens(overhead.inputUncached), out: fmtTokens(overhead.output) }) },
                      overhead.inputCached > 0 && h('div', { className: 'dac-split-cached', style: { flex: `${overhead.inputCached} 0 0%` } }),
                      overhead.inputUncached > 0 && h('div', { className: 'dac-split-uncached', style: { flex: `${overhead.inputUncached} 0 0%` } }),
                      overhead.output > 0 && h('div', { className: 'dac-split-output', style: { flex: `${overhead.output} 0 0%` } }),
                    ),
                    h('div', { className: 'dac-spend-grid' },
                      h('div', { className: 'dac-spend-cell' },
                        h('span', { className: 'dac-spend-k' }, t('roi.cachedInput')),
                        h('span', { className: 'dac-spend-v dac-spend-v-cached' }, fmtTokens(overhead.inputCached)),
                        auxCacheHitPct !== null && h('span', { className: 'dac-spend-hint' }, tr('roi.cachedHint', { pct: auxCacheHitPct })),
                      ),
                      h('div', { className: 'dac-spend-cell' },
                        h('span', { className: 'dac-spend-k' }, t('roi.uncachedInput')),
                        h('span', { className: 'dac-spend-v' }, fmtTokens(overhead.inputUncached)),
                        h('span', { className: 'dac-spend-hint' }, t('roi.uncachedHint')),
                      ),
                      h('div', { className: 'dac-spend-cell dac-spend-cell-out' },
                        h('span', { className: 'dac-spend-k' }, t('roi.output')),
                        h('span', { className: 'dac-spend-v dac-spend-v-out' }, fmtTokens(overhead.output)),
                        h('span', { className: 'dac-spend-hint' }, t('roi.outputHint')),
                      ),
                    ),
                    h('div', { className: 'dac-roi-foot' },
                      h('span', { className: 'dac-real-strong' },
                        tr('roi.realTotal', {
                          real: fmtTokens(auxRealSpend),
                          inU: fmtTokens(overhead.inputUncached),
                          out: fmtTokens(overhead.output),
                        }),
                      ),
                    ),
                  ),
            ),
          ),

          // 5. Strategy Sheet (collapsible on demand)
          showStrategy && strategy && h('div', { className: 'dac-strategy' },
            h('div', { className: 'dac-strategy-head' },
              h('div', null,
                h('div', { className: 'dac-strategy-title' }, t('strategy.title')),
                h('div', { className: 'dac-strategy-sub' }, t('strategy.subtitle')),
              ),
              h('button', {
                type: 'button',
                className: 'dac-btn dac-btn-sm',
                onClick: () => setShowStrategy(false),
              }, t('action.close')),
            ),
            h('div', { className: 'dac-strategy-grid' },
              h('div', { className: 'dac-rule' },
                h('h4', { className: 'dac-rule-h' }, t('strategy.forming.title')),
                h('ul', { className: 'dac-rule-list' },
                  h('li', null, t('strategy.forming.model')),
                  h('li', null, strategy.backgroundTidy
                    ? tr('strategy.forming.tidyOn', {
                        growth: strategy.tidyEveryTokens > 0 ? fmtTokens(strategy.tidyEveryTokens) : t('strategy.off'),
                        idle: strategy.idleTidyTokens > 0 ? fmtTokens(strategy.idleTidyTokens) : t('strategy.off'),
                      })
                    : t('strategy.forming.tidyOff')),
                  h('li', null, t('strategy.forming.immediate')),
                ),
              ),
              h('div', { className: 'dac-rule' },
                h('h4', { className: 'dac-rule-h' }, t('strategy.compaction.title')),
                h('ul', { className: 'dac-rule-list' },
                  h('li', null, strategy.compactRatio > 0
                    ? tr('strategy.compaction.on', {
                        pct: Math.round(strategy.compactRatio * 100),
                        headroom: fmtTokens(strategy.compactHeadroomTokens ?? 32_768),
                        target: Math.round((strategy.compactTargetRatio ?? 0.55) * 100),
                        keep: Math.round(strategy.compactKeepRatio * 100),
                      })
                    : t('strategy.compaction.off')),
                  h('li', null, tr('strategy.compaction.multiblock', { retries: strategy.maxOverflowRetries ?? 2 })),
                ),
              ),
              h('div', { className: 'dac-rule' },
                h('h4', { className: 'dac-rule-h' }, t('strategy.safety.title')),
                h('ul', { className: 'dac-rule-list' },
                  h('li', null, t('strategy.safety.quotes')),
                  h('li', null, tr('strategy.safety.recall', { tokens: fmtTokens(strategy.recallMaxTokens) })),
                  strategy.recallCollapseSteps > 0 && h('li', null, tr('strategy.safety.collapse', { steps: strategy.recallCollapseSteps })),
                ),
              ),
            ),
          ),

          // 6. Filter & Search Bar
          totals.blocks > 0 && h('div', { className: 'dac-controls' },
            h('div', { className: 'dac-tabs', role: 'tablist' },
              filterDefs.map(f => h('button', {
                key: f.key,
                type: 'button',
                role: 'tab',
                'aria-selected': String(filter === f.key),
                className: `dac-tab${filter === f.key ? ' dac-tab-active' : ''}`,
                onClick: () => setFilter(f.key),
              },
                h('span', null, t(`filter.${f.key}`)),
                h('span', { className: 'dac-tab-count' }, String(f.count)),
              )),
            ),
            h('div', { className: 'dac-search' },
              h('input', {
                type: 'search',
                className: 'dac-input',
                value: search,
                placeholder: t('filter.searchPlaceholder'),
                onChange: e => setSearch(e.target.value),
              }),
              bookkeepingCount > 0 && h('label', { className: 'dac-check' },
                h('input', {
                  type: 'checkbox',
                  checked: showBookkeeping,
                  onChange: e => setShowBookkeeping(e.target.checked),
                }),
                t('action.bookkeeping'),
              ),
            ),
          ),

          // 7. Block Cards or Empty State
          totals.blocks === 0
            ? h('div', { className: 'dac-empty' },
                h('div', { className: 'dac-empty-title' }, t('empty.title')),
                h('div', null, t('empty.body')),
              )
            : visibleBlocks.length === 0
              ? h('div', { className: 'dac-empty' },
                  h('div', { style: { marginBottom: 10 } }, t('empty.filtered')),
                  h('button', {
                    type: 'button',
                    className: 'dac-btn',
                    onClick: () => { setFilter('active'); setSearch('') },
                  }, t('empty.resetFilter')),
                )
              : h('div', { className: 'dac-list' },
                  visibleBlocks.map((b) => {
                    const isOpen = !!expanded[b.id]
                    const children = childrenByParent[b.id] ?? []
                    const q = queries[b.id] ?? ''
                    const out = outputs[b.id]
                    const pctSaved = b.shadowedTokens && b.shadowedTokens > 0 && typeof b.savedTokens === 'number'
                      ? Math.round((b.savedTokens / b.shadowedTokens) * 100)
                      : null

                    return h('article', {
                      key: b.id,
                      'data-dac-block': b.id,
                      className: `dac-card${isOpen ? ' dac-card-open' : ''}${b.status === 'absorbed' ? ' dac-card-absorbed' : ''}`,
                    },
                      // Decluttered Card Header: Status + ID + Span + Title, single key metric on right
                      h('div', { className: 'dac-card-head', onClick: () => toggleCard(b.id) },
                        h('div', { className: 'dac-card-top' },
                          h('span', { className: `dac-pill ${statusTagClass(b)}` }, statusLabel(b)),
                          h('span', { className: 'dac-id' }, b.id),
                          h('span', { className: 'dac-span' }, stepSpan(b)),
                          b.inherited && h('span', { className: 'dac-pill dac-tag-inherited' }, t('inherit.badge')),
                          b.absorbedBy && h('span', { className: 'dac-pill dac-tag-neutral' }, tr('card.absorbedInto', { id: b.absorbedBy })),
                          h('div', { className: 'dac-card-right' },
                            typeof b.userQuotes === 'number' && b.userQuotes > 0 && h('span', {
                              className: 'dac-pill dac-tag-unfolded',
                            }, tr('card.userQuotes', { n: b.userQuotes })),
                            b.status === 'unfolded' && typeof b.currentTokens === 'number' && b.currentTokens > 0 && h('span', {
                              className: 'dac-pill dac-tag-verbatim',
                            }, tr('card.verbatimTokens', { tokens: fmtTokens(b.currentTokens) })),
                            b.status !== 'unfolded' && typeof b.savedTokens === 'number' && b.savedTokens > 0 && h('span', {
                              className: 'dac-pill dac-tag-saved',
                            }, tr('card.saved', { tokens: fmtTokens(b.savedTokens) })),
                            h('span', { className: 'dac-chevron', 'aria-hidden': true }, isOpen ? '▾' : '▸'),
                          ),
                        ),
                        h('div', { className: 'dac-card-title' }, b.title),
                        !isOpen && (b.summary
                          ? h('p', { className: 'dac-preview' }, b.summary)
                          : b.status === 'unfolded' && h('p', { className: 'dac-preview' },
                              typeof b.currentTokens === 'number' && b.currentTokens > 0
                                ? tr('card.verbatimNote', { tokens: fmtTokens(b.currentTokens) })
                                : t('card.verbatimNoteSimple'),
                            )),
                      ),

                      // Expanded Card Body
                      isOpen && h('div', { className: 'dac-body' },
                        // Compression bar (folded) OR Verbatim occupancy line (unfolded) + secondary meta
                        h('div', { className: 'dac-meta-row' },
                          typeof b.shadowedTokens === 'number' && typeof b.placeholderTokens === 'number'
                            ? h(React.Fragment, null,
                                h('span', null, tr('card.compression', {
                                  before: fmtTokens(b.shadowedTokens),
                                  after: fmtTokens(b.placeholderTokens),
                                  pct: pctSaved ?? 0,
                                })),
                                h('div', { className: 'dac-meter-track', 'aria-hidden': true },
                                  h('div', { className: 'dac-meter-fill', style: { width: `${Math.max(4, Math.min(100, pctSaved ?? 0))}%` } }),
                                ),
                              )
                            : b.status === 'unfolded' && h('span', null,
                                typeof b.currentTokens === 'number' && b.currentTokens > 0
                                  ? tr('card.verbatimNote', { tokens: fmtTokens(b.currentTokens) })
                                  : t('card.verbatimNoteSimple'),
                              ),
                          h('span', { className: 'dac-pill dac-tag-neutral' }, tr('card.metaBy', { author: authorLabel(b.by) })),
                          b.trigger && h('span', { className: 'dac-pill dac-tag-neutral' }, tr('card.metaTrigger', { trigger: triggerLabel(b.trigger) })),
                          b.recalls > 0 && h('span', { className: 'dac-pill dac-tag-neutral' }, tr('card.recalled', { n: b.recalls })),
                        ),

                        b.summary && h('div', null,
                          h('div', { className: 'dac-sec-label' }, t('field.summary')),
                          h('div', { className: 'dac-sec-text' }, b.summary),
                        ),

                        b.keep && h('div', { className: 'dac-callout-keep' },
                          h('div', { className: 'dac-sec-label' }, t('field.keep')),
                          h('div', { className: 'dac-sec-text' }, b.keep),
                        ),

                        b.open && h('div', { className: 'dac-callout-open' },
                          h('div', { className: 'dac-sec-label' }, t('field.open')),
                          h('div', { className: 'dac-sec-text' }, b.open),
                        ),

                        ((b.toolCount ?? 0) > 0 || (b.changes?.length ?? 0) > 0) && h('div', null,
                          h('div', { className: 'dac-sec-label' }, t('field.activity')),
                          h('div', { className: 'dac-sec-text' },
                            tr('field.toolsSummary', { steps: b.to - b.from + 1, tools: b.toolCount ?? 0 })
                            + ((b.failedTools ?? 0) > 0 ? ` · ${tr('field.toolsFailed', { n: b.failedTools })}` : ''),
                          ),
                          b.changes && b.changes.length > 0 && h('div', { className: 'dac-changes' },
                            b.changes.map((c, idx) => h('span', { key: `${c}-${idx}`, className: 'dac-file-chip' }, c)),
                          ),
                        ),

                        b.evidence && h('div', null,
                          h('div', { className: 'dac-sec-label' }, t('field.evidence')),
                          h('div', { className: 'dac-sec-text' }, b.evidence),
                        ),

                        b.note && h('div', null,
                          h('div', { className: 'dac-sec-label' }, t('field.note')),
                          h('div', { className: 'dac-sec-text' }, b.note),
                        ),

                        // In-place multi-level child drill-down (never jumps away from parent!)
                        children.length > 0 && h('div', { className: 'dac-children' },
                          h('div', { className: 'dac-sec-label', style: { marginBottom: 0 } },
                            tr('card.childrenTitle', { n: children.length }),
                          ),
                          children.map((child) => {
                            const childOpen = !!expandedChildren[child.id]
                            const childOut = outputs[child.id]
                            return h('div', {
                              key: child.id,
                              className: `dac-child-box${childOpen ? ' dac-child-box-open' : ''}`,
                            },
                              h('div', { className: 'dac-child-row', onClick: () => toggleChild(child.id) },
                                h('span', { className: 'dac-chevron', 'aria-hidden': true }, childOpen ? '▾' : '▸'),
                                h('span', { className: 'dac-id' }, child.id),
                                h('span', { className: 'dac-span' }, stepSpan(child)),
                                h('span', { style: { flex: '1 1 120px', fontWeight: 500 } }, child.title),
                                typeof child.savedTokens === 'number' && child.savedTokens > 0 && h('span', {
                                  className: 'dac-pill dac-tag-saved',
                                }, tr('card.saved', { tokens: fmtTokens(child.savedTokens) })),
                              ),
                              childOpen && h('div', { className: 'dac-child-detail' },
                                child.summary && h('div', { className: 'dac-sec-text' }, child.summary),
                                child.keep && h('div', { className: 'dac-callout-keep' },
                                  h('div', { className: 'dac-sec-label' }, t('field.keep')),
                                  h('div', { className: 'dac-sec-text' }, child.keep),
                                ),
                                h('div', { className: 'dac-child-actions' },
                                  h('button', {
                                    type: 'button',
                                    className: 'dac-btn dac-btn-sm',
                                    disabled: busyKey !== null,
                                    onClick: () => runRecallFor(child.id, { query: q }),
                                  }, t('action.childRecall')),
                                  childOut && h('button', {
                                    type: 'button',
                                    className: 'dac-btn dac-btn-sm',
                                    onClick: () => setOutputs((prev) => { const next = { ...prev }; delete next[child.id]; return next }),
                                  }, t('action.hide')),
                                  h('button', {
                                    type: 'button',
                                    className: 'dac-btn dac-btn-sm',
                                    onClick: () => focusBlock(child.id, true),
                                  }, t('action.locate')),
                                ),
                                childOut && h('div', { className: 'dac-pre-wrap' },
                                  h('pre', { className: 'dac-pre' }, renderHighlightedText(childOut.text, childOut.query)),
                                  childOut.nextOffset !== null && h('div', null,
                                    h('button', {
                                      type: 'button',
                                      className: 'dac-btn dac-btn-sm',
                                      disabled: busyKey !== null,
                                      onClick: () => runRecallFor(child.id, { query: childOut.query, deep: childOut.deep, offset: childOut.nextOffset }),
                                    }, t('action.nextPage')),
                                  ),
                                ),
                              ),
                            )
                          }),
                        ),

                        // Recall & Action Bar (explicit Child directory vs Deep originals when block has children)
                        h('div', { className: 'dac-recall-bar' },
                          h('input', {
                            type: 'search',
                            className: 'dac-input dac-recall-input',
                            value: q,
                            placeholder: t('field.queryPlaceholder'),
                            onChange: e => setQueries(prev => ({ ...prev, [b.id]: e.target.value })),
                            onKeyDown: (e) => {
                              if (e.key === 'Enter') runRecallFor(b.id, { query: q, deep: children.length > 0 && q.trim().length > 0 })
                            },
                          }),
                          children.length > 0
                            ? h(React.Fragment, null,
                                h('button', {
                                  type: 'button',
                                  className: 'dac-btn',
                                  disabled: busyKey !== null,
                                  onClick: () => runRecallFor(b.id, { query: q, deep: false }),
                                }, t('action.childDir')),
                                h('button', {
                                  type: 'button',
                                  className: `dac-btn${q.trim() ? ' dac-btn-accent' : ''}`,
                                  disabled: busyKey !== null,
                                  onClick: () => runRecallFor(b.id, { query: q, deep: true }),
                                }, q.trim() ? t('action.deepSearch') : t('action.deepOriginals')),
                              )
                            : h('button', {
                                type: 'button',
                                className: 'dac-btn',
                                disabled: busyKey !== null,
                                onClick: () => runRecallFor(b.id, { query: q, deep: false }),
                              }, q.trim() ? t('action.searchOriginals') : t('action.originals')),
                          b.status === 'unfolded' && !b.auto && h('button', {
                            type: 'button',
                            className: 'dac-btn dac-btn-accent',
                            disabled: busyKey !== null,
                            onClick: () => exec(`fold-${b.id}`, `/attention fold ${b.id}`),
                          }, t('action.foldNow')),
                          out && h('button', {
                            type: 'button',
                            className: 'dac-btn',
                            onClick: () => setOutputs((prev) => { const next = { ...prev }; delete next[b.id]; return next }),
                          }, t('action.hide')),
                        ),

                        // Recalled output with safe keyword highlighting + pagination
                        out && h('div', { className: 'dac-pre-wrap' },
                          h('pre', { className: 'dac-pre' }, renderHighlightedText(out.text, out.query)),
                          out.nextOffset !== null && h('div', null,
                            h('button', {
                              type: 'button',
                              className: 'dac-btn dac-btn-sm',
                              disabled: busyKey !== null,
                              onClick: () => runRecallFor(b.id, { query: out.query, deep: out.deep, offset: out.nextOffset }),
                            }, t('action.nextPage')),
                          ),
                        ),
                      ),
                    )
                  }),
                ),

          // Live unorganized tail block
          currentStep > highestActiveTo && (filter === 'active' || filter === 'all' || filter === 'unfolded') && !search.trim() && h('div', { className: 'dac-live-tail' },
            h('div', null,
              h('strong', { style: { color: 'var(--dsw-alias-label-primary, inherit)' } }, t('liveTail.title')),
              ' · ',
              highestActiveTo + 1 === currentStep
                ? tr('span.single', { from: currentStep })
                : tr('span.range', { from: highestActiveTo + 1, to: currentStep }),
              typeof totals.tailTokens === 'number' && totals.tailTokens > 0
                ? ` · ${tr('liveTail.tokens', { tokens: fmtTokens(totals.tailTokens) })}`
                : '',
            ),
            h('span', null, t('liveTail.desc')),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'attention-context: client locale')
        const t = ctx.locale.bind(NS)

        const makeRunner = (sessionId) => async (line) => {
          const commands = ctx.get?.('remote.commands') ?? ctx.remote?.commands
          if (!commands || typeof commands.execute !== 'function') {
            return { ok: false, text: t('cmd.unavailable') }
          }
          try {
            const res = await commands.execute(sessionId, line, [])
            if (!res || res.ok === false) {
              const err = res?.error
              return { ok: false, text: err ? `${err.message} (${err.code})` : 'command failed' }
            }
            if (res.value === undefined) return { ok: false, text: `unknown command: ${line}` }
            const outcome = res.value.result
            if (outcome?.kind === 'error') return { ok: false, text: outcome.text }
            return { ok: true, text: outcome?.text ?? 'ok' }
          } catch (error) {
            return { ok: false, text: error instanceof Error ? error.message : String(error) }
          }
        }

        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: VIEW_ID,
          order: 35,
          locale: NS,
          label: () => t('view.tab'),
          inject: (sessionId) => ({ runCommand: makeRunner(sessionId) }),
        }, AttentionContextView))
      },
    }
  },
})
