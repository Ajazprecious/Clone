import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { passwordHash } from "../src/auth.js";
import { database } from "./helpers.js";

test("Firebase Google sign-in creates verified users and securely links existing accounts", async () => {
  const db = await database();
  const profiles = new Map([
    [
      "new-user-credential-value",
      {
        uid: "firebase-new-user",
        email: "new.google@example.test",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
        name: "New Google User",
      },
    ],
    [
      "existing-user-credential-value",
      {
        uid: "firebase-existing-user",
        email: "existing@example.test",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
        name: "Updated Google Name",
      },
    ],
    [
      "unverified-user-credential-value",
      {
        uid: "firebase-unverified-user",
        email: "unverified@example.test",
        email_verified: false,
        firebase: { sign_in_provider: "google.com" },
        name: "Unverified",
      },
    ],
    [
      "other-google-credential-value",
      {
        uid: "firebase-other-user",
        email: "existing@example.test",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
        name: "Other Google User",
      },
    ],
    [
      "password-provider-credential-value",
      {
        uid: "firebase-password-user",
        email: "password-provider@example.test",
        email_verified: true,
        firebase: { sign_in_provider: "password" },
        name: "Password Provider",
      },
    ],
  ]);
  const server = createApp({
    db,
    config: {
      CORS_ORIGINS: "http://localhost:5173",
      FIREBASE_WEB_API_KEY: "firebase-web-api-key",
      FIREBASE_AUTH_DOMAIN: "fooda.firebaseapp.com",
      FIREBASE_PROJECT_ID: "fooda-project",
      FIREBASE_APP_ID: "1:123:web:app",
    },
    firebaseTokenVerifier: async (credential) => {
      const profile = profiles.get(credential);
      if (!profile) throw new Error("Invalid token");
      return profile;
    },
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;

  async function request(route, { method = "GET", body, token } = {}) {
    const response = await fetch(base + route, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      coop: response.headers.get("cross-origin-opener-policy"),
      csp: response.headers.get("content-security-policy"),
      body: response.status === 204 ? null : await response.json(),
    };
  }

  try {
    const configResponse = await request("/api/auth/firebase/config");
    assert.equal(configResponse.coop, "same-origin-allow-popups");
    assert.match(
      configResponse.csp,
      /script-src[^;]*https:\/\/apis\.google\.com/,
    );
    assert.doesNotMatch(configResponse.csp, /script-src[^;]*'unsafe-inline'/);
    assert.deepEqual(configResponse.body, {
      firebase_config: {
        apiKey: "firebase-web-api-key",
        authDomain: "fooda.firebaseapp.com",
        projectId: "fooda-project",
        appId: "1:123:web:app",
      },
    });

    const created = await request("/api/auth/firebase", {
      method: "POST",
      body: { id_token: "new-user-credential-value" },
    });
    assert.equal(created.status, 200);
    assert.equal(created.body.user.email, "new.google@example.test");
    assert.equal(created.body.user.full_name, "New Google User");
    assert.equal(created.body.user.role, "customer");
    assert.equal(created.body.user.verified, true);
    assert.equal(
      (await request("/api/auth/me", { token: created.body.access_token }))
        .status,
      200,
    );

    const repeated = await request("/api/auth/firebase", {
      method: "POST",
      body: { id_token: "new-user-credential-value" },
    });
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.user.id, created.body.user.id);

    const existingPassword = await passwordHash("existing-account-password");
    await db.query(
      "INSERT INTO users(id,email,password_hash,full_name,role,verified) VALUES('existing-user','existing@example.test',$1,'Existing Name','restaurant',false)",
      [existingPassword],
    );
    const linked = await request("/api/auth/firebase", {
      method: "POST",
      body: { id_token: "existing-user-credential-value" },
    });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.user.id, "existing-user");
    assert.equal(linked.body.user.role, "restaurant");
    assert.equal(linked.body.user.verified, true);
    const linkedRow = (
      await db.query(
        "SELECT firebase_uid,password_hash,full_name FROM users WHERE id='existing-user'",
      )
    ).rows[0];
    assert.equal(linkedRow.firebase_uid, "firebase-existing-user");
    assert.equal(linkedRow.password_hash, existingPassword);
    assert.equal(linkedRow.full_name, "Existing Name");

    assert.equal(
      (
        await request("/api/auth/firebase", {
          method: "POST",
          body: { id_token: "unverified-user-credential-value" },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await request("/api/auth/firebase", {
          method: "POST",
          body: { id_token: "password-provider-credential-value" },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await request("/api/auth/firebase", {
          method: "POST",
          body: { id_token: "other-google-credential-value" },
        })
      ).status,
      409,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});

test("Firebase sign-in requires configured Firebase project settings", async () => {
  const db = await database();
  const server = createApp({
    db,
    config: { CORS_ORIGINS: "http://localhost:5173" },
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/auth/firebase",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: "long-firebase-token-value" }),
      },
    );
    assert.equal(response.status, 503);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.end();
  }
});
