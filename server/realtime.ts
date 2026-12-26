/**
 * Tenant-scoped Server-Sent Events (SSE) pub/sub broker.
 * Ensures restaurant A's live kitchen/order events NEVER leak to restaurant B.
 */

type Listener = (event: string, data: unknown) => void;

const restaurantChannels = new Map<string, Set<Listener>>();

export function subscribeRestaurant(restaurantId: string, listener: Listener): () => void {
  let set = restaurantChannels.get(restaurantId);
  if (!set) {
    set = new Set();
    restaurantChannels.set(restaurantId, set);
  }
  set.add(listener);
  return () => {
    const current = restaurantChannels.get(restaurantId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      restaurantChannels.delete(restaurantId);
    }
  };
}

export function publishRestaurantEvent(restaurantId: string, event: string, data: unknown): void {
  const listeners = restaurantChannels.get(restaurantId);
  if (!listeners || listeners.size === 0) return;
  for (const listener of listeners) {
    try {
      listener(event, data);
    } catch {
      // Drop broken streams silently; cleanup occurs on abort
    }
  }
}

export function getActiveStreamCount(): number {
  let total = 0;
  for (const set of restaurantChannels.values()) total += set.size;
  return total;
}
