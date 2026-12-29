CREATE TABLE IF NOT EXISTS referral_campaigns (
 id text PRIMARY KEY,
 reward_amount_minor bigint NOT NULL CHECK(reward_amount_minor>0),
 min_order_minor bigint NOT NULL CHECK(min_order_minor>0),
 expiry_days integer NOT NULL CHECK(expiry_days>0),
 milestones integer[] NOT NULL,
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO referral_campaigns(
 id,reward_amount_minor,min_order_minor,expiry_days,milestones
) VALUES('default',50000,300000,30,'{1,3,5,10}'::integer[])
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_referral_profiles (
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 referral_code text NOT NULL UNIQUE,
 issuance_hold boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO user_referral_profiles(user_id,referral_code)
SELECT id,'RF'||upper(substr(replace(id,'-',''),1,16))
FROM users
ON CONFLICT(user_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS referrals (
 id text PRIMARY KEY,
 referrer_user_id text NOT NULL REFERENCES users(id),
 referred_user_id text NOT NULL UNIQUE REFERENCES users(id),
 referral_code text NOT NULL,
 status text NOT NULL DEFAULT 'pending'
   CHECK(status IN ('pending','qualified','reversed')),
 qualifying_checkout_id text REFERENCES checkouts(id),
 qualified_at timestamptz,
 review_status text NOT NULL DEFAULT 'none'
   CHECK(review_status IN ('none','open','closed')),
 counted_for_milestones boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(referrer_user_id<>referred_user_id)
);

CREATE INDEX IF NOT EXISTS referrals_referrer_summary
 ON referrals(referrer_user_id,status,counted_for_milestones,created_at);
CREATE INDEX IF NOT EXISTS referrals_qualification_lookup
 ON referrals(referred_user_id,status,qualifying_checkout_id);

CREATE TABLE IF NOT EXISTS referral_review_cases (
 id text PRIMARY KEY,
 referral_id text NOT NULL REFERENCES referrals(id),
 checkout_id text NOT NULL REFERENCES checkouts(id),
 reason text NOT NULL,
 evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
 status text NOT NULL DEFAULT 'open'
   CHECK(status IN ('open','closed')),
 opened_by text REFERENCES users(id),
 opened_at timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_review_per_referral
 ON referral_review_cases(referral_id) WHERE status='open';
CREATE INDEX IF NOT EXISTS referral_review_queue
 ON referral_review_cases(status,opened_at,referral_id);

CREATE TABLE IF NOT EXISTS referral_review_decisions (
 id text PRIMARY KEY,
 case_id text NOT NULL UNIQUE REFERENCES referral_review_cases(id),
 reviewer_id text NOT NULL REFERENCES users(id),
 decision text NOT NULL CHECK(decision IN ('retain','reverse')),
 rationale text NOT NULL,
 qualification_retained boolean NOT NULL,
 coupon_disposition text NOT NULL
   CHECK(coupon_disposition IN ('retained','revoked','unable_to_revoke')),
 milestone_count_adjusted boolean NOT NULL,
 future_issuance_resumed boolean NOT NULL,
 idempotency_key text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,idempotency_key)
);

CREATE TABLE IF NOT EXISTS referral_rewards (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id),
 referral_id text REFERENCES referrals(id),
 reward_type text NOT NULL CHECK(reward_type IN ('welcome','milestone')),
 milestone_count integer,
 promo_code_entity_type text NOT NULL DEFAULT 'PromoCode',
 promo_code_id text,
 status text NOT NULL DEFAULT 'pending'
   CHECK(status IN ('pending','issued','failed','terminal','revoked','unable_to_revoke')),
 attempt_count integer NOT NULL DEFAULT 0,
 run_at timestamptz NOT NULL DEFAULT now(),
 last_error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 issued_at timestamptz,
 CHECK(
   (reward_type='welcome' AND milestone_count IS NULL)
   OR
   (reward_type='milestone' AND milestone_count IN (1,3,5,10))
 ),
 FOREIGN KEY(promo_code_entity_type,promo_code_id)
   REFERENCES entity_records(entity_type,id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_welcome_reward_per_user
 ON referral_rewards(user_id) WHERE reward_type='welcome';
CREATE UNIQUE INDEX IF NOT EXISTS one_reward_per_milestone
 ON referral_rewards(user_id,milestone_count)
 WHERE reward_type='milestone';
CREATE UNIQUE INDEX IF NOT EXISTS one_coupon_per_referral_reward
 ON referral_rewards(promo_code_id) WHERE promo_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS referral_rewards_pending
 ON referral_rewards(status,run_at);

CREATE UNIQUE INDEX IF NOT EXISTS promo_code_unique
 ON entity_records(upper(payload->>'code')) WHERE entity_type='PromoCode';
