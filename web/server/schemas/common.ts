import { z } from "zod";

export const SCHEMA_VERSION = "2.0.0" as const;

export const ProvenanceSchema = z.enum([
  "code_confirmed",
  "user_authored",
  "ai_inferred",
  "insufficient_info",
]);
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const GovernanceZoneSchema = z.enum([
  "managed_declarative",
  "anchored_code",
  "inferred_readonly",
]);
export type GovernanceZone = z.infer<typeof GovernanceZoneSchema>;

export const TargetParadigmSchema = z.enum([
  "skill-harness-native",
  "workflow-subflow",
]);
export type TargetParadigm = z.infer<typeof TargetParadigmSchema>;

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const UnknownExtensionsSchema = z.record(z.string(), z.unknown()).default({});
export type UnknownExtensions = z.infer<typeof UnknownExtensionsSchema>;
