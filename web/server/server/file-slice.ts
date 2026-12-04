import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { BindingEntry } from "../schemas/binding-lock.js";

export interface FileSliceResult {
  file_path: string;
  language: string;
  exists: boolean;
  full_content: string;
  snippet: string;
  start_line: number;
  end_line: number;
  anchor_summary: string;
}

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".ts" || ext === ".tsx") return "typescript";
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs" || ext === ".jsx") return "javascript";
  if (ext === ".json") return "json";
  if (ext === ".yaml" || ext === ".yml") return "yaml";
  if (ext === ".md" || ext === ".mdx") return "markdown";
  return "text";
}

function resolveSafePath(projectRoot: string, relFilePath: string): string {
  const rootAbs = path.resolve(projectRoot);
  const targetAbs = path.resolve(rootAbs, relFilePath);
  const rel = path.relative(rootAbs, targetAbs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Access denied: path "${relFilePath}" escapes project root.`);
  }
  return targetAbs;
}

function extractTsSymbolLines(
  sourceText: string,
  filePath: string,
  symbolName: string,
): { snippet: string; startLine: number; endLine: number } | null {
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  for (const stmt of sourceFile.statements) {
    let matched = false;
    if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt)) &&
      stmt.name?.text === symbolName
    ) {
      matched = true;
    } else if (ts.isVariableStatement(stmt)) {
      matched = stmt.declarationList.declarations.some(
        (d) => ts.isIdentifier(d.name) && d.name.text === symbolName,
      );
    }

    if (matched) {
      const startPos = stmt.getStart(sourceFile);
      const endPos = stmt.getEnd();
      const startLc = sourceFile.getLineAndCharacterOfPosition(startPos);
      const endLc = sourceFile.getLineAndCharacterOfPosition(endPos);
      return {
        snippet: stmt.getText(sourceFile),
        startLine: startLc.line + 1,
        endLine: endLc.line + 1,
      };
    }
  }
  return null;
}

export function readFileSlice(
  projectRoot: string,
  relFilePath: string,
  binding?: BindingEntry,
): FileSliceResult {
  const absPath = resolveSafePath(projectRoot, relFilePath);
  const language = detectLanguage(relFilePath);

  if (!existsSync(absPath)) {
    return {
      file_path: relFilePath,
      language,
      exists: false,
      full_content: "",
      snippet: "",
      start_line: 1,
      end_line: 1,
      anchor_summary: "File missing on disk",
    };
  }

  const raw = readFileSync(absPath, "utf8").replace(/\r\n/g, "\n");
  const totalLines = raw.split("\n").length;

  if (binding?.anchor.type === "ast_symbol") {
    const sym = extractTsSymbolLines(raw, relFilePath, binding.anchor.symbol);
    if (sym) {
      return {
        file_path: relFilePath,
        language,
        exists: true,
        full_content: raw,
        snippet: sym.snippet,
        start_line: sym.startLine,
        end_line: sym.endLine,
        anchor_summary: `AST symbol: ${binding.anchor.symbol} (L${sym.startLine}-L${sym.endLine})`,
      };
    }
  }

  let anchorSummary = "Full file";
  if (binding?.anchor.type === "markdown_frontmatter_and_body") {
    anchorSummary = `Frontmatter keys: ${binding.anchor.keys.join(", ")}`;
  } else if (binding?.anchor.type === "yaml_path") {
    anchorSummary = `YAML path: ${binding.anchor.path.join(".")}`;
  } else if (binding?.anchor.type === "json_pointer") {
    anchorSummary = `JSON pointer: ${binding.anchor.pointer}`;
  } else if (binding?.anchor.type === "unanchored_inferred") {
    anchorSummary = "AI inferred (unanchored)";
  }

  return {
    file_path: relFilePath,
    language,
    exists: true,
    full_content: raw,
    snippet: raw,
    start_line: 1,
    end_line: totalLines,
    anchor_summary: anchorSummary,
  };
}
