import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { normalizeRepoPath } from "../engine/binding-engine.js";
import type {
  ConformityRubricItem,
  ContextBoundary,
  HarnessEngineeringAudit,
  InstructionSpecEntry,
} from "../schemas/blueprint.js";
import type { AgentsParseResult } from "./agents-parser.js";
import type { HarnessParseResult } from "./harness-parser.js";
import type { SkillsParseResult } from "./skills-parser.js";

function listFilesIfExists(projectRoot: string, relDir: string, filter?: RegExp): string[] {
  const absDir = path.join(projectRoot, relDir);
  if (!existsSync(absDir)) return [];
  const results: string[] = [];

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const rel = normalizeRepoPath(path.relative(projectRoot, full));
        if (!filter || filter.test(rel)) results.push(rel);
      }
    }
  }

  walk(absDir);
  return results.sort();
}

function listPackageScripts(projectRoot: string): Record<string, string> {
  const combined: Record<string, string> = {};
  for (const relPkg of ["package.json", "web/package.json"]) {
    const abs = path.join(projectRoot, relPkg);
    if (!existsSync(abs)) continue;
    try {
      const parsed = JSON.parse(readFileSync(abs, "utf8")) as { scripts?: Record<string, unknown> };
      if (parsed.scripts && typeof parsed.scripts === "object") {
        for (const [k, v] of Object.entries(parsed.scripts)) {
          if (typeof v === "string") combined[`${relPkg}:${k}`] = v;
        }
      }
    } catch {
      // Ignore invalid JSON package descriptors
    }
  }
  return combined;
}

function inspectInstructionFile(
  projectRoot: string,
  relPath: string,
  layerKind: InstructionSpecEntry["layer_kind"],
  recommendedMaxLines: number,
): InstructionSpecEntry {
  const raw = readFileSync(path.join(projectRoot, relPath), "utf8");
  const lines = raw.split(/\r?\n/);
  const hasMandatoryCommands =
    /`[^`]*\b(npm|pnpm|yarn|node|vitest|pytest|tsc|cargo|go|python|bash|sh)\b[^`]*`/i.test(raw);
  const hasMust = /\b(MUST|REQUIRED|Mandatory)\b|必须|只能|严格/i.test(raw);
  const hasNever = /\b(NEVER|FORBIDDEN|PROHIBITED)\b|严禁|禁止|不得/i.test(raw);

  // Detect oversized copied implementation code blocks inside instructions
  let maxFenceLines = 0;
  let inFence = false;
  let curFence = 0;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inFence) {
        maxFenceLines = Math.max(maxFenceLines, curFence);
        curFence = 0;
      }
      inFence = !inFence;
    } else if (inFence) {
      curFence++;
    }
  }

  return {
    id: `doc_${relPath.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`,
    file_path: relPath,
    layer_kind: layerKind,
    line_count: lines.length,
    recommended_max_lines: recommendedMaxLines,
    within_line_budget: lines.length <= recommendedMaxLines,
    has_mandatory_commands: hasMandatoryCommands,
    has_must_never_pairs: hasMust && hasNever,
    points_instead_of_copying: maxFenceLines <= 35,
    provenance: "code_confirmed",
    unknown_extensions: {},
  };
}

function dedupe(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

/**
 * Evaluates a repository against the 5-Layer Harness Engineering Spec and Compliance Rubric.
 */
export function auditHarnessEngineering(params: {
  projectRoot: string;
  skillsRes: SkillsParseResult;
  agentsRes: AgentsParseResult;
  harnessRes: HarnessParseResult;
  contextBoundaries: ContextBoundary[];
}): HarnessEngineeringAudit {
  const { projectRoot, skillsRes, agentsRes, harnessRes, contextBoundaries } = params;

  const entrySpecs = ["AGENTS.md", "CLAUDE.md"].filter((rel) => existsSync(path.join(projectRoot, rel)));
  const subDirAgents = listFilesIfExists(projectRoot, ".", /(^|\/)(web|service|src|apps)\/AGENTS\.md$/).filter(
    (p) => p !== "AGENTS.md" && !p.startsWith("evals/"),
  );
  const rules = dedupe([
    ...listFilesIfExists(projectRoot, ".agent/rules", /\.(md|ya?ml|txt)$/i),
    ...listFilesIfExists(projectRoot, ".claude/rules", /\.(md|ya?ml|txt)$/i),
    ...subDirAgents,
  ]);
  const hooks = dedupe([
    ...listFilesIfExists(projectRoot, ".agent/hooks"),
    ...listFilesIfExists(projectRoot, ".claude/hooks"),
    ...listFilesIfExists(projectRoot, "hooks"),
    ...listFilesIfExists(projectRoot, "src/hooks"),
    ...listFilesIfExists(projectRoot, "harness"),
    ...listFilesIfExists(projectRoot, "scripts", /(guard|hook|verify|hygiene).*\.(ts|js|mjs|py|sh)$/i),
  ]);
  const evals = dedupe([
    ...listFilesIfExists(projectRoot, ".agent/evals"),
    ...listFilesIfExists(projectRoot, "evals", /\.(json|ya?ml|mjs|ts|py)$/i).filter(
      (p) => !p.startsWith("evals/fixtures/"),
    ),
    ...listFilesIfExists(projectRoot, "tests", /\.(test|spec)\.(ts|js|mjs|py)$/i),
    ...listFilesIfExists(projectRoot, "web/tests", /\.(test|spec)\.(ts|js|mjs)$/i),
  ]);
  const extendedDocs = dedupe([
    ...listFilesIfExists(projectRoot, "docs/agent", /\.(md|txt)$/i),
    ...listFilesIfExists(projectRoot, "references", /\.(md|txt)$/i),
  ]);
  const stateFiles = dedupe([
    ...(["PROGRESS.md", "CHANGELOG.md"].filter((f) => existsSync(path.join(projectRoot, f)))),
    ...listFilesIfExists(projectRoot, "blueprints", /manifest\.json$/),
    ...listFilesIfExists(projectRoot, ".agent-studio", /(manifest\.json|pending\.json)$/),
  ]);

  const instructionSpecs: InstructionSpecEntry[] = [
    ...entrySpecs.map((f) => inspectInstructionFile(projectRoot, f, "root_entry", 150)),
    ...(existsSync(path.join(projectRoot, "SKILL.md"))
      ? [inspectInstructionFile(projectRoot, "SKILL.md", "skill_spec", 150)]
      : []),
    ...rules.map((f) => inspectInstructionFile(projectRoot, f, "directory_rule", 150)),
  ];

  const pkgScripts = listPackageScripts(projectRoot);
  const scriptKeys = Object.keys(pkgScripts);
  const hasStaticScripts = scriptKeys.some((k) => /(typecheck|lint|check|build)/i.test(k));
  const hasTestScripts = scriptKeys.some((k) => /(test|verify|eval)/i.test(k));

  // Build 3-tier guardrails classification (config + AGENTS.md/rules hints)
  const docTexts = [
    ...entrySpecs,
    ...rules,
  ]
    .filter((f) => existsSync(path.join(projectRoot, f)))
    .map((f) => readFileSync(path.join(projectRoot, f), "utf8"))
    .join("\n");

  const docAutoAllow = /\bauto_allow\b/i.test(docTexts) ? ["read_only", "unit_tests", "typecheck"] : [];
  const docHitlConfirm = /\bhitl_confirm\b|人工确认|HITL/i.test(docTexts)
    ? ["changeset_merge", "external_repo_write"]
    : [];
  const docHardBlock = /\bhard_block\b|硬阻断|NEVER/i.test(docTexts)
    ? ["--no-verify", "rm -rf", "DROP TABLE", "git push --force"]
    : [];

  const autoAllow = dedupe([
    ...harnessRes.tool_permissions.filter((p) => p.access === "allow").map((p) => p.tool_id),
    ...harnessRes.declared_guardrail_tiers.auto_allow,
    ...docAutoAllow,
  ]);
  const hitlConfirm = dedupe([
    ...harnessRes.tool_permissions
      .filter((p) => p.access === "allow_with_approval")
      .map((p) => p.tool_id),
    ...harnessRes.declared_guardrail_tiers.hitl_confirm,
    ...docHitlConfirm,
  ]);
  const hardBlock = dedupe([
    ...harnessRes.tool_permissions.filter((p) => p.access === "deny").map((p) => p.tool_id),
    ...harnessRes.declared_guardrail_tiers.hard_block,
    ...docHardBlock,
  ]);

  // Evaluate 5 dimensions of Conformity Rubric (合格度自检对照表)
  const rubric: ConformityRubricItem[] = [];

  // 1. 规范文档 (Context & Instruction Spec)
  const primaryEntries = instructionSpecs.filter((d) => d.layer_kind === "root_entry" || d.layer_kind === "skill_spec");
  const hasEntry = primaryEntries.length > 0;
  const allWithinBudget = hasEntry && primaryEntries.every((d) => d.within_line_budget);
  const hasCommandsAndPairs = primaryEntries.some((d) => d.has_mandatory_commands && d.has_must_never_pairs);
  const hasLayering = rules.length > 0 || extendedDocs.length > 0;
  const docAntiPatterns: string[] = [];
  if (!hasEntry) docAntiPatterns.push("缺少根目录 AGENTS.md / CLAUDE.md / SKILL.md 入口契约");
  for (const d of primaryEntries) {
    if (!d.within_line_budget) docAntiPatterns.push(`${d.file_path} 达 ${d.line_count} 行，超出 150 行精简预算`);
    if (!d.has_mandatory_commands) docAntiPatterns.push(`${d.file_path} 缺少可执行的验证/构建命令`);
    if (!d.has_must_never_pairs) docAntiPatterns.push(`${d.file_path} 缺少正面(MUST)与负面(NEVER/严禁)成对约束`);
  }
  rubric.push({
    dimension: "docs_spec",
    label: "规范文档 (低熵与分层披露)",
    status: hasEntry && allWithinBudget && hasCommandsAndPairs && hasLayering ? "qualified" : hasEntry ? "partial" : "unqualified",
    evidence: [
      ...primaryEntries.map((d) => `${d.file_path} (${d.line_count} 行)`),
      ...rules.slice(0, 3),
      ...extendedDocs.slice(0, 3),
    ],
    anti_patterns: docAntiPatterns,
    recommendation:
      docAntiPatterns.length === 0
        ? "根目录入口精简、命令化、MUST/NEVER 成对且已按规则与扩展文档分层。"
        : "新增或精简根目录 AGENTS.md (<=150 行)，下沉细则至 .agent/rules/ 与 docs/agent/。",
  });

  // 2. 约束手段 (Deterministic First)
  const detAntiPatterns: string[] = [];
  if (hooks.length === 0) detAntiPatterns.push("未配置 .agent/hooks/、hooks/ 或 scripts/*guard* 确定性钩子");
  if (!hasStaticScripts && harnessRes.sandbox_policies.length === 0) {
    detAntiPatterns.push("未发现 typecheck/lint 静态检查脚本或 Sandbox 声明");
  }
  rubric.push({
    dimension: "deterministic_enforcement",
    label: "约束手段 (确定性优先)",
    status: hooks.length > 0 && (hasStaticScripts || harnessRes.sandbox_policies.length > 0)
      ? "qualified"
      : hooks.length > 0 || hasStaticScripts
        ? "partial"
        : "unqualified",
    evidence: [
      ...hooks.slice(0, 5),
      ...scriptKeys.filter((k) => /(typecheck|lint|build)/i.test(k)).slice(0, 4),
    ],
    anti_patterns: detAntiPatterns,
    recommendation:
      detAntiPatterns.length === 0
        ? "已通过静态检查、类型校验与独立 Guard 钩子实现硬拦截。"
        : "用 typecheck/lint 与 .agent/hooks/ 硬门禁替代 Prompt 软叮嘱。",
  });

  // 3. 完成标准 (Control Loop & Verification Signals)
  const hasVerifyLoop = hasTestScripts || evals.length > 0 || hooks.some((h) => /verify/i.test(h));
  const hasFuse =
    typeof harnessRes.budget_and_recovery.max_retries === "number" &&
    harnessRes.budget_and_recovery.max_retries > 0;
  const compAntiPatterns: string[] = [];
  if (!hasVerifyLoop) compAntiPatterns.push("缺少可自动执行、退出码可判定的单测或回归 Eval 验收信号");
  if (!hasFuse) compAntiPatterns.push("未配置 max_retries 防死循环熔断上限");
  rubric.push({
    dimension: "completion_criteria",
    label: "完成标准 (验收闭环与熔断)",
    status: hasVerifyLoop && (hasTestScripts || evals.length > 0) && hasFuse
      ? "qualified"
      : hasVerifyLoop
        ? "partial"
        : "unqualified",
    evidence: [
      ...scriptKeys.filter((k) => /(test|verify|eval)/i.test(k)).slice(0, 4),
      ...evals.slice(0, 4),
      `max_retries=${harnessRes.budget_and_recovery.max_retries}, fallback=${harnessRes.budget_and_recovery.fallback_behavior}`,
    ],
    anti_patterns: compAntiPatterns,
    recommendation:
      compAntiPatterns.length === 0
        ? "任务绑定可执行校验信号，且具备失败重试上限与人工接管(HITL)熔断。"
        : "补全 test/verify 命令与连续失败熔断机制，禁止口头自证完成。",
  });

  // 4. 长任务管理 (Context & State Isolation)
  const hasIsolation =
    contextBoundaries.some((c) => c.inherits_parent_history === false) ||
    agentsRes.agents.length > 0 ||
    skillsRes.skills.some((s) => s.trigger_mode === "progressive_disclosure");
  const hasExternalState = stateFiles.length > 0 || existsSync(path.join(projectRoot, "PROGRESS.md"));
  const stateAntiPatterns: string[] = [];
  if (!hasIsolation) stateAntiPatterns.push("缺少子智能体/渐进披露上下文隔离边界");
  if (!hasExternalState) stateAntiPatterns.push("缺少 PROGRESS.md / manifest 等外部状态持久化载体");
  rubric.push({
    dimension: "long_task_management",
    label: "长任务管理 (上下文隔离与状态外置)",
    status: hasIsolation && hasExternalState ? "qualified" : hasIsolation || hasExternalState ? "partial" : "unqualified",
    evidence: [
      ...stateFiles.slice(0, 4),
      `context_boundaries=${contextBoundaries.length}, max_turns=${harnessRes.budget_and_recovery.max_turns}`,
    ],
    anti_patterns: stateAntiPatterns,
    recommendation:
      stateAntiPatterns.length === 0
        ? "已具备上下文按需/隔离边界与磁盘状态持久化。"
        : "配置 Subagent 隔离高噪操作，并将阶段进度写入 PROGRESS.md 或状态看板 JSON。",
  });

  // 5. 演进方式 (Evals & Guard沉淀闭环)
  const hasEvalSet = evals.some((e) => /(evals\/|\.(eval|spec|test)\.)/i.test(e));
  const hasRuleOrGuard = rules.length > 0 || hooks.length > 0;
  const evoAntiPatterns: string[] = [];
  if (!hasEvalSet) evoAntiPatterns.push("缺少回归用例集 (.agent/evals/ 或 evals/evals.json)");
  if (!hasRuleOrGuard) evoAntiPatterns.push("缺少把踩坑经验沉淀为 Rule/Hook 的机制");
  rubric.push({
    dimension: "evolution_mechanism",
    label: "演进方式 (错题沉淀为 Rule/Hook/Eval)",
    status: hasEvalSet && hasRuleOrGuard ? "qualified" : hasEvalSet || hasRuleOrGuard ? "partial" : "unqualified",
    evidence: [...evals.slice(0, 4), ...rules.slice(0, 3), ...hooks.slice(0, 3)],
    anti_patterns: evoAntiPatterns,
    recommendation:
      evoAntiPatterns.length === 0
        ? "已建立回归 Eval 与 Rule/Hook 防退化演进闭环。"
        : "每次 Agent 犯错后，应沉淀一条 .agent/rules/*、Hook 或 evals/evals.json 回归用例。",
  });

  const qualifiedCount = rubric.filter((r) => r.status === "qualified").length;
  const overallScore = rubric.reduce(
    (sum, r) => sum + (r.status === "qualified" ? 20 : r.status === "partial" ? 10 : 0),
    0,
  );

  return {
    overall_score: overallScore,
    qualified_count: qualifiedCount,
    layers_inventory: {
      entry_specs: entrySpecs,
      rules,
      skills: skillsRes.scanned_files,
      hooks,
      evals,
      extended_docs: extendedDocs,
      state_files: stateFiles,
    },
    instruction_specs: instructionSpecs,
    guardrail_tiers: {
      auto_allow: autoAllow,
      hitl_confirm: hitlConfirm,
      hard_block: hardBlock,
    },
    conformity_rubric: rubric,
    unknown_extensions: {},
  };
}
