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

test("auth token persists in durable storage and migrates a live legacy token", () => {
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

test("logging out clears durable and legacy auth tokens", () => {
  const persistent = memoryStorage({ "fooda-session-v1": "persistent-session" });
  const legacy = memoryStorage({ "fooda-session-v1": "legacy-session" });
  const authStorage = createAuthTokenStorage(persistent, legacy);

  authStorage.set(null);

  assert.equal(authStorage.get(), null);
  assert.equal(persistent.getItem("fooda-session-v1"), null);
  assert.equal(legacy.getItem("fooda-session-v1"), null);
});

test("browser tabs keep independently signed-in users in separate sessions", () => {
  const persistent = memoryStorage();
  const firstTabSession = memoryStorage();
  const secondTabSession = memoryStorage();
  const firstTab = createAuthTokenStorage(persistent, firstTabSession, {
    tabScoped: true,
    tabIdentityStorage: firstTabSession,
  });
  const secondTab = createAuthTokenStorage(persistent, secondTabSession, {
    tabScoped: true,
    tabIdentityStorage: secondTabSession,
  });

  firstTab.set("customer-session");
  secondTab.set("admin-session");

  assert.equal(firstTab.get(), "customer-session");
  assert.equal(secondTab.get(), "admin-session");
});

test("the first browser tab migrates an old shared token into its own session", () => {
  const persistent = memoryStorage({ "fooda-session-v1": "old-shared-session" });
  const tabSession = memoryStorage();
  const tab = createAuthTokenStorage(persistent, tabSession, {
    tabScoped: true,
    tabIdentityStorage: tabSession,
  });

  assert.equal(tab.get(), "old-shared-session");
  assert.equal(persistent.getItem("fooda-session-v1"), null);
  assert.equal(tab.get(), "old-shared-session");
});
