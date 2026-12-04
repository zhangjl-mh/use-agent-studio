import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { normalizeRepoPath, splitMarkdownFrontmatter } from "../engine/binding-engine.js";
import type { BindingEntry } from "../schemas/binding-lock.js";
import type { Blueprint, SkillNode } from "../schemas/blueprint.js";

export type SubflowKind = Blueprint["topology"]["subflows"][number]["kind"];

export interface DiscoveredScript {
  id: string;
  name: string;
  relPath: string;
  skillId: string;
  runtime: string;
  description: string;
}

export interface DiscoveredWorkflowRoute {
  id: string;
  name: string;
  sourceDoc: string;
  summary: string;
  kind: SubflowKind;
  hasApprovalGate: boolean;
  skillId: string;
  routeRole: "mainline" | "branch" | "gate" | "delivery";
  standaloneDelivery: boolean;
  discoveredPhases: string[];
}

export interface SkillsParseResult {
  skills: SkillNode[];
  bindings: BindingEntry[];
  scanned_files: string[];
  notes: string[];
  discovered_scripts: DiscoveredScript[];
  discovered_workflow_docs: string[];
  inferred_workflow_routes: DiscoveredWorkflowRoute[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".agent-studio", "dist", "dist-server", ".demo-workspace", "web", "__pycache__"]);

function findSkillMarkdownFiles(projectRoot: string): string[] {
  const results: string[] = [];

  function walk(currentAbs: string, depth: number) {
    if (depth > 5) return;
    for (const entry of readdirSync(currentAbs, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(currentAbs, entry.name);
      const rel = normalizeRepoPath(path.relative(projectRoot, full));
      if (entry.isDirectory()) {
        if (rel === "evals/fixtures") continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name === "SKILL.md") {
        results.push(rel);
      }
    }
  }

  walk(projectRoot, 0);
  return results.sort();
}

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function inferScriptSummary(absPath: string, relPath: string): string {
  try {
    const lines = readFileSync(absPath, "utf8").split(/\r?\n/).slice(0, 18);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#!") || trimmed === '"""' || trimmed === "'''" || trimmed === "/**") {
        continue;
      }
      const cleaned = trimmed.replace(/^(\*|#|\/\/|"""|''')\s*/, "").replace(/("""|'''|\*\/)$/, "").trim();
      if (cleaned.length >= 6 && !cleaned.startsWith("import ")) {
        return cleaned.slice(0, 120);
      }
    }
  } catch {
    // fallback below
  }
  return `Skill 脚本：${relPath}`;
}

function discoverSkillScripts(projectRoot: string, skillDirAbs: string, skillId: string): DiscoveredScript[] {
  const results: DiscoveredScript[] = [];
  const seen = new Set<string>();
  const candidateRelDirs = ["scripts", "assets/scripts", "workbench/scripts", "publish"];

  for (const entry of readdirSync(skillDirAbs, { withFileTypes: true })) {
    if (entry.isDirectory() && /-export$/i.test(entry.name)) {
      candidateRelDirs.push(entry.name);
    }
  }

  for (const relDir of candidateRelDirs) {
    const absDir = path.join(skillDirAbs, relDir);
    if (!existsSync(absDir)) continue;
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (!/\.(py|mjs|ts|js|sh)$/i.test(entry.name)) continue;
      if (/^(test_|smoke_test|.*(test|spec)\.)/i.test(entry.name)) continue;

      const absFile = path.join(absDir, entry.name);
      const relPath = normalizeRepoPath(path.relative(projectRoot, absFile));
      if (seen.has(relPath)) continue;
      seen.add(relPath);

      const ext = path.extname(entry.name).toLowerCase();
      const base = path.basename(entry.name, ext);
      const runtime = ext === ".py" ? "python3" : ext === ".sh" ? "shell" : "node";
      results.push({
        id: `tool_${slugifyId(relPath)}`,
        name: `${base} (${entry.name})`,
        relPath,
        skillId,
        runtime,
        description: inferScriptSummary(absFile, relPath),
      });
    }
  }
  return results;
}

function discoverSkillDocs(projectRoot: string, skillDirAbs: string): string[] {
  const docs: string[] = [];
  const refsAbs = path.join(skillDirAbs, "references");
  if (existsSync(refsAbs)) {
    for (const entry of readdirSync(refsAbs, { withFileTypes: true })) {
      if (entry.isFile() && /\.md$/i.test(entry.name)) {
        docs.push(normalizeRepoPath(path.relative(projectRoot, path.join(refsAbs, entry.name))));
      }
    }
  }
  const tplMd = path.join(skillDirAbs, "template", "TEMPLATE.md");
  if (existsSync(tplMd)) {
    docs.push(normalizeRepoPath(path.relative(projectRoot, tplMd)));
  }
  return docs.sort();
}

function extractPhasesFromMarkdown(absPath: string): string[] {
  try {
    const raw = readFileSync(absPath, "utf8");
    const phases: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const m = /^##\s+((?:阶段\s*\d+|Stage\s*\d+|Phase\s*\d+|\d+\.|[一二三四五六七八九十]+、).*)$/i.exec(
        line.trim(),
      );
      if (m) {
        phases.push(m[1].trim().slice(0, 72));
        if (phases.length >= 12) break;
      }
    }
    return phases;
  } catch {
    return [];
  }
}

function inferRoutesFromSkillBody(
  body: string,
  skillDirAbs: string,
  projectRoot: string,
  skillId: string,
): DiscoveredWorkflowRoute[] {
  const routes: DiscoveredWorkflowRoute[] = [];
  const seenDocs = new Set<string>();

  const pushRoute = (title: string, docRef: string, summary: string) => {
    const cleanDoc = docRef.replace(/[`'"()]/g, "").trim();
    const resolvedDocAbs =
      existsSync(path.join(skillDirAbs, cleanDoc))
        ? path.join(skillDirAbs, cleanDoc)
        : existsSync(path.join(skillDirAbs, "references", cleanDoc))
          ? path.join(skillDirAbs, "references", cleanDoc)
          : null;
    if (!resolvedDocAbs) return;
    const repoDoc = normalizeRepoPath(path.relative(projectRoot, resolvedDocAbs));
    if (seenDocs.has(repoDoc)) return;
    seenDocs.add(repoDoc);

    const discoveredPhases = extractPhasesFromMarkdown(resolvedDocAbs);
    const text = `${title} ${summary} ${repoDoc}`;
    const hasApprovalGate = /人工确认|共同创作|confirmation|approval|HITL|确认后|放行|publish|发布/i.test(text);
    const kind: SubflowKind = /review|终检|验收|final-review|qa/i.test(text)
      ? "loop"
      : /pipeline|流水线|template|模板|shots/i.test(text)
        ? "sequential_with_retry"
        : /交付|export|publish|workbench|triage|分流/i.test(text)
          ? "conditional"
          : "sequential";

    const routeRole: DiscoveredWorkflowRoute["routeRole"] =
      kind === "loop"
        ? "gate"
        : /workbench|delivery|交付/i.test(text)
          ? "delivery"
          : /pipeline|mainline|主流程|工作流/i.test(text) || (discoveredPhases.length >= 4 && !hasApprovalGate)
            ? "mainline"
            : "branch";

    const standaloneDelivery =
      routeRole === "branch" && /sfx|audio|候选|search\b|独立/i.test(text) && !/template|review|pipeline/i.test(text);

    routes.push({
      id: `subflow_${slugifyId(path.basename(repoDoc, ".md"))}`,
      name: title.replace(/\*\*/g, "").trim().slice(0, 48),
      sourceDoc: repoDoc,
      summary: summary.replace(/\*\*/g, "").trim().slice(0, 140),
      kind,
      hasApprovalGate,
      skillId,
      routeRole,
      standaloneDelivery,
      discoveredPhases,
    });
  };

  for (const line of body.split(/\r?\n/)) {
    // Table rows: | Timing | Doc |
    const tableMatch = /^\|\s*([^|]+?)\s*\|\s*([^|]+\.md[^|]*)\|/i.exec(line);
    if (tableMatch) {
      const col1 = tableMatch[1].trim();
      const col2 = tableMatch[2].trim();
      const docMatch = /([a-zA-Z0-9_./-]+\.md)/.exec(col2);
      if (docMatch && !/^[-:\s]+$/.test(col1) && !/时机|阶段|doc/i.test(col1)) {
        pushRoute(col1, docMatch[1], col2);
        continue;
      }
    }

    // Bullet / numbered lines mentioning .md
    const listMatch = /^(?:\d+\.|-|\*)\s+\*\*([^*]+)\*\*[：:]?\s*(.+)$/.exec(line.trim());
    if (listMatch) {
      const docMatch = /([a-zA-Z0-9_./-]+\.md)/.exec(listMatch[2]);
      if (docMatch) {
        pushRoute(listMatch[1], docMatch[1], listMatch[2]);
      }
    }
  }

  return routes;
}

/**
 * Domain Parser 1: 解析 Skills (SKILL.md + references/workflow docs + scripts + agents/openai.yaml)
 */
export function parseSkillsFromProject(projectRoot: string): SkillsParseResult {
  const files = findSkillMarkdownFiles(projectRoot);
  const skills: SkillNode[] = [];
  const bindings: BindingEntry[] = [];
  const notes: string[] = [];
  const discoveredScripts: DiscoveredScript[] = [];
  const discoveredWorkflowDocs: string[] = [];
  const inferredWorkflowRoutes: DiscoveredWorkflowRoute[] = [];

  for (const relPath of files) {
    const absPath = path.join(projectRoot, relPath);
    const raw = readFileSync(absPath, "utf8");
    const split = splitMarkdownFrontmatter(raw);
    if (!split.hasFrontmatter) {
      notes.push(`Skipped ${relPath}: missing YAML frontmatter`);
      continue;
    }

    const fm = split.frontmatter;
    const skillDirAbs = path.dirname(absPath);
    const rawName = typeof fm.name === "string" && fm.name.trim() ? fm.name.trim() : path.basename(skillDirAbs);
    const skillId = `skill_${slugifyId(rawName)}`;
    const triggerMode =
      fm.trigger_mode === "always_loaded" || fm.trigger_mode === "manual_command"
        ? fm.trigger_mode
        : "progressive_disclosure";

    const allowedTools = Array.isArray(fm.allowed_tools)
      ? fm.allowed_tools.map(String)
      : Array.isArray(fm.tools)
        ? fm.tools.map(String)
        : [];

    const hasGovernance = existsSync(path.join(skillDirAbs, "governance.yaml"));
    const hasOpenAiYaml = existsSync(path.join(skillDirAbs, "agents", "openai.yaml"));
    let governanceStatus: string | undefined;
    if (hasGovernance) {
      try {
        const gov = YAML.parse(readFileSync(path.join(skillDirAbs, "governance.yaml"), "utf8")) as Record<
          string,
          unknown
        >;
        if (typeof gov?.status === "string") governanceStatus = gov.status;
      } catch {
        // ignore malformed governance yaml
      }
    }

    const skillLayer =
      relPath === "SKILL.md"
        ? "root_skill"
        : relPath.startsWith(".agent/skills/")
          ? "dot_agent_skills"
          : relPath.startsWith(".claude/skills/")
            ? "claude_skills"
            : "workspace_skills";

    const docs = discoverSkillDocs(projectRoot, skillDirAbs);
    const scripts = discoverSkillScripts(projectRoot, skillDirAbs, skillId);
    const routes = inferRoutesFromSkillBody(split.body, skillDirAbs, projectRoot, skillId);

    discoveredWorkflowDocs.push(...docs);
    discoveredScripts.push(...scripts);
    inferredWorkflowRoutes.push(...routes);

    skills.push({
      id: skillId,
      name: rawName,
      description: typeof fm.description === "string" ? fm.description : "",
      trigger_mode: triggerMode,
      trigger_condition:
        typeof fm.trigger_condition === "string"
          ? fm.trigger_condition
          : triggerMode === "progressive_disclosure"
            ? "Load on demand from description match"
            : "Always loaded",
      allowed_tools: allowedTools,
      provenance: "code_confirmed",
      unknown_extensions: {
        skill_layer: skillLayer,
        has_governance_yaml: hasGovernance,
        has_openai_yaml: hasOpenAiYaml,
        ...(governanceStatus ? { governance_status: governanceStatus } : {}),
        ...(docs.length > 0 ? { workflow_docs: docs } : {}),
        ...(scripts.length > 0 ? { discovered_scripts: scripts.map((s) => s.relPath) } : {}),
      },
    });

    const anchorKeys = ["name", "description"];
    if ("trigger_mode" in fm) anchorKeys.push("trigger_mode");

    bindings.push({
      id: `bind_${skillId}`,
      blueprint_path: `$.topology.skills[id=${skillId}]`,
      file_path: relPath,
      governance_zone: "managed_declarative",
      anchor: {
        type: "markdown_frontmatter_and_body",
        keys: anchorKeys,
        include_body: false,
      },
      contract_hash: "pending",
      content_hash: "pending",
      tier0_patchable: true,
      editable_keys: anchorKeys.filter((k) => k !== "name"),
      field_map: Object.fromEntries(anchorKeys.map((k) => [k, k])),
      unknown_extensions: {},
    });
  }

  return {
    skills,
    bindings,
    scanned_files: files,
    notes,
    discovered_scripts: discoveredScripts,
    discovered_workflow_docs: Array.from(new Set(discoveredWorkflowDocs)).sort(),
    inferred_workflow_routes: inferredWorkflowRoutes,
  };
}
