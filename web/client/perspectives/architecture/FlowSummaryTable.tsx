import type { Edge } from "@xyflow/react";
import { ArrowRight, Bot, CheckCircle2, CornerDownRight, RotateCcw, ShieldCheck, Wrench } from "lucide-react";
import { useMemo } from "react";
import type { Blueprint } from "@/api/types";
import { cn } from "@/lib/utils";
import type { SelectedEntity } from "@/stores/workbench-store";
import type { StudioFlowNode } from "./graph-mapper";

interface FlowSummaryTableProps {
  blueprint: Blueprint;
  nodes: StudioFlowNode[];
  edges: Edge[];
  selectedEntity: SelectedEntity | null;
  onSelectEntity: (entity: SelectedEntity) => void;
  onOpenHarness: () => void;
}

function getRowRank(node: StudioFlowNode): number {
  const variant = node.data.cardVariant;
  const badge = node.data.stepBadge ?? "";
  if (variant === "flowchart_skill") return 0;
  if (variant === "flowchart_harness") return 2;
  if (variant === "flowchart_delivery") return 3;
  if (badge.startsWith("支线")) return 4;
  return 1;
}

function getToneClasses(node: StudioFlowNode): { badge: string; label: string; dot: string } {
  const variant = node.data.cardVariant;
  const badge = node.data.stepBadge ?? "";
  if (variant === "flowchart_skill") {
    return {
      badge: "bg-emerald-600 text-white",
      label: "入口起点",
      dot: "bg-emerald-600",
    };
  }
  if (variant === "flowchart_harness") {
    return {
      badge: "bg-amber-600 text-white",
      label: "质量门禁",
      dot: "bg-amber-600",
    };
  }
  if (variant === "flowchart_delivery") {
    return {
      badge: "bg-blue-600 text-white",
      label: "清洁交付",
      dot: "bg-blue-600",
    };
  }
  if (badge.startsWith("支线")) {
    return {
      badge: "bg-slate-600/12 text-slate-700 dark:text-slate-300",
      label: "独立支线",
      dot: "bg-slate-500",
    };
  }
  return {
    badge: "bg-violet-600/12 text-violet-800 dark:text-violet-300",
    label: "核心主线",
    dot: "bg-violet-600",
  };
}

/**
 * Renders the simplified, logic-first single-table overview of the workflow blueprint.
 * Reuses already-mapped flow nodes and edges from `blueprintToGraph` so labels stay in sync.
 */
export function FlowSummaryTable({
  blueprint,
  nodes,
  edges,
  selectedEntity,
  onSelectEntity,
  onOpenHarness,
}: FlowSummaryTableProps) {
  const rows = useMemo(() => {
    const flowOnly = nodes.filter((n) => n.data.groupZone === "flow" || !n.data.groupZone);
    return [...flowOnly].sort((a, b) => {
      const ra = getRowRank(a);
      const rb = getRowRank(b);
      if (ra !== rb) return ra - rb;
      return (a.data.stepBadge ?? a.data.label).localeCompare(b.data.stepBadge ?? b.data.label, "zh-CN");
    });
  }, [nodes]);

  const nodeById = useMemo(() => new Map(rows.map((n) => [n.id, n])), [rows]);

  const edgesBySource = useMemo(() => {
    const map = new Map<string, Edge[]>();
    for (const e of edges) {
      if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
      const list = map.get(e.source) ?? [];
      list.push(e);
      map.set(e.source, list);
    }
    return map;
  }, [edges, nodeById]);

  const primarySkill = blueprint.topology.skills[0];
  const skillExt = primarySkill?.unknown_extensions as Record<string, unknown> | undefined;
  const projectTitle =
    primarySkill?.name ||
    (typeof skillExt?.display_name_zh === "string" && skillExt.display_name_zh) ||
    blueprint.topology.agents[0]?.name ||
    "工作流";
  const projectSummary =
    (typeof skillExt?.summary_zh === "string" && skillExt.summary_zh) ||
    primarySkill?.description ||
    "";
  const audit = blueprint.harness_engineering;

  return (
    <div className="h-full w-full overflow-auto bg-background/60 p-5 md:p-7">
      <div className="mx-auto max-w-[1160px] space-y-4">
        {/* Clean Header Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 shadow-2xs">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[17px] font-bold tracking-tight text-foreground">{projectTitle} · 流程一览表</h2>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11.5px] font-medium text-muted-foreground">
                共 {rows.length} 个环节 · {blueprint.topology.tools.length} 个工具
              </span>
            </div>
            {projectSummary ? (
              <p className="text-[13px] leading-relaxed text-muted-foreground">{projectSummary}</p>
            ) : null}
          </div>

          {audit ? (
            <button
              type="button"
              onClick={onOpenHarness}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-[12.5px] font-semibold text-amber-800 transition-colors hover:bg-amber-500/18 dark:text-amber-300 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Harness 护栏体检：{audit.overall_score} 分 ({audit.qualified_count}/5 达标)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {/* Single Clear Step Table */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-muted/45 text-[12px] font-semibold text-muted-foreground">
                  <th className="w-[152px] px-4 py-3">步骤定位</th>
                  <th className="w-[196px] px-4 py-3">阶段名称</th>
                  <th className="min-w-[280px] px-4 py-3">这一步做什么（核心逻辑与规范）</th>
                  <th className="w-[186px] px-4 py-3">角色与工具</th>
                  <th className="w-[228px] px-4 py-3">流向与结果</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80 text-[13px]">
                {rows.map((node) => {
                  const tone = getToneClasses(node);
                  const outEdges = edgesBySource.get(node.id) ?? [];
                  const isSelected = selectedEntity?.id === node.id;
                  const isBranch = getRowRank(node) === 4;

                  return (
                    <tr
                      key={node.id}
                      onClick={() =>
                        onSelectEntity({
                          kind: node.data.entityKind,
                          id: node.data.entityId,
                          blueprintPath: node.data.blueprintPath,
                          label: node.data.label,
                        })
                      }
                      className={cn(
                        "align-top transition-colors cursor-pointer",
                        isSelected ? "bg-primary/6" : "hover:bg-muted/35",
                      )}
                    >
                      {/* Col 1: Step Badge */}
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-bold tracking-tight whitespace-nowrap",
                            tone.badge,
                          )}
                        >
                          {node.data.cardVariant === "flowchart_harness" ? (
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          ) : node.data.cardVariant === "flowchart_delivery" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          ) : isBranch ? (
                            <CornerDownRight className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <span className={cn("h-2 w-2 rounded-full", tone.dot)} />
                          )}
                          {node.data.stepBadge ?? tone.label}
                        </span>
                      </td>

                      {/* Col 2: Stage Name */}
                      <td className="px-4 py-3.5">
                        <div className="font-bold leading-snug text-foreground">{node.data.label}</div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {node.data.metaChips.slice(0, 2).map((chip) => (
                            <span
                              key={chip}
                              className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      </td>

                      {/* Col 3: Plain Description */}
                      <td className="px-4 py-3.5 leading-relaxed text-foreground/85">{node.data.subtitle}</td>

                      {/* Col 4: Roles & Tools */}
                      <td className="px-4 py-3.5">
                        {node.data.inlineRefs && node.data.inlineRefs.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {node.data.inlineRefs.map((ref) => {
                              const RefIcon = ref.kind === "agent" ? Bot : Wrench;
                              return (
                                <button
                                  key={ref.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectEntity({
                                      kind: ref.kind,
                                      id: ref.id,
                                      blueprintPath: ref.blueprintPath,
                                      label: ref.label,
                                    });
                                  }}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors cursor-pointer",
                                    ref.kind === "agent"
                                      ? "bg-blue-500/12 text-blue-700 hover:bg-blue-500/20 dark:text-blue-300"
                                      : "bg-slate-500/12 text-slate-700 hover:bg-slate-500/20 dark:text-slate-300",
                                  )}
                                >
                                  <RefIcon className="h-3 w-3 shrink-0" />
                                  <span>{ref.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-[12px] text-muted-foreground">按流程规则执行</span>
                        )}
                      </td>

                      {/* Col 5: Routing & Outcomes */}
                      <td className="px-4 py-3.5">
                        {outEdges.length > 0 ? (
                          <div className="space-y-1.5">
                            {outEdges.map((edge) => {
                              const targetNode = nodeById.get(edge.target);
                              const isFallback =
                                (edge.data as { edgeKind?: string } | undefined)?.edgeKind === "fallback" ||
                                edge.style?.stroke === "#dc2626";
                              const isConditional = !isFallback && edge.style?.stroke === "#d97706";
                              const edgeLabel = typeof edge.label === "string" ? edge.label.trim() : "";
                              return (
                                <div
                                  key={edge.id}
                                  className={cn(
                                    "flex items-start gap-1.5 rounded-lg px-2 py-1 text-[12px]",
                                    isFallback
                                      ? "bg-red-500/10 text-red-700 dark:text-red-300"
                                      : isConditional
                                        ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                        : "bg-blue-500/8 text-foreground/90",
                                  )}
                                >
                                  {isFallback ? (
                                    <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                  ) : isConditional ? (
                                    <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                                  ) : (
                                    <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                                  )}
                                  <span className="leading-snug">
                                    {edgeLabel ? <strong className="font-semibold">{edgeLabel} → </strong> : null}
                                    {targetNode?.data.label ?? edge.target}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            流程终点 · 直接交付
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
