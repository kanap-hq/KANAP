import type { EntityManager } from 'typeorm';
import { environmentRank } from '../ai/mutation/ai-interface-instance-titles';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { businessEnds, businessPairs, type BusinessPair } from './interface-business';
import { readGroupCompanyIds } from './interface-companies';
import { describeDeliveries, groupBy, readDeliveryRoutes, type DeliveryStep, type LocalLeg } from './interface-deliveries';
import { readFlowMessages, type InterfaceMapFlow } from './interface-map-flows';
import { readMapApplications, readMapInterfaces, type InterfaceMapApplication, type InterfaceMapRow } from './interface-map-read';
import { messagesFor } from './interface-messages';
import { readDeclaredMiddleware } from './interface-middleware';
import { readServedCompanyIds } from './interface-served-companies';
import { readEffectiveLegs } from './interface-usage-read';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from './services/interfaces-base.service';

/** One described flow, from a source application to a target application, with what it carries. */
export type InterfaceFlowMapPair = BusinessPair & InterfaceMapFlow & {
  /** The middleware it goes through, in order. Empty on a direct route, or when the flow leaves the choice to its instances. */
  relay_application_ids: string[];
};

export type InterfaceFlowMapInterface = InterfaceMapRow & {
  /** Its applications, those of a flow still to complete included. */
  source_application_ids: string[];
  target_application_ids: string[];
  flows: InterfaceFlowMapPair[];
  /** The instances with at least one deployed leg, and their environments (Prod first). */
  instance_count: number;
  instance_environments: string[];
};

export type InterfaceFlowMap = {
  lifecycles: string[];
  interface_types: string[];
  companies: string[];
  group_company_ids: string[];
  nodes: InterfaceMapApplication[];
  interfaces: InterfaceFlowMapInterface[];
};

/** The middleware of an output, as the Flow tab names it: its steps', then its own, else the only one its interface declares. */
function relaysOf(output: LocalLeg, steps: LocalLeg[], declared: string[]): string[] {
  if (output.leg_type === 'direct') return [];
  const path = [...steps.flatMap((step) => [step.from_relay_id, step.to_relay_id]), output.from_relay_id ?? output.middleware_application_id];
  const relays = [...new Set(path.filter((id): id is string => !!id))];
  return relays.length || declared.length !== 1 ? relays : declared;
}

/**
 * The interface map by flow: every flow described on the interfaces kept, deployed or not. An interface is kept whole,
 * by its lifecycle, its type and the companies it serves (those of the list).
 */
export async function readInterfaceFlowMap(
  mg: EntityManager, tenantId: string, reader: InterfaceUsageReader,
  options: { lifecycles: string[]; interfaceTypes?: string[]; companyIds?: string[] },
): Promise<InterfaceFlowMap> {
  if (reader.tenantId !== tenantId) throw moduleRightRequired('applications', 'reader');
  await assertInterfaceUsageReader(mg, reader);
  const { lifecycles, interfaceTypes = [], companyIds = [] } = options;
  const named = hasLevel(reader, 'companies', 'reader');
  let rows = await readMapInterfaces(mg, tenantId, null, lifecycles, interfaceTypes);
  const served = named || companyIds.length ? await readServedCompanyIds(mg, tenantId, rows.map((row) => row.id)) : new Map<string, string[]>();
  if (companyIds.length) rows = rows.filter((row) => served.get(row.id)?.some((id) => companyIds.includes(id)));
  const ids = rows.map((row) => row.id);

  const legs = groupBy(await readEffectiveLegs(mg, tenantId, ids, true) as LocalLeg[], (leg) => leg.interface_id);
  const routes = await readDeliveryRoutes(mg, tenantId, ids);
  const declarations = groupBy(routes.declarations, (row) => row.interface_id);
  const steps = groupBy<DeliveryStep>(routes.steps, (row) => row.interface_id);
  const proofs = groupBy(routes.proofs, (row) => row.interface_id);
  const links = groupBy(routes.messageLinks, (row) => row.interface_id);
  const declared = await readDeclaredMiddleware(mg, tenantId, ids, 'lower(a.name), a.id');
  const deployed = groupBy(await mg.query<Array<{ interface_id: string; id: string; environment: string }>>(
    `SELECT DISTINCT b.interface_id, b.interface_instance_id AS id, b.environment FROM interface_bindings b
      WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) AND b.interface_instance_id IS NOT NULL`, [tenantId, ids]), (row) => row.interface_id);

  const drawn = rows.map((row) => {
    const local = legs.get(row.id) ?? [];
    const legOf = new Map(local.map((leg) => [leg.id, leg]));
    const { deliveries } = describeDeliveries({ route: row.integration_route_type }, local, declarations.get(row.id) ?? [],
      steps.get(row.id) ?? [], [], [], proofs.get(row.id) ?? []);
    const ends = businessEnds(row, local);
    const middleware = (declared.get(row.id) ?? []).map((application) => application.id);
    const relays = new Map(deliveries.map((delivery) => [delivery.output_leg_id, relaysOf(legOf.get(delivery.output_leg_id)!,
      delivery.step_leg_ids.flatMap((id) => legOf.get(id) ?? []), middleware)]));
    const present = (side: Iterable<string | null>) => [...new Set(side)].filter((id): id is string => !!id);
    return { row, sources: present(ends.sources.values()), targets: present(ends.targets.values()),
      pairs: businessPairs(ends, deliveries).map((pair) => ({ ...pair, relays: relays.get(pair.output_leg_id) ?? [] })) };
  });
  const nodes = await readMapApplications(mg, tenantId, drawn.flatMap(({ sources, targets, pairs }) =>
    [...sources, ...targets, ...pairs.flatMap((pair) => pair.relays)]));
  const found = new Set(nodes.map((node) => node.id));

  const messages = await readFlowMessages(mg, tenantId, routes.messageLinks);
  const reached = named ? [...new Set([...served].flatMap(([id, companies]) => (ids.includes(id) ? companies : [])))] : [];
  const companies: Array<{ id: string; name: string }> = reached.length ? await mg.query(
    'SELECT id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY lower(name), id', [tenantId, reached]) : [];
  const holders = groupBy(reached.length ? await mg.query<Array<{ application_id: string; company_id: string }>>(
    'SELECT application_id, company_id FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])',
    [tenantId, [...found]]) : [], (row) => row.application_id);
  /** The companies served among those of the two applications: said when the map keeps some companies, or when some of those they share are left out. */
  const companiesOf = (interfaceId: string, pair: BusinessPair) => {
    if (!named) return null;
    const own = served.get(interfaceId) ?? [];
    const [source, target] = [pair.source_application_id, pair.target_application_id].map((id) => (holders.get(id) ?? []).map((row) => row.company_id));
    const shared = source.filter((id) => target.includes(id));
    const scope = shared.length ? shared : [...source, ...target];
    if (!companyIds.length && scope.every((id) => own.includes(id))) return [];
    const kept = own.filter((id) => !scope.length || source.includes(id) || target.includes(id));
    const list = companies.filter((company) => kept.includes(company.id));
    return [...list.filter((company) => companyIds.includes(company.id)), ...list.filter((company) => !companyIds.includes(company.id))];
  };

  const interfaces = drawn.map(({ row, sources, targets, pairs }): InterfaceFlowMapInterface => {
    const instances = deployed.get(row.id) ?? [];
    return {
      ...row,
      source_application_ids: sources.filter((id) => found.has(id)),
      target_application_ids: targets.filter((id) => found.has(id)),
      flows: pairs.filter((pair) => found.has(pair.source_application_id) && found.has(pair.target_application_id))
        .map(({ relays, ...pair }) => {
          const sent = new Set(messagesFor(links.get(row.id) ?? [], pair.output_leg_id, null));
          return { ...pair, relay_application_ids: relays.filter((id) => found.has(id)),
            messages: messages.filter((message) => sent.has(message.id)), companies: companiesOf(row.id, pair) };
        }),
      instance_count: new Set(instances.map((instance) => instance.id)).size,
      instance_environments: [...new Set(instances.map((instance) => instance.environment))]
        .sort((a, b) => environmentRank(a) - environmentRank(b) || a.localeCompare(b)),
    };
  });
  return { lifecycles, interface_types: interfaceTypes, companies: companyIds,
    group_company_ids: reached.length ? await readGroupCompanyIds(mg, tenantId) : [], nodes, interfaces };
}
