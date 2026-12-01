ALTER TABLE seller_payout_accounts ADD COLUMN bank_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN bank_verified_at TEXT;
ALTER TABLE profiles ADD COLUMN verified_legal_name TEXT;
