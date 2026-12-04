import { z } from "zod";
import { SCHEMA_VERSION, UnknownExtensionsSchema } from "./common.js";

export const LayoutNodeStateSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    collapsed: z.boolean().default(false),
    group: z.string().optional(),
  })
  .passthrough();

export const LayoutSchema = z
  .object({
    schema_version: z.string().default(SCHEMA_VERSION),
    active_perspective: z.enum(["topology", "state_context", "harness_policy"]).default("topology"),
    nodes: z.record(z.string(), LayoutNodeStateSchema).default({}),
    viewport: z
      .object({
        x: z.number(),
        y: z.number(),
        zoom: z.number(),
      })
      .optional(),
    unknown_extensions: UnknownExtensionsSchema,
  })
  .passthrough();

export type Layout = z.infer<typeof LayoutSchema>;
