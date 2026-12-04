# Web Runtime Rule (`web/**`)

AppliesTo: `web/client/**`, `web/server/**`, `web/tests/**`, `web/package.json`

## MUST

- 所有前端与后端依赖统一声明于 `web/package.json`，构建/检查命令以该目录为准。
- 数据契约唯一真相源为 `web/server/schemas/`；修改契约后前端类型统一通过 `web/client/api/types.ts` 从 `@studio/schemas/*` 复用，不得手抄重复定义。
- 完成改动后必须执行：
  - `npm.cmd --prefix web run typecheck`
  - `npm.cmd --prefix web run build`
  - `npm.cmd --prefix web test`
- 架构画布与布局铁律：
  - **一条线到底 + 卡内展开 + 一览表**：画布顶部提供 `[ 流程图 | 一览表 ]` 切换——默认以单条清晰的横向主流程图呈现实操阶段（每张卡内嵌关联角色与工具胶囊），点击 `展开角色工具` 时**仅在当前单线卡片内部原位展开**各角色与工具的职责摘要，不得另起底部依赖树把流程图拆乱；切换 `一览表`（`FlowSummaryTable`）呈现完整步骤清单；
  - 默认统一采用左 → 右横向流向（`flowDirection: "RIGHT"`），切换视图或点击左侧大纲严禁自动翻转为竖向；
  - 流程图卡片固定等高（`276×188`，展开角色详情时 `316`）、实线边框去虚线噪点、右上角低噪状态圆点替代文字标签刷屏，展示高对比度 `3` 行说明，`fitView` 保持紧凑留白（`padding: 0.08`）；
  - `graph-mapper.ts` 排序边时须将 `fallback` 置后、`flowchart` 启用 `"elk.layered.cycleBreaking.strategy": "DEPTH_FIRST"`，经 ELK `bendPoints` + `ElkRoutedEdge` 绘制，确保零重叠且门禁不会倒置；
  - 点击任意 Harness 护栏、质量门禁、Hook、Sandbox、权限或预算节点，右侧详情抽屉顶部须渲染 `HarnessVerticalFlow` 竖向闭环流程图；**严禁硬编码任何具体工程的专用文案（如 `FinalReviewer`、`5198`）**，所有步骤与分支目标均从当前 `blueprint` 动态读取；
  - `cli/main.ts` 执行 `scan --save` 时须经 `realpathSync.native` 归一化路径，确保同级技能自动写入 `../<slug>` 相对路径，不写入个人绝对路径；
  - HTTP 服务须对 `knownProjects` 用 `realpathSync.native` 去重（防 Windows Junction 重复工程），并对接口与静态资源发送 `Cache-Control: no-store`。
- 持续演进闭环：每次修复布局、文案或解析缺陷后，须同步沉淀规则文档、`web/tests/` 或 `evals/evals.json` 回归用例与 `CHANGELOG.md`。

## NEVER

- 严禁在 `web/tests/` 中破坏现有 `evals/fixtures/sample-harness-agent/` 洁净度（不得向该 fixture 目录写入 `.agent-studio/`）。
- 严禁通过 `--no-verify` 或跳过断言掩盖类型与运行时错误。
