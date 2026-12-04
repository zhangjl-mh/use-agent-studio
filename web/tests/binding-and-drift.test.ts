import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { StudioService } from "../server/index.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");
const tempDirs: string[] = [];

function createTempSampleCopy(): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-drift-"));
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

describe("Binding Lock and on-demand drift detection", () => {
  it("reports in_sync initially, distinguishes body-only AST changes, and catches contract drift", () => {
    const repo = createTempSampleCopy();
    const service = new StudioService(repo);
    service.initProject({ projectName: "drift-test" });

    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    // Configure hook binding with signature_only: false vs agent binding with signature_only: true
    lock.bindings[5].anchor.signature_only = true;
    service.commitInitialBlueprint(bp, lock);

    // 1. Clean baseline
    const clean = service.getStatus({ checkDrift: true });
    expect(clean.drift_report?.has_drift).toBe(false);

    // 2. Edit function body ONLY inside src/agent.ts (signature_only: true) -> impl_modified_only, NOT blocking drift
    const agentPath = path.join(repo, "src/agent.ts");
    const agentSrc = readFileSync(agentPath, "utf8");
    writeFileSync(
      agentPath,
      agentSrc.replace("return { allowed };", "// log audit\n  return { allowed };"),
      "utf8",
    );
    const bodyOnlyStatus = service.getStatus({ checkDrift: true });
    expect(bodyOnlyStatus.drift_report?.has_drift).toBe(false);
    expect(bodyOnlyStatus.drift_report?.impl_modified_count).toBe(1);

    // 3. Externally alter contract signature in src/hooks/path-guard.ts -> triggers drifted_contract
    const guardPath = path.join(repo, "src/hooks/path-guard.ts");
    const guardSrc = readFileSync(guardPath, "utf8");
    writeFileSync(
      guardPath,
      guardSrc.replace("allowedRoots: string[]", "allowedRoots: string[], strict = true"),
      "utf8",
    );

    const driftedStatus = service.getStatus({ checkDrift: true });
    expect(driftedStatus.drift_report?.has_drift).toBe(true);
    expect(driftedStatus.drift_report?.drifted_count).toBe(1);

    // Attempting updateDraft without resolving drift must fail
    const nextBp = structuredClone(bp);
    nextBp.harness_policy_matrix.budget_and_recovery.max_turns = 30;
    expect(() => service.updateDraft({ draftBlueprint: nextBp })).toThrow(/drift/i);

    // Explicitly accepting code drift refreshes binding lock cleanly
    service.acceptCodeDrift(["bind_hook_path_guard"]);
    expect(service.getStatus({ checkDrift: true }).drift_report?.has_drift).toBe(false);
  });
});
