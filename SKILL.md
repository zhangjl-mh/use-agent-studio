---
name: use-agent-studio
description: "解析现有技能、智能体与工程护栏项目为结构化蓝图与代码映射锁，并在工作台可视化呈现；当用户在页面调整结构后，按变更白名单在隔离分支精准改码并经四项独立门禁验证。"
---

# Agent Studio (`use-agent-studio`)

将 **Agent / Skills / Harness** 工程解析为三元组蓝图、代码映射锁与 **5 层规范合格度体检报告**，在工作台呈现并按隔离门禁执行改码。

## 架构入口与分层（详情见 `AGENTS.md`）

- 执行中心与唯一依赖：`web/`（`client/` + `server/` + `tests/`）
- 集中蓝图存储：`blueprints/<slug>/`；示例与评测：`evals/`
- 门禁与封装 CLI：`scripts/studio.mjs`、`scripts/parse-purity-guard.mjs`、`scripts/align-verify-guard.mjs`
- 本技能底座规范：`AGENTS.md`、`.agent/rules/`、`.agent/hooks/`

## 强制正反约束（MUST / NEVER）

- **三路解析隔离**：MUST 分别按 [parse-skills.md](references/parse-skills.md)、[parse-agents.md](references/parse-agents.md)、[parse-harness.md](references/parse-harness.md) 提取；NEVER 仅凭 `SKILL.md` 臆断 Agent 循环或高危放行权限。
- **防幻觉锚点门禁**：MUST 为所有 `code_confirmed` 条目提供 `binding-lock.json` 真实锚点并运行 `node scripts/parse-purity-guard.mjs`；推理项必须标为 `ai_inferred`。
- **防乱改隔离施工**：MUST 仅在 `node scripts/studio.mjs worktree prepare` 创建的隔离路径及 `allowed_scope.files` 白名单内改码；NEVER 修改 `.agent-studio/`、`blueprints/` 元数据或使用 `--no-verify`。
- **独立验收与熔断**：NEVER 口头宣称“已改好”；MUST 运行 `node scripts/align-verify-guard.mjs` 使四项门禁全绿；连续 3 次验证失败触发熔断后立即停机交由人工介入（HITL）。

## 工作流 A：解析工程与 5 层规范体检

1. 执行预扫描与规范审计（不污染目标库）：
   `node scripts/studio.mjs scan --project <target_repo> --save --name <slug>`
   `node scripts/studio.mjs audit --project <target_repo>`
2. 按 [parse-skills.md](references/parse-skills.md) §4 与 [flowchart-design.md](references/flowchart-design.md) 读取 `SKILL.md` 全文、`references/**/*.md`、`template/TEMPLATE.md` 与执行脚本：
   - **流程图适度简洁且通俗易懂**：轻量级 Skill 收拢为 `3–5` 列、`5–7` 张直白中文卡片，多阶段复杂工程再拆为 `4–5` 个主线节点；通过 `route_role: "mainline" | "branch"`、`stage_order`、`branch_order`、`step_badge` 保证**主路线置顶、支线在下方分列、3 秒内看懂**；
   - 严格核对分支交接点（如确认前置结束后直接汇入中游阶段，独立文本/提示词/工具旁路设 `standalone_delivery: true`）；
   - 为所有节点补充大白话中文描述（`display_name_zh`、`summary_zh`）、步骤 `target_ref` 及真实脚本 `file_whole` / YAML 锚点，严禁退化为空壳或堆砌黑话。
3. 运行双门禁校验，注意两者审计对象不同：
   - `node scripts/parse-purity-guard.mjs --blueprint <bp.json> --binding <lock.json> --project <target_repo>` —— 审**目标工程**的蓝图，拦截伪造的 `code_confirmed`；
   - `node scripts/skill-hygiene-check.mjs` —— 只自检**本技能自身**的目录结构，不审目标工程。
4. 启动工作台 `node scripts/studio.mjs serve --project <target_repo> --studio-dir blueprints/<slug>`：桌面宽屏核验主流程图左到右零重叠、文字清晰可读、点击 Harness 节点右侧动态展示当前工程竖向闭环图；交付汇报保持简洁聚焦要点。

## 演进沉淀铁律（越用越好用）

- **NEVER 只改一次不留痕**：每次修完缺陷或收到用户关于清晰度/规范的纠偏后，MUST 同步沉淀三件事才算完成：
  1. 更新对应 `.agent/rules/*` 或 `references/*.md`（入口文件保持 ≤ 150 行低熵）；
  2. 在 `web/tests/` 或 `evals/evals.json` 补齐回归测试/用例并跑通全量验证；
  3. 在 `CHANGELOG.md` 记录本次演进要点。

## 工作流 B：隔离 Worktree 精准施工（详情见 `references/worktree-workflow.md`）

1. 拉取待处理变更单：`node scripts/studio.mjs changeset pending --project <target_repo>`。
2. 申请隔离目录：`node scripts/studio.mjs worktree prepare --project <target_repo>`。
3. 仅修改 `allowed_scope.files` 列出文件，完成后运行 `node scripts/align-verify-guard.mjs --project <target_repo>` 直至 `ready_to_merge`。
4. 提示用户在工作台“变更合入”页审阅 `@pierre/diffs` 真实差异后合入。

## 契约与自检命令

- 数据契约真相源：[references/contracts.md](references/contracts.md)（源码见 `web/server/schemas/`）
- 本技能自检：`node scripts/skill-hygiene-check.mjs`
- 转发器 `scripts/studio.mjs` 会在执行前自检 `web/dist-server` 是否落后于 `web/server/**`，过期即自动重建（`--no-auto-build` 可关闭，CI 用）。
