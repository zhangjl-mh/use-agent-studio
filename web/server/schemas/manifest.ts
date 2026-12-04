import { z } from "zod";
import { SCHEMA_VERSION, TargetParadigmSchema, UnknownExtensionsSchema } from "./common.js";

export const ExtensionCapabilitySchema = z.enum([
  "can_parse",
  "can_surgical_edit",
  "supports_tier0_patch",
  "supports_trace_match",
  "supports_runtime_intercept",
]);

export const ExtensionManifestSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["node", "importer", "exporter", "runtime", "inspector", "policy_eval"]),
    version: z.string().min(1),
    compatible_schema_range: z.string().default("^2.0.0"),
    capabilities: z.array(ExtensionCapabilitySchema).default([]),
    permissions: z.array(z.string()).default([]),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const RunEnvelopeSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    run_id: z.string().min(1),
    revision_id: z.string().min(1),
    status: z.enum(["queued", "running", "waiting_approval", "succeeded", "failed", "cancelled"]),
    started_at: z.string(),
    finished_at: z.string().optional(),
    match_strategy: z.enum(["standard_event_id", "name_heuristic"]).default("standard_event_id"),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export const ManifestSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    project_name: z.string().min(1),
    source_project_root: z.string().optional(),
    target_paradigm: TargetParadigmSchema.default("skill-harness-native"),
    committed_revision: z.string().nullable().default(null),
    has_pending_draft: z.boolean().default(false),
    static_check_command: z.string().optional(),
    test_command: z.string().optional(),
    future: z
      .object({
        runs_contract_version: z.string().default("2.0.0-reserved"),
        extensions_contract_version: z.string().default("2.0.0-reserved"),
      })
      .default({}),
    registered_extensions: z.array(ExtensionManifestSchema).default([]),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type Manifest = z.infer<typeof ManifestSchema>;
export type ExtensionManifest = z.infer<typeof ExtensionManifestSchema>;
export type RunEnvelope = z.infer<typeof RunEnvelopeSchema>;
