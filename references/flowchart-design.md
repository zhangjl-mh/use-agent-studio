# 蓝图建模与工作台流程图设计规范 (`flowchart-design`)

> 目标：任何接入 `use-agent-studio` 的 Agent / Skill / Harness 工程，解析产出都必须能直接在工作台渲染出**主路线置顶、分支准确、零重叠、中文可读、Harness 可下钻**的工程架构图。

## 1. 禁止反模式（Anti-Patterns）

- **NEVER 退化为空壳**：严禁将无 `src/agent.ts` 的 Skill 工程折叠为 `1 Skill + 1 Harness` 的“最外层两步空壳”。
- **NEVER 过度拆分或堆砌黑话**：
  - 轻量级 Skill（如单一内容创作/提示词/绘图技能，无多端复杂编排脚本）主线优先**合并在一条水平线上（`4` 张卡片 `01 → 02 ↔ 03 → 04`）**，仅按职能分阶段而非刻意向下拉出支线分支，让用户一秒顺读到底；
  - 多阶段重型工程（如 `阶段 0–7` 多端脚本流水线）再按职能拆解为 `4–5` 个连贯主线阶段节点。
  - 所有卡片标题、`step_badge`、`summary_zh` 与连线标签（建议 `≤ 8` 字）MUST 用**大白话中文**说明“这一步干什么”，标题禁止附带多余英文括号后缀（英文标识别名放入右侧详情或属性芯片），卡片右上角仅用低噪小圆点表达代码/推断状态，禁止用满屏“推断/虚线框”制造视觉噪音。
- **NEVER 错乱连线与虚假终点**：
  - 共同创作/前置确认只完成前半程时，MUST 直接汇入对应的中游阶段，不得错误连回起点造成重复执行；
  - 仅候选/纯工具/纯文本等独立出口支线（确有必要保留独立分叉时），MUST 标注 `standalone_delivery: true`，不得强制接入后续图像清理、工作台或终检节点；
  - 质检门禁向生产步骤回流的 `fallback` 边尽量接向相邻上游步骤，避免跨越多个中间节点引起上下 U 形绕线。
- **NEVER 默认堆叠双图或另起底树**：工作台采用**单线双视（`[ 流程图 | 一览表 ]`）**：每张流程卡底部直接内嵌全部关联角色/工具胶囊（点击直达右侧源码详情）；开启 **`展开角色工具`** 时在**同一条水平线的各卡内部原位展开**各角色与工具的职责摘要，严禁再在画布下方另起一堆孤立的角色/工具树把流程图拉乱；切换 `一览表` 则呈现实操单表。
- **NEVER 横竖方向随机跳变**：画布默认统一采用**左 → 右横向主流程**；切换视图、展开/收起角色工具网或点击左侧大纲节点时，严禁擅自翻转方向（仅响应显式 `[横向 | 竖向]` 开关）。

## 2. 主路线置顶与分层建模协议（Blueprint `unknown_extensions` 约定）

工作台映射器（[graph-mapper.ts](../web/client/perspectives/architecture/graph-mapper.ts)）识别以下扩展字段驱动 ELK `DEPTH_FIRST` 破环 + `LONGEST_PATH_SOURCE` + `considerModelOrder` 分层：

| 字段路径 | 取值 | 作用 |
|---|---|---|
| `topology.skills[].unknown_extensions.display_name_zh` | 中文技能短名 | 在左栏、入口卡与大纲提供通俗中文标题 |
| `topology.skills[].unknown_extensions.summary_zh` | 1–2 句中文能力摘要 | 入口卡副标题与右侧概览卡片 |
| `topology.subflows[].unknown_extensions.route_role` | `"mainline"` \| `"branch"` | **`"mainline"` 节点优先发射，严格置于画布最上方一行（Top Spine）**；`"branch"` 在下方按列分排 |
| `topology.subflows[].unknown_extensions.stage_order` | 递增整数 (`1, 2, ...`) | 决定 Top Spine 主线各阶段的严格左到右次序 |
| `topology.subflows[].unknown_extensions.branch_order` | 递增整数 (`1, 2, ...`) | 决定主线下方支线的自上而下排列顺序 |
| `topology.subflows[].unknown_extensions.step_badge` | 短徽标（如 `02 · 场景与互动`） | 覆盖默认千篇一律的“核心阶段”标签，给出清晰的步骤序号与阶段定位 |
| `topology.subflows[].unknown_extensions.standalone_delivery` | `true` | 该支线自带终点（不自动补连终检门禁或交付工作台） |
| `topology.subflows[].unknown_extensions.summary_zh` | 阶段中文一句话总结 | 流程图卡片核心中文说明（卡片内完整展示至多 3 行） |
| `topology.subflows[].unknown_extensions.source_doc` | 相对文档路径 | 标注该流程卡片源自哪份设计/指令文档 |
| `topology.subflows[].steps[].target_ref` | 工具/角色 ID | 在右侧面板自动聚合并可一键跳转到源码锚点与 Shiki 切片 |

## 3. 无重叠正交路由、破环与可读性规范

1. **卡片等高与 3 行可读**：流程图模式节点固定与 `FLOWCHART_CARD_WIDTH`（`276`）× `FLOWCHART_CARD_HEIGHT`（`188`，卡内展开角色说明时为 `316`）一致；正文使用高对比度 `3` 行展示（`line-clamp-3`），`fitView` 保持紧凑留白（`padding: 0.08`）确保桌面宽屏直接可读。
2. **破环顺序与 ELK 避障**：`graph-mapper.ts` 排序边时 MUST 将 `kind === "fallback"` 置于最后、正向边前置，并在 `flowchart` 布局中启用 `"elk.layered.cycleBreaking.strategy": "DEPTH_FIRST"`，严禁 ELK 将回修闭环反向翻转导致门禁节点倒退到最左侧；连线通过 [ElkRoutedEdge.tsx](../web/client/perspectives/architecture/ElkRoutedEdge.tsx) 渲染 `bendPoints` 圆角正交线。
3. **打回重修闭环**：终检/质检节点向生产阶段回流的 `fallback` 边使用红色虚线，且连线文案直接准确表达目标阶段（例如 `退回修改`）。

## 4. Harness 点击右侧竖向流程图规范（禁止硬编码他库文案）

- 任何与安全护栏、质量门禁、生命周期钩子、沙箱隔离、工具权限或预算熔断相关的节点（`isReviewGate`、`hook`、`budget_recovery`、`sandbox_policy`、`tool_permission`），点击后右侧 `InspectorDrawer` 顶部 MUST 渲染 [HarnessVerticalFlow.tsx](../web/client/components/HarnessVerticalFlow.tsx) **竖向闭环流程图**：
  - 节点自上而下串联：`送审/自检输入` → `质量门禁核验（动态读取当前 subflow.steps）` → `5层体检/预算熔断` → 双分支结果卡（动态读取 `fallback` 目标与交付目标，**严禁硬编码特定工程如 `FinalReviewer` 或 `5198` 的文案**）。
- 右侧同时提供直达 `Harness 体检` 5 层评分台的入口及锚定脚本的源码切片预览。
