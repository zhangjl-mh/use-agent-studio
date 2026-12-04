#!/usr/bin/env node
/**
 * 构建新鲜度判定 (Build Freshness)
 *
 * 背景：`scripts/studio.mjs` 只是转发器，真正执行的是 `web/dist-server/cli/main.js`。
 * 而 `web/.gitignore` 同时忽略了 `dist/` 与 `dist-server/`，于是存在两种静默故障：
 *   1. 新环境从未构建 → 转发器直接报“未构建”退出；
 *   2. 只改了 `web/server/**` 却忘了重建 → 转发器运行的是旧逻辑，不出错、只出错结果。
 * 本模块把“产物是否落后于源码”变成可单测的纯函数，供转发器在启动前自检。
 */
import fs from "node:fs";
import path from "node:path";

/** 参与新鲜度比较的源码后缀（.d.ts / .map 等产物后缀不在其列） */
export const SOURCE_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".json"]);

/** 递归时跳过的目录，避免把产物或依赖当成源码 */
export const IGNORED_DIRECTORIES = new Set(["node_modules", "dist", "dist-server", ".git"]);

/**
 * 找出目录下最新的源文件修改时间。
 * @returns {{ mtimeMs: number, filePath: string | null }}
 */
export function newestSourceMtime(rootDir, options = {}) {
  const exts = options.extensions ?? SOURCE_EXTENSIONS;
  const ignored = options.ignoredDirectories ?? IGNORED_DIRECTORIES;
  let newest = { mtimeMs: 0, filePath: null };

  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!exts.has(path.extname(entry.name))) continue;
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (stat.mtimeMs > newest.mtimeMs) {
        newest = { mtimeMs: stat.mtimeMs, filePath: full };
      }
    }
  };

  walk(rootDir);
  return newest;
}

/**
 * 判定构建产物是否可用。
 *
 * @param {object} input
 * @param {string} input.distEntry   必须存在的产物入口（如 dist-server/cli/main.js）
 * @param {string[]} [input.sourceDirs] 参与比较的源码目录
 * @param {string} [input.relativeTo] 用于把绝对路径裁成展示用相对路径的基准目录
 * @returns {{
 *   status: "missing" | "stale" | "fresh",
 *   reason: string,
 *   builtMtimeMs: number,
 *   sourceMtimeMs: number,
 *   newerSource: string | null
 * }}
 */
export function assessBuildFreshness(input) {
  const { distEntry, sourceDirs = [], relativeTo } = input;
  const display = (p) =>
    relativeTo && p ? path.relative(relativeTo, p).replace(/\\/g, "/") || p : p;

  let builtMtimeMs = 0;
  try {
    builtMtimeMs = fs.statSync(distEntry).mtimeMs;
  } catch {
    return {
      status: "missing",
      reason: `产物入口不存在：${display(distEntry)}`,
      builtMtimeMs: 0,
      sourceMtimeMs: 0,
      newerSource: null,
    };
  }

  let newest = { mtimeMs: 0, filePath: null };
  for (const dir of sourceDirs) {
    const candidate = newestSourceMtime(dir);
    if (candidate.mtimeMs > newest.mtimeMs) newest = candidate;
  }

  if (newest.mtimeMs > builtMtimeMs) {
    return {
      status: "stale",
      reason: `源码 ${display(newest.filePath)} 比产物新 ${Math.round((newest.mtimeMs - builtMtimeMs) / 1000)}s`,
      builtMtimeMs,
      sourceMtimeMs: newest.mtimeMs,
      newerSource: display(newest.filePath),
    };
  }

  return {
    status: "fresh",
    reason: `产物不早于源码（${display(distEntry)}）`,
    builtMtimeMs,
    sourceMtimeMs: newest.mtimeMs,
    newerSource: null,
  };
}
