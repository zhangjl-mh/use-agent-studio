import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { studioApi } from "./client";
import type { Layout } from "./types";

export const queryKeys = {
  projects: ["projects"] as const,
  status: (project?: string, drift?: boolean) => ["status", project ?? "active", Boolean(drift)] as const,
  blueprint: (project?: string) => ["blueprint", project ?? "active"] as const,
  fileSlice: (project: string | undefined, path: string, bindingId?: string) =>
    ["fileSlice", project ?? "active", path, bindingId ?? ""] as const,
};

export function useProjectsQuery() {
  return useQuery({
    queryKey: queryKeys.projects,
    queryFn: () => studioApi.getProjects(),
  });
}

export function useStatusQuery(projectRoot?: string, checkDrift = false) {
  return useQuery({
    queryKey: queryKeys.status(projectRoot, checkDrift),
    queryFn: () => studioApi.getStatus(projectRoot, checkDrift),
  });
}

export function useBlueprintBundleQuery(projectRoot?: string) {
  return useQuery({
    queryKey: queryKeys.blueprint(projectRoot),
    queryFn: () => studioApi.getBlueprintBundle(projectRoot),
  });
}

export function useFileSliceQuery(
  projectRoot: string | undefined,
  filePath: string | undefined,
  bindingId?: string,
) {
  return useQuery({
    queryKey: queryKeys.fileSlice(projectRoot, filePath ?? "", bindingId),
    queryFn: () => studioApi.getFileSlice(projectRoot, filePath!, bindingId),
    enabled: Boolean(filePath),
  });
}

export function useStudioMutations(projectRoot?: string) {
  const qc = useQueryClient();

  const invalidateProject = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.projects }),
      qc.invalidateQueries({ queryKey: ["status", projectRoot ?? "active"] }),
      qc.invalidateQueries({ queryKey: queryKeys.blueprint(projectRoot) }),
      qc.invalidateQueries({ queryKey: ["fileSlice", projectRoot ?? "active"] }),
    ]);
  };

  const openProject = useMutation({
    mutationFn: (path: string) => studioApi.openProject(path),
    onSuccess: () => qc.invalidateQueries(),
  });

  const saveLayout = useMutation({
    mutationFn: (layout: Layout) => studioApi.updateLayout(projectRoot, layout),
  });

  const updateDraft = useMutation({
    mutationFn: (payload: Parameters<typeof studioApi.updateDraft>[1]) =>
      studioApi.updateDraft(projectRoot, payload),
    onSuccess: invalidateProject,
  });

  const verifyChangeSet = useMutation({
    mutationFn: () => studioApi.verifyPendingChangeSet(projectRoot),
    onSuccess: invalidateProject,
  });

  const mergeChangeSet = useMutation({
    mutationFn: (tier2ConfirmReason?: string) => studioApi.mergePendingChangeSet(projectRoot, tier2ConfirmReason),
    onSuccess: invalidateProject,
  });

  const rejectChangeSet = useMutation({
    mutationFn: () => studioApi.rejectPendingChangeSet(projectRoot),
    onSuccess: invalidateProject,
  });

  const acceptDrift = useMutation({
    mutationFn: (bindingIds?: string[]) => studioApi.acceptCodeDrift(projectRoot, bindingIds),
    onSuccess: invalidateProject,
  });

  const runDriftCheck = useMutation({
    mutationFn: () => studioApi.getStatus(projectRoot, true),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.status(projectRoot, true), data);
    },
  });

  return {
    openProject,
    saveLayout,
    updateDraft,
    verifyChangeSet,
    mergeChangeSet,
    rejectChangeSet,
    acceptDrift,
    runDriftCheck,
    invalidateProject,
  };
}
