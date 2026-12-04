# Changelog

## 0.3.5 - 2026-12-04

- **补齐对外门面**：新增根目录 [README.md](README.md)（痛点对比、30 秒 Demo、五个核心能力、命令速查、宿主接入、边界取舍）与 [LICENSE](LICENSE)（MIT），使陌生访客进入仓库首页即可判断"这是什么、值不值得 Star"。两者均不在 `skill-hygiene-check.mjs` 的 `forbiddenRootEntries` 内，不影响结构自检。
- **真实截图与演示动图入库**：新增 `docs/assets/`（`flow-grilling.png` 主线流程图、`flow-table.png` 全流程一览表、`vertical-loop.png` 竖向闭环局部、`harness-audit.png` 5 层体检、`demo.gif` 9 秒演示：流程图 → 一览表 → 5 层体检），全部由 `serve` 实际渲染后截取；主图选用 `grilling` 蓝图（5 主线 + 1 旁路），比 `sample-harness-agent`（3 卡片、英文内容）更能体现单线可读性。
- **修复一览表行序被支线插队**：根因是支线判定依赖 `stepBadge.startsWith("支线")`，用户自定义角标（如「旁路 · 事实自查」）即可绕过，导致支线排到主线末阶段（`05 · 共识门禁`）之前、配色也误用「核心主线」紫色。现由 [graph-mapper.ts](web/client/perspectives/architecture/graph-mapper.ts) 统一产出结构化 `routeRole` / `routeOrder`（入口 `-1`、主线取 `stage_order`、终检 `90`、交付 `91`、支线取 `branch_order`），并新增导出 `sortFlowSummaryNodes` / `isBranchFlowNode` 供一览表复用；角标前缀仅作老蓝图兼容回退。
- **沉淀与回归**：[flowchart-design.md](references/flowchart-design.md) 新增 §7「一览表行序：主线恒在支线之前」；新增 [flow-summary-order.test.ts](web/tests/flow-summary-order.test.ts) 3 条用例（主线序 / 结构化判定 / 旧角标回退），全套 9 文件 28 用例通过，`typecheck` 与 `build` 均绿。

## 0.3.4 - 2026-12-04

- **消除「产物落后于源码」的静默故障**：新增 [build-freshness.mjs](scripts/lib/build-freshness.mjs) 纯函数（`assessBuildFreshness` / `newestSourceMtime`），[studio.mjs](scripts/studio.mjs) 转发前据此自检 `web/dist-server`：缺失或比 `web/server/**` 旧时自动执行 `npm run build:server` 并复检，重建失败即退出；新增 `--no-auto-build` 供 CI 显式关闭。此前 `dist-server` 被 `web/.gitignore` 忽略，改完 TS 忘记重建会让 CLI 静默运行旧逻辑。
- **沉淀 subflow id 关键词路由陷阱**：[flowchart-design.md](references/flowchart-design.md) 新增 §5，明示 `graph-mapper.ts` 按 `triage` / `review` / `delivery` / `kind:"loop"` 决定卡片形态，并列出「无出边自动连门禁」「门禁自动补打回」两条隐式行为——把正常阶段的循环误标为 `kind:"loop"` 会顶掉真正的终检门禁。
- **量出列数与字号的算术约束**：同文档新增 §6，记录 `5` 列在 `1680px` 视口下 `fitView` 实测缩放 `0.71`（卡内正文约 `8px`），明确轻量级 Skill 优先 `≤4` 列、必要时压缩 `summary_zh`。
- **补齐回归与澄清口径**：新增 [studio-cli-freshness.test.ts](web/tests/studio-cli-freshness.test.ts) 4 条用例（缺失 / 过期 / 新鲜 / 忽略 `node_modules` 与非源码后缀）；[SKILL.md](SKILL.md) 明确双门禁的审计对象不同（`parse-purity-guard` 审目标工程、`skill-hygiene-check` 只自检本技能）；[AGENTS.md](AGENTS.md) 与 [parsers-and-guards.md](.agent/rules/parsers-and-guards.md) 补入自动重建纪律与 hooks 未接线时以手动命令为准。

## 0.3.3 - 2026-12-03

- **单线到底的流程图与卡内原位展开角色工具**：响应用户“能否放在一条线路上”的交互反馈，[ArchitectureCanvas.tsx](web/client/perspectives/architecture/ArchitectureCanvas.tsx)、[StudioNodeCard.tsx](web/client/perspectives/architecture/StudioNodeCard.tsx) 与 [graph-mapper.ts](web/client/perspectives/architecture/graph-mapper.ts) 将 `展开角色工具` 改为在当前单行流程卡片内部原位展开对应角色与工具职责摘要（并放宽胶囊数量上限至 `4` 个），彻底消除点击后在画布下方另起三层依赖树的问题；同时将 `use-littlecool-and-xingxing` 蓝图收敛为 `01 → 02 ↔ 03 → 04` 纯单线 4 阶段模型并更新规范文档与回归单测。

## 0.3.2 - 2026-12-03

- **克制聚焦的单图架构与一键「一览表」**：重构 [ArchitectureCanvas.tsx](web/client/perspectives/architecture/ArchitectureCanvas.tsx) 与新增 [FlowSummaryTable.tsx](web/client/perspectives/architecture/FlowSummaryTable.tsx)，提供清晰的 `[ 流程图 | 一览表 ]` 切换：
  - 流程图默认收起底部底层依赖网（`showUnifiedDeps ?? false`），仅以 **3–4 列 / 4–5 张大字高清卡片**呈现主线与独立支线，缩放占比显著提升，消除双图堆叠导致的文字过小与凌乱感；
  - 一览表将全流程梳理为「步骤定位 / 阶段名称 / 核心逻辑 / 角色与工具 / 流向与结果」一张逻辑严密的中文清单，支持点击任一行或角色工具胶囊直达右侧源码与 Harness 详情。
- **卡片去噪与紧凑排布**：[StudioNodeCard.tsx](web/client/perspectives/architecture/StudioNodeCard.tsx) 移除流程图卡片上的虚线边框与重复的「推断/代码确认」角标刷屏，改为右上角极简状态圆点；[graph-mapper.ts](web/client/perspectives/architecture/graph-mapper.ts) 入口卡标题去除冗余英文括号并收紧 ELK 层间距（`38/32`）。

## 0.3.1 - 2026-12-03

- **单图一体化画布（合并「整体流程图」与「角色与工具明细」）**：取消割裂的双页签切换，改为统一 `全景流程图`——流程卡底部直接内嵌可点击的角色/工具胶囊标签，并在同画布下方合并展示紧凑 `DOWN` 排布的「角色、工具与安全护栏依赖网」（工具 `<= 6` 默认合并展开，可一键收起/展开），支持上下跨区双向聚光灯高亮（`computeSpotlightNeighbors`）。

## 0.3.0 - 2026-12-03

- **清晰易懂流程图设计准则**：在 `SKILL.md`、`references/flowchart-design.md`、`references/parse-skills.md` 与 `.agent/rules/` 明确“轻量 Skill 控制 `3–5` 列 / `5–7` 张大白话卡片、主线 3 秒读懂、自定义 `step_badge` 代替千篇一律标签、回修环尽量邻接”等铁律。
- **修复 ELK 破环倒置与卡片可读性**：`graph-mapper.ts` 排序边时将 `fallback` 置后并启用 `"elk.layered.cycleBreaking.strategy": "DEPTH_FIRST"`，避免门禁节点被翻转至首列；`StudioNodeCard.tsx` 与 `ArchitectureCanvas.tsx` 放宽至 3 行高对比度说明与紧凑 `fitView` 留白（`padding: 0.06`）。
- **消除 `HarnessVerticalFlow.tsx` 跨工程硬编码**：改为动态读取当前 `blueprint` 的质检步骤、上下文隔离角色、`fallback` 退回目标与交付目标，彻底移除残留的特定项目文案。
- **修复 `scan --save` 同级路径相对化与演进闭环**：`web/server/cli/main.ts` 通过 `realpathSync.native` 生成 `../<slug>` 避免写入个人绝对路径；新增 `use-littlecool-and-xingxing` 布局回归单测、`evals/evals.json` 第 7–8 号用例，并将“每次纠偏/改动必沉淀三件套”写入技能底座规范。

## 0.2.0 - 2026-12-03

- **沉淀 Skill 全链路与流程图设计规范**：新增 [flowchart-design.md](references/flowchart-design.md)，升级 [SKILL.md](SKILL.md)、[parse-skills.md](references/parse-skills.md)、`.agent/rules/` 与 `evals/evals.json`，明确主路线置顶（`route_role: "mainline"` / `stage_order`）、支线独立终点（`standalone_delivery`）与全中文语义描述要求。
- **强化 Skill 主导型工程自动扫描**：增强 `skills-parser.ts` 与 `project-scanner.ts`，自动识别 `references/*.md` 阶段标题（`discovered_phases`）、路由表多分支与本地执行脚本（`file_whole` 确定性锚点）。
- **工作台视觉与 ELK 避障正交路由**：统一默认横向流程方向，新增 `ElkRoutedEdge.tsx` 结合 `LONGEST_PATH_SOURCE` + 等高卡片实现零重叠路由，并新增 `HarnessVerticalFlow.tsx` 支持点击任一 Harness/质检节点在右侧竖向查看闭环流程图。
- **工程防坑加固**：`http-server.ts` 增加 Windows Junction `realpathSync.native` 去重与 `Cache-Control: no-store`。

## 0.1.0 - 2026-12-02

- 初始化 `use-agent-studio` 技能规范与标准目录结构（`web/`、`service/`、`harness/`、`references/`、`agents/`、`governance.yaml`）。
  - 注：`service/` 与 `harness/` 已于 `0.2.0` 起统一收敛进 `web/`（`server/` + `tests/`），当时路径仅作历史记录。
- 拆分并实现 **Skills / Agent / Harness** 三路独立确定性解析器（`service/src/parsers/`）与 `studio scan` 命令。
- 内置 4 项技能自身 Harness 门禁脚本（`parse_purity_guard`、`scope_tamper_guard`、`align_verify_guard`、`skill_hygiene_check`）。
- 落地 `web/` 极简三工作面可视化工作台（导图态/流程态、Spotlight、上下文视野、Harness 护栏与 `@pierre/diffs` 合入台）。
