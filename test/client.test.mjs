import { test } from "node:test";
import assert from "node:assert/strict";
import { createFoodaClient } from "../web/src/api/http.js";
import { database } from "../api/test/helpers.js";
import { createApp } from "../api/src/app.js";
import { passwordHash } from "../api/src/auth.js";
import { put } from "../api/src/entities.js";
import { once } from "node:events";
import { isRestaurantOpen } from "../web/src/utils/restaurantHours.js";

test("restaurant availability follows the manually controlled status", () => {
  assert.equal(
    isRestaurantOpen({
      is_open: true,
      opening_time: "23:00",
      closing_time: "01:00",
    }),
    true,
  );
  assert.equal(
    isRestaurantOpen({
      is_open: false,
      opening_time: "00:00",
      closing_time: "23:59",
    }),
    false,
  );
});

test("frontend HTTP module communicates with actual backend auth, catalog and workflow routes", async () => {
  const db = await database();
  const hash = await passwordHash("Test-password-123456");
  for (const [id, role] of [
    ["customer", "customer"],
    ["owner", "restaurant"],
    ["admin", "admin"],
    ["rider", "rider"],
  ])
    await db.query(
      "INSERT INTO users(id,email,password_hash,role,verified,full_name) VALUES($1,$2,$3,$4,true,$1)",
      [id, id + "@example.test", hash, role],
    );
  await put(db, "Restaurant", {
    id: "r",
    name: "Kitchen",
    owner_email: "owner@example.test",
    owner_name: "Owner",
    address: "Test Road",
    city: "Sokoto",
    is_open: true,
    is_approved: true,
  });
  await put(db, "MenuCategory", {
    id: "c",
    restaurant_id: "r",
    name: "Food",
    is_active: true,
  });
  await put(db, "MenuItem", {
    id: "m",
    name: "Rice",
    restaurant_id: "r",
    category_id: "c",
    price: 1200,
    is_available: true,
  });
  await put(db, "Rider", {
    id: "rider-profile",
    email: "rider@example.test",
    full_name: "Rider",
    is_active: true,
    is_available: true,
  });
  let transaction;
  const appConfig = {
    FLW_SECRET_KEY: "test-secret",
    FRONTEND_URL: "http://localhost:5173",
    SUPER_ADMIN_EMAIL: "admin@example.test",
  };
  let hostedRequest;
  const provider = {
    verify: async () => transaction,
    createHostedPayment: async (body) => {
      hostedRequest = body;
      return "https://checkout.flutterwave.com/v3/hosted/pay/test-link";
    },
  };
  const server = createApp({
    db,
    config: appConfig,
    provider,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  let token;
  const api = createFoodaClient(
    "http://127.0.0.1:" + server.address().port,
    () => token,
  );
  try {
    let login = await api.auth.login(
      "customer@example.test",
      "Test-password-123456",
    );
    token = login.access_token;
    assert.equal((await api.auth.me()).role, "customer");
    assert.equal((await api.entity("MenuItem").list()).length, 1);
    const checkout = await api.checkout.create(
      {
        items: [{ item_id: "m", quantity: 2 }],
        delivery_address: "Test address",
        delivery_area: "Mabera",
        customer_phone: "08000000000",
      },
      "client-test-key",
    );
    assert.equal(checkout.amount, 3500);
    login = await api.auth.login("admin@example.test", "Test-password-123456");
    token = login.access_token;
    assert.equal(
      (await api.entity("Restaurant").update("r", { is_open: false })).is_open,
      false,
    );
    login = await api.auth.login(
      "customer@example.test",
      "Test-password-123456",
    );
    token = login.access_token;
    await assert.rejects(
      api.checkout.create(
        {
          items: [{ item_id: "m", quantity: 2 }],
          delivery_address: "Test address",
          delivery_area: "Mabera",
          customer_phone: "08000000000",
        },
        "closed-restaurant-test-key",
      ),
      { status: 409 },
    );
    login = await api.auth.login("admin@example.test", "Test-password-123456");
    token = login.access_token;
    assert.equal(
      (await api.entity("Restaurant").update("r", { is_open: true })).is_open,
      true,
    );
    login = await api.auth.login(
      "customer@example.test",
      "Test-password-123456",
    );
    token = login.access_token;
    transaction = {
      id: 101,
      tx_ref: checkout.tx_ref,
      status: "successful",
      currency: "NGN",
      amount: 3500,
      customer: { email: "customer@example.test" },
    };
    const paid = await api.payments.verify(101);
    const order = paid.orders[0];
    assert.equal(order.total, 3500);
    const hostedCheckout = await api.checkout.create(
      {
        items: [{ item_id: "m", quantity: 2 }],
        delivery_address: "Test address",
        delivery_area: "Mabera",
        customer_phone: "08000000000",
      },
      "hosted-client-test-key",
    );
    const hostedPayment = await api.payments.initiate(hostedCheckout.id);
    assert.equal(
      hostedPayment.redirect_url,
      "https://checkout.flutterwave.com/v3/hosted/pay/test-link",
    );
    assert.equal(hostedRequest.tx_ref, hostedCheckout.tx_ref);
    assert.equal(hostedRequest.amount, hostedCheckout.amount);
    assert.equal(
      hostedRequest.payment_options,
      "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay",
    );
    assert.equal(hostedRequest.customer.email, "customer@example.test");
    const filtered = await api.request("/api/orders?type=DrinkOrder&q=%7B%7D");
    assert.equal(filtered.length, 0);
    assert.equal(
      (
        await api.request(
          "/api/orders?type=Order&q=" +
            encodeURIComponent(JSON.stringify({ status: "delivered" })),
        )
      ).length,
      0,
    );
    login = await api.auth.login("owner@example.test", "Test-password-123456");
    token = login.access_token;
    await api.orders.status(order.id, "accepted");
    login = await api.auth.login("rider@example.test", "Test-password-123456");
    token = login.access_token;
    const available = await api.request("/api/rider/available-orders");
    assert.equal(available.length, 1);
    assert.equal(available[0].customer_email, undefined);
    await api.request("/api/rider/orders/" + order.id + "/claim", {
      method: "POST",
      body: {},
    });
    await api.orders.delivery(order.id, "picked_up");
    await api.orders.delivery(order.id, "on_the_way");
    await api.orders.delivery(order.id, "delivered");
    assert.equal((await api.orders.get(order.id)).status, "delivered");
    login = await api.auth.login("admin@example.test", "Test-password-123456");
    token = login.access_token;
    const users = await api.entity("User").list({ limit: 1, offset: 1 });
    assert.equal(users.length, 1);
    assert.ok(users[0].created_date);
    const draft = await api.request("/api/admin/promo-banner-draft", {
      method: "POST",
      body: { description: "Great meals for everyone" },
    });
    assert.ok(draft.title);
    await api.auth.logout();
    await assert.rejects(api.auth.me(), { status: 401 });
  } finally {
    await new Promise((r) => server.close(r));
    await db.end();
  }
});
