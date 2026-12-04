import { describe, expect, it } from "vitest";
import {
  blueprintToGraph,
  isBranchFlowNode,
  sortFlowSummaryNodes,
  type StudioFlowNode,
} from "../client/perspectives/architecture/graph-mapper.js";
import type { BindingLock, Blueprint } from "../client/api/types.js";

/**
 * 回归用例：一览表行序必须是「主线全序列 → 支线」。
 * 历史缺陷：支线判定靠 `stepBadge.startsWith("支线")`，一旦用户自定义角标（如「旁路 · 事实自查」）
 * 就会被判成主线，从而插队到主线末阶段（05 · 共识门禁）之前。
 */
function buildBlueprint(): Blueprint {
  const mainline = (id: string, stageOrder: number) => ({
    id,
    name: `主线 ${stageOrder + 1}`,
    kind: "sequential",
    steps: [{ name: "执行步骤", kind: "step" }],
    max_retries: 0,
    provenance: "code_confirmed",
    unknown_extensions: { route_role: "mainline", stage_order: stageOrder, summary_zh: `第 ${stageOrder + 1} 阶段` },
  });

  return {
    schema_version: "1.0.0",
    revision_id: "rev_0001",
    target_paradigm: "skill_harness",
    topology: {
      agents: [],
      skills: [
        {
          id: "skill_demo",
          name: "demo-skill",
          description: "演示技能",
          trigger_mode: "progressive_disclosure",
          trigger_condition: "演示触发",
          allowed_tools: [],
          provenance: "code_confirmed",
          unknown_extensions: { display_name_zh: "演示技能", summary_zh: "演示用技能" },
        },
      ],
      tools: [],
      subflows: [
        mainline("flow_stage_0", 0),
        mainline("flow_stage_1", 1),
        {
          id: "flow_review_gate",
          name: "共识确认门禁",
          kind: "loop",
          steps: [{ name: "终检", kind: "check" }],
          max_retries: 2,
          provenance: "code_confirmed",
          unknown_extensions: { stage_order: 4, summary_zh: "终检门禁" },
        },
        {
          id: "flow_branch_selfcheck",
          name: "事实自查旁路",
          kind: "conditional",
          steps: [{ name: "派子代理核查", kind: "tool_call" }],
          max_retries: 0,
          provenance: "ai_inferred",
          unknown_extensions: {
            branch_order: 1,
            step_badge: "旁路 · 事实自查",
            summary_zh: "需要事实支撑时旁路自查",
          },
        },
      ],
      edges: [],
    },
    state_context_contract: { state_fields: [], context_boundaries: [] },
    harness_policy_matrix: {
      tool_permissions: [],
      sandbox_policies: [],
      hooks: [],
      budget_and_recovery: {
        max_turns: 10,
        max_retries: 1,
        checkpoint_strategy: "per_subflow_end",
        fallback_behavior: "halt_and_report",
      },
    },
    unknown_extensions: {},
  } as unknown as Blueprint;
}

describe("Flow summary table ordering", () => {
  it("keeps every mainline stage ahead of custom-badge branch rows", () => {
    const graph = blueprintToGraph({
      blueprint: buildBlueprint(),
      bindingLock: null as unknown as BindingLock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      viewScope: "flowchart",
      collapsedNodeIds: {},
    });

    const ordered = sortFlowSummaryNodes(graph.nodes).map((n) => n.id);

    // 主线：入口 → 阶段 1 → 阶段 2 → 终检门禁；支线必须在其后
    expect(ordered).toEqual([
      "skill_demo",
      "flow_stage_0",
      "flow_stage_1",
      "flow_review_gate",
      "flow_branch_selfcheck",
    ]);

    const branchIndex = ordered.indexOf("flow_branch_selfcheck");
    const reviewIndex = ordered.indexOf("flow_review_gate");
    expect(branchIndex).toBeGreaterThan(reviewIndex);
  });

  it("classifies branches by structured routeRole, not by badge prefix", () => {
    const graph = blueprintToGraph({
      blueprint: buildBlueprint(),
      bindingLock: null as unknown as BindingLock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      viewScope: "flowchart",
      collapsedNodeIds: {},
    });

    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    expect(isBranchFlowNode(byId.get("flow_branch_selfcheck")!)).toBe(true);
    expect(isBranchFlowNode(byId.get("flow_review_gate")!)).toBe(false);
    expect(byId.get("flow_branch_selfcheck")!.data.routeOrder).toBe(1);
    expect(byId.get("flow_review_gate")!.data.routeOrder).toBe(90);
  });

  it("falls back to the legacy badge prefix when routeRole is absent", () => {
    const legacyNode = {
      id: "legacy_branch",
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "subflow",
        cardVariant: "flowchart_step",
        entityId: "legacy_branch",
        blueprintPath: "$.topology.subflows[id=legacy_branch]",
        groupZone: "flow",
        stepBadge: "支线 1 · 独立出口",
        kindLabel: "专项分支",
        label: "历史支线",
        subtitle: "",
        metaChips: [],
        provenanceBadge: "ai_inferred",
        changeBadge: null,
        dashed: true,
      },
    } as unknown as StudioFlowNode;

    expect(isBranchFlowNode(legacyNode)).toBe(true);
  });
});
