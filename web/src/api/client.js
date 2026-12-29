import { createFoodaClient } from "./http.js";
import { Capacitor } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { createAuthTokenStorage } from "@/lib/authTokenStorage";
const tokenStorage = () =>
  typeof window === "undefined"
    ? null
    : createAuthTokenStorage(
        Capacitor.isNativePlatform()
          ? window.localStorage
          : window.sessionStorage,
        Capacitor.isNativePlatform()
          ? window.sessionStorage
          : window.localStorage,
      );
export const getToken = () => tokenStorage()?.get() || null;
function setToken(token) {
  tokenStorage()?.set(token);
  if (token) localStorage.setItem("fooda-promo-pending", "true");
  else localStorage.removeItem("fooda-promo-pending");
  meCache = null;
  window.dispatchEvent(new Event("fooda:session"));
}
export const http = createFoodaClient(
  import.meta.env.VITE_API_URL || "",
  getToken,
);
export const request = http.request;
let meCache = null;
async function me() {
  if (!getToken()) {
    const e = new Error("Please sign in");
    e.status = 401;
    throw e;
  }
  if (!meCache) {
    meCache = http.auth.me().catch((e) => {
      meCache = null;
      if (e.status === 401) setToken(null);
      throw e;
    });
    setTimeout(() => {
      meCache = null;
    }, 30000);
  }
  return meCache;
}
function safeNext(value) {
  try {
    const u = new URL(value || "/CustomerHome", window.location.origin);
    if (u.origin === window.location.origin && !u.pathname.startsWith("/Login"))
      return u.pathname + u.search;
  } catch {}
  return "/CustomerHome";
}
function safeLogoutNext(value) {
  try {
    const u = new URL(value || "/Login", window.location.origin);
    if (u.origin === window.location.origin && u.pathname.startsWith("/"))
      return u.pathname + u.search;
  } catch {}
  return "/Login";
}
const auth = {
  me,
  hasToken: () => !!getToken(),
  isAuthenticated: async () => {
    try {
      await me();
      return true;
    } catch (e) {
      if (e.status === 401) return false;
      throw e;
    }
  },
  async loginViaEmailPassword(email, password) {
    const data = await http.auth.login(email, password);
    setToken(data.access_token);
    return data.user;
  },
  async loginViaFirebase(idToken, referralCode) {
    const data = await http.auth.firebase(idToken, referralCode);
    setToken(data.access_token);
    return data.user;
  },
  firebaseConfig: () => http.auth.firebaseConfig(),
  register: (body) => http.auth.register(body),
  verifyEmail: (token) => http.auth.verifyEmail(token),
  resetPassword: (token, password) => http.auth.resetPassword(token, password),
  resendVerification: (email) =>
    request("/api/auth/resend-verification", {
      method: "POST",
      body: { email },
    }),
  resetPasswordRequest: (email) => http.auth.forgotPassword(email),
  async updateMe(body) {
    const result = await http.auth.updateMe(body);
    meCache = null;
    return result;
  },
  async logout(next = "/Login") {
    try {
      if (getToken()) await http.auth.logout();
    } finally {
      try {
        if (
          Capacitor.isNativePlatform() &&
          localStorage.getItem("fooda-native-firebase-session") === "true"
        ) {
          await FirebaseAuthentication.signOut();
        }
      } finally {
        setToken(null);
        for (const key of [
          "pending_payment",
          "abandoned_cart_id",
          "fooda-chat-id",
          "fooda-rq-cache-v1",
          "fooda-native-firebase-session",
          "fooda-promo-code",
        ])
          localStorage.removeItem(key);
        if (next !== false) window.location.assign(safeLogoutNext(next));
      }
    }
  },
  redirectToLogin: (next) => {
    window.location.assign("/Login?next=" + encodeURIComponent(safeNext(next)));
  },
  inviteUser: (email, role = "customer", full_name = email.split("@")[0]) =>
    request("/api/admin/invite", {
      method: "POST",
      body: { email, role: role === "user" ? "customer" : role, full_name },
    }),
  closeAccount: () => request("/api/auth/me", { method: "DELETE" }),
};
// Collection helpers only provide ordinary, server-scoped CRUD. Financial writes
// are deliberately unavailable here and must use the explicit workflow methods.
const clean = (body) =>
  Object.fromEntries(
    Object.entries(body).filter(
      ([key, v]) =>
        ![
          "id",
          "created_date",
          "updated_date",
          "created_by_id",
          "created_by",
          "is_sample",
        ].includes(key) && v !== null,
    ),
  );
const cache = new Map();
function entity(type) {
  if (cache.has(type)) return cache.get(type);
  const collection = {
    async filter(q = {}, sort = "-created_date", limit) {
      const pageSize = limit ? Math.min(limit, 200) : 200;
      const result = [];
      let offset = 0;
      while (true) {
        let rows;
        if (type === "Order" || type === "DrinkOrder")
          rows = await request(
            "/api/orders?" +
              new URLSearchParams({
                type,
                q: JSON.stringify(q),
                sort,
                limit: pageSize,
                offset,
              }),
          );
        else
          rows = await http
            .entity(type)
            .list({ q, sort, limit: pageSize, offset });
        result.push(...rows);
        if (rows.length < pageSize || (limit && result.length >= limit)) break;
        offset += pageSize;
      }
      return limit ? result.slice(0, limit) : result;
    },
    list(sort, limit) {
      return this.filter({}, sort, limit);
    },
    async get(id) {
      if (["Order", "DrinkOrder"].includes(type)) return http.orders.get(id);
      const rows = await this.filter({ id }, undefined, 1);
      if (!rows[0]) throw new Error("Record not found");
      return rows[0];
    },
    create: (body) => http.entity(type).create(clean(body)),
    update: (id, body) => http.entity(type).update(id, clean(body)),
    delete: (id) => http.entity(type).delete(id),
    async bulkCreate(rows) {
      const result = [];
      for (const row of rows) result.push(await this.create(row));
      return result;
    },
  };
  cache.set(type, collection);
  return collection;
}
export const fooda = {
  auth,
  entities: new Proxy({}, { get: (_, name) => entity(name) }),
  checkout: http.checkout,
  referrals: http.referrals,
  loyalty: http.loyalty,
  payments: http.payments,
  orders: http.orders,
  upload: (file) => http.upload(file),
  menu: {
    recommendation: (message) =>
      request("/api/menu/recommendation", {
        method: "POST",
        body: { message },
      }),
  },
  admin: {
    bannerDraft: (description) =>
      request("/api/admin/promo-banner-draft", {
        method: "POST",
        body: { description },
      }),
    updateUser: (id, body) =>
      request("/api/admin/users/" + encodeURIComponent(id), {
        method: "PATCH",
        body: {
          ...body,
          ...(body.role === "user" ? { role: "customer" } : {}),
        },
      }),
    refund: (id, external_reference, amount) =>
      request(
        "/api/admin/orders/" + encodeURIComponent(id) + "/refund-record",
        { method: "POST", body: { external_reference, amount } },
      ),
    referralReviews: () => request("/api/admin/referrals/reviews"),
    reviewReferral: (id, body) =>
      request("/api/admin/referrals/" + encodeURIComponent(id) + "/review", {
        method: "POST",
        body,
      }),
  },
  notifications: {
    read: (id) =>
      request("/api/notifications/" + encodeURIComponent(id) + "/read", {
        method: "POST",
      }),
  },
  rider: {
    availability: (is_available) =>
      request("/api/rider/availability", {
        method: "PATCH",
        body: { is_available },
      }),
    available: () => request("/api/rider/available-orders"),
    claim: (id) =>
      request("/api/rider/orders/" + encodeURIComponent(id) + "/claim", {
        method: "POST",
        body: {},
      }),
  },
  promos: { public: () => request("/api/public/promotions") },
  chat: {
    reply: (customer_message) =>
      request("/api/chat/ai", { method: "POST", body: { customer_message } }),
  },
  functions: {
    async invoke(name, body = {}) {
      return { data: await http.functions.invoke(name, body) };
    },
  },
};
