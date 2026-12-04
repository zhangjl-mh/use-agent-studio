# 解析规范 2：解析 Agent（`parse-agents`）

> 职责边界：**只关注智能体角色、控制编排、子流程与上下文/状态契约**；工具授权矩阵与沙箱隔离交给 `parse-harness.md` 处理。

## 1. 扫描对象（Input Files）

1. 主 Agent 入口源码：`src/agent.{ts,js,py}`、`src/agents/**`、`agent.{ts,js,py}`、`main.{ts,js,py}`
2. 编排与图定义：工作流/Subflow 定义文件、Subagent 配置文件
3. 状态 Schema 与 Prompt 组装模块：共享状态类型定义、历史裁剪/Compaction 逻辑

## 2. 提取字段与映射归宿

### A. 拓扑编排（`$.topology`）
- **`agents[]`**：角色 ID、名称、运行模式（`autonomous_loop` | `subagent` | `router` | `worker`）、模型配置、`skill_refs`、`tool_refs`、`subagent_refs`。
- **`tools[]`**：被 Agent 显式注册或调用的工具节点（`builtin` / `mcp` / `local_script` / `external_api`）。
- **`subflows[]` & `edges[]`**：显式顺序、条件分支、并行与重试回环（`sequential_with_retry`、`conditional`、`handoff`、`fallback`）。

### B. 上下文与状态契约（`$.state_context_contract`）
- **`shared_state_fields[]`**：每个共享字段由谁写入（`writers`）、由谁读取（`readers`）。
- **`context_boundaries[]`**：每个角色是否继承父历史（`inherits_parent_history`）、可见 Skills 白名单（`visible_skills`）、注入制品（`injected_artifacts`）与压缩阈值（`compaction_policy`）。

## 3. Binding Lock 与可信度铁律

- **代码符号锚定**：TypeScript/JavaScript 入口函数或类必须使用 `governance_zone: "anchored_code"` + `anchor: { "type": "ast_symbol", "symbol": "<ExportedSymbol>" }`。
- **动态控制流严禁瞎猜为确定**：如果某条 `edge` 或 `subflow` 是 AI 读代码分支推断出来的（而不是声明式图配置），必须标为 `provenance: "ai_inferred"`，并在 `binding-lock.json` 中标记 `governance_zone: "inferred_readonly"`（不参与自动化破坏性改码门禁）。
