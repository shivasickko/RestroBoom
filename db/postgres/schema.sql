-- RestroBoom Production PostgreSQL Schema with Row-Level Security (RLS)
-- Compatible with PostgreSQL 15+, Supabase, Neon, AWS RDS, and Cloudflare Hyperdrive
-- Every tenant-owned row carries restaurant_id and is enforced by BOTH application code AND RLS.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Set session tenant context per request inside a transaction:
--   SET LOCAL app.current_restaurant_id = '<uuid>';
--   SET LOCAL app.is_super_admin = 'false';

CREATE TABLE restaurants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  name TEXT NOT NULL,
  tagline TEXT DEFAULT '',
  cuisine TEXT DEFAULT '',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  gst_number TEXT DEFAULT '',
  logo_url TEXT DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#c2410c',
  currency TEXT NOT NULL DEFAULT 'INR',
  tax_rate_bps INTEGER NOT NULL DEFAULT 500,        -- 5.00% GST = 500 basis points
  service_charge_bps INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'pro', 'ultimate')),
  pos_analytics_addon BOOLEAN NOT NULL DEFAULT FALSE,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trial', 'suspended', 'cancelled')),
  trial_ends_at TIMESTAMPTZ,
  max_tables INTEGER NOT NULL DEFAULT 25,
  custom_domain TEXT DEFAULT '',
  opening_hours TEXT DEFAULT '10:00 AM - 11:00 PM',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'owner', 'manager', 'cashier', 'kitchen')),
  password_hash TEXT NOT NULL,          -- scrypt$salt$hash
  pin_hash TEXT,                        -- scrypt$salt$hash for fast counter switching
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc TEXT,                  -- AES-256-GCM encrypted Base32 TOTP secret
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT UNIQUE NOT NULL,      -- SHA-256 of raw HTTP-only cookie token
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
  impersonated_by UUID REFERENCES users(id),
  active_staff_id UUID REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  code TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4,
  token_version INTEGER NOT NULL DEFAULT 1, -- bump to invalidate leaked QR code
  active BOOLEAN NOT NULL DEFAULT TRUE,
  scan_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (restaurant_id, code)
);

CREATE TABLE menu_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0), -- integer paise/cents
  image_url TEXT DEFAULT '',
  is_veg BOOLEAN NOT NULL DEFAULT TRUE,
  is_bestseller BOOLEAN NOT NULL DEFAULT FALSE,
  allergens TEXT DEFAULT '',
  prep_minutes INTEGER NOT NULL DEFAULT 15,
  modifiers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE invoice_counters (
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  fiscal_year TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (restaurant_id, fiscal_year)
);

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  table_id UUID REFERENCES restaurant_tables(id) ON DELETE SET NULL,
  table_label TEXT NOT NULL DEFAULT 'Counter',
  channel TEXT NOT NULL CHECK (channel IN ('qr', 'pos', 'takeaway')),
  status TEXT NOT NULL CHECK (status IN ('received', 'preparing', 'ready', 'served', 'voided')),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  payment_method TEXT NOT NULL DEFAULT 'pending' CHECK (payment_method IN ('pending', 'cash', 'upi', 'card', 'online', 'split')),
  subtotal_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT DEFAULT '',
  tax_minor INTEGER NOT NULL,
  service_charge_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL,
  customer_name TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by_user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  preparing_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  served_at TIMESTAMPTZ,
  UNIQUE (restaurant_id, invoice_number),
  UNIQUE (restaurant_id, idempotency_key)
);

CREATE TABLE order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  modifier_price_minor INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  modifiers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  line_total_minor INTEGER NOT NULL,
  notes TEXT DEFAULT ''
);

CREATE TABLE service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id UUID REFERENCES restaurant_tables(id) ON DELETE SET NULL,
  table_label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('waiter', 'bill', 'water')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID,
  actor_user_id UUID,
  actor_name TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Make audit_logs strictly append-only (tamper-evident)
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- Indexes for fast analytics & tenant queries
CREATE INDEX idx_orders_rest_created ON orders (restaurant_id, created_at DESC);
CREATE INDEX idx_orders_rest_status ON orders (restaurant_id, status);
CREATE INDEX idx_order_items_rest_order ON order_items (restaurant_id, order_id);
CREATE INDEX idx_menu_items_rest_cat ON menu_items (restaurant_id, category_id);
CREATE INDEX idx_audit_rest_created ON audit_logs (restaurant_id, created_at DESC);

-- Enable Row-Level Security (RLS) on every tenant table
ALTER TABLE restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_counters ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'restaurant_tables','menu_categories','menu_items',
    'orders','order_items','service_requests','invoice_counters'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I
       USING (
         current_setting(''app.is_super_admin'', true) = ''true''
         OR restaurant_id::text = current_setting(''app.current_restaurant_id'', true)
       )
       WITH CHECK (
         current_setting(''app.is_super_admin'', true) = ''true''
         OR restaurant_id::text = current_setting(''app.current_restaurant_id'', true)
       );',
      tbl, tbl
    );
  END LOOP;
END $$;
