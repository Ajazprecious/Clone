import { z } from "zod";
import { tx } from "./db.js";
import { fail } from "./util.js";
import { finalizePayment } from "./commerce.js";

const checkoutId = z.string().min(1).max(200);
export function registerPaymentSteps(app, { db, config, provider, auth }) {
  async function owned(c, id, user, lock = false) {
    const { rows } = await c.query(
      "SELECT * FROM checkouts WHERE id=$1 AND user_id=$2" +
        (lock ? " FOR UPDATE" : ""),
      [id, user.id],
    );
    if (!rows[0]) fail(404, "Checkout not found");
    return rows[0];
  }

  app.post("/api/payments/inline", auth, async (req, res) => {
    const b = z.object({ checkout_id: checkoutId }).strict().parse(req.body);
    if (!config.FLW_PUBLIC_KEY?.trim())
      fail(503, "Configure the Flutterwave public key");
    if (!config.FLW_SECRET_KEY?.trim())
      fail(503, "Configure the Flutterwave v3 secret key");

    const payment = await tx(db, async (c) => {
      const current = await owned(c, b.checkout_id, req.user, true);
      if (current.status === "paid") return { status: "paid" };
      if (
        current.status !== "pending" ||
        new Date(current.expires_at) <= new Date()
      )
        fail(409, "Checkout expired. Return to checkout.");

      const prior = (
        await c.query(
          "SELECT method FROM checkout_payment_attempts WHERE checkout_id=$1",
          [current.id],
        )
      ).rows[0];
      if (prior) {
        if (prior.method !== "inline")
          fail(409, "A hosted payment already exists for this checkout.");
        fail(
          409,
          "An in-app payment attempt already exists. Check its status instead of opening another payment window.",
        );
      }
      await c.query(
        "INSERT INTO checkout_payment_attempts(checkout_id,method,response) VALUES($1,'inline',$2)",
        [current.id, { status: "pending" }],
      );

      return {
        status: "ready",
        public_key: config.FLW_PUBLIC_KEY.trim(),
        tx_ref: current.tx_ref,
        amount: Number(current.amount_minor) / 100,
        currency: current.currency,
        payment_options:
          "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay",
        customer: {
          email: req.user.email,
          name: String(
            current.snapshot.customer_name || req.user.full_name,
          ).trim(),
          phone_number: current.snapshot.customer_phone,
        },
        customizations: {
          title: "FoodaNaija",
          description: "Payment for FoodaNaija order",
        },
      };
    });

    res.set("Cache-Control", "no-store").json(payment);
  });

  app.post("/api/payments/initiate", auth, async (req, res) => {
    const b = z.object({ checkout_id: checkoutId }).strict().parse(req.body);
    let checkout = await tx(db, async (c) => {
      const current = await owned(c, b.checkout_id, req.user, true);
      if (current.status === "paid")
        return {
          checkout: current,
          redirect_url:
            "/OrderConfirmation?checkout_id=" + encodeURIComponent(current.id),
        };
      if (
        current.status !== "pending" ||
        new Date(current.expires_at) <= new Date()
      )
        fail(409, "Checkout expired. Return to checkout.");
      const prior = (
        await c.query(
          "SELECT method,response FROM checkout_payment_attempts WHERE checkout_id=$1",
          [current.id],
        )
      ).rows[0];
      if (prior) {
        if (prior.response.redirect_url)
          return {
            checkout: current,
            redirect_url: prior.response.redirect_url,
          };
        if (prior.method === "inline")
          fail(
            409,
            "An in-app payment attempt already exists. Continue with in-app payment or check its status.",
          );
        return { checkout: current, retry_unknown: true };
      }

      if (!config.FLW_SECRET_KEY?.trim())
        fail(503, "Configure the Flutterwave v3 secret key");
      const frontendUrl = String(
        config.FRONTEND_URL || config.PUBLIC_URL || "",
      ).replace(/\/$/, "");
      if (
        !frontendUrl ||
        (config.NODE_ENV === "production" &&
          !frontendUrl.startsWith("https://"))
      )
        fail(
          503,
          "Configure a public HTTPS FRONTEND_URL for Flutterwave checkout",
        );

      await c.query(
        "INSERT INTO checkout_payment_attempts(checkout_id,method,response) VALUES($1,'hosted_checkout',$2)",
        [current.id, { status: "initializing" }],
      );
      return { checkout: current };
    });

    if (checkout.retry_unknown) {
      const current = checkout.checkout;
      let transaction;
      try {
        transaction = await provider.byReference(current.tx_ref);
      } catch (error) {
        if (error.status !== 409) throw error;
      }
      if (transaction?.status === "successful") {
        await finalizePayment(db, transaction.id, req.user, provider);
        return res
          .set("Cache-Control", "no-store")
          .json({
            redirect_url:
              "/OrderConfirmation?checkout_id=" +
              encodeURIComponent(current.id),
          });
      }
      if (transaction?.status === "pending")
        fail(
          409,
          "The previous Flutterwave payment is pending. Wait for confirmation before retrying.",
        );
      await db.query(
        "DELETE FROM checkout_payment_attempts WHERE checkout_id=$1",
        [current.id],
      );
      await db.query(
        "INSERT INTO checkout_payment_attempts(checkout_id,method,response) VALUES($1,'hosted_checkout',$2)",
        [current.id, { status: "initializing" }],
      );
      checkout = { checkout: current };
    }

    if (checkout.redirect_url)
      return res
        .set("Cache-Control", "no-store")
        .json({ redirect_url: checkout.redirect_url });

    try {
      const current = checkout.checkout;
      const customerName = String(
        current.snapshot.customer_name || req.user.full_name,
      ).trim();
      const redirectUrl =
        String(config.FRONTEND_URL || config.PUBLIC_URL || "").replace(
          /\/$/,
          "",
        ) +
        "/OrderConfirmation?checkout_id=" +
        encodeURIComponent(current.id);
      const link = await provider.createHostedPayment({
        tx_ref: current.tx_ref,
        amount: Number(current.amount_minor) / 100,
        currency: current.currency,
        redirect_url: redirectUrl,
        customer: {
          email: req.user.email,
          name: customerName,
          phonenumber: current.snapshot.customer_phone,
        },
        payment_options:
          "card, ussd, banktransfer, account, internetbanking, nqr, enaira, opay",
        session_duration: Math.max(
          1,
          Math.min(
            1440,
            Math.ceil(
              (new Date(current.expires_at).getTime() - Date.now()) / 60000,
            ),
          ),
        ),
        customizations: {
          title: "FoodaNaija",
          description: "Payment for FoodaNaija order",
        },
      });
      await db.query(
        "UPDATE checkout_payment_attempts SET response=$1 WHERE checkout_id=$2",
        [{ status: "pending", redirect_url: link }, current.id],
      );
      res.set("Cache-Control", "no-store").json({ redirect_url: link });
    } catch (error) {
      await db.query(
        "UPDATE checkout_payment_attempts SET response=$1 WHERE checkout_id=$2",
        [{ status: "initialization_unknown" }, checkout.checkout.id],
      );
      throw error;
    }
  });
}
