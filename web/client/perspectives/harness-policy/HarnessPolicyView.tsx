import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  Info,
  Layers,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useMemo } from "react";
import type { Blueprint } from "@/api/types";
import { Badge, Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";

type PermissionRow = Blueprint["harness_policy_matrix"]["tool_permissions"][number];
const permColumnHelper = createColumnHelper<PermissionRow>();

const LIFECYCLE_STAGES = [
  { id: "session_start", label: "Session Start" },
  { id: "pre_tool_use", label: "Pre Tool Use" },
  { id: "sandbox_guard", label: "Sandbox Guard" },
  { id: "post_tool_use", label: "Post Tool Use" },
  { id: "on_error", label: "On Error / Recovery" },
] as const;

export function HarnessPolicyView({ blueprint }: { blueprint: Blueprint }) {
  const selectedEntity = useWorkbenchStore((s) => s.selectedEntity);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);

  const permColumns = useMemo(
    () => [
      permColumnHelper.accessor("subject_id", {
        header: "主体",
        cell: (info) => <span className="font-mono text-[12px]">{info.getValue()}</span>,
      }),
      permColumnHelper.accessor("tool_id", {
        header: "工具 / MCP",
        cell: (info) => <span className="font-mono text-[13px] font-semibold">{info.getValue()}</span>,
      }),
      permColumnHelper.accessor("access", {
        header: "放行策略",
        cell: (info) => {
          const val = info.getValue();
          return (
            <Badge tone={val === "allow" ? "green" : val === "allow_with_approval" ? "amber" : "red"}>
              {val === "allow"
                ? "自动放行 · auto_allow"
                : val === "allow_with_approval"
                  ? "人工确认 · HITL"
                  : "硬性阻断 · hard_block"}
            </Badge>
          );
        },
      }),
      permColumnHelper.accessor("risk_level", {
        header: "风险等级",
        cell: (info) => {
          const v = info.getValue();
          return (
            <Badge tone={v === "high" || v === "critical" ? "red" : v === "medium" ? "amber" : "neutral"}>{v}</Badge>
          );
        },
      }),
      permColumnHelper.accessor("timeout_ms", {
        header: "超时",
        cell: (info) => <span className="font-mono text-[12px] text-muted-foreground">{info.getValue()}ms</span>,
      }),
    ],
    [],
  );

  const permTable = useReactTable({
    data: blueprint.harness_policy_matrix.tool_permissions,
    columns: permColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  const budget = blueprint.harness_policy_matrix.budget_and_recovery;
  const audit = blueprint.harness_engineering;
  const hasExplicitGuards =
    blueprint.harness_policy_matrix.hooks.length > 0 ||
    blueprint.harness_policy_matrix.tool_permissions.length > 0 ||
    blueprint.harness_policy_matrix.sandbox_policies.length > 0;

  return (
    <div className="@container h-full overflow-y-auto p-6 space-y-6">
      {/* 1. Harness Engineering 5-Layer & Self-Check Rubric */}
      {audit ? (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-primary" />
              <h2 className="text-[15px] font-bold text-foreground">Harness Engineering 5 层规范体检</h2>
            </div>
            <Badge tone={audit.overall_score >= 80 ? "green" : audit.overall_score >= 50 ? "amber" : "red"}>
              综合得分 {audit.overall_score} / 100 · {audit.qualified_count}/5 项达标
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-4 @6xl:grid-cols-12">
            {/* Left: 5-Row Self-Check Rubric */}
            <Card className="@6xl:col-span-8 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold">评估维度</th>
                    <th className="whitespace-nowrap px-3 py-3 font-semibold">结论</th>
                    <th className="px-4 py-3 font-semibold">实证线索与改进建议</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {audit.conformity_rubric.map((row) => (
                    <tr key={row.dimension} className="align-top">
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-foreground">{row.label}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge
                          tone={
                            row.status === "qualified"
                              ? "green"
                              : row.status === "partial"
                                ? "amber"
                                : "red"
                          }
                        >
                          {row.status === "qualified" ? "合格" : row.status === "partial" ? "部分达标" : "不合格"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 space-y-2">
                        {row.evidence.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {row.evidence.map((ev) => (
                              <span
                                key={ev}
                                className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-secondary-foreground"
                              >
                                {ev}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {row.anti_patterns.length > 0 ? (
                          <div className="text-[12px] font-medium text-amber-700 dark:text-amber-300">
                            {row.anti_patterns.join("；")}
                          </div>
                        ) : null}
                        <div className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{row.recommendation}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            {/* Right: 5-Layer Inventory + 3-Tier Guardrails */}
            <Card className="@6xl:col-span-4 p-4 space-y-4 text-[13px]">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Layers className="h-4 w-4 text-primary" />
                <span>5 层架构资产分布</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[12px]">
                <LayerCount
                  label="入口规范 (SKILL/AGENTS)"
                  count={
                    audit.layers_inventory.entry_specs.length +
                    (audit.instruction_specs.some((d) => d.layer_kind === "skill_spec") ? 1 : 0)
                  }
                />
                <LayerCount label="细粒度规则 (rules)" count={audit.layers_inventory.rules.length} />
                <LayerCount label="技能封装 (skills)" count={audit.layers_inventory.skills.length} />
                <LayerCount label="确定性钩子 (hooks)" count={audit.layers_inventory.hooks.length} />
                <LayerCount label="回归用例 (evals)" count={audit.layers_inventory.evals.length} />
                <LayerCount
                  label="扩展文档 / 状态外置"
                  count={audit.layers_inventory.extended_docs.length + audit.layers_inventory.state_files.length}
                />
              </div>

              <div className="border-t border-border pt-3 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <AlertOctagon className="h-4 w-4 text-primary" />
                  <span>高危操作分级拦截</span>
                </div>
                <div className="space-y-1.5 text-[12px]">
                  <div>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-300">自动放行：</span>
                    <span className="font-mono text-muted-foreground">
                      {audit.guardrail_tiers.auto_allow.join(", ") || "未在工程中显式声明"}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-amber-700 dark:text-amber-300">人工确认 (HITL)：</span>
                    <span className="font-mono text-muted-foreground">
                      {audit.guardrail_tiers.hitl_confirm.join(", ") || "未在工程中显式声明"}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-red-700 dark:text-red-300">硬性阻断：</span>
                    <span className="font-mono text-muted-foreground">
                      {audit.guardrail_tiers.hard_block.join(", ") || "未在工程中显式声明"}
                    </span>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </section>
      ) : null}

      {/* 2. Runtime Guardrails & Budget */}
      {hasExplicitGuards ? (
        <>
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <h2 className="text-[15px] font-bold">Harness 生命周期安检管线（Hooks & Guards）</h2>
            </div>

            <Card className="p-4">
              <div className="grid grid-cols-1 gap-2.5 @xl:grid-cols-3 @4xl:grid-cols-5">
                {LIFECYCLE_STAGES.map((stage, idx) => {
                  const stageHooks = blueprint.harness_policy_matrix.hooks.filter((h) => h.event === stage.id);
                  const isSandboxStage = stage.id === "sandbox_guard";
                  return (
                    <div key={stage.id} className="flex items-stretch gap-2">
                      <div className="flex-1 min-w-0 rounded-lg border border-border bg-muted/35 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[12px] font-semibold text-foreground">
                            {stage.label}
                          </span>
                          <span className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">
                            {isSandboxStage
                              ? `${blueprint.harness_policy_matrix.sandbox_policies.length} 策略`
                              : `${stageHooks.length} Hook`}
                          </span>
                        </div>

                        {isSandboxStage ? (
                          <div className="space-y-1.5">
                            {blueprint.harness_policy_matrix.sandbox_policies.map((sbx) => (
                              <button
                                key={sbx.id}
                                type="button"
                                onClick={() =>
                                  selectEntity({
                                    kind: "sandbox_policy",
                                    id: sbx.id,
                                    blueprintPath: `$.harness_policy_matrix.sandbox_policies[id=${sbx.id}]`,
                                    label: `Sandbox: ${sbx.id}`,
                                  })
                                }
                                className={cn(
                                  "w-full rounded border px-2.5 py-1.5 text-left text-[12px] transition-colors cursor-pointer",
                                  selectedEntity?.id === sbx.id
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-card hover:border-foreground/30",
                                )}
                              >
                                <div className="truncate font-mono font-medium">{sbx.id}</div>
                                <div className="truncate text-[11px] text-muted-foreground">net: {sbx.network_mode}</div>
                              </button>
                            ))}
                          </div>
                        ) : stageHooks.length > 0 ? (
                          <div className="space-y-1.5">
                            {stageHooks.map((hook) => (
                              <button
                                key={hook.id}
                                type="button"
                                onClick={() =>
                                  selectEntity({
                                    kind: "hook",
                                    id: hook.id,
                                    blueprintPath: `$.harness_policy_matrix.hooks[id=${hook.id}]`,
                                    label: hook.action,
                                  })
                                }
                                className={cn(
                                  "w-full rounded border px-2.5 py-1.5 text-left text-[12px] transition-colors cursor-pointer",
                                  selectedEntity?.id === hook.id
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-card hover:border-foreground/30",
                                  !hook.enabled && "opacity-55 border-dashed",
                                )}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-mono font-semibold truncate">{hook.action}</span>
                                  <Badge tone={hook.enabled ? "green" : "red"}>
                                    {hook.enabled ? "启用" : "停用"}
                                  </Badge>
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                  {hook.matcher}
                                </div>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="py-2 text-center text-[11px] text-muted-foreground">未挂载规则</div>
                        )}
                      </div>
                      {idx < LIFECYCLE_STAGES.length - 1 ? (
                        <ArrowRight className="hidden @4xl:block self-center h-4 w-4 shrink-0 text-muted-foreground/50" />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          </section>

          <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-12">
            <section className="@3xl:col-span-7 space-y-3 min-w-0">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                <h2 className="text-[15px] font-bold">工具权限矩阵（Tool & MCP Permissions）</h2>
              </div>

              <Card className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    {permTable.getHeaderGroups().map((hg) => (
                      <tr key={hg.id}>
                        {hg.headers.map((header) => (
                          <th key={header.id} className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody className="divide-y divide-border">
                    {permTable.getRowModel().rows.map((row, idx) => {
                      const permId = row.original.id ?? `${row.original.subject_id}:${row.original.tool_id}`;
                      const bpPath = row.original.id
                        ? `$.harness_policy_matrix.tool_permissions[id=${row.original.id}]`
                        : `$.harness_policy_matrix.tool_permissions[${idx}]`;
                      const isSel = selectedEntity?.kind === "tool_permission" && selectedEntity.id === permId;
                      return (
                        <tr
                          key={row.id}
                          onClick={() =>
                            selectEntity({
                              kind: "tool_permission",
                              id: permId,
                              blueprintPath: bpPath,
                              label: `Permission: ${row.original.tool_id}`,
                            })
                          }
                          className={cn(
                            "cursor-pointer transition-colors",
                            isSel ? "bg-accent" : "hover:bg-muted/40",
                          )}
                        >
                          {row.getVisibleCells().map((cell) => (
                            <td key={cell.id} className="px-3.5 py-2.5">
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            </section>

            <section className="@3xl:col-span-5 space-y-4 min-w-0">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  <h2 className="text-[15px] font-bold">沙箱边界（Sandbox）</h2>
                </div>
                {blueprint.harness_policy_matrix.sandbox_policies.map((sbx) => (
                  <Card
                    key={sbx.id}
                    onClick={() =>
                      selectEntity({
                        kind: "sandbox_policy",
                        id: sbx.id,
                        blueprintPath: `$.harness_policy_matrix.sandbox_policies[id=${sbx.id}]`,
                        label: `Sandbox: ${sbx.id}`,
                      })
                    }
                    className={cn(
                      "p-4 space-y-2.5 cursor-pointer transition-colors",
                      selectedEntity?.id === sbx.id
                        ? "border-primary ring-2 ring-primary/20"
                        : "hover:border-foreground/30",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[13px] font-semibold">{sbx.id}</span>
                      <Badge
                        tone={
                          sbx.network_mode === "disabled"
                            ? "green"
                            : sbx.network_mode === "unrestricted"
                              ? "red"
                              : "amber"
                        }
                      >
                        网络: {sbx.network_mode}
                      </Badge>
                    </div>
                    <div>
                      <div className="text-[12px] text-muted-foreground mb-1">允许写入目录</div>
                      <div className="flex flex-wrap gap-1.5">
                        {sbx.fs_write_roots.map((dir) => (
                          <span key={dir} className="rounded bg-muted px-2 py-0.5 font-mono text-[12px]">
                            {dir}
                          </span>
                        ))}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>

              <BudgetCard budget={budget} selectedEntity={selectedEntity} selectEntity={selectEntity} />
            </section>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-12">
          <Card className="@3xl:col-span-7 p-5 flex items-start gap-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300">
              <Info className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[14px] font-bold text-foreground">运行期护栏未在目标工程显式声明</h3>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                当前工程未包含 <code className="font-mono">config/harness.yaml</code>、
                <code className="font-mono">config/mcp-policy.json</code> 或{" "}
                <code className="font-mono">.agent/hooks/</code>。依据防幻觉原则，系统保持{" "}
                <code className="font-mono">tool_permissions / sandbox_policies / hooks</code> 为保守空集，不凭文档文案臆断高危放行权限。
              </p>
            </div>
          </Card>

          <div className="@3xl:col-span-5">
            <BudgetCard budget={budget} selectedEntity={selectedEntity} selectEntity={selectEntity} />
          </div>
        </div>
      )}
    </div>
  );
}

function BudgetCard({
  budget,
  selectedEntity,
  selectEntity,
}: {
  budget: Blueprint["harness_policy_matrix"]["budget_and_recovery"];
  selectedEntity: ReturnType<typeof useWorkbenchStore.getState>["selectedEntity"];
  selectEntity: ReturnType<typeof useWorkbenchStore.getState>["selectEntity"];
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Gauge className="h-4 w-4 text-primary" />
        <h2 className="text-[15px] font-bold">执行预算与异常恢复</h2>
      </div>
      <Card
        onClick={() =>
          selectEntity({
            kind: "budget_recovery",
            id: "budget_and_recovery",
            blueprintPath: "$.harness_policy_matrix.budget_and_recovery",
            label: "Budget & Recovery",
          })
        }
        className={cn(
          "p-4 grid grid-cols-2 gap-3.5 text-[13px] cursor-pointer transition-all",
          selectedEntity?.kind === "budget_recovery"
            ? "border-primary ring-2 ring-primary/20"
            : "hover:border-foreground/30 hover:shadow-sm",
        )}
      >
        <div>
          <div className="text-[12px] text-muted-foreground">最大轮次 (max_turns)</div>
          <div className="mt-0.5 font-mono text-[15px] font-bold">{budget.max_turns}</div>
        </div>
        <div>
          <div className="text-[12px] text-muted-foreground">最大重试 (max_retries)</div>
          <div className="mt-0.5 font-mono text-[15px] font-bold">{budget.max_retries}</div>
        </div>
        <div>
          <div className="text-[12px] text-muted-foreground">Checkpoint 策略</div>
          <div className="mt-0.5 font-mono text-[12px] font-medium">{budget.checkpoint_strategy}</div>
        </div>
        <div>
          <div className="text-[12px] text-muted-foreground">失败降级</div>
          <div className="mt-0.5 font-mono text-[12px] font-medium">{budget.fallback_behavior}</div>
        </div>
      </Card>
    </div>
  );
}

function LayerCount({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
      <span className="truncate text-muted-foreground">{label}</span>
      <span className="ml-2 font-mono font-bold text-foreground">{count}</span>
    </div>
  );
}
