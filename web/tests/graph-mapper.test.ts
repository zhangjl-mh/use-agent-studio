import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  blueprintToGraph,
  computeAutoLayout,
  computeAutoLayoutWithEdges,
  computeSpotlightNeighbors,
} from "../client/perspectives/architecture/graph-mapper.js";
import type { BindingLock, Blueprint } from "../client/api/types.js";

const SAMPLE_DIR = path.resolve(import.meta.dirname, "../../evals/fixtures/sample-harness-agent");

describe("Architecture graph mapper & ELK auto-layout", () => {
  it("maps Blueprint triplet into tree & flow modes, collapses branches, and computes spotlight neighbors", async () => {
    const bp = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-blueprint.json"), "utf8")) as Blueprint;
    const lock = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-binding-lock.json"), "utf8")) as BindingLock;

    const treeGraph = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "tree",
      collapsedNodeIds: {},
    });

    // 1 agent + 1 skill + 2 tools + 1 hook = 5 nodes
    expect(treeGraph.nodes.length).toBe(5);
    expect(treeGraph.edges.length).toBeGreaterThanOrEqual(4);

    const skillNode = treeGraph.nodes.find((n) => n.id === "skill_survey");
    expect(skillNode?.data.dashed).toBe(true); // progressive_disclosure
    expect(skillNode?.data.provenanceBadge).toBe("code_confirmed");

    // Collapsing agent_main hides attached skill & tools in tree mode
    const collapsedTree = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "tree",
      collapsedNodeIds: { agent_main: true },
    });
    expect(collapsedTree.nodes.find((n) => n.id === "skill_survey")).toBeUndefined();
    expect(collapsedTree.nodes.find((n) => n.id === "agent_main")?.data.hasHiddenChildren).toBe(true);

    // ELK layout computes non-overlapping finite positions
    const placed = await computeAutoLayout(treeGraph.nodes, treeGraph.edges, "tree", null, true);
    expect(placed.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);

    // Spotlight neighbors around skill_survey includes agent_main & skill_survey
    const neighbors = computeSpotlightNeighbors("skill_survey", treeGraph.edges);
    expect(neighbors?.has("skill_survey")).toBe(true);
    expect(neighbors?.has("agent_main")).toBe(true);
  });

  it("supports hiding tool nodes in core architecture mode and lays out flow mode", async () => {
    const bp = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-blueprint.json"), "utf8")) as Blueprint;
    const lock = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-binding-lock.json"), "utf8")) as BindingLock;

    const coreFlow = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      collapsedNodeIds: {},
      includeTools: false,
    });

    expect(coreFlow.nodes.some((n) => n.data.entityKind === "tool")).toBe(false);
    expect(coreFlow.nodes.some((n) => n.data.entityKind === "agent")).toBe(true);
    expect(coreFlow.nodes.some((n) => n.data.entityKind === "skill")).toBe(true);

    const placed = await computeAutoLayout(coreFlow.nodes, coreFlow.edges, "flow", null, true);
    expect(placed.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
  });

  it("builds concise overall flowchart view with Skill, step, and Harness nodes", async () => {
    const bp = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-blueprint.json"), "utf8")) as Blueprint;
    const lock = JSON.parse(readFileSync(path.join(SAMPLE_DIR, "initial-binding-lock.json"), "utf8")) as BindingLock;

    const flowchart = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      collapsedNodeIds: {},
      viewScope: "flowchart",
    });

    expect(flowchart.nodes.some((n) => n.data.cardVariant === "flowchart_skill")).toBe(true);
    expect(flowchart.nodes.some((n) => n.data.cardVariant === "flowchart_harness")).toBe(true);
    expect(flowchart.nodes.some((n) => n.data.cardVariant === "flowchart_step")).toBe(true);

    const placed = await computeAutoLayout(flowchart.nodes, flowchart.edges, "flow", null, true, "flowchart");
    expect(placed.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);

    const routed = await computeAutoLayoutWithEdges(flowchart.nodes, flowchart.edges, "flow", null, true, "flowchart");
    expect(routed.edges.every((e) => e.type === "elk" && Array.isArray((e.data as { elkPoints?: unknown[] })?.elkPoints))).toBe(true);
  });

  it("places detailed mainline stages strictly above secondary branches in video-shotcraft flowchart", async () => {
    const vsDir = path.resolve(import.meta.dirname, "../../blueprints/video-shotcraft");
    if (!existsSync(path.join(vsDir, "blueprint/committed.blueprint.json"))) return;

    const bp = JSON.parse(readFileSync(path.join(vsDir, "blueprint/committed.blueprint.json"), "utf8")) as Blueprint;
    const lock = JSON.parse(readFileSync(path.join(vsDir, "binding-lock.json"), "utf8")) as BindingLock;

    const fc = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      collapsedNodeIds: {},
      viewScope: "flowchart",
    });

    // Co-creation feeds Stage 4 directly, and audio-only standalone branch does not wire into delivery workbench
    expect(fc.edges.some((e) => e.source === "subflow_guided_cocreation" && e.target === "subflow_stage_4")).toBe(true);
    expect(fc.edges.some((e) => e.source === "subflow_sfx_audio" && e.target === "subflow_delivery_extensions")).toBe(
      false,
    );

    const laidOut = await computeAutoLayoutWithEdges(fc.nodes, fc.edges, "flow", null, true, "flowchart", "RIGHT");
    const byId = new Map(laidOut.nodes.map((n) => [n.id, n]));
    const stage01Y = byId.get("subflow_stage_0_1")!.position.y;
    const cocreateY = byId.get("subflow_guided_cocreation")!.position.y;
    const sfxY = byId.get("subflow_sfx_audio")!.position.y;

    expect(stage01Y).toBeLessThan(cocreateY);
    expect(cocreateY).toBeLessThan(sfxY);
  });

  it("lays out use-littlecool-and-xingxing on one straight horizontal line with inline role/tool expansion", async () => {
    const lcDir = path.resolve(import.meta.dirname, "../../blueprints/use-littlecool-and-xingxing");
    if (!existsSync(path.join(lcDir, "blueprint/committed.blueprint.json"))) return;

    const bp = JSON.parse(readFileSync(path.join(lcDir, "blueprint/committed.blueprint.json"), "utf8")) as Blueprint;
    const lock = JSON.parse(readFileSync(path.join(lcDir, "binding-lock.json"), "utf8")) as BindingLock;

    const fc = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      collapsedNodeIds: {},
      viewScope: "flowchart",
      expandInlineRefs: true,
    });

    const laidOut = await computeAutoLayoutWithEdges(fc.nodes, fc.edges, "flow", null, true, "flowchart", "RIGHT");
    const byId = new Map(laidOut.nodes.map((n) => [n.id, n]));

    expect(laidOut.nodes).toHaveLength(4);
    const entry = byId.get("skill_use_littlecool_and_xingxing")!;
    const visuals = byId.get("subflow_stage_1_visuals")!;
    const review = byId.get("subflow_quality_review")!;
    const delivery = byId.get("subflow_delivery_clean")!;

    expect(entry.position.x).toBeLessThan(visuals.position.x);
    expect(visuals.position.x).toBeLessThan(review.position.x);
    expect(review.position.x).toBeLessThan(delivery.position.x);
    const ys = [entry.position.y, visuals.position.y, review.position.y, delivery.position.y];
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(24);
    expect(visuals.data.inlineRefs?.length).toBeGreaterThanOrEqual(3);
    expect(visuals.data.expandInlineRefs).toBe(true);

    // Optional programmatic Role/Tool dependency graph + spotlight still preserves full links
    const unified = blueprintToGraph({
      blueprint: bp,
      bindingLock: lock,
      driftReport: null,
      pendingChangeSet: null,
      mode: "flow",
      collapsedNodeIds: {},
      viewScope: "flowchart",
      includeRoleToolLayer: true,
    });
    const unifiedLaidOut = await computeAutoLayoutWithEdges(
      unified.nodes,
      unified.edges,
      "flow",
      null,
      true,
      "flowchart",
      "RIGHT",
    );
    const uById = new Map(unifiedLaidOut.nodes.map((n) => [n.id, n]));
    const creatorNode = uById.get("agent_ip_creator")!;
    const imggenNode = uById.get("tool_image_generator")!;
    expect(creatorNode.position.y).toBeGreaterThan(visuals.position.y);
    expect(imggenNode.position.y).toBeGreaterThan(creatorNode.position.y);

    const spotlight = computeSpotlightNeighbors("subflow_stage_1_visuals", unifiedLaidOut.edges, unifiedLaidOut.nodes);
    expect(spotlight?.has("tool_image_generator")).toBe(true);
    expect(spotlight?.has("tool_reference_assets")).toBe(true);
  });
});
