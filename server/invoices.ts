import { getDb } from './db.js';

/** Compute Indian-style financial year string (Apr–Mar), e.g. "26-27" */
export function getFiscalYear(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

/**
 * Atomically allocate the next sequential invoice number for a restaurant + fiscal year.
 * Example: RB/SPIC/26-27/0042
 */
export function nextInvoiceNumber(restaurantId: string, restaurantSlug: string, date = new Date()): string {
  const db = getDb();
  const fy = getFiscalYear(date);
  db.prepare(`
    INSERT INTO invoice_counters (restaurant_id, fiscal_year, last_seq)
    VALUES (?, ?, 1)
    ON CONFLICT(restaurant_id, fiscal_year)
    DO UPDATE SET last_seq = last_seq + 1
  `).run(restaurantId, fy);

  const row = db
    .prepare(`SELECT last_seq FROM invoice_counters WHERE restaurant_id = ? AND fiscal_year = ?`)
    .get(restaurantId, fy) as { last_seq: number };

  const prefix = restaurantSlug.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
  return `RB/${prefix}/${fy}/${String(row.last_seq).padStart(4, '0')}`;
}
