import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readEffectiveRiskOfConnections } from '../connections/services/connections-base.service';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import type { ClassificationCatalog } from '../it-ops-settings/classification-catalog';
import { readCrossReadAccess } from './connection-link-usages';

type Query = Record<string, unknown> | undefined;

/** The most usages a read names: an address of more would exceed what a proxy takes. */
export const OWNER_IDS_MAX = 100;

/** A network link of a usage (binding). */
export type OwnerConnectionLink = {
  id: string;
  interface_binding_id: string;
  connection_id: string;
  notes: string | null;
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
 * The network links of a line of the map: those of the bindings `interface_binding_ids`, with the effective risk of
 * their connections. At most `OWNER_IDS_MAX` ids. Applications reader; without
 * Infrastructure, nothing about the network (`withheld`). An id of another tenant, or gone, reads nothing.
 */
export async function readConnectionLinksByOwner(
  mg: EntityManager, reader: InterfaceUsageReader, query: Query, readCatalog: () => Promise<ClassificationCatalog>,
) {
  await assertInterfaceUsageReader(mg, reader);
  const bindingIds = ownerIds(query, 'interface_binding_ids');
  if (!bindingIds.length) throw interfaceQueryInvalid('interface_binding_ids', 'Name at least one binding.');
  if (bindingIds.length > OWNER_IDS_MAX) {
    throw interfaceQueryInvalid('interface_binding_ids', `interface_binding_ids takes at most ${OWNER_IDS_MAX} ids.`);
  }
  if (!(await readCrossReadAccess(mg, reader)).infrastructure) return { items: [], withheld: 'infrastructure' as const };
  type Stored = Pick<OwnerConnectionLink['connection'], 'connection_reference' | 'name' | 'topology' | 'lifecycle' | 'criticality'
    | 'data_class' | 'contains_pii' | 'risk_mode'>;
  const rows: Array<Omit<OwnerConnectionLink, 'connection'> & Stored> = await mg.query(
    `SELECT x.id, x.interface_binding_id, x.connection_id, x.notes,
            c.connection_reference, c.name, c.topology, c.lifecycle, c.criticality, c.data_class, c.contains_pii,
            c.risk_mode
       FROM interface_connection_links x
       JOIN connections c ON c.tenant_id = x.tenant_id AND c.id = x.connection_id
      WHERE x.tenant_id = $1 AND x.interface_binding_id = ANY($2::uuid[])
      ORDER BY c.name, c.connection_reference, x.id`,
    [reader.tenantId, bindingIds],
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
