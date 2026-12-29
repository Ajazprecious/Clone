import sharp from "sharp";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { database } from "./helpers.js";
import { createApp } from "../src/app.js";
import { passwordHash, passwordOK } from "../src/auth.js";
import { id, hash } from "../src/util.js";
import { put, validateEntity } from "../src/entities.js";
import {
  startCheckout,
  finalizePayment,
  assignRider,
  changeStatus,
  riderProgress,
} from "../src/commerce.js";
import { processJob, runOne } from "../src/jobs.js";
import { flutterwave, webhookValid } from "../src/providers.js";
const config = {
  CORS_ORIGINS: "http://localhost:5173",
  FRONTEND_URL: "http://localhost:5173",
  FLW_SECRET_KEY: "test-secret",
  FLUTTERWAVE_WEBHOOK_SECRET: "test-secret",
};
const input = {
  items: [{ item_id: "food-1", quantity: 2 }],
  drinks: [{ drink_id: "drink-1", quantity: 1 }],
  delivery_address: "10 Example Road",
  delivery_area: "Mabera",
  customer_phone: "08000000000",
};
test("menu item edits accept cleared promo date fields", () => {
  const updated = validateEntity("MenuItem", {
    restaurant_id: "restaurant-1",
    category_id: "category-1",
    name: "Updated dish name",
    price: 2500,
    promo_start_date: "",
    promo_end_date: "",
  });
  assert.equal(updated.name, "Updated dish name");
  assert.equal(updated.promo_start_date, "");
  assert.equal(updated.promo_end_date, "");
});

test("email verification bypass is restricted to explicit development mode", async () => {
  const db = await database();
  let server;
  async function start(config) {
    server = createApp({ db, config: { ...config, ...configBase } }).listen(
      0,
      "127.0.0.1",
    );
    await once(server, "listening");
    return "http://127.0.0.1:" + server.address().port;
  }
  async function post(url, route, body) {
    const response = await fetch(url + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const configBase = {
    CORS_ORIGINS: "http://localhost:5173",
    FRONTEND_URL: "http://localhost:5173",
  };
  try {
    let url = await start({
      NODE_ENV: "development",
      DEV_SKIP_EMAIL_VERIFICATION: "true",
    });
    const localCredentials = {
      email: "local-owner@example.test",
      password: "local-owner-test-password",
      full_name: "Local Owner",
    };
    assert.equal(
      (await post(url, "/api/auth/register", localCredentials)).status,
      202,
    );
    const localUser = await db.query(
      "SELECT verified FROM users WHERE email=$1",
      [localCredentials.email],
    );
    assert.equal(localUser.rows[0].verified, true);
    assert.equal(
      (
        await post(url, "/api/auth/login", {
          email: localCredentials.email,
          password: localCredentials.password,
        })
      ).status,
      200,
    );
    await new Promise((resolve) => server.close(resolve));

    url = await start({
      NODE_ENV: "production",
      DEV_SKIP_EMAIL_VERIFICATION: "true",
    });
    const productionCredentials = {
      email: "production-owner@example.test",
      password: "production-owner-test-password",
      full_name: "Production Owner",
    };
    assert.equal(
      (await post(url, "/api/auth/register", productionCredentials)).status,
      202,
    );
    assert.equal(
      (
        await post(url, "/api/auth/login", {
          email: productionCredentials.email,
          password: productionCredentials.password,
        })
      ).status,
      403,
    );
  } finally {
    if (server?.listening)
      await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});

test("PostgreSQL engine integration", async (t) => {
  const db = await database();
  let transaction;
  const hostedPayments = [];
  const provider = {
    createHostedPayment: async (body) => {
      hostedPayments.push(body);
      return "https://checkout.flutterwave.com/v3/hosted/pay/test-link";
    },
    verify: async () => transaction,
    byReference: async () => transaction,
  };
  const media = await mkdtemp(path.join(tmpdir(), "fooda-test-"));
  const server = createApp({
    db,
    config: { ...config, UPLOAD_DIR: media },
    provider,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  async function user(email, role = "customer") {
    const u = { id: id(), email, role, full_name: "Example", verified: true };
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES($1,$2,$3,$4,$5,true)",
      [
        u.id,
        email,
        await passwordHash("long-test-password"),
        u.full_name,
        role,
      ],
    );
    const token = hash(email).slice(0, 43);
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [hash(token), u.id],
    );
    return { ...u, token };
  }
  const customer = await user("customer@example.test"),
    other = await user("other@example.test"),
    owner = await user("owner@example.test", "restaurant"),
    rider = await user("rider@example.test", "rider"),
    admin = await user("admin@example.test", "admin");
  async function req(
    route,
    { method = "GET", user = customer, body, headers = {} } = {},
  ) {
    const r = await fetch(url + route, {
      method,
      headers: {
        ...(user ? { Authorization: "Bearer " + user.token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  }
  await put(db, "Restaurant", {
    id: "rest-1",
    name: "Test Kitchen",
    owner_email: owner.email,
    owner_name: "Owner",
    phone: "private",
    address: "Sokoto",
    city: "Sokoto",
    is_open: true,
    is_approved: true,
  });
  await put(db, "MenuCategory", {
    id: "cat-1",
    restaurant_id: "rest-1",
    name: "Meals",
    is_active: true,
  });
  await put(db, "MenuItem", {
    id: "food-1",
    restaurant_id: "rest-1",
    category_id: "cat-1",
    name: "Rice",
    price: 1200,
    is_available: true,
    extra_options: [
      { id: "egg-extra", name: "Extra egg", price: 100, is_available: true },
      {
        id: "unavailable-extra",
        name: "Unavailable extra",
        price: 250,
        is_available: false,
      },
    ],
  });
  await put(db, "Drink", {
    id: "drink-1",
    name: "Water",
    price: 500,
    is_available: true,
  });
  await put(db, "Rider", {
    id: "rider-1",
    full_name: "Rider",
    email: rider.email,
    phone: "08000000001",
    is_active: true,
    is_available: true,
    total_deliveries: 0,
  });
  try {
    await t.test(
      "checkout redirects directly to Flutterwave hosted checkout",
      async () => {
        const checkout = await startCheckout(
          db,
          customer,
          input,
          "hosted-flow-test-123",
        );
        const first = await req("/api/payments/initiate", {
          method: "POST",
          body: { checkout_id: checkout.id },
        });
        assert.equal(first.status, 200);
        assert.equal(
          first.body.redirect_url,
          "https://checkout.flutterwave.com/v3/hosted/pay/test-link",
        );
        assert.equal(
          (
            await req("/api/payments/initiate", {
              method: "POST",
              body: {
                checkout_id: checkout.id,
                payment_method: { type: "card" },
              },
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await req("/api/payments/initiate", {
              method: "POST",
              user: other,
              body: { checkout_id: checkout.id },
            })
          ).status,
          404,
        );
        assert.equal(
          hostedPayments.at(-1).payment_options,
          "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay",
        );
        assert.equal(hostedPayments.at(-1).tx_ref, checkout.tx_ref);
        assert.equal(hostedPayments.at(-1).amount, checkout.amount_minor / 100);
        const requestCount = hostedPayments.length;
        assert.equal(
          (
            await req("/api/payments/initiate", {
              method: "POST",
              body: { checkout_id: checkout.id },
            })
          ).body.redirect_url,
          first.body.redirect_url,
        );
        assert.equal(hostedPayments.length, requestCount);
        const saved = (
          await db.query(
            "SELECT response,customer_id FROM checkout_payment_attempts WHERE checkout_id=$1",
            [checkout.id],
          )
        ).rows[0];
        assert.equal(saved.response.redirect_url, first.body.redirect_url);
        assert.equal(saved.customer_id, null);
      },
    );
    await t.test(
      "existing uncertain attempts cannot create duplicate hosted links",
      async () => {
        const checkout = await startCheckout(
          db,
          customer,
          input,
          "hosted-uncertain-test",
        );
        await db.query(
          "INSERT INTO checkout_payment_attempts(checkout_id,method,response) VALUES($1,'bank_transfer',$2)",
          [checkout.id, { status: "initialization_unknown" }],
        );
        const requestCount = hostedPayments.length;
        assert.equal(
          (
            await req("/api/payments/initiate", {
              method: "POST",
              body: { checkout_id: checkout.id },
            })
          ).status,
          409,
        );
        assert.equal(hostedPayments.length, requestCount);
      },
    );
    await t.test(
      "public catalog excludes private contact and drafts",
      async () => {
        let r = await req("/api/public/restaurants", { user: null });
        assert.equal(r.status, 200);
        assert.equal(r.body[0].owner_email, undefined);
        assert.equal(r.body[0].phone, undefined);
        await put(db, "Restaurant", {
          id: "draft",
          name: "Hidden",
          is_approved: false,
        });
        r = await req("/api/entities/Restaurant", { user: null });
        assert.equal(r.body.length, 1);
      },
    );
    await t.test(
      "register, verify, login, reset, revoke sessions; no role escalation",
      async () => {
        const b = {
          email: "new@example.test",
          password: "twelve-plus-password",
          full_name: "New",
        };
        assert.equal(
          (
            await req("/api/auth/register", {
              user: null,
              method: "POST",
              body: { ...b, role: "admin" },
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await req("/api/auth/register", {
              user: null,
              method: "POST",
              body: b,
            })
          ).status,
          202,
        );
        const credentials = { email: b.email, password: b.password };
        assert.equal(
          (
            await req("/api/auth/login", {
              user: null,
              method: "POST",
              body: credentials,
            })
          ).status,
          403,
        );
        const latest = async () =>
          (
            await db.query(
              "SELECT payload FROM jobs WHERE kind='email' AND payload->>'to'='new@example.test' ORDER BY id DESC LIMIT 1",
            )
          ).rows[0].payload.text.split("#token=")[1];
        const token = await latest();
        assert.equal(
          (
            await req("/api/auth/verify-email", {
              user: null,
              method: "POST",
              body: { token },
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await req("/api/auth/verify-email", {
              user: null,
              method: "POST",
              body: { token },
            })
          ).status,
          400,
        );
        const login = await req("/api/auth/login", {
          user: null,
          method: "POST",
          body: credentials,
        });
        assert.equal(login.status, 200);
        await req("/api/auth/forgot-password", {
          user: null,
          method: "POST",
          body: { email: b.email },
        });
        assert.equal(
          (
            await req("/api/auth/reset-password", {
              user: null,
              method: "POST",
              body: {
                token: await latest(),
                password: "new-twelve-plus-password",
              },
            })
          ).status,
          200,
        );
        const r = await fetch(url + "/api/auth/me", {
          headers: { Authorization: "Bearer " + login.body.access_token },
        });
        assert.equal(r.status, 401);
      },
    );
    let checkout, foodOrder;
    await t.test(
      "server pricing, fee totals and checkout idempotency",
      async () => {
        assert.equal(
          (
            await req("/api/checkouts", {
              method: "POST",
              body: { ...input, total: 1 },
              headers: { "Idempotency-Key": "same-key-123" },
            })
          ).status,
          422,
        );
        const r = await req("/api/checkouts", {
          method: "POST",
          body: input,
          headers: { "Idempotency-Key": "same-key-123" },
        });
        assert.equal(r.status, 201);
        checkout = r.body;
        assert.equal(checkout.amount, 4000);
        assert.equal(
          (await startCheckout(db, customer, input, "same-key-123")).id,
          checkout.id,
        );
        await assert.rejects(
          startCheckout(
            db,
            customer,
            { ...input, notes: "changed" },
            "same-key-123",
          ),
          { status: 409 },
        );
        assert.equal(
          (await req("/api/checkouts/" + checkout.id, { user: other })).status,
          404,
        );
      },
    );
    await t.test(
      "dish extras are priced by the server and unavailable extras are rejected",
      async () => {
        const quote = await req("/api/checkout/quote", {
          method: "POST",
          body: {
            ...input,
            items: [
              {
                item_id: "food-1",
                quantity: 2,
                selected_extra_ids: ["egg-extra"],
              },
            ],
          },
        });
        assert.equal(quote.status, 200);
        assert.equal(quote.body.amount_minor, 420000);
        assert.equal(
          quote.body.parts[0].items[0].price,
          1300,
        );
        assert.equal(
          quote.body.parts[0].items[0].selected_extras[0].name,
          "Extra egg",
        );
        assert.equal(
          (
            await req("/api/checkout/quote", {
              method: "POST",
              body: {
                ...input,
                items: [
                  {
                    item_id: "food-1",
                    quantity: 1,
                    selected_extra_ids: ["not-an-extra"],
                  },
                ],
              },
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await req("/api/checkout/quote", {
              method: "POST",
              body: {
                ...input,
                items: [
                  {
                    item_id: "food-1",
                    quantity: 1,
                    selected_extra_ids: ["unavailable-extra"],
                  },
                ],
              },
            })
          ).status,
          422,
        );
        assert.equal(
          (
            await req("/api/checkout/quote", {
              method: "POST",
              body: {
                ...input,
                items: [
                  {
                    item_id: "food-1",
                    quantity: 1,
                    selected_extra_ids: ["egg-extra", "egg-extra"],
                  },
                ],
              },
            })
          ).status,
          422,
        );
        const updateExtras = await req("/api/entities/MenuItem/food-1", {
          method: "PATCH",
          user: owner,
          body: {
            extra_options: [
              {
                id: "cheese-extra",
                name: "Cheese",
                price: 75,
                is_available: true,
              },
            ],
          },
        });
        assert.equal(updateExtras.status, 200);
        assert.equal(updateExtras.body.extra_options[0].name, "Cheese");
        const duplicateExtras = await req("/api/entities/MenuItem/food-1", {
          method: "PATCH",
          user: owner,
          body: {
            extra_options: [
              { id: "same", name: "One", price: 50 },
              { id: "same", name: "Two", price: 50 },
            ],
          },
        });
        assert.equal(duplicateExtras.status, 422);
      },
    );
    await t.test(
      "reject amount, currency, email and ownership mismatches",
      async () => {
        transaction = {
          id: 123,
          status: "successful",
          tx_ref: checkout.tx_ref,
          amount: 1,
          currency: "NGN",
          customer: { email: customer.email },
        };
        await assert.rejects(finalizePayment(db, 123, customer, provider), {
          status: 409,
        });
        transaction.amount = 4000;
        transaction.currency = "USD";
        await assert.rejects(finalizePayment(db, 123, customer, provider), {
          status: 409,
        });
        transaction.currency = "NGN";
        transaction.customer.email = other.email;
        await assert.rejects(finalizePayment(db, 123, customer, provider), {
          status: 409,
        });
        transaction.customer.email = customer.email;
        await assert.rejects(finalizePayment(db, 123, other, provider), {
          status: 403,
        });
        assert.equal((await db.query("SELECT * FROM payments")).rowCount, 0);
      },
    );
    await t.test(
      "atomic payment creates food and drink orders exactly once",
      async () => {
        const r = await finalizePayment(db, 123, customer, provider);
        assert.equal(r.orders.length, 2);
        assert.equal(
          r.orders.reduce((n, o) => n + o.total, 0),
          4000,
        );
        foodOrder = r.orders.find((o) => o.items);
        await finalizePayment(db, 123, customer, provider);
        assert.equal((await db.query("SELECT * FROM orders")).rowCount, 2);
        assert.equal((await db.query("SELECT * FROM payments")).rowCount, 1);
      },
    );
    await t.test("order workflow and identity cannot be bypassed", async () => {
      for (const u of [customer, admin])
        assert.equal(
          (
            await req("/api/entities/Order", {
              method: "POST",
              body: {},
              user: u,
            })
          ).status,
          403,
        );
      assert.equal(
        (await req("/api/orders/" + foodOrder.id, { user: other })).status,
        403,
      );
      assert.equal(
        (
          await req("/api/orders/" + foodOrder.id + "/status", {
            user: other,
            method: "POST",
            body: { status: "accepted" },
          })
        ).status,
        403,
      );
      assert.equal((await req("/api/admin/users")).status, 403);
    });
    await t.test(
      "restaurant acceptance, rider assignment, delivery progression and replay",
      async () => {
        await changeStatus(db, owner, foodOrder.id, "accepted");
        const a = await assignRider(db, foodOrder.id, owner);
        assert.equal(a.success, true);
        assert.equal(a.rider.id, "rider-1");
        assert.equal(
          (await assignRider(db, foodOrder.id, owner)).success,
          true,
        );
        await assert.rejects(
          riderProgress(db, rider, foodOrder.id, "delivered"),
          { status: 409 },
        );
        await assert.rejects(
          riderProgress(db, other, foodOrder.id, "picked_up"),
          { status: 403 },
        );
        for (const s of ["picked_up", "on_the_way", "delivered", "delivered"])
          await riderProgress(db, rider, foodOrder.id, s);
        assert.equal(
          (
            await db.query(
              "SELECT payload FROM entity_records WHERE id='rider-1'",
            )
          ).rows[0].payload.total_deliveries,
          1,
        );
      },
    );
    await t.test("promo reservations enforce maximum usage", async () => {
      await put(db, "PromoCode", {
        id: "promo-1",
        code: "SAVE",
        discount_type: "fixed",
        discount_value: 100,
        is_active: true,
        max_usage: 1,
        current_usage: 0,
      });
      assert.equal(
        (
          await startCheckout(
            db,
            customer,
            { ...input, promo_code: "SAVE" },
            "promo-key-1",
          )
        ).amount,
        3900,
      );
      await assert.rejects(
        startCheckout(
          db,
          other,
          { ...input, promo_code: "SAVE" },
          "promo-key-2",
        ),
        { status: 409 },
      );
    });
    await t.test("promo visibility controls public listing and redemption", async () => {
      await put(db, "PromoCode", {
        id: "promo-visible",
        code: "PUBLIC",
        discount_type: "fixed",
        discount_value: 100,
        is_active: true,
        is_visible: true,
      });
      await put(db, "PromoCode", {
        id: "promo-hidden",
        code: "HIDDEN",
        discount_type: "fixed",
        discount_value: 100,
        is_active: true,
        is_visible: false,
      });
      await put(db, "PromoCode", {
        id: "promo-legacy",
        code: "LEGACY",
        discount_type: "fixed",
        discount_value: 100,
        is_active: true,
      });
      await db.query(
        "UPDATE entity_records SET payload=payload-'is_visible' WHERE id='promo-legacy'",
      );
      await put(db, "PromoCode", {
        id: "promo-personal",
        code: "PERSONAL",
        discount_type: "fixed",
        discount_value: 100,
        is_active: true,
        is_visible: false,
        is_personalised: true,
        assigned_user_email: customer.email,
      });

      const promotions = await req("/api/public/promotions", { user: null });
      assert.equal(promotions.status, 200);
      const publicCodes = promotions.body.map((promo) => promo.code);
      assert.ok(publicCodes.includes("PUBLIC"));
      assert.ok(publicCodes.includes("LEGACY"));
      assert.ok(!publicCodes.includes("HIDDEN"));
      assert.ok(!publicCodes.includes("PERSONAL"));

      assert.equal(
        (
          await startCheckout(
            db,
            customer,
            { ...input, promo_code: "HIDDEN" },
            "hidden-promo-key",
          )
        ).amount,
        3900,
      );
      assert.equal(
        (
          await startCheckout(
            db,
            customer,
            { ...input, promo_code: "PERSONAL" },
            "personal-promo-key",
          )
        ).amount,
        3900,
      );
      await assert.rejects(
        startCheckout(
          db,
          other,
          { ...input, promo_code: "PERSONAL" },
          "other-personal-promo",
        ),
        { status: 422 },
      );
    });
    await t.test(
      "scoped records prevent cross-account reads and writes",
      async () => {
        const r = await req("/api/entities/SavedAddress", {
          method: "POST",
          body: { user_email: customer.email, address: "Private address" },
        });
        assert.equal(r.status, 201);
        assert.equal(
          (await req("/api/entities/SavedAddress", { user: other })).body
            .length,
          0,
        );
        assert.equal(
          (
            await req("/api/entities/SavedAddress/" + r.body.id, {
              method: "PATCH",
              user: other,
              body: { address: "stolen" },
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await req("/api/entities/Restaurant/rest-1", {
              method: "PATCH",
              body: { is_approved: true },
              user: owner,
            })
          ).status,
          403,
        );
      },
    );
    await t.test(
      "webhook validates the v3 secret hash and deduplicates events",
      async () => {
        const body = { event: "charge.completed", data: { id: 123 } };
        assert.equal(
          (
            await req("/api/webhooks/flutterwave", {
              user: null,
              method: "POST",
              body,
            })
          ).status,
          401,
        );
        for (let i = 0; i < 2; i++)
          assert.equal(
            (
              await req("/api/webhooks/flutterwave", {
                user: null,
                method: "POST",
                body,
                headers: { "verif-hash": "test-secret" },
              })
            ).status,
            200,
          );
        assert.equal(
          (await db.query("SELECT * FROM webhook_events")).rowCount,
          1,
        );
        assert.equal(
          (await db.query("SELECT * FROM jobs WHERE kind='verify-payment'"))
            .rowCount,
          1,
        );
      },
    );
    await t.test(
      "notification jobs deduplicate and email failures retry",
      async () => {
        const j = {
          id: 9999,
          kind: "notification",
          payload: {
            email: customer.email,
            title: "Hello",
            message: "Example",
          },
        };
        await processJob(db, j, { provider });
        await processJob(db, j, { provider });
        assert.equal(
          (
            await db.query(
              "SELECT * FROM entity_records WHERE id='notification-job-9999'",
            )
          ).rowCount,
          1,
        );
        await db.query("UPDATE jobs SET state='done'");
        await db.query("INSERT INTO jobs(kind,payload) VALUES('email','{}')");
        await runOne(db, {
          provider,
          sendMail: async () => {
            throw Error("SMTP unavailable");
          },
        });
        assert.equal(
          (
            await db.query(
              "SELECT state,attempts FROM jobs WHERE state='pending'",
            )
          ).rows[0].attempts,
          1,
        );
      },
    );
    await t.test(
      "legacy drink orders without delivery metadata can be fulfilled",
      async () => {
        await db.query(
          "INSERT INTO orders(id,entity_type,customer_email,status,payment_status,total_minor,payload) VALUES('legacy-drink','DrinkOrder',$1,'pending','paid',50000,$2)",
          [
            customer.email,
            {
              id: "legacy-drink",
              customer_email: customer.email,
              total: 500,
              status: "pending",
              payment_status: "paid",
              drinks: [],
            },
          ],
        );
        await changeStatus(db, admin, "legacy-drink", "accepted");
        const result = await changeStatus(
          db,
          admin,
          "legacy-drink",
          "delivered",
        );
        assert.equal(result.status, "delivered");
        assert.equal(result.delivery_status, "delivered");
      },
    );
    await t.test(
      "uploaded image bytes are sanitized and served across storefront origins",
      async () => {
        const png = await sharp({
          create: { width: 2, height: 2, channels: 3, background: "#ffffff" },
        })
          .png()
          .toBuffer();
        const form = new FormData();
        form.append("file", new Blob([png], { type: "image/png" }), "test.png");
        const response = await fetch(url + "/api/uploads", {
          method: "POST",
          headers: { Authorization: "Bearer " + customer.token },
          body: form,
        });
        assert.equal(response.status, 201);
        const image = await response.json();
        const file = await fetch(url + image.file_url);
        assert.equal(file.status, 200);
        assert.equal(file.headers.get("content-type"), "image/webp");
        assert.equal(
          file.headers.get("cross-origin-resource-policy"),
          "cross-origin",
        );
        const invalid = new FormData();
        invalid.append("file", new Blob(["not an image"]), "file.html");
        const bad = await fetch(url + "/api/uploads", {
          method: "POST",
          headers: { Authorization: "Bearer " + customer.token },
          body: invalid,
        });
        assert.equal(bad.status, 422);
      },
    );
    await t.test("password and webhook signature helpers", async () => {
      const p = await passwordHash("test-password");
      assert.ok(await passwordOK("test-password", p));
      assert.equal(await passwordOK("wrong", p), false);
      assert.equal(webhookValid(config, { "verif-hash": "test-secret" }), true);
      assert.equal(
        webhookValid(config, { "flutterwave-signature": "test-secret" }),
        false,
      );
    });
  } finally {
    await new Promise((r) => server.close(r));
    await db.end();
    await rm(media, { recursive: true, force: true });
  }
});
