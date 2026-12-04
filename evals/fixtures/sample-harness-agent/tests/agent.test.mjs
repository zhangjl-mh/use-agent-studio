import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validatePathGuard } from "../src/hooks/path-guard.ts";

test("validatePathGuard permits ./src paths and rejects traversal", () => {
  assert.equal(validatePathGuard("src/agent.ts", ["./src", "./tests"]), true);
  assert.equal(validatePathGuard("../secrets.txt", ["./src", "./tests"]), false);
});

test("mcp-policy keeps tool_shell gated", () => {
  const policy = JSON.parse(readFileSync(new URL("../config/mcp-policy.json", import.meta.url), "utf8"));
  assert.equal(policy.permissions.tool_shell.access, "allow_with_approval");
});
