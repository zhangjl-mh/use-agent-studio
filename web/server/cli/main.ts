#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAgentsFromProject } from "../parsers/agents-parser.js";
import { parseHarnessFromProject } from "../parsers/harness-parser.js";
import { scanProjectIntoTriplet } from "../parsers/project-scanner.js";
import { parseSkillsFromProject } from "../parsers/skills-parser.js";
import { ManifestSchema } from "../schemas/manifest.js";
import { StudioHttpServer } from "../server/http-server.js";
import { StudioService } from "../server/studio-service.js";

function findSkillRoot(): string {
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(path.join(cursor, "SKILL.md")) && existsSync(path.join(cursor, "web"))) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
}

function parseArgs(argv: string[]): { positionals: string[]; flags: Record<string, string | boolean> } {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx > 0) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

function readJsonArg(flagValue: string | boolean | undefined, label: string): unknown {
  if (typeof flagValue !== "string" || !flagValue) {
    throw new Error(`Missing required file path option --${label} <file.json>`);
  }
  return JSON.parse(readFileSync(path.resolve(flagValue), "utf8"));
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const projectRoot = typeof flags.project === "string" ? path.resolve(flags.project) : process.cwd();
  const studioDirFlag =
    typeof flags["studio-dir"] === "string" ? path.resolve(flags["studio-dir"]) : undefined;
  const service = new StudioService(projectRoot, studioDirFlag);
  const [cmd, sub] = positionals;

  if (!cmd || cmd === "help" || flags.help) {
    process.stdout.write(
      [
        "Agent Studio CLI (v2)",
        "",
        "Commands:",
        "  init [--project <dir>] [--studio-dir <dir>] [--name <name>] [--static-cmd <cmd>] [--test-cmd <cmd>]",
        "  status [--project <dir>] [--studio-dir <dir>] [--drift]",
        "  scan [--project <dir>] [--domain skills|agents|harness|all] [--out-bp <file>] [--out-lock <file>] [--save] [--name <slug>] [--studio-dir <dir>]",
        "  audit [--project <dir>] [--strict]",
        "  blueprint commit-init --blueprint <file.json> --binding <file.json> [--project <dir>] [--studio-dir <dir>]",
        "  draft update --blueprint <file.json> [--allow <f1,f2>] [--no-auto-tier0] [--tier2-reason <text>] [--project <dir>] [--studio-dir <dir>]",
        "  changeset pending [--project <dir>] [--studio-dir <dir>]",
        "  worktree prepare [--project <dir>] [--studio-dir <dir>]",
        "  changeset verify [--project <dir>] [--studio-dir <dir>]",
        "  changeset merge [--tier2-reason <text>] [--project <dir>] [--studio-dir <dir>]",
        "  changeset reject [--project <dir>] [--studio-dir <dir>]",
        "  drift accept [--bindings <id1,id2>] [--project <dir>] [--studio-dir <dir>]",
        "  serve [--project <dir>] [--studio-dir <dir>] [--port <4310>] [--demo]",
      ].join("\n") + "\n",
    );
    return;
  }

  if (cmd === "audit") {
    const scanned = scanProjectIntoTriplet(projectRoot);
    const audit = scanned.blueprint.harness_engineering;
    printJson({ project_root: projectRoot, ...audit });
    if (Boolean(flags.strict) && (audit?.overall_score ?? 0) < 100) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === "scan") {
    const domain = typeof flags.domain === "string" ? flags.domain : "all";
    if (domain === "skills") {
      printJson(parseSkillsFromProject(projectRoot));
      return;
    }
    if (domain === "agents") {
      printJson(parseAgentsFromProject(projectRoot));
      return;
    }
    if (domain === "harness") {
      printJson(parseHarnessFromProject(projectRoot));
      return;
    }
    const scanned = scanProjectIntoTriplet(projectRoot);
    if (typeof flags["out-bp"] === "string") {
      const outBp = path.resolve(flags["out-bp"]);
      mkdirSync(path.dirname(outBp), { recursive: true });
      writeFileSync(outBp, `${JSON.stringify(scanned.blueprint, null, 2)}\n`, "utf8");
    }
    if (typeof flags["out-lock"] === "string") {
      const outLock = path.resolve(flags["out-lock"]);
      mkdirSync(path.dirname(outLock), { recursive: true });
      writeFileSync(outLock, `${JSON.stringify(scanned.binding_lock, null, 2)}\n`, "utf8");
    }
    if (Boolean(flags.save)) {
      const skillRoot = findSkillRoot();
      const slug =
        typeof flags.name === "string" && flags.name.trim()
          ? flags.name.trim()
          : path.basename(projectRoot) || "project";
      const bpStoreDir = studioDirFlag ?? path.join(skillRoot, "blueprints", slug);
      const realSkillRoot = realpathSync.native ? realpathSync.native(skillRoot) : realpathSync(skillRoot);
      const realProjectRoot = realpathSync.native ? realpathSync.native(projectRoot) : realpathSync(projectRoot);
      const relFromSkill = path.relative(realSkillRoot, realProjectRoot).replace(/\\/g, "/");
      const sourceRoot =
        !relFromSkill.startsWith("../..") && !path.isAbsolute(relFromSkill)
          ? relFromSkill || "."
          : projectRoot;
      const saveSvc = new StudioService(projectRoot, bpStoreDir);
      saveSvc.initProject({
        projectName: slug,
        sourceProjectRoot: sourceRoot,
      });
      saveSvc.commitInitialBlueprint(scanned.blueprint, scanned.binding_lock);
    }
    printJson(scanned);
    return;
  }

  if (cmd === "serve") {
    const repoRoot = findSkillRoot();
    const blueprintsDir = path.join(repoRoot, "blueprints");
    let targetRoot = projectRoot;
    let targetStudioRoot = studioDirFlag;

    if (Boolean(flags.demo)) {
      const sampleSrc = path.join(repoRoot, "evals", "fixtures", "sample-harness-agent");
      const demoDir = path.join(repoRoot, "web", ".demo-workspace", "sample-harness-agent");
      if (!existsSync(path.join(demoDir, ".agent-studio", "manifest.json"))) {
        rmSync(demoDir, { recursive: true, force: true });
        mkdirSync(path.dirname(demoDir), { recursive: true });
        cpSync(sampleSrc, demoDir, { recursive: true });
        execFileSync("git", ["init"], { cwd: demoDir, stdio: "pipe" });
        execFileSync("git", ["config", "user.name", "Agent Studio Demo"], { cwd: demoDir, stdio: "pipe" });
        execFileSync("git", ["config", "user.email", "demo@agent-studio.local"], { cwd: demoDir, stdio: "pipe" });
        execFileSync("git", ["add", "."], { cwd: demoDir, stdio: "pipe" });
        execFileSync("git", ["commit", "-m", "Initial sample harness agent"], { cwd: demoDir, stdio: "pipe" });

        const demoSvc = new StudioService(demoDir);
        demoSvc.initProject({
          projectName: "sample-harness-agent",
          testCommand: "node --test tests/agent.test.mjs",
        });
        const bp = JSON.parse(readFileSync(path.join(demoDir, "initial-blueprint.json"), "utf8"));
        const lock = JSON.parse(readFileSync(path.join(demoDir, "initial-binding-lock.json"), "utf8"));
        demoSvc.commitInitialBlueprint(bp, lock);
      }
      targetRoot = demoDir;
      targetStudioRoot = undefined;
    } else if (
      typeof flags.project !== "string" &&
      !studioDirFlag &&
      !existsSync(path.join(targetRoot, ".agent-studio", "manifest.json")) &&
      existsSync(blueprintsDir)
    ) {
      for (const entry of readdirSync(blueprintsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const bpDir = path.join(blueprintsDir, entry.name);
        const manifestPath = path.join(bpDir, "manifest.json");
        if (!existsSync(manifestPath)) continue;
        try {
          const manifest = ManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
          if (!manifest.source_project_root) continue;
          const resolvedSource = path.isAbsolute(manifest.source_project_root)
            ? path.resolve(manifest.source_project_root)
            : path.resolve(repoRoot, manifest.source_project_root);
          if (existsSync(resolvedSource)) {
            targetRoot = resolvedSource;
            targetStudioRoot = bpDir;
            break;
          }
        } catch {
          // Ignore malformed blueprint directory entries
        }
      }
    }

    const port = typeof flags.port === "string" ? Number(flags.port) : 4310;
    const staticWebDir = path.join(repoRoot, "web", "dist");
    const server = new StudioHttpServer({
      defaultProjectRoot: targetRoot,
      defaultStudioRoot: targetStudioRoot,
      blueprintsDir: existsSync(blueprintsDir) ? blueprintsDir : undefined,
      skillRoot: repoRoot,
      staticWebDir: existsSync(staticWebDir) ? staticWebDir : undefined,
    });
    const info = await server.listen(port, "127.0.0.1");
    process.stdout.write(`Agent Studio HTTP server listening on http://${info.host}:${info.port}\n`);
    process.stdout.write(`Active project: ${targetRoot}\n`);
    if (targetStudioRoot) {
      process.stdout.write(`Blueprint store: ${targetStudioRoot}\n`);
    }
    return;
  }

  if (cmd === "init") {
    const manifest = service.initProject({
      projectName: typeof flags.name === "string" ? flags.name : undefined,
      staticCheckCommand: typeof flags["static-cmd"] === "string" ? flags["static-cmd"] : undefined,
      testCommand: typeof flags["test-cmd"] === "string" ? flags["test-cmd"] : undefined,
    });
    printJson(manifest);
    return;
  }

  if (cmd === "status") {
    const out = service.getStatus({ checkDrift: Boolean(flags.drift) });
    printJson(out);
    return;
  }

  if (cmd === "blueprint" && sub === "commit-init") {
    const bp = readJsonArg(flags.blueprint, "blueprint");
    const binding = readJsonArg(flags.binding, "binding");
    const res = service.commitInitialBlueprint(bp, binding);
    printJson({
      revision_id: res.blueprint.revision_id,
      bindings_count: res.bindingLock.bindings.length,
    });
    return;
  }

  if (cmd === "draft" && sub === "update") {
    const bp = readJsonArg(flags.blueprint, "blueprint");
    const additionalAllowedFiles =
      typeof flags.allow === "string"
        ? flags.allow.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
    const res = service.updateDraft({
      draftBlueprint: bp,
      initiator: "cli",
      additionalAllowedFiles,
      tier2ConfirmReason: typeof flags["tier2-reason"] === "string" ? flags["tier2-reason"] : undefined,
      autoApplyTier0: !Boolean(flags["no-auto-tier0"]),
      ignoreDrift: Boolean(flags["ignore-drift"]),
    });
    printJson(res);
    return;
  }

  if (cmd === "changeset" && sub === "pending") {
    printJson(service.getPendingForAgent());
    return;
  }

  if (cmd === "worktree" && sub === "prepare") {
    printJson(service.prepareWorktree());
    return;
  }

  if (cmd === "changeset" && sub === "verify") {
    const res = service.verifyPendingChangeSet();
    printJson(res);
    if (res.status !== "ready_to_merge") {
      process.exitCode = 2;
    }
    return;
  }

  if (cmd === "changeset" && sub === "merge") {
    const res = service.mergePendingChangeSet({
      tier2ConfirmReason: typeof flags["tier2-reason"] === "string" ? flags["tier2-reason"] : undefined,
    });
    printJson(res);
    return;
  }

  if (cmd === "changeset" && sub === "reject") {
    printJson(service.rejectPendingChangeSet());
    return;
  }

  if (cmd === "drift" && sub === "accept") {
    const ids =
      typeof flags.bindings === "string"
        ? flags.bindings.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
    printJson(service.acceptCodeDrift(ids));
    return;
  }

  throw new Error(`Unknown command: ${positionals.join(" ")}`);
}

main().catch((err) => {
  process.stderr.write(`Error: ${(err as Error).message}\n`);
  process.exit(1);
});
