# Project Overview

`use-agent-studio` 解析 Agent / Skills / Harness 工程为结构化蓝图与代码映射锁，并通过工作台与隔离 Git Worktree 护栏执行确定性校验与精准改码。

## Architecture Map

- `web/client/`: React 19 + Vite + React Flow + ELKjs + `@pierre/diffs` 工作台界面
- `web/server/`: Node 引擎、`StudioStore`、HTTP/CLI、三路解析器与 5 层规范体检 (`parsers/harness-compliance.ts`)
- `web/tests/`: Vitest 单元与 Worktree 端到端测试（唯一 `package.json` 位于 `web/package.json`）
- `blueprints/`: 集中存储解析产物（`<slug>/manifest.json` 等），不污染外部源码库
- `scripts/`: 封装 CLI (`studio.mjs`) 与 Harness 硬门禁 (`parse-purity-guard.mjs`, `scope-tamper-guard.mjs`, `align-verify-guard.mjs`, `skill-hygiene-check.mjs`)
- `.agent/rules/` & `.agent/hooks/`: 场景下沉规则与确定性验证钩子
- `references/` & `evals/`: 按需披露协议规范与回归评测固件 (`evals/evals.json`, `evals/fixtures/`)

## Mandatory Commands

- 类型检查: `npm.cmd --prefix web run typecheck`
- 构建全栈: `npm.cmd --prefix web run build`
- 服务端增量重建: `npm.cmd --prefix web run build:server`（`scripts/studio.mjs` 检测到 `dist-server` 过期时会自动执行）
- 单元测试: `npm.cmd --prefix web test`
- 规范体检: `node scripts/studio.mjs audit --project <dir>`
- 结构自检: `node scripts/skill-hygiene-check.mjs`

## Hard Constraints (MUST / NEVER)

- MUST 将所有前后端源码、构建产物与 `node_modules/` 放在 `web/`；NEVER 在仓库根目录生成 `package.json`、`package-lock.json`、`.gitignore` 或 `node_modules/`。
- MUST 对标注 `code_confirmed` 的蓝图节点提供真实 `binding-lock.json` 锚点；NEVER 伪造或仅凭文案猜测权限与沙箱策略。
- MUST 仅在 `worktree prepare` 隔离目录且白名单 `allowed_scope.files` 内施工；NEVER 直接手改 `.agent-studio/`、`blueprints/` 元数据或使用 `--no-verify` 跳过检查。
- MUST 对高危操作分级执行（只读/单测 `auto_allow`、改库/外部请求 `hitl_confirm`、`rm -rf`/读 `.env`/`DROP TABLE`/`--force` `hard_block`）；NEVER 在规范中硬编码本机绝对路径。

## Verification Protocol & Fuse

1. 修改 `web/` 代码后必须依次执行 `npm.cmd --prefix web run typecheck`、`npm.cmd --prefix web run build` 与 `npm.cmd --prefix web test`，退出码均须为 `0`。
2. 变更底座规范或脚本后必须通过 `node scripts/skill-hygiene-check.mjs` 与 `node scripts/parse-purity-guard.mjs`。
3. 防死循环熔断：Worktree 连续 `3` 次验证失败（`circuit_breaker_tripped: true`）必须立即停止自动重试，保留现场并交由人工介入（HITL）。
4. 持续演进沉淀：每次纠偏或修复问题后，同步沉淀规则/参考文档、`web/tests/` 或 `evals/evals.json` 回归用例与 `CHANGELOG.md`（入口文档始终 ≤ 150 行）。
5. `.agent/hooks/post-edit-verify.mjs` 只在宿主已挂载 hooks 时自动执行；接线状态不确定时，一律以第 1 条的手动命令为准，不得假定钩子已经跑过。

## Extended Docs (按需读取)

- 4+1 数据协议真相源: `references/contracts.md`、`web/server/schemas/`
- 三路解析与 5 层规范细则: `references/parse-skills.md`、`references/parse-agents.md`、`references/parse-harness.md`
- 蓝图建模与流程图布局规范: `references/flowchart-design.md`（主路线置顶、ELK 避障正交路由与 Harness 竖向详情图）
- 隔离分支施工流程: `references/worktree-workflow.md`
- 局部规则: `.agent/rules/web-runtime.md`、`.agent/rules/parsers-and-guards.md`
