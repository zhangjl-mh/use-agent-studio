import { z } from "zod";
import {
  ProvenanceSchema,
  RiskLevelSchema,
  SCHEMA_VERSION,
  TargetParadigmSchema,
  UnknownExtensionsSchema,
} from "./common.js";

export const AgentNodeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(["autonomous_loop", "subagent", "router", "worker"]).default("autonomous_loop"),
    model_profile: z.string().default("default"),
    system_prompt_summary: z.string().optional(),
    skill_refs: z.array(z.string()).default([]),
    tool_refs: z.array(z.string()).default([]),
    subagent_refs: z.array(z.string()).default([]),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const SkillNodeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(""),
    trigger_mode: z.enum(["progressive_disclosure", "always_loaded", "manual_command"]).default("progressive_disclosure"),
    trigger_condition: z.string().default(""),
    allowed_tools: z.array(z.string()).default([]),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const ToolNodeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(["builtin", "mcp", "local_script", "external_api"]).default("builtin"),
    server_name: z.string().optional(),
    description: z.string().default(""),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const SubflowStepSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(["agent_call", "tool_call", "check", "approval", "transform"]).default("agent_call"),
    target_ref: z.string().optional(),
    on_failure: z.enum(["retry", "abort", "fallback", "escalate"]).default("abort"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const SubflowSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().default(""),
    kind: z.enum(["sequential", "sequential_with_retry", "parallel", "conditional", "loop"]).default("sequential"),
    steps: z.array(z.union([z.string(), SubflowStepSchema])).default([]),
    max_retries: z.number().int().min(0).default(0),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const EdgeSchema = z
  .object({
    id: z.string().min(1),
    source: z.string().min(1),
    target: z.string().min(1),
    kind: z.enum(["handoff", "tool_invoke", "skill_load", "conditional", "fallback"]).default("handoff"),
    condition: z.string().optional(),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const SharedStateFieldSchema = z
  .object({
    key: z.string().min(1),
    type: z.string().default("unknown"),
    writers: z.array(z.string()).default([]),
    readers: z.array(z.string()).default([]),
    description: z.string().optional(),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const ContextBoundarySchema = z
  .object({
    target_id: z.string().min(1),
    inherits_parent_history: z.boolean().default(false),
    visible_skills: z.array(z.string()).default([]),
    injected_artifacts: z.array(z.string()).default([]),
    compaction_policy: z
      .object({
        enabled: z.boolean().default(true),
        threshold_ratio: z.number().min(0).max(1).default(0.75),
      })
      .passthrough()
      .optional(),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const GuardrailTierSchema = z.enum(["auto_allow", "hitl_confirm", "hard_block"]);
export type GuardrailTier = z.infer<typeof GuardrailTierSchema>;

export const ToolPermissionSchema = z
  .object({
    id: z.string().optional(),
    subject_id: z.string().min(1),
    tool_id: z.string().min(1),
    access: z.enum(["allow", "allow_with_approval", "deny"]).default("allow_with_approval"),
    guardrail_tier: GuardrailTierSchema.optional(),
    risk_level: RiskLevelSchema.default("medium"),
    timeout_ms: z.number().int().positive().default(30000),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const SandboxPolicySchema = z
  .object({
    id: z.string().min(1),
    subject_id: z.string().min(1),
    fs_write_roots: z.array(z.string()).default([]),
    fs_read_roots: z.array(z.string()).default([]),
    network_mode: z.enum(["disabled", "restricted_allowlist", "unrestricted"]).default("disabled"),
    allowed_domains: z.array(z.string()).default([]),
    env_passthrough: z.array(z.string()).default([]),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const HookRuleSchema = z
  .object({
    id: z.string().min(1),
    event: z.enum([
      "pre_tool_use",
      "post_tool_use",
      "on_error",
      "on_compaction",
      "session_start",
      "session_end",
    ]),
    matcher: z.string().default("*"),
    action: z.string().min(1),
    enabled: z.boolean().default(true),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const BudgetAndRecoverySchema = z
  .object({
    max_turns: z.number().int().positive().default(25),
    max_cost_usd: z.number().nonnegative().optional(),
    max_retries: z.number().int().min(0).default(2),
    circuit_breaker_max_failures: z.number().int().min(1).optional(),
    checkpoint_strategy: z.enum(["none", "per_turn", "per_subflow_end", "per_tool_mutation"]).default("per_subflow_end"),
    fallback_behavior: z.enum(["halt_and_report", "degrade", "escalate_human"]).default("halt_and_report"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const InstructionSpecEntrySchema = z
  .object({
    id: z.string().min(1),
    file_path: z.string().min(1),
    layer_kind: z.enum(["root_entry", "directory_rule", "skill_spec", "extended_doc", "state_checkpoint"]),
    line_count: z.number().int().nonnegative().default(0),
    recommended_max_lines: z.number().int().positive().default(150),
    within_line_budget: z.boolean().default(true),
    has_mandatory_commands: z.boolean().default(false),
    has_must_never_pairs: z.boolean().default(false),
    points_instead_of_copying: z.boolean().default(true),
    provenance: ProvenanceSchema.default("code_confirmed"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const HarnessLayersInventorySchema = z
  .object({
    entry_specs: z.array(z.string()).default([]),
    rules: z.array(z.string()).default([]),
    skills: z.array(z.string()).default([]),
    hooks: z.array(z.string()).default([]),
    evals: z.array(z.string()).default([]),
    extended_docs: z.array(z.string()).default([]),
    state_files: z.array(z.string()).default([]),
  })
  .passthrough();

export const ConformityDimensionSchema = z.enum([
  "docs_spec",
  "deterministic_enforcement",
  "completion_criteria",
  "long_task_management",
  "evolution_mechanism",
]);

export const ConformityRubricItemSchema = z
  .object({
    dimension: ConformityDimensionSchema,
    label: z.string().min(1),
    status: z.enum(["qualified", "partial", "unqualified"]),
    evidence: z.array(z.string()).default([]),
    anti_patterns: z.array(z.string()).default([]),
    recommendation: z.string().default(""),
  })
  .passthrough();

export const GuardrailTierPolicySchema = z
  .object({
    auto_allow: z.array(z.string()).default([]),
    hitl_confirm: z.array(z.string()).default([]),
    hard_block: z.array(z.string()).default([]),
  })
  .passthrough();

export const HarnessEngineeringAuditSchema = z
  .object({
    overall_score: z.number().min(0).max(100).default(0),
    qualified_count: z.number().int().min(0).max(5).default(0),
    layers_inventory: HarnessLayersInventorySchema.default({}),
    instruction_specs: z.array(InstructionSpecEntrySchema).default([]),
    guardrail_tiers: GuardrailTierPolicySchema.default({}),
    conformity_rubric: z.array(ConformityRubricItemSchema).default([]),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const BlueprintSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    revision_id: z.string().min(1),
    target_paradigm: TargetParadigmSchema.default("skill-harness-native"),
    topology: z
      .object({
        agents: z.array(AgentNodeSchema).default([]),
        skills: z.array(SkillNodeSchema).default([]),
        tools: z.array(ToolNodeSchema).default([]),
        subflows: z.array(SubflowSchema).default([]),
        edges: z.array(EdgeSchema).default([]),
      })
      .passthrough(),
    state_context_contract: z
      .object({
        shared_state_fields: z.array(SharedStateFieldSchema).default([]),
        context_boundaries: z.array(ContextBoundarySchema).default([]),
      })
      .passthrough(),
    harness_policy_matrix: z
      .object({
        tool_permissions: z.array(ToolPermissionSchema).default([]),
        sandbox_policies: z.array(SandboxPolicySchema).default([]),
        hooks: z.array(HookRuleSchema).default([]),
        budget_and_recovery: BudgetAndRecoverySchema.default({}),
      })
      .passthrough(),
    harness_engineering: HarnessEngineeringAuditSchema.optional(),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type Blueprint = z.infer<typeof BlueprintSchema>;
export type AgentNode = z.infer<typeof AgentNodeSchema>;
export type SkillNode = z.infer<typeof SkillNodeSchema>;
export type ToolNode = z.infer<typeof ToolNodeSchema>;
export type HookRule = z.infer<typeof HookRuleSchema>;
export type ToolPermission = z.infer<typeof ToolPermissionSchema>;
export type SandboxPolicy = z.infer<typeof SandboxPolicySchema>;
export type ContextBoundary = z.infer<typeof ContextBoundarySchema>;
export type InstructionSpecEntry = z.infer<typeof InstructionSpecEntrySchema>;
export type HarnessLayersInventory = z.infer<typeof HarnessLayersInventorySchema>;
export type ConformityRubricItem = z.infer<typeof ConformityRubricItemSchema>;
export type HarnessEngineeringAudit = z.infer<typeof HarnessEngineeringAuditSchema>;
