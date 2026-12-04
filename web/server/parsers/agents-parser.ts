import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { normalizeRepoPath } from "../engine/binding-engine.js";
import type { BindingEntry } from "../schemas/binding-lock.js";
import type { AgentNode } from "../schemas/blueprint.js";

export interface AgentsParseResult {
  agents: AgentNode[];
  bindings: BindingEntry[];
  scanned_files: string[];
  ai_enrichment_todos: string[];
}

function listCandidateAgentFiles(projectRoot: string): string[] {
  const candidates: string[] = [];
  const direct = ["src/agent.ts", "src/agent.js", "agent.ts", "agent.js"];
  for (const rel of direct) {
    if (existsSync(path.join(projectRoot, rel))) {
      candidates.push(rel);
    }
  }
  const agentsDir = path.join(projectRoot, "src", "agents");
  if (existsSync(agentsDir)) {
    for (const entry of readdirSync(agentsDir, { withFileTypes: true })) {
      if (entry.isFile() && /\.(ts|js|mjs)$/.test(entry.name)) {
        candidates.push(normalizeRepoPath(path.join("src", "agents", entry.name)));
      }
    }
  }
  return Array.from(new Set(candidates)).sort();
}

function findPrimaryExportedSymbol(sourceText: string, filePath: string): string | null {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  for (const stmt of sf.statements) {
    const isExported =
      ts.canHaveModifiers(stmt) &&
      ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;

    if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name?.text) {
      return stmt.name.text;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) return decl.name.text;
      }
    }
  }
  return null;
}

/**
 * Domain Parser 2: 解析 Agent (主循环入口 AST 符号、多智能体结构、上下文与状态契约线索)
 */
export function parseAgentsFromProject(projectRoot: string): AgentsParseResult {
  const files = listCandidateAgentFiles(projectRoot);
  const agents: AgentNode[] = [];
  const bindings: BindingEntry[] = [];
  const todos: string[] = [];

  for (let idx = 0; idx < files.length; idx++) {
    const relPath = files[idx];
    const absPath = path.join(projectRoot, relPath);
    const raw = readFileSync(absPath, "utf8");
    const symbol = findPrimaryExportedSymbol(raw, relPath);
    const agentId = idx === 0 ? "agent_main" : `agent_${idx + 1}`;
    const kind = idx === 0 ? "autonomous_loop" : "subagent";

    if (symbol) {
      agents.push({
        id: agentId,
        name: symbol,
        kind,
        model_profile: "default",
        skill_refs: [],
        tool_refs: [],
        subagent_refs: [],
        provenance: "code_confirmed",
        unknown_extensions: { entry_file: relPath },
      });

      bindings.push({
        id: `bind_${agentId}`,
        blueprint_path: `$.topology.agents[id=${agentId}]`,
        file_path: relPath,
        governance_zone: "anchored_code",
        anchor: {
          type: "ast_symbol",
          symbol,
          signature_only: false,
        },
        contract_hash: "pending",
        content_hash: "pending",
        tier0_patchable: false,
        unknown_extensions: {},
      });
    } else {
      agents.push({
        id: agentId,
        name: path.basename(relPath, path.extname(relPath)),
        kind,
        model_profile: "default",
        skill_refs: [],
        tool_refs: [],
        subagent_refs: [],
        provenance: "ai_inferred",
        unknown_extensions: { entry_file: relPath },
      });
      todos.push(`Agent 入口 ${relPath} 未找到明确导出符号，需由 AI 补充 subflows 与控制边并标为 ai_inferred`);
    }
  }

  if (agents.length === 0) {
    todos.push("未检测到 src/agent.ts 或 src/agents/*，请结合工程实际协调入口或 Skill 宿主路由补充 Agent 定义（标注 ai_inferred）");
  } else {
    todos.push("请核对 Agent 的控制流 subflows/edges 与 state_context_contract 上下文隔离边界（区分代码确认 vs AI 推断）");
  }

  return {
    agents,
    bindings,
    scanned_files: files,
    ai_enrichment_todos: todos,
  };
}
