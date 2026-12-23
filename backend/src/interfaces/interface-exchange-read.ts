import { readFieldReferences } from './interface-mapping-fields';
import { In, type EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { readInterfaceInstanceCompanies } from '../interface-bindings/interface-instance-companies';
import { readCrossReadAccess, type StoredConnectionLink } from '../interface-connection-links/connection-link-usages';
import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { readBindingSources } from '../interface-bindings/interface-delivery-paths';
import { readDeliveryRoutes } from './interface-deliveries';
import { assembleInterfaceExchanges, type ExchangeHeader } from './interface-exchange';
import { InterfaceInstance } from './interface-instance.entity';
import { InterfaceMappingGroup } from './interface-mapping-group.entity';
import { InterfaceMappingRule } from './interface-mapping-rule.entity';
import { InterfaceMappingSet } from './interface-mapping-set.entity';
import { readDeclaredMiddleware } from './interface-middleware';
import { withholdServer } from './interface-treatment';
import { readEffectiveBindings, readEffectiveLegs } from './interface-usage-read';
import type { InterfaceUsageReader } from './services/interfaces-base.service';

/** Internal only. Read whole interfaces with the request manager, regardless of any view selection. */
export async function readInterfaceExchanges(
  mg: EntityManager, reader: InterfaceUsageReader, interfaceIds: readonly string[], settings: Pick<ItOpsSettingsService, 'getSettings'>,
) {
  const access = await readCrossReadAccess(mg, reader);
  if (!access.applications) throw moduleRightRequired('applications', 'reader');
  const { tenantId } = reader;
  if (!interfaceIds.length) return [];
  const headers: Omit<ExchangeHeader, 'middleware_application_ids'>[] = await mg.query(
    `SELECT tenant_id, id, lifecycle, integration_route_type AS route, source_application_id, target_application_id
       FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, [...new Set(interfaceIds)]]);
  const ids = headers.map((header) => header.id);
  if (!ids.length) return [];
  const where = { tenant_id: tenantId, interface_id: In(ids) };
  const declared = await readDeclaredMiddleware(mg, tenantId, ids, 'a.id');
  const legs = await readEffectiveLegs(mg, tenantId, ids, true);
  const bindings = await readEffectiveBindings(mg, tenantId, ids, new Map(legs.map((l) => [l.id, l])));
  // One physical link per owner, even across interfaces. Do not query the network at all without access.
  const links: StoredConnectionLink[] | null = access.infrastructure ? await mg.query(
    `SELECT id, interface_binding_id, shared_config_id, connection_id, notes FROM interface_connection_links
      WHERE tenant_id = $1 AND (interface_binding_id = ANY($2::uuid[]) OR shared_config_id = ANY($3::uuid[]))`,
    [tenantId, bindings.filter((b) => !b.shared_config_id).map((b) => b.id),
      [...new Set(bindings.map((b) => b.shared_config_id).filter(Boolean))]]) : null;
  const catalog = await settings.getSettings(tenantId, { manager: mg });
  const companies = await readInterfaceInstanceCompanies(mg, tenantId, ids, { includeEmpty: true });
  const restrictions = [...new Set([...companies.values()].flatMap((p) => p.restriction))];
  const names: Array<{ id: string; name: string }> = restrictions.length && hasLevel(reader, 'companies', 'reader')
    ? await mg.query('SELECT id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, restrictions]) : [];
  return assembleInterfaceExchanges({
    interfaces: headers.map((header) => ({
      ...header, middleware_application_ids: (declared.get(header.id) ?? []).map((app) => app.id),
    })),
    ...await readDeliveryRoutes(mg, tenantId, ids),
    fields: await readFieldReferences(mg, tenantId, ids),
    choices: await readBindingSources(mg, tenantId, ids),
    legs, bindings: bindings.map((b) => withholdServer(b, access.infrastructure)), links, lifecycle_codes: new Set(catalog.lifecycleStates.map((state) => state.code)),
    instances: await mg.find(InterfaceInstance, { where, select: ['id', 'interface_id', 'environment', 'name', 'lifecycle'] }),
    companies, company_names: new Map(names.map((c) => [c.id, c.name])),
    mapping_sets: await mg.find(InterfaceMappingSet, { where }),
    groups: await mg.find(InterfaceMappingGroup, { where }),
    rules: await mg.find(InterfaceMappingRule, { where }),
  });
}
