# 研发架构与调试指南（`dsh-attention-context` v0.8.0）

[English](architecture.md) | 中文

面向插件开发、维护、扩展与问题排查的技术手册。

## 1. 模块地图

| 文件 | 职责 |
|---|---|
| `src/index.ts` | `AttentionContext extends CompactionEngine`：同时提供 `ctx.attentionContext` 与 `ctx.compaction`；实现双轨步号锚定、`agent/pre-step` 增量整理落地、多块全局压缩（含 7 道高可用防线与 L1/L2/L3 三级降级）、`compactIfNeeded` / `compactNow` / `compactRegion` 与用户控制方法。 |
| `src/types.ts` | 配置接口、持久化记录 `plugin:attention-context/*`、`AttentionContextWireView` 及 DSH 类型扩展声明。 |
| `src/projection.ts` | 纯事件回放投影（`applyEvent`、`PROJECTION_KEY = 'attentionContext'`）：追踪 `lastStepCallId`（单步单标）、无工具步骤预览、`organizedThroughStep` 水位、统一 `unfolded`/`folded`/`absorbed` 块模型、跨多层 `qs` 用户原话传递与 Fork 继承识别。 |
| `src/surface.ts` | `SurfaceMap`、平衡分段（`resolveSegments`）、`planFold` 与 `landFold`（每段先写计价事件，紧接着写 `surfaceOp: replace`：一般是 `compaction/prune`；一次全局压缩的第一个替换改用该次压缩唯一的 `compaction/summary`，因为 DSH 读取会话日志时要求每个成功的 `compaction/start`…`compaction/end` 里恰好有一个）。 |
| `src/render.ts` | 占位消息模板（防误执行声明 + `qs` 用户原话 + 后台任务标注 + `Activity`/`Changed`）、精简系统提示词、取回消息渲染。 |
| `src/tidy.ts` | 双轨无工具步锚点（`unmarkedStepAnchors`）、增量整理提示词（仅限 `fromStep..throughStep`）、多块全局压缩提示词与容错 JSON 解析器。 |
| `src/env.ts` | 工具调用副作用抽取（`toolEffects`、`commandEffects`）及步前 `git` 环境探针。 |
| `src/validate.ts` | 路径归一匹配（`pathMatches`）、快照之后的否决检查（`incrementObjection`：再次修改同一文件或再次出现同样的失败）与腐烂信号（`rotSignal`）。 |
| `src/quotes.ts` | 折叠时按定位保留原文（`parseQuotes`、`resolveQuote`、`withExcerpts`），含单段与单次折叠的长度上限。 |
| `src/recall.ts` | 多层历史召回（`recallBlock`、`recallBlocks`、`expandDeepSeqs`）：默认返回子块摘要目录，`deep: true` 递归穿透底层叶节点原文。 |
| `src/tools.ts` | 模型工具：`context_tidy`（无参触发整理）、`context_recall`（单/多块 + `deep`）、`context_blocks`、`context_compact`（请求提前重整）。 |
| `src/inspect.ts` | 实时诊断快照（`inspectSession`）与 `/attention` 文本格式化器。 |
| `src/commands.ts` | `/attention` 人类斜杠命令（零 LLM 消耗，同时服务聊天输入与 `client.js`）。 |
| `src/debug.ts` | `[attention-context]` 单行调试追踪（`config.debug` 或 `DSH_ATTENTION_CONTEXT_DEBUG=1`）。 |
| `client.js` | 独立 Web 客户端插件（`conversation.view` 标签页：注意力分块分布图、Token 账本、Fork 分界线、支持 `--deep` 勾选的原文检索与一键手动折叠）。 |

## 2. 状态机与核心不变量

```mermaid
stateDiagram-v2
    [*] --> unfolded: tidy / compaction 物化为展开原文块
    [*] --> folded: tidy / compaction 决定折叠并立即落地
    unfolded --> folded: 全局压缩或用户手动 /attention fold 折叠
    folded --> absorbed: 被外层全局压缩归并
    unfolded --> absorbed: 被外层全局压缩归并
```

- **日志即唯一事实**：全部块状态、额外花费（`aux-usage`）、Fork 继承状态均由只追加日志纯函数派生。
- **开放步骤，整理只提折叠**：后台 `tidy` 看到的是开放步骤（已完成、未被任何块覆盖的步骤，`openRanges`），只提出要折叠的块，不要求覆盖尾部。没折叠的步骤保持原文、继续开放，下一次整理会再次考虑，整理不会把它们冻结成 `unfolded` 块。快照之后若又修改了同一文件或再次出现同样的失败（`incrementObjection`），该折叠作废，这段继续开放。折叠可以按定位保留最多 4 段原文（`quotes`：步骤 / 调用 / 行范围或起止锚点），由插件从原始记录中截取，模型不必照抄。已有的块不会被日常整理重新折叠，前缀缓存保持有效。
- **提前重整（默认关闭）**：模型调用 `context_compact`，或开启 `rotRetidy` 后最近 12 步出现腐烂迹象（`rotSignal`：同一失败 ≥3 次，或同一文件看了 ≥4 次却没改），会在阈值以下执行一次全局压缩；每 30 步最多一次，且上下文须超过 `rotMinTokens`。已折叠的块不会展开。自动压缩阈值另有 `compactCapTokens`（400K）上限，与窗口大小无关。
- **进行中的轮次指令保持原文**：轮次未结束时，本轮的用户消息是折叠屏障，原地保留，不会被引用到“已归档历史”标题之下。
- **全局压缩永不卡死**：接管 `ctx.compaction`（patch 中禁用 `compaction-basic`），配齐物理窗口阈值、`CONTEXT_WINDOW_EXCEEDED` 自动重试、模型切换预检、`toolResultPruner` 联动、L1/L2/L3 三级降级与非阻塞 `openJobs` 标注。

## 3. 调试与验证

```bash
# 严格类型检查（src/、tests/、eval/）+ 构建 lib/ + 全量测试
npm run check

# 离线回放任意 DSH JSONL 会话日志（零 LLM 消耗）
npm run inspect -- /path/to/session.jsonl --timeline
npm run inspect -- /path/to/session.jsonl --json

# 开启实时结构化单行调试日志
DSH_ATTENTION_CONTEXT_DEBUG=1 pnpm dsh web --patch /abs/path/to/dsh-attention-context/cordis.patch.yml
```
