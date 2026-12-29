ALTER TABLE orders ADD COLUMN IF NOT EXISTS legacy_imported boolean NOT NULL DEFAULT false;
-- Preserve simultaneous assignments that existed in the exported app, while
-- retaining the single-active-delivery constraint for every newly created order.
DROP INDEX IF EXISTS one_active_delivery_per_rider;
CREATE UNIQUE INDEX one_active_delivery_per_rider ON orders(rider_id)
 WHERE rider_id IS NOT NULL AND delivery_status IN ('assigned','picked_up','on_the_way') AND status='accepted' AND NOT legacy_imported;
ALTER TABLE entity_records ADD COLUMN IF NOT EXISTS imported_at timestamptz;
CREATE TABLE IF NOT EXISTS store_restore_runs (
 source_hash text PRIMARY KEY, completed_at timestamptz, summary jsonb NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS imported_profiles (
 id text PRIMARY KEY,email text UNIQUE NOT NULL CHECK(email=lower(email)),payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
