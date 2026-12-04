import { Group, Panel, Separator } from "react-resizable-panels";
import { useStudioMutations } from "@/api/queries";
import type { BlueprintBundleResponse, DriftReport } from "@/api/types";
import { InspectorDrawer } from "@/components/InspectorDrawer";
import { OutlineTree } from "@/components/OutlineTree";
import { ArchitectureCanvas } from "@/perspectives/architecture/ArchitectureCanvas";
import { ContextStateView } from "@/perspectives/context-state/ContextStateView";
import { HarnessPolicyView } from "@/perspectives/harness-policy/HarnessPolicyView";
import { useWorkbenchStore } from "@/stores/workbench-store";

export function DesignWorkbench({
  projectRoot,
  bundle,
  driftReport,
}: {
  projectRoot: string | undefined;
  bundle: BlueprintBundleResponse;
  driftReport: DriftReport | null;
}) {
  const perspective = useWorkbenchStore((s) => s.perspective);
  const inspectorOpen = useWorkbenchStore((s) => s.inspectorOpen);
  const activeBlueprint = bundle.draft ?? bundle.committed;
  const { saveLayout } = useStudioMutations(projectRoot);

  if (!activeBlueprint) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-[14px] text-muted-foreground">
        工程已初始化，但尚未提交初始蓝图。请先通过 <code className="font-mono text-primary">use-agent-studio</code> 解析工程并执行{" "}
        <code className="font-mono">commit-init</code>。
      </div>
    );
  }

  return (
    <Group orientation="horizontal" id="design-workbench-panels" className="h-full w-full overflow-hidden">
      {/* Left: Semantic Outline Tree */}
      <Panel defaultSize="18%" minSize="14%" maxSize="28%" collapsible className="h-full overflow-hidden bg-card">
        <OutlineTree blueprint={activeBlueprint} driftReport={driftReport} />
      </Panel>

      <Separator className="w-px bg-border hover:bg-primary/60 transition-colors cursor-col-resize" />

      {/* Center: Three Orthogonal Perspectives */}
      <Panel
        defaultSize={inspectorOpen ? "54%" : "82%"}
        minSize="38%"
        className="h-full min-w-0 overflow-hidden"
      >
        {perspective === "architecture" ? (
          <ArchitectureCanvas
            blueprint={activeBlueprint}
            bindingLock={bundle.binding_lock}
            driftReport={driftReport}
            pendingChangeSet={bundle.pending_changeset}
            layout={bundle.layout}
            onSaveLayout={(nextLayout) => saveLayout.mutate(nextLayout)}
          />
        ) : null}
        {perspective === "context_state" ? <ContextStateView blueprint={activeBlueprint} /> : null}
        {perspective === "harness_policy" ? <HarnessPolicyView blueprint={activeBlueprint} /> : null}
      </Panel>

      {inspectorOpen ? (
        <>
          <Separator className="w-px bg-border hover:bg-primary/60 transition-colors cursor-col-resize" />

          {/* Right: Inspector + Binding Lock + Shiki Code Slice */}
          <Panel defaultSize="28%" minSize="22%" maxSize="44%" collapsible className="h-full min-w-0 overflow-hidden">
            <InspectorDrawer
              projectRoot={projectRoot}
              activeBlueprint={activeBlueprint}
              bindingLock={bundle.binding_lock}
              driftReport={driftReport}
            />
          </Panel>
        </>
      ) : null}
    </Group>
  );
}
