import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
  type Edge,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { Focus, Layers, PanelRight, Sparkles, Table2, Workflow } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BindingLock, Blueprint, ChangeSet, DriftReport, Layout } from "@/api/types";
import { Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";
import { ElkRoutedEdge } from "./ElkRoutedEdge";
import { FlowSummaryTable } from "./FlowSummaryTable";
import {
  DEPS_CARD_HEIGHT,
  DEPS_CARD_WIDTH,
  FLOWCHART_CARD_HEIGHT,
  FLOWCHART_CARD_WIDTH,
  MACRO_CARD_HEIGHT,
  MACRO_CARD_WIDTH,
  NODE_CARD_HEIGHT,
  NODE_CARD_WIDTH,
  blueprintToGraph,
  computeAutoLayoutWithEdges,
  computeSpotlightNeighbors,
  type StudioFlowNode,
} from "./graph-mapper";
import { StudioNodeCard } from "./StudioNodeCard";

const nodeTypes: NodeTypes = {
  studioNode: StudioNodeCard,
};

const edgeTypes: EdgeTypes = {
  elk: ElkRoutedEdge,
};

interface ArchitectureCanvasProps {
  blueprint: Blueprint;
  bindingLock: BindingLock | null;
  driftReport: DriftReport | null;
  pendingChangeSet: ChangeSet | null;
  layout: Layout | null;
  onSaveLayout: (nextLayout: Layout) => void;
}

function ArchitectureCanvasInner({
  blueprint,
  bindingLock,
  driftReport,
  pendingChangeSet,
  layout,
  onSaveLayout,
}: ArchitectureCanvasProps) {
  const archScope = useWorkbenchStore((s) => s.archScope);
  const drillSkillId = useWorkbenchStore((s) => s.drillSkillId);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);

  const graphMode = useWorkbenchStore((s) => s.graphMode);
  const flowDirection = useWorkbenchStore((s) => s.flowDirection);
  const setFlowDirection = useWorkbenchStore((s) => s.setFlowDirection);
  const showUnifiedDeps = useWorkbenchStore((s) => s.showUnifiedDeps);
  const setShowUnifiedDeps = useWorkbenchStore((s) => s.setShowUnifiedDeps);
  const inspectorOpen = useWorkbenchStore((s) => s.inspectorOpen);
  const setInspectorOpen = useWorkbenchStore((s) => s.setInspectorOpen);
  const selectedEntity = useWorkbenchStore((s) => s.selectedEntity);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);
  const spotlightEnabled = useWorkbenchStore((s) => s.spotlightEnabled);
  const toggleSpotlight = useWorkbenchStore((s) => s.toggleSpotlight);
  const collapsedNodeIds = useWorkbenchStore((s) => s.collapsedNodeIds);

  const { fitView } = useReactFlow();
  const canvasBoxRef = useRef<HTMLDivElement>(null);

  const [nodes, setNodes] = useState<StudioFlowNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [layoutSeq, setLayoutSeq] = useState(0);
  const [displayView, setDisplayView] = useState<"flow" | "table">("flow");

  const totalTools = blueprint.topology.tools.length;
  const totalDepsCount =
    blueprint.topology.agents.length + totalTools + blueprint.harness_policy_matrix.hooks.length;
  const effectiveIncludeDeps = showUnifiedDeps ?? false;

  const runFitView = useCallback(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void fitView({
          padding: 0.08,
          maxZoom: 1.08,
          duration: 180,
        });
      });
    });
    setTimeout(() => {
      void fitView({
        padding: 0.08,
        maxZoom: 1.08,
        duration: 160,
      });
    }, 160);
  }, [fitView]);

  const rawGraph = useMemo(
    () =>
      blueprintToGraph({
        blueprint,
        bindingLock,
        driftReport,
        pendingChangeSet,
        mode: graphMode,
        collapsedNodeIds,
        includeTools: false,
        includeRoleToolLayer: false,
        expandInlineRefs: effectiveIncludeDeps,
        viewScope: archScope,
        drillSkillId,
      }),
    [
      blueprint,
      bindingLock,
      driftReport,
      pendingChangeSet,
      graphMode,
      collapsedNodeIds,
      effectiveIncludeDeps,
      archScope,
      drillSkillId,
    ],
  );

  useEffect(() => {
    let active = true;
    const forceAuto = layoutSeq > 0 || archScope === "flowchart" || flowDirection === "RIGHT" || !effectiveIncludeDeps;
    void computeAutoLayoutWithEdges(
      rawGraph.nodes,
      rawGraph.edges,
      graphMode,
      layout,
      forceAuto,
      archScope,
      flowDirection,
    ).then((placed) => {
      if (!active) return;
      setNodes(placed.nodes);
      setEdges(placed.edges);
      runFitView();
    });
    return () => {
      active = false;
    };
  }, [rawGraph, graphMode, flowDirection, layout, layoutSeq, effectiveIncludeDeps, archScope, runFitView]);

  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      if (nodes.length === 0) return;
      if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
        void fitView({
          padding: 0.08,
          maxZoom: 1.08,
          duration: 150,
        });
      }, 90);
    });
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [fitView, nodes.length, inspectorOpen]);

  const spotlightSet = useMemo(() => {
    if (!spotlightEnabled || !selectedEntity) return null;
    return computeSpotlightNeighbors(selectedEntity.id, edges, nodes);
  }, [spotlightEnabled, selectedEntity, edges, nodes]);

  const zoneBoxes = useMemo(() => {
    const flowList = nodes.filter((n) => n.data.groupZone === "flow");
    const depsList = nodes.filter((n) => n.data.groupZone === "deps");
    if (flowList.length === 0 || depsList.length === 0) return null;

    const measure = (list: StudioFlowNode[]) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of list) {
        const w = n.data.cardVariant.startsWith("macro_")
          ? MACRO_CARD_WIDTH
          : n.data.cardVariant.startsWith("flowchart_")
            ? FLOWCHART_CARD_WIDTH
            : n.data.groupZone === "deps"
              ? DEPS_CARD_WIDTH
              : NODE_CARD_WIDTH;
        const h = n.data.cardVariant.startsWith("macro_")
          ? MACRO_CARD_HEIGHT
          : n.data.cardVariant.startsWith("flowchart_")
            ? FLOWCHART_CARD_HEIGHT
            : n.data.groupZone === "deps"
              ? DEPS_CARD_HEIGHT
              : NODE_CARD_HEIGHT;
        minX = Math.min(minX, n.position.x);
        maxX = Math.max(maxX, n.position.x + w);
        minY = Math.min(minY, n.position.y);
        maxY = Math.max(maxY, n.position.y + h);
      }
      return {
        x: minX - 8,
        y: minY - 34,
        w: maxX - minX + 16,
        h: maxY - minY + 46,
      };
    };

    return { flow: measure(flowList), deps: measure(depsList) };
  }, [nodes]);

  const styledNodes = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        selected: selectedEntity?.id === n.id,
        style:
          spotlightSet && !spotlightSet.has(n.id)
            ? { opacity: 0.24, transition: "opacity 160ms ease" }
            : { opacity: 1, transition: "opacity 160ms ease" },
      })),
    [nodes, selectedEntity, spotlightSet],
  );

  const styledEdges = useMemo(
    () =>
      edges.map((e) => ({
        ...e,
        style: {
          ...e.style,
          opacity:
            spotlightSet && !(spotlightSet.has(e.source) && spotlightSet.has(e.target)) ? 0.12 : 0.92,
          transition: "opacity 160ms ease",
        },
      })),
    [edges, spotlightSet],
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      {/* Docked Canvas Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Crisp 1-Click Switch: Flowchart Diagram vs Clean Summary Table */}
          <div className="flex items-center rounded-lg border border-border bg-muted p-0.5">
            <button
              type="button"
              onClick={() => {
                setDisplayView("flow");
                runFitView();
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[12.5px] font-semibold transition-colors cursor-pointer",
                displayView === "flow"
                  ? "bg-card text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Workflow className="h-3.5 w-3.5" />
              流程图
            </button>
            <button
              type="button"
              onClick={() => setDisplayView("table")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[12.5px] font-semibold transition-colors cursor-pointer",
                displayView === "table"
                  ? "bg-card text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              一览表
            </button>
          </div>

          {displayView === "flow" ? (
            <>
              {/* Unified Direction Toggle (Default: Horizontal Left -> Right) */}
              <div className="flex items-center rounded-lg border border-border bg-muted p-0.5">
                <button
                  type="button"
                  onClick={() => setFlowDirection("RIGHT")}
                  className={cn(
                    "inline-flex items-center rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                    flowDirection === "RIGHT"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  横向
                </button>
                <button
                  type="button"
                  onClick={() => setFlowDirection("DOWN")}
                  className={cn(
                    "inline-flex items-center rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                    flowDirection === "DOWN"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  竖向
                </button>
              </div>

              {totalDepsCount > 0 ? (
                <Button
                  size="sm"
                  variant={effectiveIncludeDeps ? "secondary" : "outline"}
                  onClick={() => setShowUnifiedDeps(!effectiveIncludeDeps)}
                >
                  <Layers className="h-3.5 w-3.5" />
                  {effectiveIncludeDeps ? "收起角色工具说明" : `展开角色工具 (${totalDepsCount})`}
                </Button>
              ) : null}

              <Button size="sm" variant={spotlightEnabled ? "secondary" : "ghost"} onClick={toggleSpotlight}>
                <Focus className="h-3.5 w-3.5" />
                聚焦关联
              </Button>

              <Button size="sm" variant="ghost" onClick={() => setLayoutSeq((s) => s + 1)}>
                <Sparkles className="h-3.5 w-3.5" />
                居中适配
              </Button>
            </>
          ) : null}
        </div>

        {/* Right: Legend + Inspector Toggle */}
        <div className="flex items-center gap-3">
          {archScope === "flowchart" ? (
            <div className="hidden xl:flex items-center gap-3 text-[12px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> 入口
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-violet-600" /> 主线/支线
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-600" /> 终检护栏
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> 清洁交付
              </span>
            </div>
          ) : null}

          <Button
            size="sm"
            variant={inspectorOpen ? "secondary" : "outline"}
            onClick={() => setInspectorOpen(!inspectorOpen)}
          >
            <PanelRight className="h-3.5 w-3.5" />
            {inspectorOpen ? "收起详情" : "点看详情"}
          </Button>
        </div>
      </div>

      {/* Main Viewport: Clean Flowchart Canvas OR Clean Summary Table */}
      {displayView === "table" ? (
        <div className="relative flex-1 min-h-0 min-w-0">
          <FlowSummaryTable
            blueprint={blueprint}
            nodes={rawGraph.nodes}
            edges={rawGraph.edges}
            selectedEntity={selectedEntity}
            onSelectEntity={selectEntity}
            onOpenHarness={() => setPerspective("harness_policy")}
          />
        </div>
      ) : (
      <div ref={canvasBoxRef} className="relative flex-1 min-h-0 min-w-0">
        <ReactFlow
          nodes={styledNodes}
          edges={styledEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.18}
          maxZoom={1.6}
          onNodeDragStart={(_evt, draggedNode) => {
            setEdges((prev) =>
              prev.map((edge) =>
                edge.source === draggedNode.id || edge.target === draggedNode.id
                  ? { ...edge, type: "smoothstep", data: undefined }
                  : edge,
              ),
            );
          }}
          onNodeClick={(_evt, node) => {
            selectEntity({
              kind: node.data.entityKind,
              id: node.data.entityId,
              blueprintPath: node.data.blueprintPath,
              label: node.data.label,
            });
          }}
          onNodeDoubleClick={(_evt, node) => {
            if (node.data.drillAction === "enter_skill") {
              setShowUnifiedDeps(!effectiveIncludeDeps);
            } else if (node.data.drillAction === "open_harness") {
              setPerspective("harness_policy");
            }
          }}
          onPaneClick={() => selectEntity(null)}
          onNodeDragStop={(_evt, draggedNode) => {
            if (archScope === "flowchart") return;
            const updatedNodes = {
              ...(layout?.nodes ?? {}),
              [draggedNode.id]: {
                x: Math.round(draggedNode.position.x),
                y: Math.round(draggedNode.position.y),
                collapsed: Boolean(collapsedNodeIds[draggedNode.id]),
              },
            };
            onSaveLayout({
              schema_version: layout?.schema_version ?? "2.0.0",
              active_perspective: layout?.active_perspective ?? "topology",
              nodes: updatedNodes,
              viewport: layout?.viewport,
              unknown_extensions: layout?.unknown_extensions ?? {},
            });
          }}
        >
          {zoneBoxes ? (
            <ViewportPortal>
              <div
                style={{
                  position: "absolute",
                  transform: `translate(${zoneBoxes.flow.x}px, ${zoneBoxes.flow.y}px)`,
                  width: zoneBoxes.flow.w,
                  height: zoneBoxes.flow.h,
                  pointerEvents: "none",
                }}
                className="rounded-2xl border border-dashed border-border/75 bg-muted/15"
              >
                <span className="inline-block rounded-br-xl rounded-tl-2xl border-b border-r border-border/60 bg-card/90 px-3 py-1 text-[11px] font-semibold text-muted-foreground">
                  业务流程走向（主线置顶 · 支线下排）
                </span>
              </div>
              <div
                style={{
                  position: "absolute",
                  transform: `translate(${zoneBoxes.deps.x}px, ${zoneBoxes.deps.y}px)`,
                  width: zoneBoxes.deps.w,
                  height: zoneBoxes.deps.h,
                  pointerEvents: "none",
                }}
                className="rounded-2xl border border-dashed border-border/75 bg-muted/15"
              >
                <span className="inline-block rounded-br-xl rounded-tl-2xl border-b border-r border-border/60 bg-card/90 px-3 py-1 text-[11px] font-semibold text-muted-foreground">
                  底层角色、工具与安全护栏依赖网（点击上方卡片或此处节点可双向聚焦联动）
                </span>
              </div>
            </ViewportPortal>
          ) : null}
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} className="opacity-35" />
          <Controls position="bottom-left" showInteractive={false} />
          {nodes.length > 8 ? (
            <MiniMap
              position="bottom-right"
              className="!h-[92px] !w-[140px] !m-3 opacity-90"
              pannable
              zoomable
              nodeStrokeWidth={2}
            />
          ) : null}
        </ReactFlow>
      </div>
      )}
    </div>
  );
}

export function ArchitectureCanvas(props: ArchitectureCanvasProps) {
  return (
    <ReactFlowProvider>
      <ArchitectureCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
