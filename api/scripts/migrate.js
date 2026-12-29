import { readFile, readdir } from "node:fs/promises";
import { pool, tx } from "../src/db.js";
if (!process.env.DATABASE_URL)
  throw Error("DATABASE_URL is required to run database migrations");
try {
  await tx(pool, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(711337)");
    await c.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY,applied_at timestamptz DEFAULT now())",
    );
    for (const n of (await readdir(new URL("../sql/", import.meta.url)))
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      if (
        (await c.query("SELECT 1 FROM schema_migrations WHERE name=$1", [n]))
          .rowCount
      )
        continue;
      await c.query(
        await readFile(new URL("../sql/" + n, import.meta.url), "utf8"),
      );
      await c.query("INSERT INTO schema_migrations(name) VALUES($1)", [n]);
      console.log("Applied " + n);
    }
  });
} finally {
  await pool.end();
}
