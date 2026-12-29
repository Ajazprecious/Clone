// Copy into the existing Vite application. Pass your auth token explicitly;
// this module never reads Base44 storage, sessions, or credentials.
export function createFoodaClient(baseURL, getToken = () => null) {
  const base = baseURL.replace(/\/$/, "");
  async function request(path, { method = "GET", body, headers = {} } = {}) {
    const token = getToken();
    const form = typeof FormData !== "undefined" && body instanceof FormData;
    let response;
    try {
      response = await fetch(base + path, {
        method,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(!form && body !== undefined
            ? { "Content-Type": "application/json" }
            : {}),
          ...headers,
        },
        body:
          body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
    } catch (cause) {
      console.error("FoodaNaija API request failed", { path, cause });
      const error = new Error(
        "Could not connect to FoodaNaija. Check your internet connection and try again.",
      );
      error.code = "NETWORK_ERROR";
      error.cause = cause;
      throw error;
    }
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || "Request failed");
      error.status = response.status;
      error.request_id = result.request_id;
      throw error;
    }
    return result;
  }
  return {
    request,
    auth: {
      firebaseConfig: () => request("/api/auth/firebase/config"),
      firebase: (id_token, referral_code) =>
        request("/api/auth/firebase", {
          method: "POST",
          body: {
            id_token,
            ...(referral_code ? { referral_code } : {}),
          },
        }),
      register: (b) =>
        request("/api/auth/register", { method: "POST", body: b }),
      login: (email, password) =>
        request("/api/auth/login", {
          method: "POST",
          body: { email, password },
        }),
      me: () => request("/api/auth/me"),
      updateMe: (b) => request("/api/auth/me", { method: "PATCH", body: b }),
      logout: () => request("/api/auth/logout", { method: "POST" }),
      verifyEmail: (token) =>
        request("/api/auth/verify-email", { method: "POST", body: { token } }),
      resetPassword: (token, password) =>
        request("/api/auth/reset-password", {
          method: "POST",
          body: { token, password },
        }),
      forgotPassword: (email) =>
        request("/api/auth/forgot-password", {
          method: "POST",
          body: { email },
        }),
    },
    entity: (type) => ({
      list: ({ q = {}, sort = "-created_date", limit = 50, offset = 0 } = {}) =>
        request(
          "/api/entities/" +
            encodeURIComponent(type) +
            "?" +
            new URLSearchParams({ q: JSON.stringify(q), sort, limit, offset }),
        ),
      create: (body) =>
        request("/api/entities/" + encodeURIComponent(type), {
          method: "POST",
          body,
        }),
      update: (id, body) =>
        request(
          "/api/entities/" +
            encodeURIComponent(type) +
            "/" +
            encodeURIComponent(id),
          { method: "PATCH", body },
        ),
      delete: (id) =>
        request(
          "/api/entities/" +
            encodeURIComponent(type) +
            "/" +
            encodeURIComponent(id),
          { method: "DELETE" },
        ),
    }),
    checkout: {
      quote: (body) => request("/api/checkout/quote", { method: "POST", body }),
      create: (body, idempotencyKey) =>
        request("/api/checkouts", {
          method: "POST",
          body,
          headers: { "Idempotency-Key": idempotencyKey },
        }),
      get: (id) => request("/api/checkouts/" + encodeURIComponent(id)),
    },
    referrals: {
      validate: (referral_code) =>
        request("/api/referrals/validate", {
          method: "POST",
          body: { referral_code },
        }),
      me: () => request("/api/referrals/me"),
      rewards: () => request("/api/referrals/rewards"),
    },
    loyalty: {
      me: () => request("/api/loyalty/me"),
    },
    payments: {
      prepareInline: (checkout_id) =>
        request("/api/payments/inline", {
          method: "POST",
          body: { checkout_id },
        }),
      initiate: (checkout_id) =>
        request("/api/payments/initiate", {
          method: "POST",
          body: { checkout_id },
        }),
      verifyReturn: (checkout_id) =>
        request("/api/payments/return", {
          method: "POST",
          body: { checkout_id },
        }),
      verify: (transaction_id) =>
        request("/api/payments/verify", {
          method: "POST",
          body: { transaction_id },
        }),
      verifyCheckout: (checkout_id) =>
        request("/api/payments/verify", {
          method: "POST",
          body: { checkout_id },
        }),
    },
    orders: {
      list: () => request("/api/orders"),
      get: (id) => request("/api/orders/" + encodeURIComponent(id)),
      status: (id, status) =>
        request("/api/orders/" + encodeURIComponent(id) + "/status", {
          method: "POST",
          body: { status },
        }),
      assign: (id, rider_id) =>
        request("/api/orders/" + encodeURIComponent(id) + "/assign", {
          method: "POST",
          body: rider_id ? { rider_id } : {},
        }),
      delivery: (id, delivery_status) =>
        request("/api/orders/" + encodeURIComponent(id) + "/delivery", {
          method: "POST",
          body: { delivery_status },
        }),
    },
    upload: (file) => {
      const body = new FormData();
      body.append("file", file);
      return request("/api/uploads", { method: "POST", body });
    },
    functions: {
      invoke: (name, body = {}) =>
        request("/api/functions/" + encodeURIComponent(name), {
          method: "POST",
          body,
        }),
    },
  };
}
