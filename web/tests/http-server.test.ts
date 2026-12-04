import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { StudioHttpServer, StudioService } from "../server/index.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");
const tempDirs: string[] = [];
const servers: StudioHttpServer[] = [];

function createBootstrappedRepo(): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-http-"));
  tempDirs.push(tmp);
  cpSync(SAMPLE_DIR, tmp, { recursive: true });
  const service = new StudioService(tmp);
  service.initProject({
    projectName: "http-sample-agent",
    testCommand: "node --test tests/agent.test.mjs",
  });
  const bp = JSON.parse(readFileSync(path.join(tmp, "initial-blueprint.json"), "utf8"));
  const lock = JSON.parse(readFileSync(path.join(tmp, "initial-binding-lock.json"), "utf8"));
  service.commitInitialBlueprint(bp, lock);
  return tmp;
}

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()!.close();
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("StudioHttpServer REST API", () => {
  it("serves blueprint, safe file slices, layout updates without dirtying blueprint, and Tier 0 draft edits", async () => {
    const repo = createBootstrappedRepo();
    const server = new StudioHttpServer({ defaultProjectRoot: repo });
    servers.push(server);
    const { host, port } = await server.listen(0, "127.0.0.1");
    const baseUrl = `http://${host}:${port}`;

    // 1. Status & Blueprint
    const statusRes = await fetch(`${baseUrl}/api/status?drift=true`);
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { initialized: boolean; drift_report: { has_drift: boolean } };
    expect(statusJson.initialized).toBe(true);
    expect(statusJson.drift_report.has_drift).toBe(false);

    const bpRes = await fetch(`${baseUrl}/api/blueprint`);
    expect(bpRes.status).toBe(200);
    const bpJson = (await bpRes.json()) as {
      committed: { revision_id: string; harness_policy_matrix: { budget_and_recovery: { max_turns: number } } };
      binding_lock: { bindings: Array<{ id: string }> };
    };
    expect(bpJson.committed.revision_id).toBe("rev_0001");
    expect(bpJson.binding_lock.bindings.length).toBeGreaterThan(0);

    // 2. File slice extraction & path traversal blocking
    const sliceRes = await fetch(
      `${baseUrl}/api/file-slice?path=${encodeURIComponent("src/hooks/path-guard.ts")}&bindingId=bind_hook_path_guard`,
    );
    expect(sliceRes.status).toBe(200);
    const sliceJson = (await sliceRes.json()) as { language: string; snippet: string; anchor_summary: string };
    expect(sliceJson.language).toBe("typescript");
    expect(sliceJson.snippet).toContain("validatePathGuard");
    expect(sliceJson.anchor_summary).toContain("AST symbol: validatePathGuard");

    const evilRes = await fetch(`${baseUrl}/api/file-slice?path=${encodeURIComponent("../../etc/passwd")}`);
    expect(evilRes.status).toBe(400);

    // 3. Layout update never triggers pending draft
    const layoutRes = await fetch(`${baseUrl}/api/layout`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        active_perspective: "harness_policy",
        nodes: { agent_main: { x: 200, y: 120, collapsed: false } },
      }),
    });
    expect(layoutRes.status).toBe(200);
    const afterLayoutStatus = (await (await fetch(`${baseUrl}/api/status`)).json()) as {
      has_draft_blueprint: boolean;
    };
    expect(afterLayoutStatus.has_draft_blueprint).toBe(false);

    // 4. Tier 0 draft update via HTTP commits immediately
    const draftBp = structuredClone(bpJson.committed);
    draftBp.harness_policy_matrix.budget_and_recovery.max_turns = 32;
    const draftRes = await fetch(`${baseUrl}/api/draft`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftBlueprint: draftBp }),
    });
    expect(draftRes.status).toBe(200);
    const draftResult = (await draftRes.json()) as {
      auto_committed_tier0: boolean;
      changeset: { stage2_code_realization: { merged_revision: string } };
    };
    expect(draftResult.auto_committed_tier0).toBe(true);
    expect(draftResult.changeset.stage2_code_realization.merged_revision).toBe("rev_0002");
  });
});
