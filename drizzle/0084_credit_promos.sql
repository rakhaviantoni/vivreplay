CREATE TABLE IF NOT EXISTS credit_promo_codes (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'EVENT',
  partner_profile_id TEXT,
  partner_name TEXT,
  min_amount INTEGER NOT NULL DEFAULT 100000,
  bonus_percent REAL NOT NULL DEFAULT 5,
  max_bonus INTEGER NOT NULL DEFAULT 10000,
  partner_bounty INTEGER NOT NULL DEFAULT 0,
  partner_percent REAL NOT NULL DEFAULT 0,
  partner_max_bounty INTEGER NOT NULL DEFAULT 10000,
  first_topup_only INTEGER NOT NULL DEFAULT 1,
  auto_apply INTEGER NOT NULL DEFAULT 0,
  max_uses_per_user INTEGER NOT NULL DEFAULT 1,
  max_total_uses INTEGER,
  total_uses INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS credit_promo_redemptions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  bonus_amount INTEGER NOT NULL DEFAULT 0,
  partner_profile_id TEXT,
  partner_commission INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_credit_promo_redemptions_code ON credit_promo_redemptions(code, profile_id);
CREATE INDEX IF NOT EXISTS idx_credit_promo_redemptions_partner ON credit_promo_redemptions(partner_profile_id, created_at DESC);
