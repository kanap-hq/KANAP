import type { EntityManager } from 'typeorm';
import { isScopeUserId, resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { requestContextMissing } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';

/**
 * A physical network link (one row of interface_connection_links) and one of its usages. A private
 * link has its binding as its only usage. A link on a shared configuration has one row per binding
 * using that configuration, or a single row without usage (null usage columns) when none does.
 */
export type ConnectionLinkUsage = {
  tenant_id: string;
  link_id: string;
  connection_id: string;
  notes: string | null;
  owner: 'binding' | 'shared_config';
  shared_config_id: string | null;
  interface_binding_id: string | null;
  interface_id: string | null;
  interface_instance_id: string | null;
  /** The environment the usage is attached to (its interface instance), not a deployment's. */
  environment: string | null;
  interface_leg_id: string | null;
};

/** At least one bound is required; each given bound restricts the rows (an empty set reads nothing). */
export type ConnectionLinkUsageBounds = {
  connectionIds?: string[];
  interfaceIds?: string[];
  interfaceInstanceIds?: string[];
  bindingIds?: string[];
};

/**
 * One row per physical link and usage, in the tenant given by the SQL expression `tenantSql`.
 * The two owners are separate branches: a private link and its binding; a shared link, then every
 * binding of its configuration (outer join: a configuration without usage keeps its link).
 */
export function connectionLinkUsagesSql(tenantSql: string): string {
  const usage = 'b.id AS interface_binding_id, b.interface_id, b.interface_instance_id, b.environment, b.interface_leg_id';
  return `
  SELECT x.tenant_id, x.id AS link_id, x.connection_id, x.notes, 'binding'::text AS owner,
         NULL::uuid AS shared_config_id, ${usage}
    FROM interface_connection_links x
    JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.id = x.interface_binding_id
   WHERE x.tenant_id = ${tenantSql} AND x.interface_binding_id IS NOT NULL
  UNION ALL
  SELECT x.tenant_id, x.id, x.connection_id, x.notes, 'shared_config'::text,
         x.shared_config_id, ${usage}
    FROM interface_connection_links x
    LEFT JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.shared_config_id = x.shared_config_id
   WHERE x.tenant_id = ${tenantSql} AND x.shared_config_id IS NOT NULL`;
}

/** A physical link as stored. */
export type StoredConnectionLink = {
  id: string; connection_id: string; notes: string | null; interface_binding_id: string | null; shared_config_id: string | null;
};

/**
 * The rows of `connectionLinkUsagesSql` for `links`, put together in code from `bindings` read by ids: a private link
 * with its binding when it is among them, a link on a shared configuration with each of them using it, or alone (null
 * binding) when none does. Read joined to the usages of the workspace, a planner with stale statistics reads a whole
 * table for each link or usage.
 */
export function linkUsagesOf<B extends { id: string; shared_config_id: string | null }>(links: StoredConnectionLink[], bindings: B[]) {
  const byId = new Map(bindings.map((binding) => [binding.id, binding]));
  const byConfig = new Map<string, B[]>();
  for (const binding of byId.values()) {
    if (binding.shared_config_id) byConfig.set(binding.shared_config_id, [...(byConfig.get(binding.shared_config_id) ?? []), binding]);
  }
  return links.flatMap((link) => [
    ...(link.interface_binding_id && byId.has(link.interface_binding_id)
      ? [{ link, owner: 'binding' as const, shared_config_id: null, binding: byId.get(link.interface_binding_id)! as B | null }] : []),
    ...(link.shared_config_id ? (byConfig.get(link.shared_config_id) ?? [null])
      .map((binding) => ({ link, owner: 'shared_config' as const, shared_config_id: link.shared_config_id, binding })) : []),
  ]);
}

/**
 * The positions of rows put together in code, in the order the database sorts `columns` (one value per row, cast to its
 * type, ascending, nulls last, text by its collation), as the ORDER BY of a joined read sorted them.
 */
export async function databaseOrder(mg: EntityManager, columns: Array<[type: 'text' | 'int' | 'uuid', values: unknown[]]>): Promise<number[]> {
  if (!columns[0][1].length) return [];
  const keys = columns.map((_, i) => `k${i}`);
  const rows: Array<{ position: string }> = await mg.query(
    `SELECT r.position FROM unnest(${columns.map(([type], i) => `$${i + 1}::${type}[]`).join(', ')}) WITH ORDINALITY AS r(${keys.join(', ')}, position)
      ORDER BY ${keys.join(', ')}`, columns.map(([, values]) => values));
  return rows.map((row) => Number(row.position) - 1);
}

const boundColumns = {
  connectionIds: 'connection_id',
  interfaceIds: 'interface_id',
  interfaceInstanceIds: 'interface_instance_id',
  bindingIds: 'interface_binding_id',
} as const;

/** Physical links and their usages within the given bounds, in one query. */
export async function readConnectionLinkUsages(
  mg: EntityManager, tenantId: string, by: ConnectionLinkUsageBounds,
): Promise<ConnectionLinkUsage[]> {
  const bounds = (Object.keys(boundColumns) as Array<keyof typeof boundColumns>)
    .filter((key) => by[key] !== undefined);
  if (!bounds.length) throw new Error('readConnectionLinkUsages needs at least one bound');
  if (bounds.some((key) => by[key]!.length === 0)) return [];
  const params: unknown[] = [tenantId];
  const where = bounds.map((key) => `u.${boundColumns[key]} = ANY($${params.push(by[key])}::uuid[])`);
  return mg.query(
    `SELECT u.* FROM (${connectionLinkUsagesSql('$1')}) u
      WHERE ${where.join(' AND ')}
      ORDER BY u.connection_id, u.link_id, u.interface_binding_id NULLS FIRST`,
    params,
  );
}

export type CrossReadAccess = { applications: boolean; infrastructure: boolean };

/**
 * Which side of a link the reader may see: interface data from a connection needs Applications,
 * connection or server data from an interface needs Infrastructure, read access in both cases and
 * never as a restricted business contributor. A reader outside the session's tenant is refused.
 */
export async function readCrossReadAccess(mg: EntityManager, reader: InterfaceUsageReader): Promise<CrossReadAccess> {
  const [scope] = await mg.query('SELECT app_current_tenant() AS tenant_id');
  if (!reader.tenantId || scope.tenant_id !== reader.tenantId || !isScopeUserId(reader.userId)) {
    throw requestContextMissing('The reader does not match the request.');
  }
  const reads = async (resource: 'applications' | 'infrastructure') => hasLevel(reader, resource, 'reader')
    && !await resolveBusinessContributorScopeForUser({ ...reader, manager: mg }, resource, 'reader');
  return { applications: await reads('applications'), infrastructure: await reads('infrastructure') };
}
