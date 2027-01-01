import { equal, fail } from "./util.js";

const base = "https://api.flutterwave.com/v3";

export function flutterwave(config, { fetchImpl = fetch } = {}) {
  async function request(path, { method = "GET", body } = {}) {
    const secret = config.FLW_SECRET_KEY?.trim();
    if (!secret) fail(503, "Configure the Flutterwave v3 secret key");
    const response = await fetchImpl(base + path, {
      method,
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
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
    if (!response.ok || result.status !== "success")
      fail(
        502,
        "Flutterwave request failed (" +
          response.status +
          "). " +
          (typeof result.message === "string" && result.message.trim()
            ? result.message.trim().slice(0, 180)
            : "Check the v3 secret key and payment settings."),
      );
    return result.data;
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
      const payment = await request("/payments", { method: "POST", body });
      if (
        typeof payment?.link !== "string" ||
        !payment.link.startsWith("https://checkout.flutterwave.com/v3/hosted/pay/")
      )
        fail(502, "Flutterwave did not return a valid hosted checkout link");
      return payment.link;
    },
    async verify(id) {
      if (!/^\\d+$/.test(String(id)))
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
