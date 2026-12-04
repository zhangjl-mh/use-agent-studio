import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizeRepoPath } from "./binding-engine.js";

export interface WorktreeInfo {
  worktreePath: string;
  branchName: string;
  created: boolean;
}

export interface WorktreeInspection {
  touchedFiles: string[];
  deletedFiles: string[];
  diffPatch: string;
}

function runGit(args: string[], cwd: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trimEnd();
}

export function isGitRepository(projectRoot: string): boolean {
  try {
    const out = runGit(["rev-parse", "--is-inside-work-tree"], projectRoot);
    return out.trim() === "true";
  } catch {
    return false;
  }
}

export function ensureGitExcludeWorktrees(projectRoot: string): void {
  const excludePath = path.join(projectRoot, ".git", "info", "exclude");
  if (!existsSync(path.dirname(excludePath))) return;
  const pattern = ".agent-studio/worktrees/";
  const existing = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  if (!existing.split(/\r?\n/).some((line) => line.trim() === pattern)) {
    const prefix = existing && !existing.endsWith("\n") ? "\n" : "";
    writeFileSync(excludePath, `${existing}${prefix}${pattern}\n`, "utf8");
  }
}

export function prepareIsolatedWorktree(
  projectRoot: string,
  worktreesDir: string,
  changesetId: string,
): WorktreeInfo {
  if (!isGitRepository(projectRoot)) {
    throw new Error(`Project root "${projectRoot}" must be an initialized Git repository for Worktree isolation.`);
  }
  ensureGitExcludeWorktrees(projectRoot);
  mkdirSync(worktreesDir, { recursive: true });

  const worktreePath = path.join(worktreesDir, changesetId);
  const branchName = `studio/${changesetId}`;

  if (existsSync(worktreePath) && existsSync(path.join(worktreePath, ".git"))) {
    return { worktreePath, branchName, created: false };
  }

  // Ensure HEAD exists (repo has at least one commit)
  try {
    runGit(["rev-parse", "--verify", "HEAD"], projectRoot);
  } catch {
    throw new Error("Git repository has no commits yet. Make an initial commit before preparing a Worktree.");
  }

  // Clean stale branch reference if branch exists without directory
  try {
    runGit(["rev-parse", "--verify", branchName], projectRoot);
    runGit(["branch", "-D", branchName], projectRoot);
  } catch {
    // branch does not exist; clean slate
  }

  runGit(["worktree", "add", "-b", branchName, worktreePath, "HEAD"], projectRoot);
  return { worktreePath, branchName, created: true };
}

export function inspectWorktreeChanges(worktreePath: string): WorktreeInspection {
  const porcelain = runGit(["status", "--porcelain", "-uall"], worktreePath);
  const touched = new Set<string>();
  const deleted = new Set<string>();

  for (const rawLine of porcelain.split(/\r?\n/)) {
    if (!rawLine) continue;
    const statusCode = rawLine.slice(0, 2);
    let filePath = rawLine.slice(3).trim();
    if (filePath.includes(" -> ")) {
      const parts = filePath.split(" -> ");
      deleted.add(normalizeRepoPath(stripQuotes(parts[0])));
      touched.add(normalizeRepoPath(stripQuotes(parts[0])));
      filePath = parts[1];
    }
    const normalized = normalizeRepoPath(stripQuotes(filePath));
    touched.add(normalized);
    if (statusCode.includes("D")) {
      deleted.add(normalized);
    }
  }

  let diffPatch = "";
  try {
    diffPatch = runGit(["diff", "HEAD"], worktreePath);
  } catch {
    diffPatch = "";
  }

  return {
    touchedFiles: Array.from(touched).sort(),
    deletedFiles: Array.from(deleted).sort(),
    diffPatch,
  };
}

/**
 * Atomically syncs verified changed/added/deleted files from the Worktree into `projectRoot`.
 * Never touches `.agent-studio/` inside `projectRoot`. Keeps backups for rollback on write failure.
 */
export function syncVerifiedWorktreeToMain(
  projectRoot: string,
  worktreePath: string,
  inspection: WorktreeInspection,
): string[] {
  const backups = new Map<string, string | null>();
  const applied: string[] = [];
  const deletedSet = new Set(inspection.deletedFiles);

  try {
    for (const relPath of inspection.touchedFiles) {
      if (relPath.startsWith(".agent-studio/") || relPath === ".agent-studio") {
        throw new Error(`Refusing to sync protected metadata path: ${relPath}`);
      }
      const mainAbs = path.resolve(projectRoot, relPath);
      const wtAbs = path.resolve(worktreePath, relPath);

      backups.set(mainAbs, existsSync(mainAbs) ? readFileSync(mainAbs, "utf8") : null);

      if (deletedSet.has(relPath) && !existsSync(wtAbs)) {
        if (existsSync(mainAbs)) unlinkSync(mainAbs);
      } else {
        mkdirSync(path.dirname(mainAbs), { recursive: true });
        copyFileSync(wtAbs, mainAbs);
      }
      applied.push(relPath);
    }
    return applied;
  } catch (err) {
    for (const [absPath, previous] of backups) {
      if (previous === null) {
        if (existsSync(absPath)) unlinkSync(absPath);
      } else {
        mkdirSync(path.dirname(absPath), { recursive: true });
        writeFileSync(absPath, previous, "utf8");
      }
    }
    throw err;
  }
}

export function cleanupIsolatedWorktree(
  projectRoot: string,
  worktreePath: string | undefined,
  branchName: string | undefined,
): void {
  if (worktreePath && existsSync(worktreePath)) {
    try {
      runGit(["worktree", "remove", "--force", worktreePath], projectRoot);
    } catch {
      // Fallback prune below
    }
  }
  try {
    runGit(["worktree", "prune"], projectRoot);
  } catch {
    // ignore if non-git
  }
  if (branchName) {
    try {
      runGit(["branch", "-D", branchName], projectRoot);
    } catch {
      // ignore if already removed
    }
  }
}

function stripQuotes(val: string): string {
  if (val.startsWith('"') && val.endsWith('"')) {
    return val.slice(1, -1);
  }
  return val;
}
