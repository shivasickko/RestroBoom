import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { writeAuditLog } from '../audit.js';
import {
  buildOtpAuthUri,
  decryptAtRest,
  encryptAtRest,
  generateId,
  generateSessionToken,
  generateTotpSecret,
  hashSecret,
  hashSessionToken,
  verifySecret,
  verifyTotpCode,
} from '../crypto.js';
import { getDb } from '../db.js';
import { env } from '../env.js';
import { getClientIp, rateLimit, requireAuth, SESSION_COOKIE_NAME } from '../middleware.js';
import { getEffectiveCapabilities, PLAN_DEFINITIONS, type PlanId } from '../plans.js';

export const authRoutes = new Hono();

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function issueSessionCookie(c: Parameters<typeof setCookie>[0], rawToken: string) {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: env.cookieSecure,
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

function loadMePayload(session: {
  sessionId: string;
  user: { id: string; email: string; name: string; role: string; restaurantId: string | null; mfaEnabled: boolean };
  activeStaff: { id: string; email: string; name: string; role: string; restaurantId: string | null; mfaEnabled: boolean };
  restaurantId: string | null;
  impersonatedBy: string | null;
}) {
  const db = getDb();
  let restaurant: Record<string, unknown> | null = null;
  let capabilities = null;
  if (session.restaurantId) {
    const row = db
      .prepare(`SELECT id, slug, name, tagline, cuisine, address, phone, gst_number, accent_color, currency, tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, billing_cycle, status, max_tables, custom_domain, opening_hours, branch_group FROM restaurants WHERE id = ?`)
      .get(session.restaurantId) as Record<string, unknown> | undefined;
    if (row) {
      const plan = row.plan as PlanId;
      const addon = Boolean(row.pos_analytics_addon);
      capabilities = getEffectiveCapabilities(plan, addon);
      restaurant = {
        id: row.id,
        slug: row.slug,
        name: row.name,
        tagline: row.tagline,
        cuisine: row.cuisine,
        address: row.address,
        phone: row.phone,
        gstNumber: row.gst_number,
        accentColor: row.accent_color,
        currency: row.currency,
        taxRateBps: row.tax_rate_bps,
        serviceChargeBps: row.service_charge_bps,
        plan,
        posAnalyticsAddon: addon,
        billingCycle: row.billing_cycle,
        status: row.status,
        maxTables: row.max_tables,
        customDomain: row.custom_domain,
        openingHours: row.opening_hours,
        branchGroup: row.branch_group,
      };
    }
  }
  return {
    user: session.user,
    activeStaff: session.activeStaff,
    impersonatedBy: session.impersonatedBy,
    restaurant,
    capabilities,
  };
}

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(200),
  mfaCode: z.string().max(12).optional(),
});

authRoutes.post('/login', rateLimit({ name: 'auth-login', limit: 20, windowMs: 60_000 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Please enter a valid email and password.' }, 400);

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db
    .prepare(`SELECT id, restaurant_id, email, name, role, password_hash, mfa_enabled, mfa_secret_enc, failed_login_attempts, locked_until, active FROM users WHERE email = ?`)
    .get(email) as Record<string, unknown> | undefined;

  if (!user || !user.active) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
    return c.json({ error: 'Account temporarily locked after failed attempts. Try again shortly.' }, 423);
  }

  const valid = verifySecret(parsed.data.password, String(user.password_hash));
  if (!valid) {
    const attempts = Number(user.failed_login_attempts || 0) + 1;
    const lockedUntil = attempts >= 5 ? new Date(Date.now() + 10 * 60_000).toISOString() : null;
    db.prepare(`UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`).run(
      attempts,
      lockedUntil,
      String(user.id)
    );
    writeAuditLog({
      restaurantId: user.restaurant_id ? String(user.restaurant_id) : null,
      actorUserId: String(user.id),
      actorName: String(user.name),
      actorRole: String(user.role),
      action: 'LOGIN_FAILED',
      entityType: 'user',
      entityId: String(user.id),
      metadata: { attempts, locked: Boolean(lockedUntil) },
      ipAddress: getClientIp(c),
    });
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  // Enforce TOTP MFA if enabled
  if (user.mfa_enabled && user.mfa_secret_enc) {
    if (!parsed.data.mfaCode) {
      return c.json({ mfaRequired: true, message: 'Enter your 6-digit authenticator code.' }, 202);
    }
    const secret = decryptAtRest(String(user.mfa_secret_enc));
    if (!verifyTotpCode(secret, parsed.data.mfaCode)) {
      return c.json({ error: 'Invalid 6-digit authenticator code.', mfaRequired: true }, 401);
    }
  }

  db.prepare(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?`).run(String(user.id));

  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const sessionId = generateId('ses');
  const restaurantId = user.restaurant_id ? String(user.restaurant_id) : null;

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, restaurant_id, active_staff_id, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(sessionId, tokenHash, String(user.id), restaurantId, String(user.id), expiresAt);

  issueSessionCookie(c, rawToken);

  writeAuditLog({
    restaurantId,
    actorUserId: String(user.id),
    actorName: String(user.name),
    actorRole: String(user.role),
    action: 'LOGIN_SUCCESS',
    entityType: 'user',
    entityId: String(user.id),
    ipAddress: getClientIp(c),
  });

  const userObj = {
    id: String(user.id),
    email: String(user.email),
    name: String(user.name),
    role: String(user.role),
    restaurantId,
    mfaEnabled: Boolean(user.mfa_enabled),
  };

  return c.json(
    loadMePayload({
      sessionId,
      user: userObj,
      activeStaff: userObj,
      restaurantId,
      impersonatedBy: null,
    })
  );
});

const registerSchema = z.object({
  restaurantName: z.string().min(2).max(80),
  ownerName: z.string().min(2).max(80),
  email: z.string().email().max(160),
  password: z.string().min(8).max(200),
  plan: z.enum(['starter', 'pro', 'ultimate']).default('pro'),
  posAnalyticsAddon: z.boolean().default(false),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  currency: z.enum(['INR', 'USD']).default('INR'),
  cuisine: z.string().max(60).optional(),
});

authRoutes.post('/register', rateLimit({ name: 'auth-register', limit: 10, windowMs: 60_000 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid signup data.' }, 400);
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
  if (existing) return c.json({ error: 'An account with this email already exists.' }, 409);

  const baseSlug =
    parsed.data.restaurantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || 'restaurant';

  let slug = baseSlug;
  let suffix = 2;
  while (db.prepare(`SELECT id FROM restaurants WHERE slug = ?`).get(slug)) {
    slug = `${baseSlug}-${suffix++}`;
  }

  const restaurantId = generateId('rst');
  const userId = generateId('usr');
  const trialEndsAt = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const planDef = PLAN_DEFINITIONS[parsed.data.plan];

  db.prepare(`
    INSERT INTO restaurants (
      id, slug, name, cuisine, currency, plan, pos_analytics_addon, billing_cycle, status, trial_ends_at, max_tables
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'trial', ?, ?)
  `).run(
    restaurantId,
    slug,
    parsed.data.restaurantName.trim(),
    parsed.data.cuisine?.trim() || 'Multi-Cuisine',
    parsed.data.currency,
    parsed.data.plan,
    parsed.data.plan === 'starter' && parsed.data.posAnalyticsAddon ? 1 : 0,
    parsed.data.billingCycle,
    trialEndsAt,
    planDef.maxTables
  );

  db.prepare(`
    INSERT INTO users (id, restaurant_id, email, name, role, password_hash, pin_hash)
    VALUES (?, ?, ?, ?, 'owner', ?, ?)
  `).run(userId, restaurantId, email, parsed.data.ownerName.trim(), hashSecret(parsed.data.password), hashSecret('1234'));

  // Seed 4 starter tables & 1 category so new restaurants are usable right away
  for (let i = 1; i <= 4; i++) {
    db.prepare(`INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity) VALUES (?, ?, ?, ?, 4)`).run(
      generateId('tbl'),
      restaurantId,
      `Table ${i}`,
      `T${i}`
    );
  }
  const catId = generateId('cat');
  db.prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES (?, ?, 'Popular Items', 1)`).run(
    catId,
    restaurantId
  );
  db.prepare(`
    INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price_minor, is_veg, is_bestseller, prep_minutes)
    VALUES (?, ?, ?, 'House Special Dish', 'Edit or replace this sample item in your Menu tab.', 24900, 1, 1, 12)
  `).run(generateId('itm'), restaurantId, catId);

  const rawToken = generateSessionToken();
  const sessionId = generateId('ses');
  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, restaurant_id, active_staff_id, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(sessionId, hashSessionToken(rawToken), userId, restaurantId, userId, new Date(Date.now() + SESSION_TTL_MS).toISOString());

  issueSessionCookie(c, rawToken);

  writeAuditLog({
    restaurantId,
    actorUserId: userId,
    actorName: parsed.data.ownerName.trim(),
    actorRole: 'owner',
    action: 'TENANT_REGISTERED',
    entityType: 'restaurant',
    entityId: restaurantId,
    metadata: { plan: parsed.data.plan, billingCycle: parsed.data.billingCycle, slug },
    ipAddress: getClientIp(c),
  });

  const userObj = { id: userId, email, name: parsed.data.ownerName.trim(), role: 'owner', restaurantId, mfaEnabled: false };
  return c.json(loadMePayload({ sessionId, user: userObj, activeStaff: userObj, restaurantId, impersonatedBy: null }), 201);
});

authRoutes.get('/me', requireAuth, (c) => {
  return c.json(loadMePayload(c.get('session')));
});

authRoutes.post('/logout', (c) => {
  const raw = getCookie(c, SESSION_COOKIE_NAME);
  if (raw) {
    getDb().prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(hashSessionToken(raw));
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});

// Fast cashier/staff PIN switch on shared POS tablets
const pinSwitchSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
});

authRoutes.post(
  '/pin-switch',
  rateLimit({ name: 'pin-switch', limit: 15, windowMs: 60_000 }),
  requireAuth,
  async (c) => {
    const session = c.get('session');
    if (!session.restaurantId) return c.json({ error: 'No restaurant workspace active' }, 403);
    const body = await c.req.json().catch(() => null);
    const parsed = pinSwitchSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid PIN.' }, 400);

    const db = getDb();
    const staffRows = db
      .prepare(`SELECT id, email, name, role, restaurant_id, pin_hash, mfa_enabled FROM users WHERE restaurant_id = ? AND active = 1 AND pin_hash IS NOT NULL`)
      .all(session.restaurantId) as Array<Record<string, unknown>>;

    const matched = staffRows.find((s) => verifySecret(parsed.data.pin, String(s.pin_hash)));
    if (!matched) {
      writeAuditLog({
        restaurantId: session.restaurantId,
        actorUserId: session.activeStaff.id,
        actorName: session.activeStaff.name,
        actorRole: session.activeStaff.role,
        action: 'PIN_SWITCH_FAILED',
        entityType: 'session',
        entityId: session.sessionId,
        ipAddress: getClientIp(c),
      });
      return c.json({ error: 'Incorrect staff PIN.' }, 401);
    }

    db.prepare(`UPDATE sessions SET active_staff_id = ? WHERE id = ?`).run(String(matched.id), session.sessionId);

    writeAuditLog({
      restaurantId: session.restaurantId,
      actorUserId: String(matched.id),
      actorName: String(matched.name),
      actorRole: String(matched.role),
      action: 'PIN_SWITCH_SUCCESS',
      entityType: 'session',
      entityId: session.sessionId,
      metadata: { previousStaff: session.activeStaff.name },
      ipAddress: getClientIp(c),
    });

    return c.json({
      activeStaff: {
        id: String(matched.id),
        email: String(matched.email),
        name: String(matched.name),
        role: String(matched.role),
        restaurantId: String(matched.restaurant_id),
        mfaEnabled: Boolean(matched.mfa_enabled),
      },
    });
  }
);

// Exit super-admin impersonation
authRoutes.post('/exit-impersonation', requireAuth, (c) => {
  const session = c.get('session');
  if (!session.impersonatedBy) return c.json({ error: 'Not currently impersonating.' }, 400);
  const db = getDb();
  db.prepare(`UPDATE sessions SET restaurant_id = NULL, impersonated_by = NULL, active_staff_id = ? WHERE id = ?`).run(
    session.impersonatedBy,
    session.sessionId
  );
  writeAuditLog({
    restaurantId: session.restaurantId,
    actorUserId: session.impersonatedBy,
    actorName: session.user.name,
    actorRole: 'super_admin',
    action: 'IMPERSONATION_ENDED',
    entityType: 'restaurant',
    entityId: session.restaurantId,
    ipAddress: getClientIp(c),
  });
  return c.json({ ok: true });
});

// TOTP MFA Setup & Verification
authRoutes.post('/mfa/setup', requireAuth, (c) => {
  const session = c.get('session');
  const secret = generateTotpSecret();
  const encrypted = encryptAtRest(secret);
  getDb().prepare(`UPDATE users SET mfa_secret_enc = ?, mfa_enabled = 0 WHERE id = ?`).run(encrypted, session.user.id);
  return c.json({
    secret,
    otpAuthUri: buildOtpAuthUri(session.user.email, secret, 'RestroBoom'),
  });
});

authRoutes.post('/mfa/verify', requireAuth, async (c) => {
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const code = String(body?.code || '');
  const db = getDb();
  const row = db.prepare(`SELECT mfa_secret_enc FROM users WHERE id = ?`).get(session.user.id) as { mfa_secret_enc: string | null } | undefined;
  if (!row?.mfa_secret_enc) return c.json({ error: 'MFA setup not started.' }, 400);
  const secret = decryptAtRest(row.mfa_secret_enc);
  if (!verifyTotpCode(secret, code)) return c.json({ error: 'Invalid 6-digit code.' }, 400);
  db.prepare(`UPDATE users SET mfa_enabled = 1 WHERE id = ?`).run(session.user.id);
  writeAuditLog({
    restaurantId: session.restaurantId,
    actorUserId: session.user.id,
    actorName: session.user.name,
    actorRole: session.user.role,
    action: 'MFA_ENABLED',
    entityType: 'user',
    entityId: session.user.id,
    ipAddress: getClientIp(c),
  });
  return c.json({ mfaEnabled: true });
});

authRoutes.post('/mfa/disable', requireAuth, async (c) => {
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const password = String(body?.password || '');
  const db = getDb();
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(session.user.id) as { password_hash: string } | undefined;
  if (!row || !verifySecret(password, row.password_hash)) {
    return c.json({ error: 'Password confirmation failed.' }, 401);
  }
  db.prepare(`UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL WHERE id = ?`).run(session.user.id);
  writeAuditLog({
    restaurantId: session.restaurantId,
    actorUserId: session.user.id,
    actorName: session.user.name,
    actorRole: session.user.role,
    action: 'MFA_DISABLED',
    entityType: 'user',
    entityId: session.user.id,
    ipAddress: getClientIp(c),
  });
  return c.json({ mfaEnabled: false });
});
