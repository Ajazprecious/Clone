import { Router } from "express";
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { tx } from "./db.js";
import { hash, id, equal, fail, publicUser, enqueue } from "./util.js";
import {
  createReferralAttribution,
  ensureReferralProfile,
  ensureWelcomeReward,
} from "./referrals.js";
const derive = promisify(scrypt);
export async function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64, {
    N: 32768,
    maxmem: 64 * 1024 * 1024,
  });
  return "scrypt:" + salt + ":" + key.toString("hex");
}
const dummyPasswordHash = await passwordHash(randomBytes(32).toString("hex"));
export async function passwordOK(password, encoded) {
  const [scheme, salt, key] = (encoded || "").split(":");
  if (scheme !== "scrypt") return false;
  return equal(
    (
      await derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
    ).toString("hex"),
    key,
  );
}
const credentials = z.object({
  email: z
    .string()
    .email()
    .max(254)
    .transform((s) => s.toLowerCase().trim()),
  password: z.string().min(8).max(128),
});
export function authMiddleware(db) {
  return async (req, res, next) => {
    const token = req.headers.authorization?.match(
      /^Bearer ([A-Za-z0-9_-]{43})$/,
    )?.[1];
    if (!token) fail(401, "Authentication required");
    const { rows } = await db.query(
      "SELECT u.*,s.token_hash AS session_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.disabled",
      [hash(token)],
    );
    if (!rows[0]) fail(401, "Authentication required");
    req.user = rows[0];
    next();
  };
}
export const admin = (req, res, next) => {
  if (req.user.role !== "admin") fail(403, "Administrator required");
  next();
};
export async function sendToken(c, u, purpose, config) {
  const token = randomBytes(32).toString("base64url");
  await c.query(
    "INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [hash(token), u.id, purpose],
  );
  await enqueue(
    c,
    "email",
    {
      to: u.email,
      subject:
        purpose === "verify"
          ? "Verify your FoodaNaija account"
          : "Reset your FoodaNaija password",
      text: `Open ${config.FRONTEND_URL}/${purpose === "verify" ? "VerifyEmail" : "ResetPassword"}#token=${token}`,
    },
    "auth:" + hash(token),
  );
}
export function authRoutes(db, config, firebaseTokenVerifier) {
  const r = Router();
  const auth = authMiddleware(db);
  const superAdminEmail = String(
    config.SUPER_ADMIN_EMAIL || "foodanaija@gmail.com",
  ).toLowerCase().trim();
  async function verifyFirebaseToken(idToken) {
    if (firebaseTokenVerifier) return firebaseTokenVerifier(idToken);
    if (!config.FIREBASE_PROJECT_ID)
      fail(503, "Firebase sign-in is not configured");
    const appName = "fooda-firebase-auth";
    let app = getApps().find((candidate) => candidate.name === appName);
    if (!app) {
      const { FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = config;
      const credential =
        FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY
          ? cert({
              projectId: config.FIREBASE_PROJECT_ID,
              clientEmail: FIREBASE_CLIENT_EMAIL,
              privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
            })
          : applicationDefault();
      app = initializeApp(
        { credential, projectId: config.FIREBASE_PROJECT_ID },
        appName,
      );
    }
    return getAuth(app).verifyIdToken(idToken);
  }
  // Staging can explicitly bypass email delivery so test registrations work
  // without production SMTP. Keep this disabled on the live deployment.
  const skipDevVerification =
    (config.NODE_ENV === "development" &&
      config.DEV_SKIP_EMAIL_VERIFICATION === "true") ||
    config.STAGING_SKIP_EMAIL_VERIFICATION === "true";
  r.get("/firebase/config", (req, res) => {
    const firebaseConfig =
      config.FIREBASE_WEB_API_KEY &&
      config.FIREBASE_AUTH_DOMAIN &&
      config.FIREBASE_PROJECT_ID &&
      config.FIREBASE_APP_ID
        ? {
            apiKey: config.FIREBASE_WEB_API_KEY,
            authDomain: config.FIREBASE_AUTH_DOMAIN,
            projectId: config.FIREBASE_PROJECT_ID,
            appId: config.FIREBASE_APP_ID,
            ...(config.FIREBASE_MESSAGING_SENDER_ID
              ? { messagingSenderId: config.FIREBASE_MESSAGING_SENDER_ID }
              : {}),
          }
        : null;
    res.set("Cache-Control", "public, max-age=300").json({
      firebase_config: firebaseConfig,
    });
  });
  r.post("/firebase", async (req, res) => {
    if (
      !config.FIREBASE_PROJECT_ID ||
      !config.FIREBASE_WEB_API_KEY ||
      !config.FIREBASE_AUTH_DOMAIN ||
      !config.FIREBASE_APP_ID
    )
      fail(503, "Firebase sign-in is not configured");
    const b = z
      .object({
        id_token: z.string().min(20).max(8192),
        referral_code: z.string().trim().regex(/^[A-Za-z0-9]{8}$/).optional(),
      })
      .strict()
      .parse(req.body);
    let profile;
    try {
      profile = await verifyFirebaseToken(b.id_token);
    } catch (error) {
      if (error?.status) throw error;
      const message =
        error instanceof Error ? error.message : String(error || "");
      if (
        /auth\/(argument-error|invalid-id-token|id-token-expired)/i.test(
          error?.code || "",
        )
      )
        fail(401, "Invalid or expired Firebase sign-in token");
      if (/fetch|network|timeout|ENOTFOUND|ECONN/i.test(message))
        fail(503, "Firebase sign-in verification is temporarily unavailable");
      fail(503, "Firebase could not verify the sign-in token");
    }
    if (
      !profile ||
      typeof profile.uid !== "string" ||
      !profile.uid ||
      typeof profile.email !== "string" ||
      profile.email_verified !== true ||
      profile.firebase?.sign_in_provider !== "google.com"
    )
      fail(401, "Sign in with a Google account that has a verified email");

    const email = profile.email.toLowerCase().trim();
    const fullName =
      typeof profile.name === "string" ? profile.name.trim().slice(0, 100) : "";
    if (!z.string().email().max(254).safeParse(email).success)
      fail(401, "Google returned an invalid email address");

    const token = randomBytes(32).toString("base64url");
    let isNewAccount = false;
    const user = await tx(db, async (c) => {
      let found = (
        await c.query("SELECT * FROM users WHERE firebase_uid=$1 FOR UPDATE", [
          profile.uid,
        ])
      ).rows[0];
      if (!found)
        found = (
          await c.query("SELECT * FROM users WHERE email=$1 FOR UPDATE", [
            email,
          ])
        ).rows[0];

      if (!found) {
        found = (
          await c.query(
            "INSERT INTO users(id,email,firebase_uid,full_name,verified) VALUES($1,$2,$3,$4,true) ON CONFLICT(email) DO NOTHING RETURNING *",
            [id(), email, profile.uid, fullName],
          )
        ).rows[0];
        isNewAccount = Boolean(found);
        if (!found)
          found = (
            await c.query("SELECT * FROM users WHERE email=$1 FOR UPDATE", [
              email,
            ])
          ).rows[0];
      }

      if (!found) fail(503, "Unable to create the Google account");
      if (isNewAccount) {
        await ensureReferralProfile(c, found.id);
        await createReferralAttribution(
          c,
          found.id,
          b.referral_code,
          superAdminEmail,
        );
        await ensureWelcomeReward(c, found.id);
      }
      if (found.disabled) fail(403, "This account is disabled");
      if (found.firebase_uid && found.firebase_uid !== profile.uid)
        fail(409, "This account is linked to a different Firebase account");
      if (!found.firebase_uid) {
        found = (
          await c.query(
            "UPDATE users SET firebase_uid=$1,verified=true WHERE id=$2 RETURNING *",
            [profile.uid, found.id],
          )
        ).rows[0];
      }
      await c.query(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
        [hash(token), found.id],
      );
      return found;
    });
    res.json({
      access_token: token,
      user: publicUser(user),
      expires_in: 604800,
    });
  });
  r.post("/register", async (req, res) => {
    const b = credentials
      .extend({
        full_name: z.string().min(1).max(100),
        phone: z.string().max(30).default(""),
        referral_code: z.string().trim().regex(/^[A-Za-z0-9]{8}$/).optional(),
      })
      .strict()
      .parse(req.body);
    const encoded = await passwordHash(b.password);
    await tx(db, async (c) => {
      const result = await c.query(
        "INSERT INTO users(id,email,password_hash,full_name,phone) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING RETURNING *",
        [id(), b.email, encoded, b.full_name, b.phone],
      );
      if (result.rows[0]) {
        await ensureReferralProfile(c, result.rows[0].id);
        await createReferralAttribution(
          c,
          result.rows[0].id,
          b.referral_code,
          superAdminEmail,
        );
        if (skipDevVerification)
          await c.query("UPDATE users SET verified=true WHERE id=$1", [
            result.rows[0].id,
          ]);
        else await sendToken(c, result.rows[0], "verify", config);
        if (skipDevVerification)
          await ensureWelcomeReward(c, result.rows[0].id);
      }
    });
    res.status(202).json({
      message: "If eligible, a verification email will arrive shortly.",
    });
  });
  r.post("/login", async (req, res) => {
    const b = credentials.parse(req.body);
    const { rows } = await db.query("SELECT * FROM users WHERE email=$1", [
      b.email,
    ]);
    let u = rows[0];
    // Always perform password work, including for unknown email addresses.
    const encoded = u?.password_hash || dummyPasswordHash;
    if (!(await passwordOK(b.password, encoded)) || !u || u.disabled)
      fail(401, "Invalid email or password");
    if (!u.verified) {
      if (!skipDevVerification) fail(403, "Verify your email first");
      u = await tx(db, async (c) => {
        const verified = await c.query(
          "UPDATE users SET verified=true WHERE id=$1 RETURNING *",
          [u.id],
        );
        await ensureWelcomeReward(c, u.id);
        return verified.rows[0];
      });
    }
    const token = randomBytes(32).toString("base64url");
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
      [hash(token), u.id],
    );
    res.json({ access_token: token, user: publicUser(u), expires_in: 604800 });
  });
  for (const [route, purpose] of [
    ["resend-verification", "verify"],
    ["forgot-password", "reset"],
  ])
    r.post("/" + route, async (req, res) => {
      const b = z
        .object({
          email: z
            .string()
            .email()
            .transform((s) => s.toLowerCase()),
        })
        .parse(req.body);
      await tx(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM users WHERE email=$1 AND NOT disabled",
          [b.email],
        );
        if (rows[0]) await sendToken(c, rows[0], purpose, config);
      });
      res
        .status(202)
        .json({ message: "If eligible, an email will arrive shortly." });
    });
  for (const [route, purpose] of [
    ["verify-email", "verify"],
    ["reset-password", "reset"],
  ])
    r.post("/" + route, async (req, res) => {
      const b = z
        .object({
          token: z.string().min(40).max(100),
          password: z.string().min(8).max(128).optional(),
        })
        .parse(req.body);
      if (purpose === "reset" && !b.password) fail(422, "Password required");
      const encoded =
        purpose === "reset" ? await passwordHash(b.password) : null;
      await tx(db, async (c) => {
        const { rows } = await c.query(
          "UPDATE auth_tokens SET used_at=now() WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at>now() RETURNING user_id",
          [hash(b.token), purpose],
        );
        if (!rows[0]) fail(400, "Invalid or expired token");
        if (purpose === "verify") {
          await c.query("UPDATE users SET verified=true WHERE id=$1", [
            rows[0].user_id,
          ]);
          await ensureWelcomeReward(c, rows[0].user_id);
        }
        else {
          await c.query(
            "UPDATE users SET password_hash=$1,verified=true WHERE id=$2",
            [encoded, rows[0].user_id],
          );
          await c.query("DELETE FROM sessions WHERE user_id=$1", [
            rows[0].user_id,
          ]);
          await ensureWelcomeReward(c, rows[0].user_id);
        }
      });
      res.json({ success: true });
    });
  r.get("/me", auth, (req, res) => res.json(publicUser(req.user)));
  r.patch("/me", auth, async (req, res) => {
    const b = z
      .object({
        full_name: z.string().min(1).max(100).optional(),
        phone: z.string().max(30).optional(),
      })
      .strict()
      .parse(req.body);
    const { rows } = await db.query(
      "UPDATE users SET full_name=coalesce($1,full_name),phone=coalesce($2,phone) WHERE id=$3 RETURNING *",
      [b.full_name, b.phone, req.user.id],
    );
    res.json(publicUser(rows[0]));
  });
  r.post("/logout", auth, async (req, res) => {
    await db.query("DELETE FROM sessions WHERE token_hash=$1", [
      req.user.session_hash,
    ]);
    res.status(204).end();
  });
  return r;
}
