import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitBranch,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";
import type { StudioFlowNode } from "./graph-mapper";

const KIND_STYLES = {
  agent: {
    icon: Bot,
    accent: "border-l-[4px] border-l-blue-600 dark:border-l-blue-400",
    iconBox: "bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25",
    kindText: "text-blue-700 dark:text-blue-300",
  },
  skill: {
    icon: Sparkles,
    accent: "border-l-[4px] border-l-emerald-600 dark:border-l-emerald-400",
    iconBox: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    kindText: "text-emerald-700 dark:text-emerald-300",
  },
  subflow: {
    icon: GitBranch,
    accent: "border-l-[4px] border-l-violet-600 dark:border-l-violet-400",
    iconBox: "bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25",
    kindText: "text-violet-700 dark:text-violet-300",
  },
  tool: {
    icon: Wrench,
    accent: "border-l-[4px] border-l-slate-500 dark:border-l-slate-400",
    iconBox: "bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25",
    kindText: "text-slate-600 dark:text-slate-300",
  },
  hook: {
    icon: ShieldCheck,
    accent: "border-l-[4px] border-l-amber-600 dark:border-l-amber-400",
    iconBox: "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
    kindText: "text-amber-700 dark:text-amber-300",
  },
  budget_recovery: {
    icon: ShieldCheck,
    accent: "border-l-[4px] border-l-amber-600 dark:border-l-amber-400",
    iconBox: "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
    kindText: "text-amber-700 dark:text-amber-300",
  },
} as const;

export function StudioNodeCard({ id, data, selected }: NodeProps<StudioFlowNode>) {
  const toggleCollapsed = useWorkbenchStore((s) => s.toggleCollapsedNode);
  const graphMode = useWorkbenchStore((s) => s.graphMode);
  const archScope = useWorkbenchStore((s) => s.archScope);
  const flowDirection = useWorkbenchStore((s) => s.flowDirection);
  const enterSkillDetail = useWorkbenchStore((s) => s.enterSkillDetail);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);
  const setShowUnifiedDeps = useWorkbenchStore((s) => s.setShowUnifiedDeps);

  const isFlowchart = data.cardVariant.startsWith("flowchart_");
  const isMacro = data.cardVariant.startsWith("macro_");
  const isDepsCard = data.groupZone === "deps";
  const isHorizontal = data.handleDirection
    ? data.handleDirection === "RIGHT"
    : flowDirection === "RIGHT" || isMacro || graphMode === "tree";
  const targetPos = isHorizontal ? Position.Left : Position.Top;
  const sourcePos = isHorizontal ? Position.Right : Position.Bottom;

  const styleCfg = KIND_STYLES[data.entityKind as keyof typeof KIND_STYLES] ?? {
    icon: Cpu,
    accent: "border-l-[4px] border-l-slate-500",
    iconBox: "bg-muted text-foreground border-border",
    kindText: "text-muted-foreground",
  };
  const Icon = styleCfg.icon;
  const isDrifted = data.provenanceBadge === "drifted";
  const isInferred = data.provenanceBadge === "ai_inferred";

  // Flowchart Card Styles (Skill / Execution Step / Harness Gate / Delivery)
  if (isFlowchart) {
    const isFcSkill = data.cardVariant === "flowchart_skill";
    const isFcHarness = data.cardVariant === "flowchart_harness";
    const isFcDelivery = data.cardVariant === "flowchart_delivery";

    const cardSurface = isFcSkill
      ? "border-2 border-emerald-500/50 bg-gradient-to-br from-emerald-50/90 via-card to-card dark:from-emerald-950/35 dark:via-card dark:to-card"
      : isFcHarness
        ? "border-2 border-amber-500/50 bg-gradient-to-br from-amber-50/90 via-card to-card dark:from-amber-950/30 dark:via-card dark:to-card"
        : isFcDelivery
          ? "border-2 border-blue-500/45 bg-gradient-to-br from-blue-50/90 via-card to-card dark:from-blue-950/30 dark:via-card dark:to-card"
          : "border border-violet-500/35 border-l-[4px] border-l-violet-600 bg-card";

    const stepBadgeTone = isFcSkill
      ? "bg-emerald-600 text-white"
      : isFcHarness
        ? "bg-amber-600 text-white"
        : isFcDelivery
          ? "bg-blue-600 text-white"
          : "bg-violet-600/12 text-violet-800 dark:text-violet-300";

    const FcIcon = isFcHarness ? ShieldCheck : isFcDelivery ? CheckCircle2 : Icon;

    return (
      <div
        className={cn(
          "group relative flex w-[276px] flex-col justify-between rounded-2xl p-3.5 transition-all select-none",
          data.expandInlineRefs ? "h-[316px]" : "h-[188px]",
          "shadow-[0_3px_12px_rgba(15,23,42,0.06)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.11)]",
          cardSurface,
          selected && "ring-2 ring-primary/40 shadow-md",
        )}
      >
        <Handle
          type="target"
          position={targetPos}
          className="!h-2.5 !w-2.5 !border-card !bg-primary/70 opacity-0 group-hover:opacity-100 transition-opacity"
        />

        <div className="min-h-0">
          {/* Top Step Badge + Quiet Status Indicator */}
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold tracking-tight",
                stepBadgeTone,
              )}
            >
              <FcIcon className="h-3 w-3" />
              {data.stepBadge ?? data.kindLabel}
            </span>

            {isDrifted ? (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-800 dark:text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                漂移
              </span>
            ) : (
              <span
                title={isInferred ? "来自文档/AI 梳理" : "已关联代码实证"}
                className={cn(
                  "h-2 w-2 rounded-full",
                  isInferred ? "bg-amber-400/85" : "bg-emerald-500/85",
                )}
              />
            )}
          </div>

          {/* Title */}
          <h3 className="text-[14.5px] font-bold leading-snug text-foreground line-clamp-2">{data.label}</h3>

          {/* Plain Chinese Description */}
          <p className="mt-1 text-[12px] leading-[1.42] text-foreground/80 line-clamp-3">{data.subtitle}</p>

          {/* Optional Expanded Inline Role & Tool Breakdown (stays on ONE horizontal line) */}
          {data.expandInlineRefs && data.inlineRefs && data.inlineRefs.length > 0 ? (
            <div className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2">
              {data.inlineRefs.slice(0, 3).map((ref) => {
                const RefIcon = ref.kind === "agent" ? Bot : Wrench;
                return (
                  <button
                    key={`exp-${ref.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectEntity({
                        kind: ref.kind,
                        id: ref.id,
                        blueprintPath: ref.blueprintPath,
                        label: ref.label,
                      });
                    }}
                    className="flex w-full items-start gap-1.5 rounded-md bg-muted/45 px-2 py-1 text-left transition-colors hover:bg-muted cursor-pointer"
                  >
                    <RefIcon
                      className={cn(
                        "mt-0.5 h-3 w-3 shrink-0",
                        ref.kind === "agent" ? "text-blue-600" : "text-slate-600",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-semibold text-foreground">{ref.label}</div>
                      {ref.summary ? (
                        <div className="truncate text-[10.5px] text-muted-foreground">{ref.summary}</div>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Bottom Meta / Inline Role & Tool Pills / Quick Action */}
        <div className="mt-1.5 flex shrink-0 items-end justify-between gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1 min-w-0 overflow-hidden">
            {!data.expandInlineRefs && data.inlineRefs && data.inlineRefs.length > 0 ? (
              data.inlineRefs.slice(0, 4).map((ref) => {
                const RefIcon = ref.kind === "agent" ? Bot : Wrench;
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectEntity({
                        kind: ref.kind,
                        id: ref.id,
                        blueprintPath: ref.blueprintPath,
                        label: ref.label,
                      });
                    }}
                    title={`点击查看${ref.kind === "agent" ? "角色" : "工具"}: ${ref.label}`}
                    className={cn(
                      "inline-flex max-w-[118px] items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer",
                      ref.kind === "agent"
                        ? "bg-blue-500/12 text-blue-700 hover:bg-blue-500/20 dark:text-blue-300"
                        : "bg-slate-500/12 text-slate-700 hover:bg-slate-500/20 dark:text-slate-300",
                    )}
                  >
                    <RefIcon className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{ref.label}</span>
                  </button>
                );
              })
            ) : (
              data.metaChips.slice(0, 2).map((chip) => (
                <span
                  key={chip}
                  className="rounded bg-muted/90 px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
                >
                  {chip}
                </span>
              ))
            )}
          </div>

          {data.drillAction === "open_harness" ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPerspective("harness_policy");
              }}
              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-amber-800 hover:underline dark:text-amber-300 cursor-pointer"
            >
              体检
              <ArrowRight className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        <Handle
          type="source"
          position={sourcePos}
          className="!h-2.5 !w-2.5 !border-card !bg-primary/70 opacity-0 group-hover:opacity-100 transition-opacity"
        />
      </div>
    );
  }

  // Macro Card Style
  if (isMacro) {
    const isMacroSkill = data.cardVariant === "macro_skill";
    const isMacroHarness = data.cardVariant === "macro_harness";

    return (
      <div
        className={cn(
          "group relative w-[368px] rounded-2xl border-2 p-5 transition-all select-none",
          "shadow-[0_4px_16px_rgba(15,23,42,0.06)] hover:shadow-[0_8px_24px_rgba(15,23,42,0.10)]",
          isMacroSkill
            ? "border-emerald-500/45 bg-gradient-to-br from-emerald-50/90 via-card to-card dark:from-emerald-950/35 dark:via-card dark:to-card"
            : isMacroHarness
              ? "border-amber-500/45 bg-gradient-to-br from-amber-50/85 via-card to-card dark:from-amber-950/30 dark:via-card dark:to-card"
              : "border-blue-500/45 bg-gradient-to-br from-blue-50/85 via-card to-card dark:from-blue-950/30 dark:via-card dark:to-card",
          data.dashed && "border-dashed",
          selected && "ring-2 ring-primary/35",
        )}
      >
        <Handle
          type="target"
          position={targetPos}
          className="!h-2.5 !w-2.5 !border-card !bg-primary/70 opacity-0 group-hover:opacity-100 transition-opacity"
        />

        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={cn("inline-flex h-7 w-7 items-center justify-center rounded-lg border", styleCfg.iconBox)}>
              <Icon className="h-4 w-4" />
            </span>
            <span className={cn("text-[12px] font-bold tracking-wide", styleCfg.kindText)}>{data.kindLabel}</span>
          </div>
        </div>

        <h3 className="text-[16px] font-bold leading-snug text-foreground">{data.label}</h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground line-clamp-3">{data.subtitle}</p>

        {data.drillActionLabel ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (data.drillAction === "enter_skill") {
                enterSkillDetail(data.entityKind === "skill" ? data.entityId : null);
              } else if (data.drillAction === "open_harness") {
                setPerspective("harness_policy");
              }
            }}
            className="mt-4 flex w-full items-center justify-between rounded-lg border border-border bg-muted/60 px-3 py-2 text-[12px] font-semibold cursor-pointer hover:bg-muted"
          >
            <span>{data.drillActionLabel.replace(" →", "")}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : null}

        <Handle
          type="source"
          position={sourcePos}
          className="!h-2.5 !w-2.5 !border-card !bg-primary/70 opacity-0 group-hover:opacity-100 transition-opacity"
        />
      </div>
    );
  }

  // Standard Detail Card (L2 full topology or unified dependency layer)
  return (
    <div
      className={cn(
        "group relative rounded-xl border bg-card transition-all select-none",
        isDepsCard ? "flex h-[116px] w-[248px] flex-col justify-between px-3 py-2.5" : "w-[296px] px-3.5 py-3",
        "shadow-[0_2px_6px_rgba(15,23,42,0.06)] hover:shadow-[0_4px_14px_rgba(15,23,42,0.10)]",
        styleCfg.accent,
        data.dashed ? "border-dashed" : "border-solid",
        selected ? "border-primary ring-2 ring-primary/25 shadow-md" : "border-border hover:border-foreground/30",
        isDrifted && "ring-2 ring-amber-500/35",
      )}
    >
      <Handle
        type="target"
        position={targetPos}
        className="!h-2 !w-2 !border-card !bg-primary/60 opacity-0 group-hover:opacity-100 transition-opacity"
      />

      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={cn(
              "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border",
              styleCfg.iconBox,
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className={cn("truncate text-[11px] font-semibold", styleCfg.kindText)}>{data.kindLabel}</span>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-none",
            isDrifted
              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              : isInferred
                ? "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
          )}
        >
          <span
            className={cn("h-1.5 w-1.5 rounded-full", isDrifted || isInferred ? "bg-amber-500" : "bg-emerald-500")}
          />
          {isDrifted ? "漂移" : isInferred ? "AI 推断" : "代码确认"}
        </span>
      </div>

      <div className="flex items-start justify-between gap-1.5">
        <h3
          className={cn(
            "font-semibold leading-snug text-foreground break-words",
            isDepsCard ? "text-[13px] line-clamp-1" : "text-[14px] line-clamp-2",
          )}
        >
          {data.label}
        </h3>
        {data.collapsible && archScope === "detail" ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleCollapsed(id);
            }}
            className="mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            title={data.collapsed ? "展开分支" : "折叠分支"}
          >
            {data.collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        ) : null}
      </div>

      <p
        className={cn(
          "mt-1 leading-relaxed text-muted-foreground line-clamp-2",
          isDepsCard ? "text-[11.5px]" : "text-[12px]",
        )}
      >
        {data.subtitle}
      </p>

      {!isDepsCard && (data.metaChips.length > 0 || data.hasHiddenChildren) ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {data.metaChips.slice(0, 2).map((chip) => (
            <span
              key={chip}
              className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
            >
              {chip}
            </span>
          ))}
          {data.hasHiddenChildren ? (
            <span className="rounded bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
              已折叠子节点
            </span>
          ) : null}
        </div>
      ) : null}

      <Handle
        type="source"
        position={sourcePos}
        className="!h-2 !w-2 !border-card !bg-primary/60 opacity-0 group-hover:opacity-100 transition-opacity"
      />
    </div>
  );
}
