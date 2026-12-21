import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const viteCli = resolve(projectRoot, "node_modules/vite/bin/vite.js");

await rm(resolve(projectRoot, "dist"), { recursive: true, force: true });

const watcherDefinitions = [
  ["application", ["build", "--watch", "--mode", "development"]],
  [
    "content script",
    [
      "build",
      "--watch",
      "--mode",
      "development",
      "--config",
      resolve(projectRoot, "vite.content.config.ts"),
    ],
  ],
];
const watchers = [];
let stopping = false;

function stopWatchers(signal = "SIGTERM") {
  if (stopping) {
    return;
  }
  stopping = true;
  for (const watcher of watchers) {
    if (watcher.exitCode === null && watcher.signalCode === null && watcher.pid !== undefined) {
      watcher.kill(signal);
    }
  }
}

for (const [name, args] of watcherDefinitions) {
  const watcher = spawn(process.execPath, [viteCli, ...args], {
    cwd: projectRoot,
    stdio: "inherit",
  });
  watchers.push(watcher);
  watcher.on("error", (error) => {
    console.error(`Could not start the ${name} Vite watcher:`, error.message);
    process.exitCode = 1;
    stopWatchers();
  });
  watcher.on("exit", (code, signal) => {
    if (stopping) {
      return;
    }
    if (code !== 0) {
      console.error(
        `The ${name} Vite watcher exited unexpectedly (code ${code ?? "unknown"}, signal ${signal ?? "none"}).`,
      );
      process.exitCode = 1;
    }
    stopWatchers();
  });
}

process.on("SIGINT", () => stopWatchers("SIGINT"));
process.on("SIGTERM", () => stopWatchers("SIGTERM"));
