import { test } from "node:test";
import assert from "node:assert/strict";
import { database } from "./helpers.js";
import { tx } from "../src/db.js";
import { id } from "../src/util.js";
import {
  createReferralAttribution,
  decideReferralReview,
  ensureReferralProfile,
  ensureWelcomeReward,
  issueReferralReward,
  openReferralReview,
  qualifyReferral,
  validateReferralCode,
} from "../src/referrals.js";

async function addUser(db, email, role = "customer") {
  const userId = id();
  await db.query(
    "INSERT INTO users(id,email,password_hash,full_name,verified,role) VALUES($1,$2,'hash','Test',true,$3)",
    [userId, email, role],
  );
  return userId;
}

test("referral attribution, durable rewards and review decisions", async () => {
  const db = await database();
  try {
    const referrerId = await addUser(db, "referrer@example.test");
    const referredId = await addUser(db, "referred@example.test");
    let referrerCode;
    await tx(db, async (c) => {
      const referrerProfile = await ensureReferralProfile(c, referrerId);
      referrerCode = referrerProfile.referral_code;
      assert.match(referrerCode, /^[A-Z0-9]{8}$/);
      await ensureReferralProfile(c, referredId);
      await createReferralAttribution(c, referredId, referrerCode);
      await ensureWelcomeReward(c, referredId);
      await ensureWelcomeReward(c, referredId);
    });
    const restaurantId = await addUser(
      db,
      "restaurant-referrer@example.test",
      "restaurant",
    );
    const restaurantCode = await tx(
      db,
      async (c) => (await ensureReferralProfile(c, restaurantId)).referral_code,
    );
    await assert.rejects(
      tx(db, (c) => validateReferralCode(c, restaurantCode)),
      { status: 422, message: "Invalid referral code" },
    );
    const superAdminId = await addUser(
      db,
      "foodanaija@gmail.com",
      "admin",
    );
    const superAdminCode = await tx(
      db,
      async (c) => (await ensureReferralProfile(c, superAdminId)).referral_code,
    );
    await assert.rejects(
      tx(db, (c) => validateReferralCode(c, superAdminCode)),
      { status: 422, message: "Invalid referral code" },
    );
    assert.equal(
      await tx(db, (c) =>
        validateReferralCode(c, superAdminCode, "foodanaija@gmail.com"),
      ),
      superAdminId,
    );
    await assert.rejects(
      tx(db, (c) => validateReferralCode(c, "TOOLONG123")),
      (error) => error.name === "ZodError",
    );

    const welcome = await db.query(
      "SELECT * FROM referral_rewards WHERE user_id=$1 AND reward_type='welcome'",
      [referredId],
    );
    assert.equal(welcome.rows.length, 1);
    assert.equal(welcome.rows[0].status, "pending");
    await issueReferralReward(db, welcome.rows[0].id);
    const issuedWelcome = await db.query(
      "SELECT r.*,e.payload AS coupon FROM referral_rewards r JOIN entity_records e ON e.entity_type='PromoCode' AND e.id=r.promo_code_id WHERE r.id=$1",
      [welcome.rows[0].id],
    );
    assert.equal(issuedWelcome.rows[0].status, "issued");
    assert.equal(issuedWelcome.rows[0].coupon.assigned_user_id, referredId);
    assert.equal(issuedWelcome.rows[0].coupon.discount_value, 500);
    assert.equal(issuedWelcome.rows[0].coupon.min_order_amount, 3000);

    const checkoutId = id();
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot,status) VALUES($1,$2,'key','hash',$3,50000,'{}','paid')",
      [checkoutId, referredId, "tx-" + id()],
    );
    await tx(db, (c) =>
      qualifyReferral(c, { id: checkoutId, user_id: referredId }),
    );
    await tx(db, (c) =>
      qualifyReferral(c, { id: checkoutId, user_id: referredId }),
    );

    const referral = await db.query(
      "SELECT * FROM referrals WHERE referred_user_id=$1",
      [referredId],
    );
    assert.equal(referral.rows[0].status, "qualified");
    assert.equal(referral.rows[0].qualifying_checkout_id, checkoutId);

    const milestone = await db.query(
      "SELECT * FROM referral_rewards WHERE user_id=$1 AND reward_type='milestone'",
      [referrerId],
    );
    assert.equal(milestone.rows.length, 1);
    assert.equal(milestone.rows[0].milestone_count, 1);
    await issueReferralReward(db, milestone.rows[0].id);

    let reviewCase;
    await tx(db, async (c) => {
      reviewCase = await openReferralReview(
        c,
        referral.rows[0].id,
        checkoutId,
        "refund",
        { reference: "refund-1" },
        { id: referrerId },
      );
    });
    const decision = await tx(db, (c) =>
      decideReferralReview(
        c,
        referral.rows[0].id,
        {
          case_id: reviewCase.id,
          decision: "retain",
          rationale: "Payment evidence supports qualification.",
          coupon_disposition: "retained",
          reward_ids: [],
          milestone_count_adjusted: false,
          future_issuance_resumed: true,
          idempotency_key: "decision-1",
        },
        { id: referrerId },
      ),
    );
    assert.equal(decision.decision, "retain");
    const repeated = await tx(db, (c) =>
      decideReferralReview(
        c,
        referral.rows[0].id,
        {
          case_id: reviewCase.id,
          decision: "reverse",
          rationale: "Repeated request must not change the decision.",
          coupon_disposition: "revoked",
          reward_ids: [],
          milestone_count_adjusted: true,
          future_issuance_resumed: false,
          idempotency_key: "decision-2",
        },
        { id: referrerId },
      ),
    );
    assert.equal(repeated.id, decision.id);
    assert.equal(repeated.decision, "retain");

    const reversedId = await addUser(db, "reversed@example.test");
    let reversedWelcome;
    await tx(db, async (c) => {
      await ensureReferralProfile(c, reversedId);
      await createReferralAttribution(c, reversedId, referrerCode);
      reversedWelcome = await ensureWelcomeReward(c, reversedId);
    });
    await issueReferralReward(db, reversedWelcome.id);
    const reversedCheckoutId = id();
    await db.query(
      "INSERT INTO checkouts(id,user_id,idempotency_key,request_hash,tx_ref,amount_minor,snapshot,status) VALUES($1,$2,'key-2','hash',$3,50000,'{}','paid')",
      [reversedCheckoutId, reversedId, "tx-" + id()],
    );
    await tx(db, (c) =>
      qualifyReferral(c, { id: reversedCheckoutId, user_id: reversedId }),
    );
    const reversedReferral = await db.query(
      "SELECT * FROM referrals WHERE referred_user_id=$1",
      [reversedId],
    );
    let reversedCase;
    await tx(db, async (c) => {
      reversedCase = await openReferralReview(
        c,
        reversedReferral.rows[0].id,
        reversedCheckoutId,
        "chargeback",
        { reference: "chargeback-1" },
        { id: referrerId },
      );
    });
    await tx(db, (c) =>
      decideReferralReview(
        c,
        reversedReferral.rows[0].id,
        {
          case_id: reversedCase.id,
          decision: "reverse",
          rationale: "Chargeback evidence is conclusive.",
          coupon_disposition: "revoked",
          reward_ids: [reversedWelcome.id],
          milestone_count_adjusted: true,
          future_issuance_resumed: false,
          idempotency_key: "decision-3",
        },
        { id: referrerId },
      ),
    );
    const reversed = await db.query(
      "SELECT status,counted_for_milestones,review_status FROM referrals WHERE id=$1",
      [reversedReferral.rows[0].id],
    );
    assert.equal(reversed.rows[0].status, "reversed");
    assert.equal(reversed.rows[0].counted_for_milestones, false);
    assert.equal(reversed.rows[0].review_status, "closed");
    const revoked = await db.query(
      "SELECT status,promo_code_id FROM referral_rewards WHERE id=$1",
      [reversedWelcome.id],
    );
    assert.equal(revoked.rows[0].status, "revoked");
    const revokedPromo = await db.query(
      "SELECT payload FROM entity_records WHERE entity_type='PromoCode' AND id=$1",
      [revoked.rows[0].promo_code_id],
    );
    assert.equal(revokedPromo.rows[0].payload.is_active, false);
  } finally {
    await db.end();
  }
});
