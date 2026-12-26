import { generateId } from './crypto.js';
import { getDb } from './db.js';

export interface AuditInput {
  restaurantId?: string | null;
  actorUserId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export function writeAuditLog(input: AuditInput): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_logs (
      id, restaurant_id, actor_user_id, actor_name, actor_role,
      action, entity_type, entity_id, metadata_json, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('aud'),
    input.restaurantId ?? null,
    input.actorUserId ?? null,
    input.actorName,
    input.actorRole,
    input.action,
    input.entityType,
    input.entityId ?? null,
    JSON.stringify(input.metadata ?? {}),
    input.ipAddress ?? ''
  );
}
