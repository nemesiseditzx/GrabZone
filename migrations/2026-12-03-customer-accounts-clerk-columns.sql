-- Additive only. Upgrades the legacy customer_accounts table (email, phone, first_name...)
-- to the Clerk + GrabPoints linking schema. Safe to skip a statement that reports "duplicate column".
ALTER TABLE customer_accounts ADD COLUMN verified_email TEXT;
ALTER TABLE customer_accounts ADD COLUMN verified_phone TEXT;
ALTER TABLE customer_accounts ADD COLUMN rewards_member_id TEXT;
ALTER TABLE customer_accounts ADD COLUMN rewards_phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_email_unique ON customer_accounts(verified_email) WHERE verified_email IS NOT NULL AND verified_email<>'';
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_phone_unique ON customer_accounts(verified_phone) WHERE verified_phone IS NOT NULL AND verified_phone<>'';
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_rewards_phone_unique ON customer_accounts(rewards_phone) WHERE rewards_phone IS NOT NULL AND rewards_phone<>'';
