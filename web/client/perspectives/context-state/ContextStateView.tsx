import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Eye, Layers, Lock, Split } from "lucide-react";
import { useMemo } from "react";
import type { Blueprint } from "@/api/types";
import { Badge, Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";

type StateFieldRow = Blueprint["state_context_contract"]["shared_state_fields"][number];

const columnHelper = createColumnHelper<StateFieldRow>();

export function ContextStateView({ blueprint }: { blueprint: Blueprint }) {
  const selectedEntity = useWorkbenchStore((s) => s.selectedEntity);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);

  const columns = useMemo(
    () => [
      columnHelper.accessor("key", {
        header: "共享状态键 (State Key)",
        cell: (info) => (
          <div>
            <div className="font-mono text-[13px] font-semibold text-foreground">{info.getValue()}</div>
            {info.row.original.description ? (
              <div className="mt-0.5 text-[12px] text-muted-foreground leading-snug">
                {info.row.original.description}
              </div>
            ) : null}
          </div>
        ),
      }),
      columnHelper.accessor("type", {
        header: "载体类型",
        cell: (info) => <Badge tone="neutral">{info.getValue()}</Badge>,
      }),
      columnHelper.accessor("writers", {
        header: "写入方 (Writers)",
        cell: (info) => (
          <div className="flex flex-wrap gap-1.5">
            {info.getValue().map((w) => (
              <span
                key={w}
                className="inline-flex items-center rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300 break-all"
              >
                W · {w}
              </span>
            ))}
          </div>
        ),
      }),
      columnHelper.accessor("readers", {
        header: "读取方 (Readers)",
        cell: (info) => (
          <div className="flex flex-wrap gap-1.5">
            {info.getValue().map((r) => (
              <span
                key={r}
                className="inline-flex items-center rounded bg-blue-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700 dark:text-blue-300 break-all"
              >
                R · {r}
              </span>
            ))}
          </div>
        ),
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: blueprint.state_context_contract.shared_state_fields,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="@container h-full overflow-y-auto p-6 space-y-7">
      {/* Section 1: Context Boundaries */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            <h2 className="text-[15px] font-bold text-foreground">角色上下文隔离视野（Context Boundaries）</h2>
          </div>
          <span className="text-[12px] text-muted-foreground">
            共 {blueprint.state_context_contract.context_boundaries.length} 个角色边界
          </span>
        </div>

        {blueprint.state_context_contract.context_boundaries.length === 0 ? (
          <Card className="p-6 text-center text-[13px] text-muted-foreground">
            当前蓝图尚未声明 Context Boundary。
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {blueprint.state_context_contract.context_boundaries.map((cb) => {
              const isSelected =
                selectedEntity?.kind === "context_boundary" && selectedEntity.id === cb.target_id;
              const ratioPct = Math.round((cb.compaction_policy?.threshold_ratio ?? 0.75) * 100);
              return (
                <Card
                  key={cb.target_id}
                  onClick={() =>
                    selectEntity({
                      kind: "context_boundary",
                      id: cb.target_id,
                      blueprintPath: `$.state_context_contract.context_boundaries[target_id=${cb.target_id}]`,
                      label: `Context: ${cb.target_id}`,
                    })
                  }
                  className={cn(
                    "p-4 cursor-pointer transition-all space-y-3.5 min-w-0",
                    isSelected
                      ? "border-primary ring-2 ring-primary/20"
                      : "hover:border-foreground/30 hover:shadow-sm",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[13px] font-bold text-foreground break-all">{cb.target_id}</span>
                    <Badge tone={cb.inherits_parent_history ? "amber" : "green"}>
                      {cb.inherits_parent_history ? (
                        <>
                          <Split className="h-3 w-3" /> 继承父历史
                        </>
                      ) : (
                        <>
                          <Lock className="h-3 w-3" /> 干净隔离上下文
                        </>
                      )}
                    </Badge>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[12px] font-medium text-muted-foreground">可见 Skills</div>
                    <div className="flex flex-wrap gap-1.5">
                      {cb.visible_skills.length > 0 ? (
                        cb.visible_skills.map((s) => (
                          <Badge key={s} tone="blue">
                            {s}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-[12px] text-muted-foreground">无（独立审校隔离）</span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[12px] font-medium text-muted-foreground">按需注入制品</div>
                    <div className="flex flex-wrap gap-1.5">
                      {cb.injected_artifacts.length > 0 ? (
                        cb.injected_artifacts.map((a) => (
                          <span
                            key={a}
                            className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground/85"
                          >
                            {a}
                          </span>
                        ))
                      ) : (
                        <span className="text-[12px] text-muted-foreground">无</span>
                      )}
                    </div>
                  </div>

                  {cb.compaction_policy ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
                        <span>压缩阈值</span>
                        <span className="font-mono font-medium">
                          {cb.compaction_policy.enabled ? `${ratioPct}%` : "已关闭"}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: cb.compaction_policy.enabled ? `${ratioPct}%` : "0%" }}
                        />
                      </div>
                    </div>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Shared State R/W Matrix */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <h2 className="text-[15px] font-bold text-foreground">共享状态与制品传递矩阵（Shared State R/W）</h2>
          </div>
          <span className="text-[12px] text-muted-foreground">
            共 {blueprint.state_context_contract.shared_state_fields.length} 个状态键
          </span>
        </div>

        <Card className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-[13px]">
            <thead className="border-b border-border bg-muted/60 text-muted-foreground">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((header) => (
                    <th key={header.id} className="px-4 py-3 font-semibold">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                    暂无 Shared State 字段声明
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const key = row.original.key;
                  const isSel = selectedEntity?.kind === "state_field" && selectedEntity.id === key;
                  return (
                    <tr
                      key={row.id}
                      onClick={() =>
                        selectEntity({
                          kind: "state_field",
                          id: key,
                          blueprintPath: `$.state_context_contract.shared_state_fields[key=${key}]`,
                          label: `State: ${key}`,
                        })
                      }
                      className={cn(
                        "cursor-pointer align-top transition-colors",
                        isSel ? "bg-accent" : "hover:bg-muted/40",
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-3">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
