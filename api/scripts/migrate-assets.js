import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { isIP } from "node:net";
import sharp from "sharp";
import { pool, tx } from "../src/db.js";
import { hash } from "../src/util.js";
// Operator-only migration. No URL proxy is exposed by the API.
const assetKeys = new Set([
  "images",
  "image_url",
  "logo_url",
  "cover_image_url",
  "profile_image_url",
]);
function collect(value, urls, asset = false) {
  if (typeof value === "string" && asset && value.startsWith("https://"))
    urls.add(value);
  else if (Array.isArray(value)) for (const v of value) collect(v, urls, asset);
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value))
      collect(v, urls, assetKeys.has(k));
}
function rewrite(value, map) {
  if (typeof value === "string") return map.get(value) || value;
  if (Array.isArray(value)) return value.map((v) => rewrite(v, map));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, rewrite(v, map)]),
    );
  return value;
}
try {
  const rows = (
    await pool.query(
      "SELECT entity_type,id,payload FROM entity_records ORDER BY entity_type,id",
    )
  ).rows;
  const urls = new Set();
  for (const r of rows) collect(r.payload, urls);
  console.log("Referenced HTTPS image URLs: " + urls.size);
  const apply = process.argv.includes("--apply");
  const hosts = new Set(
    (process.env.ASSET_ALLOWED_HOSTS || "").split(",").filter(Boolean),
  );
  if (!apply) {
    console.log(
      "Dry run. Source hosts: " +
        [...new Set([...urls].map((u) => new URL(u).hostname))].join(", "),
    );
    console.log(
      "Set ASSET_ALLOWED_HOSTS to explicit trusted source hosts and PUBLIC_URL, then rerun with --apply.",
    );
  } else {
    if (!process.env.PUBLIC_URL?.startsWith("https://") || !hosts.size)
      throw Error("HTTPS PUBLIC_URL and ASSET_ALLOWED_HOSTS are required");
    const dir = path.resolve(process.env.UPLOAD_DIR || "uploads");
    await mkdir(dir, { recursive: true });
    const map = new Map();
    for (const source of urls) {
      if (
        source.startsWith(process.env.PUBLIC_URL.replace(/\/$/, "") + "/media/")
      )
        continue;
      const u = new URL(source);
      if (
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        u.port ||
        isIP(u.hostname) ||
        u.hostname === "localhost" ||
        !hosts.has(u.hostname)
      )
        throw Error("Asset host not explicitly permitted");
      const response = await fetch(u, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("image/")
      )
        throw Error(
          "Asset not available; migration stopped before database changes",
        );
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 12 * 1024 * 1024) throw Error("Asset too large");
        chunks.push(chunk);
      }
      const buffer = await sharp(Buffer.concat(chunks), {
        limitInputPixels: 30000000,
      })
        .rotate()
        .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      const filename = "legacy-" + hash(source) + ".webp";
      await writeFile(path.join(dir, filename), buffer, { mode: 0o640 });
      map.set(
        source,
        process.env.PUBLIC_URL.replace(/\/$/, "") + "/media/" + filename,
      );
    }
    await tx(pool, async (c) => {
      for (const r of rows) {
        const p = rewrite(r.payload, map);
        if (JSON.stringify(p) !== JSON.stringify(r.payload))
          await c.query(
            "UPDATE entity_records SET payload=$1,updated_at=now() WHERE entity_type=$2 AND id=$3",
            [p, r.entity_type, r.id],
          );
      }
      const orders = (await c.query("SELECT id,payload FROM orders")).rows;
      for (const o of orders) {
        const p = rewrite(o.payload, map);
        if (JSON.stringify(p) !== JSON.stringify(o.payload))
          await c.query("UPDATE orders SET payload=$1 WHERE id=$2", [p, o.id]);
      }
    });
    console.log("Migrated images: " + map.size);
  }
} finally {
  await pool.end();
}
