import { Router } from "express";
import { readFileSync } from "node:fs";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { tx } from "./db.js";
import { authMiddleware, admin } from "./auth.js";
import { id, fail, audit, publicUser, enqueue } from "./util.js";
export const schemas = JSON.parse(
  readFileSync(new URL("../schemas/entities.json", import.meta.url)),
);
const ajv = new Ajv({ allErrors: true, strict: false, useDefaults: true });
addFormats(ajv);
const validators = Object.fromEntries(
  Object.entries(schemas).map(([t, s]) => [
    t,
    ajv.compile({ ...s, type: "object", additionalProperties: false }),
  ]),
);
export function validateEntity(t, b) {
  const copy = structuredClone(b);
  if (!validators[t]?.(copy))
    fail(422, "Invalid " + t + ": " + ajv.errorsText(validators[t]?.errors));
  return copy;
}
const owned = {
  SavedAddress: "user_email",
  CustomerSupport: "customer_email",
  AbandonedCart: "user_email",
  ChefBooking: "customer_email",
  RiderComplaint: "rider_email",
  Notification: "user_email",
  ChatMessage: "customer_email",
  RiderRating: "customer_email",
};
const publicFields = {
  Restaurant: [
    "id",
    "name",
    "description",
    "logo_url",
    "cover_image_url",
    "address",
    "city",
    "opening_time",
    "closing_time",
    "is_open",
    "rating",
    "total_reviews",
    "delivery_fee",
    "min_order",
    "delivery_time",
    "cuisine_types",
  ],
  Chef: [
    "id",
    "full_name",
    "bio",
    "specialties",
    "experience_years",
    "profile_image_url",
    "cuisine_types",
    "capacity_examples",
    "price_range",
    "city",
    "is_available",
    "price_per_meal",
    "rating",
    "total_reviews",
  ],
};
export function project(t, p, privileged = false) {
  if (privileged) return p;
  if (publicFields[t])
    return Object.fromEntries(
      publicFields[t].filter((k) => k in p).map((k) => [k, p[k]]),
    );
  if (t === "Review") {
    const { customer_email, created_by_id, ...safe } = p;
    return safe;
  }
  return p;
}
export async function scope(c, t, u) {
  if (u?.role === "admin") return { sql: "true", args: [], private: true };
  if (t === "User") fail(403, "Administrator required");
  if (["Restaurant", "MenuItem", "MenuCategory", "Message"].includes(t)) {
    const owner = u
      ? `OR ${t === "Restaurant" ? "lower(e.payload->>'owner_email')=$2" : `EXISTS (SELECT 1 FROM entity_records rr WHERE rr.entity_type='Restaurant' AND rr.id=e.payload->>'restaurant_id' AND lower(rr.payload->>'owner_email')=$2)`}`
      : "";
    const approved =
      t === "Restaurant"
        ? "e.payload->>'is_approved'='true'"
        : `EXISTS (SELECT 1 FROM entity_records rr WHERE rr.entity_type='Restaurant' AND rr.id=e.payload->>'restaurant_id' AND rr.payload->>'is_approved'='true')`;
    const visible =
      t === "Message"
        ? "false"
        : t === "MenuItem"
          ? `(${approved}) AND e.payload->>'is_available'='true'`
          : t === "MenuCategory"
            ? `(${approved}) AND coalesce(e.payload->>'is_active','true')='true'`
            : approved;
    return {
      sql: `((${visible}) ${owner})`,
      args: u ? [u.email] : [],
      private: false,
    };
  }
  if (t === "Chef")
    return {
      sql: `(e.payload->>'is_approved'='true'${u ? " OR lower(e.payload->>'owner_email')=$2" : ""})`,
      args: u ? [u.email] : [],
      private: false,
    };
  if (t === "Review")
    return {
      sql: "EXISTS (SELECT 1 FROM entity_records rr WHERE rr.entity_type='Restaurant' AND rr.id=e.payload->>'restaurant_id' AND rr.payload->>'is_approved'='true')",
      args: [],
      private: false,
    };
  if (["Drink", "PromoBanner"].includes(t))
    return {
      sql: `e.payload->>'${t === "Drink" ? "is_available" : "is_active"}'='true'`,
      args: [],
      private: false,
    };
  if (t === "PlatformSettings")
    return { sql: "true", args: [], private: false };
  if (!u) fail(401, "Authentication required");
  if (t === "Rider")
    return {
      sql: "lower(e.payload->>'email')=$2",
      args: [u.email],
      private: true,
    };
  if (owned[t])
    return {
      sql: `lower(e.payload->>'${owned[t]}')=$2`,
      args: [u.email],
      private: true,
    };
  fail(403, "Use the dedicated workflow API");
}
export async function ownRestaurant(c, u, rid) {
  if (u.role === "admin") return;
  const { rows } = await c.query(
    "SELECT 1 FROM entity_records WHERE entity_type='Restaurant' AND id=$1 AND lower(payload->>'owner_email')=$2",
    [rid, u.email],
  );
  if (!rows.length) fail(403, "Restaurant ownership required");
}
export async function record(c, t, entityId, lock = false) {
  const { rows } = await c.query(
    "SELECT payload FROM entity_records WHERE entity_type=$1 AND id=$2" +
      (lock ? " FOR UPDATE" : ""),
    [t, entityId],
  );
  if (!rows[0]) fail(404, t + " not found");
  return rows[0].payload;
}
export async function put(c, t, p) {
  await c.query(
    "INSERT INTO entity_records(entity_type,id,payload) VALUES($1,$2,$3) ON CONFLICT(entity_type,id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()",
    [t, p.id, p],
  );
  return p;
}
export async function create(c, t, b, u) {
  const p = validateEntity(t, b);
  await integrity(c, t, p);
  p.id = id();
  p.created_date = new Date().toISOString();
  p.updated_date = p.created_date;
  p.created_by_id = u.id;
  return put(c, t, p);
}
function pickAllowed(b, keys) {
  for (const k of Object.keys(b))
    if (!keys.includes(k)) fail(403, "Field is server-controlled: " + k);
}
async function writePolicy(c, t, b, u, existing) {
  if (
    [
      "Order",
      "DrinkOrder",
      "User",
      "Notification",
      "PromoCode",
      "PlatformSettings",
      "Message",
      "PromoBanner",
      "Drink",
      "Rider",
    ].includes(t) &&
    u.role !== "admin"
  )
    fail(403, "Use the dedicated workflow API");
  if (["Order", "DrinkOrder", "User"].includes(t))
    fail(403, "Use the dedicated workflow API");
  if (u.role === "admin") return b;
  if (t === "Restaurant" || t === "Chef") {
    const keys = Object.keys(schemas[t].properties).filter(
      (k) =>
        !["owner_email", "is_approved", "rating", "total_reviews"].includes(k),
    );
    pickAllowed(b, keys);
    if (existing && existing.owner_email?.toLowerCase() !== u.email)
      fail(403, "Owner required");
    if (!existing)
      b = {
        ...b,
        owner_email: u.email,
        is_approved: false,
        rating: 0,
        total_reviews: 0,
      };
  } else if (["MenuItem", "MenuCategory"].includes(t)) {
    await ownRestaurant(c, u, existing?.restaurant_id || b.restaurant_id);
    if (t === "MenuItem" && (b.category_id || !existing)) {
      const category = await record(c, "MenuCategory", b.category_id);
      if (
        category.restaurant_id !== (existing?.restaurant_id || b.restaurant_id)
      )
        fail(422, "Menu category belongs to another restaurant");
    }
    if (
      existing &&
      b.restaurant_id &&
      b.restaurant_id !== existing.restaurant_id
    )
      fail(403, "Cannot move menu between restaurants");
  } else if (owned[t]) {
    const field = owned[t];
    if (existing && existing[field]?.toLowerCase() !== u.email)
      fail(403, "Owner required");
    if (b[field] && b[field].toLowerCase() !== u.email)
      fail(403, "Identity mismatch");
    b[field] = u.email;
    if (t === "Notification") fail(403, "Use notification read API");
    if (t === "ChatMessage") {
      if (existing) fail(403, "Messages cannot be edited");
      b = {
        ...b,
        chat_id: "customer:" + u.id,
        customer_name: u.full_name,
        sender_type: "customer",
        sender_name: u.full_name,
        is_read: false,
        human_takeover: false,
      };
    }
    if (t === "CustomerSupport") {
      if (existing) fail(403, "Support updates require administrator");
      b.status = "pending";
      b.customer_name = u.full_name;
      delete b.admin_response;
    }
    if (t === "ChefBooking") {
      if (existing) fail(403, "Booking updates require administrator");
      b.status = "pending";
      b.payment_status = "pending";
      delete b.agreed_price;
      delete b.payment_reference;
      const chef = await record(c, "Chef", b.chef_id);
      if (!chef.is_approved || !chef.is_available)
        fail(409, "Chef unavailable");
      b.chef_name = chef.full_name;
    }
    if (t === "RiderComplaint") {
      if (existing) fail(403, "Complaint updates require administrator");
      const rider = await record(c, "Rider", b.rider_id);
      if (rider.email?.toLowerCase() !== u.email)
        fail(403, "Rider ownership required");
      b.rider_name = rider.full_name;
      b.status = "pending";
      delete b.admin_response;
    }
    if (t === "RiderRating") {
      if (b.rating < 1 || b.rating > 5 || !Number.isInteger(b.rating))
        fail(422, "Rating must be an integer from 1 to 5");
      if (existing) fail(403, "Rating cannot be edited");
      const { rows } = await c.query(
        "SELECT 1 FROM orders WHERE id=$1 AND lower(customer_email)=$2 AND rider_id=$3 AND status='delivered'",
        [b.order_id, u.email, b.rider_id],
      );
      if (!rows.length) fail(403, "Delivered order ownership required");
      await c.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [
        b.order_id,
      ]);
      const prior = await c.query(
        "SELECT 1 FROM entity_records WHERE entity_type='RiderRating' AND payload->>'order_id'=$1",
        [b.order_id],
      );
      if (prior.rowCount) fail(409, "Order already rated");
    }
  } else if (t === "Review") {
    if (existing) fail(403, "Review cannot be edited");
    pickAllowed(b, ["restaurant_id", "rating", "comment", "order_id"]);
    const found = await c.query(
      "SELECT id FROM orders WHERE restaurant_id=$1 AND lower(customer_email)=$2 AND status='delivered' ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
      [b.restaurant_id, u.email],
    );
    if (!found.rowCount) fail(403, "Delivered order required");
    b.order_id = found.rows[0].id;
    const prior = await c.query(
      "SELECT 1 FROM entity_records WHERE entity_type='Review' AND payload->>'order_id'=$1",
      [b.order_id],
    );
    if (prior.rowCount) fail(409, "Order already reviewed");
    if (b.rating < 1 || b.rating > 5) fail(422, "Rating must be 1 to 5");
    b.customer_email = u.email;
    b.customer_name = u.full_name;
  } else fail(403, "Administrator required");
  return b;
}
export function entityRoutes(db) {
  const r = Router(),
    auth = authMiddleware(db);
  r.param("type", (req, res, next, t) => {
    if (!schemas[t]) fail(404, "Unknown entity");
    next();
  });
  // Optional auth: an invalid supplied token is rejected instead of downgraded.
  r.use(async (req, res, next) => {
    if (req.headers.authorization) return auth(req, res, next);
    next();
  });
  r.get("/:type", async (req, res) => {
    const t = req.params.type;
    if (["Order", "DrinkOrder"].includes(t)) fail(400, "Use /api/orders");
    if (t === "User") {
      if (req.user?.role !== "admin") fail(403, "Administrator required");
      const { rows } = await db.query(
        "WITH directory AS(SELECT id,email,full_name,phone,role,verified,disabled,created_at,false AS imported FROM users UNION ALL SELECT p.id,p.email,coalesce(p.payload->>'full_name',''),coalesce(p.payload->>'phone',''),coalesce(p.payload->>'role','customer'),false,false,p.created_at,true FROM imported_profiles p WHERE NOT EXISTS(SELECT 1 FROM users u WHERE u.email=p.email)) SELECT * FROM directory ORDER BY created_at DESC,id LIMIT $1 OFFSET $2",
        [
          Math.min(200, Math.max(1, parseInt(req.query.limit) || 50)),
          Math.max(0, parseInt(req.query.offset) || 0),
        ],
      );
      return res.json(rows.map(publicUser));
    }
    const s = await scope(db, t, req.user);
    const args = [t, ...s.args];
    let sql =
      "SELECT e.payload FROM entity_records e WHERE entity_type=$1 AND " +
      s.sql;
    let filters = {};
    try {
      filters = JSON.parse(req.query.q || "{}");
    } catch {
      fail(400, "Invalid filter");
    }
    if (!filters || Array.isArray(filters) || typeof filters !== "object")
      fail(400, "Invalid filter");
    for (const [k, v] of Object.entries(filters)) {
      if (
        !["id", ...Object.keys(schemas[t].properties)].includes(k) ||
        !["string", "number", "boolean"].includes(typeof v)
      )
        fail(400, "Unsupported filter");
      args.push(k);
      const key = "$" + args.length;
      args.push(String(v));
      sql += ` AND e.payload->>${key}=$${args.length}`;
    }
    const sort = String(req.query.sort || "-created_date");
    const field = sort.replace(/^-/, "");
    if (
      ![
        "id",
        "created_date",
        "updated_date",
        ...Object.keys(schemas[t].properties),
      ].includes(field)
    )
      fail(400, "Invalid sort");
    args.push(field);
    sql += ` ORDER BY e.payload->>$${args.length} ${sort.startsWith("-") ? "DESC" : "ASC"},e.id`;
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50)),
      offset = Math.max(0, parseInt(req.query.offset) || 0);
    args.push(limit, offset);
    sql += ` LIMIT $${args.length - 1} OFFSET $${args.length}`;
    const { rows } = await db.query(sql, args);
    res.json(
      rows.map((x) =>
        project(
          t,
          x.payload,
          req.user?.role === "admin" ||
            (req.user &&
              x.payload.owner_email?.toLowerCase() === req.user.email) ||
            s.private,
        ),
      ),
    );
  });
  r.post("/:type", auth, async (req, res) => {
    const p = await tx(db, async (c) => {
      let b = await writePolicy(c, req.params.type, { ...req.body }, req.user);
      const p = await create(c, req.params.type, b, req.user);
      if (req.params.type === "Review" || req.params.type === "RiderRating")
        await updateRating(c, req.params.type, p);
      await audit(c, req.user, "create", req.params.type, p.id);
      return p;
    });
    res.status(201).json(p);
  });
  r.patch("/:type/:id", auth, async (req, res) => {
    const p = await tx(db, async (c) => {
      const t = req.params.type,
        old = await record(c, t, req.params.id, true);
      const b = await writePolicy(c, t, { ...req.body }, req.user, old);
      const {
        id: rid,
        created_date,
        updated_date,
        created_by_id,
        created_by,
        is_sample,
        ...fields
      } = old;
      const next = validateEntity(t, { ...fields, ...b });
      await integrity(c, t, next);
      const p = {
        ...next,
        id: rid,
        created_date,
        created_by_id,
        ...(created_by !== undefined ? { created_by } : {}),
        ...(is_sample !== undefined ? { is_sample } : {}),
        updated_date: new Date().toISOString(),
      };
      await put(c, t, p);
      await audit(c, req.user, "update", t, p.id);
      if (t === "Restaurant" && p.is_approved && !old.is_approved)
        await enqueue(
          c,
          "restaurant-welcome",
          { restaurant_id: p.id },
          "welcome:" + p.id,
        );
      return p;
    });
    res.json(p);
  });
  r.delete("/:type/:id", auth, async (req, res) => {
    await tx(db, async (c) => {
      const t = req.params.type,
        old = await record(c, t, req.params.id, true);
      if (["Order", "DrinkOrder", "User"].includes(t))
        fail(403, "Use the dedicated workflow API");
      if (req.user.role !== "admin") {
        if (["MenuItem", "MenuCategory"].includes(t))
          await ownRestaurant(c, req.user, old.restaurant_id);
        else if (
          t === "SavedAddress" &&
          old.user_email?.toLowerCase() === req.user.email
        ) {
        } else fail(403, "Administrator required");
      }
      if (["Restaurant", "MenuCategory", "Chef", "Rider"].includes(t))
        fail(409, "Archive or deactivate this record to preserve history");
      await c.query(
        "DELETE FROM entity_records WHERE entity_type=$1 AND id=$2",
        [t, req.params.id],
      );
      await audit(c, req.user, "delete", t, req.params.id);
    });
    res.status(204).end();
  });
  return r;
}

async function updateRating(c, t, p) {
  const type = t === "Review" ? "Restaurant" : "Rider",
    field = t === "Review" ? "restaurant_id" : "rider_id";
  const target = await record(c, type, p[field], true);
  const { rows } = await c.query(
    "SELECT avg((payload->>'rating')::numeric)::float AS rating,count(*)::int AS n FROM entity_records WHERE entity_type=$1 AND payload->>$2=$3",
    [t, field, p[field]],
  );
  target.rating = rows[0].rating;
  if (type === "Restaurant") target.total_reviews = rows[0].n;
  await put(c, type, target);
}

async function integrity(c, t, p) {
  if (["MenuItem", "MenuCategory"].includes(t))
    await record(c, "Restaurant", p.restaurant_id);
  if (t === "MenuItem") {
    const category = await record(c, "MenuCategory", p.category_id);
    if (category.restaurant_id !== p.restaurant_id)
      fail(422, "Category belongs to another restaurant");
    const extras = p.extra_options || [];
    if (!Array.isArray(extras) || extras.length > 30)
      fail(422, "A dish can have at most 30 extra options");
    const extraIds = new Set();
    for (const extra of extras) {
      if (
        typeof extra.id !== "string" ||
        !extra.id ||
        typeof extra.name !== "string" ||
        !extra.name.trim() ||
        typeof extra.price !== "number" ||
        !Number.isFinite(extra.price) ||
        extra.price < 0 ||
        extra.price > 100000000 ||
        extraIds.has(extra.id)
      )
        fail(422, "Invalid or duplicate dish extra");
      extraIds.add(extra.id);
    }
  }
  for (const k of [
    "price",
    "slashed_price",
    "delivery_fee",
    "min_order",
    "budget",
    "agreed_price",
    "discount_value",
    "min_order_amount",
    "max_usage",
    "current_usage",
  ])
    if (
      p[k] !== undefined &&
      (typeof p[k] !== "number" || !Number.isFinite(p[k]) || p[k] < 0)
    )
      fail(422, "Invalid " + k);
  if (t === "PlatformSettings")
    for (const [k, v] of Object.entries(p))
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
        fail(422, "Invalid platform setting " + k);
  if (t === "PromoCode") {
    if (p.discount_type === "percentage" && p.discount_value > 100)
      fail(422, "Percentage cannot exceed 100");
    if (
      p.valid_from &&
      p.valid_until &&
      Date.parse(p.valid_from) > Date.parse(p.valid_until)
    )
      fail(422, "Promo dates are reversed");
  }
}
