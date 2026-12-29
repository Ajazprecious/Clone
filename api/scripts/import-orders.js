import { pool, tx } from "../src/db.js";
import { minor } from "../src/util.js";
// Separate, explicit promotion step. Never rewrites existing operational orders.
try {
  await tx(pool, async (c) => {
    const { rows } = await c.query(
      "SELECT entity_type,id,payload FROM entity_records WHERE entity_type IN ('Order','DrinkOrder') ORDER BY created_at,id",
    );
    const active = new Map();
    for (const r of rows) {
      const p = r.payload;
      if (
        p.status === "accepted" &&
        p.rider_id &&
        ["assigned", "picked_up", "on_the_way"].includes(p.delivery_status)
      )
        active.set(p.rider_id, (active.get(p.rider_id) || 0) + 1);
    }
    if ([...active.values()].some((n) => n > 1))
      throw Error(
        "Active rider conflicts found. Reconcile in the source system and import a corrected snapshot into a fresh staging database; no operational orders were written.",
      );
    for (const row of rows) {
      const p = row.payload;
      if (
        !p.customer_email ||
        !Number.isFinite(p.total) ||
        p.total < 0 ||
        !Array.isArray(p.items || p.drinks)
      )
        throw Error(
          "Order " + row.id + " needs manual validation before import",
        );
      const rider = [
        "assigned",
        "picked_up",
        "on_the_way",
        "delivered",
      ].includes(p.delivery_status)
        ? p.rider_id || null
        : null;
      await c.query(
        "INSERT INTO orders(id,entity_type,customer_email,restaurant_id,rider_id,status,delivery_status,payment_status,total_minor,payload,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(id) DO NOTHING",
        [
          row.id,
          row.entity_type,
          p.customer_email.toLowerCase(),
          p.restaurant_id || null,
          rider,
          p.status || "pending",
          p.delivery_status || "unassigned",
          p.payment_status || "pending",
          minor(p.total),
          p,
          p.created_date || new Date().toISOString(),
        ],
      );
    }
    console.log("Imported historical orders: " + rows.length);
  });
} finally {
  await pool.end();
}
