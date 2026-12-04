import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Command as CommandIcon,
  Eye,
  GitCompare,
  Home,
  Layers,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { useBlueprintBundleQuery, useStatusQuery, useStudioMutations } from "@/api/queries";
import { CommandMenu } from "@/components/CommandMenu";
import { Badge, Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";
import { ChangeGatePage } from "@/views/ChangeGatePage";
import { DesignWorkbench } from "@/views/DesignWorkbench";
import { ProjectHub } from "@/views/ProjectHub";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

function WorkbenchApp() {
  const activeProjectRoot = useWorkbenchStore((s) => s.activeProjectRoot);
  const workface = useWorkbenchStore((s) => s.workface);
  const setWorkface = useWorkbenchStore((s) => s.setWorkface);
  const perspective = useWorkbenchStore((s) => s.perspective);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const setCommandMenuOpen = useWorkbenchStore((s) => s.setCommandMenuOpen);
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const lastNotice = useWorkbenchStore((s) => s.lastNotice);
  const setNotice = useWorkbenchStore((s) => s.setNotice);

  const { data: status } = useStatusQuery(activeProjectRoot, false);
  const { data: driftStatus } = useStatusQuery(activeProjectRoot, true);
  const { data: bundle, isLoading } = useBlueprintBundleQuery(activeProjectRoot);
  const { runDriftCheck } = useStudioMutations(activeProjectRoot);

  const driftReport = runDriftCheck.data?.drift_report ?? driftStatus?.drift_report ?? null;
  const activeBlueprint = bundle?.draft ?? bundle?.committed ?? null;

  const provenanceSummary = activeBlueprint
    ? (() => {
        const items = [
          ...activeBlueprint.topology.agents,
          ...activeBlueprint.topology.skills,
          ...activeBlueprint.topology.tools,
          ...activeBlueprint.topology.subflows,
          ...activeBlueprint.harness_policy_matrix.hooks,
        ];
        return {
          confirmed: items.filter((i) => i.provenance === "code_confirmed").length,
          inferred: items.filter((i) => i.provenance === "ai_inferred").length,
        };
      })()
    : null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Crisp 52px Top Bar */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4">
        {/* Left: Brand + Project + Provenance */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setWorkface("hub")}
            className="flex items-center gap-2 text-[14px] font-semibold tracking-tight hover:opacity-80 cursor-pointer"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <span>Agent Studio</span>
          </button>

          <span className="text-border">/</span>

          <button
            type="button"
            onClick={() => setWorkface("hub")}
            className="truncate max-w-[200px] text-[13px] font-semibold text-foreground hover:text-primary cursor-pointer"
          >
            {status?.manifest?.project_name ?? "未选择工程"}
          </button>

          {status?.manifest?.committed_revision ? (
            <Badge tone="blue">{status.manifest.committed_revision}</Badge>
          ) : null}

          {provenanceSummary ? (
            <span className="hidden 2xl:inline-flex items-center gap-2 text-[12px] text-muted-foreground ml-1">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {provenanceSummary.confirmed} 代码确认
              </span>
              <span className="text-border">·</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {provenanceSummary.inferred} AI 推断
              </span>
            </span>
          ) : null}
        </div>

        {/* Center: Workface & Perspectives */}
        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
          <div className="flex shrink-0 items-center rounded-lg border border-border bg-muted p-0.5">
            <button
              type="button"
              onClick={() => setWorkface("hub")}
              className={cn(
                "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors cursor-pointer",
                workface === "hub" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Home className="h-3.5 w-3.5 shrink-0" /> 项目总览
            </button>
            <button
              type="button"
              onClick={() => setWorkface("design")}
              className={cn(
                "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors cursor-pointer",
                workface === "design"
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" /> 架构工作台
            </button>
            <button
              type="button"
              onClick={() => setWorkface("gate")}
              className={cn(
                "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors cursor-pointer",
                workface === "gate" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <GitCompare className="h-3.5 w-3.5 shrink-0" /> 变更合入
              {status?.pending_changeset ? <span className="h-2 w-2 rounded-full bg-amber-500" /> : null}
            </button>
          </div>

          {workface === "design" ? (
            <div className="hidden lg:flex shrink-0 items-center rounded-lg border border-border bg-muted p-0.5">
              {(
                [
                  { id: "architecture", label: "全景拓扑", icon: Layers },
                  { id: "context_state", label: "上下文契约", icon: Eye },
                  { id: "harness_policy", label: "Harness 体检", icon: ShieldCheck },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPerspective(item.id)}
                    className={cn(
                      "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md px-3 py-1 text-[13px] font-medium transition-colors cursor-pointer",
                      perspective === item.id
                        ? "bg-card text-primary shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Right: Drift Check, Search, Theme */}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={driftReport?.has_drift ? "destructive" : "outline"}
            disabled={runDriftCheck.isPending}
            onClick={async () => {
              const res = await runDriftCheck.mutateAsync();
              if (res.drift_report?.has_drift) {
                setNotice({
                  kind: "warning",
                  text: `检测到 ${res.drift_report.drifted_count} 处外部代码漂移，请在右侧源码锚点面板对齐处理`,
                });
              } else {
                setNotice({ kind: "success", text: "按需漂移检查完成：代码与蓝图保持一致" });
              }
            }}
            title="按需扫描本地代码与映射锁是否一致"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", runDriftCheck.isPending && "animate-spin")} />
            <span className="hidden sm:inline">
              {driftReport?.has_drift ? `漂移 (${driftReport.drifted_count})` : "漂移检查"}
            </span>
          </Button>

          <Button size="sm" variant="outline" onClick={() => setCommandMenuOpen(true)} title="快捷搜索 (Ctrl/Cmd+K)">
            <CommandIcon className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px] text-muted-foreground">K</span>
          </Button>

          <Button size="icon" variant="ghost" onClick={toggleTheme} title="切换浅色 / 深色主题">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      {/* Notice Banner */}
      {lastNotice ? (
        <div
          className={cn(
            "flex items-center justify-between border-b border-border px-4 py-2 text-[13px]",
            lastNotice.kind === "error"
              ? "bg-red-500/10 text-red-700 dark:text-red-400"
              : lastNotice.kind === "warning"
                ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
                : lastNotice.kind === "success"
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "bg-primary/10 text-primary",
          )}
        >
          <span>{lastNotice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[12px] font-medium opacity-75 hover:opacity-100 cursor-pointer"
          >
            关闭
          </button>
        </div>
      ) : null}

      {/* Main Content */}
      <main className="flex flex-1 flex-col min-h-0 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-[13px] text-muted-foreground">
            正在加载工程蓝图...
          </div>
        ) : workface === "hub" ? (
          <ProjectHub status={status} bundle={bundle} />
        ) : workface === "gate" ? (
          <ChangeGatePage
            projectRoot={activeProjectRoot}
            pendingChangeSet={bundle?.pending_changeset ?? null}
          />
        ) : bundle ? (
          <DesignWorkbench
            projectRoot={activeProjectRoot}
            bundle={bundle}
            driftReport={driftReport}
          />
        ) : null}
      </main>

      <CommandMenu
        blueprint={activeBlueprint}
        onTriggerDriftCheck={() => void runDriftCheck.mutateAsync()}
      />
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WorkbenchApp />
    </QueryClientProvider>
  );
}
