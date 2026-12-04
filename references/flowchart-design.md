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

## 5. subflow id 关键词路由陷阱（建模必读）

[graph-mapper.ts](../web/client/perspectives/architecture/graph-mapper.ts) 的 Case A（`subflows.length > 0 && skills.length > 0`）**按 id 关键词决定卡片形态**，而不是按 `route_role`。命名踩坑会静默改变整张图的语义：

| id 关键词 / 条件 | 实际后果 | 踩坑示例 |
|---|---|---|
| 含 `triage` | 该 subflow **不单独出卡**，与 `skills[0]` 合并成「01 · 技能入口与分流」，其 `summary_zh` 变成入口卡副标题 | 把「前置确认」阶段命名为 `sf_triage_confirm`，结果它消失了 |
| 含 `review` **或** `kind === "loop"` | 升级为橙色 Harness 门禁卡（`flowchart_harness`、强制虚线、点击下钻竖向流程） | **把正常阶段的循环标成 `kind: "loop"`，该阶段会顶掉真正的终检门禁** |
| 含 `delivery` | 升级为交付卡（`flowchart_delivery`），并自动接收门禁的「通过交付」边 | 一个仅是收尾清理的阶段被迫承担交付语义 |
| 无出边的 mainline / branch | 自动补一条「送审终检」边连到门禁 | 支线因此被错误串进主链，必须为每条支线显式给出边 |
| 门禁无 `fallback` 出边 | 自动补「打回重修」，目标优先取 id 含 `stage_5` 的 mainline，否则 `mainlineFlows[0]` | 回修箭头指向了错误阶段 |

**结论**：阶段内自带循环时，用 `kind: "sequential_with_retry"` 表达轮次，用 `kind: "fallback"` 的边表达回流；**只有真正的终检门禁才允许 id 含 `review` 或 `kind: "loop"`**。

## 6. 列数与可读性的算术约束

卡片固定 `276 × 188`（展开角色时 `316`），`fitView` 只能等比缩放，因此**列数直接决定正文字号**：

- `4` 列（约 `4 × 276 + 3 × 90 ≈ 1370px`）→ `1440p` 屏幕缩放约 `0.95`，正文接近原字号，属于安全区；
- `5` 列（约 `1740px`）→ `1680px` 视口实测缩放 `0.71`，卡内正文约 `8px`，标题尚可读、细节偏小；
- `6` 列以上同样宽度下缩放到 `0.6` 以下，正文实际不可读。

因此轻量级 Skill **优先控制在 `4` 列以内**；确有必要到 `5` 列时，须把卡片正文压到一句话（`summary_zh ≤ 40` 字），并在交付汇报中说明「宽屏 `1920px+` 方可获得最佳字号」。



## 7. 一览表行序：主线恒在支线之前

[FlowSummaryTable.tsx](../web/client/perspectives/architecture/FlowSummaryTable.tsx) 的行序 MUST 由 [graph-mapper.ts](../web/client/perspectives/architecture/graph-mapper.ts) 的 `sortFlowSummaryNodes` 统一给出，禁止在组件内另算一套：

- 节点数据 MUST 携带结构化 `routeRole: "mainline" | "branch"` 与 `routeOrder`（主线取 `stage_order`，支线取 `branch_order`，入口 `-1`、终检 `90`、交付 `91` 兜底）；
- 排序 MUST 先按 `routeRole` 分组（主线全序列在前、支线在后），再按 `routeOrder` 升序；
- **NEVER 用 `stepBadge.startsWith("支线")` 判定支线**——一旦用户自定义角标（如「旁路 · 事实自查」），就会被误判为主线并插队到主线末阶段（`05 · 共识门禁`）之前，且角标配色也会误用「核心主线」紫色。该前缀判断仅作为老蓝图缺 `routeRole` 时的兼容回退。

回归用例：[flow-summary-order.test.ts](../web/tests/flow-summary-order.test.ts)（主线序 / 结构化判定 / 旧角标回退 三条）。
