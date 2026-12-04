import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { BindingLockSchema, type BindingLock } from "../schemas/binding-lock.js";
import { BlueprintSchema, type Blueprint } from "../schemas/blueprint.js";
import { ChangeSetSchema, type ChangeSet } from "../schemas/changeset.js";
import { LayoutSchema, type Layout } from "../schemas/layout.js";
import { ManifestSchema, type Manifest } from "../schemas/manifest.js";

export const STUDIO_DIR = ".agent-studio";

/**
 * Single State Writer for `.agent-studio/` metadata files.
 * UI and Host Agent must never bypass this store when reading/mutating Studio protocol artifacts.
 */
export class StudioStore {
  readonly projectRoot: string;
  readonly studioRoot: string;

  constructor(projectRoot: string, studioRootOverride?: string) {
    this.projectRoot = path.resolve(projectRoot);
    this.studioRoot = studioRootOverride
      ? path.resolve(studioRootOverride)
      : path.join(this.projectRoot, STUDIO_DIR);
  }

  get manifestPath(): string {
    return path.join(this.studioRoot, "manifest.json");
  }

  get committedBlueprintPath(): string {
    return path.join(this.studioRoot, "blueprint", "committed.blueprint.json");
  }

  get draftBlueprintPath(): string {
    return path.join(this.studioRoot, "blueprint", "draft.blueprint.json");
  }

  get revisionsDir(): string {
    return path.join(this.studioRoot, "blueprint", "revisions");
  }

  get bindingLockPath(): string {
    return path.join(this.studioRoot, "binding-lock.json");
  }

  get layoutPath(): string {
    return path.join(this.studioRoot, "layout.json");
  }

  get pendingChangeSetPath(): string {
    return path.join(this.studioRoot, "changesets", "pending.json");
  }

  get changesetHistoryDir(): string {
    return path.join(this.studioRoot, "changesets", "history");
  }

  get worktreesDir(): string {
    return path.join(this.studioRoot, "worktrees");
  }

  isInitialized(): boolean {
    return existsSync(this.manifestPath);
  }

  ensureDirectoryStructure(): void {
    const dirs = [
      this.studioRoot,
      path.join(this.studioRoot, "blueprint"),
      this.revisionsDir,
      path.join(this.studioRoot, "changesets"),
      this.changesetHistoryDir,
      this.worktreesDir,
      path.join(this.studioRoot, "future", "runs"),
      path.join(this.studioRoot, "future", "extensions"),
    ];
    for (const dir of dirs) {
      mkdirSync(dir, { recursive: true });
    }
  }

  initProject(params: {
    projectName: string;
    sourceProjectRoot?: string;
    targetParadigm?: "skill-harness-native" | "workflow-subflow";
    staticCheckCommand?: string;
    testCommand?: string;
  }): Manifest {
    this.ensureDirectoryStructure();
    if (this.isInitialized()) {
      return this.readManifest();
    }

    const manifest = ManifestSchema.parse({
      project_name: params.projectName,
      source_project_root: params.sourceProjectRoot,
      target_paradigm: params.targetParadigm ?? "skill-harness-native",
      committed_revision: null,
      has_pending_draft: false,
      static_check_command: params.staticCheckCommand,
      test_command: params.testCommand,
    });

    const layout = LayoutSchema.parse({});
    this.writeManifest(manifest);
    this.writeLayout(layout);
    return manifest;
  }

  readManifest(): Manifest {
    return ManifestSchema.parse(readJsonFile(this.manifestPath));
  }

  writeManifest(manifest: Manifest): void {
    const validated = ManifestSchema.parse(manifest);
    writeJsonFile(this.manifestPath, validated);
  }

  hasCommittedBlueprint(): boolean {
    return existsSync(this.committedBlueprintPath);
  }

  readCommittedBlueprint(): Blueprint {
    return BlueprintSchema.parse(readJsonFile(this.committedBlueprintPath));
  }

  writeCommittedBlueprint(blueprint: Blueprint): void {
    const validated = BlueprintSchema.parse(blueprint);
    writeJsonFile(this.committedBlueprintPath, validated);
    const revisionPath = path.join(this.revisionsDir, `${validated.revision_id}.json`);
    if (!existsSync(revisionPath)) {
      writeJsonFile(revisionPath, validated);
    }
  }

  readRevision(revisionId: string): Blueprint {
    const revisionPath = path.join(this.revisionsDir, `${revisionId}.json`);
    return BlueprintSchema.parse(readJsonFile(revisionPath));
  }

  hasDraftBlueprint(): boolean {
    return existsSync(this.draftBlueprintPath);
  }

  readDraftBlueprint(): Blueprint {
    return BlueprintSchema.parse(readJsonFile(this.draftBlueprintPath));
  }

  writeDraftBlueprint(blueprint: Blueprint): void {
    const validated = BlueprintSchema.parse(blueprint);
    writeJsonFile(this.draftBlueprintPath, validated);
  }

  hasBindingLock(): boolean {
    return existsSync(this.bindingLockPath);
  }

  readBindingLock(): BindingLock {
    return BindingLockSchema.parse(readJsonFile(this.bindingLockPath));
  }

  writeBindingLock(lock: BindingLock): void {
    const validated = BindingLockSchema.parse(lock);
    writeJsonFile(this.bindingLockPath, validated);
  }

  readLayout(): Layout {
    if (!existsSync(this.layoutPath)) {
      return LayoutSchema.parse({});
    }
    return LayoutSchema.parse(readJsonFile(this.layoutPath));
  }

  writeLayout(layout: Layout): void {
    const validated = LayoutSchema.parse(layout);
    writeJsonFile(this.layoutPath, validated);
  }

  hasPendingChangeSet(): boolean {
    return existsSync(this.pendingChangeSetPath);
  }

  readPendingChangeSet(): ChangeSet {
    return ChangeSetSchema.parse(readJsonFile(this.pendingChangeSetPath));
  }

  writePendingChangeSet(cs: ChangeSet): void {
    const validated = ChangeSetSchema.parse(cs);
    writeJsonFile(this.pendingChangeSetPath, validated);
  }

  archivePendingChangeSet(finalChangeSet: ChangeSet): void {
    const validated = ChangeSetSchema.parse(finalChangeSet);
    const archivePath = path.join(this.changesetHistoryDir, `${validated.changeset_id}.json`);
    writeJsonFile(archivePath, validated);
    if (existsSync(this.pendingChangeSetPath)) {
      unlinkSync(this.pendingChangeSetPath);
    }
  }

  clearPendingChangeSetFile(): void {
    if (existsSync(this.pendingChangeSetPath)) {
      unlinkSync(this.pendingChangeSetPath);
    }
  }

  nextRevisionId(current: string | null): string {
    if (!current) return "rev_0001";
    const match = /^rev_(\d+)$/.exec(current);
    const num = match ? Number(match[1]) + 1 : 1;
    return `rev_${String(num).padStart(4, "0")}`;
  }

  nextChangeSetId(): string {
    let maxNum = 0;
    if (existsSync(this.changesetHistoryDir)) {
      for (const file of readdirSync(this.changesetHistoryDir)) {
        const match = /^cs_(\d+)\.json$/.exec(file);
        if (match) maxNum = Math.max(maxNum, Number(match[1]));
      }
    }
    if (this.hasPendingChangeSet()) {
      const pending = this.readPendingChangeSet();
      const match = /^cs_(\d+)$/.exec(pending.changeset_id);
      if (match) maxNum = Math.max(maxNum, Number(match[1]));
    }
    return `cs_${String(maxNum + 1).padStart(4, "0")}`;
  }
}

function readJsonFile(filePath: string): unknown {
  const raw = readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function writeJsonFile(filePath: string, data: unknown): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
