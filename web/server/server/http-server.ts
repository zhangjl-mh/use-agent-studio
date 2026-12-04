import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { URL } from "node:url";
import { ManifestSchema } from "../schemas/manifest.js";
import { readFileSlice } from "./file-slice.js";
import { StudioService } from "./studio-service.js";

export interface HttpServerOptions {
  defaultProjectRoot: string;
  defaultStudioRoot?: string;
  blueprintsDir?: string;
  skillRoot?: string;
  port?: number;
  host?: string;
  staticWebDir?: string;
}

export interface ProjectSummary {
  project_root: string;
  project_name: string;
  studio_root?: string;
  initialized: boolean;
  committed_revision: string | null;
  has_pending_draft: boolean;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function tryServeStatic(staticDir: string, reqPath: string, res: ServerResponse): boolean {
  if (!existsSync(staticDir)) return false;
  const cleaned = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const candidate = path.resolve(staticDir, cleaned);
  if (!candidate.startsWith(path.resolve(staticDir))) return false;

  let targetFile = candidate;
  if (!existsSync(targetFile) || statSync(targetFile).isDirectory()) {
    targetFile = path.join(staticDir, "index.html");
  }
  if (!existsSync(targetFile)) return false;

  const ext = path.extname(targetFile).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
    "Cache-Control": "no-store",
  });
  res.end(readFileSync(targetFile));
  return true;
}

function canonicalPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return realpathSync.native ? realpathSync.native(resolved) : realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export class StudioHttpServer {
  private readonly server: http.Server;
  private activeProjectRoot: string;
  private readonly knownProjects = new Map<string, string>();
  private readonly studioOverrides = new Map<string, string>();
  private readonly staticWebDir?: string;

  constructor(options: HttpServerOptions) {
    this.activeProjectRoot = path.resolve(options.defaultProjectRoot);
    const activeKey = canonicalPath(this.activeProjectRoot);
    this.knownProjects.set(activeKey, this.activeProjectRoot);
    if (options.defaultStudioRoot) {
      this.studioOverrides.set(activeKey, path.resolve(options.defaultStudioRoot));
    }
    this.staticWebDir = options.staticWebDir ? path.resolve(options.staticWebDir) : undefined;
    if (options.blueprintsDir) {
      this.discoverBlueprints(options.blueprintsDir, options.skillRoot);
    }
    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
  }

  private registerProject(rawPath: string, studioDir?: string): string {
    const resolved = path.resolve(rawPath);
    const key = canonicalPath(resolved);
    if (!this.knownProjects.has(key)) {
      this.knownProjects.set(key, resolved);
    }
    if (studioDir && !this.studioOverrides.has(key)) {
      this.studioOverrides.set(key, path.resolve(studioDir));
    }
    return this.knownProjects.get(key) ?? resolved;
  }

  private discoverBlueprints(blueprintsDir: string, skillRoot?: string): void {
    const resolvedBlueprints = path.resolve(blueprintsDir);
    if (!existsSync(resolvedBlueprints)) return;
    const baseRoot = skillRoot ? path.resolve(skillRoot) : path.dirname(resolvedBlueprints);
    for (const entry of readdirSync(resolvedBlueprints, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const bpDir = path.join(resolvedBlueprints, entry.name);
      const manifestPath = path.join(bpDir, "manifest.json");
      if (!existsSync(manifestPath)) continue;
      try {
        const manifest = ManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
        const rawSource = manifest.source_project_root;
        if (!rawSource) continue;
        const resolvedSource = path.isAbsolute(rawSource)
          ? path.resolve(rawSource)
          : path.resolve(baseRoot, rawSource);
        if (!existsSync(resolvedSource)) continue;
        const key = canonicalPath(resolvedSource);
        if (!this.knownProjects.has(key)) {
          this.knownProjects.set(key, resolvedSource);
        }
        if (
          !this.studioOverrides.has(key) &&
          !existsSync(path.join(resolvedSource, ".agent-studio", "manifest.json"))
        ) {
          this.studioOverrides.set(key, bpDir);
        }
      } catch {
        // Ignore malformed blueprint directory entries during discovery
      }
    }
  }

  private getService(projectRoot: string): StudioService {
    const key = canonicalPath(projectRoot);
    return new StudioService(projectRoot, this.studioOverrides.get(key));
  }

  getActiveProjectRoot(): string {
    return this.activeProjectRoot;
  }

  private resolveProjectRoot(url: URL): string {
    const param = url.searchParams.get("project");
    if (param && param.trim()) {
      return this.registerProject(param.trim());
    }
    return this.activeProjectRoot;
  }

  private summarizeProject(projectRoot: string): ProjectSummary {
    const service = this.getService(projectRoot);
    const status = service.getStatus();
    return {
      project_root: projectRoot,
      project_name: status.manifest?.project_name ?? path.basename(projectRoot),
      studio_root: service.store.studioRoot,
      initialized: status.initialized,
      committed_revision: status.manifest?.committed_revision ?? null,
      has_pending_draft: status.manifest?.has_pending_draft ?? false,
    };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    try {
      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, { ok: true, active_project: this.activeProjectRoot });
        return;
      }

      if (req.method === "GET" && pathname === "/api/projects") {
        const projects = Array.from(this.knownProjects.values()).map((p) => this.summarizeProject(p));
        sendJson(res, 200, { active_project: this.activeProjectRoot, projects });
        return;
      }

      if (req.method === "POST" && pathname === "/api/projects/open") {
        const body = await readJsonBody(req);
        const rawPath = typeof body.project_path === "string" ? body.project_path.trim() : "";
        if (!rawPath) {
          sendJson(res, 400, { error: "project_path is required" });
          return;
        }
        const resolved = path.resolve(rawPath);
        if (!existsSync(resolved)) {
          sendJson(res, 404, { error: `Directory not found: ${resolved}` });
          return;
        }
        const studioPath =
          typeof body.studio_path === "string" && body.studio_path.trim() ? body.studio_path.trim() : undefined;
        const registered = this.registerProject(resolved, studioPath);
        if (studioPath) {
          this.studioOverrides.set(canonicalPath(registered), path.resolve(studioPath));
        }
        this.activeProjectRoot = registered;
        sendJson(res, 200, {
          active_project: this.activeProjectRoot,
          summary: this.summarizeProject(registered),
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/status") {
        const root = this.resolveProjectRoot(url);
        const checkDrift = url.searchParams.get("drift") === "true";
        const service = this.getService(root);
        sendJson(res, 200, service.getStatus({ checkDrift }));
        return;
      }

      if (req.method === "GET" && pathname === "/api/blueprint") {
        const root = this.resolveProjectRoot(url);
        const service = this.getService(root);
        const store = service.store;
        if (!store.isInitialized()) {
          sendJson(res, 200, {
            initialized: false,
            manifest: null,
            committed: null,
            draft: null,
            binding_lock: null,
            layout: null,
            pending_changeset: null,
          });
          return;
        }
        sendJson(res, 200, {
          initialized: true,
          manifest: store.readManifest(),
          committed: store.hasCommittedBlueprint() ? store.readCommittedBlueprint() : null,
          draft: store.hasDraftBlueprint() ? store.readDraftBlueprint() : null,
          binding_lock: store.hasBindingLock() ? store.readBindingLock() : null,
          layout: store.readLayout(),
          pending_changeset: store.hasPendingChangeSet() ? store.readPendingChangeSet() : null,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/api/file-slice") {
        const root = this.resolveProjectRoot(url);
        const relPath = url.searchParams.get("path");
        if (!relPath) {
          sendJson(res, 400, { error: "Query parameter 'path' is required" });
          return;
        }
        const bindingId = url.searchParams.get("bindingId");
        const service = this.getService(root);
        const lock = service.store.hasBindingLock() ? service.store.readBindingLock() : null;
        const binding = bindingId && lock ? lock.bindings.find((b) => b.id === bindingId) : undefined;
        sendJson(res, 200, readFileSlice(root, relPath, binding));
        return;
      }

      if (req.method === "PUT" && pathname === "/api/layout") {
        const root = this.resolveProjectRoot(url);
        const body = await readJsonBody(req);
        const service = this.getService(root);
        sendJson(res, 200, service.updateLayout(body));
        return;
      }

      if (req.method === "PUT" && pathname === "/api/draft") {
        const root = this.resolveProjectRoot(url);
        const body = await readJsonBody(req);
        const service = this.getService(root);
        const result = service.updateDraft({
          draftBlueprint: body.draftBlueprint ?? body,
          initiator: "user_ui",
          additionalAllowedFiles: Array.isArray(body.additionalAllowedFiles)
            ? (body.additionalAllowedFiles as string[])
            : undefined,
          tier2ConfirmReason:
            typeof body.tier2ConfirmReason === "string" ? body.tier2ConfirmReason : undefined,
          autoApplyTier0: typeof body.autoApplyTier0 === "boolean" ? body.autoApplyTier0 : true,
          ignoreDrift: Boolean(body.ignoreDrift),
        });
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/changeset/verify") {
        const root = this.resolveProjectRoot(url);
        const service = this.getService(root);
        sendJson(res, 200, service.verifyPendingChangeSet());
        return;
      }

      if (req.method === "POST" && pathname === "/api/changeset/merge") {
        const root = this.resolveProjectRoot(url);
        const body = await readJsonBody(req);
        const service = this.getService(root);
        const merged = service.mergePendingChangeSet({
          tier2ConfirmReason:
            typeof body.tier2ConfirmReason === "string" ? body.tier2ConfirmReason : undefined,
        });
        sendJson(res, 200, merged);
        return;
      }

      if (req.method === "POST" && pathname === "/api/changeset/reject") {
        const root = this.resolveProjectRoot(url);
        const service = this.getService(root);
        sendJson(res, 200, service.rejectPendingChangeSet());
        return;
      }

      if (req.method === "POST" && pathname === "/api/drift/accept") {
        const root = this.resolveProjectRoot(url);
        const body = await readJsonBody(req);
        const service = this.getService(root);
        const bindingIds = Array.isArray(body.bindingIds) ? (body.bindingIds as string[]) : undefined;
        sendJson(res, 200, service.acceptCodeDrift(bindingIds));
        return;
      }

      if (this.staticWebDir && !pathname.startsWith("/api/")) {
        if (tryServeStatic(this.staticWebDir, pathname, res)) return;
      }

      sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: (err as Error).message });
    }
  }

  listen(port = 4310, host = "127.0.0.1"): Promise<{ port: number; host: string }> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, host, () => {
        const addr = this.server.address();
        const actualPort = typeof addr === "object" && addr ? addr.port : port;
        resolve({ port: actualPort, host });
      });
    });
  }

  close(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}
