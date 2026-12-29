import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthTokenStorage } from "../web/src/lib/authTokenStorage.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

test("auth token persists across reloads in its selected storage and migrates legacy", () => {
  const persistent = memoryStorage();
  const legacy = memoryStorage({ "fooda-session-v1": "existing-session" });
  const authStorage = createAuthTokenStorage(persistent, legacy);

  assert.equal(authStorage.get(), "existing-session");
  assert.equal(persistent.getItem("fooda-session-v1"), "existing-session");
  assert.equal(legacy.getItem("fooda-session-v1"), null);

  authStorage.set("new-session");
  assert.equal(authStorage.get(), "new-session");
  assert.equal(persistent.getItem("fooda-session-v1"), "new-session");
});

test("different browser tabs keep independent login tokens", () => {
  const sharedLegacy = memoryStorage({
    "fooda-session-v1": "old-shared-session",
  });
  const firstTab = memoryStorage();
  const secondTab = memoryStorage();
  const firstAuth = createAuthTokenStorage(firstTab, sharedLegacy);
  const secondAuth = createAuthTokenStorage(secondTab, sharedLegacy);

  assert.equal(firstAuth.get(), "old-shared-session");
  assert.equal(secondAuth.get(), null);

  firstAuth.set("customer-session");
  secondAuth.set("admin-session");
  assert.equal(firstAuth.get(), "customer-session");
  assert.equal(secondAuth.get(), "admin-session");

  firstAuth.set(null);
  assert.equal(firstAuth.get(), null);
  assert.equal(secondAuth.get(), "admin-session");
});

test("logging out clears the selected tab and any legacy auth token", () => {
  const tab = memoryStorage({ "fooda-session-v1": "tab-session" });
  const legacy = memoryStorage({ "fooda-session-v1": "legacy-session" });
  const authStorage = createAuthTokenStorage(tab, legacy);

  authStorage.set(null);

  assert.equal(authStorage.get(), null);
  assert.equal(tab.getItem("fooda-session-v1"), null);
  assert.equal(legacy.getItem("fooda-session-v1"), null);
});
