import path from "node:path";
import { refreshBindingLockHashes } from "../engine/binding-engine.js";
import { BindingLockSchema, type BindingEntry, type BindingLock } from "../schemas/binding-lock.js";
import { BlueprintSchema, type AgentNode, type Blueprint, type ToolNode } from "../schemas/blueprint.js";
import { parseAgentsFromProject } from "./agents-parser.js";
import { auditHarnessEngineering } from "./harness-compliance.js";
import { parseHarnessFromProject } from "./harness-parser.js";
import { parseSkillsFromProject } from "./skills-parser.js";

export interface ProjectScanOutput {
  blueprint: Blueprint;
  binding_lock: BindingLock;
  domain_reports: {
    skills: { count: number; files: string[]; notes: string[] };
    agents: { count: number; files: string[]; todos: string[] };
    harness: {
      tools_count: number;
      permissions_count: number;
      sandbox_count: number;
      hooks_count: number;
      files: string[];
      notes: string[];
    };
  };
  ai_enrichment_todos: string[];
}

/**
 * Separately invokes the 3 domain parsers (Skills / Agents / Harness) and composes
 * a verified Blueprint skeleton + BindingLock without conflating responsibilities.
 */
export function scanProjectIntoTriplet(projectRoot: string): ProjectScanOutput {
  const skillsRes = parseSkillsFromProject(projectRoot);
  const agentsRes = parseAgentsFromProject(projectRoot);
  const harnessRes = parseHarnessFromProject(projectRoot);

  const allTools: ToolNode[] = [...harnessRes.tools];
  const extraBindings: BindingEntry[] = [];
  const subflows: Blueprint["topology"]["subflows"] = [];
  const edges: Blueprint["topology"]["edges"] = [];

  // Deduplicate and register real local scripts discovered inside Skill directories
  const seenToolIds = new Set(allTools.map((t) => t.id));
  for (const script of skillsRes.discovered_scripts) {
    if (seenToolIds.has(script.id)) continue;
    seenToolIds.add(script.id);
    const bpPath = `$.topology.tools[id=${script.id}]`;
    allTools.push({
      id: script.id,
      name: script.name,
      kind: "local_script",
      description: script.description,
      provenance: "code_confirmed",
      unknown_extensions: { entry_file: script.relPath, runtime: script.runtime, skill_id: script.skillId },
    });
    extraBindings.push({
      id: `bind_${script.id}`,
      blueprint_path: bpPath,
      file_path: script.relPath,
      governance_zone: "anchored_code",
      anchor: { type: "file_whole" },
      contract_hash: "pending",
      content_hash: "pending",
      tier0_patchable: false,
      unknown_extensions: {},
    });
  }

  // Wire primary agent references deterministically where unambiguous;
  // for Skill-centric repos without src/agent.ts, synthesize inferred host router & extracted workflow routes
  let agents: AgentNode[] = agentsRes.agents.map((agent, idx) => {
    if (idx !== 0) return agent;
    return {
      ...agent,
      skill_refs: skillsRes.skills.map((s) => s.id),
      tool_refs: allTools.map((t) => t.id),
    };
  });

  if (agents.length === 0 && skillsRes.skills.length > 0) {
    const primarySkill = skillsRes.skills[0];
    agents = [
      {
        id: "agent_host_router",
        name: "宿主调度路由 (Skill Host)",
        kind: "router",
        model_profile: "host_default",
        system_prompt_summary: `按 ${primarySkill.name} 触发指令分流任务，并协调引用文档与本地脚本执行。`,
        skill_refs: skillsRes.skills.map((s) => s.id),
        tool_refs: allTools.map((t) => t.id),
        subagent_refs: [],
        provenance: "ai_inferred",
        unknown_extensions: { inferred_from: ["SKILL.md"] },
      },
    ];

    edges.push({
      id: "edge_host_load_skill",
      source: "agent_host_router",
      target: primarySkill.id,
      kind: "skill_load",
      condition: "渐进加载 SKILL.md 入口指令",
      provenance: "ai_inferred",
      unknown_extensions: {},
    });

    let stageCounter = 0;
    let branchCounter = 0;
    for (const route of skillsRes.inferred_workflow_routes) {
      const matchingTool = allTools.find((t) => {
        const entryFile = String((t.unknown_extensions as Record<string, unknown>)?.entry_file ?? "");
        const stem = path.basename(route.sourceDoc, ".md").replace(/-/g, "");
        return stem.length >= 4 && entryFile.replace(/[-_]/g, "").toLowerCase().includes(stem.toLowerCase());
      });
      const steps =
        route.discoveredPhases.length > 0
          ? route.discoveredPhases.map((phaseTitle, pIdx) => ({
              id: `step_${route.id}_${pIdx + 1}`,
              name: phaseTitle,
              kind: route.hasApprovalGate
                ? ("approval" as const)
                : route.kind === "loop"
                  ? ("check" as const)
                  : matchingTool
                    ? ("tool_call" as const)
                    : ("transform" as const),
              ...(pIdx === 0 && matchingTool ? { target_ref: matchingTool.id } : {}),
              on_failure: route.hasApprovalGate ? ("escalate" as const) : ("retry" as const),
              unknown_extensions: {},
            }))
          : [
              {
                id: `step_${route.id}_exec`,
                name: route.summary || route.name,
                kind: route.hasApprovalGate ? ("approval" as const) : matchingTool ? ("tool_call" as const) : ("transform" as const),
                ...(matchingTool ? { target_ref: matchingTool.id } : {}),
                on_failure: route.hasApprovalGate ? ("escalate" as const) : ("retry" as const),
                unknown_extensions: {},
              },
            ];

      subflows.push({
        id: route.id,
        name: route.name,
        kind: route.kind,
        max_retries: route.kind === "loop" || route.kind === "sequential_with_retry" ? 2 : 0,
        provenance: "ai_inferred",
        steps,
        unknown_extensions: {
          source_doc: route.sourceDoc,
          summary_zh: route.summary,
          route_role: route.routeRole,
          ...(route.routeRole === "mainline" ? { stage_order: ++stageCounter } : {}),
          ...(route.routeRole === "branch" ? { branch_order: ++branchCounter } : {}),
          ...(route.standaloneDelivery ? { standalone_delivery: true } : {}),
        },
      });

      edges.push({
        id: `edge_skill_${route.id}`,
        source: primarySkill.id,
        target: route.id,
        kind: route.kind === "loop" ? "fallback" : "conditional",
        condition: route.name,
        provenance: "ai_inferred",
        unknown_extensions: {},
      });
    }
  }

  const contextBoundaries = agents.map((a) => ({
    target_id: a.id,
    inherits_parent_history: false,
    visible_skills: a.skill_refs,
    injected_artifacts: [] as string[],
    unknown_extensions: {},
  }));

  const harnessEngineering = auditHarnessEngineering({
    projectRoot,
    skillsRes,
    agentsRes,
    harnessRes,
    contextBoundaries,
  });

  const rawBlueprint = BlueprintSchema.parse({
    revision_id: "rev_0001",
    target_paradigm: "skill-harness-native",
    topology: {
      agents,
      skills: skillsRes.skills,
      tools: allTools,
      subflows,
      edges,
    },
    state_context_contract: {
      shared_state_fields: [],
      context_boundaries: contextBoundaries,
    },
    harness_policy_matrix: {
      tool_permissions: harnessRes.tool_permissions,
      sandbox_policies: harnessRes.sandbox_policies,
      hooks: harnessRes.hooks,
      budget_and_recovery: harnessRes.budget_and_recovery,
    },
    harness_engineering: harnessEngineering,
  });

  const rawLock = BindingLockSchema.parse({
    revision_id: "rev_0001",
    bindings: [...skillsRes.bindings, ...agentsRes.bindings, ...harnessRes.bindings, ...extraBindings],
  });

  const refreshed = refreshBindingLockHashes(projectRoot, rawLock);

  return {
    blueprint: rawBlueprint,
    binding_lock: refreshed.updatedLock,
    domain_reports: {
      skills: {
        count: skillsRes.skills.length,
        files: skillsRes.scanned_files,
        notes: skillsRes.notes,
      },
      agents: {
        count: agents.length,
        files: agentsRes.scanned_files,
        todos: agentsRes.ai_enrichment_todos,
      },
      harness: {
        tools_count: allTools.length,
        permissions_count: harnessRes.tool_permissions.length,
        sandbox_count: harnessRes.sandbox_policies.length,
        hooks_count: harnessRes.hooks.length,
        files: harnessRes.scanned_files,
        notes: harnessRes.notes,
      },
    },
    ai_enrichment_todos: [
      ...agentsRes.ai_enrichment_todos,
      ...skillsRes.notes,
      ...harnessRes.notes,
    ],
  };
}
