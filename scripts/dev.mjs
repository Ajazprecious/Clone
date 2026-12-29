import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const vite = path.join(
  path.dirname(require.resolve("vite/package.json")),
  "bin/vite.js",
);
const run = (file) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file], { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(Error(file + " failed with exit " + code)),
    );
  });
await run("api/scripts/migrate.js");
await run("api/scripts/restore-store.js");
const jobs = [
  spawn(process.execPath, ["api/src/server.js"], { stdio: "inherit" }),
  spawn(process.execPath, ["api/src/worker.js"], { stdio: "inherit" }),
 spawn(process.execPath, [vite, "--config", "vite.config.js"], {
  cwd: path.resolve("web"),
  stdio: "inherit",
}), 
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of jobs) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500).unref();
}
for (const child of jobs) child.on("exit", (code) => stop(code || 0));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
