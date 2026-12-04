import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import YAML from "yaml";
import { normalizeRepoPath } from "../engine/binding-engine.js";
import type { BindingEntry } from "../schemas/binding-lock.js";
import type {
  Blueprint,
  HookRule,
  SandboxPolicy,
  ToolNode,
  ToolPermission,
} from "../schemas/blueprint.js";

export interface HarnessParseResult {
  tools: ToolNode[];
  tool_permissions: ToolPermission[];
  sandbox_policies: SandboxPolicy[];
  hooks: HookRule[];
  budget_and_recovery: Blueprint["harness_policy_matrix"]["budget_and_recovery"];
  declared_guardrail_tiers: {
    auto_allow: string[];
    hitl_confirm: string[];
    hard_block: string[];
  };
  bindings: BindingEntry[];
  scanned_files: string[];
  notes: string[];
}

function findExportedFunctionNames(sourceText: string, filePath: string): string[] {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  for (const stmt of sf.statements) {
    const isExported =
      ts.canHaveModifiers(stmt) &&
      ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text) {
      names.push(stmt.name.text);
    }
  }
  return names;
}

/**
 * Domain Parser 3: 解析 Harness (工具权限矩阵、Sandbox 边界、Hooks 生命周期钩子、预算与独立质量探针)
 */
export function parseHarnessFromProject(projectRoot: string): HarnessParseResult {
  const tools: ToolNode[] = [];
  const toolPermissions: ToolPermission[] = [];
  const sandboxPolicies: SandboxPolicy[] = [];
  const hooks: HookRule[] = [];
  const bindings: BindingEntry[] = [];
  const scannedFiles: string[] = [];
  const notes: string[] = [];
  const declaredGuardrailTiers = {
    auto_allow: [] as string[],
    hitl_confirm: [] as string[],
    hard_block: [] as string[],
  };

  let budgetAndRecovery: Blueprint["harness_policy_matrix"]["budget_and_recovery"] = {
    max_turns: 25,
    max_retries: 2,
    checkpoint_strategy: "per_subflow_end",
    fallback_behavior: "halt_and_report",
    unknown_extensions: {},
  };

  // 1. Parse config/harness.yaml or harness.yaml
  for (const relYaml of ["config/harness.yaml", "config/harness.yml", "harness.yaml"]) {
    const abs = path.join(projectRoot, relYaml);
    if (!existsSync(abs)) continue;
    scannedFiles.push(relYaml);
    const parsed = YAML.parse(readFileSync(abs, "utf8")) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") continue;

    if (parsed.budget_and_recovery && typeof parsed.budget_and_recovery === "object") {
      const br = parsed.budget_and_recovery as Record<string, unknown>;
      budgetAndRecovery = {
        max_turns: typeof br.max_turns === "number" ? br.max_turns : 25,
        max_retries: typeof br.max_retries === "number" ? br.max_retries : 2,
        ...(typeof br.circuit_breaker_max_failures === "number"
          ? { circuit_breaker_max_failures: br.circuit_breaker_max_failures }
          : {}),
        checkpoint_strategy:
          (br.checkpoint_strategy as typeof budgetAndRecovery.checkpoint_strategy) ?? "per_subflow_end",
        fallback_behavior:
          (br.fallback_behavior as typeof budgetAndRecovery.fallback_behavior) ?? "halt_and_report",
        unknown_extensions: {},
      };
      bindings.push({
        id: "bind_budget",
        blueprint_path: "$.harness_policy_matrix.budget_and_recovery",
        file_path: relYaml,
        governance_zone: "managed_declarative",
        anchor: { type: "yaml_path", path: ["budget_and_recovery"] },
        contract_hash: "pending",
        content_hash: "pending",
        tier0_patchable: true,
        editable_keys: ["max_turns", "max_retries"],
        field_map: {
          max_turns: "max_turns",
          max_retries: "max_retries",
          checkpoint_strategy: "checkpoint_strategy",
          fallback_behavior: "fallback_behavior",
        },
        unknown_extensions: {},
      });
    }

    if (parsed.sandbox && typeof parsed.sandbox === "object") {
      const sbx = parsed.sandbox as Record<string, unknown>;
      sandboxPolicies.push({
        id: "sbx_default",
        subject_id: "agent_main",
        fs_write_roots: Array.isArray(sbx.fs_write_roots) ? sbx.fs_write_roots.map(String) : [],
        fs_read_roots: Array.isArray(sbx.fs_read_roots) ? sbx.fs_read_roots.map(String) : ["./"],
        network_mode:
          sbx.network_mode === "restricted_allowlist" || sbx.network_mode === "unrestricted"
            ? sbx.network_mode
            : "disabled",
        allowed_domains: Array.isArray(sbx.allowed_domains) ? sbx.allowed_domains.map(String) : [],
        env_passthrough: Array.isArray(sbx.env_passthrough) ? sbx.env_passthrough.map(String) : [],
        unknown_extensions: {},
      });
      bindings.push({
        id: "bind_sandbox",
        blueprint_path: "$.harness_policy_matrix.sandbox_policies[id=sbx_default]",
        file_path: relYaml,
        governance_zone: "managed_declarative",
        anchor: { type: "yaml_path", path: ["sandbox"] },
        contract_hash: "pending",
        content_hash: "pending",
        tier0_patchable: false,
        field_map: {
          fs_write_roots: "fs_write_roots",
          network_mode: "network_mode",
        },
        unknown_extensions: {},
      });
    }

    if (parsed.guardrails && typeof parsed.guardrails === "object") {
      const gr = parsed.guardrails as Record<string, unknown>;
      if (Array.isArray(gr.auto_allow)) declaredGuardrailTiers.auto_allow.push(...gr.auto_allow.map(String));
      if (Array.isArray(gr.hitl_confirm)) declaredGuardrailTiers.hitl_confirm.push(...gr.hitl_confirm.map(String));
      if (Array.isArray(gr.hard_block)) declaredGuardrailTiers.hard_block.push(...gr.hard_block.map(String));
    }
    break;
  }

  // 2. Parse config/mcp-policy.json or .mcp.json
  for (const relJson of ["config/mcp-policy.json", ".mcp.json"]) {
    const abs = path.join(projectRoot, relJson);
    if (!existsSync(abs)) continue;
    scannedFiles.push(relJson);
    const json = JSON.parse(readFileSync(abs, "utf8")) as Record<string, unknown>;

    if (json.permissions && typeof json.permissions === "object") {
      for (const [toolName, rawVal] of Object.entries(json.permissions as Record<string, unknown>)) {
        const perm = (rawVal ?? {}) as Record<string, unknown>;
        const permId = `perm_${toolName}`;
        const access =
          perm.access === "allow" || perm.access === "deny" ? perm.access : "allow_with_approval";
        const guardrailTier =
          access === "allow" ? "auto_allow" : access === "deny" ? "hard_block" : "hitl_confirm";
        tools.push({
          id: toolName,
          name: toolName,
          kind: "builtin",
          description: `Configured in ${relJson}`,
          provenance: "code_confirmed",
          unknown_extensions: {},
        });
        toolPermissions.push({
          id: permId,
          subject_id: "agent_main",
          tool_id: toolName,
          access,
          guardrail_tier: guardrailTier,
          risk_level:
            perm.risk_level === "low" || perm.risk_level === "high" || perm.risk_level === "critical"
              ? perm.risk_level
              : "medium",
          timeout_ms: typeof perm.timeout_ms === "number" ? perm.timeout_ms : 30000,
          unknown_extensions: {},
        });
        bindings.push({
          id: `bind_${permId}`,
          blueprint_path: `$.harness_policy_matrix.tool_permissions[id=${permId}]`,
          file_path: relJson,
          governance_zone: "managed_declarative",
          anchor: { type: "json_pointer", pointer: `/permissions/${toolName}` },
          contract_hash: "pending",
          content_hash: "pending",
          tier0_patchable: true,
          editable_keys: ["timeout_ms"],
          field_map: {
            access: "access",
            risk_level: "risk_level",
            timeout_ms: "timeout_ms",
          },
          unknown_extensions: {},
        });
      }
    }

    if (json.mcpServers && typeof json.mcpServers === "object") {
      for (const serverName of Object.keys(json.mcpServers as Record<string, unknown>)) {
        tools.push({
          id: `mcp_${serverName}`,
          name: serverName,
          kind: "mcp",
          server_name: serverName,
          description: `MCP Server from ${relJson}`,
          provenance: "code_confirmed",
          unknown_extensions: {},
        });
      }
    }
  }

  // 3. Parse hooks (src/hooks/**, hooks/**, .agent/hooks/**, .claude/hooks/**) & harness probe scripts (harness/**, scripts/*guard*/*hook*)
  const hookDirs = [
    { dirRel: "src/hooks", filter: /\.(ts|js|mjs|py|sh)$/ },
    { dirRel: "hooks", filter: /\.(ts|js|mjs|py|sh)$/ },
    { dirRel: ".agent/hooks", filter: /\.(ts|js|mjs|py|sh)$/ },
    { dirRel: ".claude/hooks", filter: /\.(ts|js|mjs|py|sh)$/ },
    { dirRel: "harness", filter: /\.(ts|js|mjs|py|sh)$/ },
    { dirRel: "scripts", filter: /(guard|hook|verify|hygiene).*\.(ts|js|mjs|py|sh)$/i },
  ];

  for (const { dirRel, filter } of hookDirs) {
    const absDir = path.join(projectRoot, dirRel);
    if (!existsSync(absDir)) continue;
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isFile() || !filter.test(entry.name)) continue;
      const relPath = normalizeRepoPath(path.join(dirRel, entry.name));
      scannedFiles.push(relPath);

      if (/\.(ts|js)$/.test(entry.name)) {
        const raw = readFileSync(path.join(absDir, entry.name), "utf8");
        const fnNames = findExportedFunctionNames(raw, relPath);
        for (const fn of fnNames) {
          const hookId = `hook_${fn}`;
          hooks.push({
            id: hookId,
            event: "pre_tool_use",
            matcher: "*",
            action: fn,
            enabled: true,
            provenance: "code_confirmed",
            unknown_extensions: { source_dir: dirRel },
          });
          bindings.push({
            id: `bind_${hookId}`,
            blueprint_path: `$.harness_policy_matrix.hooks[id=${hookId}]`,
            file_path: relPath,
            governance_zone: "anchored_code",
            anchor: { type: "ast_symbol", symbol: fn, signature_only: false },
            contract_hash: "pending",
            content_hash: "pending",
            tier0_patchable: false,
            unknown_extensions: {},
          });
        }
      } else {
        const probeId = `hook_${entry.name.replace(/\W+/g, "_")}`;
        const isQualityGate =
          dirRel === "harness" || dirRel === ".agent/hooks" || dirRel === "scripts";
        hooks.push({
          id: probeId,
          event: "post_tool_use",
          matcher: isQualityGate ? "quality_gate" : "*",
          action: entry.name,
          enabled: true,
          provenance: "code_confirmed",
          unknown_extensions: { source_dir: dirRel },
        });
        bindings.push({
          id: `bind_${probeId}`,
          blueprint_path: `$.harness_policy_matrix.hooks[id=${probeId}]`,
          file_path: relPath,
          governance_zone: "anchored_code",
          anchor: { type: "file_whole" },
          contract_hash: "pending",
          content_hash: "pending",
          tier0_patchable: false,
          unknown_extensions: {},
        });
      }
    }
  }

  if (scannedFiles.length === 0) {
    notes.push("未发现显式 harness 配置或 hooks/ 目录，请勿将权限与沙箱边界擅自标为 code_confirmed");
  }

  return {
    tools,
    tool_permissions: toolPermissions,
    sandbox_policies: sandboxPolicies,
    hooks,
    budget_and_recovery: budgetAndRecovery,
    declared_guardrail_tiers: declaredGuardrailTiers,
    bindings,
    scanned_files: scannedFiles,
    notes,
  };
}
