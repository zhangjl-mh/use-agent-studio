import { create } from "zustand";

export type Workface = "hub" | "design" | "gate";
export type Perspective = "architecture" | "context_state" | "harness_policy";
export type GraphMode = "tree" | "flow";
export type FlowDirection = "RIGHT" | "DOWN";
export type ArchScope = "flowchart" | "detail";
export type InspectorTab = "overview" | "binding" | "code";

export type EntityKind =
  | "agent"
  | "skill"
  | "tool"
  | "subflow"
  | "state_field"
  | "context_boundary"
  | "tool_permission"
  | "sandbox_policy"
  | "hook"
  | "budget_recovery";

export interface SelectedEntity {
  kind: EntityKind;
  id: string;
  blueprintPath: string;
  label: string;
}

interface WorkbenchState {
  activeProjectRoot: string | undefined;
  workface: Workface;
  perspective: Perspective;
  archScope: ArchScope;
  drillSkillId: string | null;
  graphMode: GraphMode;
  flowDirection: FlowDirection;
  showToolNodes: boolean;
  showUnifiedDeps: boolean | null;
  inspectorOpen: boolean;
  selectedEntity: SelectedEntity | null;
  inspectorTab: InspectorTab;
  spotlightEnabled: boolean;
  collapsedNodeIds: Record<string, boolean>;
  commandMenuOpen: boolean;
  theme: "dark" | "light";
  lastNotice: { kind: "info" | "success" | "warning" | "error"; text: string } | null;

  setActiveProjectRoot: (path: string | undefined) => void;
  setWorkface: (w: Workface) => void;
  setPerspective: (p: Perspective) => void;
  setArchScope: (scope: ArchScope) => void;
  enterSkillDetail: (skillId?: string | null) => void;
  exitToFlowchart: () => void;
  setGraphMode: (m: GraphMode) => void;
  setFlowDirection: (d: FlowDirection) => void;
  setShowToolNodes: (show: boolean) => void;
  setShowUnifiedDeps: (show: boolean | null) => void;
  setInspectorOpen: (open: boolean) => void;
  selectEntity: (entity: SelectedEntity | null) => void;
  setInspectorTab: (t: InspectorTab) => void;
  toggleSpotlight: () => void;
  toggleCollapsedNode: (id: string) => void;
  setCommandMenuOpen: (open: boolean) => void;
  toggleTheme: () => void;
  setNotice: (notice: WorkbenchState["lastNotice"]) => void;
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  activeProjectRoot: undefined,
  workface: "design",
  perspective: "architecture",
  archScope: "flowchart",
  drillSkillId: null,
  graphMode: "flow",
  flowDirection: "RIGHT",
  showToolNodes: false,
  showUnifiedDeps: null,
  inspectorOpen: false,
  selectedEntity: null,
  inspectorTab: "overview",
  spotlightEnabled: true,
  collapsedNodeIds: {},
  commandMenuOpen: false,
  theme: "light",
  lastNotice: null,

  setActiveProjectRoot: (activeProjectRoot) =>
    set({
      activeProjectRoot,
      archScope: "flowchart",
      drillSkillId: null,
      showUnifiedDeps: null,
      selectedEntity: null,
      inspectorOpen: false,
      collapsedNodeIds: {},
    }),
  setWorkface: (workface) => set({ workface }),
  setPerspective: (perspective) => set({ perspective }),
  setArchScope: (archScope) => set({ archScope, selectedEntity: null }),
  enterSkillDetail: (skillId = null) =>
    set({
      archScope: "flowchart",
      drillSkillId: skillId,
      showUnifiedDeps: true,
    }),
  exitToFlowchart: () =>
    set({
      archScope: "flowchart",
      drillSkillId: null,
      selectedEntity: null,
      inspectorOpen: false,
    }),
  setGraphMode: (graphMode) => set({ graphMode }),
  setFlowDirection: (flowDirection) => set({ flowDirection }),
  setShowToolNodes: (showToolNodes) => set({ showToolNodes }),
  setShowUnifiedDeps: (showUnifiedDeps) => set({ showUnifiedDeps }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  selectEntity: (selectedEntity) =>
    set((s) => ({
      selectedEntity,
      inspectorOpen: selectedEntity ? true : s.inspectorOpen,
    })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  toggleSpotlight: () => set((s) => ({ spotlightEnabled: !s.spotlightEnabled })),
  toggleCollapsedNode: (id) =>
    set((s) => ({
      collapsedNodeIds: { ...s.collapsedNodeIds, [id]: !s.collapsedNodeIds[id] },
    })),
  setCommandMenuOpen: (commandMenuOpen) => set({ commandMenuOpen }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      return { theme: next };
    }),
  setNotice: (lastNotice) => set({ lastNotice }),
}));
