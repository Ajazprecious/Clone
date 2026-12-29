import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { database } from "./helpers.js";
import { restoreStore } from "../src/restore-store.js";
import { record } from "../src/entities.js";
import { riderProgress } from "../src/commerce.js";

test("complete bundled store restoration preserves source records, totals, history and repeatability", async () => {
  const path = new URL("../../store-data/store-snapshot.json", import.meta.url);
  const bundle = JSON.parse(await readFile(path, "utf8"));
  const db = await database();
  try {
    const result = await restoreStore(db, bundle);
    assert.equal(result.source_records, 4588);
    assert.equal(result.inserted_records, 4588);
    assert.equal(result.food_orders, 356);
    assert.equal(result.drink_orders, 23);
    assert.ok(result.imported_profiles > 0);
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM entity_records")).rows[0]
        .n,
      4588,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
      379,
    );
    const expected = bundle.records
      .filter((r) => ["Order", "DrinkOrder"].includes(r.type))
      .reduce((n, r) => n + Math.round(r.payload.total * 100), 0);
    assert.equal(
      Number(
        (await db.query("SELECT sum(total_minor)::text AS n FROM orders"))
          .rows[0].n,
      ),
      expected,
    );
    for (const row of bundle.records) {
      const saved = await record(db, row.type, row.id);
      assert.deepEqual(saved, row.payload);
    }
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n,
      0,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM sessions")).rows[0].n,
      0,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM jobs")).rows[0].n,
      0,
    );
    const target = bundle.records.find((r) => r.type === "Restaurant");
    const p = await record(db, target.type, target.id);
    p.name = "Owner changed name after import";
    await db.query(
      "UPDATE entity_records SET payload=$1 WHERE entity_type=$2 AND id=$3",
      [p, target.type, target.id],
    );
    const again = await restoreStore(db, bundle);
    assert.equal(again.already_restored, true);
    assert.equal(
      (await record(db, target.type, target.id)).name,
      "Owner changed name after import",
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
      379,
    );
  } finally {
    await db.end();
  }
});
test("tampered snapshot is refused before any database mutation", async () => {
  const db = await database();
  try {
    await assert.rejects(
      restoreStore(db, {
        format_version: 1,
        total_records: 0,
        records: [],
        records_sha256: "invalid",
      }),
      /checksum/,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM entity_records")).rows[0]
        .n,
      0,
    );
  } finally {
    await db.end();
  }
});
test("legacy overlapping assignments are retained but rider stays busy until every active delivery is finished", async () => {
  const db = await database();
  try {
    const rider = {
      id: "legacy-rider",
      email: "rider@example.test",
      full_name: "Rider",
      is_active: true,
      is_available: false,
      total_deliveries: 0,
    };
    await db.query(
      "INSERT INTO entity_records(entity_type,id,payload) VALUES('Rider',$1,$2)",
      [rider.id, rider],
    );
    for (const n of [1, 2])
      await db.query(
        "INSERT INTO orders(id,entity_type,customer_email,rider_id,status,delivery_status,payment_status,total_minor,payload,legacy_imported) VALUES($1,'Order','customer@example.test',$2,'accepted','on_the_way','paid',10000,$3,true)",
        [
          "legacy-order-" + n,
          rider.id,
          {
            id: "legacy-order-" + n,
            status: "accepted",
            delivery_status: "on_the_way",
            rider_id: rider.id,
          },
        ],
      );
    await riderProgress(
      db,
      { id: "r", email: rider.email, role: "rider" },
      "legacy-order-1",
      "delivered",
    );
    assert.equal((await record(db, "Rider", rider.id)).is_available, false);
    await riderProgress(
      db,
      { id: "r", email: rider.email, role: "rider" },
      "legacy-order-2",
      "delivered",
    );
    assert.equal((await record(db, "Rider", rider.id)).is_available, true);
  } finally {
    await db.end();
  }
});
