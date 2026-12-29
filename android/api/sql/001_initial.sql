CREATE TABLE IF NOT EXISTS entity_records (
 entity_type text NOT NULL, id text NOT NULL, payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_type,id));
CREATE INDEX IF NOT EXISTS entities_payload ON entity_records USING gin(payload);
CREATE INDEX IF NOT EXISTS entities_date ON entity_records(entity_type,created_at DESC,id);
CREATE INDEX IF NOT EXISTS entities_restaurant ON entity_records(entity_type,(payload->>'restaurant_id'));
CREATE INDEX IF NOT EXISTS entities_customer ON entity_records(entity_type,(payload->>'customer_email'));
CREATE INDEX IF NOT EXISTS entities_owner ON entity_records(entity_type,(lower(payload->>'owner_email')));
CREATE TABLE IF NOT EXISTS users (
 id text PRIMARY KEY, email text UNIQUE NOT NULL CHECK(email=lower(email)), password_hash text,
 full_name text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', role text NOT NULL DEFAULT 'customer'
 CHECK(role IN ('customer','restaurant','rider','admin')), verified boolean NOT NULL DEFAULT false,
 disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS auth_tokens (
 token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), purpose text NOT NULL,
 expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE IF NOT EXISTS checkouts (
 id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), idempotency_key text NOT NULL,
 request_hash text NOT NULL, tx_ref text UNIQUE NOT NULL, amount_minor bigint NOT NULL CHECK(amount_minor>0),
 currency text NOT NULL DEFAULT 'NGN', status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','expired')),
 snapshot jsonb NOT NULL, promo_id text, expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,idempotency_key));
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS provider_transaction_id text;
CREATE UNIQUE INDEX IF NOT EXISTS checkouts_provider_transaction_id
 ON checkouts(provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS payments (
 id text PRIMARY KEY, checkout_id text NOT NULL UNIQUE REFERENCES checkouts(id),
 provider_transaction_id text NOT NULL UNIQUE, amount_minor bigint NOT NULL CHECK(amount_minor>0),
 currency text NOT NULL, verified_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders (
 id text PRIMARY KEY, entity_type text NOT NULL CHECK(entity_type IN ('Order','DrinkOrder')),
 checkout_id text REFERENCES checkouts(id), customer_id text REFERENCES users(id), customer_email text NOT NULL,
 restaurant_id text, rider_id text,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','delivered','cancelled')),
 delivery_status text NOT NULL DEFAULT 'unassigned' CHECK(delivery_status IN ('unassigned','assigned','picked_up','on_the_way','delivered')),
 payment_status text NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','initiated','paid','failed')),
 total_minor bigint NOT NULL CHECK(total_minor>=0), payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(checkout_id,entity_type,restaurant_id));
CREATE INDEX IF NOT EXISTS orders_customer ON orders(lower(customer_email),created_at DESC,id);
CREATE INDEX IF NOT EXISTS orders_restaurant ON orders(restaurant_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_rider ON orders(rider_id,delivery_status);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_delivery_per_rider ON orders(rider_id)
 WHERE rider_id IS NOT NULL AND delivery_status IN ('assigned','picked_up','on_the_way') AND status='accepted';
CREATE TABLE IF NOT EXISTS promo_reservations (
 checkout_id text PRIMARY KEY REFERENCES checkouts(id), promo_id text NOT NULL, consumed boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS promo_reservation_lookup ON promo_reservations(promo_id);
CREATE TABLE IF NOT EXISTS jobs (
 id bigserial PRIMARY KEY, kind text NOT NULL, payload jsonb NOT NULL, dedupe_key text UNIQUE,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','dead')),
 attempts integer NOT NULL DEFAULT 0, run_at timestamptz NOT NULL DEFAULT now(), locked_at timestamptz,
 last_error text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS jobs_pending ON jobs(state,run_at);
CREATE TABLE IF NOT EXISTS webhook_events (
 id text PRIMARY KEY, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_log (
 id bigserial PRIMARY KEY, actor_id text, action text NOT NULL, entity_type text, entity_id text,
 at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS uploads (
 id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id), filename text NOT NULL UNIQUE,
 mime text NOT NULL, size_bytes integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

CREATE INDEX IF NOT EXISTS checkouts_state_date ON checkouts(status,created_at);
CREATE INDEX IF NOT EXISTS promo_code_lookup ON entity_records(upper(payload->>'code')) WHERE entity_type='PromoCode';
CREATE UNIQUE INDEX IF NOT EXISTS one_drink_group_per_checkout ON orders(checkout_id) WHERE entity_type='DrinkOrder' AND checkout_id IS NOT NULL;
