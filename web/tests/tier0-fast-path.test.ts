import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import YAML from "yaml";
import { StudioService } from "../server/index.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");
const tempDirs: string[] = [];

function createTempSampleCopy(): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-tier0-"));
  tempDirs.push(tmp);
  cpSync(SAMPLE_DIR, tmp, { recursive: true });
  return tmp;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Tier 0 declarative fast-path patching", () => {
  it("deterministically patches YAML + JSON + Frontmatter, preserves YAML comments, runs tests, and advances revision", () => {
    const repo = createTempSampleCopy();
    const service = new StudioService(repo);
    service.initProject({
      projectName: "tier0-sample",
      testCommand: "node --test tests/agent.test.mjs",
    });

    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    service.commitInitialBlueprint(bp, lock);

    const draft = structuredClone(bp);
    draft.harness_policy_matrix.budget_and_recovery.max_turns = 40;
    draft.harness_policy_matrix.tool_permissions[0].timeout_ms = 45000;
    draft.topology.skills[0].description = "Updated survey description via Tier 0";

    const res = service.updateDraft({ draftBlueprint: draft });
    expect(res.changed).toBe(true);
    expect(res.auto_committed_tier0).toBe(true);
    expect(res.changeset?.risk_tier).toBe("tier_0");
    expect(res.changeset?.status).toBe("committed");
    expect(res.changeset?.stage2_code_realization.merged_revision).toBe("rev_0002");

    // Verify real disk files were patched cleanly and YAML comment preserved
    const yamlRaw = readFileSync(path.join(repo, "config/harness.yaml"), "utf8");
    expect(yamlRaw).toContain("# Harness runtime configuration");
    expect(YAML.parse(yamlRaw).budget_and_recovery.max_turns).toBe(40);

    const policyJson = JSON.parse(readFileSync(path.join(repo, "config/mcp-policy.json"), "utf8"));
    expect(policyJson.permissions.tool_shell.timeout_ms).toBe(45000);

    const skillMd = readFileSync(path.join(repo, "skills/codebase-survey/SKILL.md"), "utf8");
    expect(skillMd).toContain("Updated survey description via Tier 0");
    expect(skillMd).toContain("# Codebase Survey Skill");

    // Verify immutable rev_0001 and rev_0002 snapshots both exist
    expect(service.store.readRevision("rev_0001").harness_policy_matrix.budget_and_recovery.max_turns).toBe(25);
    expect(service.store.readRevision("rev_0002").harness_policy_matrix.budget_and_recovery.max_turns).toBe(40);
  });

  it("rolls back Tier 0 declarative file edits atomically when unit tests fail", () => {
    const repo = createTempSampleCopy();
    // Break test intentionally to verify rollback on test failure
    writeFileSync(
      path.join(repo, "tests/agent.test.mjs"),
      'import test from "node:test"; import assert from "node:assert/strict"; test("always fails", () => assert.equal(1, 2));\n',
      "utf8",
    );

    const service = new StudioService(repo);
    service.initProject({
      projectName: "tier0-rollback",
      testCommand: "node --test tests/agent.test.mjs",
    });

    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    service.commitInitialBlueprint(bp, lock);

    const draft = structuredClone(bp);
    draft.harness_policy_matrix.budget_and_recovery.max_turns = 99;

    const res = service.updateDraft({ draftBlueprint: draft });
    expect(res.auto_committed_tier0).toBe(false);
    expect(res.changeset?.status).toBe("verification_failed");

    // Verify harness.yaml was rolled back to 25
    const yamlRaw = readFileSync(path.join(repo, "config/harness.yaml"), "utf8");
    expect(YAML.parse(yamlRaw).budget_and_recovery.max_turns).toBe(25);
  });
});
