import type { EntityManager } from 'typeorm';
import type { OperatingSystemService } from '../technologies/operating-system.service';
import { operatingSystemLabelSql } from '../technologies/operating-system-codes';
import { kindAnd } from '../technologies/software-kind';
import { systemsHeldByGlpi } from './glpi/glpi-hold';
import { INVENTORY_HOST_TYPE } from './inventory.types';
import { besideRecord, readSystem, sameSystem } from './operating-system-reading';
import { fieldDifferences, serverRecords, type FieldDifference } from './server-fields';
import { sitesOf } from './server-places';
import type { ObservedHost } from './server-recognition';

export type Disagreement = Omit<FieldDifference, 'field' | 'site'> & { field: FieldDifference['field'] | 'operating_system' };

/** What each inventory says otherwise than the record of a server, for its page: both values, by source. */
export async function inventoryDisagreements(mg: EntityManager, tenantId: string, assetId: string, systems: Pick<OperatingSystemService, 'preview' | 'sameBranch'>): Promise<Map<string, Disagreement[]>> {
  const found = new Map<string, Disagreement[]>();
  for (const { netbox, recorded } of await systemsHeldByGlpi(mg, tenantId, systems, assetId)) found.set('netbox', [{ field: 'operating_system', recorded, read: netbox }]);
  const [glpi]: Array<{ observed: ObservedHost; recorded: string | null; technology: string | null }> = await mg.query(
    `SELECT h.observed, ${operatingSystemLabelSql('a')} AS recorded,
            (SELECT t.name FROM asset_technologies m JOIN technologies t ON t.tenant_id = m.tenant_id AND t.id = m.technology_id${kindAnd('t', ['technology'])} WHERE m.tenant_id = a.tenant_id AND m.asset_id = a.id AND m.is_operating_system) AS technology
       FROM asset_external_links h JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
      WHERE h.tenant_id = $1 AND h.asset_id = $2 AND h.source = 'glpi' AND h.external_type = '${INVENTORY_HOST_TYPE}' AND h.state = 'linked'`,
    [tenantId, assetId],
  );
  if (!glpi) return found;
  const sites = await sitesOf(mg, tenantId, 'glpi');
  const said: Disagreement[] = fieldDifferences(glpi.observed, (await serverRecords(mg, tenantId, [assetId])).get(assetId)!, sites.of).map(({ site: _, ...item }) => item);
  const recorded = glpi.recorded ? { label: glpi.recorded, technology: glpi.technology! } : null;
  const system = await readSystem(systems, mg, tenantId, glpi.observed.os);
  const read = system && besideRecord(system, recorded);
  if (read && recorded && !sameSystem(systems, read, recorded)) said.push({ field: 'operating_system', recorded: recorded.label, read: read.label });
  if (said.length > 0) found.set('glpi', said);
  return found;
}
