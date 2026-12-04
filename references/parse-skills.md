# 解析规范 1：解析 Skills（`parse-skills`）

> 职责边界：**只关注静态能力单元（Skill）的定义、触发与附属资源**；不负责推断主 Agent 循环拓扑，不负责越权判定运行期沙箱。

## 1. 扫描对象（Input Files）

1. `SKILL.md`（位于工程根目录或 `skills/**/SKILL.md`）
2. `governance.yaml`（若目标工程遵循技能库治理规范）
3. `agents/openai.yaml`（UI 显示名与默认触发提示）
4. Skill 目录下的 `references/`、`scripts/`、`assets/`（用于识别潜在工具脚本与渐进披露文档）

## 2. 提取字段与映射归宿

| 提取项 | 来源 | 写入 Blueprint 路径 |
|---|---|---|
| `id` | `skill_<slug>`（规范化标识符） | `$.topology.skills[id=...].id` |
| `name` | Frontmatter `name` | `$.topology.skills[id=...].name` |
| `description` | Frontmatter `description` | `$.topology.skills[id=...].description` |
| `trigger_mode` | Frontmatter `trigger_mode`；若含渐进加载描述或未显式声明默认推断 `progressive_disclosure` | `$.topology.skills[id=...].trigger_mode` |
| `trigger_condition` | Frontmatter `trigger_condition` 或正文触发段落提炼 | `$.topology.skills[id=...].trigger_condition` |
| `allowed_tools` | Frontmatter `allowed_tools` / `tools`（如缺失则在正文中谨慎推断） | `$.topology.skills[id=...].allowed_tools` |

## 3. Binding Lock 与可信度铁律

- **必须生成确定性锚点**：`governance_zone: "managed_declarative"`，`anchor: { "type": "markdown_frontmatter_and_body", "keys": ["name", "description", ...], "include_body": false }`。
- **可信度判定**：
  - Frontmatter 明确写出的 `name` / `description` / `trigger_mode` → **`code_confirmed`**（且可开启 `tier0_patchable: true`）；
  - 磁盘真实存在的执行脚本（`scripts/*`、`assets/scripts/*`、`workbench/scripts/*`、`publish/*`、`*-export/*`）可按 `file_whole` 锚定为 **`code_confirmed`**；
  - 从 Markdown 正文归纳出的触发条件、流程分支与逻辑角色 → **`ai_inferred`**（严禁冒充确定解析，需在 `unknown_extensions.source_doc` 注明依据文档）。

## 4. Skill 全链路工作流与流程图抓取规范（防空壳、防过碎约束）

> 针对无 `src/agent.ts` 的 Skill 主导型工程，**NEVER 只输出 1 张 Skill 卡 + 1 张 Harness 卡的“最外层两步空壳”**，同时 **NEVER 把简单 Skill 拆成 7+ 列迷宫**；MUST 按工程复杂度与以下四层读取 `SKILL.md` 全文、`references/**/*.md`、`template/TEMPLATE.md` 与执行脚本，产出直白可读的端到端工作流程图：

1. **01 · 入口分流与范围判定**：提取“何时触发、先判断哪类请求（如图文创作 vs 纯文案/提示词）、未选模式时是否先做只读检查或追问 1 句并给默认版”，建成分流 `subflow` 与清晰 `conditional` 分支边，确保每条独立用法均有独立出口边，**不得把并行可选路线错误串成必经单行道**。
2. **02 · 按复杂度适度拆解主线与支线**：
   - 轻量级内容/工具 Skill 控制为 **`3–5` 列、`5–7` 张卡片总计**，主线只保留一眼看懂的关键阶段（如 `入口分流 → 构思场景 → 出图制作 → 质检门禁 → 清理交付`），不把同类微操作拆成多张卡；
   - 多阶段重型工程再对照路由表拆出 `4–5` 个主线阶段与若干支线，区分 `approval` 人工拍板与 `sequential_with_retry` 自动流水线，并在 `step` 写入通俗中文与 `target_ref`。
3. **03 · 独立质量门禁与回修闭环**：提取自检清单、独立 Subagent 审校、冒烟/一致性校验及退回修改规则，用 `fallback` 边连回需返工的生产步骤（连线标签 ≤ 8 字，避免触发误映射词汇）。
4. **04 · 交付扩展与脚本绑定**：将工作台启动、去水印清理、工程导出、社媒发布等收尾动作收敛为交付节点；每个本地脚本必须在 `topology.tools[]` 建卡并在步骤中引用（无本地脚本但 `governance.yaml` 声明了 `external_effects` 的外部服务，可按 `yaml_path` 锚定）。
5. **大白话可读性与 3 秒自检**：所有 `agents`、`tools`、`subflows` 及 `skill` 扩展字段（`display_name_zh`、`step_badge`、`summary_zh`）均需使用零行话的通俗中文；出图后须站在一线用户视角自检“3 秒内能否看懂每步做什么、往哪分叉”，细则详见 [flowchart-design.md](flowchart-design.md)。
