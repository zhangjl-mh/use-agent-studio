import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import YAML from "yaml";
import type { AnchorSpec, BindingEntry, BindingLock } from "../schemas/binding-lock.js";
import { sha256Json, sha256Text } from "./hash.js";

export type DriftStatus =
  | "in_sync"
  | "inferred_skipped"
  | "impl_modified_only"
  | "drifted_contract"
  | "drifted_missing";

export interface BindingCheckItem {
  binding_id: string;
  blueprint_path: string;
  file_path: string;
  governance_zone: BindingEntry["governance_zone"];
  status: DriftStatus;
  details: string;
  extracted_value?: unknown;
  current_contract_hash?: string;
  current_content_hash?: string;
}

export interface DriftReport {
  checked_at: string;
  has_drift: boolean;
  drifted_count: number;
  impl_modified_count: number;
  items: BindingCheckItem[];
}

export function normalizeRepoPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function splitMarkdownFrontmatter(markdown: string): {
  hasFrontmatter: boolean;
  frontmatterRaw: string;
  frontmatter: Record<string, unknown>;
  body: string;
  eol: string;
} {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const normalized = markdown.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    return {
      hasFrontmatter: false,
      frontmatterRaw: "",
      frontmatter: {},
      body: normalized,
      eol,
    };
  }
  const parsed = YAML.parse(match[1]);
  return {
    hasFrontmatter: true,
    frontmatterRaw: match[1],
    frontmatter: parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {},
    body: match[2],
    eol,
  };
}

export function getJsonPointer(obj: unknown, pointer: string): { found: boolean; value: unknown } {
  if (pointer === "" || pointer === "/") return { found: true, value: obj };
  const parts = pointer
    .replace(/^\//, "")
    .split("/")
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  let cursor: unknown = obj;
  for (const part of parts) {
    if (cursor === null || typeof cursor !== "object") {
      return { found: false, value: undefined };
    }
    if (Array.isArray(cursor)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return { found: false, value: undefined };
      }
      cursor = cursor[idx];
    } else {
      const rec = cursor as Record<string, unknown>;
      if (!(part in rec)) return { found: false, value: undefined };
      cursor = rec[part];
    }
  }
  return { found: true, value: cursor };
}

export function setJsonPointer(obj: unknown, pointer: string, newValue: unknown): unknown {
  if (pointer === "" || pointer === "/") return newValue;
  const parts = pointer
    .replace(/^\//, "")
    .split("/")
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  const root = structuredClone(obj ?? {});
  let cursor: Record<string, unknown> | unknown[] = root as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (Array.isArray(cursor)) {
      const idx = Number(part);
      if (cursor[idx] === null || typeof cursor[idx] !== "object") cursor[idx] = {};
      cursor = cursor[idx] as Record<string, unknown>;
    } else {
      if (cursor[part] === null || typeof cursor[part] !== "object") cursor[part] = {};
      cursor = cursor[part] as Record<string, unknown>;
    }
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(cursor)) {
    cursor[Number(last)] = newValue;
  } else {
    cursor[last] = newValue;
  }
  return root;
}

export function getYamlPath(doc: YAML.Document, pathSegments: string[]): { found: boolean; value: unknown } {
  let cursor: unknown = doc.toJS();
  for (const seg of pathSegments) {
    if (cursor === null || typeof cursor !== "object") {
      return { found: false, value: undefined };
    }
    const rec = cursor as Record<string, unknown>;
    if (!(seg in rec)) return { found: false, value: undefined };
    cursor = rec[seg];
  }
  return { found: true, value: cursor };
}

interface AstSymbolMatch {
  found: boolean;
  signatureText: string;
  fullText: string;
}

/**
 * Resolves a top-level or exported TypeScript/JavaScript symbol using the TypeScript compiler AST.
 * Separates signature/contract surface from full symbol body so body-only refactors don't trigger contract drift.
 */
export function extractTsAstSymbol(sourceText: string, filePath: string, symbolName: string): AstSymbolMatch {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);

  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === symbolName) {
      const fullText = stmt.getText(sourceFile);
      const bodyStart = stmt.body ? stmt.body.getStart(sourceFile) - stmt.getStart(sourceFile) : fullText.length;
      const signatureText = fullText.slice(0, bodyStart).trim();
      return { found: true, signatureText, fullText };
    }

    if (ts.isClassDeclaration(stmt) && stmt.name?.text === symbolName) {
      const fullText = stmt.getText(sourceFile);
      const membersSummary = stmt.members
        .map((m) => {
          const txt = m.getText(sourceFile);
          const brace = txt.indexOf("{");
          return (brace >= 0 ? txt.slice(0, brace) : txt).trim();
        })
        .join("; ");
      const signatureText = `class ${symbolName} { ${membersSummary} }`;
      return { found: true, signatureText, fullText };
    }

    if ((ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) && stmt.name.text === symbolName) {
      const fullText = stmt.getText(sourceFile);
      return { found: true, signatureText: fullText, fullText };
    }

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === symbolName) {
          const fullText = stmt.getText(sourceFile);
          if (decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) {
            const fn = decl.initializer;
            const bodyStart = fn.body.getStart(sourceFile) - stmt.getStart(sourceFile);
            const signatureText = fullText.slice(0, bodyStart).trim();
            return { found: true, signatureText, fullText };
          }
          return { found: true, signatureText: fullText, fullText };
        }
      }
    }
  }

  return { found: false, signatureText: "", fullText: "" };
}

export interface EvaluatedBinding {
  found: boolean;
  contractHash: string;
  contentHash: string;
  extractedValue?: unknown;
  reason?: string;
}

export function evaluateBindingAgainstDisk(projectRoot: string, binding: BindingEntry): EvaluatedBinding {
  if (binding.governance_zone === "inferred_readonly" || binding.anchor.type === "unanchored_inferred") {
    return {
      found: true,
      contractHash: binding.contract_hash,
      contentHash: binding.content_hash,
    };
  }

  const absPath = path.resolve(projectRoot, binding.file_path);
  if (!existsSync(absPath)) {
    return {
      found: false,
      contractHash: "",
      contentHash: "",
      reason: `Bound file does not exist: ${binding.file_path}`,
    };
  }

  const raw = readFileSync(absPath, "utf8");
  return evaluateAnchorOnContent(raw, binding.file_path, binding.anchor);
}

export function evaluateAnchorOnContent(raw: string, filePath: string, anchor: AnchorSpec): EvaluatedBinding {
  switch (anchor.type) {
    case "markdown_frontmatter_and_body": {
      const parsed = splitMarkdownFrontmatter(raw);
      if (!parsed.hasFrontmatter) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `Markdown frontmatter missing in ${filePath}`,
        };
      }
      const selected: Record<string, unknown> = {};
      for (const key of anchor.keys) {
        if (key in parsed.frontmatter) {
          selected[key] = parsed.frontmatter[key];
        }
      }
      const contractHash = sha256Json(selected);
      const contentHash = anchor.include_body
        ? sha256Text(`${JSON.stringify(selected)}\n---\n${parsed.body}`)
        : sha256Json(parsed.frontmatter);
      return {
        found: true,
        contractHash,
        contentHash,
        extractedValue: anchor.include_body ? { frontmatter: selected, body: parsed.body } : selected,
      };
    }

    case "json_pointer": {
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch (err) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `Invalid JSON in ${filePath}: ${(err as Error).message}`,
        };
      }
      const hit = getJsonPointer(json, anchor.pointer);
      if (!hit.found) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `JSON pointer "${anchor.pointer}" not found in ${filePath}`,
        };
      }
      const hash = sha256Json(hit.value);
      return {
        found: true,
        contractHash: hash,
        contentHash: hash,
        extractedValue: hit.value,
      };
    }

    case "yaml_path": {
      let doc: YAML.Document;
      try {
        doc = YAML.parseDocument(raw);
      } catch (err) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `Invalid YAML in ${filePath}: ${(err as Error).message}`,
        };
      }
      const hit = getYamlPath(doc, anchor.path);
      if (!hit.found) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `YAML path "${anchor.path.join(".")}" not found in ${filePath}`,
        };
      }
      const yamlHash = sha256Json(hit.value);
      return {
        found: true,
        contractHash: yamlHash,
        contentHash: yamlHash,
        extractedValue: hit.value,
      };
    }

    case "ast_symbol": {
      const match = extractTsAstSymbol(raw, filePath, anchor.symbol);
      if (!match.found) {
        return {
          found: false,
          contractHash: "",
          contentHash: "",
          reason: `AST symbol "${anchor.symbol}" not found in ${filePath}`,
        };
      }
      return {
        found: true,
        contractHash: sha256Text(anchor.signature_only ? match.signatureText : match.fullText),
        contentHash: sha256Text(match.fullText),
        extractedValue: match.signatureText,
      };
    }

    case "file_whole": {
      const hash = sha256Text(raw);
      return {
        found: true,
        contractHash: hash,
        contentHash: hash,
      };
    }

    case "unanchored_inferred": {
      return {
        found: true,
        contractHash: sha256Text("unanchored"),
        contentHash: sha256Text("unanchored"),
      };
    }
  }
}

export function refreshBindingLockHashes(
  projectRoot: string,
  lock: BindingLock,
  onlyBindingIds?: Set<string>,
): { updatedLock: BindingLock; updatedCount: number; errors: string[] } {
  let updatedCount = 0;
  const errors: string[] = [];

  const updatedBindings = lock.bindings.map((binding) => {
    if (onlyBindingIds && !onlyBindingIds.has(binding.id)) {
      return binding;
    }
    if (binding.governance_zone === "inferred_readonly") {
      return binding;
    }
    const evaluated = evaluateBindingAgainstDisk(projectRoot, binding);
    if (!evaluated.found) {
      errors.push(evaluated.reason ?? `Missing anchor for ${binding.id}`);
      return binding;
    }
    updatedCount++;
    return {
      ...binding,
      file_path: normalizeRepoPath(binding.file_path),
      contract_hash: evaluated.contractHash,
      content_hash: evaluated.contentHash,
    };
  });

  return {
    updatedLock: {
      ...lock,
      bindings: updatedBindings,
    },
    updatedCount,
    errors,
  };
}

export function checkOnDemandDrift(
  projectRoot: string,
  lock: BindingLock,
  onlyBindingIds?: Set<string>,
): DriftReport {
  const items: BindingCheckItem[] = [];
  let driftedCount = 0;
  let implModifiedCount = 0;

  for (const binding of lock.bindings) {
    if (onlyBindingIds && !onlyBindingIds.has(binding.id)) continue;

    if (binding.governance_zone === "inferred_readonly" || binding.anchor.type === "unanchored_inferred") {
      items.push({
        binding_id: binding.id,
        blueprint_path: binding.blueprint_path,
        file_path: binding.file_path,
        governance_zone: binding.governance_zone,
        status: "inferred_skipped",
        details: "Read-only inferred zone skipped during deterministic drift check",
      });
      continue;
    }

    const evaluated = evaluateBindingAgainstDisk(projectRoot, binding);
    if (!evaluated.found) {
      driftedCount++;
      items.push({
        binding_id: binding.id,
        blueprint_path: binding.blueprint_path,
        file_path: binding.file_path,
        governance_zone: binding.governance_zone,
        status: "drifted_missing",
        details: evaluated.reason ?? "Bound target missing on disk",
      });
      continue;
    }

    if (evaluated.contractHash !== binding.contract_hash) {
      driftedCount++;
      items.push({
        binding_id: binding.id,
        blueprint_path: binding.blueprint_path,
        file_path: binding.file_path,
        governance_zone: binding.governance_zone,
        status: "drifted_contract",
        details: `Contract hash mismatch (expected ${binding.contract_hash.slice(0, 14)}, got ${evaluated.contractHash.slice(0, 14)})`,
        extracted_value: evaluated.extractedValue,
        current_contract_hash: evaluated.contractHash,
        current_content_hash: evaluated.contentHash,
      });
      continue;
    }

    if (evaluated.contentHash !== binding.content_hash) {
      if (binding.governance_zone === "anchored_code") {
        implModifiedCount++;
        items.push({
          binding_id: binding.id,
          blueprint_path: binding.blueprint_path,
          file_path: binding.file_path,
          governance_zone: binding.governance_zone,
          status: "impl_modified_only",
          details: "Implementation body changed while contract signature remained intact",
          current_contract_hash: evaluated.contractHash,
          current_content_hash: evaluated.contentHash,
        });
      } else {
        driftedCount++;
        items.push({
          binding_id: binding.id,
          blueprint_path: binding.blueprint_path,
          file_path: binding.file_path,
          governance_zone: binding.governance_zone,
          status: "drifted_contract",
          details: "Declarative file content changed outside locked slice",
          extracted_value: evaluated.extractedValue,
          current_contract_hash: evaluated.contractHash,
          current_content_hash: evaluated.contentHash,
        });
      }
      continue;
    }

    items.push({
      binding_id: binding.id,
      blueprint_path: binding.blueprint_path,
      file_path: binding.file_path,
      governance_zone: binding.governance_zone,
      status: "in_sync",
      details: "In sync",
      extracted_value: evaluated.extractedValue,
      current_contract_hash: evaluated.contractHash,
      current_content_hash: evaluated.contentHash,
    });
  }

  return {
    checked_at: new Date().toISOString(),
    has_drift: driftedCount > 0,
    drifted_count: driftedCount,
    impl_modified_count: implModifiedCount,
    items,
  };
}

/**
 * Deterministically patches a declarative file for Tier 0 fast-path updates.
 */
export function applyDeclarativeFilePatch(
  filePathAbs: string,
  anchor: AnchorSpec,
  patchKey: string | undefined,
  newValue: unknown,
): { patched: boolean; reason?: string } {
  if (!existsSync(filePathAbs)) {
    return { patched: false, reason: `File not found: ${filePathAbs}` };
  }
  const raw = readFileSync(filePathAbs, "utf8");

  if (anchor.type === "markdown_frontmatter_and_body") {
    const split = splitMarkdownFrontmatter(raw);
    if (!split.hasFrontmatter) {
      return { patched: false, reason: "Missing markdown frontmatter" };
    }
    const targetKey = patchKey;
    if (!targetKey || !anchor.keys.includes(targetKey)) {
      return { patched: false, reason: `Key "${targetKey}" is not in allowed anchor keys` };
    }
    const fmDoc = YAML.parseDocument(split.frontmatterRaw);
    fmDoc.set(targetKey, newValue);
    const updatedYaml = fmDoc.toString().trimEnd();
    const rebuilt = `---\n${updatedYaml}\n---\n${split.body}`.replace(/\n/g, split.eol);
    writeFileSync(filePathAbs, rebuilt, "utf8");
    return { patched: true };
  }

  if (anchor.type === "json_pointer") {
    const json = JSON.parse(raw);
    const targetPointer = patchKey ? `${anchor.pointer.replace(/\/$/, "")}/${patchKey}` : anchor.pointer;
    const updated = setJsonPointer(json, targetPointer, newValue);
    writeFileSync(filePathAbs, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
    return { patched: true };
  }

  if (anchor.type === "yaml_path") {
    const doc = YAML.parseDocument(raw);
    const targetPath = patchKey ? [...anchor.path, patchKey] : anchor.path;
    doc.setIn(targetPath, newValue);
    writeFileSync(filePathAbs, doc.toString(), "utf8");
    return { patched: true };
  }

  return { patched: false, reason: `Anchor type ${anchor.type} is not Tier 0 declarative-patchable` };
}
