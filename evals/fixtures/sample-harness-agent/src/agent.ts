import { validatePathGuard } from "./hooks/path-guard.ts";

export function runSamplePlan(filePath: string): { allowed: boolean } {
  const allowed = validatePathGuard(filePath, ["./src", "./tests"]);
  return { allowed };
}
