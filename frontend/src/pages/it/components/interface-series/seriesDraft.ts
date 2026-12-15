import type { InterfaceSeriesBinding, InterfaceSeriesCommand } from '../../../../api/endpoints/interfaceChanges';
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

/** The model's instances whose kept binding names both deployments: those a row can repeat. */
export function seriesProposals(model: InterfaceInstancesRead, side: SeriesSide): Proposal[] {
  const keptType = keptLegType(model, side);
  return model.instances.flatMap((instance) => {
    const kept = instance.usages.find((usage) => usage.leg_type === keptType && usage.source_deployment && usage.target_deployment);
    if (!kept) return [];
    if (keptType === 'direct') return [{ instance, kept, relay: null }];
    const other = instance.usages.find((usage) => usage.leg_type === (side === 'targets' ? 'load' : 'extract'));
    const relay = side === 'targets' ? other?.source_deployment ?? kept.target_deployment : other?.target_deployment ?? kept.source_deployment;
    return [{ instance, kept, relay: relay?.id ?? null }];
  });
}

const ends = (source: string, target: string) => ({ source_instance_id: source, target_instance_id: target });

/** The bindings of a new instance: the model's on the kept side (its configuration when shared), the deployment chosen on the other. */
function bindings({ kept, relay }: Proposal, side: SeriesSide, share: boolean, chosen: string): InterfaceSeriesBinding[] {
  const [from, to] = [kept.source_deployment!.id, kept.target_deployment!.id];
  if (kept.leg_type === 'direct') return [{ leg_type: 'direct', ...(side === 'targets' ? ends(from, chosen) : ends(chosen, to)) }];
  const keptBinding = { leg_type: kept.leg_type as 'extract' | 'load', ...(share ? { model_binding_id: kept.id } : ends(from, to)) };
  return [keptBinding, side === 'targets' ? { leg_type: 'load', ...ends(relay!, chosen) } : { leg_type: 'extract', ...ends(chosen, relay!) }];
}

/** The command of the series, rows in the order shown; every row given and every deployment chosen. */
export function seriesCommand(
  model: InterfaceInstancesRead, side: SeriesSide, share: boolean, rows: RowDraft[], proposals: Map<string, Proposal>,
): InterfaceSeriesCommand {
  const kept = side === 'targets' ? model.source_application_id : model.target_application_id;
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
        return { environment: proposal.instance.environment, ...(name ? { name } : {}), bindings: bindings(proposal, side, share, draft.deploymentId!) };
      }),
    })),
  };
}
