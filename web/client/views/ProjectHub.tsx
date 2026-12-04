import {
  CheckCircle2,
  FolderOpen,
  GitBranch,
  Layers,
  Plus,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { useProjectsQuery, useStudioMutations } from "@/api/queries";
import type { BlueprintBundleResponse, StudioStatusResponse } from "@/api/types";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";

export function ProjectHub({
  status,
  bundle,
}: {
  status: StudioStatusResponse | undefined;
  bundle: BlueprintBundleResponse | undefined;
}) {
  const activeProjectRoot = useWorkbenchStore((s) => s.activeProjectRoot);
  const setActiveProjectRoot = useWorkbenchStore((s) => s.setActiveProjectRoot);
  const setWorkface = useWorkbenchStore((s) => s.setWorkface);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const setNotice = useWorkbenchStore((s) => s.setNotice);

  const { data: projectsData } = useProjectsQuery();
  const { openProject } = useStudioMutations(activeProjectRoot);
  const [newPath, setNewPath] = useState("");

  const bp = bundle?.draft ?? bundle?.committed;
  const allEntities = bp
    ? [
        ...bp.topology.agents,
        ...bp.topology.skills,
        ...bp.topology.tools,
        ...bp.topology.subflows,
        ...bp.harness_policy_matrix.hooks,
      ]
    : [];
  const confirmedCount = allEntities.filter((x) => x.provenance === "code_confirmed").length;
  const inferredCount = allEntities.filter((x) => x.provenance === "ai_inferred").length;
  const audit = bp?.harness_engineering;

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Clean Header + Quick Open */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-border pb-6">
          <div className="space-y-1.5 max-w-xl">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Agent / Skills / Harness 工程工作台</h1>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              集中管理工程三元组蓝图、源码锚点映射锁、5 层 Harness 规范体检与隔离 Worktree 变更门禁。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Input
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              placeholder="输入本地工程路径打开..."
              className="w-64"
            />
            <Button
              disabled={!newPath.trim() || openProject.isPending}
              onClick={async () => {
                try {
                  const res = await openProject.mutateAsync(newPath.trim());
                  setActiveProjectRoot(res.active_project);
                  setNewPath("");
                  setNotice({ kind: "success", text: `已切换工程：${res.active_project}` });
                } catch (err) {
                  setNotice({ kind: "error", text: (err as Error).message });
                }
              }}
            >
              <Plus className="h-4 w-4" /> 打开工程
            </Button>
          </div>
        </div>

        {/* Active Project Overview */}
        {status?.initialized && status.manifest ? (
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Architecture Summary */}
            <Card className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">{status.manifest.project_name}</h2>
                  <Badge tone="blue">{status.manifest.committed_revision ?? "未提交初版"}</Badge>
                  <Badge tone="neutral">{status.manifest.target_paradigm}</Badge>
                </div>

                <p className="font-mono text-[12px] text-muted-foreground break-all">{status.project_root}</p>

                {bp ? (
                  <div className="rounded-lg border border-border bg-muted/50 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-foreground">
                      <span>{bp.topology.agents.length} 个智能体角色</span>
                      <span className="text-border">·</span>
                      <span>{bp.topology.skills.length} 个 Skill</span>
                      <span className="text-border">·</span>
                      <span>{bp.topology.subflows.length} 条子流程</span>
                      <span className="text-border">·</span>
                      <span>{bp.topology.tools.length} 个工具</span>
                    </div>
                    <div className="flex items-center gap-4 text-[12px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        {confirmedCount} 项代码/文件锚定确认
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        {inferredCount} 项文档/拓扑 AI 推断
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3">
                {status.pending_changeset ? (
                  <div className="flex items-center justify-between rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[13px]">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                      <TriangleAlert className="h-4 w-4 shrink-0" />
                      <span>
                        待处理变更单 <strong className="font-mono">{status.pending_changeset.changeset_id}</strong>（
                        {status.pending_changeset.status}）
                      </span>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setWorkface("gate")}>
                      前往审阅
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-[13px] text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>当前正式蓝图与代码映射锁保持一致，无挂起变更。</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    onClick={() => {
                      setPerspective("architecture");
                      setWorkface("design");
                    }}
                  >
                    <Layers className="h-4 w-4" /> 进入架构工作台
                  </Button>
                  <Button variant="outline" onClick={() => setWorkface("gate")}>
                    <GitBranch className="h-4 w-4" /> 变更合入门禁
                  </Button>
                </div>
              </div>
            </Card>

            {/* Right: 5-Layer Harness Health Card */}
            <Card className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
              {audit ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[14px] font-semibold">
                        <ShieldCheck className="h-4 w-4 text-primary" />
                        <span>5 层 Harness 规范体检</span>
                      </div>
                      <Badge tone={audit.overall_score >= 80 ? "green" : audit.overall_score >= 50 ? "amber" : "red"}>
                        {audit.overall_score} / 100 · {audit.qualified_count}/5 达标
                      </Badge>
                    </div>

                    <div className="space-y-2">
                      {audit.conformity_rubric.map((row) => (
                        <div
                          key={row.dimension}
                          className="flex items-center justify-between rounded-lg border border-border bg-muted/35 px-3 py-2 text-[13px]"
                        >
                          <span className="truncate font-medium text-foreground">{row.label.split(" (")[0]}</span>
                          <span
                            className={cn(
                              "shrink-0 text-[12px] font-semibold",
                              row.status === "qualified"
                                ? "text-emerald-700 dark:text-emerald-300"
                                : row.status === "partial"
                                  ? "text-amber-700 dark:text-amber-300"
                                  : "text-red-700 dark:text-red-300",
                            )}
                          >
                            {row.status === "qualified" ? "合格" : row.status === "partial" ? "部分达标" : "待补齐"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setPerspective("harness_policy");
                      setWorkface("design");
                    }}
                  >
                    查看体检详情与改进建议
                  </Button>
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-[13px] text-muted-foreground">
                  暂无 Harness 体检报告
                </div>
              )}
            </Card>
          </div>
        ) : (
          <Card className="p-8 text-center space-y-2">
            <p className="text-[15px] font-semibold">当前目录尚未初始化 `.agent-studio/`</p>
            <p className="text-[13px] text-muted-foreground">
              运行 <code className="font-mono text-primary">node scripts/studio.mjs scan --project &lt;dir&gt; --save</code>{" "}
              即可生成结构化蓝图。
            </p>
          </Card>
        )}

        {/* Workspace Projects */}
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-muted-foreground">
            已收录蓝图工程 ({projectsData?.projects.length ?? 0})
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {(projectsData?.projects ?? []).map((proj) => {
              const isCurrent = proj.project_root === status?.project_root;
              return (
                <Card
                  key={proj.project_root}
                  onClick={() => {
                    setActiveProjectRoot(proj.project_root);
                    setPerspective("architecture");
                    setWorkface("design");
                  }}
                  className={cn(
                    "p-4 cursor-pointer transition-all",
                    isCurrent
                      ? "border-primary ring-2 ring-primary/15 bg-accent/35"
                      : "hover:border-foreground/30 hover:shadow-sm",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate text-[14px] font-semibold">{proj.project_name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {proj.committed_revision ? <Badge tone="blue">{proj.committed_revision}</Badge> : null}
                      {proj.has_pending_draft ? <Badge tone="amber">待合入</Badge> : null}
                    </div>
                  </div>
                  <p className="mt-1.5 truncate font-mono text-[12px] text-muted-foreground">{proj.project_root}</p>
                </Card>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
