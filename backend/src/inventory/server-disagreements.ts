import type { EntityManager } from 'typeorm';
import type { OperatingSystemService } from '../technologies/operating-system.service';
import { operatingSystemLabelSql } from '../technologies/operating-system-codes';
import { systemsHeldByGlpi } from './glpi/glpi-hold';
import { operatingSystemOf } from './inventory-plan';
import { INVENTORY_HOST_TYPE } from './inventory.types';
import { fieldDifferences, serverRecords, type FieldDifference } from './server-fields';
import type { ObservedHost } from './server-recognition';

export type Disagreement = Omit<FieldDifference, 'field'> & { field: FieldDifference['field'] | 'operating_system' };

/** What each inventory says otherwise than the record of a server, for its page: both values, by source. */
export async function inventoryDisagreements(mg: EntityManager, tenantId: string, assetId: string, systems: Pick<OperatingSystemService, 'preview'>): Promise<Map<string, Disagreement[]>> {
  const found = new Map<string, Disagreement[]>();
  for (const { netbox, recorded } of await systemsHeldByGlpi(mg, tenantId, assetId)) found.set('netbox', [{ field: 'operating_system', recorded, read: netbox }]);
  const [glpi]: Array<{ observed: ObservedHost; recorded: string | null }> = await mg.query(
    `SELECT h.observed, ${operatingSystemLabelSql('a')} AS recorded FROM asset_external_links h JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
      WHERE h.tenant_id = $1 AND h.asset_id = $2 AND h.source = 'glpi' AND h.external_type = '${INVENTORY_HOST_TYPE}' AND h.state = 'linked'`,
    [tenantId, assetId],
  );
  if (!glpi) return found;
  const said: Disagreement[] = fieldDifferences(glpi.observed, (await serverRecords(mg, tenantId, [assetId])).get(assetId)!);
  const system = operatingSystemOf(glpi.observed.os);
  const read = system && ((await systems.preview(mg, tenantId, system.label))?.label ?? system.label);
  if (read && glpi.recorded && read.toLowerCase() !== glpi.recorded.toLowerCase()) said.push({ field: 'operating_system', recorded: glpi.recorded, read });
  if (said.length > 0) found.set('glpi', said);
  return found;
}
