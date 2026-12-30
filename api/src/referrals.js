import { Router } from "express";
import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { tx } from "./db.js";
import { create, put, record } from "./entities.js";
import { audit, enqueue, fail, id, major } from "./util.js";

const codeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{8}$/)
  .transform((value) => value.toUpperCase());
const referralCodeCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function campaignFor(c) {
  return c.query(
    "SELECT * FROM referral_campaigns WHERE id='default' AND is_active",
  );
}

function newReferralCode() {
  return Array.from(
    { length: 8 },
    () => referralCodeCharacters[randomInt(referralCodeCharacters.length)],
  ).join("");
}

export async function ensureReferralProfile(c, userId) {
  const existing = await c.query(
    "SELECT * FROM user_referral_profiles WHERE user_id=$1",
    [userId],
  );
  if (existing.rows[0]) return existing.rows[0];
  for (let attempt = 0; attempt < 5; attempt++) {
    const inserted = await c.query(
      "INSERT INTO user_referral_profiles(user_id,referral_code) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING *",
      [userId, newReferralCode()],
    );
    if (inserted.rows[0]) return inserted.rows[0];
    const found = await c.query(
      "SELECT * FROM user_referral_profiles WHERE user_id=$1",
      [userId],
    );
    if (found.rows[0]) return found.rows[0];
  }
  fail(503, "Unable to allocate a referral code");
}

export async function validateReferralCode(c, rawCode, allowedAdminEmail) {
  const code = codeSchema.parse(rawCode);
  const result = await c.query(
    "SELECT p.user_id FROM user_referral_profiles p JOIN users u ON u.id=p.user_id WHERE p.referral_code=$1 AND NOT u.disabled AND (u.role='customer' OR (u.role='admin' AND lower(u.email)=lower($2)))",
    [code, allowedAdminEmail || null],
  );
  if (!result.rows[0]) fail(422, "Invalid referral code");
  return result.rows[0].user_id;
}

export async function createReferralAttribution(
  c,
  referredUserId,
  rawCode,
  allowedAdminEmail,
) {
  if (!rawCode) return null;
  const code = codeSchema.parse(rawCode);
  const referrerId = await validateReferralCode(c, code, allowedAdminEmail);
  if (referrerId === referredUserId) fail(422, "Self-referrals are not allowed");
  const inserted = await c.query(
    "INSERT INTO referrals(id,referrer_user_id,referred_user_id,referral_code) VALUES($1,$2,$3,$4) ON CONFLICT(referred_user_id) DO NOTHING RETURNING *",
    [id(), referrerId, referredUserId, code],
  );
  if (!inserted.rows[0]) fail(409, "This account already has a referrer");
  await audit(c, null, "referral.created", "Referral", inserted.rows[0].id);
  return inserted.rows[0];
}

export async function ensureWelcomeReward(c, userId) {
  const referral = await c.query(
    "SELECT * FROM referrals WHERE referred_user_id=$1",
    [userId],
  );
  if (!referral.rows[0]) return null;
  const rewardId = id();
  const inserted = await c.query(
    "INSERT INTO referral_rewards(id,user_id,referral_id,reward_type,status) VALUES($1,$2,$3,'welcome','pending') ON CONFLICT DO NOTHING RETURNING *",
    [rewardId, userId, referral.rows[0].id],
  );
  if (!inserted.rows[0]) {
    const existing = await c.query(
      "SELECT * FROM referral_rewards WHERE user_id=$1 AND reward_type='welcome'",
      [userId],
    );
    return existing.rows[0];
  }
  await enqueue(
    c,
    "referral-reward-issuance",
    { reward_id: inserted.rows[0].id },
    "referral-reward:" + inserted.rows[0].id,
  );
  await audit(c, null, "referral.reward.pending", "ReferralReward", rewardId);
  return inserted.rows[0];
}

export async function qualifyReferral(c, checkout) {
  const referral = await c.query(
    "SELECT * FROM referrals WHERE referred_user_id=$1 AND status='pending' FOR UPDATE",
    [checkout.user_id],
  );
  if (!referral.rows[0]) return false;
  const r = referral.rows[0];
  await c.query(
    "UPDATE referrals SET status='qualified',qualifying_checkout_id=$1,qualified_at=now(),updated_at=now() WHERE id=$2",
    [checkout.id, r.id],
  );
  await audit(c, null, "referral.qualified", "Referral", r.id);

  const profile = await c.query(
    "SELECT * FROM user_referral_profiles WHERE user_id=$1 FOR UPDATE",
    [r.referrer_user_id],
  );
  if (profile.rows[0]?.issuance_hold) return true;

  const count = await c.query(
    "SELECT count(*)::int AS n FROM referrals WHERE referrer_user_id=$1 AND counted_for_milestones AND review_status!='open' AND (status='qualified' OR status='reversed')",
    [r.referrer_user_id],
  );
  const campaign = await campaignFor(c);
  if (!campaign.rows[0]) fail(503, "Referral campaign is unavailable");
  for (const milestone of campaign.rows[0].milestones) {
    if (milestone > count.rows[0].n) continue;
    const rewardId = id();
    const inserted = await c.query(
      "INSERT INTO referral_rewards(id,user_id,reward_type,milestone_count,status) VALUES($1,$2,'milestone',$3,'pending') ON CONFLICT DO NOTHING RETURNING *",
      [rewardId, r.referrer_user_id, milestone],
    );
    if (!inserted.rows[0]) continue;
    await enqueue(
      c,
      "referral-reward-issuance",
      { reward_id: inserted.rows[0].id },
      "referral-reward:" + inserted.rows[0].id,
    );
    await audit(
      c,
      null,
      "referral.reward.pending",
      "ReferralReward",
      inserted.rows[0].id,
    );
  }
  return true;
}

async function couponCode(c) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = "FNA-" + randomBytes(6).toString("hex").toUpperCase();
    const found = await c.query(
      "SELECT 1 FROM entity_records WHERE entity_type='PromoCode' AND upper(payload->>'code')=upper($1)",
      [code],
    );
    if (!found.rows[0]) return code;
  }
  fail(503, "Unable to allocate a coupon code");
}

export async function issueReferralReward(db, rewardId) {
  try {
    return await tx(db, async (c) => {
      const reward = await c.query(
        "SELECT * FROM referral_rewards WHERE id=$1 FOR UPDATE",
        [rewardId],
      );
      if (!reward.rows[0]) fail(404, "Referral reward not found");
      if (reward.rows[0].status === "issued") return reward.rows[0];
      if (reward.rows[0].status === "terminal") return reward.rows[0];

      if (reward.rows[0].reward_type === "milestone") {
        const profile = await c.query(
          "SELECT issuance_hold FROM user_referral_profiles WHERE user_id=$1",
          [reward.rows[0].user_id],
        );
        if (profile.rows[0]?.issuance_hold) {
          await c.query(
            "INSERT INTO jobs(kind,payload,dedupe_key,run_at) VALUES('referral-reward-issuance',$1,$2,now()+interval '5 minutes') ON CONFLICT(dedupe_key) DO NOTHING",
            [
              { reward_id: rewardId },
              "referral-reward-held:" +
                rewardId +
                ":" +
                (Math.floor(Date.now() / 300000) + 1),
            ],
          );
          return reward.rows[0];
        }
      }

      const user = await c.query("SELECT * FROM users WHERE id=$1", [
        reward.rows[0].user_id,
      ]);
      if (!user.rows[0]) fail(404, "Reward recipient not found");
      const campaign = await campaignFor(c);
      if (!campaign.rows[0]) fail(503, "Referral campaign is unavailable");
      const now = new Date();
      const payload = {
        code: await couponCode(c),
        discount_type: "fixed",
        discount_value: major(campaign.rows[0].reward_amount_minor),
        max_usage: 1,
        current_usage: 0,
        min_order_amount: major(campaign.rows[0].min_order_minor),
        valid_from: now.toISOString(),
        valid_until: new Date(
          now.getTime() + campaign.rows[0].expiry_days * 86400000,
        ).toISOString(),
        is_active: true,
        description: "FoodaNaija referral reward",
        assigned_user_id: user.rows[0].id,
        assigned_user_email: user.rows[0].email,
        is_personalised: true,
        is_visible: false,
        referral_reward_id: rewardId,
      };
      const promo = await create(c, "PromoCode", payload, {
        id: "referral-system",
      });
      await c.query(
        "UPDATE referral_rewards SET status='issued',promo_code_entity_type='PromoCode',promo_code_id=$1,issued_at=now(),attempt_count=attempt_count+1,last_error=NULL WHERE id=$2",
        [promo.id, rewardId],
      );
      await audit(
        c,
        null,
        "referral.reward.issued",
        "ReferralReward",
        rewardId,
      );
      return { ...reward.rows[0], status: "issued", promo_code_id: promo.id };
    });
  } catch (error) {
    await db.query(
      "UPDATE referral_rewards SET status=CASE WHEN attempt_count+1>=8 THEN 'terminal' ELSE 'failed' END,attempt_count=attempt_count+1,run_at=now()+((CASE WHEN attempt_count+1>=8 THEN 0 ELSE 30*power(2,attempt_count) END)::int*interval '1 second'),last_error=$1 WHERE id=$2",
      [String(error.status || error.code || "issuance_failed"), rewardId],
    );
    throw error;
  }
}

export async function openReferralReview(
  c,
  referralId,
  checkoutId,
  reason,
  evidence,
  actor,
) {
  const referral = await c.query(
    "SELECT * FROM referrals WHERE id=$1 FOR UPDATE",
    [referralId],
  );
  if (!referral.rows[0]) fail(404, "Referral not found");
  if (referral.rows[0].status !== "qualified")
    fail(409, "Only qualified referrals can be reviewed");
  if (referral.rows[0].qualifying_checkout_id !== checkoutId)
    fail(409, "Checkout does not match the qualifying referral");
  const existing = await c.query(
    "SELECT * FROM referral_review_cases WHERE referral_id=$1 AND status='open'",
    [referralId],
  );
  if (existing.rows[0]) return existing.rows[0];
  const caseId = id();
  const inserted = await c.query(
    "INSERT INTO referral_review_cases(id,referral_id,checkout_id,reason,evidence,opened_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *",
    [
      caseId,
      referralId,
      checkoutId,
      reason,
      evidence || {},
      actor?.id || null,
    ],
  );
  await c.query(
    "UPDATE referrals SET review_status='open',updated_at=now() WHERE id=$1",
    [referralId],
  );
  await c.query(
    "UPDATE user_referral_profiles SET issuance_hold=true WHERE user_id=$1",
    [referral.rows[0].referrer_user_id],
  );
  if (inserted.rows[0]) {
    await audit(
      c,
      actor,
      "referral.review.opened",
      "ReferralReview",
      inserted.rows[0].id,
    );
    return inserted.rows[0];
  }
  const found = await c.query(
    "SELECT * FROM referral_review_cases WHERE referral_id=$1 AND status='open'",
    [referralId],
  );
  return found.rows[0];
}

export async function openReferralReviewForCheckout(
  c,
  checkoutId,
  reason,
  evidence,
  actor,
) {
  const referral = await c.query(
    "SELECT id FROM referrals WHERE qualifying_checkout_id=$1 AND status='qualified'",
    [checkoutId],
  );
  if (!referral.rows[0]) return null;
  return openReferralReview(
    c,
    referral.rows[0].id,
    checkoutId,
    reason,
    evidence,
    actor,
  );
}

export async function decideReferralReview(c, referralId, body, actor) {
  const referral = await c.query(
    "SELECT * FROM referrals WHERE id=$1 FOR UPDATE",
    [referralId],
  );
  if (!referral.rows[0]) fail(404, "Referral not found");
  const review = await c.query(
    "SELECT * FROM referral_review_cases WHERE id=$1 AND referral_id=$2 FOR UPDATE",
    [body.case_id, referralId],
  );
  if (!review.rows[0]) fail(404, "Review case not found");
  const existing = await c.query(
    "SELECT * FROM referral_review_decisions WHERE case_id=$1",
    [body.case_id],
  );
  if (existing.rows[0]) return existing.rows[0];
  if (review.rows[0].status !== "open")
    fail(409, "Review case is already closed");

  let couponDisposition = body.coupon_disposition;
  if (body.reward_ids?.length) {
    let unable = false;
    for (const rewardId of body.reward_ids) {
      const reward = await c.query(
        "SELECT * FROM referral_rewards WHERE id=$1 AND user_id IN ($2,$3) FOR UPDATE",
        [
          rewardId,
          referral.rows[0].referrer_user_id,
          referral.rows[0].referred_user_id,
        ],
      );
      if (!reward.rows[0]) fail(404, "Affected reward not found");
      if (!reward.rows[0].promo_code_id) continue;
      const promo = await record(
        c,
        "PromoCode",
        reward.rows[0].promo_code_id,
        true,
      );
      if (couponDisposition === "revoked" && (promo.current_usage || 0) === 0) {
        promo.is_active = false;
        await put(c, "PromoCode", promo);
        await c.query(
          "UPDATE referral_rewards SET status='revoked' WHERE id=$1",
          [rewardId],
        );
      } else if (
        couponDisposition === "revoked" &&
        (promo.current_usage || 0) > 0
      ) {
        unable = true;
        await c.query(
          "UPDATE referral_rewards SET status='unable_to_revoke' WHERE id=$1",
          [rewardId],
        );
      } else if (couponDisposition === "unable_to_revoke") {
        unable = true;
        await c.query(
          "UPDATE referral_rewards SET status='unable_to_revoke' WHERE id=$1",
          [rewardId],
        );
      }
    }
    if (unable) couponDisposition = "unable_to_revoke";
  }

  const decisionId = id();
  const inserted = await c.query(
    "INSERT INTO referral_review_decisions(id,case_id,reviewer_id,decision,rationale,qualification_retained,coupon_disposition,milestone_count_adjusted,future_issuance_resumed,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(case_id) DO NOTHING RETURNING *",
    [
      decisionId,
      body.case_id,
      actor.id,
      body.decision,
      body.rationale,
      body.decision === "retain",
      couponDisposition,
      body.milestone_count_adjusted,
      body.future_issuance_resumed,
      body.idempotency_key,
    ],
  );
  if (!inserted.rows[0]) {
    const found = await c.query(
      "SELECT * FROM referral_review_decisions WHERE case_id=$1",
      [body.case_id],
    );
    return found.rows[0];
  }
  await c.query(
    "UPDATE referral_review_cases SET status='closed',closed_at=now() WHERE id=$1",
    [body.case_id],
  );
  await c.query(
    "UPDATE referrals SET status=$1,review_status='closed',counted_for_milestones=$2,updated_at=now() WHERE id=$3",
    [
      body.decision === "retain" ? "qualified" : "reversed",
      body.decision === "retain" || !body.milestone_count_adjusted,
      referralId,
    ],
  );
  await c.query(
    "UPDATE user_referral_profiles SET issuance_hold=$1 WHERE user_id=$2",
    [body.decision === "reverse" && !body.future_issuance_resumed, referral.rows[0].referrer_user_id],
  );
  await audit(c, actor, "referral.review.decided", "ReferralReview", body.case_id);
  return inserted.rows[0];
}

export async function customerReferralSummary(c, userId, frontendUrl) {
  await ensureReferralProfile(c, userId);
  const profile = await c.query(
    "SELECT * FROM user_referral_profiles WHERE user_id=$1",
    [userId],
  );
  const referrals = await c.query(
    "SELECT status,review_status,counted_for_milestones FROM referrals WHERE referrer_user_id=$1",
    [userId],
  );
  const campaign = await campaignFor(c);
  const qualified = referrals.rows.filter((r) => r.status === "qualified");
  const pending = referrals.rows.filter((r) => r.status === "pending");
  const milestoneCount = referrals.rows.filter(
    (r) =>
      r.counted_for_milestones &&
      r.review_status !== "open" &&
      (r.status === "qualified" || r.status === "reversed"),
  ).length;
  const milestones = campaign.rows[0]?.milestones || [1, 3, 5, 10];
  const rewards = await customerRewards(c, userId);
  const issuedMilestones = new Set(
    rewards
      .filter((r) => r.reward_type === "milestone" && r.status === "issued")
      .map((r) => r.milestone_count),
  );
  return {
    referral_code: profile.rows[0].referral_code,
    share_link:
      frontendUrl.replace(/\/$/, "") +
      "/Login?mode=signup&ref=" +
      encodeURIComponent(profile.rows[0].referral_code),
    qualified_count: qualified.length,
    pending_count: pending.length,
    milestone_count: milestoneCount,
    next_milestone:
      milestones.find((milestone) => milestone > milestoneCount) || null,
    milestones: milestones.map((milestone) => ({
      count: milestone,
      issued: issuedMilestones.has(milestone),
    })),
    rewards,
  };
}

export async function customerRewards(c, userId) {
  const result = await c.query(
    "SELECT r.*,e.payload AS coupon FROM referral_rewards r LEFT JOIN entity_records e ON e.entity_type='PromoCode' AND e.id=r.promo_code_id WHERE r.user_id=$1 ORDER BY r.created_at,r.id",
    [userId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    reward_type: row.reward_type,
    milestone_count: row.milestone_count,
    status: row.status,
    issued_at: row.issued_at,
    code: row.coupon?.code || null,
    discount_value: row.coupon?.discount_value || null,
    min_order_amount: row.coupon?.min_order_amount || null,
    valid_until: row.coupon?.valid_until || null,
    coupon_active: row.coupon?.is_active || false,
  }));
}

export function referralRoutes(db, auth, config) {
  const r = Router();
  const superAdminEmail = String(
    config.SUPER_ADMIN_EMAIL || "foodanaija@gmail.com",
  ).toLowerCase().trim();
  const customerOnly = (req, res, next) => {
    const isSuperAdmin =
      req.user.role === "admin" &&
      String(req.user.email || "").toLowerCase() === superAdminEmail;
    if (req.user.role !== "customer" && !isSuperAdmin)
      fail(403, "Customer account required");
    next();
  };
  r.post("/validate", async (req, res) => {
    const b = z.object({ referral_code: codeSchema }).strict().parse(req.body);
    await tx(db, (c) =>
      validateReferralCode(c, b.referral_code, superAdminEmail),
    );
    res.json({ valid: true });
  });
  r.get("/me", auth, customerOnly, async (req, res) =>
    res.json(
      await tx(db, (c) =>
        customerReferralSummary(c, req.user.id, config.FRONTEND_URL),
      ),
    ),
  );
  r.get("/rewards", auth, customerOnly, async (req, res) =>
    res.json(await tx(db, (c) => customerRewards(c, req.user.id))),
  );
  return r;
}

export function adminReferralRoutes(db) {
  const r = Router();
  r.get("/reviews", async (req, res) => {
    const result = await db.query(
      "SELECT c.*,r.referrer_user_id,r.referred_user_id,r.status AS referral_status,r.qualifying_checkout_id,ch.status AS checkout_status,ch.provider_transaction_id,p.verified_at AS payment_verified_at FROM referral_review_cases c JOIN referrals r ON r.id=c.referral_id JOIN checkouts ch ON ch.id=c.checkout_id LEFT JOIN payments p ON p.checkout_id=ch.id WHERE c.status='open' ORDER BY c.opened_at,c.id",
    );
    const reviews = [];
    for (const review of result.rows) {
      const rewards = await db.query(
        "SELECT rr.id,rr.reward_type,rr.milestone_count,rr.status,rr.issued_at,e.payload->>'code' AS code,e.payload->>'is_active' AS coupon_active,e.payload->>'current_usage' AS coupon_usage FROM referral_rewards rr LEFT JOIN entity_records e ON e.entity_type='PromoCode' AND e.id=rr.promo_code_id WHERE rr.user_id IN($1,$2) ORDER BY rr.created_at,rr.id",
        [review.referrer_user_id, review.referred_user_id],
      );
      reviews.push({ ...review, rewards: rewards.rows });
    }
    res.json(reviews);
  });
  r.post("/:id/review/open", async (req, res) => {
    const b = z
      .object({
        checkout_id: z.string().min(1),
        reason: z.string().min(3).max(500),
        evidence: z.record(z.any()).optional(),
      })
      .strict()
      .parse(req.body);
    const result = await tx(db, (c) =>
      openReferralReview(
        c,
        req.params.id,
        b.checkout_id,
        b.reason,
        b.evidence,
        req.user,
      ),
    );
    res.status(201).json(result);
  });
  r.post("/:id/review", async (req, res) => {
    const b = z
      .object({
        case_id: z.string().min(1),
        decision: z.enum(["retain", "reverse"]),
        rationale: z.string().min(3).max(2000),
        coupon_disposition: z.enum([
          "retained",
          "revoked",
          "unable_to_revoke",
        ]),
        reward_ids: z.array(z.string().min(1)).max(50).default([]),
        milestone_count_adjusted: z.boolean(),
        future_issuance_resumed: z.boolean(),
        idempotency_key: z.string().min(8).max(100),
      })
      .strict()
      .superRefine((value, ctx) => {
        if (
          value.coupon_disposition === "revoked" &&
          value.reward_ids.length === 0
        )
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Affected reward IDs required when revoking coupons",
            path: ["reward_ids"],
          });
      })
      .parse(req.body);
    const result = await tx(db, (c) =>
      decideReferralReview(c, req.params.id, b, req.user),
    );
    res.json(result);
  });
  return r;
}
