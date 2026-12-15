import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { connectionLinkUsagesSql, readCrossReadAccess } from './connection-link-usages';

type Query = Record<string, unknown> | undefined;

/** The most owners of one kind a read names. */
export const OWNER_IDS_MAX = 200;

/** A physical network link of an owner: a shared configuration, or a binding with its own link. */
export type OwnerConnectionLink = {
  id: string;
  owner: 'binding' | 'shared_config';
  shared_config_id: string | null;
  interface_binding_id: string | null;
  connection_id: string;
  notes: string | null;
  /** The usages of the physical link: the bindings of its configuration, or its binding. */
  usage_count: number;
  connection: {
    id: string; connection_reference: string; name: string; topology: string; lifecycle: string;
    criticality: string; data_class: string; contains_pii: boolean;
  };
};

/** Distinct ids of `field`, repeated or separated by commas; at most `OWNER_IDS_MAX`. */
function ownerIds(query: Query, field: string): string[] {
  const raw = query?.[field];
  if (raw === undefined) return [];
  const values = (Array.isArray(raw) ? raw : [raw]).flatMap((value) => (typeof value === 'string' ? value.split(',') : [value]));
  if (values.some((value) => typeof value !== 'string')) throw interfaceQueryInvalid(field, `${field} must be a list of ids.`);
  const ids = [...new Set((values as string[]).map((value) => value.trim().toLowerCase()).filter(Boolean))];
  if (ids.some((id) => !isUuid(id))) throw interfaceQueryInvalid(field, `${field} must be a list of ids.`);
  if (ids.length > OWNER_IDS_MAX) throw interfaceQueryInvalid(field, `${field} takes at most ${OWNER_IDS_MAX} ids.`);
  return ids;
}

/**
 * The network links of a line of the map, by owner: those of the shared configurations `shared_config_ids` and those
 * the bindings `interface_binding_ids` own themselves (a binding on a configuration owns none), one item per physical
 * link, in one query. Applications reader; without Infrastructure, nothing about the network (`withheld`). An id of
 * another tenant, or gone, reads nothing.
 */
export async function readConnectionLinksByOwner(mg: EntityManager, reader: InterfaceUsageReader, query: Query) {
  await assertInterfaceUsageReader(mg, reader);
  const configIds = ownerIds(query, 'shared_config_ids');
  const bindingIds = ownerIds(query, 'interface_binding_ids');
  if (!configIds.length && !bindingIds.length) {
    throw interfaceQueryInvalid('shared_config_ids', 'Name at least one shared configuration or binding.');
  }
  if (!(await readCrossReadAccess(mg, reader)).infrastructure) return { items: [], withheld: 'infrastructure' as const };
  const rows: Array<Omit<OwnerConnectionLink, 'connection'> & Omit<OwnerConnectionLink['connection'], 'id'>> = await mg.query(
    `SELECT x.id, CASE WHEN x.shared_config_id IS NULL THEN 'binding' ELSE 'shared_config' END AS owner,
            x.shared_config_id, x.interface_binding_id, x.connection_id, x.notes,
            (SELECT count(v.interface_binding_id)::int FROM (${connectionLinkUsagesSql('$1')}) v WHERE v.link_id = x.id) AS usage_count,
            c.connection_reference, c.name, c.topology, c.lifecycle, c.criticality, c.data_class, c.contains_pii
       FROM interface_connection_links x
       JOIN connections c ON c.tenant_id = x.tenant_id AND c.id = x.connection_id
      WHERE x.tenant_id = $1 AND (x.shared_config_id = ANY($2::uuid[]) OR x.interface_binding_id = ANY($3::uuid[]))
      ORDER BY c.name, c.connection_reference, x.id`,
    [reader.tenantId, configIds, bindingIds],
  );
  const items: OwnerConnectionLink[] = rows.map(({ connection_reference, name, topology, lifecycle, criticality, data_class,
    contains_pii, ...link }) => ({
    ...link,
    connection: { id: link.connection_id, connection_reference, name, topology, lifecycle, criticality, data_class, contains_pii },
  }));
  return { items, withheld: null };
}
