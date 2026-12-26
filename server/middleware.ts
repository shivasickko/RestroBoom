import type { Context, Next } from 'hono';
import { getCookie } from 'hono/cookie';
import { hashSessionToken } from './crypto.js';
import { getDb } from './db.js';
import { getEffectiveCapabilities, type EffectiveCapabilities, type PlanId } from './plans.js';

export const SESSION_COOKIE_NAME = 'rb_session';

export interface AuthContextUser {
  id: string;
  email: string;
  name: string;
  role: 'super_admin' | 'owner' | 'manager' | 'cashier' | 'kitchen';
  restaurantId: string | null;
  mfaEnabled: boolean;
}

export interface SessionInfo {
  sessionId: string;
  user: AuthContextUser;
  activeStaff: AuthContextUser;
  restaurantId: string | null;
  impersonatedBy: string | null;
}

declare module 'hono' {
  interface ContextVariableMap {
    session: SessionInfo;
    restaurant: {
      id: string;
      slug: string;
      name: string;
      plan: PlanId;
      posAnalyticsAddon: boolean;
      status: string;
      currency: string;
      taxRateBps: number;
      serviceChargeBps: number;
      capabilities: EffectiveCapabilities;
    };
  }
}

export function getClientIp(c: Context): string {
  return (
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  );
}

// ---------- Sliding-Window In-Memory Rate Limiter ----------
// (For multi-instance production, back this with Cloudflare WAF Rate Limiting or Redis.)
interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export function rateLimit(opts: { name: string; limit: number; windowMs: number }) {
  return async (c: Context, next: Next) => {
    const ip = getClientIp(c);
    const key = `${opts.name}:${ip}`;
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
    if (bucket.timestamps.length >= opts.limit) {
      const retryAfter = Math.ceil((bucket.timestamps[0] + opts.windowMs - now) / 1000);
      c.header('Retry-After', String(Math.max(1, retryAfter)));
      return c.json({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
    }
    bucket.timestamps.push(now);
    // Periodic opportunistic pruning
    if (buckets.size > 5000) {
      for (const [k, b] of buckets.entries()) {
        if (!b.timestamps.length || b.timestamps[b.timestamps.length - 1] <= cutoff) {
          buckets.delete(k);
        }
      }
    }
    await next();
  };
}

// ---------- Security Headers Middleware ----------
export async function securityHeaders(c: Context, next: Next) {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  c.header(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: https:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
}

// ---------- Resolve Session ----------
export function resolveSession(c: Context): SessionInfo | null {
  const raw = getCookie(c, SESSION_COOKIE_NAME);
  if (!raw) return null;
  const tokenHash = hashSessionToken(raw);
  const db = getDb();
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.restaurant_id as session_restaurant_id,
             s.impersonated_by, s.active_staff_id, s.expires_at,
             u.id, u.email, u.name, u.role, u.restaurant_id as user_restaurant_id, u.mfa_enabled, u.active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row || !row.active) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(String(row.session_id));
    return null;
  }

  const user: AuthContextUser = {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as AuthContextUser['role'],
    restaurantId: row.user_restaurant_id ? String(row.user_restaurant_id) : null,
    mfaEnabled: Boolean(row.mfa_enabled),
  };

  let activeStaff = user;
  if (row.active_staff_id) {
    const staff = db
      .prepare(`SELECT id, email, name, role, restaurant_id, mfa_enabled, active FROM users WHERE id = ?`)
      .get(String(row.active_staff_id)) as Record<string, unknown> | undefined;
    if (staff && staff.active) {
      activeStaff = {
        id: String(staff.id),
        email: String(staff.email),
        name: String(staff.name),
        role: staff.role as AuthContextUser['role'],
        restaurantId: staff.restaurant_id ? String(staff.restaurant_id) : null,
        mfaEnabled: Boolean(staff.mfa_enabled),
      };
    }
  }

  return {
    sessionId: String(row.session_id),
    user,
    activeStaff,
    restaurantId: row.session_restaurant_id ? String(row.session_restaurant_id) : user.restaurantId,
    impersonatedBy: row.impersonated_by ? String(row.impersonated_by) : null,
  };
}

export async function requireAuth(c: Context, next: Next) {
  const session = resolveSession(c);
  if (!session) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  c.set('session', session);
  await next();
}

export async function requireSuperAdmin(c: Context, next: Next) {
  const session = resolveSession(c);
  if (!session) return c.json({ error: 'Authentication required' }, 401);
  // Allow returning from impersonation only through /api/auth/exit-impersonation
  if (session.user.role !== 'super_admin' || session.impersonatedBy) {
    return c.json({ error: 'Super-admin access required' }, 403);
  }
  c.set('session', session);
  await next();
}

export async function requireTenant(c: Context, next: Next) {
  const session = resolveSession(c);
  if (!session) return c.json({ error: 'Authentication required' }, 401);
  if (!session.restaurantId) {
    return c.json({ error: 'No restaurant workspace attached to this session' }, 403);
  }
  const db = getDb();
  const rest = db
    .prepare(`SELECT id, slug, name, plan, pos_analytics_addon, status, currency, tax_rate_bps, service_charge_bps FROM restaurants WHERE id = ?`)
    .get(session.restaurantId) as Record<string, unknown> | undefined;

  if (!rest) return c.json({ error: 'Restaurant not found' }, 404);
  if (rest.status === 'suspended' && !session.impersonatedBy) {
    return c.json({ error: 'This restaurant account is currently suspended. Contact support.' }, 403);
  }

  const plan = rest.plan as PlanId;
  const addon = Boolean(rest.pos_analytics_addon);

  c.set('session', session);
  c.set('restaurant', {
    id: String(rest.id),
    slug: String(rest.slug),
    name: String(rest.name),
    plan,
    posAnalyticsAddon: addon,
    status: String(rest.status),
    currency: String(rest.currency),
    taxRateBps: Number(rest.tax_rate_bps),
    serviceChargeBps: Number(rest.service_charge_bps),
    capabilities: getEffectiveCapabilities(plan, addon),
  });
  await next();
}

export function requireRole(allowed: Array<AuthContextUser['role']>) {
  return async (c: Context, next: Next) => {
    const session = c.get('session');
    if (!session) return c.json({ error: 'Authentication required' }, 401);
    if (session.user.role === 'super_admin' || session.impersonatedBy) {
      await next();
      return;
    }
    const role = session.activeStaff.role;
    if (!allowed.includes(role)) {
      return c.json({ error: `Role "${role}" does not have permission for this action.` }, 403);
    }
    await next();
  };
}

export function requireCapability(cap: keyof EffectiveCapabilities) {
  return async (c: Context, next: Next) => {
    const rest = c.get('restaurant');
    if (!rest.capabilities[cap]) {
      return c.json(
        {
          error: `Your current plan (${rest.plan}) does not include this feature. Upgrade or enable the add-on in Settings.`,
          code: 'PLAN_UPGRADE_REQUIRED',
          missingCapability: cap,
        },
        403
      );
    }
    await next();
  };
}
