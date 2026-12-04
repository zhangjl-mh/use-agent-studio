# 解析规范 3：解析 Harness（`parse-harness`）

> 职责边界：**专职提取安全护栏、权限矩阵、沙箱隔离、生命周期 Hooks、机器质量探针与失败恢复策略**。Harness 是系统可信底线，宁缺毋滥、宁保守勿乐观。

## 1. 扫描对象（Input Files）

1. **书写与规则层**：`AGENTS.md` / `CLAUDE.md`（检查是否 <= 150 行、含命令与 MUST/NEVER）、`.agent/rules/**`、`.claude/rules/**`、`docs/agent/**`
2. **策略与权限矩阵**：`config/harness.{yaml,yml,json}`、`config/mcp-policy.json`、`.mcp.json`、`governance.yaml`（含 `guardrails`: `auto_allow` / `hitl_confirm` / `hard_block`）
3. **生命周期 Hooks 与工程质量探针**：`src/hooks/**`、`hooks/**`、`.agent/hooks/**`、`.claude/hooks/**`、`scripts/*guard*`、`harness/**`
4. **验收信号、回归 Eval 与状态外置**：`.agent/evals/**`、`evals/*.json`、`PROGRESS.md`、`blueprints/**` / `.agent-studio/**`

## 2. 提取字段与映射归宿（`$.harness_policy_matrix` & `$.harness_engineering`）

| 区块 | 必须识别的工程事实 |
|---|---|
| `tool_permissions[]` | 主体 × 工具 × 放行级别 × `guardrail_tier`（`auto_allow` / `hitl_confirm` / `hard_block`）× 风险等级 |
| `sandbox_policies[]` | 可写目录白名单（`fs_write_roots`）、可读目录、网络模式、允许透传环境变量 |
| `hooks[]` | 触发阶段、匹配器、执行动作（`.agent/hooks/` 与 `scripts/*guard*` 锚定为 `file_whole`） |
| `budget_and_recovery` | `max_turns`、`max_retries`、`circuit_breaker_max_failures`（防死循环熔断）、`checkpoint_strategy`、`fallback_behavior` |
| `harness_engineering` | 5 层目录清查清单 + `instruction_specs`（行预算检测）+ 5 维度**合格度自检对照表**（`conformity_rubric`） |

## 3. 安全与可信度铁律

1. **高危默认保守**：只要没有在代码或配置里明确看到“放行（`allow`）”证据，不得将高危工具臆断为 `allow`；没有明确看到放开网络，不得标注网络畅通。
2. **锚点绑定**：
   - JSON/YAML 策略使用 `json_pointer` 或 `yaml_path` 锚点，属于 `managed_declarative`（其中 `max_turns`、`max_retries`、`timeout_ms` 可标 `tier0_patchable: true`，而**权限与沙箱路径绝不允许绕过 Tier 2 警示**）；
   - Hook 函数使用 `ast_symbol` 锚定；独立探针脚本使用 `file_whole` 锚定。
3. **无外部真实锚点，禁止标 `code_confirmed`**，否则将被 `scripts/parse-purity-guard.mjs` 直接拦截。
