import { Hono } from 'hono';
import { z } from 'zod';
import { generateId, signTableToken, verifyTableToken } from '../crypto.js';
import { getDb } from '../db.js';
import { nextInvoiceNumber } from '../invoices.js';
import { rateLimit } from '../middleware.js';
import { ADDON_POS_ANALYTICS, getEffectiveCapabilities, PLAN_DEFINITIONS, type PlanId } from '../plans.js';
import { calculateAuthoritativeOrder, type AuthoritativeMenuItem, type ModifierGroup } from '../pricing.js';
import { publishRestaurantEvent } from '../realtime.js';

export const publicRoutes = new Hono();

publicRoutes.get('/plans', (c) => {
  return c.json({
    plans: Object.values(PLAN_DEFINITIONS),
    addon: ADDON_POS_ANALYTICS,
  });
});

// Public list of demo restaurants for easy preview from the landing page
publicRoutes.get('/demos', (c) => {
  const db = getDb();
  const rows = db
    .prepare(`SELECT id, slug, name, tagline, cuisine, plan, pos_analytics_addon, accent_color, currency FROM restaurants WHERE status IN ('active', 'trial') ORDER BY CASE WHEN slug = 'tayi-cafe' THEN 0 ELSE 1 END, created_at ASC LIMIT 6`)
    .all() as Array<Record<string, unknown>>;

  const demos = rows.map((r) => {
    const tbl = db
      .prepare(`SELECT id, code, label, token_version FROM restaurant_tables WHERE restaurant_id = ? AND active = 1 ORDER BY code ASC LIMIT 1`)
      .get(String(r.id)) as { id: string; code: string; label: string; token_version: number } | undefined;
    const token = tbl ? signTableToken(String(r.id), tbl.id, Number(tbl.token_version)) : '';
    return {
      slug: r.slug,
      name: r.name,
      tagline: r.tagline,
      cuisine: r.cuisine,
      plan: r.plan,
      posAnalyticsAddon: Boolean(r.pos_analytics_addon),
      accentColor: r.accent_color,
      currency: r.currency,
      sampleTableCode: tbl?.code || 'T1',
      sampleTableToken: token,
      qrPath: tbl ? `/r/${r.slug}?t=${tbl.code}&sig=${encodeURIComponent(token)}` : `/r/${r.slug}`,
    };
  });

  return c.json({ demos });
});

// Diner QR menu loader — validates HMAC table signature before enabling ordering
publicRoutes.get('/menu/:slug', rateLimit({ name: 'public-menu', limit: 120, windowMs: 60_000 }), (c) => {
  const slug = (c.req.param('slug') || '').toLowerCase();
  const tableCode = (c.req.query('t') || '').toUpperCase();
  const tableSig = c.req.query('sig') || '';
  const db = getDb();

  const rest = db
    .prepare(`SELECT id, slug, name, tagline, cuisine, address, phone, accent_color, currency, tax_rate_bps, service_charge_bps, plan, pos_analytics_addon, status, opening_hours FROM restaurants WHERE slug = ?`)
    .get(slug) as Record<string, unknown> | undefined;

  if (!rest) return c.json({ error: 'Restaurant not found.' }, 404);
  if (rest.status === 'suspended' || rest.status === 'cancelled') {
    return c.json({ error: 'This restaurant menu is temporarily unavailable.', unavailable: true }, 503);
  }

  const restaurantId = String(rest.id);
  const plan = rest.plan as PlanId;
  const capabilities = getEffectiveCapabilities(plan, Boolean(rest.pos_analytics_addon));

  let verifiedTable: { id: string; code: string; label: string } | null = null;
  let signatureWarning = false;

  if (tableCode) {
    const tbl = db
      .prepare(`SELECT id, code, label, token_version, active FROM restaurant_tables WHERE restaurant_id = ? AND UPPER(code) = ?`)
      .get(restaurantId, tableCode) as { id: string; code: string; label: string; token_version: number; active: number } | undefined;

    if (tbl && tbl.active) {
      if (tableSig && verifyTableToken(restaurantId, tbl.id, Number(tbl.token_version), tableSig)) {
        verifiedTable = { id: tbl.id, code: tbl.code, label: tbl.label };
        // Track scan for QR scan-to-order conversion analytics
        db.prepare(`UPDATE restaurant_tables SET scan_count = scan_count + 1 WHERE id = ?`).run(tbl.id);
      } else {
        signatureWarning = true;
      }
    }
  }

  const categories = db
    .prepare(`SELECT id, name, sort_order FROM menu_categories WHERE restaurant_id = ? AND active = 1 ORDER BY sort_order ASC, name ASC`)
    .all(restaurantId) as Array<{ id: string; name: string; sort_order: number }>;

  const items = db
    .prepare(`SELECT id, category_id, name, description, price_minor, image_url, is_veg, is_bestseller, allergens, prep_minutes, modifiers_json, available FROM menu_items WHERE restaurant_id = ? ORDER BY sort_order ASC, name ASC`)
    .all(restaurantId) as Array<Record<string, unknown>>;

  return c.json({
    restaurant: {
      slug: rest.slug,
      name: rest.name,
      tagline: rest.tagline,
      cuisine: rest.cuisine,
      address: rest.address,
      phone: rest.phone,
      accentColor: rest.accent_color,
      currency: rest.currency,
      taxRateBps: Number(rest.tax_rate_bps),
      serviceChargeBps: Number(rest.service_charge_bps),
      openingHours: rest.opening_hours,
      plan,
      orderingEnabled: capabilities.qrOrdering,
      promosEnabled: capabilities.promos,
    },
    table: verifiedTable,
    signatureWarning,
    categories,
    items: items.map((i) => ({
      id: i.id,
      categoryId: i.category_id,
      name: i.name,
      description: i.description,
      priceMinor: Number(i.price_minor),
      imageUrl: i.image_url,
      isVeg: Boolean(i.is_veg),
      isBestseller: Boolean(i.is_bestseller),
      allergens: i.allergens,
      prepMinutes: Number(i.prep_minutes),
      modifiers: JSON.parse(String(i.modifiers_json || '[]')),
      available: Boolean(i.available),
    })),
  });
});

// Diner QR Order Submission — requires valid signed table token & recalculates ALL prices server-side
const qrOrderSchema = z.object({
  tableCode: z.string().min(1).max(20),
  tableSig: z.string().min(8).max(80),
  idempotencyKey: z.string().min(8).max(80),
  customerName: z.string().max(60).optional(),
  notes: z.string().max(240).optional(),
  promoCode: z.string().max(32).optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
        modifierOptionIds: z.array(z.string()).max(15).optional(),
        notes: z.string().max(200).optional(),
      })
    )
    .min(1)
    .max(40),
});

publicRoutes.post('/menu/:slug/orders', rateLimit({ name: 'qr-order', limit: 20, windowMs: 60_000 }), async (c) => {
  const slug = (c.req.param('slug') || '').toLowerCase();
  const body = await c.req.json().catch(() => null);
  const parsed = qrOrderSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid order.' }, 400);

  const db = getDb();
  const rest = db
    .prepare(`SELECT id, slug, plan, pos_analytics_addon, status, tax_rate_bps, service_charge_bps FROM restaurants WHERE slug = ?`)
    .get(slug) as Record<string, unknown> | undefined;

  if (!rest || rest.status === 'suspended' || rest.status === 'cancelled') {
    return c.json({ error: 'Restaurant is unavailable for ordering.' }, 404);
  }

  const restaurantId = String(rest.id);
  const caps = getEffectiveCapabilities(rest.plan as PlanId, Boolean(rest.pos_analytics_addon));
  if (!caps.qrOrdering) {
    return c.json({ error: 'QR ordering is not enabled on this restaurant’s current plan. Please order with your server.' }, 403);
  }

  // Verify HMAC table signature (anti-spoofing)
  const tbl = db
    .prepare(`SELECT id, code, label, token_version, active FROM restaurant_tables WHERE restaurant_id = ? AND UPPER(code) = ?`)
    .get(restaurantId, parsed.data.tableCode.toUpperCase()) as { id: string; code: string; label: string; token_version: number; active: number } | undefined;

  if (!tbl || !tbl.active || !verifyTableToken(restaurantId, tbl.id, Number(tbl.token_version), parsed.data.tableSig)) {
    return c.json({ error: 'Invalid or expired table QR code. Please re-scan the QR sticker on your table.' }, 403);
  }

  // Idempotency check: prevent duplicate charges/tickets on double-taps or network retries
  const existing = db
    .prepare(`SELECT id, invoice_number, status, total_minor, created_at FROM orders WHERE restaurant_id = ? AND idempotency_key = ?`)
    .get(restaurantId, parsed.data.idempotencyKey) as Record<string, unknown> | undefined;
  if (existing) {
    return c.json({ order: existing, deduplicated: true });
  }

  // Cap active open QR orders per table to curb prank floods
  const activeCountRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM orders WHERE restaurant_id = ? AND table_id = ? AND channel = 'qr' AND status IN ('received', 'preparing')`)
    .get(restaurantId, tbl.id) as { cnt: number };
  if (Number(activeCountRow.cnt) >= 6) {
    return c.json({ error: 'Too many active orders on this table. Please check with your server.' }, 429);
  }

  // Fetch authoritative menu items scoped strictly to this restaurant
  const dbItems = db
    .prepare(`SELECT id, name, price_minor, available, modifiers_json FROM menu_items WHERE restaurant_id = ?`)
    .all(restaurantId) as Array<Record<string, unknown>>;

  const menuMap = new Map<string, AuthoritativeMenuItem>();
  for (const row of dbItems) {
    menuMap.set(String(row.id), {
      id: String(row.id),
      name: String(row.name),
      priceMinor: Number(row.price_minor),
      available: Boolean(row.available),
      modifiers: JSON.parse(String(row.modifiers_json || '[]')) as ModifierGroup[],
    });
  }

  // Check promo if enabled
  let discountMinor = 0;
  let discountReason = '';
  let calc;
  try {
    calc = calculateAuthoritativeOrder({
      requests: parsed.data.items,
      menuMap,
      taxRateBps: Number(rest.tax_rate_bps),
      serviceChargeBps: Number(rest.service_charge_bps),
    });
    if (parsed.data.promoCode && caps.promos) {
      const promo = db
        .prepare(`SELECT code, discount_bps, min_order_minor FROM promos WHERE restaurant_id = ? AND UPPER(code) = ? AND active = 1`)
        .get(restaurantId, parsed.data.promoCode.trim().toUpperCase()) as { code: string; discount_bps: number; min_order_minor: number } | undefined;
      if (promo && calc.subtotalMinor >= promo.min_order_minor) {
        discountMinor = Math.round((calc.subtotalMinor * promo.discount_bps) / 10_000);
        discountReason = `Promo ${promo.code}`;
        calc = calculateAuthoritativeOrder({
          requests: parsed.data.items,
          menuMap,
          taxRateBps: Number(rest.tax_rate_bps),
          serviceChargeBps: Number(rest.service_charge_bps),
          discountMinorRequested: discountMinor,
        });
      }
    }
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Unable to calculate order.' }, 400);
  }

  const orderId = generateId('ord');
  let invoiceNumber = '';

  db.exec('BEGIN IMMEDIATE');
  try {
    invoiceNumber = nextInvoiceNumber(restaurantId, String(rest.slug));
    db.prepare(`
      INSERT INTO orders (
        id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
        channel, status, payment_status, payment_method,
        subtotal_minor, discount_minor, discount_reason, tax_minor, service_charge_minor, total_minor,
        customer_name, notes
      ) VALUES (?, ?, ?, ?, ?, ?, 'qr', 'received', 'unpaid', 'pending', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      restaurantId,
      invoiceNumber,
      parsed.data.idempotencyKey,
      tbl.id,
      tbl.label,
      calc.subtotalMinor,
      calc.discountMinor,
      discountReason,
      calc.taxMinor,
      calc.serviceChargeMinor,
      calc.totalMinor,
      (parsed.data.customerName || '').trim().slice(0, 60),
      (parsed.data.notes || '').trim().slice(0, 240)
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (
        id, restaurant_id, order_id, menu_item_id, name,
        unit_price_minor, modifier_price_minor, quantity, modifiers_json, line_total_minor, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of calc.lines) {
      insertItem.run(
        generateId('oit'),
        restaurantId,
        orderId,
        line.menuItemId,
        line.name,
        line.unitPriceMinor,
        line.modifierPriceMinor,
        line.quantity,
        JSON.stringify(line.selectedModifiers),
        line.lineTotalMinor,
        line.notes
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return c.json({ error: 'Failed to place order. Please try again.' }, 500);
  }

  const payload = {
    id: orderId,
    invoiceNumber,
    tableLabel: tbl.label,
    channel: 'qr',
    status: 'received',
    subtotalMinor: calc.subtotalMinor,
    discountMinor: calc.discountMinor,
    taxMinor: calc.taxMinor,
    serviceChargeMinor: calc.serviceChargeMinor,
    totalMinor: calc.totalMinor,
    items: calc.lines,
    createdAt: new Date().toISOString(),
  };

  publishRestaurantEvent(restaurantId, 'order.created', payload);
  return c.json({ order: payload }, 201);
});

// Live order status check for diners
publicRoutes.get('/menu/:slug/orders/:orderId', (c) => {
  const slug = (c.req.param('slug') || '').toLowerCase();
  const orderId = c.req.param('orderId');
  const db = getDb();
  const rest = db.prepare(`SELECT id FROM restaurants WHERE slug = ?`).get(slug) as { id: string } | undefined;
  if (!rest) return c.json({ error: 'Not found' }, 404);

  const order = db
    .prepare(`SELECT id, invoice_number, table_label, status, payment_status, subtotal_minor, discount_minor, tax_minor, service_charge_minor, total_minor, created_at, preparing_at, ready_at, served_at FROM orders WHERE id = ? AND restaurant_id = ?`)
    .get(orderId, rest.id) as Record<string, unknown> | undefined;
  if (!order) return c.json({ error: 'Order not found' }, 404);

  const items = db
    .prepare(`SELECT name, quantity, line_total_minor, modifiers_json FROM order_items WHERE order_id = ? AND restaurant_id = ?`)
    .all(orderId, rest.id) as Array<Record<string, unknown>>;

  return c.json({
    order: {
      id: order.id,
      invoiceNumber: order.invoice_number,
      tableLabel: order.table_label,
      status: order.status,
      paymentStatus: order.payment_status,
      subtotalMinor: Number(order.subtotal_minor),
      discountMinor: Number(order.discount_minor),
      taxMinor: Number(order.tax_minor),
      serviceChargeMinor: Number(order.service_charge_minor),
      totalMinor: Number(order.total_minor),
      createdAt: order.created_at,
      items: items.map((i) => ({
        name: i.name,
        quantity: Number(i.quantity),
        lineTotalMinor: Number(i.line_total_minor),
        modifiers: JSON.parse(String(i.modifiers_json || '[]')),
      })),
    },
  });
});

// Call waiter / request bill / water
publicRoutes.post('/menu/:slug/service-request', rateLimit({ name: 'service-req', limit: 10, windowMs: 60_000 }), async (c) => {
  const slug = (c.req.param('slug') || '').toLowerCase();
  const body = await c.req.json().catch(() => null);
  const schema = z.object({
    tableCode: z.string().min(1).max(20),
    tableSig: z.string().min(8).max(80),
    type: z.enum(['waiter', 'bill', 'water']),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid request.' }, 400);

  const db = getDb();
  const rest = db.prepare(`SELECT id, status FROM restaurants WHERE slug = ?`).get(slug) as { id: string; status: string } | undefined;
  if (!rest || rest.status === 'suspended') return c.json({ error: 'Unavailable' }, 404);

  const tbl = db
    .prepare(`SELECT id, label, token_version, active FROM restaurant_tables WHERE restaurant_id = ? AND UPPER(code) = ?`)
    .get(rest.id, parsed.data.tableCode.toUpperCase()) as { id: string; label: string; token_version: number; active: number } | undefined;

  if (!tbl || !tbl.active || !verifyTableToken(rest.id, tbl.id, Number(tbl.token_version), parsed.data.tableSig)) {
    return c.json({ error: 'Invalid table QR signature.' }, 403);
  }

  const reqId = generateId('srv');
  db.prepare(`
    INSERT INTO service_requests (id, restaurant_id, table_id, table_label, type)
    VALUES (?, ?, ?, ?, ?)
  `).run(reqId, rest.id, tbl.id, tbl.label, parsed.data.type);

  publishRestaurantEvent(rest.id, 'service.requested', {
    id: reqId,
    tableLabel: tbl.label,
    type: parsed.data.type,
    createdAt: new Date().toISOString(),
  });

  return c.json({ ok: true, id: reqId }, 201);
});
