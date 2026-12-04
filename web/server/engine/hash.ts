import { createHash } from "node:crypto";

/**
 * Recursively canonicalize a JSON-serializable value by sorting object keys
 * so deterministic SHA-256 hashes remain stable across key reorderings.
 */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      if (item !== undefined) {
        sorted[key] = canonicalize(item);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonString(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function sha256Text(input: string): string {
  const normalized = input.replace(/\r\n/g, "\n");
  const digest = createHash("sha256").update(normalized, "utf8").digest("hex");
  return `sha256:${digest}`;
}

export function sha256Json(value: unknown): string {
  return sha256Text(canonicalJsonString(value));
}
