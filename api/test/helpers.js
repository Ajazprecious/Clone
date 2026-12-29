import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
export async function database() {
  const pg = new PGlite();
  for (const name of (await readdir(new URL("../sql/", import.meta.url)))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await pg.exec(
      await readFile(new URL("../sql/" + name, import.meta.url), "utf8"),
    );
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const current = new Promise((r) => (release = r));
    const previous = tail;
    tail = current;
    await previous;
    return release;
  }
  const query = async (sql, args) => {
    const r = await pg.query(sql, args);
    return { ...r, rowCount: r.rows.length || r.affectedRows || 0 };
  };
  return {
    async query(sql, args) {
      const release = await acquire();
      try {
        return await query(sql, args);
      } finally {
        release();
      }
    },
    async connect() {
      const release = await acquire();
      return { query, release };
    },
    end: () => pg.close(),
  };
}
