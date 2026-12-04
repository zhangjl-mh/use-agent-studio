# Parsers & Guards Rule (`web/server/parsers/**`, `scripts/**`, `evals/**`)

AppliesTo: `web/server/parsers/**`, `scripts/**`, `evals/**`

## MUST

- 保持三路解析器职责正交：`skills-parser.ts` 负责 Skill 定义、`agents-parser.ts` 负责 Agent 拓扑、`harness-parser.ts` 负责权限/沙箱/Hooks/预算，`harness-compliance.ts` 负责 5 层规范与合格度打分。
- 新增工具/Hook/规则节点若标为 `code_confirmed`，必须在 `binding-lock.json` 生成可校验锚点并通过 `node scripts/parse-purity-guard.mjs`。
- 解析无 `src/agent.ts` 的 Skill 主导工程时，MUST 联动扫描 `references/*.md` 阶段标题、`template/TEMPLATE.md` 与可执行脚本目录（`assets/scripts`、`workbench/scripts`、`publish`、`*-export`），严禁仅提取 frontmatter 形成空壳。
- 蓝图扩展字段应按 `references/flowchart-design.md` 标明 `route_role` / `stage_order` / `step_badge` / `standalone_delivery`，确保工作台自动把主路线置顶并避免支线虚假串联；轻量级 Skill 严控为 `3–5` 列、`5–7` 张大白话卡片，禁止人为拆碎。
- 每次修复解析、流程图建模或校验缺陷后，MUST 完成沉淀闭环：同步更新规则/指南文档、`evals/evals.json` 或 `web/tests/` 回归用例，并在 `CHANGELOG.md` 留痕。

## NEVER

- 严禁仅因 `SKILL.md` 文字描述就将该技能涉及工具标为 `allow` 或沙箱标为 `unrestricted`。
- 严禁在文档、配置或 `blueprints/*/manifest.json` 中写入个人本机绝对路径。
