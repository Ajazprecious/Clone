import { equal, fail } from "./util.js";

const base = "https://api.flutterwave.com/v3";

export function flutterwave(config, { fetchImpl = fetch } = {}) {
  async function request(path, { method = "GET", body, includeEnvelope = false } = {}) {
    const secret = config.FLW_SECRET_KEY?.trim();
    if (!secret) fail(503, "Configure the Flutterwave v3 secret key");
    const response = await fetchImpl(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json().catch(() => ({}));
    if (
      path.startsWith("/transactions/verify_by_reference") &&
      (!response.ok || result.status !== "success") &&
      /no transaction|not found|not yet/i.test(result.message || "")
    )
      fail(409, "Payment has not completed yet");
    if (!response.ok || result.status !== "success") {
      const providerMessage =
        typeof result.message === "string" ? result.message.trim().slice(0, 180) : "";
      fail(
        502,
        "Flutterwave request failed (" +
          response.status +
          "). " +
          (providerMessage || "Check the v3 secret key and payment settings."),
      );
    }
    return includeEnvelope ? result : result.data;
  }

  function transaction(data) {
    if (!data || data.id === undefined) fail(502, "Flutterwave returned no transaction");
    return {
      id: String(data.id),
      status: data.status,
      currency: data.currency,
      amount: data.amount,
      tx_ref: data.tx_ref,
      customer: data.customer,
      payment_type: data.payment_type,
    };
  }

  return {
    async createHostedPayment(body) {
      const response = await request("/payments", {
        method: "POST",
        body,
        includeEnvelope: true,
      });
      const payment = response?.data;
      const link = typeof payment?.link === "string" ? payment.link.trim() : "";
      let checkoutUrl;
      try {
        checkoutUrl = new URL(link);
      } catch {
        checkoutUrl = null;
      }

      // Flutterwave Standard returns data.link on its v3 hosted-checkout API.
      // Validate the parsed URL while keeping redirects on Flutterwave's host.
      if (
        !checkoutUrl ||
        checkoutUrl.protocol !== "https:" ||
        checkoutUrl.hostname !== "checkout.flutterwave.com" ||
        !/^\/v3\/hosted\/pay\/[A-Za-z0-9_-]+\/?$/.test(checkoutUrl.pathname)
      ) {
        const providerMessage =
          typeof response?.message === "string"
            ? response.message.trim().slice(0, 160)
            : "";
        fail(
          502,
          "Flutterwave did not return a valid hosted checkout link" +
            (providerMessage ? ": " + providerMessage : ". Check the Flutterwave v3 API response and secret key."),
        );
      }
      return checkoutUrl.toString();
    },
    async verify(id) {
      if (!/^\d+$/.test(String(id)))
        fail(422, "Valid Flutterwave transaction ID required");
      return transaction(
        await request("/transactions/" + encodeURIComponent(id) + "/verify"),
      );
    },
    async byReference(reference) {
      return transaction(
        await request(
          "/transactions/verify_by_reference?tx_ref=" +
            encodeURIComponent(reference),
        ),
      );
    },
  };
}

export function webhookValid(config, headers) {
  if (!config.FLUTTERWAVE_WEBHOOK_SECRET) return false;
  return equal(
    headers["verif-hash"],
    config.FLUTTERWAVE_WEBHOOK_SECRET,
  );
}
