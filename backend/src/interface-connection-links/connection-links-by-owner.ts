import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readEffectiveRiskOfConnections } from '../connections/services/connections-base.service';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import type { ClassificationCatalog } from '../it-ops-settings/classification-catalog';
import { connectionLinkUsagesSql, readCrossReadAccess } from './connection-link-usages';

type Query = Record<string, unknown> | undefined;

/** The most owners a read names, both lists together: an address of more would exceed what a proxy takes. */
export const OWNER_IDS_MAX = 100;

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
  /** The stored values, and the effective risk under the names of `GET /interfaces/:id/connection-links?view=usages`. */
  connection: {
    id: string; connection_reference: string; name: string; topology: string; lifecycle: string;
    criticality: string | null; data_class: string | null; contains_pii: boolean; risk_mode: 'manual' | 'derived';
    effective_criticality: string | null; effective_data_class: string | null; effective_contains_pii: boolean;
    classification_incomplete: boolean;
  };
};

/** Distinct ids of `field`, repeated or separated by commas. */
function ownerIds(query: Query, field: string): string[] {
  const raw = query?.[field];
  if (raw === undefined) return [];
  const values = (Array.isArray(raw) ? raw : [raw]).flatMap((value) => (typeof value === 'string' ? value.split(',') : [value]));
  if (values.some((value) => typeof value !== 'string')) throw interfaceQueryInvalid(field, `${field} must be a list of ids.`);
  const ids = [...new Set((values as string[]).map((value) => value.trim().toLowerCase()).filter(Boolean))];
  if (ids.some((id) => !isUuid(id))) throw interfaceQueryInvalid(field, `${field} must be a list of ids.`);
  return ids;
}

/**
 * The network links of a line of the map, by owner: those of the shared configurations `shared_config_ids` and those
 * the bindings `interface_binding_ids` own themselves (a binding on a configuration owns none), one item per physical
 * link, with the effective risk of its connection. At most `OWNER_IDS_MAX` ids in all. Applications reader; without
 * Infrastructure, nothing about the network (`withheld`). An id of another tenant, or gone, reads nothing.
 */
export async function readConnectionLinksByOwner(
  mg: EntityManager, reader: InterfaceUsageReader, query: Query, readCatalog: () => Promise<ClassificationCatalog>,
) {
  await assertInterfaceUsageReader(mg, reader);
  const configIds = ownerIds(query, 'shared_config_ids');
  const bindingIds = ownerIds(query, 'interface_binding_ids');
  if (!configIds.length && !bindingIds.length) {
    throw interfaceQueryInvalid('shared_config_ids', 'Name at least one shared configuration or binding.');
  }
  if (configIds.length + bindingIds.length > OWNER_IDS_MAX) {
    const field = configIds.length > OWNER_IDS_MAX ? 'shared_config_ids' : 'interface_binding_ids';
    throw interfaceQueryInvalid(field, `shared_config_ids and interface_binding_ids take at most ${OWNER_IDS_MAX} ids in all.`);
  }
  if (!(await readCrossReadAccess(mg, reader)).infrastructure) return { items: [], withheld: 'infrastructure' as const };
  type Stored = Pick<OwnerConnectionLink['connection'], 'connection_reference' | 'name' | 'topology' | 'lifecycle' | 'criticality'
    | 'data_class' | 'contains_pii' | 'risk_mode'>;
  const rows: Array<Omit<OwnerConnectionLink, 'connection'> & Stored> = await mg.query(
    `SELECT x.id, CASE WHEN x.shared_config_id IS NULL THEN 'binding' ELSE 'shared_config' END AS owner,
            x.shared_config_id, x.interface_binding_id, x.connection_id, x.notes,
            (SELECT count(v.interface_binding_id)::int FROM (${connectionLinkUsagesSql('$1')}) v WHERE v.link_id = x.id) AS usage_count,
            c.connection_reference, c.name, c.topology, c.lifecycle, c.criticality, c.data_class, c.contains_pii,
            c.risk_mode
       FROM interface_connection_links x
       JOIN connections c ON c.tenant_id = x.tenant_id AND c.id = x.connection_id
      WHERE x.tenant_id = $1 AND (x.shared_config_id = ANY($2::uuid[]) OR x.interface_binding_id = ANY($3::uuid[]))
      ORDER BY c.name, c.connection_reference, x.id`,
    [reader.tenantId, configIds, bindingIds],
  );
  const risks = rows.length
    ? await readEffectiveRiskOfConnections(mg, reader.tenantId, rows.map((row) => row.connection_id), await readCatalog())
    : new Map();
  const items: OwnerConnectionLink[] = rows.map(({ connection_reference, name, topology, lifecycle, criticality, data_class,
    contains_pii, risk_mode, ...link }) => {
    const risk = risks.get(link.connection_id);
    return {
      ...link,
      connection: {
        id: link.connection_id, connection_reference, name, topology, lifecycle, criticality, data_class, contains_pii: !!contains_pii,
        risk_mode: risk_mode === 'derived' ? 'derived' : 'manual',
        effective_criticality: risk?.effective_criticality ?? null,
        effective_data_class: risk?.effective_data_class ?? null,
        effective_contains_pii: risk?.effective_contains_pii ?? false,
        classification_incomplete: risk?.classification_incomplete ?? true,
      },
    };
  });
  return { items, withheld: null };
}
