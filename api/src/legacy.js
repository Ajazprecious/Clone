import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { schemas } from "./entities.js";
import { fail } from "./util.js";
export function parseCSV(text) {
  let rows = [],
    row = [],
    field = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      if (field) fail(422, "Malformed CSV quoting");
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) fail(422, "Unclosed CSV quote");
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}
export async function readExport(dir) {
  const records = [],
    counts = {};
  for (const filename of (await readdir(dir))
    .filter((x) => x.endsWith("_export.csv"))
    .sort()) {
    const type = filename.replace("_export.csv", "");
    if (!schemas[type]) fail(422, "Unknown entity type " + type);
    const text = await readFile(path.join(dir, filename), "utf8");
    counts[type] = 0;
    if (!text.trim()) continue;
    const rows = parseCSV(text),
      columns = rows.shift();
    if (new Set(columns).size !== columns.length)
      fail(422, "Duplicate columns in " + filename);
    for (const [index, row] of rows.entries()) {
      if (row.length !== columns.length)
        fail(422, `${filename}: malformed row ${index + 2}`);
      const p = {};
      for (let i = 0; i < columns.length; i++) {
        let v = row[i];
        if (v === "") continue;
        const spec = schemas[type].properties[columns[i]];
        if (["number", "integer"].includes(spec?.type)) {
          v = Number(v);
          if (!Number.isFinite(v)) fail(422, "Invalid number in " + filename);
        } else if (spec?.type === "boolean") {
          if (v !== "true" && v !== "false")
            fail(422, "Invalid boolean in " + filename);
          v = v === "true";
        } else if (["array", "object"].includes(spec?.type)) {
          try {
            v = JSON.parse(v);
          } catch {
            fail(422, "Invalid JSON in " + filename);
          }
        }
        p[columns[i]] = v;
      }
      if (!p.id || typeof p.id !== "string")
        fail(422, "Missing id in " + filename);
      if (p.created_date && !Number.isFinite(Date.parse(p.created_date)))
        fail(422, "Invalid creation timestamp in " + filename);
      records.push({ type, id: p.id, payload: p });
      counts[type]++;
    }
  }
  return { records, counts };
}
export function inspectExport(records, counts) {
  const keys = new Set(),
    duplicates = [],
    orphans = {},
    issues = [];
  const ids = new Set(records.map((r) => r.type + ":" + r.id));
  let activeRiders = new Map();
  for (const r of records) {
    const key = r.type + ":" + r.id;
    if (keys.has(key)) duplicates.push(key);
    keys.add(key);
    const p = r.payload;
    for (const [field, t] of Object.entries({
      restaurant_id: "Restaurant",
      category_id: "MenuCategory",
      chef_id: "Chef",
      rider_id: "Rider",
    })) {
      if (p[field] && !ids.has(t + ":" + p[field]))
        orphans[r.type + "." + field] =
          (orphans[r.type + "." + field] || 0) + 1;
    }
    if (["Order", "DrinkOrder"].includes(r.type)) {
      if (
        !p.customer_email ||
        !Number.isFinite(p.total) ||
        p.total < 0 ||
        !Array.isArray(p.items || p.drinks)
      )
        issues.push({ entity: r.type, id: r.id, reason: "invalid_order" });
      if (
        p.status === "accepted" &&
        ["assigned", "picked_up", "on_the_way"].includes(p.delivery_status) &&
        p.rider_id
      ) {
        activeRiders.set(p.rider_id, (activeRiders.get(p.rider_id) || 0) + 1);
      }
    }
  }
  return {
    counts,
    total_records: records.length,
    duplicate_ids: duplicates,
    orphan_reference_counts: orphans,
    invalid_orders: issues,
    conflicting_active_riders: [...activeRiders.values()].filter((n) => n > 1)
      .length,
    authentication_export_present: counts.User > 0,
    notes: [
      "Historical orphan references must be reconciled; original records remain in staging.",
      "No passwords or Base44 sessions are available in these entity exports.",
      "Import never contacts payment providers or sends notifications.",
    ],
  };
}
