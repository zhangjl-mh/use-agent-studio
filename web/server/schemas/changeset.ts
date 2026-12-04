import { z } from "zod";
import { SCHEMA_VERSION, UnknownExtensionsSchema } from "./common.js";

export const RiskTierSchema = z.enum(["tier_0", "tier_1", "tier_2"]);
export type RiskTier = z.infer<typeof RiskTierSchema>;

export const ChangeSetStatusSchema = z.enum([
  "draft",
  "ready_for_agent",
  "realizing_in_worktree",
  "verifying",
  "scope_violated",
  "verification_failed",
  "ready_to_merge",
  "committed",
  "rejected",
  "rolled_back",
]);
export type ChangeSetStatus = z.infer<typeof ChangeSetStatusSchema>;

export const SemanticOpSchema = z
  .object({
    op: z.enum(["add", "replace", "remove"]),
    target_path: z.string().min(1),
    before: z.unknown().optional(),
    after: z.unknown().optional(),
    value: z.unknown().optional(),
    summary: z.string().optional(),
  })
  .passthrough();
export type SemanticOp = z.infer<typeof SemanticOpSchema>;

export const AllowedScopeSchema = z.object({
  files: z.array(z.string()).default([]),
  anchors: z.array(z.string()).default([]),
  binding_ids: z.array(z.string()).default([]),
});
export type AllowedScope = z.infer<typeof AllowedScopeSchema>;

export const VerificationGateResultSchema = z.object({
  gate: z.enum(["anti_tamper", "incremental_align", "static_schema", "unit_tests"]),
  passed: z.boolean(),
  details: z.string(),
  items: z.array(z.string()).default([]),
});
export type VerificationGateResult = z.infer<typeof VerificationGateResultSchema>;

export const VerificationReportSchema = z.object({
  verified_at: z.string(),
  passed: z.boolean(),
  gates: z.array(VerificationGateResultSchema),
  updated_bindings_count: z.number().int().nonnegative().default(0),
});
export type VerificationReport = z.infer<typeof VerificationReportSchema>;

export const ChangeSetSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    changeset_id: z.string().min(1),
    base_revision: z.string().min(1),
    status: ChangeSetStatusSchema.default("draft"),
    risk_tier: RiskTierSchema.default("tier_1"),
    risk_reasons: z.array(z.string()).default([]),
    tier2_confirmed: z
      .object({
        confirmed: z.boolean(),
        reason: z.string(),
        confirmed_at: z.string(),
      })
      .optional(),
    stage1_design_intent: z.object({
      initiator: z.enum(["user_ui", "cli", "drift_sync"]).default("user_ui"),
      created_at: z.string(),
      updated_at: z.string(),
      semantic_ops: z.array(SemanticOpSchema).default([]),
      allowed_scope: AllowedScopeSchema,
      forbidden_policy: z
        .string()
        .default("STRICT_WHITELIST_ONLY: 严禁修改 allowed_scope.files 之外的任何文件"),
    }),
    stage2_code_realization: z.object({
      worktree_path: z.string().optional(),
      worktree_branch: z.string().optional(),
      actual_touched_files: z.array(z.string()).default([]),
      out_of_scope_violations: z.array(z.string()).default([]),
      code_diff_summary: z.string().optional(),
      code_diff_patch: z.string().optional(),
      verification_report: VerificationReportSchema.nullable().default(null),
      consecutive_failures: z.number().int().nonnegative().default(0),
      circuit_breaker_tripped: z.boolean().default(false),
      circuit_breaker_reason: z.string().optional(),
      merged_revision: z.string().optional(),
    }),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type ChangeSet = z.infer<typeof ChangeSetSchema>;
