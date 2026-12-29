import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
for (const dir of ["src", "scripts", "test"])
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    const r = spawnSync(process.execPath, ["--check", dir + "/" + name], {
      stdio: "inherit",
    });
    if (r.status) process.exit(r.status);
  }
