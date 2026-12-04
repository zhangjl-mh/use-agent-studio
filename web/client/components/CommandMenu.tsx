import { Command } from "cmdk";
import { Eye, GitCompare, GitFork, Home, Network, RefreshCw, Search, ShieldCheck, Sparkles } from "lucide-react";
import { useEffect } from "react";
import type { Blueprint } from "@/api/types";
import { useWorkbenchStore } from "@/stores/workbench-store";

export function CommandMenu({
  blueprint,
  onTriggerDriftCheck,
}: {
  blueprint: Blueprint | null;
  onTriggerDriftCheck: () => void;
}) {
  const open = useWorkbenchStore((s) => s.commandMenuOpen);
  const setOpen = useWorkbenchStore((s) => s.setCommandMenuOpen);
  const setWorkface = useWorkbenchStore((s) => s.setWorkface);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const setGraphMode = useWorkbenchStore((s) => s.setGraphMode);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-[14vh] backdrop-blur-xs"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Agent Studio Command Palette" className="w-full">
          <div className="flex items-center border-b border-border px-3">
            <Search className="mr-2 h-4 w-4 text-muted-foreground" />
            <Command.Input
              autoFocus
              placeholder="搜索节点、Skills、工具、或切换工作台视角..."
              className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 text-xs">
            <Command.Empty className="py-6 text-center text-muted-foreground">未找到匹配项</Command.Empty>

            <Command.Group heading="工作台导航" className="px-1 py-1 text-[10px] font-semibold text-muted-foreground">
              <Command.Item
                onSelect={() => {
                  setWorkface("hub");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <Home className="h-3.5 w-3.5" /> 切换到 项目首页
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setWorkface("design");
                  setPerspective("architecture");
                  setGraphMode("tree");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <GitFork className="h-3.5 w-3.5" /> 全景架构 · 导图态 (Tree)
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setWorkface("design");
                  setPerspective("architecture");
                  setGraphMode("flow");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <Network className="h-3.5 w-3.5" /> 全景架构 · 流程态 (Flow)
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setWorkface("design");
                  setPerspective("context_state");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" /> 上下文与状态视野
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setWorkface("design");
                  setPerspective("harness_policy");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Harness 护栏与权限
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setWorkface("gate");
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <GitCompare className="h-3.5 w-3.5" /> 变更校验与合入页
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onTriggerDriftCheck();
                  setOpen(false);
                }}
                className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 执行按需外部漂移扫描
              </Command.Item>
            </Command.Group>

            {blueprint ? (
              <Command.Group heading="定位蓝图元素" className="px-1 py-1 text-[10px] font-semibold text-muted-foreground">
                {blueprint.topology.agents.map((a) => (
                  <Command.Item
                    key={a.id}
                    onSelect={() => {
                      setWorkface("design");
                      setPerspective("architecture");
                      selectEntity({
                        kind: "agent",
                        id: a.id,
                        blueprintPath: `$.topology.agents[id=${a.id}]`,
                        label: a.name,
                      });
                      setOpen(false);
                    }}
                    className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-primary" /> Agent: {a.name}
                  </Command.Item>
                ))}
                {blueprint.topology.skills.map((s) => (
                  <Command.Item
                    key={s.id}
                    onSelect={() => {
                      setWorkface("design");
                      setPerspective("architecture");
                      selectEntity({
                        kind: "skill",
                        id: s.id,
                        blueprintPath: `$.topology.skills[id=${s.id}]`,
                        label: s.name,
                      });
                      setOpen(false);
                    }}
                    className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-emerald-500" /> Skill: {s.name}
                  </Command.Item>
                ))}
                {blueprint.harness_policy_matrix.hooks.map((h) => (
                  <Command.Item
                    key={h.id}
                    onSelect={() => {
                      setWorkface("design");
                      setPerspective("harness_policy");
                      selectEntity({
                        kind: "hook",
                        id: h.id,
                        blueprintPath: `$.harness_policy_matrix.hooks[id=${h.id}]`,
                        label: h.action,
                      });
                      setOpen(false);
                    }}
                    className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-500" /> Hook: {h.action}
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
