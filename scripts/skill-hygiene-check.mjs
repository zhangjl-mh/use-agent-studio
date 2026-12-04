#!/usr/bin/env node
/**
 * Harness Guard 4: use-agent-studio 自身结构与治理规范自检探针
 */
import fs from "node:fs";
import path from "node:path";

const skillRoot = path.resolve(import.meta.dirname, "..");
const errors = [];

const requiredDirs = ["web", "scripts", "references", "blueprints", "evals", "agents", ".agent", ".agent/rules", ".agent/hooks"];
for (const d of requiredDirs) {
  if (!fs.existsSync(path.join(skillRoot, d))) {
    errors.push(`缺少规范目录: ${d}/`);
  }
}

const forbiddenRootEntries = [
  "package.json",
  "package-lock.json",
  "node_modules",
  ".gitignore",
  "service",
  "harness",
  "examples",
  ".demo-workspace",
];
for (const f of forbiddenRootEntries) {
  if (fs.existsSync(path.join(skillRoot, f))) {
    errors.push(`技能根目录不应包含冗余目录或依赖清单 (请统一置于 web/ 或标准目录): ${f}`);
  }
}

const requiredFiles = [
  "SKILL.md",
  "AGENTS.md",
  "governance.yaml",
  "CHANGELOG.md",
  "agents/openai.yaml",
  ".agent/rules/web-runtime.md",
  ".agent/rules/parsers-and-guards.md",
  ".agent/hooks/post-edit-verify.mjs",
  "evals/evals.json",
  "references/parse-skills.md",
  "references/parse-agents.md",
  "references/parse-harness.md",
  "references/contracts.md",
  "references/worktree-workflow.md",
  "scripts/parse-purity-guard.mjs",
  "scripts/scope-tamper-guard.mjs",
  "scripts/align-verify-guard.mjs",
  "scripts/studio.mjs",
  "web/package.json",
];
for (const f of requiredFiles) {
  if (!fs.existsSync(path.join(skillRoot, f))) {
    errors.push(`缺少必备文件: ${f}`);
  }
}

for (const entryDoc of ["SKILL.md", "AGENTS.md"]) {
  const docAbs = path.join(skillRoot, entryDoc);
  if (fs.existsSync(docAbs)) {
    const lineCount = fs.readFileSync(docAbs, "utf8").split(/\r?\n/).length;
    if (lineCount > 150) {
      errors.push(`${entryDoc} 行数为 ${lineCount} 行，超过 Harness 书写规范 <= 150 行上限`);
    }
  }
}

const skillMd = fs.readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
if (!fmMatch) {
  errors.push("SKILL.md 缺少 YAML frontmatter");
} else {
  const fm = fmMatch[1];
  const nameMatch = /^name:\s*(.+)$/m.exec(fm);
  const descMatch = /^description:\s*(.+)$/m.exec(fm);
  if (!nameMatch || nameMatch[1].trim().replace(/^["']|["']$/g, "") !== "use-agent-studio") {
    errors.push("SKILL.md name 必须严格为 use-agent-studio");
  }
  const desc = descMatch ? descMatch[1].trim().replace(/^["']|["']$/g, "") : "";
  const cjk = (desc.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (desc.match(/[A-Za-z]/g) || []).length;
  const ratio = cjk + latin > 0 ? cjk / (cjk + latin) : 0;
  if (ratio < 0.5) {
    errors.push(`SKILL.md description 中文占比过低 (${ratio.toFixed(2)} < 0.50)`);
  }
  if (!/[\u4e00-\u9fa5]/.test(desc.slice(0, 12))) {
    errors.push("SKILL.md description 开头必须为中文");
  }
}

// Check no hardcoded personal absolute paths inside SKILL.md, AGENTS.md, .agent/rules/, references/, or blueprints/*.json
const docFiles = [
  "SKILL.md",
  "AGENTS.md",
  ".agent/rules/web-runtime.md",
  ".agent/rules/parsers-and-guards.md",
  "references/contracts.md",
  "references/parse-skills.md",
  "references/parse-agents.md",
  "references/parse-harness.md",
  "references/flowchart-design.md",
  "references/worktree-workflow.md",
  "evals/evals.json",
];
const bpRoot = path.join(skillRoot, "blueprints");
if (fs.existsSync(bpRoot)) {
  for (const entry of fs.readdirSync(bpRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const mPath = path.join("blueprints", entry.name, "manifest.json");
    if (fs.existsSync(path.join(skillRoot, mPath))) {
      docFiles.push(mPath);
    }
  }
}
for (const docRel of docFiles) {
  const p = path.join(skillRoot, docRel);
  if (!fs.existsSync(p)) continue;
  const content = fs.readFileSync(p, "utf8");
  if (/[A-Za-z]:\\{1,2}(Users|code)\\{1,2}/i.test(content)) {
    errors.push(`${docRel} 含硬编码本机绝对路径，违反 GOVERNANCE §3.6`);
  }
}

const report = {
  guard: "skill_hygiene_check",
  passed: errors.length === 0,
  errors,
};
console.log(JSON.stringify(report, null, 2));
process.exit(errors.length === 0 ? 0 : 1);
