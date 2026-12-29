import { test } from "node:test";
import assert from "node:assert/strict";
import { database } from "./helpers.js";
import { readExport, inspectExport, parseCSV } from "../src/legacy.js";
import { put, record, validateEntity } from "../src/entities.js";

test("CSV parser handles multiline fields, escaped quotes and BOM", () => {
  assert.deepEqual(parseCSV('\uFEFFid,note\r\na,"one\n""two"""\r\n'), [
    ["id", "note"],
    ["a", 'one\n"two"'],
  ]);
  assert.throws(() => parseCSV('id,note\na,"unterminated'), { status: 422 });
});
test("migration inspector detects duplicate IDs, invalid orders and broken references", () => {
  const rows = [
    { type: "MenuItem", id: "x", payload: { restaurant_id: "missing" } },
    { type: "MenuItem", id: "x", payload: {} },
    { type: "Order", id: "o", payload: { total: -1 } },
  ];
  const r = inspectExport(rows, { MenuItem: 2, Order: 1 });
  assert.equal(r.duplicate_ids.length, 1);
  assert.equal(r.orphan_reference_counts["MenuItem.restaurant_id"], 1);
  assert.equal(r.invalid_orders.length, 1);
});
test(
  "provided production snapshot stages without losing records or launching jobs",
  { skip: !process.env.LEGACY_EXPORT_DIR },
  async () => {
    const { records, counts } = await readExport(process.env.LEGACY_EXPORT_DIR),
      report = inspectExport(records, counts);
    assert.equal(report.total_records, 4588);
    assert.equal(report.conflicting_active_riders, 2);
    assert.equal(report.authentication_export_present, false);
    const db = await database();
    try {
      for (const r of records) await put(db, r.type, r.payload);
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM entity_records"))
          .rows[0].n,
        4588,
      );
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
        0,
      );
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
        0,
      );
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n,
        0,
      );
      for (const r of records.slice(0, 20))
        assert.deepEqual(await record(db, r.type, r.id), r.payload);
    } finally {
      await db.end();
    }
  },
);
