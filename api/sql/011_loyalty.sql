CREATE TABLE IF NOT EXISTS customer_loyalty (
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 qualified_order_count integer NOT NULL DEFAULT 0 CHECK(qualified_order_count>=0),
 current_tier text NOT NULL DEFAULT 'Starter'
   CHECK(current_tier IN ('Starter','Bronze','Silver','Gold')),
 last_qualified_checkout_id text REFERENCES checkouts(id),
 tier_updated_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loyalty_checkout_qualifications (
 checkout_id text PRIMARY KEY REFERENCES checkouts(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 qualified_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS loyalty_checkout_user_lookup
 ON loyalty_checkout_qualifications(user_id,qualified_at);
