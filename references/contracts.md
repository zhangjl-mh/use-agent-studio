# 4+1 数据协议契约规范

目标工程初始化后，所有状态均以纯 JSON 文件保存在 `blueprints/<slug>/`（集中存储模式，不污染目标源码库）或 `<target_repo>/.agent-studio/`（Worktree 在库改码模式）下，由 `web/server` 层 `StudioStore` 担任唯一写入者：

| 文件 | 核心职责 | 允许写入时机 |
|---|---|---|
| `manifest.json` | 工程名、`source_project_root`、当前正式修订号 `committed_revision`、测试命令与远期扩展占位 | `init` / `commit-init` / `merge` |
| `blueprint/committed.blueprint.json` | 正式生效的三元组蓝图（`topology` + `state_context_contract` + `harness_policy_matrix`） | `commit-init` / Tier 0 提交 / Worktree 验后合入 |
| `blueprint/draft.blueprint.json` | 页面调优产生的待施工草案（未合入前不影响正式版） | `draft update` |
| `binding-lock.json` | 蓝图节点 ↔ 真实文件/符号/配置路径的锚点与 SHA-256 指纹锁（含三区治理） | `commit-init` / `merge` / `drift accept` |
| `layout.json` | 纯 UI 坐标、折叠状态、当前视角（拖动节点只改此文件，绝不污染语义 Diff） | `PUT /api/layout` |
| `changesets/pending.json` | 两阶段变更单：`stage1_design_intent`（语义变化+白名单）+ `stage2_code_realization`（Worktree+4门禁结果） | `draft update` / `worktree prepare` / `verify` |

## 风险分级快慢双轨

- **Tier 0（快车道）**：仅改 `tier0_patchable: true` 的声明式参数（如 `max_turns`、`max_retries`、`timeout_ms`、Skill `description`），由 `web/server` 直接确定性修补配置文件并过单测提交。
- **Tier 1（标准轨）**：改代码逻辑、触发条件、增删节点/工具，必须由宿主 AI 在隔离 Worktree 按白名单施工并过 4 项门禁后合入。
- **Tier 2（高危门禁）**：放宽沙箱写入/网络边界、工具提权、关闭或删除 Hook/Checkpoint，必须额外填写确认理由才允许合入。
