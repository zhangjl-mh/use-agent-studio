import { MarkerType, type Edge, type Node } from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import type {
  BindingEntry,
  BindingLock,
  Blueprint,
  ChangeSet,
  DriftReport,
  Layout,
} from "@/api/types";
import type { ArchScope, EntityKind, FlowDirection, GraphMode } from "@/stores/workbench-store";

export type StudioNodeBadge = "code_confirmed" | "ai_inferred" | "user_authored" | "insufficient_info" | "drifted";
export type StudioChangeBadge = "added" | "modified" | null;
export type StudioCardVariant =
  | "flowchart_skill"
  | "flowchart_step"
  | "flowchart_harness"
  | "flowchart_delivery"
  | "macro_skill"
  | "macro_harness"
  | "macro_agent"
  | "standard";

export interface InlineRefChip {
  kind: EntityKind;
  id: string;
  blueprintPath: string;
  label: string;
  summary?: string;
}

export interface StudioNodeData extends Record<string, unknown> {
  entityKind: EntityKind;
  cardVariant: StudioCardVariant;
  entityId: string;
  blueprintPath: string;
  groupZone?: "flow" | "deps";
  /** 主路线 / 支线归属，供一览表与排序消费，避免靠 stepBadge 文案前缀反推。 */
  routeRole?: "mainline" | "branch";
  /** 主路线用 stage_order，支线用 branch_order；缺省时按卡片类型兜底。 */
  routeOrder?: number;
  handleDirection?: "RIGHT" | "DOWN";
  inlineRefs?: InlineRefChip[];
  expandInlineRefs?: boolean;
  relatedIds?: string[];
  stepBadge?: string;
  kindLabel: string;
  label: string;
  subtitle: string;
  metaChips: string[];
  provenanceBadge: StudioNodeBadge;
  changeBadge: StudioChangeBadge;
  dashed: boolean;
  permissionDot?: "allow" | "allow_with_approval" | "deny";
  collapsible?: boolean;
  collapsed?: boolean;
  hasHiddenChildren?: boolean;
  drillAction?: "enter_skill" | "open_harness";
  drillActionLabel?: string;
}

export type StudioFlowNode = Node<StudioNodeData, "studioNode">;

/** 支线判定：优先读结构化的 `routeRole`，仅在老蓝图缺失该字段时回退到角标文案前缀。 */
export function isBranchFlowNode(node: StudioFlowNode): boolean {
  if (node.data.routeRole) return node.data.routeRole === "branch";
  return (node.data.stepBadge ?? "").startsWith("支线");
}

function fallbackRowOrder(node: StudioFlowNode): number {
  const variant = node.data.cardVariant;
  if (variant === "flowchart_skill") return -1;
  if (variant === "flowchart_harness") return 90;
  if (variant === "flowchart_delivery") return 91;
  return 50;
}

function rowOrder(node: StudioFlowNode): number {
  return typeof node.data.routeOrder === "number" ? node.data.routeOrder : fallbackRowOrder(node);
}

/**
 * 一览表行序：支线恒排在主线之后（主线末阶段不会被自定义角标的旁路插队），
 * 同组内按 `routeOrder`（stage_order / branch_order）升序，最后按角标文案兜底。
 */
export function sortFlowSummaryNodes(nodes: StudioFlowNode[]): StudioFlowNode[] {
  const flowOnly = nodes.filter((n) => n.data.groupZone === "flow" || !n.data.groupZone);
  return [...flowOnly].sort((a, b) => {
    const ga = isBranchFlowNode(a) ? 1 : 0;
    const gb = isBranchFlowNode(b) ? 1 : 0;
    if (ga !== gb) return ga - gb;
    const oa = rowOrder(a);
    const ob = rowOrder(b);
    if (oa !== ob) return oa - ob;
    return (a.data.stepBadge ?? a.data.label).localeCompare(b.data.stepBadge ?? b.data.label, "zh-CN");
  });
}

const elk = new ELK();

export const NODE_CARD_WIDTH = 296;
export const NODE_CARD_HEIGHT = 148;
export const DEPS_CARD_WIDTH = 248;
export const DEPS_CARD_HEIGHT = 116;
export const FLOWCHART_CARD_WIDTH = 276;
export const FLOWCHART_CARD_HEIGHT = 188;
export const FLOWCHART_EXPANDED_HEIGHT = 316;
export const MACRO_CARD_WIDTH = 368;
export const MACRO_CARD_HEIGHT = 196;

function findBinding(lock: BindingLock | null, blueprintPath: string): BindingEntry | undefined {
  return lock?.bindings.find((b) => b.blueprint_path === blueprintPath);
}

function resolveDriftFlag(driftReport: DriftReport | null, blueprintPath: string): boolean {
  if (!driftReport) return false;
  return driftReport.items.some(
    (item) =>
      item.blueprint_path === blueprintPath &&
      (item.status === "drifted_contract" || item.status === "drifted_missing"),
  );
}

function resolveChangeBadge(changeSet: ChangeSet | null, blueprintPath: string): StudioChangeBadge {
  if (!changeSet) return null;
  for (const op of changeSet.stage1_design_intent.semantic_ops) {
    if (op.target_path === blueprintPath && op.op === "add") return "added";
    if (op.target_path === blueprintPath || op.target_path.startsWith(`${blueprintPath}.`)) {
      return "modified";
    }
  }
  return null;
}

function shortenEdgeLabel(raw: string | undefined, fallbackKind: string): string | undefined {
  if (!raw) {
    if (fallbackKind === "handoff") return "流转";
    if (fallbackKind === "skill_load") return "加载技能";
    if (fallbackKind === "conditional") return "条件分支";
    if (fallbackKind === "fallback") return "退回重修";
    return undefined;
  }
  const clean = raw.trim();
  if (clean.includes("自主自由创作")) return "自主主线";
  if (clean.includes("确认放行") && clean.includes("阶段4")) return "放行→阶段4";
  if (clean.includes("打回重修") || clean.includes("不通过") || clean.includes("重修")) return "打回阶段3/5/6";
  if (clean.includes("单镜送审")) return "单镜送审";
  if (clean.includes("模板送审")) return "模板送审";
  if (clean.includes("抽帧送审")) return "抽帧送审";
  if (clean.includes("单镜头") || clean.includes("指定镜头卡")) return "单镜头抽卡";
  if (clean.includes("音效")) return "仅配音效";
  if (clean.includes("Ink Press") || clean.includes("模板换皮执行") || clean.includes("模板")) {
    return clean.includes("执行") || clean.includes("送审") ? "模板送审" : "模板换皮";
  }
  if (clean.includes("共同创作")) return "共同创作";
  if (clean.includes("Design Spec") || clean.includes("分镜放行")) return "分镜放行";
  if (clean.includes("Checklist") || clean.includes("通过交付")) return "通过交付";
  if (clean.length <= 10) return clean;
  const firstClause = clean.split(/[（(→：:]/)[0]?.trim() || clean;
  if (firstClause.length <= 10) return firstClause;
  return `${firstClause.slice(0, 9)}…`;
}

function makeEdgeStyle(
  kind: string,
): Pick<Edge, "style" | "markerEnd" | "animated" | "labelStyle" | "labelBgStyle" | "labelBgPadding"> {
  const arrowColor =
    kind === "fallback"
      ? "#dc2626"
      : kind === "conditional"
        ? "#d97706"
        : kind === "skill_load"
          ? "#059669"
          : kind === "tool_invoke"
            ? "#94a3b8"
            : "#2563eb";

  return {
    animated: kind === "handoff",
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: arrowColor,
    },
    labelStyle: {
      fontSize: 11,
      fontWeight: 600,
      fill: "var(--foreground)",
    },
    labelBgStyle: {
      fill: "var(--card)",
      fillOpacity: 0.95,
    },
    labelBgPadding: [6, 3],
    style: {
      stroke: arrowColor,
      strokeWidth: kind === "tool_invoke" ? 1.3 : 2,
      strokeDasharray:
        kind === "conditional" || kind === "fallback"
          ? "6 4"
          : kind === "skill_load"
            ? "3 3"
            : undefined,
      opacity: kind === "tool_invoke" ? 0.72 : 0.92,
    },
  };
}

function readExtString(obj: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = obj?.[key];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function translateTriggerCondition(raw: string): string {
  if (!raw || raw === "Load on demand from description match") {
    return "按需渐进加载：根据用户需求语义自动匹配并载入指令";
  }
  if (raw === "Always loaded") {
    return "常驻上下文加载";
  }
  return raw;
}

function shortenRefName(raw: string): string {
  const noParen = raw.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim();
  return noParen.length <= 12 ? noParen : `${noParen.slice(0, 11)}…`;
}

function collectRefsForSubflow(
  flow: Blueprint["topology"]["subflows"][number] | undefined,
  blueprint: Blueprint,
): { inlineRefs: InlineRefChip[]; relatedIds: string[] } {
  if (!flow) return { inlineRefs: [], relatedIds: [] };
  const inlineRefs: InlineRefChip[] = [];
  const relatedIds: string[] = [];
  const seen = new Set<string>();

  for (const step of flow.steps) {
    if (typeof step === "string" || !step.target_ref || seen.has(step.target_ref)) continue;
    const refId = step.target_ref;
    const agent = blueprint.topology.agents.find((a) => a.id === refId);
    if (agent) {
      seen.add(refId);
      relatedIds.push(refId);
      inlineRefs.push({
        kind: "agent",
        id: agent.id,
        blueprintPath: `$.topology.agents[id=${agent.id}]`,
        label: shortenRefName(agent.name),
        summary: agent.system_prompt_summary || undefined,
      });
      continue;
    }
    const tool = blueprint.topology.tools.find((t) => t.id === refId);
    if (tool) {
      seen.add(refId);
      relatedIds.push(refId);
      inlineRefs.push({
        kind: "tool",
        id: tool.id,
        blueprintPath: `$.topology.tools[id=${tool.id}]`,
        label: shortenRefName(tool.name),
        summary: tool.description || undefined,
      });
    }
  }
  return { inlineRefs, relatedIds };
}

/**
 * Builds the unified Flowchart + optional Role/Tool dependency layer:
 * Top zone shows Step 1 -> Mainline -> Review Gate -> Delivery + Branches underneath;
 * every card surfaces its Agent/Tool chips inline, and when includeRoleToolLayer is true
 * the bottom zone renders the Role/Tool/Hook dependency web on the same canvas.
 */
function buildOverallFlowchart(params: {
  blueprint: Blueprint;
  bindingLock: BindingLock | null;
  driftReport: DriftReport | null;
  pendingChangeSet: ChangeSet | null;
  includeRoleToolLayer?: boolean;
}): { nodes: StudioFlowNode[]; edges: Edge[] } {
  const { blueprint, bindingLock, driftReport, pendingChangeSet, includeRoleToolLayer = false } = params;
  const nodes: StudioFlowNode[] = [];
  const edges: Edge[] = [];

  const subflows = blueprint.topology.subflows;
  const skills = blueprint.topology.skills;
  const agents = blueprint.topology.agents;

  const permByToolId = new Map<string, "allow" | "allow_with_approval" | "deny">();
  for (const perm of blueprint.harness_policy_matrix.tool_permissions) {
    permByToolId.set(perm.tool_id, perm.access);
  }

  // Case A: Skill + Subflow Pipeline (e.g. use-littlecool-and-xingxing, video-shotcraft)
  if (subflows.length > 0 && skills.length > 0) {
    const entrySkill = skills[0];
    const entrySkillExt = entrySkill.unknown_extensions as Record<string, unknown> | undefined;
    const entrySkillTitle = readExtString(entrySkillExt, "display_name_zh") || entrySkill.name;
    const triageFlow = subflows.find((f) => f.id.includes("triage"));
    const triageRefs = collectRefsForSubflow(triageFlow, blueprint);
    const entryRelated = Array.from(
      new Set([
        ...triageRefs.relatedIds,
        ...agents.filter((a) => a.skill_refs.includes(entrySkill.id)).map((a) => a.id),
      ]),
    );

    // 01: Skill Entry & Task Triage
    const entryBpPath = `$.topology.skills[id=${entrySkill.id}]`;
    nodes.push({
      id: entrySkill.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "skill",
        cardVariant: "flowchart_skill",
        entityId: entrySkill.id,
        blueprintPath: entryBpPath,
        groupZone: "flow",
        routeRole: "mainline",
        routeOrder: -1,
        inlineRefs: triageRefs.inlineRefs,
        relatedIds: entryRelated,
        stepBadge: "01 · 技能入口与分流",
        kindLabel: "Skill 技能起点",
        label: entrySkillTitle,
        subtitle:
          (triageFlow?.unknown_extensions as Record<string, unknown> | undefined)?.summary_zh
            ? String((triageFlow!.unknown_extensions as Record<string, unknown>).summary_zh)
            : readExtString(entrySkillExt, "summary_zh") || entrySkill.description,
        metaChips: [`${agents.length} 角色`, `${blueprint.topology.tools.length} 工具`],
        provenanceBadge: resolveDriftFlag(driftReport, entryBpPath) ? "drifted" : entrySkill.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, entryBpPath),
        dashed: false,
        drillAction: "enter_skill",
      },
    });

    const reviewFlow = subflows.find((f) => f.id.includes("review") || f.kind === "loop");
    const deliveryFlow =
      subflows.find(
        (f) =>
          f.id.includes("delivery") &&
          ((f.unknown_extensions as Record<string, unknown> | undefined)?.route_role === "mainline" ||
            !(f.unknown_extensions as Record<string, unknown> | undefined)?.standalone_delivery),
      ) ?? subflows.find((f) => f.id.includes("delivery"));

    const otherFlows = subflows.filter((f) => f !== triageFlow && f !== reviewFlow && f !== deliveryFlow);
    const mainlineFlows = otherFlows
      .filter((f) => (f.unknown_extensions as Record<string, unknown> | undefined)?.route_role === "mainline")
      .sort(
        (a, b) =>
          Number((a.unknown_extensions as Record<string, unknown> | undefined)?.stage_order ?? 99) -
          Number((b.unknown_extensions as Record<string, unknown> | undefined)?.stage_order ?? 99),
      );
    const branchFlows = otherFlows
      .filter((f) => (f.unknown_extensions as Record<string, unknown> | undefined)?.route_role !== "mainline")
      .sort((a, b) => {
        const ba = Number((a.unknown_extensions as Record<string, unknown> | undefined)?.branch_order ?? 50);
        const bb = Number((b.unknown_extensions as Record<string, unknown> | undefined)?.branch_order ?? 50);
        return ba - bb;
      });

    const pushSubflowCard = (flow: Blueprint["topology"]["subflows"][number], isMain: boolean) => {
      const bpPath = `$.topology.subflows[id=${flow.id}]`;
      const ext = flow.unknown_extensions as Record<string, unknown> | undefined;
      const summaryZh = readExtString(ext, "summary_zh");
      const customBadge = readExtString(ext, "step_badge");
      const stageOrder = typeof ext?.stage_order === "number" ? ext.stage_order : undefined;
      const branchOrder = typeof ext?.branch_order === "number" ? ext.branch_order : undefined;
      const isStandalone = Boolean(ext?.standalone_delivery);
      const isHumanGate = flow.steps.some((s) => typeof s !== "string" && s.kind === "approval");
      const refs = collectRefsForSubflow(flow, blueprint);

      nodes.push({
        id: flow.id,
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "subflow",
          cardVariant: "flowchart_step",
          entityId: flow.id,
          blueprintPath: bpPath,
          groupZone: "flow",
          routeRole: isMain ? "mainline" : "branch",
          routeOrder: isMain ? (stageOrder ?? 50) : (branchOrder ?? 50),
          inlineRefs: refs.inlineRefs,
          relatedIds: refs.relatedIds,
          stepBadge:
            customBadge ??
            (isMain
              ? stageOrder
                ? `0${stageOrder + 1} · 主线步骤`
                : "主线步骤"
              : isHumanGate
                ? "支线 · 人工确认"
                : branchOrder
                  ? `支线 ${branchOrder} · 独立出口`
                  : "支线 · 专项路线"),
          kindLabel: isHumanGate ? "人工拍板 (HITL)" : isMain ? "主流水线" : "专项分支",
          label: flow.name || flow.id,
          subtitle:
            summaryZh ||
            flow.steps
              .slice(0, 2)
              .map((s) => (typeof s === "string" ? s : s.name))
              .join(" → "),
          metaChips: isStandalone
            ? [`共 ${flow.steps.length} 步`, "直接交付"]
            : [
                `共 ${flow.steps.length} 步`,
                ...(flow.max_retries > 0 ? [`最多重试 ${flow.max_retries} 次`] : ["按步推进"]),
              ],
          provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : flow.provenance,
          changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
          dashed: flow.provenance === "ai_inferred",
        },
      });
    };

    // Emit Mainline top-spine nodes FIRST so ELK places Main Route cleanly on TOP!
    for (const flow of mainlineFlows) {
      pushSubflowCard(flow, true);
    }

    // 03: Quality Gate + Harness Guardrail Node (still part of the Top Spine!)
    const audit = blueprint.harness_engineering;
    const scoreStr = audit ? `${audit.overall_score}分 (${audit.qualified_count}/5 达标)` : "合规检查";
    if (reviewFlow) {
      const bpPath = `$.topology.subflows[id=${reviewFlow.id}]`;
      const ext = reviewFlow.unknown_extensions as Record<string, unknown> | undefined;
      const summaryZh = readExtString(ext, "summary_zh");
      const customBadge = readExtString(ext, "step_badge");
      const refs = collectRefsForSubflow(reviewFlow, blueprint);
      nodes.push({
        id: reviewFlow.id,
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "subflow",
          cardVariant: "flowchart_harness",
          entityId: reviewFlow.id,
          blueprintPath: bpPath,
          groupZone: "flow",
          routeRole: "mainline",
          routeOrder: 90,
          inlineRefs: refs.inlineRefs,
          relatedIds: refs.relatedIds,
          stepBadge: customBadge ?? "终检 · Harness 护栏",
          kindLabel: "质量门禁与工程护栏",
          label: reviewFlow.name || "独立终检与 Harness 护栏",
          subtitle:
            summaryZh ||
            "按自检清单核对质量与规范；不通过则退回上游修改。",
          metaChips: [`体检 ${scoreStr}`, `点看竖向流程`],
          provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : reviewFlow.provenance,
          changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
          dashed: true,
          drillAction: "open_harness",
          drillActionLabel: "查看 Harness 体检 →",
        },
      });
    } else {
      nodes.push({
        id: "macro_harness_guard",
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "budget_recovery",
          cardVariant: "flowchart_harness",
          entityId: "budget_and_recovery",
          blueprintPath: "$.harness_policy_matrix.budget_and_recovery",
          groupZone: "flow",
          routeRole: "mainline",
          routeOrder: 90,
          stepBadge: "终检 · Harness 护栏",
          kindLabel: "工程护栏与体检",
          label: "Harness 规范体检与安全边界",
          subtitle: `5 层规范体检 ${scoreStr}；预算上限 ${blueprint.harness_policy_matrix.budget_and_recovery.max_turns} 轮。`,
          metaChips: [`规范度 ${scoreStr}`],
          provenanceBadge: "ai_inferred",
          changeBadge: null,
          dashed: true,
          drillAction: "open_harness",
          drillActionLabel: "查看 Harness 体检 →",
        },
      });
    }

    // 04: Delivery Node (End of Top Spine!)
    if (deliveryFlow) {
      const bpPath = `$.topology.subflows[id=${deliveryFlow.id}]`;
      const ext = deliveryFlow.unknown_extensions as Record<string, unknown> | undefined;
      const summaryZh = readExtString(ext, "summary_zh");
      const customBadge = readExtString(ext, "step_badge");
      const refs = collectRefsForSubflow(deliveryFlow, blueprint);
      nodes.push({
        id: deliveryFlow.id,
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "subflow",
          cardVariant: "flowchart_delivery",
          entityId: deliveryFlow.id,
          blueprintPath: bpPath,
          groupZone: "flow",
          routeRole: "mainline",
          routeOrder: 91,
          inlineRefs: refs.inlineRefs,
          relatedIds: refs.relatedIds,
          stepBadge: customBadge ?? "交付 · 清理与收尾",
          kindLabel: "成品交付收尾",
          label: deliveryFlow.name || "交付收尾与导出",
          subtitle: summaryZh || "完成交付前清理、核对尺寸与数量并写入最终输出目录。",
          metaChips: [`共 ${deliveryFlow.steps.length} 项交付动作`],
          provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : deliveryFlow.provenance,
          changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
          dashed: deliveryFlow.provenance === "ai_inferred",
        },
      });
    }

    // Emit secondary branches AFTER Top Spine so they stack neatly underneath
    for (const flow of branchFlows) {
      pushSubflowCard(flow, false);
    }

    // Build clean Left-to-Right Edges (Mainline edges FIRST to anchor Top Spine cleanly)
    const nodeIdSet = new Set(nodes.map((n) => n.id));
    const gateId = reviewFlow?.id ?? "macro_harness_guard";
    const deliveryId = deliveryFlow?.id;

    const seenPairs = new Set<string>();
    const pushEdge = (
      id: string,
      source: string,
      target: string,
      kind: string,
      label?: string,
    ) => {
      const key = `${source}->${target}`;
      if (seenPairs.has(key) || !nodeIdSet.has(source) || !nodeIdSet.has(target)) return;
      seenPairs.add(key);
      edges.push({
        id,
        source,
        target,
        label,
        type: "default",
        ...makeEdgeStyle(kind),
      });
    };

    const nodeOrderMap = new Map(nodes.map((n, idx) => [n.id, idx]));
    const sortedBpEdges = [...blueprint.topology.edges].sort((a, b) => {
      const aFb = a.kind === "fallback" ? 1 : 0;
      const bFb = b.kind === "fallback" ? 1 : 0;
      if (aFb !== bFb) return aFb - bFb;
      const sa = nodeOrderMap.get(a.target) ?? 99;
      const sb = nodeOrderMap.get(b.target) ?? 99;
      return sa - sb;
    });

    for (const edge of sortedBpEdges) {
      const mappedSource =
        triageFlow && edge.source === triageFlow.id
          ? entrySkill.id
          : edge.source === "agent_director_producer"
            ? undefined
            : edge.source === "agent_final_reviewer"
              ? gateId
              : edge.source;
      const mappedTarget =
        edge.target === "agent_director_producer"
          ? undefined
          : edge.target === "agent_final_reviewer"
            ? gateId
            : edge.target;

      if (!mappedSource || !mappedTarget || mappedSource === mappedTarget) continue;
      if (nodeIdSet.has(mappedSource) && nodeIdSet.has(mappedTarget)) {
        pushEdge(
          `ef-${edge.id}`,
          mappedSource,
          mappedTarget,
          edge.kind,
          shortenEdgeLabel(edge.condition, edge.kind),
        );
      }
    }

    // Ensure middle flows connect onward accurately (skip standalone_delivery routes like SFX-only)
    for (const flow of [...mainlineFlows, ...branchFlows]) {
      const ext = flow.unknown_extensions as Record<string, unknown> | undefined;
      if (ext?.standalone_delivery) continue;
      const hasOut = edges.some((e) => e.source === flow.id);
      if (!hasOut) {
        pushEdge(`ef-${flow.id}-gate`, flow.id, gateId, "handoff", "送审终检");
      }
    }

    // Ensure Gate -> Repair return loop if not already wired
    const hasGateFallback = edges.some((e) => e.source === gateId && e.style?.stroke === "#dc2626");
    if (!hasGateFallback && nodeIdSet.has(gateId)) {
      const repairTarget = mainlineFlows.find((f) => f.id.includes("stage_5")) ?? mainlineFlows[0] ?? branchFlows[0];
      if (repairTarget) {
        pushEdge(`ef-gate-return`, gateId, repairTarget.id, "fallback", "打回重修");
      }
    }

    if (deliveryId && nodeIdSet.has(gateId)) {
      pushEdge(`ef-gate-delivery`, gateId, deliveryId, "handoff", "通过交付");
    }

    // Unified single-diagram dependency layer: render compact Roles, Tools & Hooks underneath Flow
    if (includeRoleToolLayer) {
      const kindLabelMap: Record<string, string> = {
        router: "路由分发角色",
        autonomous_loop: "主执行角色",
        subagent: "独立子智能体",
        worker: "执行 Worker",
      };
      const toolKindMap: Record<string, string> = {
        local_script: "本地脚本",
        external_api: "外部服务",
        mcp: "MCP 工具",
        builtin: "内置工具",
      };

      const flowRelatedMap = new Map<string, Set<string>>();
      for (const fn of nodes) {
        for (const rId of fn.data.relatedIds ?? []) {
          if (!flowRelatedMap.has(rId)) flowRelatedMap.set(rId, new Set());
          flowRelatedMap.get(rId)!.add(fn.id);
        }
      }

      const depIds = new Set<string>();
      for (const agent of agents) {
        const bpPath = `$.topology.agents[id=${agent.id}]`;
        depIds.add(agent.id);
        nodes.push({
          id: agent.id,
          type: "studioNode",
          position: { x: 0, y: 0 },
          data: {
            entityKind: "agent",
            cardVariant: "standard",
            entityId: agent.id,
            blueprintPath: bpPath,
            groupZone: "deps",
            handleDirection: "DOWN",
            relatedIds: Array.from(flowRelatedMap.get(agent.id) ?? []),
            kindLabel: kindLabelMap[agent.kind] ?? "协作角色",
            label: agent.name,
            subtitle: agent.system_prompt_summary || "负责当前流程中的任务执行与调度",
            metaChips: [`调用 ${agent.tool_refs.length} 项工具`],
            provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : agent.provenance,
            changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
            dashed: agent.provenance === "ai_inferred",
          },
        });
      }

      for (const tool of blueprint.topology.tools) {
        const bpPath = `$.topology.tools[id=${tool.id}]`;
        depIds.add(tool.id);
        nodes.push({
          id: tool.id,
          type: "studioNode",
          position: { x: 0, y: 0 },
          data: {
            entityKind: "tool",
            cardVariant: "standard",
            entityId: tool.id,
            blueprintPath: bpPath,
            groupZone: "deps",
            handleDirection: "DOWN",
            relatedIds: Array.from(flowRelatedMap.get(tool.id) ?? []),
            kindLabel: toolKindMap[tool.kind] ?? "工具能力",
            label: tool.name,
            subtitle: tool.description || `${toolKindMap[tool.kind] ?? tool.kind}`,
            metaChips: [tool.server_name ? `MCP: ${tool.server_name}` : toolKindMap[tool.kind] ?? tool.kind],
            provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : tool.provenance,
            changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
            dashed: tool.provenance === "ai_inferred",
            permissionDot: permByToolId.get(tool.id),
          },
        });
      }

      for (const hook of blueprint.harness_policy_matrix.hooks) {
        const bpPath = `$.harness_policy_matrix.hooks[id=${hook.id}]`;
        const binding = findBinding(bindingLock, bpPath);
        depIds.add(hook.id);
        nodes.push({
          id: hook.id,
          type: "studioNode",
          position: { x: 0, y: 0 },
          data: {
            entityKind: "hook",
            cardVariant: "standard",
            entityId: hook.id,
            blueprintPath: bpPath,
            groupZone: "deps",
            handleDirection: "DOWN",
            relatedIds: [gateId],
            kindLabel: "安全钩子",
            label: hook.action,
            subtitle: `触发阶段：${hook.event} · 匹配：${hook.matcher}`,
            metaChips: [binding ? "代码锚定" : "运行期钩子"],
            provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : hook.provenance,
            changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
            dashed: !hook.enabled || hook.provenance === "ai_inferred",
          },
        });
      }

      for (const agent of agents) {
        for (const subId of agent.subagent_refs) {
          if (!depIds.has(subId)) continue;
          edges.push({
            id: `ed-${agent.id}-${subId}`,
            source: agent.id,
            target: subId,
            label: "协作",
            type: "default",
            ...makeEdgeStyle("handoff"),
          });
        }
        for (const tId of agent.tool_refs) {
          if (!depIds.has(tId)) continue;
          edges.push({
            id: `ed-${agent.id}-${tId}`,
            source: agent.id,
            target: tId,
            type: "default",
            ...makeEdgeStyle("tool_invoke"),
          });
        }
      }

      const primaryAgent = agents[0];
      if (primaryAgent) {
        for (const hook of blueprint.harness_policy_matrix.hooks) {
          if (!depIds.has(hook.id)) continue;
          edges.push({
            id: `ed-${primaryAgent.id}-${hook.id}`,
            source: primaryAgent.id,
            target: hook.id,
            label: hook.event,
            type: "default",
            ...makeEdgeStyle("conditional"),
          });
        }
      }
    }

    return { nodes, edges };
  }

  // Case B: Standard Agent + Skill + Hook Repo (e.g. sample-harness-agent)
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    const bpPath = `$.topology.agents[id=${a.id}]`;
    nodes.push({
      id: a.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "agent",
        cardVariant: "flowchart_step",
        entityId: a.id,
        blueprintPath: bpPath,
        stepBadge: `0${i + 1} · 智能体入口`,
        kindLabel: "主循环角色",
        label: a.name,
        subtitle: a.system_prompt_summary || "主智能体调度循环",
        metaChips: [`上限 ${blueprint.harness_policy_matrix.budget_and_recovery.max_turns} 轮`],
        provenanceBadge: a.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: a.provenance === "ai_inferred",
      },
    });
  }

  for (const s of skills) {
    const bpPath = `$.topology.skills[id=${s.id}]`;
    nodes.push({
      id: s.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "skill",
        cardVariant: "flowchart_skill",
        entityId: s.id,
        blueprintPath: bpPath,
        stepBadge: "能力模块",
        kindLabel: "技能 (Skill)",
        label: s.name,
        subtitle: translateTriggerCondition(s.trigger_condition) || s.description,
        metaChips: ["按需调用"],
        provenanceBadge: s.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: false,
      },
    });
  }

  for (const h of blueprint.harness_policy_matrix.hooks) {
    const bpPath = `$.harness_policy_matrix.hooks[id=${h.id}]`;
    nodes.push({
      id: h.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "hook",
        cardVariant: "flowchart_harness",
        entityId: h.id,
        blueprintPath: bpPath,
        stepBadge: "安全护栏",
        kindLabel: "确定性 Hook",
        label: h.action,
        subtitle: `运行阶段：${h.event} · 拦截规则：${h.matcher}`,
        metaChips: [h.enabled ? "已启用" : "已停用"],
        provenanceBadge: h.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: !h.enabled,
      },
    });
  }

  if (includeRoleToolLayer) {
    const toolKindMap: Record<string, string> = {
      local_script: "本地脚本",
      external_api: "外部服务",
      mcp: "MCP 工具",
      builtin: "内置工具",
    };
    for (const tool of blueprint.topology.tools) {
      const bpPath = `$.topology.tools[id=${tool.id}]`;
      nodes.push({
        id: tool.id,
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "tool",
          cardVariant: "standard",
          entityId: tool.id,
          blueprintPath: bpPath,
          kindLabel: toolKindMap[tool.kind] ?? "工具能力",
          label: tool.name,
          subtitle: tool.description || `${toolKindMap[tool.kind] ?? tool.kind}`,
          metaChips: [tool.server_name ? `MCP: ${tool.server_name}` : toolKindMap[tool.kind] ?? tool.kind],
          provenanceBadge: resolveDriftFlag(driftReport, bpPath) ? "drifted" : tool.provenance,
          changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
          dashed: tool.provenance === "ai_inferred",
          permissionDot: permByToolId.get(tool.id),
        },
      });
    }
  }

  for (const agent of agents) {
    for (const sId of agent.skill_refs) {
      edges.push({
        id: `ef-${agent.id}-${sId}`,
        source: agent.id,
        target: sId,
        label: "加载技能",
        type: "smoothstep",
        ...makeEdgeStyle("skill_load"),
      });
    }
    if (includeRoleToolLayer) {
      for (const tId of agent.tool_refs) {
        edges.push({
          id: `ef-${agent.id}-${tId}`,
          source: agent.id,
          target: tId,
          type: "smoothstep",
          ...makeEdgeStyle("tool_invoke"),
        });
      }
    }
    for (const h of blueprint.harness_policy_matrix.hooks) {
      edges.push({
        id: `ef-${agent.id}-${h.id}`,
        source: agent.id,
        target: h.id,
        label: "受安全钩子校验",
        type: "smoothstep",
        ...makeEdgeStyle("conditional"),
      });
    }
  }

  return { nodes, edges };
}

export function blueprintToGraph(params: {
  blueprint: Blueprint;
  bindingLock: BindingLock | null;
  driftReport: DriftReport | null;
  pendingChangeSet: ChangeSet | null;
  mode: GraphMode;
  collapsedNodeIds: Record<string, boolean>;
  includeTools?: boolean;
  viewScope?: ArchScope;
  drillSkillId?: string | null;
  includeRoleToolLayer?: boolean;
  expandInlineRefs?: boolean;
}): { nodes: StudioFlowNode[]; edges: Edge[] } {
  const {
    blueprint,
    bindingLock,
    driftReport,
    pendingChangeSet,
    mode,
    collapsedNodeIds,
    includeTools = true,
    viewScope = "detail",
    drillSkillId = null,
    includeRoleToolLayer = false,
    expandInlineRefs = false,
  } = params;

  if (viewScope === "flowchart") {
    const fc = buildOverallFlowchart({
      blueprint,
      bindingLock,
      driftReport,
      pendingChangeSet,
      includeRoleToolLayer,
    });
    if (expandInlineRefs) {
      for (const n of fc.nodes) {
        if (n.data.cardVariant.startsWith("flowchart_")) {
          n.data.expandInlineRefs = true;
        }
      }
    }
    return fc;
  }

  const nodes: StudioFlowNode[] = [];
  const edges: Edge[] = [];

  const permByToolId = new Map<string, "allow" | "allow_with_approval" | "deny">();
  for (const perm of blueprint.harness_policy_matrix.tool_permissions) {
    permByToolId.set(perm.tool_id, perm.access);
  }

  // 1. Agents
  for (const agent of blueprint.topology.agents) {
    const bpPath = `$.topology.agents[id=${agent.id}]`;
    const isDrifted = resolveDriftFlag(driftReport, bpPath);
    const isCollapsed = Boolean(collapsedNodeIds[agent.id]);
    const visibleToolRefs = includeTools ? agent.tool_refs.length : 0;
    const childCount = agent.skill_refs.length + visibleToolRefs + agent.subagent_refs.length;

    const kindLabelMap: Record<string, string> = {
      router: "路由分发角色",
      autonomous_loop: "主执行导演",
      subagent: "独立子智能体",
      worker: "执行 Worker",
    };

    const metaChips: string[] = [];
    if (!includeTools && agent.tool_refs.length > 0) {
      metaChips.push(`调用 ${agent.tool_refs.length} 个工具`);
    } else {
      metaChips.push(`上限 ${blueprint.harness_policy_matrix.budget_and_recovery.max_turns} 轮`);
    }
    if (agent.subagent_refs.length > 0) {
      metaChips.push(`协作 ${agent.subagent_refs.length} 个下游角色`);
    }

    nodes.push({
      id: agent.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "agent",
        cardVariant: "standard",
        entityId: agent.id,
        blueprintPath: bpPath,
        kindLabel: kindLabelMap[agent.kind] ?? "智能体角色",
        label: agent.name,
        subtitle: agent.system_prompt_summary || `内部协调角色 · ${kindLabelMap[agent.kind] ?? agent.kind}`,
        metaChips,
        provenanceBadge: isDrifted ? "drifted" : agent.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: agent.provenance === "ai_inferred",
        collapsible: mode === "tree" && childCount > 0,
        collapsed: isCollapsed,
        hasHiddenChildren: mode === "tree" && isCollapsed && childCount > 0,
      },
    });
  }

  const hiddenTargets = new Set<string>();
  if (mode === "tree") {
    for (const agent of blueprint.topology.agents) {
      if (collapsedNodeIds[agent.id]) {
        agent.skill_refs.forEach((id) => hiddenTargets.add(id));
        agent.tool_refs.forEach((id) => hiddenTargets.add(id));
        agent.subagent_refs.forEach((id) => hiddenTargets.add(id));
      }
    }
  }

  // 2. Skills
  for (const skill of blueprint.topology.skills) {
    if (drillSkillId && skill.id === drillSkillId) continue;
    if (hiddenTargets.has(skill.id)) continue;
    const bpPath = `$.topology.skills[id=${skill.id}]`;
    const isDrifted = resolveDriftFlag(driftReport, bpPath);
    const isLazy = skill.trigger_mode === "progressive_disclosure";
    const ext = skill.unknown_extensions as Record<string, unknown> | undefined;
    const displayNameZh = readExtString(ext, "display_name_zh");
    const summaryZh = readExtString(ext, "summary_zh");

    nodes.push({
      id: skill.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "skill",
        cardVariant: "standard",
        entityId: skill.id,
        blueprintPath: bpPath,
        kindLabel: "技能入口",
        label: displayNameZh ? `${displayNameZh} (${skill.name})` : skill.name,
        subtitle: summaryZh || translateTriggerCondition(skill.trigger_condition) || skill.description,
        metaChips: [isLazy ? "按需渐进加载" : "常驻加载"],
        provenanceBadge: isDrifted ? "drifted" : skill.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: isLazy || skill.provenance === "ai_inferred",
      },
    });
  }

  // 3. Tools
  if (includeTools) {
    for (const tool of blueprint.topology.tools) {
      if (hiddenTargets.has(tool.id)) continue;
      const bpPath = `$.topology.tools[id=${tool.id}]`;
      const isDrifted = resolveDriftFlag(driftReport, bpPath);
      const kindMap: Record<string, string> = {
        local_script: "本地脚本",
        external_api: "外部接口",
        mcp: "MCP 服务",
        builtin: "运行命令",
      };
      nodes.push({
        id: tool.id,
        type: "studioNode",
        position: { x: 0, y: 0 },
        data: {
          entityKind: "tool",
          cardVariant: "standard",
          entityId: tool.id,
          blueprintPath: bpPath,
          kindLabel: kindMap[tool.kind] ?? "工具能力",
          label: tool.name,
          subtitle: tool.description || `${kindMap[tool.kind] ?? tool.kind}`,
          metaChips: [tool.server_name ? `MCP: ${tool.server_name}` : kindMap[tool.kind] ?? tool.kind],
          provenanceBadge: isDrifted ? "drifted" : tool.provenance,
          changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
          dashed: tool.provenance === "ai_inferred",
          permissionDot: permByToolId.get(tool.id),
        },
      });
    }
  }

  // 4. Hooks
  for (const hook of blueprint.harness_policy_matrix.hooks) {
    const bpPath = `$.harness_policy_matrix.hooks[id=${hook.id}]`;
    const isDrifted = resolveDriftFlag(driftReport, bpPath);
    const binding = findBinding(bindingLock, bpPath);
    nodes.push({
      id: hook.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "hook",
        cardVariant: "standard",
        entityId: hook.id,
        blueprintPath: bpPath,
        kindLabel: "安全钩子",
        label: hook.action,
        subtitle: `触发时机：${hook.event} · 匹配：${hook.matcher}`,
        metaChips: [binding ? "代码锚定" : "运行期钩子"],
        provenanceBadge: isDrifted ? "drifted" : hook.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: !hook.enabled || hook.provenance === "ai_inferred",
      },
    });
  }

  // 5. Subflows
  for (const flow of blueprint.topology.subflows) {
    const bpPath = `$.topology.subflows[id=${flow.id}]`;
    const isDrifted = resolveDriftFlag(driftReport, bpPath);
    const ext = flow.unknown_extensions as Record<string, unknown> | undefined;
    const summaryZh = readExtString(ext, "summary_zh");
    const flowKindLabel: Record<string, string> = {
      conditional: "条件分支",
      sequential: "顺序流程",
      sequential_with_retry: "可重试流水线",
      loop: "质检回修环",
      parallel: "并行流程",
    };
    nodes.push({
      id: flow.id,
      type: "studioNode",
      position: { x: 0, y: 0 },
      data: {
        entityKind: "subflow",
        cardVariant: "standard",
        entityId: flow.id,
        blueprintPath: bpPath,
        kindLabel: flowKindLabel[flow.kind] ?? "执行流程",
        label: flow.name || flow.id,
        subtitle:
          summaryZh ||
          (flow.steps.length > 0
            ? flow.steps
                .slice(0, 2)
                .map((s) => (typeof s === "string" ? s : s.name))
                .join(" → ")
            : flowKindLabel[flow.kind] ?? "执行流程"),
        metaChips: [
          `${flow.steps.length} 个步骤`,
          ...(flow.max_retries > 0 ? [`最多重试 ${flow.max_retries} 次`] : []),
        ],
        provenanceBadge: isDrifted ? "drifted" : flow.provenance,
        changeBadge: resolveChangeBadge(pendingChangeSet, bpPath),
        dashed: flow.provenance === "ai_inferred",
      },
    });
  }

  const nodeIds = new Set(nodes.map((n) => n.id));

  if (mode === "tree") {
    const assignedTools = new Set<string>();
    const agentListReversed = [...blueprint.topology.agents].reverse();

    const toolOwner = new Map<string, string>();
    for (const agent of agentListReversed) {
      if (collapsedNodeIds[agent.id]) continue;
      for (const tId of agent.tool_refs) {
        if (!toolOwner.has(tId) && nodeIds.has(tId)) {
          toolOwner.set(tId, agent.id);
        }
      }
    }

    for (const agent of blueprint.topology.agents) {
      if (collapsedNodeIds[agent.id]) continue;
      for (const sId of agent.skill_refs) {
        if (!nodeIds.has(sId)) continue;
        edges.push({
          id: `e-tree-${agent.id}-${sId}`,
          source: agent.id,
          target: sId,
          type: "smoothstep",
          ...makeEdgeStyle("skill_load"),
        });
      }
      for (const tId of agent.tool_refs) {
        if (!nodeIds.has(tId) || toolOwner.get(tId) !== agent.id || assignedTools.has(tId)) continue;
        assignedTools.add(tId);
        edges.push({
          id: `e-tree-${agent.id}-${tId}`,
          source: agent.id,
          target: tId,
          type: "smoothstep",
          ...makeEdgeStyle("tool_invoke"),
        });
      }
      for (const subId of agent.subagent_refs) {
        if (!nodeIds.has(subId)) continue;
        edges.push({
          id: `e-tree-${agent.id}-${subId}`,
          source: agent.id,
          target: subId,
          type: "smoothstep",
          ...makeEdgeStyle("handoff"),
        });
      }
    }

    const connectedSubflows = new Set<string>();
    for (const edge of blueprint.topology.edges) {
      if (
        nodeIds.has(edge.source) &&
        nodeIds.has(edge.target) &&
        (edge.target.startsWith("subflow_") || edge.source.startsWith("subflow_")) &&
        edge.kind !== "fallback"
      ) {
        if (edge.target.startsWith("subflow_") && !connectedSubflows.has(edge.target)) {
          connectedSubflows.add(edge.target);
          edges.push({
            id: `e-tree-flow-${edge.id}`,
            source: edge.source,
            target: edge.target,
            type: "smoothstep",
            ...makeEdgeStyle(edge.kind),
          });
        }
      }
    }

    const primaryAgent = blueprint.topology.agents[0];
    if (primaryAgent) {
      for (const flow of blueprint.topology.subflows) {
        if (!connectedSubflows.has(flow.id) && nodeIds.has(flow.id)) {
          edges.push({
            id: `e-tree-subflow-${primaryAgent.id}-${flow.id}`,
            source: primaryAgent.id,
            target: flow.id,
            type: "smoothstep",
            ...makeEdgeStyle("conditional"),
          });
        }
      }
      if (!collapsedNodeIds[primaryAgent.id]) {
        for (const hook of blueprint.harness_policy_matrix.hooks) {
          edges.push({
            id: `e-tree-hook-${primaryAgent.id}-${hook.id}`,
            source: primaryAgent.id,
            target: hook.id,
            type: "smoothstep",
            label: hook.event,
            ...makeEdgeStyle("conditional"),
          });
        }
      }
    }
  } else {
    for (const edge of blueprint.topology.edges) {
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
      const showLabel = edge.kind !== "tool_invoke";
      edges.push({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: showLabel ? shortenEdgeLabel(edge.condition, edge.kind) : undefined,
        type: "smoothstep",
        ...makeEdgeStyle(edge.kind),
      });
    }

    if (blueprint.topology.edges.length === 0) {
      for (const agent of blueprint.topology.agents) {
        for (const sId of agent.skill_refs) {
          if (!nodeIds.has(sId)) continue;
          edges.push({
            id: `e-flow-${agent.id}-${sId}`,
            source: agent.id,
            target: sId,
            label: "加载技能",
            type: "smoothstep",
            ...makeEdgeStyle("skill_load"),
          });
        }
        for (const tId of agent.tool_refs) {
          if (!nodeIds.has(tId)) continue;
          edges.push({
            id: `e-flow-${agent.id}-${tId}`,
            source: agent.id,
            target: tId,
            type: "smoothstep",
            ...makeEdgeStyle("tool_invoke"),
          });
        }
      }
      for (const hook of blueprint.harness_policy_matrix.hooks) {
        const firstTool = includeTools ? blueprint.topology.tools[0] : undefined;
        const sourceId = firstTool?.id ?? blueprint.topology.agents[0]?.id;
        if (sourceId && nodeIds.has(sourceId)) {
          edges.push({
            id: `e-flow-guard-${sourceId}-${hook.id}`,
            source: sourceId,
            target: hook.id,
            label: hook.event,
            type: "smoothstep",
            ...makeEdgeStyle("conditional"),
          });
        }
      }
    }
  }

  return { nodes, edges };
}

function getNodeDims(node: StudioFlowNode): { width: number; height: number } {
  if (node.data.cardVariant.startsWith("macro_")) {
    return { width: MACRO_CARD_WIDTH, height: MACRO_CARD_HEIGHT };
  }
  if (node.data.cardVariant.startsWith("flowchart_")) {
    return {
      width: FLOWCHART_CARD_WIDTH,
      height: node.data.expandInlineRefs ? FLOWCHART_EXPANDED_HEIGHT : FLOWCHART_CARD_HEIGHT,
    };
  }
  if (node.data.groupZone === "deps") {
    return { width: DEPS_CARD_WIDTH, height: DEPS_CARD_HEIGHT };
  }
  return { width: NODE_CARD_WIDTH, height: NODE_CARD_HEIGHT };
}

async function runElkPass(
  nodesSubset: StudioFlowNode[],
  edgesSubset: Edge[],
  layoutOptions: Record<string, string>,
  savedLayout?: Layout | null,
  allowSaved = false,
): Promise<{
  placedNodes: StudioFlowNode[];
  routedEdges: Edge[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}> {
  if (nodesSubset.length === 0) {
    return { placedNodes: [], routedEdges: [], bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 } };
  }

  const elkGraph = {
    id: "root",
    layoutOptions,
    children: nodesSubset.map((n) => ({ id: n.id, ...getNodeDims(n) })),
    edges: edgesSubset.map((e) => {
      const labelText = typeof e.label === "string" ? e.label.trim() : "";
      return {
        id: e.id,
        sources: [e.source],
        targets: [e.target],
        ...(labelText
          ? {
              labels: [
                {
                  text: labelText,
                  width: Math.max(44, labelText.length * 11 + 12),
                  height: 22,
                },
              ],
            }
          : {}),
      };
    }),
  };

  const laidOut = (await elk.layout(elkGraph as Parameters<typeof elk.layout>[0])) as {
    children?: Array<{ id: string; x?: number; y?: number }>;
    edges?: Array<{
      id: string;
      sections?: Array<{
        startPoint?: { x: number; y: number };
        bendPoints?: Array<{ x: number; y: number }>;
        endPoint?: { x: number; y: number };
      }>;
      labels?: Array<{ x?: number; y?: number; width?: number; height?: number }>;
    }>;
  };
  const posById = new Map<string, { x: number; y: number }>();
  for (const child of laidOut.children ?? []) {
    posById.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const placedNodes = nodesSubset.map((n) => {
    const saved = allowSaved ? savedLayout?.nodes?.[n.id] : undefined;
    const autoPos = posById.get(n.id) ?? { x: 0, y: 0 };
    const useSaved = allowSaved && saved && typeof saved.x === "number" && typeof saved.y === "number";
    const pos = useSaved ? { x: saved.x, y: saved.y } : autoPos;
    const dims = getNodeDims(n);
    minX = Math.min(minX, pos.x);
    maxX = Math.max(maxX, pos.x + dims.width);
    minY = Math.min(minY, pos.y);
    maxY = Math.max(maxY, pos.y + dims.height);
    return { ...n, position: pos };
  });

  const elkEdgeMap = new Map((laidOut.edges ?? []).map((ee) => [ee.id, ee]));
  const usingAnySaved =
    allowSaved &&
    placedNodes.some((n) => {
      const s = savedLayout?.nodes?.[n.id];
      return s && typeof s.x === "number";
    });

  const routedEdges = edgesSubset.map((e) => {
    if (usingAnySaved) return e;
    const ee = elkEdgeMap.get(e.id);
    const sec = ee?.sections?.[0];
    if (!sec?.startPoint || !sec?.endPoint) return e;
    const elkPoints = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
    const lbl = ee?.labels?.[0];
    const elkLabelCenter =
      lbl && typeof lbl.x === "number" && typeof lbl.y === "number"
        ? { x: lbl.x + (lbl.width ?? 0) / 2, y: lbl.y + (lbl.height ?? 0) / 2 }
        : undefined;
    return {
      ...e,
      type: "elk",
      data: {
        ...(e.data ?? {}),
        elkPoints,
        elkLabelCenter,
      },
    };
  });

  return {
    placedNodes,
    routedEdges,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
  };
}

export async function computeAutoLayoutWithEdges(
  nodes: StudioFlowNode[],
  edges: Edge[],
  mode: GraphMode,
  savedLayout: Layout | null,
  forceAutoLayout = false,
  viewScope: ArchScope = "detail",
  flowDirection: FlowDirection = "RIGHT",
): Promise<{ nodes: StudioFlowNode[]; edges: Edge[] }> {
  if (nodes.length === 0) return { nodes: [], edges };

  const isFlowchart = viewScope === "flowchart";
  const flowchartOptions: Record<string, string> = {
    "elk.algorithm": "layered",
    "elk.direction": flowDirection,
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.layered.cycleBreaking.strategy": "DEPTH_FIRST",
    "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE",
    "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "elk.layered.edgeLabels.sideSelection": "SMART_DOWN",
    "elk.spacing.nodeNode": "32",
    "elk.layered.spacing.nodeNodeBetweenLayers": "38",
    "elk.spacing.edgeNode": "18",
    "elk.spacing.edgeEdge": "14",
    "elk.layered.spacing.edgeNodeBetweenLayers": "14",
  };

  const depsNodes = isFlowchart ? nodes.filter((n) => n.data.groupZone === "deps") : [];
  if (isFlowchart && depsNodes.length > 0) {
    const depIdSet = new Set(depsNodes.map((n) => n.id));
    const flowNodes = nodes.filter((n) => !depIdSet.has(n.id));
    const flowEdges = edges.filter((e) => !depIdSet.has(e.source) && !depIdSet.has(e.target));
    const depsEdges = edges.filter((e) => depIdSet.has(e.source) && depIdSet.has(e.target));

    const flowPass = await runElkPass(flowNodes, flowEdges, flowchartOptions);
    const depsPass = await runElkPass(depsNodes, depsEdges, {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": "26",
      "elk.layered.spacing.nodeNodeBetweenLayers": "52",
      "elk.spacing.edgeNode": "20",
      "elk.spacing.edgeEdge": "14",
      "elk.layered.spacing.edgeNodeBetweenLayers": "22",
    });

    const flowCenterX = (flowPass.bounds.minX + flowPass.bounds.maxX) / 2;
    const depsCenterX = (depsPass.bounds.minX + depsPass.bounds.maxX) / 2;
    const offsetX = Math.round(flowCenterX - depsCenterX);
    const offsetY = Math.round(flowPass.bounds.maxY + 88 - depsPass.bounds.minY);

    const shiftedDepsNodes = depsPass.placedNodes.map((n) => ({
      ...n,
      position: { x: n.position.x + offsetX, y: n.position.y + offsetY },
    }));
    const shiftedDepsEdges = depsPass.routedEdges.map((e) => {
      const data = e.data as {
        elkPoints?: Array<{ x: number; y: number }>;
        elkLabelCenter?: { x: number; y: number };
      } | undefined;
      if (!data?.elkPoints) return e;
      return {
        ...e,
        data: {
          ...data,
          elkPoints: data.elkPoints.map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })),
          ...(data.elkLabelCenter
            ? { elkLabelCenter: { x: data.elkLabelCenter.x + offsetX, y: data.elkLabelCenter.y + offsetY } }
            : {}),
        },
      };
    });

    return {
      nodes: [...flowPass.placedNodes, ...shiftedDepsNodes],
      edges: [...flowPass.routedEdges, ...shiftedDepsEdges],
    };
  }

  const layoutOptions: Record<string, string> = isFlowchart
    ? flowchartOptions
    : mode === "tree"
      ? {
          "elk.algorithm": "layered",
          "elk.direction": flowDirection,
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
          "elk.spacing.nodeNode": "36",
          "elk.layered.spacing.nodeNodeBetweenLayers": flowDirection === "RIGHT" ? "96" : "72",
          "elk.spacing.edgeNode": "24",
          "elk.spacing.edgeEdge": "18",
          "elk.layered.spacing.edgeNodeBetweenLayers": "26",
        }
      : {
          "elk.algorithm": "layered",
          "elk.direction": flowDirection,
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
          "elk.layered.edgeLabels.sideSelection": "SMART_DOWN",
          "elk.spacing.nodeNode": "42",
          "elk.layered.spacing.nodeNodeBetweenLayers": flowDirection === "RIGHT" ? "96" : "72",
          "elk.spacing.edgeNode": "24",
          "elk.spacing.edgeEdge": "18",
          "elk.layered.spacing.edgeNodeBetweenLayers": "28",
        };

  const singlePass = await runElkPass(nodes, edges, layoutOptions, savedLayout, !isFlowchart && !forceAutoLayout);
  return { nodes: singlePass.placedNodes, edges: singlePass.routedEdges };
}

export async function computeAutoLayout(
  nodes: StudioFlowNode[],
  edges: Edge[],
  mode: GraphMode,
  savedLayout: Layout | null,
  forceAutoLayout = false,
  viewScope: ArchScope = "detail",
  flowDirection: FlowDirection = "RIGHT",
): Promise<StudioFlowNode[]> {
  const res = await computeAutoLayoutWithEdges(nodes, edges, mode, savedLayout, forceAutoLayout, viewScope, flowDirection);
  return res.nodes;
}

export function computeSpotlightNeighbors(
  selectedId: string | null,
  edges: Edge[],
  nodes: StudioFlowNode[] = [],
): Set<string> | null {
  if (!selectedId) return null;
  const set = new Set<string>([selectedId]);
  for (const e of edges) {
    if (e.source === selectedId) set.add(e.target);
    if (e.target === selectedId) set.add(e.source);
  }
  for (const n of nodes) {
    const related = n.data.relatedIds ?? [];
    if (n.id === selectedId) {
      related.forEach((id) => set.add(id));
    } else if (related.includes(selectedId)) {
      set.add(n.id);
    }
  }
  return set;
}
