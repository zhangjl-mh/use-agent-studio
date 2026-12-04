import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BindingEntry } from "../schemas/binding-lock.js";
import type { SemanticOp } from "../schemas/changeset.js";
import { applyDeclarativeFilePatch } from "./binding-engine.js";

export interface Tier0Candidate {
  op: SemanticOp;
  binding: BindingEntry;
  leafKey: string;
}

export interface Tier0ApplyResult {
  applied: boolean;
  touchedFiles: string[];
  errors: string[];
}

/**
 * Deterministically patches declarative files in-place for Tier 0 fast-path changes,
 * maintaining an exact in-memory backup to roll back atomically if any patch fails.
 */
export function applyTier0Patches(
  projectRoot: string,
  candidates: Tier0Candidate[],
): Tier0ApplyResult {
  const backups = new Map<string, string>();
  const touchedFiles = new Set<string>();
  const errors: string[] = [];

  for (const item of candidates) {
    const absPath = path.resolve(projectRoot, item.binding.file_path);
    if (!existsSync(absPath)) {
      errors.push(`Missing declarative file for Tier 0 patch: ${item.binding.file_path}`);
      break;
    }
    if (!backups.has(absPath)) {
      backups.set(absPath, readFileSync(absPath, "utf8"));
    }

    const res = applyDeclarativeFilePatch(absPath, item.binding.anchor, item.leafKey, item.op.after);
    if (!res.patched) {
      errors.push(res.reason ?? `Failed to patch ${item.binding.file_path}`);
      break;
    }
    touchedFiles.add(item.binding.file_path);
  }

  if (errors.length > 0) {
    for (const [absPath, original] of backups) {
      writeFileSync(absPath, original, "utf8");
    }
    return { applied: false, touchedFiles: [], errors };
  }

  return {
    applied: true,
    touchedFiles: Array.from(touchedFiles).sort(),
    errors: [],
  };
}

export function restoreFileBackups(projectRoot: string, fileMap: Map<string, string>): void {
  for (const [relOrAbs, content] of fileMap) {
    const absPath = path.isAbsolute(relOrAbs) ? relOrAbs : path.resolve(projectRoot, relOrAbs);
    writeFileSync(absPath, content, "utf8");
  }
}
