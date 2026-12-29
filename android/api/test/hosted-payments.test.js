import test from "node:test";
import assert from "node:assert/strict";
import { flutterwave, webhookValid } from "../src/providers.js";
import { database } from "./helpers.js";
import { finalizePayment } from "../src/commerce.js";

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
