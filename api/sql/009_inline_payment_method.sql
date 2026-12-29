ALTER TABLE checkout_payment_attempts
  DROP CONSTRAINT IF EXISTS checkout_payment_attempts_method_check;

ALTER TABLE checkout_payment_attempts
  ADD CONSTRAINT checkout_payment_attempts_method_check
  CHECK (method IN ('card', 'bank_transfer', 'ussd', 'hosted_checkout', 'inline'));
