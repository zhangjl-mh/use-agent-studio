import { Anchor, Code2, FileCode, GitBranch, RefreshCw, Sliders, Wrench, X } from "lucide-react";
import { useEffect, useState } from "react";
import { codeToHtml } from "shiki";
import { useFileSliceQuery, useStudioMutations } from "@/api/queries";
import type { BindingEntry, BindingLock, Blueprint, DriftReport } from "@/api/types";
import { Badge, Button, Card, Input, Textarea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";
import { HarnessVerticalFlow } from "./HarnessVerticalFlow";

interface InspectorDrawerProps {
  projectRoot: string | undefined;
  activeBlueprint: Blueprint;
  bindingLock: BindingLock | null;
  driftReport: DriftReport | null;
}

export function InspectorDrawer({
  projectRoot,
  activeBlueprint,
  bindingLock,
  driftReport,
}: InspectorDrawerProps) {
  const selectedEntity = useWorkbenchStore((s) => s.selectedEntity);
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);
  const setInspectorOpen = useWorkbenchStore((s) => s.setInspectorOpen);
  const inspectorTab = useWorkbenchStore((s) => s.inspectorTab);
  const setInspectorTab = useWorkbenchStore((s) => s.setInspectorTab);
  const theme = useWorkbenchStore((s) => s.theme);
  const setNotice = useWorkbenchStore((s) => s.setNotice);

  const { updateDraft, acceptDrift } = useStudioMutations(projectRoot);

  if (!selectedEntity) {
    return (
      <div className="flex h-full flex-col bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-[13px] font-semibold text-foreground">蓝图详情与源码切片</span>
          <Button size="icon" variant="ghost" onClick={() => setInspectorOpen(false)} title="收起面板">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
          <Sliders className="mb-3 h-7 w-7 opacity-40" />
          <p className="font-semibold text-foreground">点击画布卡片或左侧目录</p>
          <p className="mt-1.5 leading-relaxed">即可查看结构属性、步骤明细、源码锚点指纹与代码切片。</p>
        </div>
      </div>
    );
  }

  const binding: BindingEntry | undefined = bindingLock?.bindings.find(
    (b) => b.blueprint_path === selectedEntity.blueprintPath,
  );
  const driftItem = driftReport?.items.find((i) => i.blueprint_path === selectedEntity.blueprintPath);

  return (
    <div className="flex h-full flex-col bg-card">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-foreground">{selectedEntity.label}</span>
            <Badge tone="neutral">{selectedEntity.kind}</Badge>
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
            {selectedEntity.blueprintPath}
          </div>
        </div>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => {
            selectEntity(null);
            setInspectorOpen(false);
          }}
          title="关闭详情面板"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border px-3 pt-1.5 gap-1">
        {(
          [
            { id: "overview", label: "结构概览", icon: Sliders },
            { id: "binding", label: "源码锚点", icon: Anchor },
            { id: "code", label: "源码切片", icon: Code2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = inspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setInspectorTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium transition-colors cursor-pointer",
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {inspectorTab === "overview" ? (
          <OverviewEditor
            selectedKind={selectedEntity.kind}
            selectedId={selectedEntity.id}
            blueprint={activeBlueprint}
            isSaving={updateDraft.isPending}
            onSubmitDraft={async (nextBp) => {
              try {
                const res = await updateDraft.mutateAsync({ draftBlueprint: nextBp });
                if (!res.changed) {
                  setNotice({ kind: "info", text: "内容未变化，草案已保持与正式版一致。" });
                } else if (res.auto_committed_tier0) {
                  setNotice({
                    kind: "success",
                    text: `Tier 0 快车道已直接更新配置文件并升级至 ${res.changeset?.stage2_code_realization.merged_revision}`,
                  });
                } else {
                  setNotice({
                    kind: "warning",
                    text: `已生成 ${res.changeset?.risk_tier.toUpperCase()} 变更单 ${res.changeset?.changeset_id}，请通知宿主 use-agent-studio 在 Worktree 施工`,
                  });
                }
              } catch (err) {
                setNotice({ kind: "error", text: (err as Error).message });
              }
            }}
          />
        ) : null}

        {inspectorTab === "binding" ? (
          <div className="space-y-3 text-[13px]">
            {binding ? (
              <>
                <Card className="p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">治理区</span>
                    <Badge
                      tone={
                        binding.governance_zone === "managed_declarative"
                          ? "green"
                          : binding.governance_zone === "inferred_readonly"
                            ? "amber"
                            : "blue"
                      }
                    >
                      {binding.governance_zone}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">修改轨道</span>
                    <Badge tone={binding.tier0_patchable ? "green" : "neutral"}>
                      {binding.tier0_patchable
                        ? "Tier 0 支持直改"
                        : binding.governance_zone === "inferred_readonly"
                          ? "只读推断节点"
                          : "需 Agent Worktree"}
                    </Badge>
                  </div>
                  <div>
                    <div className="text-[12px] text-muted-foreground mb-1">绑定文件</div>
                    <div className="flex items-center gap-2 rounded-md bg-muted px-2.5 py-1.5 font-mono text-[12px]">
                      <FileCode className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate">{binding.file_path}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-muted-foreground mb-1">语义锚点 (Anchor)</div>
                    <pre className="overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-[12px] leading-relaxed">
                      {JSON.stringify(binding.anchor, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[12px] text-muted-foreground mb-1">契约指纹 (contract_hash)</div>
                    <div className="break-all font-mono text-[11px] text-muted-foreground">
                      {binding.contract_hash}
                    </div>
                  </div>
                </Card>

                {driftItem ? (
                  <Card className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">上次检查状态</span>
                      <Badge
                        tone={
                          driftItem.status === "in_sync"
                            ? "green"
                            : driftItem.status === "impl_modified_only" || driftItem.status === "inferred_skipped"
                              ? "blue"
                              : "amber"
                        }
                      >
                        {driftItem.status}
                      </Badge>
                    </div>
                    <p className="text-[12px] text-muted-foreground">{driftItem.details}</p>
                    {driftItem.status === "drifted_contract" || driftItem.status === "drifted_missing" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={acceptDrift.isPending}
                        onClick={() => void acceptDrift.mutateAsync([binding.id])}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> 接受当前代码指纹对齐
                      </Button>
                    ) : null}
                  </Card>
                ) : null}
              </>
            ) : (
              <Card className="p-4 text-muted-foreground">
                该节点暂无 Binding Lock 条目（属于纯架构推断或尚未锚定文件）。
              </Card>
            )}
          </div>
        ) : null}

        {inspectorTab === "code" ? (
          <CodeSlicePanel projectRoot={projectRoot} binding={binding} theme={theme} />
        ) : null}
      </div>
    </div>
  );
}

function CodeSlicePanel({
  projectRoot,
  binding,
  theme,
}: {
  projectRoot: string | undefined;
  binding: BindingEntry | undefined;
  theme: "dark" | "light";
}) {
  const { data, isLoading, error } = useFileSliceQuery(projectRoot, binding?.file_path, binding?.id);
  const [highlightedHtml, setHighlightedHtml] = useState<string>("");

  useEffect(() => {
    let active = true;
    if (!data?.snippet) {
      setHighlightedHtml("");
      return;
    }
    void codeToHtml(data.snippet, {
      lang: data.language === "text" ? "txt" : data.language,
      theme: theme === "dark" ? "github-dark-default" : "github-light-default",
    })
      .then((html) => {
        if (active) setHighlightedHtml(html);
      })
      .catch(() => {
        if (active) setHighlightedHtml("");
      });
    return () => {
      active = false;
    };
  }, [data?.snippet, data?.language, theme]);

  if (!binding) {
    return <Card className="p-4 text-[13px] text-muted-foreground">未绑定源码文件，无法预览切片。</Card>;
  }
  if (isLoading) {
    return <div className="py-8 text-center text-[13px] text-muted-foreground">正在加载源码切片...</div>;
  }
  if (error) {
    return <Card className="p-4 text-[13px] text-red-600">加载失败: {(error as Error).message}</Card>;
  }
  if (!data?.exists) {
    return <Card className="p-4 text-[13px] text-amber-700">文件不存在: {binding.file_path}</Card>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
        <span className="truncate font-mono">{data.file_path}</span>
        <span className="font-mono shrink-0">
          L{data.start_line}–L{data.end_line}
        </span>
      </div>
      <div className="text-[12px] font-medium text-primary">{data.anchor_summary}</div>
      <div className="overflow-hidden rounded-lg border border-border bg-muted/30 text-[12px] leading-relaxed [&_pre]:p-3.5 [&_pre]:m-0 [&_pre]:whitespace-pre-wrap [&_pre]:break-words">
        {highlightedHtml ? (
          <div dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
        ) : (
          <pre className="p-3.5 font-mono whitespace-pre-wrap break-words">{data.snippet}</pre>
        )}
      </div>
    </div>
  );
}

function OverviewEditor({
  selectedKind,
  selectedId,
  blueprint,
  isSaving,
  onSubmitDraft,
}: {
  selectedKind: string;
  selectedId: string;
  blueprint: Blueprint;
  isSaving: boolean;
  onSubmitDraft: (nextBp: Blueprint) => Promise<void>;
}) {
  const selectEntity = useWorkbenchStore((s) => s.selectEntity);
  const setShowUnifiedDeps = useWorkbenchStore((s) => s.setShowUnifiedDeps);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);

  const skill = selectedKind === "skill" ? blueprint.topology.skills.find((s) => s.id === selectedId) : undefined;
  const agent = selectedKind === "agent" ? blueprint.topology.agents.find((a) => a.id === selectedId) : undefined;
  const subflow =
    selectedKind === "subflow" ? blueprint.topology.subflows.find((f) => f.id === selectedId) : undefined;
  const tool = selectedKind === "tool" ? blueprint.topology.tools.find((t) => t.id === selectedId) : undefined;
  const hook =
    selectedKind === "hook" ? blueprint.harness_policy_matrix.hooks.find((h) => h.id === selectedId) : undefined;
  const sandbox =
    selectedKind === "sandbox_policy"
      ? blueprint.harness_policy_matrix.sandbox_policies.find((s) => s.id === selectedId)
      : undefined;
  const perm =
    selectedKind === "tool_permission"
      ? blueprint.harness_policy_matrix.tool_permissions.find(
          (p) => (p.id ?? `${p.subject_id}:${p.tool_id}`) === selectedId,
        )
      : undefined;

  const [skillDesc, setSkillDesc] = useState(skill?.description ?? "");
  const [skillTrigger, setSkillTrigger] = useState(skill?.trigger_condition ?? "");
  const [maxTurns, setMaxTurns] = useState(String(blueprint.harness_policy_matrix.budget_and_recovery.max_turns));
  const [maxRetries, setMaxRetries] = useState(String(blueprint.harness_policy_matrix.budget_and_recovery.max_retries));
  const [timeoutMs, setTimeoutMs] = useState(String(perm?.timeout_ms ?? 30000));
  const [accessLevel, setAccessLevel] = useState<"allow" | "allow_with_approval" | "deny">(
    perm?.access ?? "allow_with_approval",
  );
  const [networkMode, setNetworkMode] = useState<"disabled" | "restricted_allowlist" | "unrestricted">(
    sandbox?.network_mode ?? "disabled",
  );
  const [hookEnabled, setHookEnabled] = useState(hook?.enabled ?? true);

  useEffect(() => {
    setSkillDesc(skill?.description ?? "");
    setSkillTrigger(skill?.trigger_condition ?? "");
    setMaxTurns(String(blueprint.harness_policy_matrix.budget_and_recovery.max_turns));
    setMaxRetries(String(blueprint.harness_policy_matrix.budget_and_recovery.max_retries));
    setTimeoutMs(String(perm?.timeout_ms ?? 30000));
    setAccessLevel(perm?.access ?? "allow_with_approval");
    setNetworkMode(sandbox?.network_mode ?? "disabled");
    setHookEnabled(hook?.enabled ?? true);
  }, [selectedId, selectedKind, blueprint, skill, perm, sandbox, hook]);

  if (skill) {
    const ext = skill.unknown_extensions as Record<string, unknown> | undefined;
    const summaryZh = typeof ext?.summary_zh === "string" ? ext.summary_zh : null;
    const triageFlow = blueprint.topology.subflows.find((f) => f.id.includes("triage"));
    return (
      <div className="space-y-4 text-[13px]">
        {summaryZh ? (
          <Card className="p-3.5 space-y-2 border-emerald-500/30 bg-emerald-500/5">
            <div className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-300">技能核心能力</div>
            <p className="text-[13px] leading-relaxed text-foreground/90">{summaryZh}</p>
            {blueprint.topology.subflows.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="w-full mt-1"
                onClick={() => setShowUnifiedDeps(true)}
              >
                同图展开角色与工具依赖网 →
              </Button>
            ) : null}
          </Card>
        ) : null}

        {triageFlow && triageFlow.steps.length > 0 ? (
          <div className="space-y-2">
            <div className="text-[12px] font-semibold text-muted-foreground">入口判定步骤 ({triageFlow.steps.length})</div>
            <div className="space-y-1.5">
              {triageFlow.steps.map((st, idx) => (
                <Card key={typeof st === "string" ? st : st.id} className="p-2.5 flex items-start gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    {idx + 1}
                  </span>
                  <span className="text-[12px] leading-snug text-foreground">
                    {typeof st === "string" ? st : st.name}
                  </span>
                </Card>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">描述 (Tier 0 可直改 Frontmatter)</label>
          <Textarea rows={4} value={skillDesc} onChange={(e) => setSkillDesc(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">触发条件 (修改走 Tier 1 Worktree)</label>
          <Input value={skillTrigger} onChange={(e) => setSkillTrigger(e.target.value)} />
        </div>
        {skill.allowed_tools.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[12px] font-medium text-muted-foreground">声明允许工具</div>
            <div className="flex flex-wrap gap-1.5">
              {skill.allowed_tools.map((t) => (
                <Badge key={t} tone="neutral">
                  {t}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
        <Button
          className="w-full"
          disabled={isSaving}
          onClick={() => {
            const next = structuredClone(blueprint);
            const target = next.topology.skills.find((s) => s.id === skill.id)!;
            target.description = skillDesc;
            target.trigger_condition = skillTrigger;
            void onSubmitDraft(next);
          }}
        >
          {isSaving ? "提交中..." : "保存结构调整"}
        </Button>
      </div>
    );
  }

  const subflowKindZh: Record<string, string> = {
    conditional: "条件路由",
    sequential: "顺序流程",
    sequential_with_retry: "可重试流水线",
    loop: "质检回修环",
    parallel: "并行流程",
  };
  const stepKindZh: Record<string, string> = {
    agent_call: "角色调度",
    tool_call: "工具执行",
    check: "校验门禁",
    approval: "人工确认",
    transform: "结构转换",
    step: "执行步骤",
  };
  const failureZh: Record<string, string> = {
    retry: "自动重试",
    abort: "中止流程",
    fallback: "回退处理",
    escalate: "人工接管",
  };

  if (subflow) {
    const summaryZh =
      typeof (subflow.unknown_extensions as Record<string, unknown> | undefined)?.summary_zh === "string"
        ? ((subflow.unknown_extensions as Record<string, unknown>).summary_zh as string)
        : null;
    const refToolIds = Array.from(
      new Set(
        subflow.steps
          .map((s) => (typeof s === "string" ? undefined : s.target_ref))
          .filter((ref): ref is string => Boolean(ref && blueprint.topology.tools.some((t) => t.id === ref))),
      ),
    );
    const isReviewGate = subflow.id.includes("review") || subflow.kind === "loop";
    const audit = blueprint.harness_engineering;

    return (
      <div className="space-y-4 text-[13px]">
        <Card className="p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">流程模式</span>
            <Badge tone="blue">{subflowKindZh[subflow.kind] ?? subflow.kind}</Badge>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">最大重试次数</span>
            <span className="font-mono font-semibold">{subflow.max_retries}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">来源可信度</span>
            <Badge tone={subflow.provenance === "code_confirmed" ? "green" : "amber"}>
              {subflow.provenance === "code_confirmed" ? "代码确认" : "AI 推断"}
            </Badge>
          </div>
          {summaryZh ? <p className="pt-1 text-[13px] leading-relaxed text-foreground/90">{summaryZh}</p> : null}
        </Card>

        {isReviewGate ? (
          <HarnessVerticalFlow
            kind="subflow"
            selectedId={subflow.id}
            blueprint={blueprint}
            isReviewSubflow
          />
        ) : null}

        {isReviewGate && audit ? (
          <Card className="p-3.5 space-y-2 border-amber-500/35 bg-amber-500/5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                关联 Harness 5 层规范体检
              </span>
              <Badge tone={audit.overall_score >= 80 ? "green" : "amber"}>
                {audit.overall_score}/100 ({audit.qualified_count}/5)
              </Badge>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => setPerspective("harness_policy")}
            >
              查看完整 5 层体检与护栏 →
            </Button>
          </Card>
        ) : null}

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground">
            <GitBranch className="h-3.5 w-3.5" />
            <span>本阶段内部步骤 ({subflow.steps.length})</span>
          </div>
          <div className="space-y-2">
            {subflow.steps.map((step, idx) => {
              const isStr = typeof step === "string";
              const name = isStr ? step : step.name;
              const kind = isStr ? "step" : step.kind;
              const onFailure = isStr ? undefined : step.on_failure;
              return (
                <Card key={isStr ? `${idx}-${step}` : step.id} className="p-3 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                      {idx + 1}
                    </span>
                    <span className="text-[13px] font-medium leading-snug text-foreground">{name}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pl-7">
                    <Badge tone="neutral">{stepKindZh[kind] ?? kind}</Badge>
                    {onFailure ? <Badge tone="amber">失败：{failureZh[onFailure] ?? onFailure}</Badge> : null}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        {refToolIds.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground">
              <Wrench className="h-3.5 w-3.5" />
              <span>本阶段调用的底层工具（点击看代码）</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {refToolIds.map((tId) => {
                const targetTool = blueprint.topology.tools.find((tl) => tl.id === tId);
                return (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => {
                      setShowUnifiedDeps(true);
                      selectEntity({
                        kind: "tool",
                        id: tId,
                        blueprintPath: `$.topology.tools[id=${tId}]`,
                        label: targetTool?.name ?? tId,
                      });
                    }}
                    className="cursor-pointer"
                  >
                    <Badge tone="blue">{targetTool?.name ?? tId}</Badge>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const toolKindZh: Record<string, string> = {
    local_script: "本地脚本",
    external_api: "外部 API",
    mcp: "MCP 工具",
    builtin: "命令行工具",
  };

  if (tool) {
    return (
      <div className="space-y-4 text-[13px]">
        <Card className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">工具类型</span>
            <Badge tone="neutral">{toolKindZh[tool.kind] ?? tool.kind}</Badge>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">锚定状态</span>
            <Badge tone={tool.provenance === "code_confirmed" ? "green" : "amber"}>
              {tool.provenance === "code_confirmed" ? "真实脚本文件锚定" : "文档声明推断"}
            </Badge>
          </div>
          {tool.description ? (
            <div className="pt-1 text-[13px] leading-relaxed text-foreground/90">{tool.description}</div>
          ) : null}
        </Card>

        {Object.keys(tool.unknown_extensions ?? {}).length > 0 ? (
          <Card className="p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground">
              <Wrench className="h-3.5 w-3.5" /> 元信息
            </div>
            <pre className="overflow-x-auto rounded bg-muted p-2.5 font-mono text-[12px]">
              {JSON.stringify(tool.unknown_extensions, null, 2)}
            </pre>
          </Card>
        ) : null}
      </div>
    );
  }

  if (selectedKind === "budget_recovery") {
    return (
      <div className="space-y-4 text-[13px]">
        <HarnessVerticalFlow kind="budget_recovery" selectedId={selectedId} blueprint={blueprint} />
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">max_turns (Tier 0 直改 YAML)</label>
          <Input type="number" value={maxTurns} onChange={(e) => setMaxTurns(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">max_retries (Tier 0 直改 YAML)</label>
          <Input type="number" value={maxRetries} onChange={(e) => setMaxRetries(e.target.value)} />
        </div>
        <Button
          className="w-full"
          disabled={isSaving}
          onClick={() => {
            const next = structuredClone(blueprint);
            next.harness_policy_matrix.budget_and_recovery.max_turns = Number(maxTurns) || 25;
            next.harness_policy_matrix.budget_and_recovery.max_retries = Number(maxRetries) || 0;
            void onSubmitDraft(next);
          }}
        >
          {isSaving ? "应用中..." : "Tier 0 快速应用"}
        </Button>
      </div>
    );
  }

  if (perm) {
    return (
      <div className="space-y-4 text-[13px]">
        <HarnessVerticalFlow kind="tool_permission" selectedId={selectedId} blueprint={blueprint} />
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">放行策略（提权将触发 Tier 2 警示）</label>
          <select
            value={accessLevel}
            onChange={(e) => setAccessLevel(e.target.value as typeof accessLevel)}
            className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px]"
          >
            <option value="allow">allow (直接放行)</option>
            <option value="allow_with_approval">allow_with_approval (人工审批)</option>
            <option value="deny">deny (禁止)</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">超时毫秒数 (Tier 0 直改 JSON)</label>
          <Input type="number" value={timeoutMs} onChange={(e) => setTimeoutMs(e.target.value)} />
        </div>
        <Button
          className="w-full"
          disabled={isSaving}
          onClick={() => {
            const next = structuredClone(blueprint);
            const target = next.harness_policy_matrix.tool_permissions.find(
              (p) => (p.id ?? `${p.subject_id}:${p.tool_id}`) === selectedId,
            )!;
            target.access = accessLevel;
            target.timeout_ms = Number(timeoutMs) || 30000;
            void onSubmitDraft(next);
          }}
        >
          {isSaving ? "提交中..." : "应用权限变更"}
        </Button>
      </div>
    );
  }

  if (sandbox) {
    return (
      <div className="space-y-4 text-[13px]">
        <HarnessVerticalFlow kind="sandbox_policy" selectedId={sandbox.id} blueprint={blueprint} />
        <div className="space-y-1.5">
          <label className="text-[12px] font-medium text-muted-foreground">网络模式（放宽将触发 Tier 2 高危门禁）</label>
          <select
            value={networkMode}
            onChange={(e) => setNetworkMode(e.target.value as typeof networkMode)}
            className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-[13px]"
          >
            <option value="disabled">disabled (完全断网)</option>
            <option value="restricted_allowlist">restricted_allowlist (白名单)</option>
            <option value="unrestricted">unrestricted (不限制 - 高危)</option>
          </select>
        </div>
        <Button
          className="w-full"
          disabled={isSaving}
          onClick={() => {
            const next = structuredClone(blueprint);
            const target = next.harness_policy_matrix.sandbox_policies.find((s) => s.id === sandbox.id)!;
            target.network_mode = networkMode;
            void onSubmitDraft(next);
          }}
        >
          {isSaving ? "提交中..." : "保存沙箱变更"}
        </Button>
      </div>
    );
  }

  if (hook) {
    return (
      <div className="space-y-4 text-[13px]">
        <HarnessVerticalFlow kind="hook" selectedId={hook.id} blueprint={blueprint} />
        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <span>Hook 启用状态（关闭触发 Tier 2）</span>
          <input
            type="checkbox"
            checked={hookEnabled}
            onChange={(e) => setHookEnabled(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
        </div>
        <div className="text-[12px] text-muted-foreground">匹配器: {hook.matcher}</div>
        <Button
          className="w-full"
          disabled={isSaving}
          onClick={() => {
            const next = structuredClone(blueprint);
            const target = next.harness_policy_matrix.hooks.find((h) => h.id === hook.id)!;
            target.enabled = hookEnabled;
            void onSubmitDraft(next);
          }}
        >
          {isSaving ? "提交中..." : "更新 Hook 策略"}
        </Button>
      </div>
    );
  }

  const agentKindZh: Record<string, string> = {
    router: "路由分发角色",
    autonomous_loop: "主执行循环",
    subagent: "独立子智能体",
    worker: "执行 Worker",
  };

  if (agent) {
    return (
      <div className="space-y-4 text-[13px]">
        <Card className="p-3.5 space-y-2.5">
          <div className="flex justify-between">
            <span className="text-muted-foreground">运行模式</span>
            <Badge tone="blue">{agentKindZh[agent.kind] ?? agent.kind}</Badge>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">模型配置</span>
            <span className="text-[12px] font-medium text-foreground">{agent.model_profile}</span>
          </div>
          {agent.system_prompt_summary ? (
            <p className="pt-1 text-[13px] leading-relaxed text-foreground/90">{agent.system_prompt_summary}</p>
          ) : null}
        </Card>

        {agent.skill_refs.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">挂载 Skills</div>
            <div className="flex flex-wrap gap-1.5">
              {agent.skill_refs.map((s) => {
                const target = blueprint.topology.skills.find((sk) => sk.id === s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() =>
                      selectEntity({
                        kind: "skill",
                        id: s,
                        blueprintPath: `$.topology.skills[id=${s}]`,
                        label: target?.name ?? s,
                      })
                    }
                    className="cursor-pointer"
                  >
                    <Badge tone="green">{target?.name ?? s}</Badge>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {agent.subagent_refs.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">下游协作角色</div>
            <div className="flex flex-wrap gap-1.5">
              {agent.subagent_refs.map((subId) => {
                const target = blueprint.topology.agents.find((ag) => ag.id === subId);
                return (
                  <button
                    key={subId}
                    type="button"
                    onClick={() =>
                      selectEntity({
                        kind: "agent",
                        id: subId,
                        blueprintPath: `$.topology.agents[id=${subId}]`,
                        label: target?.name ?? subId,
                      })
                    }
                    className="cursor-pointer"
                  >
                    <Badge tone="blue">{target?.name ?? subId}</Badge>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {agent.tool_refs.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">关联工具 ({agent.tool_refs.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {agent.tool_refs.map((tId) => {
                const target = blueprint.topology.tools.find((tl) => tl.id === tId);
                return (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => {
                      setShowUnifiedDeps(true);
                      selectEntity({
                        kind: "tool",
                        id: tId,
                        blueprintPath: `$.topology.tools[id=${tId}]`,
                        label: target?.name ?? tId,
                      });
                    }}
                    className="cursor-pointer"
                  >
                    <Badge tone="neutral">{target?.name ?? tId}</Badge>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <Card className="p-4 text-[13px] text-muted-foreground">
      当前项（{selectedId}）可在“源码锚点”与“源码切片”中查看原始工程绑定细节。
    </Card>
  );
}
