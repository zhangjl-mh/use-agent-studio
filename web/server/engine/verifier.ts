import { execSync } from "node:child_process";
import type { BindingEntry, BindingLock } from "../schemas/binding-lock.js";
import { BlueprintSchema, type Blueprint } from "../schemas/blueprint.js";
import type { ChangeSet, VerificationGateResult, VerificationReport } from "../schemas/changeset.js";
import type { Manifest } from "../schemas/manifest.js";
import {
  checkOnDemandDrift,
  evaluateBindingAgainstDisk,
  normalizeRepoPath,
  refreshBindingLockHashes,
} from "./binding-engine.js";
import { getByBlueprintPath } from "./json-path.js";
import { inspectWorktreeChanges, type WorktreeInspection } from "./worktree-manager.js";

export interface RunVerificationOutput {
  report: VerificationReport;
  inspection: WorktreeInspection;
  outOfScopeViolations: string[];
  refreshedLock: BindingLock;
}

function summarizeCommandFailure(output: string, maxLines = 18, maxChars = 1200): string {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (lines.length <= maxLines && output.length <= maxChars) return output;

  const diagnosticLines = lines.filter((l) =>
    /(error|fail|exception|assert|×|errno|line \d+|:\d+:\d+)/i.test(l),
  );
  const selected =
    diagnosticLines.length > 0 ? diagnosticLines.slice(0, maxLines) : lines.slice(-maxLines);
  const summary = selected.join("\n");
  return summary.length > maxChars ? `${summary.slice(0, maxChars)}\n...[truncated]` : summary;
}

function runShellCommand(command: string, cwd: string): { ok: boolean; output: string } {
  try {
    const out = execSync(command, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, output: out.trim() };
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const combined = [execErr.stdout, execErr.stderr, execErr.message].filter(Boolean).join("\n").trim();
    return { ok: false, output: summarizeCommandFailure(combined) };
  }
}

function isProtectedStudioMetadata(relPath: string): boolean {
  return relPath === ".agent-studio" || relPath.startsWith(".agent-studio/");
}

/**
 * Executes the 4 independent verification gates inside the isolated Worktree:
 *   1. anti_tamper: Rejects any file touched outside `allowed_scope.files` (and rejects `.agent-studio/` edits).
 *   2. incremental_align: Validates changed bindings & checks deterministic field matches + untouched binding integrity.
 *   3. static_schema: Validates Blueprint/Binding schemas and runs `manifest.static_check_command` if configured.
 *   4. unit_tests: Runs `manifest.test_command` inside the Worktree if configured.
 */
export function runIndependentVerification(params: {
  worktreePath: string;
  draftBlueprint: Blueprint;
  bindingLock: BindingLock;
  changeSet: ChangeSet;
  manifest: Manifest;
}): RunVerificationOutput {
  const { worktreePath, draftBlueprint, bindingLock, changeSet, manifest } = params;
  const inspection = inspectWorktreeChanges(worktreePath);
  const allowedFilesSet = new Set(changeSet.stage1_design_intent.allowed_scope.files.map(normalizeRepoPath));
  const allowedBindingIds = new Set(changeSet.stage1_design_intent.allowed_scope.binding_ids);

  // Gate 1: Anti-tamper scope audit
  const outOfScopeViolations: string[] = [];
  for (const touched of inspection.touchedFiles) {
    if (isProtectedStudioMetadata(touched) || !allowedFilesSet.has(touched)) {
      outOfScopeViolations.push(touched);
    }
  }
  const antiTamperGate: VerificationGateResult = {
    gate: "anti_tamper",
    passed: outOfScopeViolations.length === 0,
    details:
      outOfScopeViolations.length === 0
        ? `All ${inspection.touchedFiles.length} modified file(s) fall within allowed_scope whitelist.`
        : `Scope violation: ${outOfScopeViolations.length} file(s) modified outside allowed_scope.`,
    items: outOfScopeViolations,
  };

  // Gate 2: Incremental Re-Align & Untouched Integrity
  const alignErrors: string[] = [];
  const untouchedIds = new Set(
    bindingLock.bindings.filter((b) => !allowedBindingIds.has(b.id)).map((b) => b.id),
  );
  const untouchedDrift = checkOnDemandDrift(worktreePath, bindingLock, untouchedIds);
  if (untouchedDrift.has_drift) {
    for (const item of untouchedDrift.items) {
      if (item.status === "drifted_contract" || item.status === "drifted_missing") {
        alignErrors.push(`Untouched binding ${item.binding_id} (${item.file_path}) drifted: ${item.details}`);
      }
    }
  }

  for (const bindingId of allowedBindingIds) {
    const binding = bindingLock.bindings.find((b) => b.id === bindingId);
    if (!binding) continue;
    verifyChangedBindingAlignment(worktreePath, draftBlueprint, binding, alignErrors);
  }

  const refreshResult = refreshBindingLockHashes(worktreePath, bindingLock, allowedBindingIds);
  for (const err of refreshResult.errors) {
    alignErrors.push(err);
  }

  const incrementalAlignGate: VerificationGateResult = {
    gate: "incremental_align",
    passed: alignErrors.length === 0,
    details:
      alignErrors.length === 0
        ? `Incremental alignment verified (${refreshResult.updatedCount} bound target(s) refreshed; untouched zones preserved).`
        : `Alignment check failed with ${alignErrors.length} issue(s).`,
    items: alignErrors,
  };

  // Gate 3: Static & Schema validation
  const staticErrors: string[] = [];
  const bpCheck = BlueprintSchema.safeParse(draftBlueprint);
  if (!bpCheck.success) {
    staticErrors.push(`Blueprint schema invalid: ${bpCheck.error.message}`);
  }
  if (manifest.static_check_command) {
    const res = runShellCommand(manifest.static_check_command, worktreePath);
    if (!res.ok) {
      staticErrors.push(`Static check failed (${manifest.static_check_command}): ${res.output}`);
    }
  }
  const staticGate: VerificationGateResult = {
    gate: "static_schema",
    passed: staticErrors.length === 0,
    details:
      staticErrors.length === 0
        ? manifest.static_check_command
          ? `Schema valid & static check passed (${manifest.static_check_command}).`
          : "Schema valid (no project static_check_command configured)."
        : `Static/Schema gate failed.`,
    items: staticErrors,
  };

  // Gate 4: Unit tests
  let testGate: VerificationGateResult;
  if (manifest.test_command) {
    const res = runShellCommand(manifest.test_command, worktreePath);
    testGate = {
      gate: "unit_tests",
      passed: res.ok,
      details: res.ok
        ? `Unit tests passed (${manifest.test_command}).`
        : `Unit tests failed (${manifest.test_command}).`,
      items: res.ok ? [] : [res.output],
    };
  } else {
    testGate = {
      gate: "unit_tests",
      passed: true,
      details: "No project test_command configured (skipped).",
      items: [],
    };
  }

  const gates = [antiTamperGate, incrementalAlignGate, staticGate, testGate];
  const passed = gates.every((g) => g.passed);

  return {
    report: {
      verified_at: new Date().toISOString(),
      passed,
      gates,
      updated_bindings_count: refreshResult.updatedCount,
    },
    inspection,
    outOfScopeViolations,
    refreshedLock: {
      ...refreshResult.updatedLock,
      revision_id: draftBlueprint.revision_id,
    },
  };
}

function verifyChangedBindingAlignment(
  worktreePath: string,
  draftBlueprint: Blueprint,
  binding: BindingEntry,
  errors: string[],
): void {
  if (binding.governance_zone === "inferred_readonly") return;

  const evaluated = evaluateBindingAgainstDisk(worktreePath, binding);
  if (!evaluated.found) {
    errors.push(evaluated.reason ?? `Target anchor missing for ${binding.id}`);
    return;
  }

  if (
    binding.governance_zone === "managed_declarative" &&
    binding.field_map &&
    evaluated.extractedValue &&
    typeof evaluated.extractedValue === "object"
  ) {
    const blueprintValue = getByBlueprintPath(draftBlueprint, binding.blueprint_path);
    if (blueprintValue && typeof blueprintValue === "object") {
      const bpObj = blueprintValue as Record<string, unknown>;
      const rawDiskObj = evaluated.extractedValue as Record<string, unknown>;
      const diskObj =
        binding.anchor.type === "markdown_frontmatter_and_body" &&
        rawDiskObj.frontmatter &&
        typeof rawDiskObj.frontmatter === "object"
          ? (rawDiskObj.frontmatter as Record<string, unknown>)
          : rawDiskObj;
      for (const [bpKey, fileKey] of Object.entries(binding.field_map)) {
        if (bpKey in bpObj && fileKey in diskObj) {
          if (JSON.stringify(bpObj[bpKey]) !== JSON.stringify(diskObj[fileKey])) {
            errors.push(
              `Declarative mismatch for ${binding.id} (${binding.file_path}): blueprint "${bpKey}"=${JSON.stringify(bpObj[bpKey])} != file "${fileKey}"=${JSON.stringify(diskObj[fileKey])}`,
            );
          }
        }
      }
    }
  }
}
