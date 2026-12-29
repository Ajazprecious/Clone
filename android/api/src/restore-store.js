import { createHash } from "node:crypto";
import { tx } from "./db.js";
import { minor } from "./util.js";
const sha = (s) => createHash("sha256").update(s).digest("hex");
export async function restoreStore(db, bundle) {
  if (
    bundle.format_version !== 1 ||
    !Array.isArray(bundle.records) ||
    bundle.records.length !== bundle.total_records
  )
    throw Error("Invalid store snapshot");
  const hash = sha(JSON.stringify(bundle.records));
  if (bundle.records_sha256 !== hash)
    throw Error("Store snapshot checksum does not match");
  return tx(db, async (c) => {
    const run = await c.query(
      "INSERT INTO store_restore_runs(source_hash) VALUES($1) ON CONFLICT(source_hash) DO NOTHING RETURNING source_hash",
      [hash],
    );
    if (!run.rowCount)
      return {
        already_restored: true,
        ...(
          await c.query(
            "SELECT summary FROM store_restore_runs WHERE source_hash=$1",
            [hash],
          )
        ).rows[0].summary,
      };
    const summary = {
      source_records: bundle.records.length,
      inserted_records: 0,
      existing_records: 0,
      food_orders: 0,
      drink_orders: 0,
      imported_profiles: 0,
      credentials_created: 0,
      jobs_created: 0,
    };
    const profiles = new Map();
    function profile(email, name, phone, role, date) {
      if (!email || !/^\S+@\S+\.\S+$/.test(email)) return;
      email = email.toLowerCase().trim();
      const prior = profiles.get(email);
      const p = prior || {
        id: "imported-" + sha(email).slice(0, 24),
        email,
        full_name: "",
        phone: "",
        role: "customer",
        verified: false,
        imported: true,
        created_date: date || new Date().toISOString(),
      };
      if (name) p.full_name = name;
      if (phone) p.phone = phone;
      if (role === "rider" || (role === "restaurant" && p.role === "customer"))
        p.role = role;
      profiles.set(email, p);
    }
    for (const row of bundle.records) {
      const p = row.payload;
      if (!row.type || !row.id || p.id !== row.id)
        throw Error("Snapshot contains an invalid record");
      const inserted = await c.query(
        "INSERT INTO entity_records(entity_type,id,payload,created_at,updated_at,imported_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(entity_type,id) DO NOTHING",
        [
          row.type,
          row.id,
          p,
          p.created_date || new Date().toISOString(),
          p.updated_date || p.created_date || new Date().toISOString(),
        ],
      );
      if (inserted.rowCount) summary.inserted_records++;
      else summary.existing_records++;
      profile(
        p.customer_email,
        p.customer_name,
        p.customer_phone,
        "customer",
        p.created_date,
      );
      profile(p.user_email, "", "", "customer", p.created_date);
      if (row.type === "Restaurant" || row.type === "Chef")
        profile(
          p.owner_email,
          p.owner_name || p.full_name,
          p.phone,
          row.type === "Restaurant" ? "restaurant" : "customer",
          p.created_date,
        );
      if (row.type === "Rider")
        profile(p.email, p.full_name, p.phone, "rider", p.created_date);
      if (["Order", "DrinkOrder"].includes(row.type)) {
        if (
          !p.customer_email ||
          !Number.isFinite(p.total) ||
          p.total < 0 ||
          !Array.isArray(p.items || p.drinks)
        )
          throw Error("Invalid historical order: " + row.id);
        const inserted = await c.query(
          "INSERT INTO orders(id,entity_type,customer_email,restaurant_id,rider_id,status,delivery_status,payment_status,total_minor,payload,created_at,updated_at,legacy_imported) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true) ON CONFLICT(id) DO NOTHING",
          [
            row.id,
            row.type,
            p.customer_email.toLowerCase(),
            p.restaurant_id || null,
            p.rider_id || null,
            p.status || "pending",
            p.delivery_status || "unassigned",
            p.payment_status || "pending",
            minor(p.total),
            p,
            p.created_date || new Date().toISOString(),
            p.updated_date || p.created_date || new Date().toISOString(),
          ],
        );
        if (inserted.rowCount)
          summary[row.type === "Order" ? "food_orders" : "drink_orders"]++;
      }
    }
    for (const p of profiles.values()) {
      const inserted = await c.query(
        "INSERT INTO imported_profiles(id,email,payload,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING",
        [p.id, p.email, p, p.created_date],
      );
      summary.imported_profiles += inserted.rowCount;
    }
    await c.query(
      "UPDATE store_restore_runs SET completed_at=now(),summary=$2 WHERE source_hash=$1",
      [hash, summary],
    );
    return summary;
  });
}
