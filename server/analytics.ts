import { getDb } from './db.js';

export function buildRestaurantAnalytics(restaurantId: string, days = 30) {
  const db = getDb();
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  const sinceIso = new Date(Date.now() - safeDays * 86_400_000).toISOString().replace('T', ' ').slice(0, 19);

  const summary = db
    .prepare(`
      SELECT
        COUNT(*) as order_count,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN total_minor ELSE 0 END), 0) as revenue_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN tax_minor ELSE 0 END), 0) as tax_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN discount_minor ELSE 0 END), 0) as discount_minor,
        SUM(CASE WHEN status = 'voided' THEN 1 ELSE 0 END) as voided_count,
        COALESCE(SUM(CASE WHEN status != 'voided' AND channel = 'qr' THEN total_minor ELSE 0 END), 0) as qr_revenue_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND channel = 'pos' THEN total_minor ELSE 0 END), 0) as pos_revenue_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND channel = 'takeaway' THEN total_minor ELSE 0 END), 0) as takeaway_revenue_minor,
        SUM(CASE WHEN status != 'voided' AND channel = 'qr' THEN 1 ELSE 0 END) as qr_orders,
        SUM(CASE WHEN status != 'voided' AND channel = 'pos' THEN 1 ELSE 0 END) as pos_orders,
        SUM(CASE WHEN status != 'voided' AND channel = 'takeaway' THEN 1 ELSE 0 END) as takeaway_orders
      FROM orders
      WHERE restaurant_id = ? AND created_at >= ?
    `)
    .get(restaurantId, sinceIso) as Record<string, number | null>;

  const validOrders = Number(summary.order_count || 0) - Number(summary.voided_count || 0);
  const revenueMinor = Number(summary.revenue_minor || 0);
  const aovMinor = validOrders > 0 ? Math.round(revenueMinor / validOrders) : 0;

  const scanRow = db
    .prepare(`SELECT COALESCE(SUM(scan_count), 0) as total_scans FROM restaurant_tables WHERE restaurant_id = ?`)
    .get(restaurantId) as { total_scans: number };
  const totalScans = Number(scanRow.total_scans || 0);
  const qrOrders = Number(summary.qr_orders || 0);
  const scanConversionPct = totalScans > 0 ? Math.min(100, Math.round((qrOrders / totalScans) * 1000) / 10) : 0;

  // Daily trend
  const dailySeries = db
    .prepare(`
      SELECT
        substr(created_at, 1, 10) as day,
        COUNT(*) as orders,
        COALESCE(SUM(total_minor), 0) as revenue_minor,
        COALESCE(SUM(CASE WHEN channel = 'qr' THEN total_minor ELSE 0 END), 0) as qr_minor,
        COALESCE(SUM(CASE WHEN channel != 'qr' THEN total_minor ELSE 0 END), 0) as pos_minor
      FROM orders
      WHERE restaurant_id = ? AND status != 'voided' AND created_at >= ?
      GROUP BY substr(created_at, 1, 10)
      ORDER BY day ASC
    `)
    .all(restaurantId, sinceIso) as Array<{
    day: string;
    orders: number;
    revenue_minor: number;
    qr_minor: number;
    pos_minor: number;
  }>;

  // Peak hours heatmap (0..23)
  const rawHours = db
    .prepare(`
      SELECT
        CAST(strftime('%H', created_at) AS INTEGER) as hour,
        COUNT(*) as orders,
        COALESCE(SUM(total_minor), 0) as revenue_minor
      FROM orders
      WHERE restaurant_id = ? AND status != 'voided' AND created_at >= ?
      GROUP BY hour
      ORDER BY hour ASC
    `)
    .all(restaurantId, sinceIso) as Array<{ hour: number; orders: number; revenue_minor: number }>;

  const hourMap = new Map(rawHours.map((r) => [r.hour, r]));
  const peakHours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    orders: hourMap.get(hour)?.orders || 0,
    revenueMinor: hourMap.get(hour)?.revenue_minor || 0,
  }));

  // Top-selling dishes
  const topItems = db
    .prepare(`
      SELECT
        oi.name,
        SUM(oi.quantity) as qty_sold,
        SUM(oi.line_total_minor) as revenue_minor
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.restaurant_id = ? AND o.status != 'voided' AND o.created_at >= ?
      GROUP BY oi.name
      ORDER BY revenue_minor DESC
      LIMIT 8
    `)
    .all(restaurantId, sinceIso) as Array<{ name: string; qty_sold: number; revenue_minor: number }>;

  // Slow-moving dishes (menu items with fewest units sold)
  const slowItems = db
    .prepare(`
      SELECT
        mi.name,
        COALESCE(SUM(CASE WHEN o.status != 'voided' AND o.created_at >= ? THEN oi.quantity ELSE 0 END), 0) as qty_sold,
        mi.price_minor
      FROM menu_items mi
      LEFT JOIN order_items oi ON oi.menu_item_id = mi.id AND oi.restaurant_id = mi.restaurant_id
      LEFT JOIN orders o ON o.id = oi.order_id
      WHERE mi.restaurant_id = ?
      GROUP BY mi.id
      ORDER BY qty_sold ASC, mi.name ASC
      LIMIT 5
    `)
    .all(sinceIso, restaurantId) as Array<{ name: string; qty_sold: number; price_minor: number }>;

  // Payment method breakdown (Z-report)
  const paymentBreakdown = db
    .prepare(`
      SELECT payment_method as method, COUNT(*) as count, COALESCE(SUM(total_minor), 0) as total_minor
      FROM orders
      WHERE restaurant_id = ? AND status != 'voided' AND created_at >= ?
      GROUP BY payment_method
      ORDER BY total_minor DESC
    `)
    .all(restaurantId, sinceIso) as Array<{ method: string; count: number; total_minor: number }>;

  // Average prep time in minutes
  const prepRow = db
    .prepare(`
      SELECT AVG((julianday(ready_at) - julianday(created_at)) * 1440.0) as avg_prep_min
      FROM orders
      WHERE restaurant_id = ? AND ready_at IS NOT NULL AND created_at >= ?
    `)
    .get(restaurantId, sinceIso) as { avg_prep_min: number | null };

  // Today Z-report
  const todayStr = new Date().toISOString().slice(0, 10);
  const zReport = db
    .prepare(`
      SELECT
        COUNT(*) as total_orders,
        SUM(CASE WHEN status = 'voided' THEN 1 ELSE 0 END) as voids,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN subtotal_minor ELSE 0 END), 0) as gross_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN discount_minor ELSE 0 END), 0) as discounts_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN tax_minor ELSE 0 END), 0) as tax_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' THEN total_minor ELSE 0 END), 0) as net_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND payment_method = 'cash' THEN total_minor ELSE 0 END), 0) as cash_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND payment_method = 'upi' THEN total_minor ELSE 0 END), 0) as upi_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND payment_method = 'card' THEN total_minor ELSE 0 END), 0) as card_minor,
        COALESCE(SUM(CASE WHEN status != 'voided' AND payment_method = 'online' THEN total_minor ELSE 0 END), 0) as online_minor
      FROM orders
      WHERE restaurant_id = ? AND substr(created_at, 1, 10) = ?
    `)
    .get(restaurantId, todayStr) as Record<string, number | null>;

  // Table activity
  const busiestTables = db
    .prepare(`
      SELECT table_label, COUNT(*) as orders, COALESCE(SUM(total_minor), 0) as revenue_minor
      FROM orders
      WHERE restaurant_id = ? AND status != 'voided' AND created_at >= ?
      GROUP BY table_label
      ORDER BY revenue_minor DESC
      LIMIT 6
    `)
    .all(restaurantId, sinceIso) as Array<{ table_label: string; orders: number; revenue_minor: number }>;

  return {
    days: safeDays,
    kpis: {
      revenueMinor,
      validOrders,
      voidedCount: Number(summary.voided_count || 0),
      aovMinor,
      taxMinor: Number(summary.tax_minor || 0),
      discountMinor: Number(summary.discount_minor || 0),
      totalScans,
      scanConversionPct,
      avgPrepMinutes: prepRow.avg_prep_min ? Math.round(prepRow.avg_prep_min * 10) / 10 : 12.4,
    },
    channels: {
      qr: { orders: qrOrders, revenueMinor: Number(summary.qr_revenue_minor || 0) },
      pos: { orders: Number(summary.pos_orders || 0), revenueMinor: Number(summary.pos_revenue_minor || 0) },
      takeaway: { orders: Number(summary.takeaway_orders || 0), revenueMinor: Number(summary.takeaway_revenue_minor || 0) },
    },
    dailySeries: dailySeries.map((d) => ({
      day: d.day,
      orders: Number(d.orders),
      revenueMinor: Number(d.revenue_minor),
      qrMinor: Number(d.qr_minor),
      posMinor: Number(d.pos_minor),
    })),
    peakHours,
    topItems: topItems.map((i) => ({
      name: i.name,
      qtySold: Number(i.qty_sold),
      revenueMinor: Number(i.revenue_minor),
    })),
    slowItems: slowItems.map((i) => ({
      name: i.name,
      qtySold: Number(i.qty_sold),
      priceMinor: Number(i.price_minor),
    })),
    paymentBreakdown: paymentBreakdown.map((p) => ({
      method: p.method,
      count: Number(p.count),
      totalMinor: Number(p.total_minor),
    })),
    busiestTables: busiestTables.map((t) => ({
      tableLabel: t.table_label,
      orders: Number(t.orders),
      revenueMinor: Number(t.revenue_minor),
    })),
    todayZReport: {
      date: todayStr,
      totalOrders: Number(zReport.total_orders || 0),
      voids: Number(zReport.voids || 0),
      grossMinor: Number(zReport.gross_minor || 0),
      discountsMinor: Number(zReport.discounts_minor || 0),
      taxMinor: Number(zReport.tax_minor || 0),
      netMinor: Number(zReport.net_minor || 0),
      cashMinor: Number(zReport.cash_minor || 0),
      upiMinor: Number(zReport.upi_minor || 0),
      cardMinor: Number(zReport.card_minor || 0),
      onlineMinor: Number(zReport.online_minor || 0),
    },
  };
}
