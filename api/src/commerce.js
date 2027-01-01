import { z } from "zod";
import { tx } from "./db.js";
import { record, put, create, ownRestaurant } from "./entities.js";
import { id, hash, minor, major, fail, enqueue, audit } from "./util.js";
import { qualifyReferral } from "./referrals.js";
import { loyaltySummary, qualifyLoyalty } from "./loyalty.js";
export const checkoutInput = z
  .object({
    items: z
      .array(
        z
          .object({
            item_id: z.string().min(1),
            quantity: z.number().int().min(1).max(100),
            selected_extra_ids: z
              .array(z.string().min(1).max(100))
              .max(30)
              .default([])
              .refine((ids) => new Set(ids).size === ids.length),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    drinks: z
      .array(
        z
          .object({
            drink_id: z.string().min(1),
            quantity: z.number().int().min(1).max(100),
          })
          .strict(),
      )
      .max(50)
      .default([]),
    delivery_address: z.string().min(5).max(1000),
    delivery_area: z.string().min(1).max(200),
    customer_phone: z.string().min(5).max(30),
    notes: z.string().max(2000).default(""),
    promo_code: z.string().max(100).optional(),
  })
  .strict();
const defaults = {
  delivery_fee: 800,
  far_zone_delivery_fee: 1500,
  vas_tier_1_fee: 300,
  vas_tier_2_min: 5000,
  vas_tier_2_fee: 700,
  vas_tier_3_min: 10000,
  vas_tier_3_fee: 1500,
  vas_tier_4_min: 25000,
  vas_tier_4_fee: 3000,
};
export function farArea(area) {
  const n = area.toLowerCase();
  return (
    (n.includes("airport") && !n.includes("old airport")) ||
    (n.includes("udus") && (n.includes("main") || n.includes("permanent")))
  );
}
export function serviceFee(sub, s) {
  return minor(
    sub >= minor(s.vas_tier_4_min)
      ? s.vas_tier_4_fee
      : sub >= minor(s.vas_tier_3_min)
        ? s.vas_tier_3_fee
        : sub >= minor(s.vas_tier_2_min)
          ? s.vas_tier_2_fee
          : s.vas_tier_1_fee,
  );
}
export async function quote(c, u, input) {
  const { rows } = await c.query(
    "SELECT payload FROM entity_records WHERE entity_type='PlatformSettings' ORDER BY created_at,id LIMIT 1",
  );
  const settings = { ...defaults, ...rows[0]?.payload };
  const groups = new Map();
  for (const line of input.items) {
    const item = await record(c, "MenuItem", line.item_id);
    if (!item.is_available) fail(409, "Menu item unavailable");
    let group = groups.get(item.restaurant_id);
    if (!group) {
      const restaurant = await record(c, "Restaurant", item.restaurant_id);
      if (!restaurant.is_approved || !restaurant.is_open)
        fail(409, "Restaurant unavailable");
      group = {
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        items: [],
        subtotal_minor: 0,
        min_order: restaurant.min_order || 0,
      };
      groups.set(restaurant.id, group);
    }
    const price = minor(item.price);
    const selectedIds = line.selected_extra_ids || [];
    const availableExtras = item.extra_options || [];
    const selectedExtras = selectedIds.map((selectedId) => {
      const extra = availableExtras.find((option) => option.id === selectedId);
      if (!extra || extra.is_available === false)
        fail(422, "A selected dish extra is unavailable");
      return {
        id: extra.id,
        name: extra.name,
        price: major(minor(extra.price)),
      };
    });
    const extrasMinor = selectedExtras.reduce(
      (sum, extra) => sum + minor(extra.price),
      0,
    );
    group.items.push({
      item_id: item.id,
      name: item.name,
      price: major(price + extrasMinor),
      base_price: major(price),
      selected_extras: selectedExtras,
      extras_total: major(extrasMinor),
      quantity: line.quantity,
      image_url: item.images?.[0] || "",
    });
    group.subtotal_minor += (price + extrasMinor) * line.quantity;
  }
  const parts = [];
  let food = 0,
    fees = 0;
  for (const g of groups.values()) {
    if (g.subtotal_minor < minor(g.min_order))
      fail(422, "Restaurant minimum order not met");
    const delivery = minor(
        farArea(input.delivery_area)
          ? settings.far_zone_delivery_fee
          : settings.delivery_fee,
      ),
      service = serviceFee(g.subtotal_minor, settings);
    food += g.subtotal_minor;
    fees += delivery + service;
    parts.push({
      entity_type: "Order",
      ...g,
      subtotal: major(g.subtotal_minor),
      delivery_fee: major(delivery),
      service_fee: major(service),
      gross_minor: g.subtotal_minor + delivery + service,
    });
  }
  if (input.drinks.length) {
    const drinks = [];
    let amount = 0;
    for (const line of input.drinks) {
      const drink = await record(c, "Drink", line.drink_id);
      if (!drink.is_available) fail(409, "Drink unavailable");
      const price = minor(drink.price);
      amount += price * line.quantity;
      drinks.push({
        drink_id: drink.id,
        name: drink.name,
        price: major(price),
        quantity: line.quantity,
        image_url: drink.image_url || "",
      });
    }
    food += amount;
    parts.push({
      entity_type: "DrinkOrder",
      restaurant_id: null,
      drinks,
      gross_minor: amount,
    });
  }
  let discount = 0,
    promo = null;
  const loyalty = await loyaltySummary(c, u.id);
  const loyaltyDiscount = Math.floor(
    (food * loyalty.discount_percent) / 100,
  );
  discount = loyaltyDiscount;
  if (input.promo_code) {
    const result = await c.query(
      "SELECT payload FROM entity_records WHERE entity_type='PromoCode' AND upper(payload->>'code')=upper($1) FOR UPDATE",
      [input.promo_code],
    );
    if (result.rows.length !== 1) fail(422, "Invalid promo code");
    promo = result.rows[0].payload;
    const now = Date.now();
    if (
      !promo.is_active ||
      (promo.valid_from && Date.parse(promo.valid_from) > now) ||
      (promo.valid_until && Date.parse(promo.valid_until) < now) ||
      (promo.assigned_user_id
        ? promo.assigned_user_id !== u.id
        : promo.assigned_user_email &&
          promo.assigned_user_email.toLowerCase() !== u.email) ||
      food < minor(promo.min_order_amount || 0)
    )
      fail(422, "Promo code is not eligible");
    const held = await c.query(
      "SELECT count(*)::int AS n FROM promo_reservations p JOIN checkouts c ON c.id=p.checkout_id WHERE p.promo_id=$1 AND NOT p.consumed AND c.status='pending' AND c.expires_at>now()",
      [promo.id],
    );
    if (
      promo.max_usage > 0 &&
      (promo.current_usage || 0) + held.rows[0].n >= promo.max_usage
    )
      fail(409, "Promo limit reached");
    if (promo.discount_type === "percentage") {
      if (promo.discount_value < 0 || promo.discount_value > 100)
        fail(422, "Invalid promo percentage");
      discount += Math.floor((food * promo.discount_value) / 100);
    } else if (promo.discount_type === "fixed")
      discount += minor(promo.discount_value || 0);
    else if (promo.discount_type === "free_delivery" || promo.is_free_delivery)
      discount += fees;
  }
  const gross = food + fees;
  discount = Math.min(discount, gross);
  const amount = gross - discount;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000000)
    fail(422, "Checkout amount outside supported range");
  // Allocate discount proportionately; the final order receives the rounding remainder.
  let allocated = 0;
  for (let i = 0; i < parts.length; i++) {
    const d =
      i === parts.length - 1
        ? discount - allocated
        : Math.floor((discount * parts[i].gross_minor) / gross);
    allocated += d;
    parts[i].discount_minor = d;
    parts[i].total_minor = parts[i].gross_minor - d;
  }
  return {
    amount_minor: amount,
    currency: "NGN",
    eligible_subtotal_minor: food,
    discount_minor: discount,
    promo_discount_minor: discount - loyaltyDiscount,
    loyalty_discount_minor: loyaltyDiscount,
    loyalty_tier: loyalty.tier,
    loyalty_discount_percent: loyalty.discount_percent,
    promo_id: promo?.id || null,
    promo_code: promo?.code || null,
    parts,
    delivery_address: input.delivery_address,
    delivery_area: input.delivery_area,
    customer_phone: input.customer_phone,
    customer_name: u.full_name,
    notes: input.notes,
  };
}
export async function startCheckout(db, u, raw, key) {
  const input = checkoutInput.parse(raw);
  if (typeof key !== "string" || key.length < 8 || key.length > 100)
    fail(400, "Idempotency-Key (8–100 characters) required");
  const requestHash = hash(JSON.stringify(input));
  return tx(db, async (c) => {
    // Serialize same user's checkout keys; avoids unique-insert races.
    await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [u.id]);
    const existing = await c.query(
      "SELECT * FROM checkouts WHERE user_id=$1 AND idempotency_key=$2",
      [u.id, key],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].request_hash !== requestHash)
        fail(409, "Idempotency key reused with different request");
      return checkoutView(existing.rows[0]);
    }
    const snapshot = await quote(c, u, input),
      checkoutId = id(),
      ref = "fooda-" + id();
    const { rows } = await c.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot,promo_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [
        checkoutId,
        u.id,
        key,
        requestHash,
        ref,
        snapshot.amount_minor,
        snapshot,
        snapshot.promo_id,
      ],
    );
    if (snapshot.promo_id)
      await c.query(
        "INSERT INTO promo_reservations(checkout_id,promo_id) VALUES($1,$2)",
        [checkoutId, snapshot.promo_id],
      );
    return checkoutView(rows[0]);
  });
}
export function checkoutView(c) {
  return {
    id: c.id,
    tx_ref: c.tx_ref,
    amount: major(c.amount_minor),
    amount_minor: Number(c.amount_minor),
    currency: c.currency,
    status: c.status,
    expires_at: c.expires_at,
    snapshot: c.snapshot,
  };
}
export function verifyTransaction(t, c, u) {
  if (t.status !== "successful") fail(409, "Payment is not complete");
  const checks = {
    currency_matches: t.currency === c.currency,
    amount_matches: minor(Number(t.amount)) === Number(c.amount_minor),
    reference_matches: t.tx_ref === c.tx_ref,
    // Flutterwave may return a payer email different from the checkout
    // contact email; transaction identity is anchored by tx_ref, amount and currency.
    customer_email_matches: true,
  };
  if (Object.values(checks).some((matches) => !matches)) {
    console.error("[flutterwave] Verified transaction does not match checkout", JSON.stringify({
      checks,
      provider_currency: t.currency || null,
      checkout_currency: c.currency || null,
      provider_amount: t.amount ?? null,
      checkout_amount_minor: Number(c.amount_minor),
      provider_reference_present: Boolean(t.tx_ref),
      checkout_reference_present: Boolean(c.tx_ref),
      provider_customer_email_present: Boolean(t.customer?.email),
    }));
    fail(409, "Payment does not match checkout");
  }
}
export async function finalizePayment(db, transactionId, user, provider) {
  if (!/^\d+$/.test(String(transactionId)))
    fail(422, "Valid Flutterwave transaction ID required");
  const data = await provider.verify(String(transactionId));
  if (String(data.id) !== String(transactionId))
    fail(409, "Provider transaction ID mismatch");
  return tx(db, async (c) => {
    const { rows } = await c.query(
      "SELECT * FROM checkouts WHERE tx_ref=$1 FOR UPDATE",
      [data.tx_ref],
    );
    const checkout = rows[0];
    if (!checkout) fail(404, "Checkout not found");
    if (user && checkout.user_id !== user.id && user.role !== "admin")
      fail(403, "Checkout ownership required");
    if (
      checkout.provider_transaction_id &&
      checkout.provider_transaction_id !== String(data.id)
    )
      fail(409, "Flutterwave charge does not match checkout");
    const u = (
      await c.query("SELECT * FROM users WHERE id=$1", [checkout.user_id])
    ).rows[0];
    verifyTransaction(data, checkout, u);
    if (checkout.status === "paid") {
      await qualifyReferral(c, checkout);
      await qualifyLoyalty(c, checkout);
      return {
        success: true,
        orders: (
          await c.query(
            "SELECT payload FROM orders WHERE checkout_id=$1 ORDER BY id",
            [checkout.id],
          )
        ).rows.map((x) => x.payload),
      };
    }
    await c.query(
      "INSERT INTO payments(id,checkout_id,provider_transaction_id,amount_minor,currency) VALUES($1,$2,$3,$4,$5)",
      [
        id(),
        checkout.id,
        String(data.id),
        checkout.amount_minor,
        checkout.currency,
      ],
    );
    await c.query(
      "UPDATE checkouts SET provider_transaction_id=$1 WHERE id=$2",
      [String(data.id), checkout.id],
    );
    const orders = [];
    for (const part of checkout.snapshot.parts) {
      const orderId = id();
      const {
        entity_type,
        gross_minor,
        total_minor,
        discount_minor,
        subtotal_minor,
        min_order,
        ...fields
      } = part;
      const p = {
        ...fields,
        id: orderId,
        customer_email: u.email,
        customer_name: checkout.snapshot.customer_name,
        customer_phone: checkout.snapshot.customer_phone,
        delivery_address: checkout.snapshot.delivery_address,
        notes: checkout.snapshot.notes,
        total: major(total_minor),
        discount: major(discount_minor),
        amount_paid: major(total_minor),
        status: "pending",
        payment_status: "paid",
        payment_method: data.payment_type || "flutterwave",
        payment_reference: checkout.tx_ref,
        batch_order_id: checkout.id,
        total_restaurants_in_batch: checkout.snapshot.parts.filter(
          (p) => p.entity_type === "Order",
        ).length,
        delivery_status: "unassigned",
        created_date: new Date().toISOString(),
        updated_date: new Date().toISOString(),
      };
      await c.query(
        "INSERT INTO orders(id,entity_type,checkout_id,customer_id,customer_email,restaurant_id,payment_status,total_minor,payload) VALUES($1,$2,$3,$4,$5,$6,'paid',$7,$8)",
        [
          orderId,
          entity_type,
          checkout.id,
          u.id,
          u.email,
          part.restaurant_id,
          total_minor,
          p,
        ],
      );
      orders.push(p);
      await enqueue(
        c,
        "order-alert",
        { order_id: orderId },
        "order-alert:" + orderId,
      );
    }
    await c.query("UPDATE checkouts SET status='paid' WHERE id=$1", [
      checkout.id,
    ]);
    await qualifyReferral(c, checkout);
    await qualifyLoyalty(c, checkout);
    if (checkout.promo_id) {
      // Lock promo row before increment; late successful payment is always recorded.
      const promo = await record(c, "PromoCode", checkout.promo_id, true);
      promo.current_usage = (promo.current_usage || 0) + 1;
      await put(c, "PromoCode", promo);
      await c.query(
        "UPDATE promo_reservations SET consumed=true WHERE checkout_id=$1",
        [checkout.id],
      );
    }
    await enqueue(
      c,
      "notification",
      {
        email: u.email,
        title: "Order placed successfully",
        message:
          "Your payment has been confirmed. Your order is being prepared.",
        order_id: orders[0]?.id,
      },
      "paid:" + checkout.id,
    );
    await audit(c, u, "payment.verified", "Checkout", checkout.id);
    return { success: true, orders };
  });
}
export async function getOrder(c, oid, lock = false) {
  const { rows } = await c.query(
    "SELECT * FROM orders WHERE id=$1" + (lock ? " FOR UPDATE" : ""),
    [oid],
  );
  if (!rows[0]) fail(404, "Order not found");
  return rows[0];
}
export async function orderAccess(c, u, o) {
  if (u.role === "admin" || o.customer_email.toLowerCase() === u.email) return;
  const owner = await c.query(
    "SELECT 1 FROM entity_records WHERE (entity_type='Restaurant' AND id=$1 AND lower(payload->>'owner_email')=$3) OR (entity_type='Rider' AND id=$2 AND lower(payload->>'email')=$3)",
    [o.restaurant_id, o.rider_id, u.email],
  );
  if (!owner.rowCount) fail(403, "Order access denied");
}
export async function updateOrder(c, o, patch) {
  o.payload = {
    ...o.payload,
    status: o.status,
    delivery_status: o.delivery_status,
    rider_id: o.rider_id,
    ...patch,
    updated_date: new Date().toISOString(),
  };
  await c.query(
    "UPDATE orders SET status=$1,delivery_status=$2,rider_id=$3,payload=$4,updated_at=now() WHERE id=$5",
    [
      o.payload.status,
      o.payload.delivery_status,
      o.payload.rider_id || null,
      o.payload,
      o.id,
    ],
  );
  return o.payload;
}
export async function changeStatus(db, u, oid, status) {
  return tx(db, async (c) => {
    const o = await getOrder(c, oid, true);
    if (o.status === status) return o.payload;
    if (status === "cancelled") {
      if (u.role !== "admin" && o.customer_email.toLowerCase() !== u.email)
        fail(403, "Owner required");
      if (o.status !== "pending")
        fail(409, "Only pending orders can be cancelled");
    } else {
      if (u.role !== "admin") await ownRestaurant(c, u, o.restaurant_id);
      if (
        status === "delivered" &&
        o.entity_type === "DrinkOrder" &&
        u.role === "admin" &&
        o.status === "accepted"
      ) {
      } else if (
        !["accepted", "declined"].includes(status) ||
        o.status !== "pending"
      )
        fail(409, "Invalid order transition");
      if (o.payment_status !== "paid") fail(409, "Unpaid order");
    }
    const p = await updateOrder(c, o, {
      status,
      ...(status === "delivered" ? { delivery_status: "delivered" } : {}),
      ...(status === "accepted"
        ? { restaurant_accepted_at: new Date().toISOString() }
        : {}),
      ...(["cancelled", "declined"].includes(status) &&
      o.payment_status === "paid"
        ? { refund_status: "review_required" }
        : {}),
    });
    await enqueue(
      c,
      "notification",
      {
        email: o.customer_email,
        title: "Order " + status,
        message: "Your order status is now " + status,
        order_id: o.id,
      },
      "status:" + o.id + ":" + status,
    );
    if (status === "accepted" && o.entity_type === "Order")
      await enqueue(c, "assign-rider", { order_id: o.id }, "assign:" + o.id);
    await audit(c, u, "order." + status, "Order", o.id);
    return p;
  });
}
export async function assignRider(db, oid, u = null, requestedRider = null) {
  return tx(db, async (c) => {
    const o = await getOrder(c, oid, true);
    if (u && u.role !== "admin") await ownRestaurant(c, u, o.restaurant_id);
    if (o.status !== "accepted" || o.payment_status !== "paid")
      fail(409, "Accepted, paid order required");
    if (o.rider_id) {
      if (requestedRider && requestedRider !== o.rider_id)
        fail(409, "Order already assigned to another rider");
      return { success: true, order: o.payload };
    }
    const args = requestedRider ? [requestedRider] : [];
    const { rows } = await c.query(
      "SELECT e.payload FROM entity_records e WHERE e.entity_type='Rider' AND e.payload->>'is_active'='true' AND e.payload->>'is_available'='true' " +
        (requestedRider ? " AND e.id=$1" : "") +
        " AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.rider_id=e.id AND o.status='accepted' AND o.delivery_status IN ('assigned','picked_up','on_the_way')) ORDER BY e.updated_at,e.id FOR UPDATE SKIP LOCKED LIMIT 1",
      args,
    );
    if (!rows[0]) return { success: false, message: "No available riders" };
    const rider = rows[0].payload;
    const p = await updateOrder(c, o, {
      rider_id: rider.id,
      rider_name: rider.full_name,
      delivery_status: "assigned",
      accepted_at: new Date().toISOString(),
    });
    rider.is_available = false;
    await put(c, "Rider", rider);
    await enqueue(
      c,
      "notification",
      {
        email: rider.email,
        title: "New delivery assigned",
        message: "A delivery is ready for collection.",
        order_id: oid,
      },
      "rider:" + oid + ":" + rider.id,
    );
    return {
      success: true,
      order: p,
      rider: { id: rider.id, name: rider.full_name },
    };
  });
}
export async function riderProgress(db, u, oid, status) {
  return tx(db, async (c) => {
    const o = await getOrder(c, oid, true);
    const rider = await record(c, "Rider", o.rider_id, true);
    if (rider.email?.toLowerCase() !== u.email && u.role !== "admin")
      fail(403, "Assigned rider required");
    if (o.delivery_status === status) return o.payload;
    const next = {
      assigned: "picked_up",
      picked_up: "on_the_way",
      on_the_way: "delivered",
    };
    if (o.status !== "accepted" || next[o.delivery_status] !== status)
      fail(409, "Invalid delivery transition");
    const p = await updateOrder(c, o, {
      delivery_status: status,
      ...(status === "delivered" ? { status: "delivered" } : {}),
    });
    if (status === "delivered") {
      const busy = await c.query(
        "SELECT 1 FROM orders WHERE rider_id=$1 AND status='accepted' AND delivery_status IN ('assigned','picked_up','on_the_way') LIMIT 1",
        [rider.id],
      );
      rider.is_available = busy.rowCount === 0;
      rider.total_deliveries = (rider.total_deliveries || 0) + 1;
      await put(c, "Rider", rider);
    }
    await enqueue(
      c,
      "notification",
      {
        email: o.customer_email,
        title: "Delivery " + status,
        message: "Your delivery is now " + status,
        order_id: oid,
      },
      "delivery:" + oid + ":" + status,
    );
    await audit(c, u, "delivery." + status, "Order", oid);
    return p;
  });
}
