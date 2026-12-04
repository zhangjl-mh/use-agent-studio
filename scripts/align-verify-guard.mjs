#!/usr/bin/env node
/**
 * Harness Guard 3: 隔离分支变更验证门禁 (Align & Verify Guard)
 *
 * 独立触发 Studio CLI 的四重验证流水线：
 *   1. anti_tamper (Worktree 防越界与 .agent-studio 防篡改)
 *   2. incremental_align (Binding Lock AST/Declarative 增量重锚)
 *   3. static_schema (Static Check & Schema Contract)
 *   4. unit_tests (目标工程单测独立执行)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const skillRoot = path.resolve(import.meta.dirname, "..");
const cliEntry = path.join(skillRoot, "web", "dist-server", "cli", "main.js");

if (!fs.existsSync(cliEntry)) {
  console.error(
    JSON.stringify(
      {
        guard: "align_verify_guard",
        passed: false,
        error: "Server CLI not built yet. Run `npm.cmd --prefix web run build` first.",
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

const args = process.argv.slice(2);
try {
  const out = execFileSync("node", [cliEntry, "changeset", "verify", ...args], {
    cwd: skillRoot,
    encoding: "utf8",
  });
  process.stdout.write(out);
} catch (err) {
  const e = err;
  if (e.stdout) process.stdout.write(String(e.stdout));
  if (e.stderr) process.stderr.write(String(e.stderr));
  process.exit(typeof e.status === "number" ? e.status : 2);
}
