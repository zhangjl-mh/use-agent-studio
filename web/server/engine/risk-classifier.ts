import type { BindingEntry, BindingLock } from "../schemas/binding-lock.js";
import type { AllowedScope, RiskTier, SemanticOp } from "../schemas/changeset.js";
import { normalizeRepoPath } from "./binding-engine.js";
import { parseBlueprintPath, pathsOverlap } from "./json-path.js";

export interface RiskClassificationResult {
  riskTier: RiskTier;
  riskReasons: string[];
  allowedScope: AllowedScope;
  matchedBindings: BindingEntry[];
  tier0Candidates: Array<{
    op: SemanticOp;
    binding: BindingEntry;
    leafKey: string;
  }>;
}

const HIGH_RISK_PATH_PREFIXES = [
  "$.harness_policy_matrix.sandbox_policies",
  "$.harness_policy_matrix.tool_permissions",
  "$.harness_policy_matrix.hooks",
  "$.harness_policy_matrix.budget_and_recovery.fallback_behavior",
  "$.harness_policy_matrix.budget_and_recovery.checkpoint_strategy",
];

function isTier2SecurityRelaxation(op: SemanticOp): string | null {
  const target = op.target_path;

  if (target.startsWith("$.harness_policy_matrix.sandbox_policies")) {
    if (op.op === "remove") {
      return `Removing sandbox policy (${target}) widens execution boundaries`;
    }
    if (target.endsWith(".network_mode") && op.after === "unrestricted") {
      return `Relaxing sandbox network_mode to "unrestricted" (${target})`;
    }
    if (target.endsWith(".network_mode") && op.before === "disabled" && op.after === "restricted_allowlist") {
      return `Enabling sandbox network access (${target})`;
    }
    if (target.includes(".fs_write_roots") || target.includes(".allowed_domains") || target.includes(".env_passthrough")) {
      return `Modifying sandbox write/network/env allowlist (${target})`;
    }
  }

  if (target.startsWith("$.harness_policy_matrix.tool_permissions")) {
    if (target.endsWith(".access")) {
      const rank: Record<string, number> = { deny: 0, allow_with_approval: 1, allow: 2 };
      const beforeRank = rank[String(op.before)] ?? 1;
      const afterRank = rank[String(op.after)] ?? 1;
      if (afterRank > beforeRank) {
        return `Escalating tool permission from "${String(op.before)}" to "${String(op.after)}" (${target})`;
      }
    }
    if (op.op === "add") {
      const val = op.value as Record<string, unknown> | undefined;
      if (val && val.access === "allow") {
        return `Granting direct "allow" tool permission (${target})`;
      }
    }
  }

  if (target.startsWith("$.harness_policy_matrix.hooks")) {
    if (op.op === "remove") {
      return `Removing lifecycle hook (${target})`;
    }
    if (target.endsWith(".enabled") && op.after === false) {
      return `Disabling lifecycle hook (${target})`;
    }
  }

  if (target === "$.harness_policy_matrix.budget_and_recovery.checkpoint_strategy" && op.after === "none") {
    return `Disabling recovery checkpoint strategy (${target})`;
  }

  if (HIGH_RISK_PATH_PREFIXES.some((prefix) => target.startsWith(prefix)) && op.op === "remove") {
    return `Removing harness safeguard (${target})`;
  }

  return null;
}

export function extractLeafKey(opPath: string, bindingPath: string): string | null {
  if (opPath === bindingPath) return null;
  if (!opPath.startsWith(`${bindingPath}.`)) return null;
  const remainder = opPath.slice(bindingPath.length + 1);
  if (!remainder || remainder.includes("[")) return null;
  const segments = parseBlueprintPath(remainder);
  if (segments.length !== 1) return null;
  return segments[0].prop;
}

export function classifyRiskAndResolveScope(
  ops: SemanticOp[],
  lock: BindingLock,
  additionalAllowedFiles: string[] = [],
): RiskClassificationResult {
  const riskReasons: string[] = [];
  const matchedBindingsMap = new Map<string, BindingEntry>();
  const tier0Candidates: Array<{ op: SemanticOp; binding: BindingEntry; leafKey: string }> = [];

  let hasTier2 = false;
  let allTier0Eligible = ops.length > 0;

  for (const op of ops) {
    const tier2Reason = isTier2SecurityRelaxation(op);
    if (tier2Reason) {
      hasTier2 = true;
      riskReasons.push(tier2Reason);
    }

    const matchingBindings = lock.bindings.filter((b) => pathsOverlap(op.target_path, b.blueprint_path));
    for (const b of matchingBindings) {
      matchedBindingsMap.set(b.id, b);
    }

    if (op.op !== "replace") {
      allTier0Eligible = false;
      riskReasons.push(`Structural ${op.op} operation (${op.target_path}) requires Worktree realization`);
      continue;
    }

    const declarativeMatch = matchingBindings.find(
      (b) => b.governance_zone === "managed_declarative" && b.tier0_patchable,
    );
    if (!declarativeMatch) {
      allTier0Eligible = false;
      if (matchingBindings.length === 0) {
        riskReasons.push(`Unbound operation (${op.target_path}) requires Host AI Worktree realization`);
      } else {
        riskReasons.push(`Operation on non-Tier0 zone (${op.target_path}) requires Worktree realization`);
      }
      continue;
    }

    const leafKey = extractLeafKey(op.target_path, declarativeMatch.blueprint_path);
    if (!leafKey) {
      allTier0Eligible = false;
      riskReasons.push(`Nested/object replacement (${op.target_path}) cannot use Tier 0 fast path`);
      continue;
    }

    const mappedKey = declarativeMatch.field_map?.[leafKey] ?? leafKey;
    if (declarativeMatch.editable_keys && !declarativeMatch.editable_keys.includes(mappedKey)) {
      allTier0Eligible = false;
      riskReasons.push(`Key "${mappedKey}" is outside Tier 0 editable_keys allowlist`);
      continue;
    }

    tier0Candidates.push({ op, binding: declarativeMatch, leafKey: mappedKey });
  }

  let riskTier: RiskTier = "tier_1";
  if (hasTier2) {
    riskTier = "tier_2";
  } else if (allTier0Eligible) {
    riskTier = "tier_0";
    if (riskReasons.length === 0) {
      riskReasons.push("All changes target Tier 0 patchable declarative parameters without privilege escalation");
    }
  } else if (riskReasons.length === 0) {
    riskReasons.push("Standard blueprint/code modification routed through isolated Worktree");
  }

  const matchedBindings = Array.from(matchedBindingsMap.values());
  const filesSet = new Set<string>();
  const anchorsSet = new Set<string>();
  const bindingIds: string[] = [];

  for (const b of matchedBindings) {
    if (b.governance_zone !== "inferred_readonly") {
      filesSet.add(normalizeRepoPath(b.file_path));
      bindingIds.push(b.id);
      if (b.anchor.type === "ast_symbol") {
        anchorsSet.add(`symbol:${b.anchor.symbol}`);
      } else if (b.anchor.type === "json_pointer") {
        anchorsSet.add(`json:${b.anchor.pointer}`);
      } else if (b.anchor.type === "yaml_path") {
        anchorsSet.add(`yaml:${b.anchor.path.join(".")}`);
      } else if (b.anchor.type === "markdown_frontmatter_and_body") {
        anchorsSet.add(`frontmatter:${b.anchor.keys.join(",")}`);
      }
    }
  }

  for (const extraFile of additionalAllowedFiles) {
    const normalized = normalizeRepoPath(extraFile);
    if (normalized) filesSet.add(normalized);
  }

  return {
    riskTier,
    riskReasons,
    allowedScope: {
      files: Array.from(filesSet).sort(),
      anchors: Array.from(anchorsSet).sort(),
      binding_ids: bindingIds.sort(),
    },
    matchedBindings,
    tier0Candidates,
  };
}
