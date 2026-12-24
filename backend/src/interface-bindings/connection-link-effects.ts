import type { EntityManager } from 'typeorm';
import type { AuditParent } from '../audit/audit-parent-rules';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';

/** A network link as stored, with the interface its history belongs to. */
export type ConnectionLinkRecord = Record<string, unknown> & { id: string; connection_id: string; parent: AuditParent };

/**
 * The risk mode of the connections whose links a command changed, as the link routes keep it: `derived`
 * at a first link (`created`, just written) from `manual`, `manual` again from `derived` once the last link
 * of a connection in `lost` is gone. The caller holds the connections' locks. One change per connection.
 */
export async function followConnectionRiskModes(
  mg: EntityManager, tenantId: string, created: ReadonlyArray<{ id: string; connection_id: string }>, lost: readonly string[],
): Promise<Array<{ id: string; before: unknown; after: unknown }>> {
  if (!created.length && !lost.length) return [];
  return mg.query(
    `WITH changed AS (UPDATE connections c SET risk_mode = CASE c.risk_mode WHEN 'manual' THEN 'derived' ELSE 'manual' END
       FROM connections o WHERE c.tenant_id = $1 AND o.tenant_id = $1 AND o.id = c.id AND (
         (c.id = ANY($2::uuid[]) AND c.risk_mode = 'manual' AND NOT EXISTS (SELECT 1 FROM interface_connection_links l
            WHERE l.tenant_id = $1 AND l.connection_id = c.id AND l.id <> ALL($3::uuid[])))
         OR (c.id = ANY($4::uuid[]) AND c.risk_mode = 'derived' AND NOT EXISTS (SELECT 1 FROM interface_connection_links l
            WHERE l.tenant_id = $1 AND l.connection_id = c.id)))
       RETURNING c.id, to_jsonb(o) AS before, to_jsonb(c) AS after) SELECT * FROM changed ORDER BY id`,
    [tenantId, created.map((link) => link.connection_id), created.map((link) => link.id), [...new Set(lost)]],
  );
}

/** The links named, those of these bindings and those of these connections, as stored, by id, each with its history parent. */
export async function readConnectionLinks(
  mg: EntityManager, tenantId: string, of: { ids?: readonly string[]; bindingIds?: readonly string[]; connectionIds?: readonly string[] },
): Promise<ConnectionLinkRecord[]> {
  const rows: Array<Record<string, unknown> & { id: string; connection_id: string; parent_id: string }> = await mg.query(
    `SELECT l.*, b.interface_id AS parent_id
       FROM interface_connection_links l
       LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.id = l.interface_binding_id
      WHERE l.tenant_id = $1 AND (l.id = ANY($2::uuid[]) OR l.interface_binding_id = ANY($3::uuid[]) OR l.connection_id = ANY($4::uuid[]))
      ORDER BY l.id`,
    [tenantId, of.ids ?? [], of.bindingIds ?? [], of.connectionIds ?? []],
  );
  return rows.map(({ parent_id, ...link }) => ({ ...link, parent: { table: 'interfaces', id: parent_id } }));
}

/** One history entry per link created or removed, under its parent. */
export function connectionLinkEntries(
  links: readonly ConnectionLinkRecord[], action: 'create' | 'delete', userId: string | null, audit?: AuditSourceOptions,
): AuditEntry[] {
  return links.map(({ parent, ...link }) => ({
    table: 'interface_connection_links', recordId: link.id, action,
    before: action === 'delete' ? link : null, after: action === 'create' ? link : null, userId, ...audit, parent,
  }));
}

/**
 * The effects of links a write created or removed (a removed binding's links go by cascade): their history,
 * and the risk mode of their connections (`followConnectionRiskModes`), with one entry per connection changed.
 * The caller holds the connections' locks.
 */
export async function writeConnectionLinkEffects(
  mg: EntityManager, tenantId: string, links: { created?: readonly ConnectionLinkRecord[]; removed?: readonly ConnectionLinkRecord[] },
  userId: string | null, audit?: AuditSourceOptions,
): Promise<void> {
  const created = links.created ?? [], removed = links.removed ?? [];
  const risk = await followConnectionRiskModes(mg, tenantId, created, removed.map((link) => link.connection_id));
  await writeAuditLogs(mg, [
    ...connectionLinkEntries(created, 'create', userId, audit), ...connectionLinkEntries(removed, 'delete', userId, audit),
    ...risk.map((row) => ({ table: 'connections', recordId: row.id, action: 'update', before: row.before, after: row.after, userId, ...audit })),
  ]);
}
