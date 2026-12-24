import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { hasLevel } from '../common/relations/relations-access';
import { UUID_RE } from '../common/relations/relation-target';
import { deploymentOption, readRuleWorld, servesInterface, worldInterfaceCompanies } from '../interface-bindings/binding-rule';
import { readTreatments, treatmentAccess } from '../interface-bindings/interface-treatment-reuse';
import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { readGroupCompanyIds } from './interface-companies';
import { messageCatalog } from './interface-messages';
import { readInterfaceExchanges } from './interface-exchange-read';
import type { InterfaceImpactAccess } from './interface-usage-impact';
import { formatsAgree } from './interface-treatment';

/** Project the unfiltered exchange, including empty instances. Mapping contents,
 * internal keys and company/network details outside the reader's grants stay here. */
export async function readInstanceEditor(mg: EntityManager, actor: InterfaceImpactAccess, id: string,
  settings: ItOpsSettingsService) {
  const tenant = actor.tenantId;
  const network = await treatmentAccess(mg, actor, false);
  if (!UUID_RE.test(id)) throw new NotFoundException();
  const [graph] = await readInterfaceExchanges(mg, actor, [id], settings);
  if (!graph) throw new NotFoundException();
  const companies = hasLevel(actor, 'companies', 'reader');
  const apps = [...new Set([graph.source_application_id, graph.target_application_id, ...graph.middleware_application_ids,
    ...graph.legs.flatMap(l => [l.source_application_id, l.target_application_id])].filter((v): v is string => !!v))];
  const names = new Map((await mg.query<{ id: string; name: string }[]>(
    'SELECT id, name FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenant, apps])).map(a => [a.id, a.name]));
  const world = await readRuleWorld(mg, tenant, [graph.id], apps);
  const intf = world.interfaces.get(graph.id)!;
  const companyList = (ids: string[] = []) => companies ? ids.flatMap(key => {
    const name = world.companyNames.get(key);
    return name ? [{ id: key, name }] : [];
  }) : [];
  const permitted = (leg: Omit<typeof graph.legs[number], 'tenant_id' | 'created_at' | 'updated_at'>, side: 'source' | 'target') => {
    const app = leg[side === 'source' ? 'source_application_id' : 'target_application_id'];
    const relay = leg[side === 'source' ? 'from_role' : 'to_role'] === 'middleware';
    const scope = worldInterfaceCompanies(world, intf, leg.id);
    return [...world.deployments.values()].filter(d => (app ? d.application_id === app : relay && graph.middleware_application_ids.includes(d.application_id))
      && (relay || servesInterface(d.companies.map(c => c.id), scope, world.applicationCompanies.get(d.application_id) ?? []))).map(d => d.id);
  };
  const legs = graph.legs.map(({ tenant_id, created_at, updated_at, ...l }) => ({
    ...l, source_name: names.get(l.source_application_id ?? ''), target_name: names.get(l.target_application_id ?? ''),
    source: permitted(l, 'source'), target: permitted(l, 'target'),
  }));
  const visible = <T extends { companies: unknown }>(d: T | null) => d && (companies ? d : { ...d, companies: null, shared: false });
  const deployments = [...world.deployments.values()].filter(d => names.has(d.application_id)).map(d => ({
    ...visible(deploymentOption(world, d)), application_name: names.get(d.application_id),
  }));
  const usages = [...graph.usages_by_id.values()];
  const configs = usages.flatMap(b => b.shared_config_id ?? []);
  const bindings = usages.filter(b => !b.shared_config_id).map(b => b.id);
  // A member may reuse private results of another interface.
  // Read all matching owners together, then retain their full (unfiltered) origins.
  if (hasLevel(actor, 'applications', 'member')) {
    const targets = legs.filter(l => l.leg_type !== 'direct').map(l => ({ role: l.leg_type, sources: l.source, targets: l.target }));
    const rows = await mg.query<Array<{ id: string; shared_config_id: string | null }>>(`
      SELECT DISTINCT b.id, b.shared_config_id FROM interface_bindings b
      JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      JOIN jsonb_to_recordset($2::jsonb) d(role text, sources uuid[], targets uuid[])
        ON l.leg_type = d.role AND b.source_instance_id = ANY(d.sources) AND b.target_instance_id = ANY(d.targets)
      WHERE b.tenant_id = $1`, [tenant, JSON.stringify(targets)]);
    for (const row of rows) {
      if (row.shared_config_id) configs.push(row.shared_config_id);
      else bindings.push(row.id);
    }
  }
  const owners = await readTreatments(mg, tenant, { bindings, configs }, network);
  const treatments = owners.filter(o => (o.usages.some(u => u.interface_id === graph.id)
    || legs.some(l => l.leg_type === o.leg_type && formatsAgree(l.data_format, o.produced_format)
      && l.source.includes(o.source_instance_id) && l.target.includes(o.target_instance_id))));
  const instances = graph.instances.map(p => ({
    id: p.id, name: p.name, environment: p.environment, auto_name: p.auto_name, flow_number: p.flow_number,
    excluded_leg_ids: p.excluded_leg_ids ?? [],
    lifecycle: p.computed_lifecycle, branches: p.branches, deliveries: p.deliveries, continuity: p.continuity,
    restriction: companies ? p.restriction : [], effective_companies: companyList(p.effective_company_ids),
    provisional: companies && p.provisional, out_of_rule: companies && p.out_of_rule,
    coverage: companies ? p.delivery_coverage?.map(c => ({ output_binding_id: c.output_binding_id,
      companies: companyList(c.effective_company_ids), provisional: c.provisional })) : undefined,
    usages: p.usages.map(({ links, interface_instance_lifecycle, ...u }) => ({
      ...u, status: u.effective_status, source_deployment: visible(u.source_deployment), target_deployment: visible(u.target_deployment),
      out_of_rule: companies && u.out_of_rule, out_of_rule_sides: companies ? u.out_of_rule_sides : [],
    })),
  }));
  return {
    messages: await messageCatalog(mg, tenant, id),
    id: graph.id, instances, legs, deliveries: graph.deliveries, treatments, deployments,
    source_application_name: names.get(graph.source_application_id ?? ''), target_application_name: names.get(graph.target_application_id ?? ''),
    middleware: graph.middleware_application_ids.map(key => ({ id: key, name: names.get(key) })),
    effective_companies: companyList(worldInterfaceCompanies(world, intf)), companies_withheld: !companies,
    group_company_ids: companies ? await readGroupCompanyIds(mg, tenant) : [],
    network_withheld: !network, unassigned_count: graph.unassigned.length,
  };
}
