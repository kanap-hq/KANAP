import type { InterfaceSeriesBinding, SimpleSeriesCommand } from '../../../../api/endpoints/interfaceChanges';
import type { InstanceUsage, InterfaceInstanceRow, InterfaceInstancesRead } from '../interface-instances/types';

export type SeriesSide = 'targets' | 'sources';
/** The bounds of a series, as the server checks them. */
export const MAX_ROWS = 50;
export const MAX_ROW_INSTANCES = 10;
export const MAX_INSTANCES = 100;

/** An instance of the model a row repeats: its binding on the kept side and, through a middleware, the relay the other side meets. */
export type Proposal = { instance: InterfaceInstanceRow; kept: InstanceUsage; relay: string | null };
export type InstanceDraft = { modelInstanceId: string; deploymentId: string | null; showAll: boolean };
/** `target`: 'new', the id of an interface to complete, or null while it is to choose. */
export type RowDraft = { applicationId: string; target: string | null; name: string; code: string; instances: InstanceDraft[] };

/** A version 4 UUID: `randomUUID` exists only in a secure context, which an on-premise address over plain HTTP is not. */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const keptLegType = (model: InterfaceInstancesRead, side: SeriesSide) =>
  model.integration_route_type === 'via_middleware' ? (side === 'targets' ? 'extract' : 'load') : 'direct';

/** An instance's environment and name as the server tells two new instances of a row apart. */
export const instanceKey = (instance: { environment: string; name: string | null }) => `${instance.environment}:${(instance.name ?? '').trim().toLowerCase()}`;

/**
 * The model's instances a row can repeat: their kept binding names both deployments and, through a
 * middleware, the relay is known (the other binding's, or the kept one's when the route has one middleware
 * only). The others are not proposed.
 */
export function seriesProposals(model: InterfaceInstancesRead, side: SeriesSide): { proposals: Proposal[]; unproposed: InterfaceInstanceRow[] } {
  const keptType = keptLegType(model, side);
  const proposals: Proposal[] = [];
  const unproposed: InterfaceInstanceRow[] = [];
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
      ?? ((model.middleware_application_ids ?? []).length === 1 ? kept?.[side === 'targets' ? 'target_deployment' : 'source_deployment'] : null);
    if (kept && (keptType === 'direct' || known)) proposals.push({ instance, kept, relay: keptType === 'direct' ? null : known!.id });
    else unproposed.push(instance);
  }
  return { proposals, unproposed };
}

const ends = (source: string, target: string) => ({ source_instance_id: source, target_instance_id: target });

/**
 * The bindings of a new instance: on the kept side the model's (its configuration when shared, or the
 * one the series promotes; by its two deployments otherwise, a binding left private on a leg already
 * shared included), on the other the deployment chosen.
 */
function bindings({ kept, relay }: Proposal, side: SeriesSide, share: boolean, legShared: boolean, chosen: string): InterfaceSeriesBinding[] {
  const [from, to] = [kept.source_deployment!.id, kept.target_deployment!.id];
  if (kept.leg_type === 'direct') return [{ leg_type: 'direct', ...(side === 'targets' ? ends(from, chosen) : ends(chosen, to)) }];
  const byModel = share && (!!kept.shared_config_id || !legShared);
  const keptBinding = { leg_type: kept.leg_type as 'extract' | 'load', ...(byModel ? { model_binding_id: kept.id } : ends(from, to)) };
  return [keptBinding, side === 'targets' ? { leg_type: 'load', ...ends(relay!, chosen) } : { leg_type: 'extract', ...ends(chosen, relay!) }];
}

/** The command of the series, rows in the order shown, with the instances each row sends; every deployment chosen. */
export function seriesCommand(
  model: InterfaceInstancesRead, side: SeriesSide, share: boolean, rows: RowDraft[], proposals: Map<string, Proposal>,
): SimpleSeriesCommand {
  const kept = (side === 'targets' ? model.source_application_id : model.target_application_id)!;
  const legs: Array<{ leg_type: string; provenance?: string }> = model.legs ?? [];
  const common = legs.filter(leg => leg.leg_type === keptLegType(model, side));
  const legShared = common.length === 1 && common[0].provenance === 'shared';
  return {
    operation: 'create_interface_series', interface_id: model.id, side, share_leg: share,
    rows: rows.map((row) => ({
      source_application_id: side === 'targets' ? kept : row.applicationId,
      target_application_id: side === 'targets' ? row.applicationId : kept,
      ...(row.target !== 'new' ? { interface_id: row.target! }
        : { name: row.name.trim(), ...(row.code.trim() ? { business_code: row.code.trim() } : {}) }),
      instances: row.instances.map((draft) => {
        const proposal = proposals.get(draft.modelInstanceId)!;
        const name = proposal.instance.name?.trim();
        return { environment: proposal.instance.environment, ...(name ? { name } : {}), bindings: bindings(proposal, side, share, legShared, draft.deploymentId!) };
      }),
    })),
  };
}

/** The environments where two instances a row sends have the same name (or none): the server refuses the series. */
export function indistinctEnvironments(drafts: InstanceDraft[], proposals: Map<string, Proposal>): string[] {
  const keys = drafts.flatMap((draft) => { const proposal = proposals.get(draft.modelInstanceId); return proposal ? [proposal.instance] : []; });
  return [...new Set(keys.filter((one, k) => keys.findIndex((other) => instanceKey(other) === instanceKey(one)) !== k).map((one) => one.environment))];
}
