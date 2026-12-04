#!/usr/bin/env node
/**
 * Skill CLI Wrapper: forwards all Agent Studio CLI commands into web/dist-server/cli/main.js
 *
 * 启动前先做构建新鲜度自检：产物缺失或落后于 `web/server/**` 时自动重建，
 * 避免“改了 TS 却运行旧 JS”的静默故障。传 `--no-auto-build` 可关闭自动重建（CI 用）。
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { assessBuildFreshness } from "./lib/build-freshness.mjs";

const NO_AUTO_BUILD_FLAG = "--no-auto-build";
const skillRoot = path.resolve(import.meta.dirname, "..");
const webDir = path.join(skillRoot, "web");
const cliEntry = path.join(webDir, "dist-server", "cli", "main.js");

const rawArgs = process.argv.slice(2);
const autoBuild = !rawArgs.includes(NO_AUTO_BUILD_FLAG);
const forwardedArgs = rawArgs.filter((arg) => arg !== NO_AUTO_BUILD_FLAG);

function rebuildServer() {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  console.error("[agent-studio] 正在重建 dist-server（npm run build:server）…");
  const result = spawnSync(npmCmd, ["run", "build:server"], {
    cwd: webDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return result.status === 0;
}

const freshness = assessBuildFreshness({
  distEntry: cliEntry,
  sourceDirs: [path.join(webDir, "server")],
  relativeTo: skillRoot,
});

if (freshness.status !== "fresh") {
  const headline =
    freshness.status === "missing"
      ? "Agent Studio 服务端尚未构建"
      : "Agent Studio 服务端构建已过期";
  console.error(`[agent-studio] ${headline}：${freshness.reason}`);

  if (!autoBuild) {
    console.error(
      "[agent-studio] 已指定 --no-auto-build，退出。请手动执行：cd web && npm run build",
    );
    process.exit(1);
  }

  if (!rebuildServer()) {
    console.error("[agent-studio] 自动重建失败。请手动排查：cd web && npm run build:server");
    process.exit(1);
  }

  const recheck = assessBuildFreshness({
    distEntry: cliEntry,
    sourceDirs: [path.join(webDir, "server")],
    relativeTo: skillRoot,
  });
  if (recheck.status !== "fresh") {
    console.error(`[agent-studio] 重建后产物仍不可用：${recheck.reason}`);
    process.exit(1);
  }
  console.error("[agent-studio] 重建完成，继续执行命令。");
}

if (!fs.existsSync(cliEntry)) {
  console.error(
    "Agent Studio server is not built yet. Run inside web/: npm run build",
  );
  process.exit(1);
}

const result = spawnSync(process.execPath, [cliEntry, ...forwardedArgs], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
