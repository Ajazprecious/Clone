import nodemailer from "nodemailer";
import { tx } from "./db.js";
import { id, enqueue, fail } from "./util.js";
import { record, put } from "./entities.js";
import { assignRider, finalizePayment, getOrder } from "./commerce.js";
import { issueReferralReward } from "./referrals.js";
export async function notification(c, p, key) {
  const payload = {
    id: "notification-" + key,
    user_email: p.email,
    title: p.title,
    message: p.message,
    type: p.type || "order_accepted",
    order_id: p.order_id || "",
    is_read: false,
    created_date: new Date().toISOString(),
  };
  await c.query(
    "INSERT INTO entity_records(entity_type,id,payload) VALUES('Notification',$1,$2) ON CONFLICT(entity_type,id) DO NOTHING",
    [payload.id, payload],
  );
}
export function mailer(config) {
  return async (p) => {
    if (!config.SMTP_HOST || !config.EMAIL_FROM)
      fail(503, "SMTP is not configured");
    const transport = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: Number(config.SMTP_PORT || 587),
      secure: config.SMTP_SECURE === "true",
      requireTLS: config.SMTP_SECURE !== "true",
      auth: config.SMTP_USER
        ? { user: config.SMTP_USER, pass: config.SMTP_PASS }
        : undefined,
      connectionTimeout: 10000,
      socketTimeout: 20000,
    });
    await transport.sendMail({
      from: config.EMAIL_FROM,
      to: p.to,
      subject: p.subject,
      text: p.text,
    });
  };
}
export async function processJob(db, job, { provider, sendMail }) {
  const p = job.payload;
  if (job.kind === "email") {
    await sendMail(p);
    return;
  }
  if (job.kind === "verify-payment") {
    await finalizePayment(db, p.transaction_id, null, provider);
    return;
  }
  if (job.kind === "referral-reward-issuance") {
    await issueReferralReward(db, p.reward_id);
    return;
  }
  if (job.kind === "assign-rider") {
    const result = await assignRider(db, p.order_id);
    if (!result.success) fail(409, "No available rider; retry later");
    return;
  }
  if (job.kind === "notification") {
    await notification(db, p, "job-" + job.id);
    return;
  }
  if (job.kind === "restaurant-welcome") {
    const r = await record(db, "Restaurant", p.restaurant_id);
    if (!r.is_approved) return;
    await enqueue(
      db,
      "email",
      {
        to: r.owner_email || r.email,
        subject: "Your restaurant is approved",
        text:
          "Your restaurant " +
          r.name +
          " is approved. Sign in to manage your menu and orders.",
      },
      "restaurant-welcome-email:" + r.id,
    );
    return;
  }
  if (job.kind === "order-alert" || job.kind === "order-notification") {
    const o = await getOrder(db, p.order_id);
    if (job.kind === "order-notification") {
      await notification(
        db,
        {
          email: o.customer_email,
          title: "Order update",
          message: "Your order is " + o.status,
          order_id: o.id,
        },
        "order-update-" + job.id,
      );
      return;
    }
    if (o.restaurant_id) {
      const r = await record(db, "Restaurant", o.restaurant_id);
      await enqueue(
        db,
        "email",
        {
          to: r.owner_email || r.email,
          subject: "New paid order",
          text:
            "New paid order " +
            o.id +
            ". Sign in to view details and accept it.",
        },
        "new-order-email:" + o.id,
      );
    }
    const admins = await db.query(
      "SELECT email FROM users WHERE role='admin' AND verified AND NOT disabled",
    );
    for (const a of admins.rows)
      await enqueue(
        db,
        "email",
        {
          to: a.email,
          subject: "New paid FoodaNaija order",
          text: "Order " + o.id + " is paid. Sign in to view it.",
        },
        "admin-order-email:" + o.id + ":" + a.email,
      );
    return;
  }
  if (job.kind === "broadcast" || job.kind === "promo-campaign") {
    let title = p.title,
      message = p.message;
    if (job.kind === "promo-campaign") {
      const r = await db.query(
        "SELECT payload FROM entity_records WHERE entity_type='Restaurant' AND payload->>'is_approved'='true' AND payload->>'is_open'='true' ORDER BY id LIMIT 1",
      );
      if (!r.rows[0]) return;
      title = "FoodaNaija food update";
      message =
        r.rows[0].payload.name +
        " is accepting orders. Open FoodaNaija to explore the menu.";
    }
    // Keyset pagination avoids loading all users or silently truncating campaigns.
    let cursor = "";
    while (true) {
      const { rows } = await db.query(
        "SELECT id,email FROM users WHERE verified AND NOT disabled AND id>$1 ORDER BY id LIMIT 200",
        [cursor],
      );
      if (!rows.length) break;
      await tx(db, async (c) => {
        for (const u of rows)
          await notification(
            c,
            { email: u.email, title, message, type: "promo" },
            "campaign-" + job.id + "-" + u.id,
          );
      });
      cursor = rows.at(-1).id;
    }
    return;
  }
  if (job.kind === "cart-reminder") {
    await tx(db, async (c) => {
      const cart = await record(c, "AbandonedCart", p.cart_id, true);
      if (cart.status !== "active") return;
      const purchased = await c.query(
        "SELECT 1 FROM checkouts c JOIN users u ON u.id=c.user_id WHERE u.email=lower($1) AND c.status='paid' AND c.created_at>=$2::timestamptz",
        [cart.user_email, cart.created_date || new Date(0).toISOString()],
      );
      if (purchased.rowCount) {
        cart.status = "completed";
        await put(c, "AbandonedCart", cart);
        return;
      }
      await notification(
        c,
        {
          email: cart.user_email,
          title: "Your cart is waiting",
          message: "Open your cart to finish your order.",
          type: "promo",
        },
        "cart-" + cart.id,
      );
      cart.status = "notified";
      await put(c, "AbandonedCart", cart);
    });
    return;
  }
  if (job.kind === "reconcile") {
    let cursor = "";
    while (true) {
      const { rows } = await db.query(
        "SELECT id,tx_ref,provider_transaction_id,created_at FROM checkouts WHERE status IN ('pending','expired') AND created_at>now()-interval '7 days' AND id>$1 ORDER BY id LIMIT 200",
        [cursor],
      );
      if (!rows.length) break;
      for (const row of rows) {
        const age = Date.now() - new Date(row.created_at).getTime();
        const period =
          age < 3600000 ? 300000 : age < 86400000 ? 3600000 : 86400000;
        await enqueue(
          db,
          row.provider_transaction_id ? "reconcile-charge" : "reconcile-reference",
          row.provider_transaction_id
            ? { charge_id: row.provider_transaction_id }
            : { reference: row.tx_ref },
          "reconcile:" + row.id + ":" + Math.floor(Date.now() / period),
        );
      }
      cursor = rows.at(-1).id;
    }
    return;
  }
  if (job.kind === "reconcile-charge") {
    await finalizePayment(db, p.charge_id, null, provider);
    return;
  }
  if (job.kind === "reconcile-reference") {
    const pending = await db.query(
      "SELECT provider_transaction_id FROM checkouts WHERE tx_ref=$1 AND status<>'paid'",
      [p.reference],
    );
    if (!pending.rowCount) return;
    if (pending.rows[0].provider_transaction_id) {
      await finalizePayment(
        db,
        pending.rows[0].provider_transaction_id,
        null,
        provider,
      );
      return;
    }
    const data = await provider.byReference(p.reference);
    await finalizePayment(db, String(data.id), null, provider);
    return;
  }
  fail(500, "Unknown job type");
}
export async function runOne(db, deps) {
  const job = await tx(db, async (c) => {
    const { rows } = await c.query(
      "SELECT * FROM jobs WHERE (state='pending' AND run_at<=now()) OR (state='running' AND locked_at<now()-interval '5 minutes') ORDER BY run_at,id FOR UPDATE SKIP LOCKED LIMIT 1",
    );
    if (!rows[0]) return null;
    const j = rows[0];
    await c.query(
      "UPDATE jobs SET state='running',attempts=attempts+1,locked_at=now() WHERE id=$1",
      [j.id],
    );
    return { ...j, attempts: j.attempts + 1 };
  });
  if (!job) return false;
  try {
    await processJob(db, job, deps);
    await db.query(
      "UPDATE jobs SET state='done',locked_at=NULL,last_error=NULL,payload=CASE WHEN kind='email' THEN '{}'::jsonb ELSE payload END WHERE id=$1",
      [job.id],
    );
  } catch (e) {
    const dead = job.attempts >= 8;
    await db.query(
      "UPDATE jobs SET state=$1,run_at=now()+($2::int*interval '1 second'),locked_at=NULL,last_error=$3 WHERE id=$4",
      [
        dead ? "dead" : "pending",
        Math.min(3600, 30 * 2 ** job.attempts),
        String(e.status || e.code || "job_failed"),
        job.id,
      ],
    );
  }
  return true;
}
export async function schedule(db, config = {}) {
  if (Number(config.PROMO_INTERVAL_MINUTES) > 0)
    await enqueue(
      db,
      "promo-campaign",
      {},
      "promo-tick:" +
        Math.floor(
          Date.now() / (Number(config.PROMO_INTERVAL_MINUTES) * 60000),
        ),
    );
  await enqueue(
    db,
    "reconcile",
    {},
    "reconcile-tick:" + Math.floor(Date.now() / 300000),
  );
  const { rows } = await db.query(
    "SELECT id FROM entity_records WHERE entity_type='AbandonedCart' AND payload->>'status'='active' AND created_at<now()-interval '15 minutes' AND (imported_at IS NULL OR updated_at>imported_at) ORDER BY created_at LIMIT 500",
  );
  for (const row of rows)
    await enqueue(
      db,
      "cart-reminder",
      { cart_id: row.id },
      "cart-reminder:" + row.id,
    );
  await db.query(
    "UPDATE checkouts SET status='expired' WHERE status='pending' AND expires_at<now()",
  );
  await db.query("DELETE FROM sessions WHERE expires_at<now()");
  await db.query(
    "DELETE FROM auth_tokens WHERE expires_at<now()-interval '1 day'",
  );
  await db.query(
    "DELETE FROM jobs WHERE state='done' AND created_at<now()-interval '30 days'",
  );
  await db.query(
    "DELETE FROM webhook_events WHERE created_at<now()-interval '30 days'",
  );
}
