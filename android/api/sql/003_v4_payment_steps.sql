CREATE TABLE IF NOT EXISTS checkout_payment_attempts (
 checkout_id text PRIMARY KEY REFERENCES checkouts(id),
 method text NOT NULL CHECK(method IN ('card','bank_transfer','ussd')),
 customer_id text NOT NULL,
 virtual_account_id text,
 charge_id text UNIQUE,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS checkout_payment_attempts_customer ON checkout_payment_attempts(customer_id);
