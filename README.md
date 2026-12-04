# Agent Studio · `use-agent-studio`

**把黑盒的 `SKILL.md` / Agent / Harness 工程，透视成一张能点开的流程图 + 一份 5 层安全体检报告，并在隔离 Git Worktree 里按白名单精准改码。**

它不是又一个 Prompt 模板集合，而是给 Agent 工程配的**架构图 + 体检仪 + 手术台**：先把"这个 Skill 到底怎么跑"变成确定的结构，再判断它够不够硬，最后才允许动手改。

![9 秒演示：流程图 → 一览表 → 5 层体检](docs/assets/demo.gif)

> 9 秒走完三个视图：单线主流程图 → 一键切全流程一览表 → 5 层规范体检报告。示例工程为本仓库解析真实技能 `grilling` 的结果。

![grilling 技能解析出的单线主流程图](docs/assets/flow-grilling.png)

> 一个真实技能被解析成 **5 个主线阶段 + 1 条旁路支线**：入口分流 → 拆树算前沿 → 一轮问完 → 回填重算 → 共识门禁。绿色是代码确认的锚点，橙色是 AI 推断项，一眼分清"有据可查"和"我猜的"。

---

## 它解决的三个真问题

| 传统做法 | 实际后果 | Agent Studio 的做法 |
| --- | --- | --- |
| 流程散落在越来越长的 `SKILL.md` 自然语言里 | 三个月后自己都读不懂，AI 读得更偏 | 解析成 3–6 张中文卡片的**单线主流程图**，支线在下排独立成列 |
| 让 AI 直接改 Skill / Agent 代码 | 顺手改坏无关文件、删掉护栏、跳过测试 | 隔离 Worktree + `allowed_scope.files` 白名单 + 四项门禁 + 连败 3 次熔断 |
| 文档写"必须校验"，代码里其实没有 | 幻觉式规范，出事才发现门禁是空的 | `binding-lock.json` 逐条锚定真实代码，源码一动就报**漂移（Drift）** |

---

## 30 秒跑起来

```bash
git clone https://github.com/zhangjl-mh/use-agent-studio.git
cd use-agent-studio
npm --prefix web install
npm --prefix web run build
node scripts/studio.mjs serve --demo
```

打开 `http://127.0.0.1:4310` 即可看到内置示例工程 `sample-harness-agent` 的完整蓝图。

> 依赖：**Node.js 22.12+（或 20.19+）**，服务端还用到 `import.meta.dirname`；客户端为 Vite 8 + React 19。Windows 下同样可用，`scripts/studio.mjs` 会自动处理 `npm.cmd`。

---

## 体检任何一份现成工程

```bash
# 1. 只读体检，不写入任何文件
node scripts/studio.mjs audit --project D:/path/to/your-skill

# 2. 解析并落盘蓝图到 blueprints/<slug>/
node scripts/studio.mjs scan --project D:/path/to/your-skill --save --name your-skill

# 3. 打开工作台
node scripts/studio.mjs serve --project D:/path/to/your-skill --studio-dir blueprints/your-skill
```

体检不看文档写得多漂亮，只看**有没有可执行的东西**。下面是对一个真实技能（`grilling`）跑出来的结果——**20 / 100，0 项达标**：

![5 层规范体检报告](docs/assets/harness-audit.png)

它不会给你面子分，而是逐层指出：`SKILL.md` 缺少可执行的验证/构建命令、缺 `.agent/hooks/` 确定性钩子、缺"错误沉淀为 Rule/Eval"的回写机制。**能照出自己的空门禁，才说明体检本身不是空的。**

---

## 五个核心能力

### 1. 三路解析严格隔离，不许互相臆断

`skills` / `agents` / `harness` 三条解析链路各自读各自的证据源，禁止仅凭 `SKILL.md` 反推 Agent 循环或权限放行：

```bash
node scripts/studio.mjs scan --project <dir> --domain skills
node scripts/studio.mjs scan --project <dir> --domain agents
node scripts/studio.mjs scan --project <dir> --domain harness
```

### 2. 5 层 Harness 规范体检（可打分、可对照）

| 层级 | 检查什么 | 判定依据 |
| --- | --- | --- |
| 规范文档（低熵与分层披露） | 入口是否 ≤150 行、MUST/NEVER 是否成对、能否分层下钻 | `AGENTS.md` / `SKILL.md` / `.agent/rules/**` |
| 约束手段（确定性优先） | 有没有 guard/hook/verify 脚本兜底，而不是只靠提示词 | `scripts/**guard*.mjs`、`.agent/hooks/` |
| 完成标准（验收闭环与诊断） | 有没有可跑的 `test` / `verify` 命令和失败即停机制 | `package.json` scripts |
| 长任务管理（上下文隔离与状态外置） | 状态是否落到文件、边界是否声明 | `PROGRESS.md`、`context_boundaries` |
| 演进方式（错误沉淀为 Rule/Hook/Eval） | 每次踩坑有没有回写成规则或用例 | `.agent/rules/`、`evals/`、`web/tests/` |

### 3. 一条主线看懂的流程图 + 一键「一览表」

不用在多层依赖树里迷路：默认只画**主线 3–5 列**，角色与工具在卡片内原位展开；需要逐条核对时切到「一览表」，把"步骤定位 / 阶段 / 核心逻辑 / 角色与工具 / 流向与结果"排成一张中文清单。

![全流程一览表](docs/assets/flow-table.png)

### 4. 点击门禁节点，右侧展开竖向闭环

选中任意质检 / 门禁环节，右侧直接给出这条闭环的**真实判定路径**——汇集自检输入 → 质量门禁核验 → 工程硬门禁 → 终检判定分流 → 未通过回修 / 全绿通过。

![Harness 护栏内部竖向闭环](docs/assets/vertical-loop.png)

### 5. 改码必须过手术台：隔离 Worktree + 四项门禁

```bash
node scripts/studio.mjs changeset pending  --project <dir>   # 取待处理变更单
node scripts/studio.mjs worktree prepare   --project <dir>   # 申请隔离目录
# 仅修改 allowed_scope.files 白名单内的文件
node scripts/align-verify-guard.mjs        --project <dir>   # 四项门禁全绿才算 ready_to_merge
node scripts/studio.mjs changeset merge    --project <dir>   # 人工审阅 diff 后合入
```

四项门禁彼此独立、缺一不可：

1. **anti_tamper** —— 是否越出 Worktree、是否篡改 `.agent-studio/` 元数据；
2. **incremental_align** —— 映射锁能否按改动增量重锚，锚点是否仍真实存在；
3. **static_schema** —— 静态检查与蓝图 Schema 契约是否仍然成立；
4. **unit_tests** —— 目标工程单测独立执行。

连续 **3 次**验证失败即触发熔断（`circuit_breaker_tripped`），流程停机转人工，不再自动重试。

这套门禁自己也接受检验：仓库内 8 个测试文件 / 25 条用例，其中 4 条是 Worktree 隔离、四门禁合入与 3 次熔断的端到端用例，`npm --prefix web test` 即可复现。

---

## 命令速查

| 命令 | 作用 |
| --- | --- |
| `scan --project <dir> [--domain ...] [--save --name <slug>]` | 解析工程为三元组蓝图与映射锁 |
| `audit --project <dir> [--strict]` | 5 层规范体检（`--strict` 下不足 100 分即非零退出） |
| `status [--drift]` | 查看工程状态，按需检查代码漂移 |
| `draft update --blueprint <json>` | 提交结构调整草案 |
| `changeset pending / verify / merge / reject` | 变更单全流程 |
| `worktree prepare` | 创建隔离施工目录 |
| `drift accept --bindings <ids>` | 认可已发生的代码漂移并重锚 |
| `serve [--demo] [--port 4310]` | 启动工作台 |

---

## 作为 Skill 接入宿主工具

本目录本身就是一份标准 Skill：把 `use-agent-studio/` 整个放进宿主的 skills 目录即可。

- **Claude Code**：放入 `~/.claude/skills/use-agent-studio/`，用 `/use-agent-studio` 触发；
- **Codex / OpenAI 兼容宿主**：读取 `agents/openai.yaml` 的 `interface` 段；
- **Cursor / Antigravity / 其他支持 SKILL.md 的宿主**：把目录加入 skills 路径，按 `SKILL.md` 的工作流 A / B 调用；
- **纯命令行**：不需要任何宿主，`node scripts/studio.mjs <command>` 直接可用。

---

## 目录结构

```
SKILL.md              # Skill 入口契约（≤150 行，Agent 读这个）
AGENTS.md             # 工程总览与强制约束
scripts/              # 封装 CLI 与四项 Harness 硬门禁
  studio.mjs          # 统一入口，启动前自检 dist-server 是否落后于源码
  parse-purity-guard.mjs    # 拦截伪造的 code_confirmed 锚点
  scope-tamper-guard.mjs    # 越界与元数据篡改检查
  align-verify-guard.mjs    # 四重验证流水线
  skill-hygiene-check.mjs   # 本技能自身结构自检
web/                  # 唯一依赖与源码中心
  client/             # React 19 + React Flow + ELKjs + @pierre/diffs 工作台
  server/             # 三路解析器、5 层体检、HTTP/CLI
  tests/              # Vitest 单测与 Worktree 端到端测试
blueprints/           # 解析产物（只存蓝图，不污染被解析的工程）
references/           # 按需披露的协议与流程图设计规范
evals/                # 回归评测与固件
docs/assets/          # README 截图
```

---

## 边界与取舍

- **解析的是声明式契约与脚本锚点，不做运行时追踪**：动态生成的权限、运行时才拼出来的工具调用，只能标成 `ai_inferred`，不会被冒充成 `code_confirmed`。
- **流程图优先"看得懂"而非"画得全"**：轻量 Skill 收敛为 3–5 列，宁可拆成两页也不塞成一张蜘蛛网。
- **熔断是硬停机，不是重试**：连续 3 次验证失败后必须人工介入，这是设计约束而非可配置项。
- **只在 Git 仓库内使用**：Worktree 隔离与 diff 审阅强依赖 Git。

---

## English

**Agent Studio** parses `SKILL.md` / Agent / Harness repositories into a structured three-tuple **blueprint + binding lock**, renders it as an interactive single-mainline flowchart, scores the project against a **5-layer harness compliance rubric**, and applies approved edits inside an **isolated Git worktree** guarded by four independent gates (anti-tamper, incremental re-anchoring, schema contract, unit tests) with a 3-strike circuit breaker.

```bash
git clone https://github.com/zhangjl-mh/use-agent-studio.git
cd use-agent-studio && npm --prefix web install && npm --prefix web run build
node scripts/studio.mjs serve --demo   # http://127.0.0.1:4310
```

Requires Node.js 22.12+ (or 20.19+).

---

## License

[MIT](LICENSE)
