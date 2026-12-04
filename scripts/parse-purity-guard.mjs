#!/usr/bin/env node
/**
 * Harness Guard 1: 解析纯度防幻觉探针 (Parse Purity Guard)
 *
 * 硬性约束：
 * 1. 凡在 Blueprint 中标注 provenance === "code_confirmed" 的核心实体（agent/skill/tool/hook），
 *    必须在 Binding Lock 中存在对应的真实锚定条目，且 governance_zone 不能是 inferred_readonly。
 * 2. 所绑定文件必须在目标工程磁盘上真实存在（除非显式标为 ai_inferred）。
 * 3. 安全敏感条目（sandbox_policies / tool_permissions）若缺少确定性锚点，禁止标为已确认，必须给出告警或拦截。
 */
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[k] = next;
        i++;
      } else {
        flags[k] = true;
      }
    }
  }
  return flags;
}

const flags = parseArgs(process.argv.slice(2));
if (!flags.blueprint || !flags.binding || !flags.project) {
  console.error("Usage: node scripts/parse-purity-guard.mjs --blueprint <bp.json> --binding <lock.json> --project <dir>");
  process.exit(1);
}

const projectRoot = path.resolve(flags.project);
const bp = JSON.parse(fs.readFileSync(path.resolve(flags.blueprint), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.resolve(flags.binding), "utf8"));

const bindingsByPath = new Map((lock.bindings || []).map((b) => [b.blueprint_path, b]));
const errors = [];
const warnings = [];

function checkConfirmedEntity(bpPath, provenance, label) {
  const binding = bindingsByPath.get(bpPath);
  if (provenance === "code_confirmed") {
    if (!binding) {
      errors.push(`[PARITY_FAIL] ${label} (${bpPath}) 标为 code_confirmed，但在 binding-lock 中没有映射条目`);
      return;
    }
    if (binding.governance_zone === "inferred_readonly" || binding.anchor?.type === "unanchored_inferred") {
      errors.push(`[PARITY_FAIL] ${label} (${bpPath}) 标为 code_confirmed，却绑定到不可验证的 inferred_readonly 区域`);
      return;
    }
    const targetFile = path.resolve(projectRoot, binding.file_path);
    if (!fs.existsSync(targetFile)) {
      errors.push(`[PARITY_FAIL] ${label} (${bpPath}) 绑定的文件不存在: ${binding.file_path}`);
    }
  } else if (!binding) {
    warnings.push(`[INFERRED] ${label} (${bpPath}) 无源码锚点，已保持非确定态 (${provenance})`);
  }
}

for (const a of bp.topology?.agents || []) {
  checkConfirmedEntity(`$.topology.agents[id=${a.id}]`, a.provenance, `Agent:${a.name}`);
}
for (const s of bp.topology?.skills || []) {
  checkConfirmedEntity(`$.topology.skills[id=${s.id}]`, s.provenance, `Skill:${s.name}`);
}
for (const h of bp.harness_policy_matrix?.hooks || []) {
  checkConfirmedEntity(`$.harness_policy_matrix.hooks[id=${h.id}]`, h.provenance, `Hook:${h.action}`);
}

for (const sbx of bp.harness_policy_matrix?.sandbox_policies || []) {
  const p = `$.harness_policy_matrix.sandbox_policies[id=${sbx.id}]`;
  const b = bindingsByPath.get(p);
  if (!b) {
    errors.push(`[HARNESS_UNBOUND] 沙箱策略 ${sbx.id} 必须存在确定性 Binding 锚点，禁止无凭据声明安全边界`);
  }
}

for (const perm of bp.harness_policy_matrix?.tool_permissions || []) {
  if (!perm.id) continue;
  const p = `$.harness_policy_matrix.tool_permissions[id=${perm.id}]`;
  const b = bindingsByPath.get(p);
  if (!b && perm.access === "allow" && (perm.risk_level === "high" || perm.risk_level === "critical")) {
    errors.push(`[HARNESS_UNBOUND] 高危直通工具权限 ${perm.id} 缺少真实配置锚点`);
  }
}

const report = {
  guard: "parse_purity_guard",
  passed: errors.length === 0,
  errors,
  warnings,
};

console.log(JSON.stringify(report, null, 2));
process.exit(errors.length === 0 ? 0 : 1);
