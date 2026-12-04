import type {
  BindingLock,
  BlueprintBundleResponse,
  ChangeSet,
  DraftUpdateResponse,
  FileSliceResponse,
  Layout,
  ProjectsListResponse,
  StudioStatusResponse,
} from "./types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

function withProject(base: string, projectRoot?: string): string {
  if (!projectRoot) return base;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}project=${encodeURIComponent(projectRoot)}`;
}

export const studioApi = {
  getProjects(): Promise<ProjectsListResponse> {
    return requestJson("/api/projects");
  },

  openProject(projectPath: string): Promise<{ active_project: string }> {
    return requestJson("/api/projects/open", {
      method: "POST",
      body: JSON.stringify({ project_path: projectPath }),
    });
  },

  getStatus(projectRoot?: string, checkDrift = false): Promise<StudioStatusResponse> {
    const base = `/api/status?drift=${checkDrift ? "true" : "false"}`;
    return requestJson(withProject(base, projectRoot));
  },

  getBlueprintBundle(projectRoot?: string): Promise<BlueprintBundleResponse> {
    return requestJson(withProject("/api/blueprint", projectRoot));
  },

  getFileSlice(projectRoot: string | undefined, filePath: string, bindingId?: string): Promise<FileSliceResponse> {
    const params = new URLSearchParams({ path: filePath });
    if (bindingId) params.set("bindingId", bindingId);
    return requestJson(withProject(`/api/file-slice?${params.toString()}`, projectRoot));
  },

  updateLayout(projectRoot: string | undefined, layout: Layout): Promise<Layout> {
    return requestJson(withProject("/api/layout", projectRoot), {
      method: "PUT",
      body: JSON.stringify(layout),
    });
  },

  updateDraft(
    projectRoot: string | undefined,
    payload: {
      draftBlueprint: unknown;
      additionalAllowedFiles?: string[];
      tier2ConfirmReason?: string;
      autoApplyTier0?: boolean;
      ignoreDrift?: boolean;
    },
  ): Promise<DraftUpdateResponse> {
    return requestJson(withProject("/api/draft", projectRoot), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  verifyPendingChangeSet(projectRoot?: string): Promise<ChangeSet> {
    return requestJson(withProject("/api/changeset/verify", projectRoot), { method: "POST", body: "{}" });
  },

  mergePendingChangeSet(projectRoot: string | undefined, tier2ConfirmReason?: string): Promise<ChangeSet> {
    return requestJson(withProject("/api/changeset/merge", projectRoot), {
      method: "POST",
      body: JSON.stringify({ tier2ConfirmReason }),
    });
  },

  rejectPendingChangeSet(projectRoot?: string): Promise<ChangeSet> {
    return requestJson(withProject("/api/changeset/reject", projectRoot), { method: "POST", body: "{}" });
  },

  acceptCodeDrift(projectRoot: string | undefined, bindingIds?: string[]): Promise<BindingLock> {
    return requestJson(withProject("/api/drift/accept", projectRoot), {
      method: "POST",
      body: JSON.stringify({ bindingIds }),
    });
  },
};
