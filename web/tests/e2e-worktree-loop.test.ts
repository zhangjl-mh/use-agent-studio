import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { StudioService } from "../server/index.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");
const CLI_ENTRY = path.resolve(import.meta.dirname, "../dist-server/cli/main.js");
const tempDirs: string[] = [];

function createTempGitRepo(): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-e2e-"));
  tempDirs.push(tmp);
  cpSync(SAMPLE_DIR, tmp, { recursive: true });
  execFileSync("git", ["init"], { cwd: tmp, stdio: "pipe" });
  execFileSync("git", ["config", "user.name", "Studio Test"], { cwd: tmp, stdio: "pipe" });
  execFileSync("git", ["config", "user.email", "studio@example.com"], { cwd: tmp, stdio: "pipe" });
  execFileSync("git", ["add", "."], { cwd: tmp, stdio: "pipe" });
  execFileSync("git", ["commit", "-m", "Initial sample harness repo"], { cwd: tmp, stdio: "pipe" });
  return tmp;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    // Ensure worktrees inside dir are cleaned cleanly before removing temp dir
    try {
      execFileSync("git", ["worktree", "prune"], { cwd: dir, stdio: "pipe" });
    } catch {
      // ignore
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("End-to-end Worktree isolation, anti-tamper, 4-gate verification, and Tier 2 merge", () => {
  it("blocks out-of-scope edits & declarative mismatches, then merges clean Worktree realization via CLI & Service", () => {
    const repo = createTempGitRepo();

    // 1. Initialize via real compiled CLI
    const initOut = execFileSync(
      "node",
      [CLI_ENTRY, "init", "--project", repo, "--name", "e2e-agent", "--test-cmd", "node --test tests/agent.test.mjs"],
      { encoding: "utf8" },
    );
    expect(JSON.parse(initOut).project_name).toBe("e2e-agent");

    execFileSync(
      "node",
      [
        CLI_ENTRY,
        "blueprint",
        "commit-init",
        "--project",
        repo,
        "--blueprint",
        path.join(repo, "initial-blueprint.json"),
        "--binding",
        path.join(repo, "initial-binding-lock.json"),
      ],
      { encoding: "utf8" },
    );

    // 2. User edits draft in App: modifies SKILL trigger_condition + code-anchored hook (Tier 1)
    const service = new StudioService(repo);
    const bp = service.store.readCommittedBlueprint();
    const draft = structuredClone(bp);
    draft.topology.skills[0].description = "Strict survey before multi-file edits";
    draft.topology.skills[0].trigger_condition = "Mandatory when touching >= 2 modules";
    draft.harness_policy_matrix.hooks[0].matcher = "write_file|edit_file|delete_file";

    const draftResult = service.updateDraft({ draftBlueprint: draft });
    expect(draftResult.auto_committed_tier0).toBe(false);
    expect(draftResult.changeset?.risk_tier).toBe("tier_1");
    expect(draftResult.changeset?.status).toBe("ready_for_agent");
    expect(draftResult.changeset?.stage1_design_intent.allowed_scope.files).toEqual([
      "skills/codebase-survey/SKILL.md",
      "src/hooks/path-guard.ts",
    ]);

    // 3. Host AI prepares isolated Worktree
    const prepared = service.prepareWorktree();
    const wtPath = prepared.stage2_code_realization.worktree_path!;
    expect(existsSync(wtPath)).toBe(true);

    // 4. Negative Gate 1: Host AI "goes rogue" and modifies an unrelated file src/agent.ts
    const rogueTarget = path.join(wtPath, "src/agent.ts");
    const originalAgentTs = readFileSync(rogueTarget, "utf8");
    writeFileSync(rogueTarget, `${originalAgentTs}\n// rogue unrelated edit\n`, "utf8");

    const tamperVerify = service.verifyPendingChangeSet();
    expect(tamperVerify.status).toBe("scope_violated");
    expect(tamperVerify.stage2_code_realization.out_of_scope_violations).toContain("src/agent.ts");
    expect(tamperVerify.stage2_code_realization.verification_report?.gates[0].passed).toBe(false);

    // Revert rogue edit in Worktree
    writeFileSync(rogueTarget, originalAgentTs, "utf8");

    // 5. Negative Gate 2: Host AI writes WRONG description in SKILL.md (doesn't match draft blueprint)
    const wtSkillPath = path.join(wtPath, "skills/codebase-survey/SKILL.md");
    const originalSkill = readFileSync(wtSkillPath, "utf8");
    writeFileSync(
      wtSkillPath,
      originalSkill.replace("Survey repository structure before planning edits", "Wrong unaligned description"),
      "utf8",
    );

    const alignFailVerify = service.verifyPendingChangeSet();
    expect(alignFailVerify.status).toBe("verification_failed");
    const alignGate = alignFailVerify.stage2_code_realization.verification_report?.gates.find(
      (g) => g.gate === "incremental_align",
    );
    expect(alignGate?.passed).toBe(false);

    // 6. Happy path: Host AI writes exact aligned edits inside allowed_scope files in Worktree
    writeFileSync(
      wtSkillPath,
      originalSkill.replace(
        "Survey repository structure before planning edits",
        "Strict survey before multi-file edits",
      ),
      "utf8",
    );
    const wtGuardPath = path.join(wtPath, "src/hooks/path-guard.ts");
    const originalGuard = readFileSync(wtGuardPath, "utf8");
    writeFileSync(
      wtGuardPath,
      originalGuard.replace("if (normalized.startsWith", "// matcher: write_file|edit_file|delete_file\n  if (normalized.startsWith"),
      "utf8",
    );

    const passVerify = service.verifyPendingChangeSet();
    expect(passVerify.status).toBe("ready_to_merge");
    expect(passVerify.stage2_code_realization.verification_report?.passed).toBe(true);
    expect(passVerify.stage2_code_realization.code_diff_patch).toContain("Strict survey before multi-file edits");

    // Main working tree MUST still be untouched prior to merge
    expect(readFileSync(path.join(repo, "skills/codebase-survey/SKILL.md"), "utf8")).toContain(
      "Survey repository structure before planning edits",
    );

    // 7. User approves atomic merge
    const merged = service.mergePendingChangeSet();
    expect(merged.status).toBe("committed");
    expect(merged.stage2_code_realization.merged_revision).toBe("rev_0002");

    // Main working tree is now updated, Worktree cleaned up, drift check clean
    expect(readFileSync(path.join(repo, "skills/codebase-survey/SKILL.md"), "utf8")).toContain(
      "Strict survey before multi-file edits",
    );
    expect(existsSync(wtPath)).toBe(false);
    expect(service.getStatus({ checkDrift: true }).drift_report?.has_drift).toBe(false);
  });

  it("enforces Tier 2 high-risk confirmation before merging sandbox privilege escalation", () => {
    const repo = createTempGitRepo();
    const service = new StudioService(repo);
    service.initProject({ projectName: "tier2-agent", testCommand: "node --test tests/agent.test.mjs" });
    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    service.commitInitialBlueprint(bp, lock);

    // Relax sandbox network_mode from disabled -> unrestricted (Tier 2!)
    const draft = structuredClone(bp);
    draft.harness_policy_matrix.sandbox_policies[0].network_mode = "unrestricted";
    const res = service.updateDraft({ draftBlueprint: draft });

    expect(res.changeset?.risk_tier).toBe("tier_2");
    expect(res.changeset?.risk_reasons.some((r) => r.includes("unrestricted"))).toBe(true);

    const prepared = service.prepareWorktree();
    const wtYamlPath = path.join(prepared.stage2_code_realization.worktree_path!, "config/harness.yaml");
    const doc = YAML.parseDocument(readFileSync(wtYamlPath, "utf8"));
    doc.setIn(["sandbox", "network_mode"], "unrestricted");
    writeFileSync(wtYamlPath, doc.toString(), "utf8");

    const verified = service.verifyPendingChangeSet();
    expect(verified.status).toBe("ready_to_merge");

    // Merging without explicit tier2ConfirmReason MUST throw
    expect(() => service.mergePendingChangeSet()).toThrow(/Tier 2/i);

    // Providing explicit confirmation reason succeeds
    const committed = service.mergePendingChangeSet({
      tier2ConfirmReason: "Reviewed and approved unrestricted network access for staging benchmark",
    });
    expect(committed.status).toBe("committed");
    expect(committed.tier2_confirmed?.confirmed).toBe(true);
  });

  it("cleans up Worktree, branch, and draft cleanly when ChangeSet is rejected", () => {
    const repo = createTempGitRepo();
    const service = new StudioService(repo);
    service.initProject({ projectName: "reject-agent" });
    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    service.commitInitialBlueprint(bp, lock);

    const draft = structuredClone(bp);
    draft.topology.skills[0].trigger_condition = "Only load manually";
    service.updateDraft({ draftBlueprint: draft });

    const prepared = service.prepareWorktree();
    const wtPath = prepared.stage2_code_realization.worktree_path!;
    expect(existsSync(wtPath)).toBe(true);

    const rejected = service.rejectPendingChangeSet();
    expect(rejected.status).toBe("rejected");
    expect(existsSync(wtPath)).toBe(false);
    expect(service.getStatus().has_draft_blueprint).toBe(false);
    expect(service.getStatus().pending_changeset).toBeNull();
  });

  it("trips anti-loop circuit breaker after 3 consecutive failed verifications and escalates to HITL", () => {
    const repo = createTempGitRepo();
    const service = new StudioService(repo);
    service.initProject({ projectName: "fuse-agent", testCommand: "node --test tests/agent.test.mjs" });
    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    service.commitInitialBlueprint(bp, lock);

    const draft = structuredClone(bp);
    draft.topology.skills[0].description = "Strict verification check";
    draft.topology.skills[0].trigger_condition = "Always trigger";
    service.updateDraft({ draftBlueprint: draft });
    service.prepareWorktree();

    // Fail verification 3 times without applying matching changes
    const fail1 = service.verifyPendingChangeSet();
    expect(fail1.stage2_code_realization.consecutive_failures).toBe(1);
    expect(fail1.stage2_code_realization.circuit_breaker_tripped).toBe(false);

    const fail2 = service.verifyPendingChangeSet();
    expect(fail2.stage2_code_realization.consecutive_failures).toBe(2);
    expect(fail2.stage2_code_realization.circuit_breaker_tripped).toBe(false);

    const fail3 = service.verifyPendingChangeSet();
    expect(fail3.stage2_code_realization.consecutive_failures).toBe(3);
    expect(fail3.stage2_code_realization.circuit_breaker_tripped).toBe(true);
    expect(fail3.stage2_code_realization.circuit_breaker_reason).toContain("熔断");

    // Subsequent verify calls must stop immediately until human HITL intervention / reject
    expect(() => service.verifyPendingChangeSet()).toThrow(/Circuit breaker tripped|熔断/);
  });
});
