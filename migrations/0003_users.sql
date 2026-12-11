CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    google_id TEXT UNIQUE,
    name TEXT,
    last_login_method TEXT,
    avatar_data BYTEA,
    avatar_content_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    -- What the account checks, chosen once in Settings (dashboard):
    -- 'suppliers' (Vendors, Watched suppliers) or 'merchants' (banks and
    -- payment companies: Merchants). NULL = not chosen yet: the dashboard
    -- asks for it. Team members follow their team owner's choice.
    checks_for TEXT CHECK (checks_for IN ('suppliers', 'merchants'))
);
