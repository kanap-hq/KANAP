import type { EntityManager } from 'typeorm';
import { INVENTORY_SOURCES } from './inventory.types';
import { sitesOf, type NewSite, type SiteAnswer, type Sites } from './server-places';
import type { ObservedHost } from './server-recognition';

/** What a new record needs. `new_location`: its site is created with it, and `location_id` is null until then. */
export type NewAsset = { kind: string; environment: string; location_id: string | null; new_location?: NewSite };
/** `site_unknown`: nobody has said which site its place is. `no_location`: no place is said, and the workspace has no site. */
export type NewServerProposal = { asset: NewAsset; missing?: undefined } | { asset?: undefined; missing: 'site_unknown' | 'no_location' };

/** The same server on this site. */
export const onSite = ({ kind, environment }: Pick<NewAsset, 'kind' | 'environment'>, answer: SiteAnswer): NewAsset => ({ kind, environment, location_id: null, ...answer });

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
 * What a new server is proposed with, for the person to read and change: its type as the inventory says it, its
 * site by the place the inventory gives (`server-places.ts`), and for the rest what they chose last, else what
 * most servers of the workspace have. A place without a site is a question, and so is a server without a place
 * in a workspace without a site. `before`: what it was already proposed with. `answer`: the site a person says.
 */
export async function newServerDefaults(mg: Pick<EntityManager, 'query'>, tenantId: string, kinds: ReadonlyArray<{ code: string; label: string }>): Promise<(source: string, observed: ObservedHost, given?: { before?: NewAsset; answer?: SiteAnswer }) => NewServerProposal> {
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
  const sites = new Map<string, Sites>();
  for (const source of INVENTORY_SOURCES) sites.set(source, await sitesOf(mg, tenantId, source));
  return (source, observed, { before, answer } = {}) => {
    if (!kind) return { missing: 'no_location' };
    const base = before ?? { kind: kindOf(observed, kinds) ?? kind, environment: last?.environment ?? 'prod', location_id: location_id ?? null };
    const said = answer ?? (observed.place ? sites.get(source)!.of(observed.place)?.answer : null);
    if (said) return { asset: onSite(base, said) };
    if (observed.place) return { missing: 'site_unknown' };
    return base.location_id || base.new_location ? { asset: base } : { missing: 'no_location' };
  };
}
