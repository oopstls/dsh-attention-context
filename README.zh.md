# dsh-attention-context

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

[English](README.md) | 中文 · [研发架构与调试指南](docs/architecture.zh.md)

[deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的**注意力上下文管理插件**（同时接管 `ctx.compaction` 压缩引擎）。它以独立插件目录形态存在，不修改 DSH 源码：将“如何分块、哪些展开保留原文、哪些折叠成摘要”的判断交给模型按注意力自主决定，原文永久留在只追加会话日志中，可多层精确召回、可观测、可验证。

## 核心设计（v0.8.0）

1. **统一的全部分块模型（仅 `unfolded` / `folded` + 历史 `absorbed`）**
   - 取消早期复杂的 `candidate`、`queued`、`high/medium/low` 重要度分级、缓存回本猜测公式与 `tidyDelaySteps` 缓冲。
   - 会话历史无缝划分为连续的注意力块：
     - **展开原文（`unfolded`）**：原样留在上下文中，保护模型持续关注的精确细节；日常后台整理**绝不回头重折旧的 `unfolded` 块**（保护前缀缓存）。
     - **已折叠（`folded`）**：替换为带防误执行声明的结构化摘要占位（`Summary` / `Keep` / `Open` + Harness 推导的 `Activity` / `Changed` + 逐字保留的用户原话 `qs`），原文留在日志中随时可查。
     - **已并入（`absorbed`）**：被外层全局压缩归并的子块，仍可通过原编号精确召回。
2. **双轨步号锚定（零并行重复、零跳号、零提示词膨胀）**
   - 有工具调用的步骤：只在**该步最后一个根工具结果**末尾以独立内容块追加一次 `[step N]`；
   - 无工具调用的步骤（仅出现在每轮收尾的纯文本回复）：正文不插任何标签，后台整理/压缩时由 Harness 仅对新增区间内的极少数纯文本收尾步自动附加自然语言锚点（无需 `tool_call_id`）。
   - 主模型无需填写步号，只需在完成阶段性工作时按需调用无参触发工具 `context_tidy`。
3. **日常增量后台整理（保护历史前缀缓存）**
   - 仅针对**上次整理之后的新增步骤**（`organizedThroughStep + 1 .. snapshotStep`）复用同前缀发起后台整理，结果在下一步 `pre-step` 直接落地，剩余未折叠间隙自动物化为连续的 `unfolded` 块。
4. **直接接管 `ctx.compaction`（禁用 `compaction-basic`）+ 7 道高可用防线**
   - 支持**多块全局压缩**：触发阈值时，压缩模型可将历史重组为**多个语义压缩块**，同时允许**保留关键块为 `unfolded` 原文**。
   - 配齐 7 道防爆窗兜底：物理窗口安全上限（扣除 `maxTokens + headroom`）、`CONTEXT_WINDOW_EXCEEDED` 自动溢出重试恢复、切小窗口模型预检压缩、联动 `toolResultPruner` 裁剪单条超长输出、三级降级链（L1 多块 LLM → L2 目标水位确定性收敛 → L3 零模型回退）、后台常驻任务不死锁压缩（改为占位标注）、完整实现 `CompactionEngine` 兼容原生 `/compact`。
5. **多层精确召回（`context_recall`）**
   - 支持单块 `block` 或批量 `blocks: ["B1", "B3"]`；
   - 新增模型可控参数 `deep?: boolean`：默认 `deep: false` 查压缩父块时返回**子块摘要目录**供逐层下钻；`deep: true` 穿透子块直接搜索/读取底层原始消息。
6. **Fork 子会话自然继承**
   - 移除了存在注入与跨进程失效隐患的 `spawn` `[[]]` 模板委派交接；保留 `fork` 子会话的自然块继承展示与独立开销账本。

## 用户查看与控制（零 LLM 开销）

- **Web 界面「注意力上下文」视图**：展示活跃块数、Token 账本（上下文净减少 vs 整理/压缩额外消耗）、按步数等比例呈现的注意力分块分布图、Fork 继承分界线、嵌套子块列表、一键「手动折叠」与「立即整理」，以及支持 `--deep` 穿透勾选的原文检索。
- **`/attention` 斜杠命令**（Web UI 与 CLI 均可用）：
  - `/attention` 或 `/attention status` — 会话总览、块清单与额外开销统计
  - `/attention strategy` — 查看当前分块、整理与 `ctx.compaction` 策略
  - `/attention show <B#>` — 查看单个块的摘要、保留事实与工具变更（简写 `/attention B2`）
  - `/attention recall <B#> [--deep] [关键词]` — 零成本查看或检索历史原文
  - `/attention fold <B#> [摘要]` — 立即手动折叠一个展开中的 `unfolded` 块
  - `/attention tidy` — 立即对新增步骤发起一次后台整理
- 原生 `/compact` 命令自动路由至本插件的 `CompactionEngine.compactNow()`。

## 安装与使用

1. **直接从 GitHub 安装（推荐，含预构建 `lib/`，无需构建授权）**：
   ```sh
   dsh plugin --profile <profile> add github:oopstls/dsh-attention-context
   ```
   或在 Web UI 打开 **插件 → 添加插件**，输入 `github:oopstls/dsh-attention-context` 或本地目录绝对路径。
2. **源码模式直接加载（DSH 源码检出）**：
   ```sh
   pnpm dsh web --patch /abs/path/to/dsh-attention-context/cordis.patch.yml
   ```
3. **开发校验**：
   ```sh
   npm run check                                       # 严格类型检查 + 构建 + 全部测试
   npm run inspect -- /path/to/session.v4.jsonl.zstd   # 回放并检查任意会话日志
   ```

## 配置项

| 字段 | 默认值 | 说明 |
|---|---|---|
| `stepFooter` | `true` | 在每步最后一个根工具结果末尾以独立文本块追加 `[step N]`。 |
| `backgroundTidy` | `true` | 对上次整理后的新增步骤发起同前缀后台整理。 |
| `tidyEveryTokens` | `50000` | 单轮内上下文增长达到该值时启动后台整理（`0` 关闭）。 |
| `idleTidyTokens` | `4000` | 回合结束时新增超过该值则启动整理（`0` 关闭）。 |
| `tidyMaxTokens` | `8000` | 整理调用输出上限（含推理 token）。 |
| `compactRatio` | `0.7` | 触发多块全局压缩的窗口比例（`0` 关闭自动压力触发，保留溢出恢复与 `/compact`）。 |
| `compactTargetRatio` | `0.55` | 全局压缩后的目标表面体积（占阈值的比例，超出时触发 L2 确定性收敛）。 |
| `compactKeepRatio` | `0.1` | 全局压缩时原样保留的最近尾部占阈值的比例。 |
| `compactHeadroomTokens` | `32768` | 物理窗口安全余量（与 `maxTokens` 一同从 `contextWindow` 扣除）。 |
| `compactMaxTokens` | `12000` | 全局压缩模型调用输出上限（含推理 token）。 |
| `maxOverflowRetries` | `2` | API 报 `CONTEXT_WINDOW_EXCEEDED` 时的最大自动紧急压缩重试次数。 |
| `recallMaxTokens` | `20000` | 单页 `context_recall` token 预算。 |
| `recallCollapseSteps` | `10` | 纯簿记步骤在 N 步后自动收成一行（`0` 关闭）。 |
| `preserveSourceKinds` | `['user', 'user-question-reply', 'compact-checkpoint']` | 永不交给模型改写、逐字引用并跨多层传递的用户消息来源。 |
| `envProbes` | `['git']` | 每步前运行的环境探针。 |
| `debug` | `false` | 输出 `[attention-context]` 调试日志（也可设 `DSH_ATTENTION_CONTEXT_DEBUG=1`）。 |
