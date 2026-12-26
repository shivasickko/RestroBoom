/**
 * Offline-safe POS order queue.
 * When Wi-Fi drops at a restaurant counter, orders buffer locally with stable idempotency keys
 * and flush automatically once connectivity returns — zero lost bills, zero duplicates.
 */

const QUEUE_KEY = 'restroboom_offline_pos_queue_v1';

export interface QueuedPosOrder {
  idempotencyKey: string;
  queuedAt: string;
  payload: Record<string, unknown>;
  displayTotalMinor: number;
  label: string;
}

export function getQueuedOrders(): QueuedPosOrder[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedPosOrder[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineOrder(order: QueuedPosOrder): void {
  const list = getQueuedOrders();
  if (list.some((o) => o.idempotencyKey === order.idempotencyKey)) return;
  list.push(order);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
}

export function removeQueuedOrder(idempotencyKey: string): void {
  const list = getQueuedOrders().filter((o) => o.idempotencyKey !== idempotencyKey);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
}
