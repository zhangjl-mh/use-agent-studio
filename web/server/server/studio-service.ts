import { execSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  checkOnDemandDrift,
  normalizeRepoPath,
  refreshBindingLockHashes,
  type DriftReport,
} from "../engine/binding-engine.js";
import { computeBlueprintSemanticOps } from "../engine/json-path.js";
import { classifyRiskAndResolveScope } from "../engine/risk-classifier.js";
import { applyTier0Patches, restoreFileBackups } from "../engine/tier0-patcher.js";
import { runIndependentVerification } from "../engine/verifier.js";
import {
  cleanupIsolatedWorktree,
  inspectWorktreeChanges,
  prepareIsolatedWorktree,
  syncVerifiedWorktreeToMain,
} from "../engine/worktree-manager.js";
import { BindingLockSchema, type BindingLock } from "../schemas/binding-lock.js";
import { BlueprintSchema, type Blueprint } from "../schemas/blueprint.js";
import { ChangeSetSchema, type ChangeSet } from "../schemas/changeset.js";
import { LayoutSchema, type Layout } from "../schemas/layout.js";
import type { Manifest } from "../schemas/manifest.js";
import { StudioStore } from "../storage/studio-store.js";

export interface StudioStatusOutput {
  initialized: boolean;
  project_root: string;
  manifest: Manifest | null;
  has_committed_blueprint: boolean;
  has_draft_blueprint: boolean;
  pending_changeset: ChangeSet | null;
  drift_report: DriftReport | null;
}

export interface DraftUpdateResult {
  changed: boolean;
  auto_committed_tier0: boolean;
  changeset: ChangeSet | null;
  errors?: string[];
}

export class StudioService {
  readonly store: StudioStore;

  constructor(projectRoot: string, studioRootOverride?: string) {
    this.store = new StudioStore(projectRoot, studioRootOverride);
  }

  initProject(params: {
    projectName?: string;
    sourceProjectRoot?: string;
    targetParadigm?: "skill-harness-native" | "workflow-subflow";
    staticCheckCommand?: string;
    testCommand?: string;
  } = {}): Manifest {
    const defaultName = path.basename(this.store.projectRoot) || "agent-project";
    return this.store.initProject({
      projectName: params.projectName ?? defaultName,
      sourceProjectRoot: params.sourceProjectRoot,
      targetParadigm: params.targetParadigm,
      staticCheckCommand: params.staticCheckCommand,
      testCommand: params.testCommand,
    });
  }

  getStatus(options: { checkDrift?: boolean } = {}): StudioStatusOutput {
    if (!this.store.isInitialized()) {
      return {
        initialized: false,
        project_root: this.store.projectRoot,
        manifest: null,
        has_committed_blueprint: false,
        has_draft_blueprint: false,
        pending_changeset: null,
        drift_report: null,
      };
    }

    const manifest = this.store.readManifest();
    const hasCommitted = this.store.hasCommittedBlueprint();
    const hasDraft = this.store.hasDraftBlueprint();
    const pending = this.store.hasPendingChangeSet() ? this.store.readPendingChangeSet() : null;

    let driftReport: DriftReport | null = null;
    if (options.checkDrift && this.store.hasBindingLock()) {
      const lock = this.store.readBindingLock();
      driftReport = checkOnDemandDrift(this.store.projectRoot, lock);
    }

    return {
      initialized: true,
      project_root: this.store.projectRoot,
      manifest,
      has_committed_blueprint: hasCommitted,
      has_draft_blueprint: hasDraft,
      pending_changeset: pending,
      drift_report: driftReport,
    };
  }

  commitInitialBlueprint(
    blueprintInput: unknown,
    bindingLockInput: unknown,
    options: { strictAnchors?: boolean } = {},
  ): { blueprint: Blueprint; bindingLock: BindingLock } {
    if (!this.store.isInitialized()) {
      this.initProject();
    }
    const manifest = this.store.readManifest();
    const revisionId = manifest.committed_revision ?? "rev_0001";

    const parsedBp = BlueprintSchema.parse({
      ...(blueprintInput as Record<string, unknown>),
      revision_id: revisionId,
    });

    const parsedLock = BindingLockSchema.parse({
      ...(bindingLockInput as Record<string, unknown>),
      revision_id: revisionId,
      bindings: ((bindingLockInput as { bindings?: Array<{ file_path: string }> }).bindings ?? []).map((b) => ({
        ...b,
        file_path: normalizeRepoPath(b.file_path),
      })),
    });

    const refreshed = refreshBindingLockHashes(this.store.projectRoot, parsedLock);
    if ((options.strictAnchors ?? true) && refreshed.errors.length > 0) {
      throw new Error(`Initial binding anchor verification failed:\n- ${refreshed.errors.join("\n- ")}`);
    }

    this.store.writeCommittedBlueprint(parsedBp);
    this.store.writeBindingLock(refreshed.updatedLock);
    this.store.writeManifest({
      ...manifest,
      committed_revision: revisionId,
      has_pending_draft: false,
    });

    return { blueprint: parsedBp, bindingLock: refreshed.updatedLock };
  }

  updateLayout(layoutInput: unknown): Layout {
    if (!this.store.isInitialized()) {
      throw new Error("Project is not initialized.");
    }
    const layout = LayoutSchema.parse(layoutInput);
    this.store.writeLayout(layout);
    return layout;
  }

  updateDraft(params: {
    draftBlueprint: unknown;
    initiator?: "user_ui" | "cli" | "drift_sync";
    additionalAllowedFiles?: string[];
    tier2ConfirmReason?: string;
    autoApplyTier0?: boolean;
    ignoreDrift?: boolean;
  }): DraftUpdateResult {
    if (!this.store.hasCommittedBlueprint() || !this.store.hasBindingLock()) {
      throw new Error("Committed blueprint and binding lock must exist before updating draft.");
    }

    const manifest = this.store.readManifest();
    const committed = this.store.readCommittedBlueprint();
    const lock = this.store.readBindingLock();

    // On-demand drift check before modifying draft
    if (!params.ignoreDrift) {
      const drift = checkOnDemandDrift(this.store.projectRoot, lock);
      if (drift.has_drift) {
        const driftedSummary = drift.items
          .filter((i) => i.status === "drifted_contract" || i.status === "drifted_missing")
          .map((i) => `${i.blueprint_path} (${i.file_path}): ${i.details}`)
          .join("; ");
        throw new Error(`On-demand drift check detected external changes: ${driftedSummary}`);
      }
    }

    const draft = BlueprintSchema.parse({
      ...(params.draftBlueprint as Record<string, unknown>),
      revision_id: committed.revision_id,
    });

    const ops = computeBlueprintSemanticOps(
      committed as unknown as Record<string, unknown>,
      draft as unknown as Record<string, unknown>,
    );

    if (ops.length === 0) {
      if (existsSync(this.store.draftBlueprintPath)) unlinkSync(this.store.draftBlueprintPath);
      this.store.clearPendingChangeSetFile();
      this.store.writeManifest({ ...manifest, has_pending_draft: false });
      return { changed: false, auto_committed_tier0: false, changeset: null };
    }

    const classification = classifyRiskAndResolveScope(
      ops,
      lock,
      params.additionalAllowedFiles ?? [],
    );

    const now = new Date().toISOString();
    const existingPending = this.store.hasPendingChangeSet()
      ? this.store.readPendingChangeSet()
      : null;

    const changesetId = existingPending ? existingPending.changeset_id : this.store.nextChangeSetId();

    const changeSet: ChangeSet = ChangeSetSchema.parse({
      changeset_id: changesetId,
      base_revision: committed.revision_id,
      status: classification.riskTier === "tier_0" ? "draft" : "ready_for_agent",
      risk_tier: classification.riskTier,
      risk_reasons: classification.riskReasons,
      tier2_confirmed:
        classification.riskTier === "tier_2" && params.tier2ConfirmReason
          ? {
              confirmed: true,
              reason: params.tier2ConfirmReason,
              confirmed_at: now,
            }
          : existingPending?.tier2_confirmed,
      stage1_design_intent: {
        initiator: params.initiator ?? "user_ui",
        created_at: existingPending?.stage1_design_intent.created_at ?? now,
        updated_at: now,
        semantic_ops: ops,
        allowed_scope: classification.allowedScope,
      },
      stage2_code_realization: existingPending?.stage2_code_realization ?? {
        actual_touched_files: [],
        out_of_scope_violations: [],
        verification_report: null,
      },
    });

    this.store.writeDraftBlueprint(draft);
    this.store.writePendingChangeSet(changeSet);
    this.store.writeManifest({ ...manifest, has_pending_draft: true });

    // Tier 0 Fast Path
    if (classification.riskTier === "tier_0" && (params.autoApplyTier0 ?? true)) {
      return this.executeTier0FastPath(manifest, draft, lock, changeSet, classification.tier0Candidates);
    }

    return {
      changed: true,
      auto_committed_tier0: false,
      changeset: changeSet,
    };
  }

  private executeTier0FastPath(
    manifest: Manifest,
    draft: Blueprint,
    lock: BindingLock,
    changeSet: ChangeSet,
    candidates: ReturnType<typeof classifyRiskAndResolveScope>["tier0Candidates"],
  ): DraftUpdateResult {
    const fileBackups = new Map<string, string>();
    for (const c of candidates) {
      const abs = path.resolve(this.store.projectRoot, c.binding.file_path);
      if (existsSync(abs) && !fileBackups.has(abs)) {
        fileBackups.set(abs, readFileSync(abs, "utf8"));
      }
    }

    const patchResult = applyTier0Patches(this.store.projectRoot, candidates);
    if (!patchResult.applied) {
      const failed: ChangeSet = {
        ...changeSet,
        status: "verification_failed",
      };
      this.store.writePendingChangeSet(failed);
      return {
        changed: true,
        auto_committed_tier0: false,
        changeset: failed,
        errors: patchResult.errors,
      };
    }

    const errors: string[] = [];
    if (manifest.static_check_command) {
      try {
        execSync(manifest.static_check_command, { cwd: this.store.projectRoot, stdio: "pipe" });
      } catch (err) {
        errors.push(`Tier 0 static check failed: ${(err as Error).message}`);
      }
    }
    if (errors.length === 0 && manifest.test_command) {
      try {
        execSync(manifest.test_command, { cwd: this.store.projectRoot, stdio: "pipe" });
      } catch (err) {
        errors.push(`Tier 0 unit tests failed: ${(err as Error).message}`);
      }
    }

    if (errors.length > 0) {
      restoreFileBackups(this.store.projectRoot, fileBackups);
      const failed: ChangeSet = {
        ...changeSet,
        status: "verification_failed",
        stage2_code_realization: {
          ...changeSet.stage2_code_realization,
          actual_touched_files: patchResult.touchedFiles,
          verification_report: {
            verified_at: new Date().toISOString(),
            passed: false,
            gates: [
              {
                gate: "unit_tests",
                passed: false,
                details: errors.join("\n"),
                items: errors,
              },
            ],
            updated_bindings_count: 0,
          },
        },
      };
      this.store.writePendingChangeSet(failed);
      return {
        changed: true,
        auto_committed_tier0: false,
        changeset: failed,
        errors,
      };
    }

    const nextRev = this.store.nextRevisionId(manifest.committed_revision);
    const nextCommitted: Blueprint = { ...draft, revision_id: nextRev };
    const refreshed = refreshBindingLockHashes(
      this.store.projectRoot,
      { ...lock, revision_id: nextRev },
      new Set(candidates.map((c) => c.binding.id)),
    );

    const committedChangeSet: ChangeSet = {
      ...changeSet,
      status: "committed",
      stage2_code_realization: {
        ...changeSet.stage2_code_realization,
        actual_touched_files: patchResult.touchedFiles,
        out_of_scope_violations: [],
        merged_revision: nextRev,
        verification_report: {
          verified_at: new Date().toISOString(),
          passed: true,
          gates: [
            {
              gate: "anti_tamper",
              passed: true,
              details: "Tier 0 deterministic patcher touched only allowed declarative keys.",
              items: patchResult.touchedFiles,
            },
            {
              gate: "incremental_align",
              passed: true,
              details: `Refreshed ${refreshed.updatedCount} declarative binding(s).`,
              items: [],
            },
            {
              gate: "static_schema",
              passed: true,
              details: "Schema and static check passed.",
              items: [],
            },
            {
              gate: "unit_tests",
              passed: true,
              details: manifest.test_command ? "Unit tests passed." : "No test_command configured (skipped).",
              items: [],
            },
          ],
          updated_bindings_count: refreshed.updatedCount,
        },
      },
    };

    this.store.writeCommittedBlueprint(nextCommitted);
    this.store.writeBindingLock(refreshed.updatedLock);
    this.store.writeManifest({
      ...manifest,
      committed_revision: nextRev,
      has_pending_draft: false,
    });
    if (existsSync(this.store.draftBlueprintPath)) unlinkSync(this.store.draftBlueprintPath);
    this.store.archivePendingChangeSet(committedChangeSet);

    return {
      changed: true,
      auto_committed_tier0: true,
      changeset: committedChangeSet,
    };
  }

  getPendingForAgent(): {
    changeset: ChangeSet;
    committed_blueprint: Blueprint;
    draft_blueprint: Blueprint;
    bindings_in_scope: BindingLock["bindings"];
  } {
    if (!this.store.hasPendingChangeSet()) {
      throw new Error("No pending ChangeSet found.");
    }
    const changeset = this.store.readPendingChangeSet();
    const committed = this.store.readCommittedBlueprint();
    const draft = this.store.readDraftBlueprint();
    const lock = this.store.readBindingLock();
    const scopeIds = new Set(changeset.stage1_design_intent.allowed_scope.binding_ids);

    return {
      changeset,
      committed_blueprint: committed,
      draft_blueprint: draft,
      bindings_in_scope: lock.bindings.filter((b) => scopeIds.has(b.id)),
    };
  }

  prepareWorktree(): ChangeSet {
    if (!this.store.hasPendingChangeSet()) {
      throw new Error("Cannot prepare Worktree: no pending ChangeSet exists.");
    }
    const pending = this.store.readPendingChangeSet();
    const allowedStates = new Set([
      "ready_for_agent",
      "realizing_in_worktree",
      "scope_violated",
      "verification_failed",
    ]);
    if (!allowedStates.has(pending.status)) {
      throw new Error(`Cannot prepare Worktree when ChangeSet status is "${pending.status}".`);
    }

    const wt = prepareIsolatedWorktree(
      this.store.projectRoot,
      this.store.worktreesDir,
      pending.changeset_id,
    );

    const updated: ChangeSet = {
      ...pending,
      status: "realizing_in_worktree",
      stage2_code_realization: {
        ...pending.stage2_code_realization,
        worktree_path: wt.worktreePath,
        worktree_branch: wt.branchName,
      },
    };
    this.store.writePendingChangeSet(updated);
    return updated;
  }

  verifyPendingChangeSet(): ChangeSet {
    if (!this.store.hasPendingChangeSet()) {
      throw new Error("Cannot verify: no pending ChangeSet exists.");
    }
    const pending = this.store.readPendingChangeSet();
    if (pending.stage2_code_realization.circuit_breaker_tripped) {
      throw new Error(
        pending.stage2_code_realization.circuit_breaker_reason ??
          "Circuit breaker tripped after repeated verification failures. Human intervention (HITL) or `changeset reject` is required.",
      );
    }
    const wtPath = pending.stage2_code_realization.worktree_path;
    if (!wtPath || !existsSync(wtPath)) {
      throw new Error("Worktree has not been prepared yet. Run `studio worktree prepare` first.");
    }

    const verifyingState: ChangeSet = { ...pending, status: "verifying" };
    this.store.writePendingChangeSet(verifyingState);

    const manifest = this.store.readManifest();
    const draft = this.store.readDraftBlueprint();
    const lock = this.store.readBindingLock();

    const result = runIndependentVerification({
      worktreePath: wtPath,
      draftBlueprint: draft,
      bindingLock: lock,
      changeSet: verifyingState,
      manifest,
    });

    const nextStatus =
      result.outOfScopeViolations.length > 0
        ? "scope_violated"
        : result.report.passed
          ? "ready_to_merge"
          : "verification_failed";

    const passed = nextStatus === "ready_to_merge";
    const consecutiveFailures = passed
      ? 0
      : (pending.stage2_code_realization.consecutive_failures ?? 0) + 1;
    const fuseLimit =
      draft.harness_policy_matrix.budget_and_recovery.circuit_breaker_max_failures ??
      Math.max(3, (draft.harness_policy_matrix.budget_and_recovery.max_retries ?? 2) + 1);
    const circuitTripped = !passed && consecutiveFailures >= fuseLimit;
    const circuitReason = circuitTripped
      ? `连续 ${consecutiveFailures} 次验证失败（阈值 ${fuseLimit}），已触发防死循环熔断，请保留现场并交由人工介入（HITL）或 reject 后重规划。`
      : undefined;

    const updated: ChangeSet = {
      ...verifyingState,
      status: nextStatus,
      stage2_code_realization: {
        ...verifyingState.stage2_code_realization,
        actual_touched_files: result.inspection.touchedFiles,
        out_of_scope_violations: result.outOfScopeViolations,
        code_diff_patch: result.inspection.diffPatch,
        code_diff_summary: `${result.inspection.touchedFiles.length} file(s) changed in Worktree`,
        verification_report: result.report,
        consecutive_failures: consecutiveFailures,
        circuit_breaker_tripped: circuitTripped,
        circuit_breaker_reason: circuitReason,
      },
    };
    this.store.writePendingChangeSet(updated);
    return updated;
  }

  mergePendingChangeSet(params: { tier2ConfirmReason?: string } = {}): ChangeSet {
    if (!this.store.hasPendingChangeSet()) {
      throw new Error("Cannot merge: no pending ChangeSet exists.");
    }
    const pending = this.store.readPendingChangeSet();
    if (pending.status !== "ready_to_merge") {
      throw new Error(`ChangeSet must be in "ready_to_merge" state before merging (current: "${pending.status}").`);
    }

    if (pending.risk_tier === "tier_2") {
      const reason = params.tier2ConfirmReason ?? pending.tier2_confirmed?.reason;
      if (!pending.tier2_confirmed?.confirmed && !reason) {
        throw new Error("Tier 2 high-risk ChangeSet requires explicit tier2ConfirmReason before merging.");
      }
      pending.tier2_confirmed = {
        confirmed: true,
        reason: reason!,
        confirmed_at: new Date().toISOString(),
      };
    }

    const wtPath = pending.stage2_code_realization.worktree_path;
    const wtBranch = pending.stage2_code_realization.worktree_branch;
    if (!wtPath || !existsSync(wtPath)) {
      throw new Error("Worktree path missing during merge.");
    }

    const manifest = this.store.readManifest();
    const lock = this.store.readBindingLock();
    const draft = this.store.readDraftBlueprint();

    // On-demand drift check on untouched bindings in main working directory before merge
    const allowedBindingIds = new Set(pending.stage1_design_intent.allowed_scope.binding_ids);
    const untouchedIds = new Set(
      lock.bindings.filter((b) => !allowedBindingIds.has(b.id)).map((b) => b.id),
    );
    const drift = checkOnDemandDrift(this.store.projectRoot, lock, untouchedIds);
    if (drift.has_drift) {
      throw new Error("Main working directory drifted outside allowed scope while Worktree was open. Resolve drift before merging.");
    }

    const inspection = inspectWorktreeChanges(wtPath);
    syncVerifiedWorktreeToMain(this.store.projectRoot, wtPath, inspection);

    const nextRev = this.store.nextRevisionId(manifest.committed_revision);
    const nextCommitted: Blueprint = { ...draft, revision_id: nextRev };
    const refreshed = refreshBindingLockHashes(
      this.store.projectRoot,
      { ...lock, revision_id: nextRev },
      allowedBindingIds,
    );

    const committedChangeSet: ChangeSet = {
      ...pending,
      status: "committed",
      stage2_code_realization: {
        ...pending.stage2_code_realization,
        merged_revision: nextRev,
      },
    };

    this.store.writeCommittedBlueprint(nextCommitted);
    this.store.writeBindingLock(refreshed.updatedLock);
    this.store.writeManifest({
      ...manifest,
      committed_revision: nextRev,
      has_pending_draft: false,
    });
    if (existsSync(this.store.draftBlueprintPath)) unlinkSync(this.store.draftBlueprintPath);
    this.store.archivePendingChangeSet(committedChangeSet);
    cleanupIsolatedWorktree(this.store.projectRoot, wtPath, wtBranch);

    return committedChangeSet;
  }

  rejectPendingChangeSet(): ChangeSet {
    if (!this.store.hasPendingChangeSet()) {
      throw new Error("Cannot reject: no pending ChangeSet exists.");
    }
    const pending = this.store.readPendingChangeSet();
    const wtPath = pending.stage2_code_realization.worktree_path;
    const wtBranch = pending.stage2_code_realization.worktree_branch;

    const rejected: ChangeSet = {
      ...pending,
      status: "rejected",
    };

    const manifest = this.store.readManifest();
    this.store.writeManifest({ ...manifest, has_pending_draft: false });
    if (existsSync(this.store.draftBlueprintPath)) unlinkSync(this.store.draftBlueprintPath);
    this.store.archivePendingChangeSet(rejected);
    cleanupIsolatedWorktree(this.store.projectRoot, wtPath, wtBranch);

    return rejected;
  }

  /**
   * Refreshes binding hashes from disk when user explicitly confirms syncing external code drift.
   */
  acceptCodeDrift(bindingIds?: string[]): BindingLock {
    const lock = this.store.readBindingLock();
    const filter = bindingIds && bindingIds.length > 0 ? new Set(bindingIds) : undefined;
    const refreshed = refreshBindingLockHashes(this.store.projectRoot, lock, filter);
    if (refreshed.errors.length > 0) {
      throw new Error(`Cannot sync drift: ${refreshed.errors.join("; ")}`);
    }
    this.store.writeBindingLock(refreshed.updatedLock);
    return refreshed.updatedLock;
  }
}
