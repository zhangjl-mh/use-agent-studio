import path from "node:path";

/**
 * Validates that a target file path stays strictly inside allowed sandbox roots.
 */
export function validatePathGuard(targetPath: string, allowedRoots: string[]): boolean {
  const normalized = path.posix.normalize(targetPath.replace(/\\/g, "/"));
  if (normalized.startsWith("../") || normalized === "..") {
    return false;
  }
  return allowedRoots.some((root) => {
    const cleanRoot = root.replace(/^\.\//, "").replace(/\/$/, "");
    return normalized === cleanRoot || normalized.startsWith(`${cleanRoot}/`);
  });
}
