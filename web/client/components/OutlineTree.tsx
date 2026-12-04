import { Bot, Gauge, GitBranch, Lock, Search, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { useState } from "react";
import type { Blueprint, DriftReport } from "@/api/types";
import { cn } from "@/lib/utils";
import { useWorkbenchStore, type EntityKind } from "@/stores/workbench-store";

interface OutlineItem {
  id: string;
  label: string;
  kind: EntityKind;
  blueprintPath: string;
  provenance?: "code_confirmed" | "ai_inferred" | "user_authored" | "insufficient_info";
}

interface OutlineGroupProps {
  title: string;
  items: OutlineItem[];
  driftReport: DriftReport | null;
  onSelectItem: (item: OutlineItem) => void;
}

const ICONS: Partial<Record<EntityKind, typeof Bot>> = {
  agent: Bot,
  skill: Sparkles,
  tool: Wrench,
  subflow: GitBranch,
  hook: ShieldCheck,
  sandbox_policy: Lock,
  budget_recovery: Gauge,
};

function OutlineGroup({ title, items, driftReport, onSelectItem }: OutlineGroupProps) {
  const selectedEntity = useWorkbenchStore((s) => s.selectedEntity);

  if (items.length === 0) return null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-muted-foreground">
        <span>{title}</span>
        <span className="font-mono text-[11px] opacity-75">{items.length}</span>
      </div>
      <div className="space-y-0.5">
        {items.map((item) => {
          const Icon = ICONS[item.kind] ?? Sparkles;
          const active = selectedEntity?.id === item.id && selectedEntity?.kind === item.kind;
          const isDrifted = driftReport?.items.some(
            (d) =>
              d.blueprint_path === item.blueprintPath &&
              (d.status === "drifted_contract" || d.status === "drifted_missing"),
          );

          return (
            <button
              key={`${item.kind}-${item.id}`}
              type="button"
              onClick={() => onSelectItem(item)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer",
                active
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-foreground/85 hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span className="truncate flex-1">{item.label}</span>
              {isDrifted ? (
                <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" title="外部代码漂移" />
              ) : item.provenance === "ai_inferred" ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" title="AI 推断" />
              ) : item.provenance === "code_confirmed" ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="代码确认" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OutlineTree({
  blueprint,
  driftReport,
}: {
  blueprint: Blueprint;
  driftReport: DriftReport | null;
}) {
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);
  const setShowUnifiedDeps = useWorkbenchStore((s) => s.setShowUnifiedDeps);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);

  const handleSelect = (perspectiveTarget: "architecture" | "harness_policy" | "keep", item: OutlineItem) => {
    if (perspectiveTarget !== "keep") {
      setPerspective(perspectiveTarget);
    }
    if (perspectiveTarget === "architecture") {
      if (item.kind === "agent" || item.kind === "tool" || item.kind === "hook") {
        setShowUnifiedDeps(true);
      }
    }
    selectEntity({
      kind: item.kind,
      id: item.id,
      blueprintPath: item.blueprintPath,
      label: item.label,
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Search Box */}
      <div className="shrink-0 border-b border-border p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选角色、流程或工具..."
            className="h-8 w-full rounded-md border border-border bg-muted/50 pl-8 pr-2.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-card focus:outline-none"
          />
        </div>
      </div>

      {/* Groups */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        <OutlineGroup
          title="技能模块"
          driftReport={driftReport}
          onSelectItem={(item) => handleSelect("architecture", item)}
          items={blueprint.topology.skills
            .filter((s) => {
              const zh = String((s.unknown_extensions as Record<string, unknown> | undefined)?.display_name_zh ?? "");
              return matches(s.name) || (zh ? matches(zh) : false);
            })
            .map((s) => {
              const zh = String((s.unknown_extensions as Record<string, unknown> | undefined)?.display_name_zh ?? "");
              return {
                id: s.id,
                label: zh ? `${zh} (${s.name})` : s.name,
                kind: "skill",
                blueprintPath: `$.topology.skills[id=${s.id}]`,
                provenance: s.provenance,
              };
            })}
        />

        <OutlineGroup
          title="内部协作角色"
          driftReport={driftReport}
          onSelectItem={(item) => handleSelect("architecture", item)}
          items={blueprint.topology.agents
            .filter((a) => matches(a.name))
            .map((a) => ({
              id: a.id,
              label: a.name,
              kind: "agent",
              blueprintPath: `$.topology.agents[id=${a.id}]`,
              provenance: a.provenance,
            }))}
        />

        <OutlineGroup
          title="执行流程与路线"
          driftReport={driftReport}
          onSelectItem={(item) => handleSelect("architecture", item)}
          items={blueprint.topology.subflows
            .filter((f) => matches(f.name || f.id))
            .map((f) => ({
              id: f.id,
              label: f.name || f.id,
              kind: "subflow",
              blueprintPath: `$.topology.subflows[id=${f.id}]`,
              provenance: f.provenance,
            }))}
        />

        <OutlineGroup
          title="工具与脚本"
          driftReport={driftReport}
          onSelectItem={(item) => handleSelect("architecture", item)}
          items={blueprint.topology.tools
            .filter((t) => matches(t.name))
            .map((t) => ({
              id: t.id,
              label: t.name,
              kind: "tool",
              blueprintPath: `$.topology.tools[id=${t.id}]`,
              provenance: t.provenance,
            }))}
        />

        <OutlineGroup
          title="护栏与预算"
          driftReport={driftReport}
          onSelectItem={(item) => handleSelect("keep", item)}
          items={[
            ...blueprint.harness_policy_matrix.hooks
              .filter((h) => matches(h.action))
              .map((h) => ({
                id: h.id,
                label: h.action,
                kind: "hook" as const,
                blueprintPath: `$.harness_policy_matrix.hooks[id=${h.id}]`,
                provenance: h.provenance,
              })),
            ...blueprint.harness_policy_matrix.sandbox_policies
              .filter((sbx) => matches(sbx.id))
              .map((sbx) => ({
                id: sbx.id,
                label: `沙箱策略: ${sbx.id}`,
                kind: "sandbox_policy" as const,
                blueprintPath: `$.harness_policy_matrix.sandbox_policies[id=${sbx.id}]`,
              })),
            ...(matches("预算与异常恢复 Budget & Recovery")
              ? [
                  {
                    id: "budget_and_recovery",
                    label: "预算与异常恢复",
                    kind: "budget_recovery" as const,
                    blueprintPath: "$.harness_policy_matrix.budget_and_recovery",
                  },
                ]
              : []),
          ]}
        />
      </div>
    </div>
  );
}
