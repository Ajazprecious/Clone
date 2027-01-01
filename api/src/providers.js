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
      console.error("[flutterwave] API rejected request", JSON.stringify({
        endpoint: path,
        http_status: response.status,
        provider_status: result.status || null,
        provider_message: providerMessage || null,
        response_data_type: result.data === null ? "null" : typeof result.data,
        response_data_keys:
          result.data && typeof result.data === "object" && !Array.isArray(result.data)
            ? Object.keys(result.data).slice(0, 20)
            : [],
      }));
      fail(
        502,
        "Flutterwave request failed (" +
          response.status +
          "). " +
          (providerMessage || "Check the v3 secret key and payment settings."),
      );
    }
    return result;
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
      const envelope = await request("/payments", { method: "POST", body });
      const payment = envelope?.data;
      const link = typeof payment?.link === "string" ? payment.link.trim() : "";
      let parsed;
      try {
        parsed = new URL(link);
      } catch {
        parsed = null;
      }
      const allowedHosts = new Set([
        "checkout.flutterwave.com",
        "checkout-v2.dev-flutterwave.com",
      ]);
      if (
        !parsed ||
        parsed.protocol !== "https:" ||
        !allowedHosts.has(parsed.hostname) ||
        !parsed.pathname.startsWith("/v3/hosted/pay/")
      ) {
        console.error("[flutterwave] Hosted checkout link missing or invalid", JSON.stringify({
          endpoint: "/payments",
          http_status: 200,
          provider_status: envelope?.status || null,
          provider_message:
            typeof envelope?.message === "string" ? envelope.message.slice(0, 180) : null,
          response_data_type:
            payment === null ? "null" : typeof payment,
          response_data_keys:
            payment && typeof payment === "object" && !Array.isArray(payment)
              ? Object.keys(payment).slice(0, 20)
              : [],
          link_present: Boolean(link),
          link_protocol: parsed?.protocol || null,
          link_host: parsed?.hostname || null,
          link_path_prefix: parsed?.pathname?.slice(0, 80) || null,
        }));
        fail(502, "Flutterwave did not return a valid hosted checkout link");
      }
      return parsed.toString();
    },
    async verify(id) {
      if (!/^\\d+$/.test(String(id)))
        fail(422, "Valid Flutterwave transaction ID required");
      return transaction(
        (await request("/transactions/" + encodeURIComponent(id) + "/verify")).data,
      );
    },
    async byReference(reference) {
      return transaction(
        (await request(
          "/transactions/verify_by_reference?tx_ref=" +
            encodeURIComponent(reference),
        )).data,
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
