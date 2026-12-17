-- Speeds up the Scam reports list: for a vendor or merchant report it
-- looks up the website from that seller's newest onboarding check.
-- Only adds an index: no data is changed or removed.
CREATE INDEX IF NOT EXISTS idx_onboarding_checks_seller
    ON onboarding_checks(seller_id, updated_at DESC);
