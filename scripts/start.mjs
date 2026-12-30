import { spawn } from "node:child_process";
if (!process.env.DATABASE_URL) {
  throw Error(
    "DATABASE_URL is required. In Render, set it to the internal connection string of your PostgreSQL database.",
  );
}
if (process.env.NODE_ENV === "production") {
  const databaseHost = new URL(process.env.DATABASE_URL).hostname;
  if (["localhost", "127.0.0.1", "::1"].includes(databaseHost)) {
    throw Error(
      "DATABASE_URL points to localhost. Set it to the Render PostgreSQL internal connection string.",
    );
  }
}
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
// One-time staging owner bootstrap. Clear ADMIN_EMAIL and ADMIN_PASSWORD
// from the Render environment immediately after the account is created.
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)
  await run("api/scripts/create-admin.js");
await import("../api/src/server.js");
