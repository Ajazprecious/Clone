DO $$
DECLARE
 profile record;
 candidate text;
BEGIN
 FOR profile IN
  SELECT user_id FROM user_referral_profiles ORDER BY user_id
 LOOP
  LOOP
   candidate := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
   EXIT WHEN NOT EXISTS (
    SELECT 1 FROM user_referral_profiles
    WHERE referral_code=candidate AND user_id<>profile.user_id
   );
  END LOOP;
  UPDATE user_referral_profiles
  SET referral_code=candidate
  WHERE user_id=profile.user_id;
 END LOOP;
END $$;

ALTER TABLE user_referral_profiles
 ADD CONSTRAINT user_referral_codes_eight_alphanumeric
 CHECK(referral_code ~ '^[A-Z0-9]{8}$');
