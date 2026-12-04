#!/usr/bin/env node
/**
 * Harness Guard 2: Worktree 越界防篡改探针 (Scope Tamper Guard)
 *
 * 读取当前 Pending ChangeSet 与 Worktree git status，独立审计是否存在白名单外文件变动或 .agent-studio/ 篡改。
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const idx = process.argv.indexOf("--project");
const projectRoot = idx >= 0 && process.argv[idx + 1] ? path.resolve(process.argv[idx + 1]) : process.cwd();
const sdIdx = process.argv.indexOf("--studio-dir");
const studioDir =
  sdIdx >= 0 && process.argv[sdIdx + 1]
    ? path.resolve(process.argv[sdIdx + 1])
    : path.join(projectRoot, ".agent-studio");
const pendingPath = path.join(studioDir, "changesets", "pending.json");

if (!fs.existsSync(pendingPath)) {
  console.error(JSON.stringify({ guard: "scope_tamper_guard", passed: false, error: "No pending ChangeSet found." }));
  process.exit(1);
}

const cs = JSON.parse(fs.readFileSync(pendingPath, "utf8"));
const wtPath = cs.stage2_code_realization?.worktree_path;
if (!wtPath || !fs.existsSync(wtPath)) {
  console.error(JSON.stringify({ guard: "scope_tamper_guard", passed: false, error: "Worktree not prepared yet." }));
  process.exit(1);
}

const allowed = new Set((cs.stage1_design_intent?.allowed_scope?.files || []).map((f) => f.replace(/\\/g, "/")));
const porcelain = execFileSync("git", ["status", "--porcelain", "-uall"], { cwd: wtPath, encoding: "utf8" }).trimEnd();

const touched = [];
const violations = [];
for (const line of porcelain.split(/\r?\n/)) {
  if (!line) continue;
  const rel = line.slice(3).trim().replace(/^"|"$/g, "").replace(/\\/g, "/");
  touched.push(rel);
  if (rel === ".agent-studio" || rel.startsWith(".agent-studio/") || !allowed.has(rel)) {
    violations.push(rel);
  }
}

const out = {
  guard: "scope_tamper_guard",
  passed: violations.length === 0,
  touched_files: touched,
  out_of_scope_violations: violations,
};
console.log(JSON.stringify(out, null, 2));
process.exit(violations.length === 0 ? 0 : 2);
