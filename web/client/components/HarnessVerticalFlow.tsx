import {
  ArrowDown,
  CheckCircle2,
  GitBranch,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { Blueprint } from "@/api/types";
import { Badge, Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { useWorkbenchStore } from "@/stores/workbench-store";

interface VerticalStepNode {
  id: string;
  badge: string;
  title: string;
  desc: string;
  edgeLabel?: string;
  tone?: "blue" | "amber" | "purple" | "green";
}

function VerticalConnector({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center py-1">
      <div className="h-3 w-0.5 bg-border" />
      {label ? (
        <span className="my-0.5 rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground shadow-2xs">
          {label}
        </span>
      ) : null}
      <ArrowDown className="h-3.5 w-3.5 text-muted-foreground" />
    </div>
  );
}

const NODE_TONES = {
  blue: "border-blue-500/35 bg-blue-500/5",
  amber: "border-amber-500/45 bg-amber-500/8",
  purple: "border-violet-500/35 bg-violet-500/5",
  green: "border-emerald-500/40 bg-emerald-500/8",
} as const;

const BADGE_TONES = {
  blue: "blue",
  amber: "amber",
  purple: "neutral",
  green: "green",
} as const;

/**
 * Renders a crisp vertical flowchart inside the right-hand Inspector drawer
 * whenever the user selects a Harness guardrail, Hook, Sandbox, Budget, or Quality Gate node.
 */
export function HarnessVerticalFlow({
  kind,
  selectedId,
  blueprint,
  isReviewSubflow = false,
}: {
  kind: string;
  selectedId: string;
  blueprint: Blueprint;
  isReviewSubflow?: boolean;
}) {
  const perspective = useWorkbenchStore((s) => s.perspective);
  const setPerspective = useWorkbenchStore((s) => s.setPerspective);
  const budget = blueprint.harness_policy_matrix.budget_and_recovery;
  const audit = blueprint.harness_engineering;
  const reviewSubflow = blueprint.topology.subflows.find((f) => f.id === selectedId);
  const hook = kind === "hook" ? blueprint.harness_policy_matrix.hooks.find((h) => h.id === selectedId) : undefined;
  const sandbox =
    kind === "sandbox_policy"
      ? blueprint.harness_policy_matrix.sandbox_policies.find((s) => s.id === selectedId)
      : undefined;
  const perm =
    kind === "tool_permission"
      ? blueprint.harness_policy_matrix.tool_permissions.find(
          (p) => (p.id ?? `${p.subject_id}:${p.tool_id}`) === selectedId,
        )
      : undefined;

  const isQualityGateFlow = isReviewSubflow || Boolean(reviewSubflow);
  const isolatedReviewer = blueprint.topology.agents.find((a) =>
    blueprint.state_context_contract.context_boundaries.some(
      (cb) => cb.target_id === a.id && !cb.inherits_parent_history,
    ),
  );
  const reviewExt = reviewSubflow?.unknown_extensions as Record<string, unknown> | undefined;
  const reviewSourceDoc = typeof reviewExt?.source_doc === "string" ? reviewExt.source_doc : "SKILL.md";
  const reviewStepTitles = (reviewSubflow?.steps ?? []).map((s) => (typeof s === "string" ? s : s.name));
  const fallbackEdge = reviewSubflow
    ? blueprint.topology.edges.find((e) => e.source === reviewSubflow.id && e.kind === "fallback")
    : undefined;
  const fallbackTargetFlow = fallbackEdge
    ? blueprint.topology.subflows.find((f) => f.id === fallbackEdge.target)
    : undefined;
  const deliveryEdge = reviewSubflow
    ? blueprint.topology.edges.find((e) => e.source === reviewSubflow.id && e.kind !== "fallback")
    : undefined;
  const deliveryTargetFlow = deliveryEdge
    ? blueprint.topology.subflows.find((f) => f.id === deliveryEdge.target)
    : blueprint.topology.subflows.find((f) => f.id.includes("delivery"));

  const steps: VerticalStepNode[] = isQualityGateFlow
    ? [
        {
          id: "hv_input",
          badge: isolatedReviewer ? "01 · 隔离送审输入" : "01 · 汇集自检输入",
          title: isolatedReviewer ? `交由独立角色 ${isolatedReviewer.name}` : "对照设定基准与本轮产出",
          desc: isolatedReviewer
            ? `在 inherits_parent_history=false 的独立上下文中仅接收制品与基准文档，不带制作过程辩解。`
            : `依据 ${reviewSourceDoc} 汇集本轮产出的文案或图像文件，准备进入逐项自检。`,
          tone: "blue",
          edgeLabel: isolatedReviewer ? "开启干净隔离上下文" : "进入清单逐项核对",
        },
        {
          id: "hv_reviewer",
          badge: "02 · 质量门禁核验",
          title: reviewSubflow?.name ?? "按质量清单逐项审查",
          desc:
            reviewStepTitles.length > 0
              ? reviewStepTitles.map((t, idx) => `${idx + 1}) ${t}`).join("；")
              : (typeof reviewExt?.summary_zh === "string" ? reviewExt.summary_zh : "逐条核对交付质量与一致性标准。"),
          tone: "purple",
          edgeLabel: "进入工程硬门禁",
        },
        {
          id: "hv_harness_5layer",
          badge: "03 · Harness 5 层体检",
          title: `工程护栏合规核验（当前 ${audit?.overall_score ?? 0}/100 · ${audit?.qualified_count ?? 0}/5 达标）`,
          desc: `核验入口规范预算、确定性探针、验收信号、上下文隔离边界与轮次熔断（max_turns=${budget.max_turns}, max_retries=${reviewSubflow?.max_retries ?? budget.max_retries}）。`,
          tone: "amber",
          edgeLabel: "终检判定分流",
        },
      ]
    : [
        {
          id: "hv_trigger",
          badge: "01 · 拦截触发",
          title: hook ? `生命周期钩子：${hook.event}` : sandbox ? `沙箱守卫：${sandbox.id}` : perm ? `工具鉴权：${perm.tool_id}` : "运行期护栏与预算总控",
          desc: hook
            ? `当事件命中匹配器 "${hook.matcher}" 时拦截调用并执行 ${hook.action}。`
            : sandbox
              ? `主体 ${sandbox.subject_id} 发起文件系统或网络访问请求时强制进入边界校验。`
              : perm
                ? `主体 ${perm.subject_id} 请求调用 ${perm.tool_id}（风险等级：${perm.risk_level}，超时 ${perm.timeout_ms}ms）。`
                : `主流程与子智能体每轮交互均受预算计数器与检查点策略（${budget.checkpoint_strategy}）监管。`,
          tone: "blue",
          edgeLabel: "进入确定性校验",
        },
        {
          id: "hv_enforce",
          badge: "02 · 规则与隔离检查",
          title: hook
            ? `执行动作：${hook.action}（${hook.enabled ? "已启用" : "已停用"}）`
            : sandbox
              ? `网络模式：${sandbox.network_mode}`
              : perm
                ? `权限策略：${perm.access}（${perm.guardrail_tier}）`
                : `轮次上限 ${budget.max_turns} 轮 / 重试上限 ${budget.max_retries} 次`,
          desc: sandbox
            ? `只读路径：${sandbox.fs_read_roots.join(", ") || "无"}；可写路径：${sandbox.fs_write_roots.join(", ") || "未放行"}。`
            : hook
              ? "依据代码锚定逻辑判定当前改动或路径是否在允许范围内，禁止绕过护栏。"
              : perm
                ? "低危只读按策略处理；高危写操作/发布必须满足授权层级。"
                : `连续失败达熔断阈值时执行兜底策略：${budget.fallback_behavior}。`,
          tone: "amber",
          edgeLabel: "输出执行裁决",
        },
      ];

  return (
    <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-gradient-to-b from-amber-500/5 via-card to-card p-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex items-center gap-1.5 text-[12px] font-bold text-amber-800 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>Harness 护栏内部竖向流程图</span>
        </div>
        <Badge tone="amber">竖向闭环</Badge>
      </div>

      {/* Vertical Flow Nodes */}
      <div className="flex flex-col items-stretch">
        {steps.map((st) => (
          <div key={st.id} className="flex flex-col items-stretch">
            <div className={cn("rounded-lg border p-2.5 shadow-2xs transition-colors", NODE_TONES[st.tone ?? "blue"])}>
              <div className="mb-1 flex items-center justify-between gap-1.5">
                <Badge tone={BADGE_TONES[st.tone ?? "blue"]}>{st.badge}</Badge>
              </div>
              <div className="text-[12px] font-bold text-foreground leading-snug">{st.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{st.desc}</p>
            </div>
            <VerticalConnector label={st.edgeLabel} />
          </div>
        ))}

        {/* Two-way Pass / Fail Decision Split */}
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <div className="rounded-lg border border-dashed border-red-500/45 bg-red-500/8 p-2.5 space-y-1">
            <div className="flex items-center gap-1 text-[11px] font-bold text-red-700 dark:text-red-300">
              {isQualityGateFlow ? <RotateCcw className="h-3.5 w-3.5 shrink-0" /> : <ShieldAlert className="h-3.5 w-3.5 shrink-0" />}
              <span>{isQualityGateFlow ? "未通过 (✗) 回修" : "越界 / 超限"}</span>
            </div>
            <p className="text-[11px] leading-relaxed text-foreground/85">
              {isQualityGateFlow
                ? fallbackTargetFlow
                  ? `退回「${fallbackTargetFlow.name}」修改；最多重试 ${reviewSubflow?.max_retries ?? budget.max_retries} 次。`
                  : `未达标项退回对应生产步骤修改；最多重试 ${reviewSubflow?.max_retries ?? budget.max_retries} 次。`
                : `硬阻断执行并触发人工介入 (HITL · ${budget.fallback_behavior})。`}
            </p>
          </div>

          <div className="rounded-lg border border-emerald-500/45 bg-emerald-500/8 p-2.5 space-y-1">
            <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{isQualityGateFlow ? "全绿通过 (✓)" : "合规放行"}</span>
            </div>
            <p className="text-[11px] leading-relaxed text-foreground/85">
              {isQualityGateFlow
                ? deliveryTargetFlow
                  ? `准予进入「${deliveryTargetFlow.name}」完成收尾交付。`
                  : "全部自检项核验通过，准予交付最终成品。"
                : "记录状态检查点并允许主流程继续推进下一步。"}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          {isQualityGateFlow ? <Sparkles className="h-3 w-3 text-amber-600" /> : <Lock className="h-3 w-3 text-amber-600" />}
          {isQualityGateFlow ? (isolatedReviewer ? "独立审查防确认偏差" : "清单自检把关后放行") : "确定性优先于提示词软约束"}
        </span>
        <span className="inline-flex items-center gap-1 font-mono">
          <GitBranch className="h-3 w-3" /> {blueprint.state_context_contract.context_boundaries.filter((c) => !c.inherits_parent_history).length} 隔离边界
        </span>
      </div>

      {perspective !== "harness_policy" ? (
        <Button size="sm" variant="outline" className="w-full" onClick={() => setPerspective("harness_policy")}>
          进入 5 层 Harness 规范体检台 →
        </Button>
      ) : null}
    </div>
  );
}
