import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { buildRestaurantAnalytics } from '../analytics.js';
import { writeAuditLog } from '../audit.js';
import { generateId, hashSecret, signTableToken } from '../crypto.js';
import { getDb } from '../db.js';
import { nextInvoiceNumber } from '../invoices.js';
import { getClientIp, requireCapability, requireRole, requireTenant } from '../middleware.js';
import { calculateAuthoritativeOrder, type AuthoritativeMenuItem, type ModifierGroup } from '../pricing.js';
import { publishRestaurantEvent, subscribeRestaurant } from '../realtime.js';

export const portalRoutes = new Hono();

// Every route inside /api/portal/* requires an authenticated tenant session
portalRoutes.use('*', requireTenant);

// ---------- Real-Time Server-Sent Events (tenant-isolated) ----------
portalRoutes.get('/stream', (c) => {
  const rest = c.get('restaurant');
  return streamSSE(c, async (stream) => {
    await stream.writeSSE({ event: 'connected', data: JSON.stringify({ restaurantId: rest.id }) });

    const unsubscribe = subscribeRestaurant(rest.id, (event, data) => {
      void stream.writeSSE({ event, data: JSON.stringify(data) });
    });

    const heartbeat = setInterval(() => {
      void stream.writeSSE({ event: 'ping', data: '{}' });
    }, 20_000);

    stream.onAbort(() => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    // Keep connection open until client disconnects
    await new Promise<void>((resolve) => {
      stream.onAbort(() => resolve());
    });
  });
});

// ---------- Menu Categories & Items ----------
portalRoutes.get('/menu', (c) => {
  const rest = c.get('restaurant');
  const db = getDb();
  const categories = db
    .prepare(`SELECT id, name, sort_order, active FROM menu_categories WHERE restaurant_id = ? ORDER BY sort_order ASC, name ASC`)
    .all(rest.id);
  const items = db
    .prepare(`SELECT id, category_id, name, description, price_minor, image_url, is_veg, is_bestseller, allergens, prep_minutes, modifiers_json, available, sort_order FROM menu_items WHERE restaurant_id = ? ORDER BY sort_order ASC, name ASC`)
    .all(rest.id) as Array<Record<string, unknown>>;

  return c.json({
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
      sortOrder: Number(i.sort_order),
    })),
  });
});

portalRoutes.post('/categories', requireRole(['owner', 'manager']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ name: z.string().min(1).max(60), sortOrder: z.number().int().optional() }).safeParse(body);
  if (!parsed.success) return c.json({ error: 'Category name is required.' }, 400);

  const id = generateId('cat');
  getDb()
    .prepare(`INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES (?, ?, ?, ?)`)
    .run(id, rest.id, parsed.data.name.trim(), parsed.data.sortOrder ?? 10);

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'CATEGORY_CREATED',
    entityType: 'menu_category',
    entityId: id,
    metadata: { name: parsed.data.name },
    ipAddress: getClientIp(c),
  });
  return c.json({ id, name: parsed.data.name.trim() }, 201);
});

const menuItemSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1).max(100),
  description: z.string().max(400).optional(),
  priceMinor: z.number().int().min(0).max(10_000_000),
  imageUrl: z.string().max(500).optional(),
  isVeg: z.boolean().optional(),
  isBestseller: z.boolean().optional(),
  allergens: z.string().max(160).optional(),
  prepMinutes: z.number().int().min(1).max(180).optional(),
  available: z.boolean().optional(),
  modifiers: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        required: z.boolean().optional(),
        multi: z.boolean().optional(),
        options: z.array(z.object({ id: z.string(), name: z.string(), priceMinor: z.number().int().min(0) })),
      })
    )
    .optional(),
});

portalRoutes.post('/items', requireRole(['owner', 'manager']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const parsed = menuItemSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid menu item.' }, 400);

  const db = getDb();
  // Ensure category belongs to THIS restaurant (prevents cross-tenant injection)
  const cat = db.prepare(`SELECT id FROM menu_categories WHERE id = ? AND restaurant_id = ?`).get(parsed.data.categoryId, rest.id);
  if (!cat) return c.json({ error: 'Category not found in this restaurant.' }, 404);

  const id = generateId('itm');
  db.prepare(`
    INSERT INTO menu_items (
      id, restaurant_id, category_id, name, description, price_minor, image_url,
      is_veg, is_bestseller, allergens, prep_minutes, modifiers_json, available
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    rest.id,
    parsed.data.categoryId,
    parsed.data.name.trim(),
    (parsed.data.description || '').trim(),
    parsed.data.priceMinor,
    (parsed.data.imageUrl || '').trim(),
    parsed.data.isVeg === false ? 0 : 1,
    parsed.data.isBestseller ? 1 : 0,
    (parsed.data.allergens || '').trim(),
    parsed.data.prepMinutes ?? 15,
    JSON.stringify(parsed.data.modifiers || []),
    parsed.data.available === false ? 0 : 1
  );

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'MENU_ITEM_CREATED',
    entityType: 'menu_item',
    entityId: id,
    metadata: { name: parsed.data.name, priceMinor: parsed.data.priceMinor },
    ipAddress: getClientIp(c),
  });
  return c.json({ id }, 201);
});

portalRoutes.patch('/items/:id', requireRole(['owner', 'manager', 'kitchen']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => null);
  const db = getDb();

  const existing = db.prepare(`SELECT id, name, price_minor, available FROM menu_items WHERE id = ? AND restaurant_id = ?`).get(id, rest.id) as Record<string, unknown> | undefined;
  if (!existing) return c.json({ error: 'Item not found.' }, 404);

  // Kitchen staff can ONLY toggle sold-out availability, not change prices
  if (session.activeStaff.role === 'kitchen') {
    if (typeof body?.available !== 'boolean') {
      return c.json({ error: 'Kitchen role can only toggle item availability.' }, 403);
    }
    db.prepare(`UPDATE menu_items SET available = ? WHERE id = ? AND restaurant_id = ?`).run(body.available ? 1 : 0, id, rest.id);
    writeAuditLog({
      restaurantId: rest.id,
      actorUserId: session.activeStaff.id,
      actorName: session.activeStaff.name,
      actorRole: session.activeStaff.role,
      action: body.available ? 'ITEM_MARKED_AVAILABLE' : 'ITEM_MARKED_SOLD_OUT',
      entityType: 'menu_item',
      entityId: id,
      metadata: { name: existing.name },
      ipAddress: getClientIp(c),
    });
    return c.json({ ok: true });
  }

  const parsed = menuItemSchema.partial().safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid update payload.' }, 400);

  const updates: string[] = [];
  const vals: Array<string | number> = [];
  if (parsed.data.name !== undefined) { updates.push('name = ?'); vals.push(parsed.data.name.trim()); }
  if (parsed.data.description !== undefined) { updates.push('description = ?'); vals.push(parsed.data.description.trim()); }
  if (parsed.data.priceMinor !== undefined) { updates.push('price_minor = ?'); vals.push(parsed.data.priceMinor); }
  if (parsed.data.imageUrl !== undefined) { updates.push('image_url = ?'); vals.push(parsed.data.imageUrl.trim()); }
  if (parsed.data.isVeg !== undefined) { updates.push('is_veg = ?'); vals.push(parsed.data.isVeg ? 1 : 0); }
  if (parsed.data.isBestseller !== undefined) { updates.push('is_bestseller = ?'); vals.push(parsed.data.isBestseller ? 1 : 0); }
  if (parsed.data.available !== undefined) { updates.push('available = ?'); vals.push(parsed.data.available ? 1 : 0); }
  if (parsed.data.allergens !== undefined) { updates.push('allergens = ?'); vals.push(parsed.data.allergens.trim()); }
  if (parsed.data.modifiers !== undefined) { updates.push('modifiers_json = ?'); vals.push(JSON.stringify(parsed.data.modifiers)); }

  if (updates.length) {
    vals.push(id, rest.id);
    db.prepare(`UPDATE menu_items SET ${updates.join(', ')} WHERE id = ? AND restaurant_id = ?`).run(...vals);
    writeAuditLog({
      restaurantId: rest.id,
      actorUserId: session.activeStaff.id,
      actorName: session.activeStaff.name,
      actorRole: session.activeStaff.role,
      action: parsed.data.priceMinor !== undefined && parsed.data.priceMinor !== existing.price_minor ? 'MENU_PRICE_CHANGED' : 'MENU_ITEM_UPDATED',
      entityType: 'menu_item',
      entityId: id,
      metadata: {
        name: existing.name,
        oldPriceMinor: existing.price_minor,
        newPriceMinor: parsed.data.priceMinor ?? existing.price_minor,
      },
      ipAddress: getClientIp(c),
    });
  }
  return c.json({ ok: true });
});

portalRoutes.delete('/items/:id', requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const id = c.req.param('id') || '';
  const db = getDb();
  const existing = db.prepare(`SELECT name FROM menu_items WHERE id = ? AND restaurant_id = ?`).get(id, rest.id) as { name: string } | undefined;
  if (!existing) return c.json({ error: 'Item not found.' }, 404);
  db.prepare(`DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?`).run(id, rest.id);
  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'MENU_ITEM_DELETED',
    entityType: 'menu_item',
    entityId: id,
    metadata: { name: existing.name },
    ipAddress: getClientIp(c),
  });
  return c.json({ ok: true });
});

// ---------- Tables & Signed QR Code Management ----------
portalRoutes.get('/tables', (c) => {
  const rest = c.get('restaurant');
  const db = getDb();
  const rows = db
    .prepare(`SELECT id, label, code, capacity, token_version, active, scan_count FROM restaurant_tables WHERE restaurant_id = ? ORDER BY code ASC`)
    .all(rest.id) as Array<Record<string, unknown>>;

  return c.json({
    tables: rows.map((t) => {
      const sig = signTableToken(rest.id, String(t.id), Number(t.token_version));
      return {
        id: t.id,
        label: t.label,
        code: t.code,
        capacity: Number(t.capacity),
        tokenVersion: Number(t.token_version),
        active: Boolean(t.active),
        scanCount: Number(t.scan_count),
        qrSig: sig,
        qrPath: `/r/${rest.slug}?t=${encodeURIComponent(String(t.code))}&sig=${encodeURIComponent(sig)}`,
      };
    }),
  });
});

portalRoutes.post('/tables', requireRole(['owner', 'manager']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      label: z.string().min(1).max(32),
      code: z.string().min(1).max(12).regex(/^[A-Za-z0-9-]+$/),
      capacity: z.number().int().min(1).max(30).default(4),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid table.' }, 400);

  const db = getDb();
  const maxRow = db.prepare(`SELECT max_tables FROM restaurants WHERE id = ?`).get(rest.id) as { max_tables: number };
  const cntRow = db.prepare(`SELECT COUNT(*) as cnt FROM restaurant_tables WHERE restaurant_id = ?`).get(rest.id) as { cnt: number };
  if (cntRow.cnt >= maxRow.max_tables) {
    return c.json({ error: `Plan table limit reached (${maxRow.max_tables}). Upgrade to add more tables.` }, 403);
  }

  const id = generateId('tbl');
  try {
    db.prepare(`INSERT INTO restaurant_tables (id, restaurant_id, label, code, capacity) VALUES (?, ?, ?, ?, ?)`).run(
      id,
      rest.id,
      parsed.data.label.trim(),
      parsed.data.code.toUpperCase(),
      parsed.data.capacity
    );
  } catch {
    return c.json({ error: 'Table code already exists.' }, 409);
  }

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'TABLE_CREATED',
    entityType: 'table',
    entityId: id,
    metadata: { label: parsed.data.label, code: parsed.data.code.toUpperCase() },
    ipAddress: getClientIp(c),
  });
  return c.json({ id }, 201);
});

// Regenerate table QR secret version (immediately invalidates any leaked QR sticker photo)
portalRoutes.post('/tables/:id/regenerate-qr', requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const id = c.req.param('id') || '';
  const db = getDb();
  const row = db
    .prepare(`SELECT id, label, code, token_version FROM restaurant_tables WHERE id = ? AND restaurant_id = ?`)
    .get(id, rest.id) as { id: string; label: string; code: string; token_version: number } | undefined;
  if (!row) return c.json({ error: 'Table not found.' }, 404);

  const nextVer = row.token_version + 1;
  db.prepare(`UPDATE restaurant_tables SET token_version = ? WHERE id = ? AND restaurant_id = ?`).run(nextVer, id, rest.id);
  const sig = signTableToken(rest.id, id, nextVer);

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'QR_TOKEN_REGENERATED',
    entityType: 'table',
    entityId: id,
    metadata: { code: row.code, newVersion: nextVer },
    ipAddress: getClientIp(c),
  });

  return c.json({
    tokenVersion: nextVer,
    qrSig: sig,
    qrPath: `/r/${rest.slug}?t=${encodeURIComponent(row.code)}&sig=${encodeURIComponent(sig)}`,
  });
});

// ---------- Orders, Lite Web POS & Kitchen Display (KDS) ----------
portalRoutes.get('/orders', (c) => {
  const rest = c.get('restaurant');
  const statusFilter = c.req.query('status') || '';
  const limit = Math.min(200, Math.max(10, Number(c.req.query('limit') || 60)));
  const db = getDb();

  const rows = statusFilter
    ? (db
        .prepare(`SELECT * FROM orders WHERE restaurant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?`)
        .all(rest.id, statusFilter, limit) as Array<Record<string, unknown>>)
    : (db
        .prepare(`SELECT * FROM orders WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT ?`)
        .all(rest.id, limit) as Array<Record<string, unknown>>);

  const itemsStmt = db.prepare(`SELECT id, menu_item_id, name, unit_price_minor, modifier_price_minor, quantity, modifiers_json, line_total_minor, notes FROM order_items WHERE order_id = ? AND restaurant_id = ?`);

  const orders = rows.map((o) => ({
    id: o.id,
    invoiceNumber: o.invoice_number,
    tableId: o.table_id,
    tableLabel: o.table_label,
    channel: o.channel,
    status: o.status,
    paymentStatus: o.payment_status,
    paymentMethod: o.payment_method,
    subtotalMinor: Number(o.subtotal_minor),
    discountMinor: Number(o.discount_minor),
    discountReason: o.discount_reason,
    taxMinor: Number(o.tax_minor),
    serviceChargeMinor: Number(o.service_charge_minor),
    totalMinor: Number(o.total_minor),
    customerName: o.customer_name,
    notes: o.notes,
    createdAt: o.created_at,
    preparingAt: o.preparing_at,
    readyAt: o.ready_at,
    servedAt: o.served_at,
    items: (itemsStmt.all(String(o.id), rest.id) as Array<Record<string, unknown>>).map((i) => ({
      id: i.id,
      menuItemId: i.menu_item_id,
      name: i.name,
      unitPriceMinor: Number(i.unit_price_minor),
      modifierPriceMinor: Number(i.modifier_price_minor),
      quantity: Number(i.quantity),
      modifiers: JSON.parse(String(i.modifiers_json || '[]')),
      lineTotalMinor: Number(i.line_total_minor),
      notes: i.notes,
    })),
  }));

  const serviceRequests = db
    .prepare(`SELECT id, table_label, type, status, created_at FROM service_requests WHERE restaurant_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 20`)
    .all(rest.id) as Array<Record<string, unknown>>;

  return c.json({
    orders,
    serviceRequests: serviceRequests.map((r) => ({
      id: r.id,
      tableLabel: r.table_label,
      type: r.type,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
});

// Create POS / Takeaway order (gated behind `pos` capability — included in Starter+Add-on, Pro, Ultimate)
const posOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(80),
  channel: z.enum(['pos', 'takeaway']).default('pos'),
  tableId: z.string().optional().nullable(),
  tableLabel: z.string().max(32).optional(),
  paymentMethod: z.enum(['pending', 'cash', 'upi', 'card', 'online', 'split']).default('cash'),
  paymentStatus: z.enum(['unpaid', 'paid']).default('paid'),
  discountMinor: z.number().int().min(0).max(5_000_000).default(0),
  discountReason: z.string().max(120).optional(),
  customerName: z.string().max(60).optional(),
  notes: z.string().max(240).optional(),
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
    .max(50),
});

portalRoutes.post(
  '/pos/orders',
  requireCapability('pos'),
  requireRole(['owner', 'manager', 'cashier']),
  async (c) => {
    const rest = c.get('restaurant');
    const session = c.get('session');
    const body = await c.req.json().catch(() => null);
    const parsed = posOrderSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid POS order.' }, 400);

    const db = getDb();

    // Idempotency check (safe for offline PWA queue sync retries!)
    const existing = db
      .prepare(`SELECT id, invoice_number, total_minor, status FROM orders WHERE restaurant_id = ? AND idempotency_key = ?`)
      .get(rest.id, parsed.data.idempotencyKey);
    if (existing) {
      return c.json({ order: existing, deduplicated: true });
    }

    let resolvedTableId: string | null = null;
    let resolvedTableLabel = parsed.data.channel === 'takeaway' ? 'Takeaway' : parsed.data.tableLabel || 'Counter';
    if (parsed.data.tableId) {
      const tbl = db
        .prepare(`SELECT id, label FROM restaurant_tables WHERE id = ? AND restaurant_id = ?`)
        .get(parsed.data.tableId, rest.id) as { id: string; label: string } | undefined;
      if (tbl) {
        resolvedTableId = tbl.id;
        resolvedTableLabel = tbl.label;
      }
    }

    const dbItems = db
      .prepare(`SELECT id, name, price_minor, available, modifiers_json FROM menu_items WHERE restaurant_id = ?`)
      .all(rest.id) as Array<Record<string, unknown>>;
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

    // Only managers/owners can grant high discounts; cashiers capped at ₹100 / $10 equivalent (10000 minor) without override
    const requestedDiscount = parsed.data.discountMinor || 0;
    if (requestedDiscount > 10_000 && session.activeStaff.role === 'cashier') {
      return c.json({ error: 'Discounts above 100.00 require Manager or Owner PIN.' }, 403);
    }

    let calc;
    try {
      calc = calculateAuthoritativeOrder({
        requests: parsed.data.items,
        menuMap,
        taxRateBps: rest.taxRateBps,
        serviceChargeBps: rest.serviceChargeBps,
        discountMinorRequested: requestedDiscount,
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Unable to calculate order.' }, 400);
    }

    const orderId = generateId('ord');
    let invoiceNumber = '';
    db.exec('BEGIN IMMEDIATE');
    try {
      invoiceNumber = nextInvoiceNumber(rest.id, rest.slug);
      db.prepare(`
        INSERT INTO orders (
          id, restaurant_id, invoice_number, idempotency_key, table_id, table_label,
          channel, status, payment_status, payment_method,
          subtotal_minor, discount_minor, discount_reason, tax_minor, service_charge_minor, total_minor,
          customer_name, notes, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderId,
        rest.id,
        invoiceNumber,
        parsed.data.idempotencyKey,
        resolvedTableId,
        resolvedTableLabel,
        parsed.data.channel,
        parsed.data.paymentStatus,
        parsed.data.paymentMethod,
        calc.subtotalMinor,
        calc.discountMinor,
        (parsed.data.discountReason || '').slice(0, 120),
        calc.taxMinor,
        calc.serviceChargeMinor,
        calc.totalMinor,
        (parsed.data.customerName || '').trim().slice(0, 60),
        (parsed.data.notes || '').trim().slice(0, 240),
        session.activeStaff.id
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
          rest.id,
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
      return c.json({ error: 'Could not save POS order.' }, 500);
    }

    if (calc.discountMinor > 0) {
      writeAuditLog({
        restaurantId: rest.id,
        actorUserId: session.activeStaff.id,
        actorName: session.activeStaff.name,
        actorRole: session.activeStaff.role,
        action: 'DISCOUNT_APPLIED',
        entityType: 'order',
        entityId: orderId,
        metadata: { invoiceNumber, discountMinor: calc.discountMinor, reason: parsed.data.discountReason || '' },
        ipAddress: getClientIp(c),
      });
    }

    const payload = {
      id: orderId,
      invoiceNumber,
      tableLabel: resolvedTableLabel,
      channel: parsed.data.channel,
      status: 'received',
      paymentStatus: parsed.data.paymentStatus,
      paymentMethod: parsed.data.paymentMethod,
      subtotalMinor: calc.subtotalMinor,
      discountMinor: calc.discountMinor,
      taxMinor: calc.taxMinor,
      serviceChargeMinor: calc.serviceChargeMinor,
      totalMinor: calc.totalMinor,
      items: calc.lines,
      createdAt: new Date().toISOString(),
    };
    publishRestaurantEvent(rest.id, 'order.created', payload);
    return c.json({ order: payload }, 201);
  }
);

// Update order status (KDS workflow + void with mandatory audit trail)
portalRoutes.patch('/orders/:id/status', async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      status: z.enum(['received', 'preparing', 'ready', 'served', 'voided']),
      reason: z.string().max(160).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid status.' }, 400);

  const db = getDb();
  const order = db.prepare(`SELECT id, invoice_number, status, total_minor FROM orders WHERE id = ? AND restaurant_id = ?`).get(id, rest.id) as Record<string, unknown> | undefined;
  if (!order) return c.json({ error: 'Order not found.' }, 404);

  // Only owner/manager can void an order (anti-theft protection)
  if (parsed.data.status === 'voided' && !['owner', 'manager'].includes(session.activeStaff.role) && !session.impersonatedBy) {
    return c.json({ error: 'Only Owner or Manager can void an order.' }, 403);
  }

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const col =
    parsed.data.status === 'preparing' ? 'preparing_at' :
    parsed.data.status === 'ready' ? 'ready_at' :
    parsed.data.status === 'served' ? 'served_at' : null;

  if (col) {
    db.prepare(`UPDATE orders SET status = ?, ${col} = ? WHERE id = ? AND restaurant_id = ?`).run(parsed.data.status, now, id, rest.id);
  } else {
    db.prepare(`UPDATE orders SET status = ? WHERE id = ? AND restaurant_id = ?`).run(parsed.data.status, id, rest.id);
  }

  if (parsed.data.status === 'voided') {
    db.prepare(`UPDATE orders SET payment_status = 'refunded' WHERE id = ? AND restaurant_id = ? AND payment_status = 'paid'`).run(id, rest.id);
    writeAuditLog({
      restaurantId: rest.id,
      actorUserId: session.activeStaff.id,
      actorName: session.activeStaff.name,
      actorRole: session.activeStaff.role,
      action: 'ORDER_VOIDED',
      entityType: 'order',
      entityId: id,
      metadata: {
        invoiceNumber: order.invoice_number,
        previousStatus: order.status,
        amountMinor: order.total_minor,
        reason: parsed.data.reason || 'Unspecified',
      },
      ipAddress: getClientIp(c),
    });
  }

  publishRestaurantEvent(rest.id, 'order.updated', { id, status: parsed.data.status });
  return c.json({ ok: true });
});

// Mark payment collected
portalRoutes.patch('/orders/:id/payment', requireRole(['owner', 'manager', 'cashier']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const id = c.req.param('id') || '';
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      paymentMethod: z.enum(['cash', 'upi', 'card', 'online', 'split']),
      paymentStatus: z.enum(['paid', 'refunded']).default('paid'),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid payment payload.' }, 400);

  const db = getDb();
  const order = db.prepare(`SELECT id, invoice_number, total_minor FROM orders WHERE id = ? AND restaurant_id = ?`).get(id, rest.id) as Record<string, unknown> | undefined;
  if (!order) return c.json({ error: 'Order not found.' }, 404);

  db.prepare(`UPDATE orders SET payment_method = ?, payment_status = ? WHERE id = ? AND restaurant_id = ?`).run(
    parsed.data.paymentMethod,
    parsed.data.paymentStatus,
    id,
    rest.id
  );

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: parsed.data.paymentStatus === 'refunded' ? 'ORDER_REFUNDED' : 'PAYMENT_COLLECTED',
    entityType: 'order',
    entityId: id,
    metadata: { invoiceNumber: order.invoice_number, method: parsed.data.paymentMethod, amountMinor: order.total_minor },
    ipAddress: getClientIp(c),
  });

  publishRestaurantEvent(rest.id, 'order.updated', { id, paymentStatus: parsed.data.paymentStatus, paymentMethod: parsed.data.paymentMethod });
  return c.json({ ok: true });
});

portalRoutes.patch('/service-requests/:id/resolve', (c) => {
  const rest = c.get('restaurant');
  const id = c.req.param('id') || '';
  getDb()
    .prepare(`UPDATE service_requests SET status = 'resolved', resolved_at = datetime('now') WHERE id = ? AND restaurant_id = ?`)
    .run(id, rest.id);
  publishRestaurantEvent(rest.id, 'service.resolved', { id });
  return c.json({ ok: true });
});

// ---------- Unified Analytics (Gated behind `analytics` capability) ----------
portalRoutes.get('/analytics', requireCapability('analytics'), requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const days = Number(c.req.query('days') || 30);
  return c.json(buildRestaurantAnalytics(rest.id, days));
});

portalRoutes.get('/analytics/export.csv', requireCapability('exportCsv'), requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const rows = getDb()
    .prepare(`SELECT invoice_number, created_at, table_label, channel, status, payment_method, payment_status, subtotal_minor, discount_minor, tax_minor, total_minor FROM orders WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT 2000`)
    .all(rest.id) as Array<Record<string, unknown>>;

  const header = 'Invoice,CreatedAt,Table,Channel,Status,PaymentMethod,PaymentStatus,Subtotal,Discount,Tax,Total';
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [
      r.invoice_number,
      r.created_at,
      r.table_label,
      r.channel,
      r.status,
      r.payment_method,
      r.payment_status,
      (Number(r.subtotal_minor) / 100).toFixed(2),
      (Number(r.discount_minor) / 100).toFixed(2),
      (Number(r.tax_minor) / 100).toFixed(2),
      (Number(r.total_minor) / 100).toFixed(2),
    ]
      .map(escape)
      .join(',')
  );

  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${rest.slug}-orders.csv"`);
  return c.body([header, ...lines].join('\n'));
});

// ---------- Staff & Audit Logs ----------
portalRoutes.get('/staff', requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const staff = getDb()
    .prepare(`SELECT id, email, name, role, mfa_enabled, active, pin_hash IS NOT NULL as has_pin, created_at FROM users WHERE restaurant_id = ? ORDER BY created_at ASC`)
    .all(rest.id) as Array<Record<string, unknown>>;
  return c.json({
    staff: staff.map((s) => ({
      id: s.id,
      email: s.email,
      name: s.name,
      role: s.role,
      mfaEnabled: Boolean(s.mfa_enabled),
      active: Boolean(s.active),
      hasPin: Boolean(s.has_pin),
      createdAt: s.created_at,
    })),
  });
});

portalRoutes.post('/staff', requireRole(['owner', 'manager']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().min(2).max(80),
      email: z.string().email().max(160),
      role: z.enum(['manager', 'cashier', 'kitchen']),
      password: z.string().min(8).max(200),
      pin: z.string().regex(/^\d{4,6}$/),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid staff details.' }, 400);

  const db = getDb();
  const id = generateId('usr');
  try {
    db.prepare(`
      INSERT INTO users (id, restaurant_id, email, name, role, password_hash, pin_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, rest.id, parsed.data.email.trim().toLowerCase(), parsed.data.name.trim(), parsed.data.role, hashSecret(parsed.data.password), hashSecret(parsed.data.pin));
  } catch {
    return c.json({ error: 'Email already exists.' }, 409);
  }

  writeAuditLog({
    restaurantId: rest.id,
    actorUserId: session.activeStaff.id,
    actorName: session.activeStaff.name,
    actorRole: session.activeStaff.role,
    action: 'STAFF_CREATED',
    entityType: 'user',
    entityId: id,
    metadata: { name: parsed.data.name, role: parsed.data.role },
    ipAddress: getClientIp(c),
  });
  return c.json({ id }, 201);
});

portalRoutes.get('/audit-logs', requireRole(['owner', 'manager']), (c) => {
  const rest = c.get('restaurant');
  const logs = getDb()
    .prepare(`SELECT id, actor_name, actor_role, action, entity_type, entity_id, metadata_json, ip_address, created_at FROM audit_logs WHERE restaurant_id = ? ORDER BY created_at DESC LIMIT 100`)
    .all(rest.id) as Array<Record<string, unknown>>;
  return c.json({
    logs: logs.map((l) => ({
      id: l.id,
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

// ---------- Promos & Settings ----------
portalRoutes.get('/promos', (c) => {
  const rest = c.get('restaurant');
  const promos = getDb()
    .prepare(`SELECT id, code, description, discount_bps, min_order_minor, active FROM promos WHERE restaurant_id = ? ORDER BY created_at DESC`)
    .all(rest.id);
  return c.json({ promos });
});

portalRoutes.post('/promos', requireCapability('promos'), requireRole(['owner', 'manager']), async (c) => {
  const rest = c.get('restaurant');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      code: z.string().min(3).max(20).regex(/^[A-Za-z0-9]+$/),
      description: z.string().max(120).optional(),
      discountPct: z.number().min(1).max(75),
      minOrderMinor: z.number().int().min(0).default(0),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid promo code.' }, 400);

  const id = generateId('prm');
  try {
    getDb()
      .prepare(`INSERT INTO promos (id, restaurant_id, code, description, discount_bps, min_order_minor) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, rest.id, parsed.data.code.toUpperCase(), parsed.data.description || '', Math.round(parsed.data.discountPct * 100), parsed.data.minOrderMinor);
  } catch {
    return c.json({ error: 'Promo code already exists.' }, 409);
  }
  return c.json({ id }, 201);
});

portalRoutes.patch('/settings', requireRole(['owner']), async (c) => {
  const rest = c.get('restaurant');
  const session = c.get('session');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().min(2).max(80).optional(),
      tagline: z.string().max(140).optional(),
      cuisine: z.string().max(60).optional(),
      address: z.string().max(240).optional(),
      phone: z.string().max(30).optional(),
      gstNumber: z.string().max(30).optional(),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      taxRateBps: z.number().int().min(0).max(3000).optional(),
      serviceChargeBps: z.number().int().min(0).max(2000).optional(),
      openingHours: z.string().max(80).optional(),
      customDomain: z.string().max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' }, 400);

  const map: Record<string, string> = {
    name: 'name',
    tagline: 'tagline',
    cuisine: 'cuisine',
    address: 'address',
    phone: 'phone',
    gstNumber: 'gst_number',
    accentColor: 'accent_color',
    taxRateBps: 'tax_rate_bps',
    serviceChargeBps: 'service_charge_bps',
    openingHours: 'opening_hours',
    customDomain: 'custom_domain',
  };
  const updates: string[] = [];
  const vals: Array<string | number> = [];
  for (const [k, col] of Object.entries(map)) {
    const val = (parsed.data as Record<string, unknown>)[k];
    if (val !== undefined) {
      updates.push(`${col} = ?`);
      vals.push(val as string | number);
    }
  }
  if (updates.length) {
    updates.push("updated_at = datetime('now')");
    vals.push(rest.id);
    getDb().prepare(`UPDATE restaurants SET ${updates.join(', ')} WHERE id = ?`).run(...vals);
    writeAuditLog({
      restaurantId: rest.id,
      actorUserId: session.activeStaff.id,
      actorName: session.activeStaff.name,
      actorRole: session.activeStaff.role,
      action: 'SETTINGS_UPDATED',
      entityType: 'restaurant',
      entityId: rest.id,
      metadata: parsed.data,
      ipAddress: getClientIp(c),
    });
  }
  return c.json({ ok: true });
});
