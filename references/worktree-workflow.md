# 隔离 Worktree 施工与四重验证操作流程

1. **读取变更单**：
   ```bash
   node scripts/studio.mjs changeset pending --project <target_repo>
   ```
   核对 `stage1_design_intent.semantic_ops` 与 `allowed_scope.files`。

2. **创建/获取隔离 Worktree**：
   ```bash
   node scripts/studio.mjs worktree prepare --project <target_repo>
   ```
   后续一切写操作**仅限在返回的 `worktree_path` 内执行**。

3. **严格白名单施工**：
   - 只允许修改 `allowed_scope.files` 中的文件及对应锚点；
   - 严禁修改未变更文件、严禁修改 Worktree 中的 `.agent-studio/`。

4. **运行技能 Harness 验证门禁**：
   ```bash
   node scripts/align-verify-guard.mjs --project <target_repo>
   ```
   门禁依次检查：`anti_tamper`（越界审计）、`incremental_align`（增量对齐）、`static_schema`（静态与 Schema）、`unit_tests`（工程单测）。

5. **收口**：
   全部通过（`ready_to_merge`）后，提示用户在 Web 工作台“变更合入”页查看 `@pierre/diffs` 真实代码差异并点击“确认合入主目录”。
