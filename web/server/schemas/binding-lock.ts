import { z } from "zod";
import { GovernanceZoneSchema, SCHEMA_VERSION, UnknownExtensionsSchema } from "./common.js";

export const AnchorSpecSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("markdown_frontmatter_and_body"),
    keys: z.array(z.string()).default(["name", "description"]),
    include_body: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("json_pointer"),
    pointer: z.string().min(1),
  }),
  z.object({
    type: z.literal("yaml_path"),
    path: z.array(z.string()).min(1),
  }),
  z.object({
    type: z.literal("ast_symbol"),
    symbol: z.string().min(1),
    signature_only: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("file_whole"),
  }),
  z.object({
    type: z.literal("unanchored_inferred"),
    note: z.string().optional(),
  }),
]);

export type AnchorSpec = z.infer<typeof AnchorSpecSchema>;

export const BindingEntrySchema = z
  .object({
    id: z.string().min(1),
    blueprint_path: z.string().min(1),
    file_path: z.string().min(1),
    governance_zone: GovernanceZoneSchema,
    anchor: AnchorSpecSchema,
    contract_hash: z.string().min(1),
    content_hash: z.string().min(1),
    tier0_patchable: z.boolean().default(false),
    editable_keys: z.array(z.string()).optional(),
    field_map: z.record(z.string(), z.string()).optional(),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type BindingEntry = z.infer<typeof BindingEntrySchema>;

export const BindingLockSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    revision_id: z.string().min(1),
    bindings: z.array(BindingEntrySchema).default([]),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type BindingLock = z.infer<typeof BindingLockSchema>;
