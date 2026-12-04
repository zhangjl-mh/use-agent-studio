import { PatchDiff } from "@pierre/diffs/react";
import { CheckCircle2, FileWarning, GitMerge, Play, ShieldAlert, Trash2, XCircle } from "lucide-react";
import { useState } from "react";
import { useStudioMutations } from "@/api/queries";
import type { ChangeSet } from "@/api/types";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";

export function ChangeGatePage({
  projectRoot,
  pendingChangeSet,
}: {
  projectRoot: string | undefined;
  pendingChangeSet: ChangeSet | null;
}) {
  const theme = useWorkbenchStore((s) => s.theme);
  const setNotice = useWorkbenchStore((s) => s.setNotice);
  const setWorkface = useWorkbenchStore((s) => s.setWorkface);

  const { verifyChangeSet, mergeChangeSet, rejectChangeSet } = useStudioMutations(projectRoot);
  const [diffStyle, setDiffStyle] = useState<"split" | "unified">("split");
  const [tier2Reason, setTier2Reason] = useState("");

  if (!pendingChangeSet) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <CheckCircle2 className="mb-3 h-8 w-8 text-emerald-500/70" />
        <h2 className="text-sm font-semibold">当前没有挂起的变更单</h2>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          在“结构设计主台”做出 Tier 1 / Tier 2 修改后，系统会自动在此生成语义 Diff 与允许改动白名单，等待宿主{" "}
          <code className="font-mono text-primary">use-agent-studio</code> 在 Worktree 完成施工并验证。
        </p>
        <Button className="mt-4" variant="outline" onClick={() => setWorkface("design")}>
          返回设计主台
        </Button>
      </div>
    );
  }

  const cs = pendingChangeSet;
  const report = cs.stage2_code_realization.verification_report;
  const patchText = cs.stage2_code_realization.code_diff_patch ?? "";
  const isTier2 = cs.risk_tier === "tier_2";

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Status Header */}
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold font-mono">{cs.changeset_id}</h1>
                <Badge tone={cs.risk_tier === "tier_2" ? "red" : cs.risk_tier === "tier_1" ? "blue" : "green"}>
                  {cs.risk_tier.toUpperCase()}
                </Badge>
                <Badge
                  tone={
                    cs.status === "ready_to_merge"
                      ? "green"
                      : cs.status === "scope_violated" || cs.status === "verification_failed"
                        ? "red"
                        : "amber"
                  }
                >
                  {cs.status}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">基于 {cs.base_revision}</span>
              </div>
              {cs.risk_reasons.length > 0 ? (
                <p className="mt-1.5 text-xs text-muted-foreground">{cs.risk_reasons.join(" · ")}</p>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {cs.stage2_code_realization.worktree_path ? (
                <Button
                  variant="outline"
                  disabled={verifyChangeSet.isPending}
                  onClick={async () => {
                    try {
                      const res = await verifyChangeSet.mutateAsync();
                      setNotice({
                        kind: res.status === "ready_to_merge" ? "success" : "warning",
                        text: `门禁验证完成：${res.status}`,
                      });
                    } catch (err) {
                      setNotice({ kind: "error", text: (err as Error).message });
                    }
                  }}
                >
                  <Play className="h-3.5 w-3.5" /> 重新运行 4 项门禁
                </Button>
              ) : null}

              <Button
                variant="destructive"
                disabled={rejectChangeSet.isPending}
                onClick={async () => {
                  try {
                    await rejectChangeSet.mutateAsync();
                    setNotice({ kind: "info", text: `已废弃变更单 ${cs.changeset_id} 并清理 Worktree` });
                  } catch (err) {
                    setNotice({ kind: "error", text: (err as Error).message });
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> 废弃并销毁副本
              </Button>

              <Button
                disabled={
                  cs.status !== "ready_to_merge" ||
                  mergeChangeSet.isPending ||
                  (isTier2 && !tier2Reason.trim() && !cs.tier2_confirmed?.confirmed)
                }
                onClick={async () => {
                  try {
                    const merged = await mergeChangeSet.mutateAsync(isTier2 ? tier2Reason.trim() : undefined);
                    setNotice({
                      kind: "success",
                      text: `已原子合入主目录并推进至 ${merged.stage2_code_realization.merged_revision}`,
                    });
                    setWorkface("design");
                  } catch (err) {
                    setNotice({ kind: "error", text: (err as Error).message });
                  }
                }}
              >
                <GitMerge className="h-3.5 w-3.5" /> 确认合入主目录
              </Button>
            </div>
          </div>

          {cs.stage2_code_realization.circuit_breaker_tripped ? (
            <div className="rounded-lg border border-red-500/50 bg-red-500/15 px-4 py-3 text-xs text-red-400">
              <strong>防死循环熔断已触发（HITL）：</strong>
              {cs.stage2_code_realization.circuit_breaker_reason}
            </div>
          ) : null}

          {isTier2 ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-500">
                <ShieldAlert className="h-4 w-4" />
                Tier 2 高危权限/沙箱边界变更，合入前必须填写显式确认理由：
              </div>
              <Input
                value={tier2Reason}
                onChange={(e) => setTier2Reason(e.target.value)}
                placeholder="例如：已复核网络放开风险，仅用于受控测试环境..."
              />
            </div>
          ) : null}

          {cs.status === "ready_for_agent" ? (
            <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-xs text-foreground">
              等待施工：请回到终端/IDE 对宿主 <code className="font-mono text-primary">use-agent-studio</code> 说：
              <strong className="ml-1">“结构已修改完毕，请按最新变更编排工程”</strong>
            </div>
          ) : null}
        </Card>

        {/* Stage 1 Semantic Diff + Whitelist */}
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-7 p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Stage 1 · 语义变更清单 ({cs.stage1_design_intent.semantic_ops.length})
            </h2>
            <div className="space-y-2">
              {cs.stage1_design_intent.semantic_ops.map((op, i) => (
                <div key={i} className="rounded-md border border-border bg-muted/30 p-2.5 text-xs space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={op.op === "add" ? "blue" : op.op === "remove" ? "red" : "amber"}>{op.op}</Badge>
                    <span className="font-mono text-[11px] truncate">{op.target_path}</span>
                  </div>
                  {op.before !== undefined || op.after !== undefined ? (
                    <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                      <div className="rounded bg-red-500/10 px-2 py-1 text-red-400 truncate">
                        - {JSON.stringify(op.before)}
                      </div>
                      <div className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-400 truncate">
                        + {JSON.stringify(op.after)}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </Card>

          <Card className="lg:col-span-5 p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              允许改动白名单 (Strict Scope)
            </h2>
            <div className="space-y-1.5">
              {cs.stage1_design_intent.allowed_scope.files.length > 0 ? (
                cs.stage1_design_intent.allowed_scope.files.map((f) => (
                  <div key={f} className="rounded bg-muted/50 px-2.5 py-1.5 font-mono text-[11px]">
                    {f}
                  </div>
                ))
              ) : (
                <div className="text-xs text-muted-foreground">暂无绑定文件白名单</div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">{cs.stage1_design_intent.forbidden_policy}</p>
          </Card>
        </div>

        {/* 4 Independent Verification Gates */}
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Stage 2 · 四项独立验证门禁（Worktree 内执行，AI 不可自证）
            </h2>
            {report ? (
              <span className="font-mono text-[11px] text-muted-foreground">验证时间: {report.verified_at}</span>
            ) : null}
          </div>

          {report ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {report.gates.map((g) => (
                <div
                  key={g.gate}
                  className={cn(
                    "rounded-lg border p-3 space-y-1.5",
                    g.passed ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/40 bg-red-500/10",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold">{g.gate}</span>
                    {g.passed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <XCircle className="h-4 w-4 text-red-500" />
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">{g.details}</p>
                  {g.items.length > 0 ? (
                    <div className="max-h-20 overflow-y-auto rounded bg-background/60 p-1.5 font-mono text-[10px] text-red-400">
                      {g.items.join("\n")}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
              <FileWarning className="h-4 w-4" />
              <span>宿主 Agent 尚未在 Worktree 完成施工并触发 `studio changeset verify`。</span>
            </div>
          )}
        </Card>

        {/* Real Worktree Diff Viewer powered by @pierre/diffs */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span>Worktree 真实代码 Diff</span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {cs.stage2_code_realization.actual_touched_files.length} 个文件变更
              </span>
            </div>
            <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
              <button
                type="button"
                onClick={() => setDiffStyle("split")}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] cursor-pointer",
                  diffStyle === "split" ? "bg-accent text-foreground font-medium" : "text-muted-foreground",
                )}
              >
                Split
              </button>
              <button
                type="button"
                onClick={() => setDiffStyle("unified")}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] cursor-pointer",
                  diffStyle === "unified" ? "bg-accent text-foreground font-medium" : "text-muted-foreground",
                )}
              >
                Unified
              </button>
            </div>
          </div>

          {patchText.trim() ? (
            <div className="max-h-[520px] overflow-auto">
              <PatchDiff
                patch={patchText}
                options={{
                  diffStyle,
                  theme: theme === "dark" ? "pierre-dark" : "pierre-light",
                }}
              />
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-muted-foreground">
              暂无可展示的 Git Patch（Worktree 施工并执行 verify 后将自动呈现代码 Diff）。
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
