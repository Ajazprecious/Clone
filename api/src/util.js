import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
export const id = () => randomUUID();
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  throw e;
}
export function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function minor(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100000000)
    fail(422, "Invalid money amount");
  return Math.round(n * 100);
}
export const major = (n) => Number(n) / 100;
export async function enqueue(c, kind, payload, key) {
  await c.query(
    "INSERT INTO jobs(kind,payload,dedupe_key) VALUES($1,$2,$3) ON CONFLICT(dedupe_key) DO NOTHING",
    [kind, payload, key || null],
  );
}
export async function audit(c, u, action, type, entityId) {
  await c.query(
    "INSERT INTO audit_log(actor_id,action,entity_type,entity_id) VALUES($1,$2,$3,$4)",
    [u?.id || null, action, type, entityId],
  );
}
export const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  full_name: u.full_name,
  phone: u.phone,
  role: u.role,
  verified: u.verified,
  created_date: u.created_at,
  imported: Boolean(u.imported),
  disabled: Boolean(u.disabled),
});
