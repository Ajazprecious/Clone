import { pool, tx } from "../src/db.js";
import { readExport, inspectExport } from "../src/legacy.js";
const dir = process.argv[2],
  apply = process.argv.includes("--apply");
try {
  if (!dir)
    throw Error(
      "Usage: npm run import:legacy -- /private/csv-directory [--apply]",
    );
  const { records, counts } = await readExport(dir);
  const report = inspectExport(records, counts);
  console.log(JSON.stringify(report, null, 2));
  if (report.duplicate_ids.length) throw Error("Duplicate IDs require review");
  if (!apply) {
    console.log("DRY RUN ONLY. No writes performed.");
  } else {
    let inserted = 0;
    await tx(pool, async (c) => {
      for (const r of records) {
        const result = await c.query(
          "INSERT INTO entity_records(entity_type,id,payload,created_at,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entity_type,id) DO NOTHING",
          [
            r.type,
            r.id,
            r.payload,
            r.payload.created_date || new Date().toISOString(),
            r.payload.updated_date ||
              r.payload.created_date ||
              new Date().toISOString(),
          ],
        );
        inserted += result.rowCount;
      }
    });
    console.log(
      "Inserted " +
        inserted +
        " records; existing records were not overwritten.",
    );
  }
} finally {
  await pool.end();
}
