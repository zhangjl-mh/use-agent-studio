#!/usr/bin/env node
/**
 * Skill CLI Wrapper: forwards all Agent Studio CLI commands into web/dist-server/cli/main.js
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const skillRoot = path.resolve(import.meta.dirname, "..");
const cliEntry = path.join(skillRoot, "web", "dist-server", "cli", "main.js");

if (!fs.existsSync(cliEntry)) {
  console.error("Agent Studio server is not built yet. Run inside web/: npm run build");
  process.exit(1);
}

const result = spawnSync(process.execPath, [cliEntry, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
