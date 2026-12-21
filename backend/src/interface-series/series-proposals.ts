import { assertSimpleRoutes } from '../interfaces/interface-legacy-route';
import type { EntityManager } from 'typeorm';
import { readInterfaceUsage } from '../interfaces/interface-usage-read';
import { usageResponse } from '../interfaces/services/interfaces-base.service';
import type { InterfaceSeriesBinding, InterfaceSeriesInstance } from './interface-series.service';

/**
 * The instances a row of a series repeats from its model INT, as the series dialog of the interface
 * page proposes them (`frontend/.../interface-series/seriesDraft.ts`): the same rule, for a caller that
 * builds the command on the server. The deployment of the row's application is chosen by the caller.
 */

export type SeriesSide = 'targets' | 'sources';
type Usage = ReturnType<typeof usageResponse>;
export type SeriesModelInstance = { id: string; environment: string; name: string | null; usages: Usage[]; excluded_leg_ids?: string[] };
export type SeriesModel = {
  id: string; integration_route_type: string; source_application_id: string; target_application_id: string;
  middleware_application_ids: string[]; legs: Array<{ leg_type: string; provenance: string }>; instances: SeriesModelInstance[];
};
/** An instance of the model a row repeats: its binding on the kept side and, through a middleware, the relay the other side meets. */
export type SeriesProposal = { instance: SeriesModelInstance; kept: Usage; relay: string | null };

/** The model as the interface page reads it for the dialog (its legs and instances, usages as the API answers them); null when gone. */
export async function readSeriesModel(mg: EntityManager, tenantId: string, interfaceId: string): Promise<SeriesModel | null> {
  const [row] = await mg.query(
    `SELECT i.id::text AS id, i.integration_route_type, i.source_application_id::text AS source_application_id,
            i.target_application_id::text AS target_application_id,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1) AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, interfaceId]);
  if (!row) return null;
  await assertSimpleRoutes(mg, tenantId, [interfaceId]);
  const { legs, paths } = await readInterfaceUsage(mg, tenantId, [interfaceId]);
  return {
    ...row, legs: legs.map(({ leg_type, provenance }) => ({ leg_type, provenance })),
    instances: paths.map((path) => ({ id: path.id, environment: path.environment, name: path.name, usages: path.usages.map(usageResponse) })),
  };
}

export const keptLegType = (route: string, side: SeriesSide) => (route === 'via_middleware' ? (side === 'targets' ? 'extract' : 'load') : 'direct');

/** An instance's environment and name as the series command tells two new instances of a row apart. */
export const seriesInstanceKey = (instance: { environment: string; name: string | null }) => `${instance.environment}:${(instance.name ?? '').trim().toLowerCase()}`;

/**
 * The model's instances a row can repeat: their kept binding names both deployments and, through a
 * middleware, the relay is known (the other binding's, or the kept one's when the route has one
 * middleware only). The others are not proposed.
 */
export function seriesProposals(model: SeriesModel, side: SeriesSide): { proposals: SeriesProposal[]; unproposed: SeriesModelInstance[] } {
  const keptType = keptLegType(model.integration_route_type, side);
  const proposals: SeriesProposal[] = [];
  const unproposed: SeriesModelInstance[] = [];
  const roles = (model.legs ?? []).map(l => l.leg_type);
  const ambiguous = new Set(roles).size !== roles.length || roles.some(role => (role === 'direct') !== (keptType === 'direct'));
  for (const instance of model.instances) {
    const candidates = instance.usages.filter(usage => usage.leg_type === keptType);
    const others = instance.usages.filter(usage => usage.leg_type === (side === 'targets' ? 'load' : 'extract'));
    const kept = candidates.length === 1 && candidates[0].source_deployment && candidates[0].target_deployment ? candidates[0] : null;
    const other = others.length === 1 ? others[0] : null;
    if (ambiguous || instance.excluded_leg_ids?.length || new Set(instance.usages.map(u => u.leg_type)).size !== instance.usages.length) {
      unproposed.push(instance);
      continue;
    }
    const known = other?.[side === 'targets' ? 'source_deployment' : 'target_deployment']
      ?? (model.middleware_application_ids.length === 1 ? kept?.[side === 'targets' ? 'target_deployment' : 'source_deployment'] : null);
    if (kept && (keptType === 'direct' || known)) proposals.push({ instance, kept, relay: keptType === 'direct' ? null : known!.id });
    else unproposed.push(instance);
  }
  return { proposals, unproposed };
}

const ends = (source: string, target: string) => ({ source_instance_id: source, target_instance_id: target });

/**
 * A new instance of a row: the proposal's environment and name, and its bindings: on the kept side the
 * model's (its configuration when shared, or the one the series promotes; by its two deployments
 * otherwise, a binding left private on a leg already shared included), on the other the deployment chosen.
 */
export function seriesInstance(model: SeriesModel, side: SeriesSide, share: boolean, proposal: SeriesProposal, chosen: string): InterfaceSeriesInstance {
  const { kept, relay } = proposal;
  const common = model.legs.filter(leg => leg.leg_type === keptLegType(model.integration_route_type, side));
  const legShared = common.length === 1 && common[0].provenance === 'shared';
  const [from, to] = [kept.source_deployment!.id, kept.target_deployment!.id];
  let bindings: InterfaceSeriesBinding[];
  if (kept.leg_type === 'direct') {
    bindings = [{ leg_type: 'direct', ...(side === 'targets' ? ends(from, chosen) : ends(chosen, to)) }];
  } else {
    const byModel = share && (!!kept.shared_config_id || !legShared);
    const keptBinding = { leg_type: kept.leg_type as 'extract' | 'load', ...(byModel ? { model_binding_id: kept.id } : ends(from, to)) };
    bindings = [keptBinding, side === 'targets' ? { leg_type: 'load', ...ends(relay!, chosen) } : { leg_type: 'extract', ...ends(chosen, relay!) }];
  }
  const name = proposal.instance.name?.trim();
  return { environment: proposal.instance.environment, ...(name ? { name } : {}), bindings };
}

/** The environments where two of these instances have the same name (or none): the series command refuses them. */
export function indistinctEnvironments(instances: SeriesModelInstance[]): string[] {
  const keys = instances.map(seriesInstanceKey);
  return [...new Set(instances.filter((one, k) => keys.indexOf(keys[k]) !== k).map((one) => one.environment))];
}
