import type { SemanticOp } from "../schemas/changeset.js";

const IDENTITY_KEYS = ["id", "key", "target_id"] as const;

export interface ParsedSegment {
  prop: string;
  filterKey?: string;
  filterValue?: string;
  index?: number;
}

/**
 * Parses paths like:
 *   $.topology.skills[id=skill_research].trigger_condition
 *   $.harness_policy_matrix.budget_and_recovery.max_turns
 *   $.harness_policy_matrix.tool_permissions[subject_id=agent_main,tool_id=tool_shell].access
 */
export function parseBlueprintPath(rawPath: string): ParsedSegment[] {
  const cleaned = rawPath.startsWith("$.")
    ? rawPath.slice(2)
    : rawPath.startsWith("$")
      ? rawPath.slice(1)
      : rawPath;

  if (!cleaned) return [];

  const segments: ParsedSegment[] = [];
  let current = "";
  let inBracket = false;

  for (const ch of cleaned) {
    if (ch === "[") inBracket = true;
    if (ch === "]") inBracket = false;
    if (ch === "." && !inBracket) {
      if (current) segments.push(parseSegment(current));
      current = "";
    } else {
      current += ch;
    }
  }
  if (current) segments.push(parseSegment(current));
  return segments;
}

function parseSegment(token: string): ParsedSegment {
  const match = /^([^\[]+)\[(.+)\]$/.exec(token);
  if (!match) {
    return { prop: token };
  }
  const prop = match[1];
  const inside = match[2].trim();
  if (/^\d+$/.test(inside)) {
    return { prop, index: Number(inside) };
  }
  const eqIdx = inside.indexOf("=");
  if (eqIdx > 0) {
    return {
      prop,
      filterKey: inside.slice(0, eqIdx).trim(),
      filterValue: inside.slice(eqIdx + 1).trim(),
    };
  }
  return { prop };
}

export function getByBlueprintPath(root: unknown, rawPath: string): unknown {
  const segments = parseBlueprintPath(rawPath);
  let cursor: unknown = root;
  for (const seg of segments) {
    if (cursor === null || typeof cursor !== "object") return undefined;
    const obj = cursor as Record<string, unknown>;
    cursor = obj[seg.prop];
    if (seg.index !== undefined) {
      if (!Array.isArray(cursor)) return undefined;
      cursor = cursor[seg.index];
    } else if (seg.filterKey !== undefined && seg.filterValue !== undefined) {
      if (!Array.isArray(cursor)) return undefined;
      cursor = cursor.find((item) => {
        if (item === null || typeof item !== "object") return false;
        return String((item as Record<string, unknown>)[seg.filterKey!]) === seg.filterValue;
      });
    }
  }
  return cursor;
}

function resolveIdentitySelector(item: unknown, fallbackIndex: number): string {
  if (item !== null && typeof item === "object") {
    const rec = item as Record<string, unknown>;
    for (const k of IDENTITY_KEYS) {
      if (typeof rec[k] === "string" && rec[k]) {
        return `[${k}=${rec[k]}]`;
      }
    }
    if (typeof rec.subject_id === "string" && typeof rec.tool_id === "string") {
      return `[id=${rec.subject_id}:${rec.tool_id}]`;
    }
  }
  return `[${fallbackIndex}]`;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

/**
 * Computes deterministic semantic operations between two Blueprint objects,
 * ignoring metadata-only fields like `revision_id` at the root.
 */
export function computeBlueprintSemanticOps(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): SemanticOp[] {
  const ops: SemanticOp[] = [];
  diffValues("$", before, after, ops, true);
  return ops;
}

function diffValues(
  path: string,
  before: unknown,
  after: unknown,
  ops: SemanticOp[],
  isRoot = false,
): void {
  if (Object.is(before, after)) return;

  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of Array.from(keys).sort()) {
      if (isRoot && key === "revision_id") continue;
      const nextPath = `${path}.${key}`;
      const hasBefore = key in before;
      const hasAfter = key in after;
      if (!hasBefore && hasAfter) {
        ops.push({
          op: "add",
          target_path: nextPath,
          value: after[key],
          summary: `Added ${nextPath}`,
        });
      } else if (hasBefore && !hasAfter) {
        ops.push({
          op: "remove",
          target_path: nextPath,
          before: before[key],
          summary: `Removed ${nextPath}`,
        });
      } else {
        diffValues(nextPath, before[key], after[key], ops, false);
      }
    }
    return;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    const beforeHasIds = before.every((x) => isPlainObject(x) && hasIdentityKey(x));
    const afterHasIds = after.every((x) => isPlainObject(x) && hasIdentityKey(x));

    if (beforeHasIds && afterHasIds && (before.length > 0 || after.length > 0)) {
      const beforeMap = new Map<string, Record<string, unknown>>();
      const afterMap = new Map<string, Record<string, unknown>>();
      before.forEach((item, idx) =>
        beforeMap.set(resolveIdentitySelector(item, idx), item as Record<string, unknown>),
      );
      after.forEach((item, idx) =>
        afterMap.set(resolveIdentitySelector(item, idx), item as Record<string, unknown>),
      );

      for (const [sel, item] of afterMap) {
        if (!beforeMap.has(sel)) {
          ops.push({
            op: "add",
            target_path: `${path}${sel}`,
            value: item,
            summary: `Added ${path}${sel}`,
          });
        }
      }
      for (const [sel, item] of beforeMap) {
        if (!afterMap.has(sel)) {
          ops.push({
            op: "remove",
            target_path: `${path}${sel}`,
            before: item,
            summary: `Removed ${path}${sel}`,
          });
        }
      }
      for (const [sel, beforeItem] of beforeMap) {
        const afterItem = afterMap.get(sel);
        if (afterItem) {
          diffValues(`${path}${sel}`, beforeItem, afterItem, ops, false);
        }
      }
      return;
    }

    if (JSON.stringify(before) !== JSON.stringify(after)) {
      ops.push({
        op: "replace",
        target_path: path,
        before,
        after,
        summary: `Updated list ${path}`,
      });
    }
    return;
  }

  ops.push({
    op: "replace",
    target_path: path,
    before,
    after,
    summary: `Updated ${path}`,
  });
}

function hasIdentityKey(rec: Record<string, unknown>): boolean {
  for (const k of IDENTITY_KEYS) {
    if (typeof rec[k] === "string" && rec[k]) return true;
  }
  return typeof rec.subject_id === "string" && typeof rec.tool_id === "string";
}

/**
 * Checks whether a blueprint path (e.g. `$.topology.skills[id=skill_research].trigger_condition`)
 * belongs to or overlaps with a binding's `blueprint_path` (e.g. `$.topology.skills[id=skill_research]`).
 */
export function pathsOverlap(opPath: string, bindingPath: string): boolean {
  if (opPath === bindingPath) return true;
  if (opPath.startsWith(`${bindingPath}.`) || opPath.startsWith(`${bindingPath}[`)) {
    return true;
  }
  if (bindingPath.startsWith(`${opPath}.`) || bindingPath.startsWith(`${opPath}[`)) {
    return true;
  }
  return false;
}
