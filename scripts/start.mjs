import { spawn } from "node:child_process";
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
await import("../api/src/server.js");
