import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { flutterwave, webhookValid } from "../src/providers.js";
import { database } from "./helpers.js";
import { finalizePayment } from "../src/commerce.js";
import { createApp } from "../src/app.js";
import { hash } from "../src/util.js";

test("v3 hosted checkout creates payment links and verifies by ID/reference", async () => {
  const calls = [];
  const provider = flutterwave(
    { FLW_SECRET_KEY: "test-secret" },
    {
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith("/payments"))
          return new Response(
            JSON.stringify({
              status: "success",
              data: {
                link: "https://checkout.flutterwave.com/v3/hosted/pay/test-link",
              },
            }),
          );
        return new Response(
          JSON.stringify({
            status: "success",
            data: {
              id: 123,
              status: "successful",
              tx_ref: "fooda-checkout",
              amount: 4300,
              currency: "NGN",
              customer: { email: "buyer@example.test" },
              payment_type: "bank_transfer",
            },
          }),
        );
      },
    },
  );
  const link = await provider.createHostedPayment({
    tx_ref: "fooda-checkout",
    amount: 4300,
    currency: "NGN",
    payment_options: "banktransfer",
  });
  assert.equal(
    link,
    "https://checkout.flutterwave.com/v3/hosted/pay/test-link",
  );
  assert.equal(
    await provider.verify(123).then((payment) => payment.status),
    "successful",
  );
  assert.equal((await provider.byReference("fooda-checkout")).id, "123");
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({ url }) => url.startsWith("https://api.flutterwave.com/v3/")));
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-secret");
  assert.equal(JSON.parse(calls[0].options.body).payment_options, "banktransfer");
  assert.ok(calls[1].url.endsWith("/transactions/123/verify"));
  assert.ok(
    calls[2].url.endsWith(
      "/transactions/verify_by_reference?tx_ref=fooda-checkout",
    ),
  );
  await assert.rejects(provider.verify("chg_test"), (error) => error.status === 422);
});

test("reference verification reports a missing transaction as pending", async () => {
  const provider = flutterwave(
    { FLW_SECRET_KEY: "test-secret" },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: "error",
            message: "No transaction was found for this reference",
            data: null,
          }),
        ),
    },
  );
  await assert.rejects(
    provider.byReference("fooda-checkout"),
    (error) => error.status === 409,
  );
});

test("v3 webhooks require the configured verif-hash", () => {
  const secret = "test-webhook-hash";
  assert.equal(
    webhookValid(
      { FLUTTERWAVE_WEBHOOK_SECRET: secret },
      { "verif-hash": secret },
    ),
    true,
  );
  assert.equal(
    webhookValid(
      { FLUTTERWAVE_WEBHOOK_SECRET: secret },
      { "flutterwave-signature": secret },
    ),
    false,
  );
});

test("hosted bank-transfer payments are matched by checkout reference and exact amount", async () => {
  const db = await database();
  try {
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES('buyer','buyer@example.test','unused','Buyer','customer',true)",
    );
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot) VALUES('checkout','buyer','key','hash','original-ref',430000,$1)",
      [{ parts: [] }],
    );
    let amount = 4200;
    const provider = {
      verify: async (id) => ({
        id,
        status: "successful",
        customer: { email: "buyer@example.test" },
        amount,
        currency: "NGN",
        tx_ref: "original-ref",
      }),
    };
    await assert.rejects(
      finalizePayment(db, 123, null, provider),
      (error) => error.status === 409,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM payments")).rows[0].n,
      0,
    );
    amount = 4300;
    assert.equal(
      (await finalizePayment(db, 123, null, provider)).success,
      true,
    );
    assert.equal(
      (await finalizePayment(db, 123, null, provider)).success,
      true,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM payments")).rows[0].n,
      1,
    );
  } finally {
    await db.end();
  }
});

test("hosted payment return confirms a checkout without a browser login", async () => {
  const db = await database();
  const checkoutId = "1b7e5d04-32f9-4c49-8a8d-43e9fe423761";
  const txRef = "fooda-public-return-test";
  let paymentStatus = "successful";
  const payment = {
    id: "123456",
    status: paymentStatus,
    tx_ref: txRef,
    amount: 4300,
    currency: "NGN",
    customer: { email: "buyer@example.test" },
    payment_type: "card",
  };
  const provider = {
    byReference: async (reference) => {
      assert.equal(reference, txRef);
      return { ...payment, status: paymentStatus };
    },
    verify: async (id) => ({ ...payment, id, status: paymentStatus }),
  };
  const server = createApp({
    db,
    config: { CORS_ORIGINS: "http://localhost:5173" },
    provider,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES('return-customer','buyer@example.test','unused','Buyer','customer',true)",
    );
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot) VALUES($1,'return-customer','return-key','return-hash',$2,430000,$3)",
      [
        checkoutId,
        txRef,
        {
          parts: [],
          customer_name: "Buyer",
          customer_phone: "08000000000",
          delivery_address: "10 Example Road",
          notes: "",
        },
      ],
    );

    const url = "http://127.0.0.1:" + server.address().port;
    const response = await fetch(url + "/api/payments/return", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checkout_id: checkoutId }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, status: "paid" });
    assert.equal(
      (await db.query("SELECT status FROM checkouts WHERE id=$1", [checkoutId]))
        .rows[0].status,
      "paid",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});

test("transaction verification returns pending until Flutterwave confirms payment", async () => {
  const db = await database();
  const user = {
    id: "pending-customer",
    email: "pending@example.test",
  };
  const token = hash(user.email).slice(0, 43);
  const txRef = "pending-inline-ref";
  const provider = {
    verify: async (id) => ({
      id,
      status: "pending",
      tx_ref: txRef,
      amount: 4300,
      currency: "NGN",
      customer: { email: user.email },
    }),
  };
  const server = createApp({
    db,
    config: { CORS_ORIGINS: "http://localhost:5173" },
    provider,
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES($1,$2,'unused','Buyer','customer',true)",
      [user.id, user.email],
    );
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [hash(token), user.id],
    );
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot) VALUES('pending-checkout',$1,'pending-key','pending-hash',$2,430000,$3)",
      [user.id, txRef, { parts: [] }],
    );

    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/payments/verify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ transaction_id: 12345 }),
      },
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: false,
      status: "pending",
    });
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM payments")).rows[0].n,
      0,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM orders")).rows[0].n,
      0,
    );
    assert.equal(
      (
        await db.query("SELECT status FROM checkouts WHERE id='pending-checkout'")
      ).rows[0].status,
      "pending",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});

test("inline checkout uses server payment data and locks the checkout to one flow", async () => {
  const db = await database();
  const checkoutId = "inline-checkout";
  const user = {
    id: "inline-customer",
    email: "buyer@example.test",
    full_name: "Buyer",
  };
  const server = createApp({
    db,
    config: {
      CORS_ORIGINS: "http://localhost:5173",
      FLW_PUBLIC_KEY: "FLWPUBK_TEST-public",
      FLW_SECRET_KEY: "FLWSECK_TEST-secret",
    },
    provider: {},
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES($1,$2,'unused','Buyer','customer',true)",
      [user.id, user.email],
    );
    const token = hash(user.email).slice(0, 43);
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [hash(token), user.id],
    );
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot) VALUES($1,$2,'inline-key','inline-hash','inline-ref',430000,$3)",
      [
        checkoutId,
        user.id,
        {
          parts: [],
          customer_name: "Buyer",
          customer_phone: "08000000000",
          delivery_address: "10 Example Road",
          notes: "",
        },
      ],
    );

    const url = "http://127.0.0.1:" + server.address().port;
    const request = (route, token) =>
      fetch(url + route, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ checkout_id: checkoutId }),
      });

    assert.equal((await request("/api/payments/inline")).status, 401);
    const first = await request("/api/payments/inline", token);
    assert.equal(first.status, 200);
    const payment = await first.json();
    assert.deepEqual(payment, {
      status: "ready",
      public_key: "FLWPUBK_TEST-public",
      tx_ref: "inline-ref",
      amount: 4300,
      currency: "NGN",
      payment_options:
        "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay",
      customer: {
        email: user.email,
        name: "Buyer",
        phone_number: "08000000000",
      },
      customizations: {
        title: "FoodaNaija",
        description: "Payment for FoodaNaija order",
      },
    });

    const retry = await request("/api/payments/inline", token);
    assert.equal(retry.status, 409);
    const hosted = await request("/api/payments/initiate", token);
    assert.equal(hosted.status, 409);
    assert.equal(
      (await db.query(
        "SELECT method FROM checkout_payment_attempts WHERE checkout_id=$1",
        [checkoutId],
      )).rows[0].method,
      "inline",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});
