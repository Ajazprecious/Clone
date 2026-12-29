import { readFile } from "node:fs/promises";
import { pool } from "../src/db.js";
import { restoreStore } from "../src/restore-store.js";
try {
  const bundle = JSON.parse(
    await readFile(
      new URL("../../store-data/store-snapshot.json", import.meta.url),
      "utf8",
    ),
  );
  const summary = await restoreStore(pool, bundle);
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await pool.end();
}
