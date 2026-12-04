import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// @ts-expect-error 纯 ESM 脚本，无类型声明；转发器 scripts/studio.mjs 与它共用同一份判定逻辑
import { assessBuildFreshness } from "../../scripts/lib/build-freshness.mjs";

const tempDirs: string[] = [];

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "studio-freshness-"));
  tempDirs.push(root);
  const distEntry = path.join(root, "dist-server", "cli", "main.js");
  const sourceDir = path.join(root, "server");
  fs.mkdirSync(path.dirname(distEntry), { recursive: true });
  fs.mkdirSync(sourceDir, { recursive: true });
  return { root, distEntry, sourceDir };
}

/** 写入文件并把 mtime 钉到指定时间，避免依赖真实执行顺序 */
function writeAt(filePath: string, content: string, epochSeconds: number) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  fs.utimesSync(filePath, epochSeconds, epochSeconds);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("CLI wrapper build freshness guard", () => {
  it("reports missing when the built entry does not exist", () => {
    const { root, distEntry, sourceDir } = makeWorkspace();
    writeAt(path.join(sourceDir, "cli", "main.ts"), "export {}", 1_700_000_000);

    const report = assessBuildFreshness({ distEntry, sourceDirs: [sourceDir], relativeTo: root });
    expect(report.status).toBe("missing");
    expect(report.reason).toContain("dist-server/cli/main.js");
  });

  it("reports stale when any server source is newer than the build", () => {
    const { root, distEntry, sourceDir } = makeWorkspace();
    writeAt(distEntry, "// built", 1_700_000_000);
    writeAt(path.join(sourceDir, "cli", "main.ts"), "export {}", 1_700_000_500);

    const report = assessBuildFreshness({ distEntry, sourceDirs: [sourceDir], relativeTo: root });
    expect(report.status).toBe("stale");
    expect(report.newerSource).toBe("server/cli/main.ts");
    expect(report.sourceMtimeMs).toBeGreaterThan(report.builtMtimeMs);
  });

  it("reports fresh when the build is not older than any source", () => {
    const { root, distEntry, sourceDir } = makeWorkspace();
    writeAt(distEntry, "// built", 1_700_000_800);
    writeAt(path.join(sourceDir, "cli", "main.ts"), "export {}", 1_700_000_500);

    const report = assessBuildFreshness({ distEntry, sourceDirs: [sourceDir], relativeTo: root });
    expect(report.status).toBe("fresh");
    expect(report.newerSource).toBeNull();
  });

  it("ignores node_modules and non-source extensions so unrelated writes do not force a rebuild", () => {
    const { root, distEntry, sourceDir } = makeWorkspace();
    writeAt(distEntry, "// built", 1_700_000_500);
    writeAt(path.join(sourceDir, "cli", "main.ts"), "export {}", 1_700_000_100);
    // 以下两处都比产物新，但一个在忽略目录内、一个是非源码后缀，均不应触发重建
    writeAt(path.join(sourceDir, "node_modules", "pkg", "index.ts"), "export {}", 1_700_009_999);
    writeAt(path.join(sourceDir, "README.md"), "# newer doc", 1_700_009_999);

    const report = assessBuildFreshness({ distEntry, sourceDirs: [sourceDir], relativeTo: root });
    expect(report.status).toBe("fresh");
  });
});
