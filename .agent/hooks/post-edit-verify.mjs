#!/usr/bin/env node
/**
 * Deterministic Post-Edit Hook: runs skill hygiene & TypeScript checks with concise error output.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

const skillRoot = path.resolve(import.meta.dirname, "..", "..");
const errors = [];

function runCompact(cmd, args, cwd) {
  try {
    const useShell = process.platform === "win32" && /\.cmd$/i.test(cmd);
    execFileSync(cmd, args, {
      cwd,
      encoding: "utf8",
      shell: useShell,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return true;
  } catch (err) {
    const out = `${err.stdout || ""}\n${err.stderr || ""}`.trim() || err.message || "Command failed";
    const lines = out.split(/\r?\n/).slice(-12).join("\n");
    errors.push({ cmd: `${cmd} ${args.join(" ")}`, summary: lines });
    return false;
  }
}

runCompact(process.execPath, [path.join(skillRoot, "scripts", "skill-hygiene-check.mjs")], skillRoot);
runCompact("npm.cmd", ["--prefix", "web", "run", "typecheck"], skillRoot);

const report = {
  hook: "post_edit_verify",
  passed: errors.length === 0,
  errors,
};
console.log(JSON.stringify(report, null, 2));
process.exit(errors.length === 0 ? 0 : 1);
