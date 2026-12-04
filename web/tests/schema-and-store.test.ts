import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BlueprintSchema, LayoutSchema, StudioService } from "../server/index.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");
const tempDirs: string[] = [];

function createTempSampleCopy(): string {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "agent-studio-schema-"));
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

describe("Schema preservation and StudioStore single writer", () => {
  it("preserves unknown_extensions and extra fields without stripping", () => {
    const bp = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-blueprint.json"), "utf8"));
    bp.unknown_extensions = { custom_vendor_plugin: { enabled: true, version: "1.2.3" } };
    bp.topology.skills[0].custom_badge_color = "#10b981";

    const parsed = BlueprintSchema.parse(bp);
    expect(parsed.unknown_extensions).toEqual({
      custom_vendor_plugin: { enabled: true, version: "1.2.3" },
    });
    expect((parsed.topology.skills[0] as Record<string, unknown>).custom_badge_color).toBe("#10b981");
  });

  it("initializes .agent-studio structure, commits initial revision, and keeps layout separate", () => {
    const repo = createTempSampleCopy();
    const service = new StudioService(repo);

    expect(service.getStatus().initialized).toBe(false);
    const manifest = service.initProject({ projectName: "sample-agent", testCommand: "npm test" });
    expect(manifest.committed_revision).toBeNull();

    const bp = JSON.parse(readFileSync(path.join(repo, "initial-blueprint.json"), "utf8"));
    const lock = JSON.parse(readFileSync(path.join(repo, "initial-binding-lock.json"), "utf8"));
    const committed = service.commitInitialBlueprint(bp, lock);

    expect(committed.blueprint.revision_id).toBe("rev_0001");
    expect(committed.bindingLock.bindings.every((b) => b.contract_hash.startsWith("sha256:"))).toBe(true);

    // Updating layout never creates a draft or mutates committed blueprint
    const updatedLayout = service.updateLayout(
      LayoutSchema.parse({
        active_perspective: "harness_policy",
        nodes: { agent_main: { x: 120, y: 240, collapsed: false } },
      }),
    );
    expect(updatedLayout.active_perspective).toBe("harness_policy");
    const status = service.getStatus();
    expect(status.has_draft_blueprint).toBe(false);
    expect(status.manifest?.has_pending_draft).toBe(false);
  });
});
