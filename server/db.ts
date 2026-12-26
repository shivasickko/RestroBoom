import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from './env.js';

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const dbPath = env.databasePath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  _db = db;
  return db;
}

export function setDbForTests(db: DatabaseSync) {
  initSchema(db);
  _db = db;
}

export function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      cuisine TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      gst_number TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#c2410c',
      currency TEXT NOT NULL DEFAULT 'INR',
      tax_rate_bps INTEGER NOT NULL DEFAULT 500,
      service_charge_bps INTEGER NOT NULL DEFAULT 0,
      plan TEXT NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter', 'pro', 'ultimate')),
      pos_analytics_addon INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trial', 'suspended', 'cancelled')),
      trial_ends_at TEXT,
      max_tables INTEGER NOT NULL DEFAULT 25,
      custom_domain TEXT NOT NULL DEFAULT '',
      opening_hours TEXT NOT NULL DEFAULT '10:00 AM – 11:00 PM',
      branch_group TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT REFERENCES restaurants(id) ON DELETE CASCADE,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'owner', 'manager', 'cashier', 'kitchen')),
      password_hash TEXT NOT NULL,
      pin_hash TEXT,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_secret_enc TEXT,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT REFERENCES restaurants(id) ON DELETE CASCADE,
      impersonated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      active_staff_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS restaurant_tables (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      code TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 4,
      token_version INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      scan_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (restaurant_id, code)
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
      image_url TEXT NOT NULL DEFAULT '',
      is_veg INTEGER NOT NULL DEFAULT 1,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      allergens TEXT NOT NULL DEFAULT '',
      prep_minutes INTEGER NOT NULL DEFAULT 15,
      modifiers_json TEXT NOT NULL DEFAULT '[]',
      available INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS promos (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      discount_bps INTEGER NOT NULL DEFAULT 1000,
      min_order_minor INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (restaurant_id, code)
    );

    CREATE TABLE IF NOT EXISTS invoice_counters (
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      fiscal_year TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (restaurant_id, fiscal_year)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      invoice_number TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      table_id TEXT REFERENCES restaurant_tables(id) ON DELETE SET NULL,
      table_label TEXT NOT NULL DEFAULT 'Counter',
      channel TEXT NOT NULL CHECK (channel IN ('qr', 'pos', 'takeaway')),
      status TEXT NOT NULL CHECK (status IN ('received', 'preparing', 'ready', 'served', 'voided')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
      payment_method TEXT NOT NULL DEFAULT 'pending' CHECK (payment_method IN ('pending', 'cash', 'upi', 'card', 'online', 'split')),
      subtotal_minor INTEGER NOT NULL,
      discount_minor INTEGER NOT NULL DEFAULT 0,
      discount_reason TEXT NOT NULL DEFAULT '',
      tax_minor INTEGER NOT NULL,
      service_charge_minor INTEGER NOT NULL DEFAULT 0,
      total_minor INTEGER NOT NULL,
      customer_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      preparing_at TEXT,
      ready_at TEXT,
      served_at TEXT,
      UNIQUE (restaurant_id, invoice_number),
      UNIQUE (restaurant_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id TEXT REFERENCES menu_items(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      modifier_price_minor INTEGER NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      modifiers_json TEXT NOT NULL DEFAULT '[]',
      line_total_minor INTEGER NOT NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      table_id TEXT REFERENCES restaurant_tables(id) ON DELETE SET NULL,
      table_label TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('waiter', 'bill', 'water')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT,
      actor_user_id TEXT,
      actor_name TEXT NOT NULL DEFAULT 'system',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Enforce append-only immutability on audit_logs at the database engine level
    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be updated');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be deleted');
    END;

    CREATE INDEX IF NOT EXISTS idx_orders_rest_created ON orders (restaurant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_rest_status ON orders (restaurant_id, status);
    CREATE INDEX IF NOT EXISTS idx_order_items_rest_order ON order_items (restaurant_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_menu_items_rest_cat ON menu_items (restaurant_id, category_id);
    CREATE INDEX IF NOT EXISTS idx_audit_rest_created ON audit_logs (restaurant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions (token_hash);
  `);
}
