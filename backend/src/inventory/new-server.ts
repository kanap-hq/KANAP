import type { EntityManager } from 'typeorm';
import type { ObservedHost } from './server-recognition';

/** What a new record needs, and no inventory says. */
export type NewAsset = { kind: string; environment: string; location_id: string };

const VIRTUAL = /\b(?:virtual|virtuell\w*|virtuel\w*|vm|vmware|qemu|kvm|xen|hyper-?v|virtualbox|proxmox|openstack|ec2)\b/i;
const PHYSICAL = /\b(?:physical|physique|physisch\w*|f[ií]sic[oa]|bare ?metal|rack ?mount|blade|tower|chassis)\b/i;
const [MACHINE, PHYSICAL_SERVER] = ['virtual_machine', 'physical_server'];

/** The type a machine's own words say, among those of the workspace. */
function kindOf(observed: ObservedHost, kinds: ReadonlyArray<{ code: string; label: string }>): string | null {
  const said = observed.kind?.trim().toLowerCase();
  if (!said) return null;
  const named = kinds.find(({ code, label }) => code === said || label.trim().toLowerCase() === said);
  const wanted = named?.code ?? (VIRTUAL.test(said) ? MACHINE : PHYSICAL.test(said) ? PHYSICAL_SERVER : null);
  return kinds.some(({ code }) => code === wanted) ? wanted : null;
}

/**
 * What a new server is proposed with, for the person to read and change: its type as the inventory says it,
 * and for the rest what they chose last, else what most servers of the workspace have. Null for a workspace
 * without a location: a record needs one, and the server is a question.
 */
export async function newServerDefaults(mg: Pick<EntityManager, 'query'>, tenantId: string, kinds: ReadonlyArray<{ code: string; label: string }>): Promise<(observed: ObservedHost) => NewAsset | null> {
  const [last]: Array<Partial<NewAsset>> = await mg.query(
    `SELECT h.proposal->'asset'->>'kind' AS kind, h.proposal->'asset'->>'environment' AS environment, l.id AS location_id
       FROM asset_external_links h LEFT JOIN locations l ON l.tenant_id = h.tenant_id AND l.id::text = h.proposal->'asset'->>'location_id'
      WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.proposal->>'by' = 'person' AND h.proposal ? 'asset' ORDER BY h.proposal->>'at' DESC NULLS LAST LIMIT 1`, [tenantId],
  );
  const [location]: Array<{ id: string }> = await mg.query(
    `SELECT l.id FROM locations l LEFT JOIN assets a ON a.tenant_id = l.tenant_id AND a.location_id = l.id AND a.status IS DISTINCT FROM 'retired'
      WHERE l.tenant_id = $1 GROUP BY l.id, l.name ORDER BY count(a.id) DESC, lower(l.name), l.id LIMIT 1`, [tenantId],
  );
  const [common]: Array<{ kind: string }> = await mg.query(
    `SELECT kind FROM assets WHERE tenant_id = $1 AND status IS DISTINCT FROM 'retired' AND NOT is_cluster AND kind = ANY($2::text[]) GROUP BY kind ORDER BY count(*) DESC, kind DESC LIMIT 1`,
    [tenantId, [MACHINE, PHYSICAL_SERVER]],
  );
  const known = (code: string | null | undefined) => kinds.find((kind) => kind.code === code)?.code;
  const kind = known(last?.kind) ?? known(common?.kind) ?? known(MACHINE) ?? kinds[0]?.code;
  const location_id = last?.location_id ?? location?.id;
  return (observed) => (kind && location_id ? { kind: kindOf(observed, kinds) ?? kind, environment: last?.environment ?? 'prod', location_id } : null);
}
