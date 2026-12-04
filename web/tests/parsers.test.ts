import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseAgentsFromProject,
  parseHarnessFromProject,
  parseSkillsFromProject,
  scanProjectIntoTriplet,
  StudioHttpServer,
  StudioService,
} from "../server/index.js";

const SKILL_ROOT = path.resolve(import.meta.dirname, "../..");
const SAMPLE_DIR = path.join(SKILL_ROOT, "evals", "fixtures", "sample-harness-agent");
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Separated domain parsers (Skills vs Agents vs Harness) & Skill Harness guards", () => {
  it("parses Skills, Agents, and Harness independently without conflating domains", () => {
    const skillsOnly = parseSkillsFromProject(SAMPLE_DIR);
    expect(skillsOnly.skills.length).toBe(1);
    expect(skillsOnly.skills[0].name).toBe("codebase-survey");
    expect(skillsOnly.bindings[0].anchor.type).toBe("markdown_frontmatter_and_body");

    const agentsOnly = parseAgentsFromProject(SAMPLE_DIR);
    expect(agentsOnly.agents.length).toBe(1);
    expect(agentsOnly.agents[0].name).toBe("runSamplePlan");
    expect(agentsOnly.bindings[0].anchor.type).toBe("ast_symbol");

    const harnessOnly = parseHarnessFromProject(SAMPLE_DIR);
    expect(harnessOnly.tools.map((t) => t.id)).toEqual(["tool_shell", "tool_search"]);
    expect(harnessOnly.tool_permissions[0].access).toBe("allow_with_approval");
    expect(harnessOnly.sandbox_policies[0].network_mode).toBe("disabled");
    expect(harnessOnly.hooks[0].action).toBe("validatePathGuard");
    expect(harnessOnly.budget_and_recovery.max_turns).toBe(25);
  });

  it("composes deterministic scan output and passes parse_purity_guard, while rejecting forged code_confirmed items", () => {
    const scanned = scanProjectIntoTriplet(SAMPLE_DIR);
    expect(scanned.domain_reports.skills.count).toBe(1);
    expect(scanned.domain_reports.agents.count).toBe(1);
    expect(scanned.domain_reports.harness.hooks_count).toBe(1);
    expect(scanned.binding_lock.bindings.every((b) => b.contract_hash.startsWith("sha256:"))).toBe(true);

    const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-purity-"));
    tempDirs.push(tmp);
    const bpPath = path.join(tmp, "bp.json");
    const lockPath = path.join(tmp, "lock.json");
    writeFileSync(bpPath, JSON.stringify(scanned.blueprint, null, 2), "utf8");
    writeFileSync(lockPath, JSON.stringify(scanned.binding_lock, null, 2), "utf8");

    const guardScript = path.join(SKILL_ROOT, "scripts", "parse-purity-guard.mjs");
    const passOut = execFileSync(
      "node",
      [guardScript, "--blueprint", bpPath, "--binding", lockPath, "--project", SAMPLE_DIR],
      { encoding: "utf8" },
    );
    expect(JSON.parse(passOut).passed).toBe(true);

    // Forged code_confirmed skill without binding must be blocked by parse_purity_guard
    const forgedBp = structuredClone(scanned.blueprint);
    forgedBp.topology.skills.push({
      id: "skill_hallucinated",
      name: "hallucinated-skill",
      description: "Fake skill with no file",
      trigger_mode: "progressive_disclosure",
      trigger_condition: "",
      allowed_tools: [],
      provenance: "code_confirmed",
      unknown_extensions: {},
    });
    const forgedBpPath = path.join(tmp, "forged-bp.json");
    writeFileSync(forgedBpPath, JSON.stringify(forgedBp, null, 2), "utf8");

    let exitCode = 0;
    try {
      execFileSync(
        "node",
        [guardScript, "--blueprint", forgedBpPath, "--binding", lockPath, "--project", SAMPLE_DIR],
        { stdio: "pipe" },
      );
    } catch (err) {
      exitCode = (err as { status?: number }).status ?? 1;
    }
    expect(exitCode).toBe(1);
  });

  it("stores blueprints centrally without mutating target repository and auto-discovers them in StudioHttpServer", async () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "agent-studio-blueprints-"));
    tempDirs.push(tmpRoot);
    const bpStoreDir = path.join(tmpRoot, "blueprints", "sample-harness-agent");

    const scanned = scanProjectIntoTriplet(SAMPLE_DIR);
    const svc = new StudioService(SAMPLE_DIR, bpStoreDir);
    svc.initProject({
      projectName: "sample-harness-agent",
      sourceProjectRoot: SAMPLE_DIR,
    });
    svc.commitInitialBlueprint(scanned.blueprint, scanned.binding_lock);

    expect(existsSync(path.join(bpStoreDir, "manifest.json"))).toBe(true);
    expect(existsSync(path.join(bpStoreDir, "blueprint", "committed.blueprint.json"))).toBe(true);
    expect(existsSync(path.join(bpStoreDir, "binding-lock.json"))).toBe(true);
    expect(existsSync(path.join(bpStoreDir, "layout.json"))).toBe(true);
    expect(existsSync(path.join(SAMPLE_DIR, ".agent-studio"))).toBe(false);

    const server = new StudioHttpServer({
      defaultProjectRoot: SAMPLE_DIR,
      blueprintsDir: path.join(tmpRoot, "blueprints"),
    });
    const { host, port } = await server.listen(0, "127.0.0.1");
    try {
      const projectsRes = await fetch(`http://${host}:${port}/api/projects`);
      expect(projectsRes.status).toBe(200);
      const projectsJson = (await projectsRes.json()) as {
        projects: Array<{ initialized: boolean; studio_root?: string }>;
      };
      expect(projectsJson.projects[0].initialized).toBe(true);
      expect(projectsJson.projects[0].studio_root).toBe(bpStoreDir);

      const bpRes = await fetch(`http://${host}:${port}/api/blueprint`);
      expect(bpRes.status).toBe(200);
      const bpJson = (await bpRes.json()) as {
        initialized: boolean;
        manifest: { project_name: string };
        committed: { revision_id: string; topology: { skills: Array<{ name: string }> } };
      };
      expect(bpJson.initialized).toBe(true);
      expect(bpJson.manifest.project_name).toBe("sample-harness-agent");
      expect(bpJson.committed.topology.skills[0].name).toBe("codebase-survey");
    } finally {
      await server.close();
    }
  });

  it("audits 5-layer Harness Engineering conformity rubric on use-agent-studio vs an unqualified baseline", () => {
    const selfScan = scanProjectIntoTriplet(SKILL_ROOT);
    const audit = selfScan.blueprint.harness_engineering!;
    expect(audit).toBeDefined();
    expect(audit.overall_score).toBe(100);
    expect(audit.qualified_count).toBe(5);
    expect(audit.layers_inventory.entry_specs).toContain("AGENTS.md");
    expect(audit.layers_inventory.rules.length).toBeGreaterThanOrEqual(2);
    expect(audit.layers_inventory.hooks.some((h) => h.startsWith(".agent/hooks/"))).toBe(true);
    expect(audit.instruction_specs.every((d) => d.within_line_budget)).toBe(true);
    // Fixtures must not leak into top-level skills inventory
    expect(selfScan.blueprint.topology.skills.map((s) => s.name)).toEqual(["use-agent-studio"]);

    const bareDir = mkdtempSync(path.join(os.tmpdir(), "agent-studio-bare-"));
    tempDirs.push(bareDir);
    writeFileSync(path.join(bareDir, "README.md"), "# Bare repo without harness\n", "utf8");
    const bareScan = scanProjectIntoTriplet(bareDir);
    expect(bareScan.blueprint.harness_engineering!.overall_score).toBeLessThan(60);
    expect(bareScan.blueprint.harness_engineering!.qualified_count).toBeLessThanOrEqual(1);
  });

  it("extracts multi-route subflows and anchored local scripts for Skill-centric repos without src/agent.ts", () => {
    const skillRepo = mkdtempSync(path.join(os.tmpdir(), "agent-studio-skill-repo-"));
    tempDirs.push(skillRepo);
    mkdirSync(path.join(skillRepo, "references"), { recursive: true });
    mkdirSync(path.join(skillRepo, "scripts"), { recursive: true });
    writeFileSync(
      path.join(skillRepo, "SKILL.md"),
      [
        "---",
        "name: demo-video-skill",
        'description: "制作产品视频：支持模板复现、自主创作与质量终检"',
        "---",
        "# Demo Skill",
        "",
        "| 时机 | 读 |",
        "|------|----|",
        "| 走模板路线 | references/template-flow.md |",
        "| 独立终检 | references/final-review.md |",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      path.join(skillRepo, "references", "template-flow.md"),
      [
        "# 主流水线",
        "## 阶段 0：需求理解",
        "## 阶段 1：风格帧确认",
        "## 阶段 2：分镜编排",
        "## 阶段 3：渲染与校验",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(path.join(skillRepo, "references", "final-review.md"), "# 独立终检\n", "utf8");
    writeFileSync(path.join(skillRepo, "scripts", "capture_frames.py"), "# 采集页面截图脚本\nprint('ok')\n", "utf8");

    const scanned = scanProjectIntoTriplet(skillRepo);
    expect(scanned.blueprint.topology.tools.some((t) => t.id.includes("capture_frames"))).toBe(true);
    expect(scanned.blueprint.topology.subflows.length).toBe(2);
    const mainFlow = scanned.blueprint.topology.subflows.find((f) => f.id.includes("template_flow"));
    expect((mainFlow?.unknown_extensions as Record<string, unknown>)?.route_role).toBe("mainline");
    expect(mainFlow?.steps.length).toBe(4);
    expect(scanned.blueprint.topology.edges.length).toBeGreaterThanOrEqual(3);
    expect(scanned.binding_lock.bindings.some((b) => b.file_path === "scripts/capture_frames.py")).toBe(true);

    const bpPath = path.join(skillRepo, "bp.json");
    const lockPath = path.join(skillRepo, "lock.json");
    writeFileSync(bpPath, JSON.stringify(scanned.blueprint, null, 2), "utf8");
    writeFileSync(lockPath, JSON.stringify(scanned.binding_lock, null, 2), "utf8");
    const guardScript = path.join(SKILL_ROOT, "scripts", "parse-purity-guard.mjs");
    const passOut = execFileSync(
      "node",
      [guardScript, "--blueprint", bpPath, "--binding", lockPath, "--project", skillRepo],
      { encoding: "utf8" },
    );
    expect(JSON.parse(passOut).passed).toBe(true);
  });

  it("passes use-agent-studio skill self-hygiene check", () => {
    const hygieneScript = path.join(SKILL_ROOT, "scripts", "skill-hygiene-check.mjs");
    const out = execFileSync("node", [hygieneScript], { encoding: "utf8" });
    expect(JSON.parse(out).passed).toBe(true);
  });
});
