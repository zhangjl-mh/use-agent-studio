import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
const useShell = process.platform === "win32";

const serverProc = spawn(npmBin, ["run", "dev:server"], {
  cwd: webRoot,
  stdio: "inherit",
  shell: useShell,
});

const clientProc = spawn(npmBin, ["run", "dev:client"], {
  cwd: webRoot,
  stdio: "inherit",
  shell: useShell,
});

function shutdown() {
  if (!serverProc.killed) serverProc.kill();
  if (!clientProc.killed) clientProc.kill();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

serverProc.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`[server] exited with code ${code}`);
    shutdown();
  }
});

clientProc.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`[client] exited with code ${code}`);
    shutdown();
  }
});
