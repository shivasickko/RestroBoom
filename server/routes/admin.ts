import { Hono } from 'hono';
import { z } from 'zod';
import { writeAuditLog } from '../audit.js';
import { getDb } from '../db.js';
import { getClientIp, requireSuperAdmin } from '../middleware.js';
import { getPlanMonthlyMrrInr, PLAN_DEFINITIONS, type PlanId } from '../plans.js';
import { getActiveStreamCount } from '../realtime.js';

export const adminRoutes = new Hono();

// Strictly restricted to platform super-admin (cannot be accessed while impersonating)
adminRoutes.use('*', requireSuperAdmin);

adminRoutes.get('/overview', (c) => {
  const db = getDb();
  const tenants = db
    .prepare(`SELECT id, slug, name, cuisine, plan, pos_analytics_addon, billing_cycle, status, currency, max_tables, created_at FROM restaurants ORDER BY created_at DESC`)
    .all() as Array<Record<string, unknown>>;

  const orderTotals = db
    .prepare(`SELECT restaurant_id, COUNT(*) as orders, COALESCE(SUM(CASE WHEN status != 'voided' THEN total_minor ELSE 0 END), 0) as gmv_minor FROM orders GROUP BY restaurant_id`)
    .all() as Array<{ restaurant_id: string; orders: number; gmv_minor: number }>;
  const orderMap = new Map(orderTotals.map((r) => [r.restaurant_id, r]));

  const tableCounts = db
    .prepare(`SELECT restaurant_id, COUNT(*) as cnt, COALESCE(SUM(scan_count), 0) as scans FROM restaurant_tables GROUP BY restaurant_id`)
    .all() as Array<{ restaurant_id: string; cnt: number; scans: number }>;
  const tableMap = new Map(tableCounts.map((r) => [r.restaurant_id, r]));

  let totalMrrInr = 0;
  let activeCount = 0;
  let totalOrders = 0;
  let totalGmvMinor = 0;

  const formattedTenants = tenants.map((t) => {
    const id = String(t.id);
    const plan = t.plan as PlanId;
    const addon = Boolean(t.pos_analytics_addon);
    const billingCycle = String(t.billing_cycle);
    const status = String(t.status);
    const mrrInr = status === 'active' || status === 'trial' ? getPlanMonthlyMrrInr(plan, addon, billingCycle) : 0;
    if (status === 'active' || status === 'trial') activeCount++;
    totalMrrInr += mrrInr;
    const o = orderMap.get(id);
    const tb = tableMap.get(id);
    totalOrders += Number(o?.orders || 0);
    totalGmvMinor += Number(o?.gmv_minor || 0);

    return {
      id,
      slug: t.slug,
      name: t.name,
      cuisine: t.cuisine,
      plan,
      posAnalyticsAddon: addon,
      billingCycle,
      status,
      currency: t.currency,
      maxTables: Number(t.max_tables),
      mrrInr,
      orders: Number(o?.orders || 0),
      gmvMinor: Number(o?.gmv_minor || 0),
      tables: Number(tb?.cnt || 0),
      scans: Number(tb?.scans || 0),
      createdAt: t.created_at,
    };
  });

  const logs = db
    .prepare(`SELECT id, restaurant_id, actor_name, actor_role, action, entity_type, entity_id, metadata_json, ip_address, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 80`)
    .all() as Array<Record<string, unknown>>;

  return c.json({
    metrics: {
      totalTenants: tenants.length,
      activeTenants: activeCount,
      suspendedTenants: tenants.filter((t) => t.status === 'suspended').length,
      totalMrrInr,
      projectedArrInr: totalMrrInr * 12,
      totalOrders,
      totalGmvMinor,
      activeLiveStreams: getActiveStreamCount(),
    },
    tenants: formattedTenants,
    logs: logs.map((l) => ({
      id: l.id,
      restaurantId: l.restaurant_id,
      actorName: l.actor_name,
      actorRole: l.actor_role,
      action: l.action,
      entityType: l.entity_type,
      entityId: l.entity_id,
      metadata: JSON.parse(String(l.metadata_json || '{}')),
      ipAddress: l.ip_address,
      createdAt: l.created_at,
    })),
  });
});

adminRoutes.patch('/tenants/:id', async (c) => {
  const session = c.get('session');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      plan: z.enum(['starter', 'pro', 'ultimate']).optional(),
      posAnalyticsAddon: z.boolean().optional(),
      billingCycle: z.enum(['monthly', 'annual']).optional(),
      status: z.enum(['active', 'trial', 'suspended', 'cancelled']).optional(),
      maxTables: z.number().int().min(1).max(500).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid tenant update.' }, 400);

  const db = getDb();
  const existing = db.prepare(`SELECT id, name, plan, status FROM restaurants WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) return c.json({ error: 'Tenant not found.' }, 404);

  const updates: string[] = [];
  const vals: Array<string | number> = [];
  if (parsed.data.plan !== undefined) {
    updates.push('plan = ?');
    vals.push(parsed.data.plan);
    if (parsed.data.maxTables === undefined) {
      updates.push('max_tables = ?');
      vals.push(PLAN_DEFINITIONS[parsed.data.plan].maxTables);
    }
  }
  if (parsed.data.posAnalyticsAddon !== undefined) { updates.push('pos_analytics_addon = ?'); vals.push(parsed.data.posAnalyticsAddon ? 1 : 0); }
  if (parsed.data.billingCycle !== undefined) { updates.push('billing_cycle = ?'); vals.push(parsed.data.billingCycle); }
  if (parsed.data.status !== undefined) { updates.push('status = ?'); vals.push(parsed.data.status); }
  if (parsed.data.maxTables !== undefined) { updates.push('max_tables = ?'); vals.push(parsed.data.maxTables); }

  if (updates.length) {
    updates.push("updated_at = datetime('now')");
    vals.push(id);
    db.prepare(`UPDATE restaurants SET ${updates.join(', ')} WHERE id = ?`).run(...vals);

    writeAuditLog({
      restaurantId: id,
      actorUserId: session.user.id,
      actorName: session.user.name,
      actorRole: 'super_admin',
      action: parsed.data.status === 'suspended' ? 'TENANT_SUSPENDED' : 'TENANT_UPDATED_BY_ADMIN',
      entityType: 'restaurant',
      entityId: id,
      metadata: { tenantName: existing.name, changes: parsed.data },
      ipAddress: getClientIp(c),
    });
  }

  return c.json({ ok: true });
});

// Audited "View as Restaurant" support impersonation
adminRoutes.post('/tenants/:id/impersonate', (c) => {
  const session = c.get('session');
  const id = c.req.param('id');
  const db = getDb();
  const rest = db.prepare(`SELECT id, name FROM restaurants WHERE id = ?`).get(id) as { id: string; name: string } | undefined;
  if (!rest) return c.json({ error: 'Tenant not found.' }, 404);

  db.prepare(`UPDATE sessions SET restaurant_id = ?, impersonated_by = ? WHERE id = ?`).run(rest.id, session.user.id, session.sessionId);

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.user.id,
    actorName: session.user.name,
    actorRole: 'super_admin',
    action: 'IMPERSONATION_STARTED',
    entityType: 'restaurant',
    entityId: rest.id,
    metadata: { tenantName: rest.name },
    ipAddress: getClientIp(c),
  });

  return c.json({ ok: true, restaurantId: rest.id });
});
