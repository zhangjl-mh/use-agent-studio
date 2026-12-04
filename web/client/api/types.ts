import type { BindingEntry, BindingLock } from "@studio/schemas/binding-lock.js";
import type { Blueprint } from "@studio/schemas/blueprint.js";
import type { ChangeSet } from "@studio/schemas/changeset.js";
import type { Layout } from "@studio/schemas/layout.js";
import type { Manifest } from "@studio/schemas/manifest.js";

export type { BindingEntry, BindingLock, Blueprint, ChangeSet, Layout, Manifest };

export interface ProjectSummary {
  project_root: string;
  project_name: string;
  initialized: boolean;
  committed_revision: string | null;
  has_pending_draft: boolean;
}

export interface ProjectsListResponse {
  active_project: string;
  projects: ProjectSummary[];
}

export interface BindingCheckItem {
  binding_id: string;
  blueprint_path: string;
  file_path: string;
  governance_zone: BindingEntry["governance_zone"];
  status: "in_sync" | "inferred_skipped" | "impl_modified_only" | "drifted_contract" | "drifted_missing";
  details: string;
  extracted_value?: unknown;
}

export interface DriftReport {
  checked_at: string;
  has_drift: boolean;
  drifted_count: number;
  impl_modified_count: number;
  items: BindingCheckItem[];
}

export interface StudioStatusResponse {
  initialized: boolean;
  project_root: string;
  manifest: Manifest | null;
  has_committed_blueprint: boolean;
  has_draft_blueprint: boolean;
  pending_changeset: ChangeSet | null;
  drift_report: DriftReport | null;
}

export interface BlueprintBundleResponse {
  initialized: boolean;
  manifest: Manifest | null;
  committed: Blueprint | null;
  draft: Blueprint | null;
  binding_lock: BindingLock | null;
  layout: Layout | null;
  pending_changeset: ChangeSet | null;
}

export interface FileSliceResponse {
  file_path: string;
  language: string;
  exists: boolean;
  full_content: string;
  snippet: string;
  start_line: number;
  end_line: number;
  anchor_summary: string;
}

export interface DraftUpdateResponse {
  changed: boolean;
  auto_committed_tier0: boolean;
  changeset: ChangeSet | null;
  errors?: string[];
}
