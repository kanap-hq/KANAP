import type { EntityManager } from 'typeorm';
import type { Delivery } from '../interfaces/interface-deliveries';
import type { PathBinding, PathRefusal, PathSignal } from './interface-path-rule';

/** A choice is scoped to one delivery occurrence, including for a repeated transformation. */
export type BindingSource = {
  output_binding_id: string;
  upstream_leg_id: string;
  upstream_binding_id: string | null;
};

export async function readBindingSources(mg: EntityManager, tenantId: string, ids: string[]) {
  return mg.query<Array<BindingSource & { interface_id: string; interface_instance_id: string }>>(`
    SELECT interface_id, interface_instance_id, output_binding_id, upstream_leg_id, upstream_binding_id
      FROM interface_binding_sources WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     ORDER BY interface_instance_id, output_binding_id, upstream_leg_id`, [tenantId, ids]);
}

type Continuity = 'continuous' | 'discontinuous' | 'incomplete';
export type DeliveryBranch = {
  output_leg_id: string;
  output_binding_id: string | null;
  input_leg_id: string | null;
  input_binding_id: string | null;
  step_binding_ids: (string | null)[];
  continuity: Continuity;
};

export type OccurrencePaths = { excluded_leg_ids?: string[]; deliveries: Delivery[]; choices: BindingSource[] };

export const sourceKey = (output: string, leg: string) => output + ':' + leg;

/** Only declared inputs and ordered steps can feed a delivery. A unique occurrence is
 * implicit. An explicit unresolved choice survives the deletion of its previous source. */
export function deliveryPaths(
  routes: OccurrencePaths, cells: Map<string, PathBinding[]>, refusals: PathRefusal[], signals: PathSignal[],
) {
  const sources = new Map(routes.choices.map((row) => [sourceKey(row.output_binding_id, row.upstream_leg_id), row.upstream_binding_id]));
  const byId = new Map<string, PathBinding>();
  for (const cell of cells.values()) for (const usage of cell) byId.set(usage.id, usage);
  const invalid = new Set(refusals.map((r) => r.binding_id));
  const branches: DeliveryBranch[] = [];
  const covered = new Set<string>();
  const conflicts = new Map<string, PathRefusal>();
  for (const delivery of routes.deliveries) {
    const outputs = cells.get(delivery.output_leg_id) ?? [null];
    for (const output of outputs) {
      const resolve = (leg: string) => {
        const candidates = cells.get(leg) ?? [];
        const key = output && sourceKey(output.id, leg);
        if (key && sources.has(key)) {
          const selected = sources.get(key);
          const chosen = selected && byId.get(selected);
          if (chosen && chosen.interface_leg_id === leg) return chosen;
        } else if (candidates.length === 1) return candidates[0];
        else if (!candidates.length) return null;
        if (output) signals.push({ code: 'INTERFACE_PATH_SOURCE_UNRESOLVED', binding_id: output.id, interface_leg_id: leg });
        return null;
      };
      const direct = delivery.route === 'direct';
      const steps = delivery.step_leg_ids
        .filter((leg) => !delivery.historical || cells.has(leg) || (output && sources.has(sourceKey(output.id, leg))))
        .map(resolve);
      for (const inputLeg of delivery.input_leg_ids.length ? delivery.input_leg_ids : [null]) {
        const input = direct ? output : inputLeg ? resolve(inputLeg) : null;
        const chain = direct ? [output] : [input, ...steps, output];
        let continuity: Continuity = 'continuous';
        for (const [i, usage] of chain.entries()) {
          if (!usage || !usage.source.application_id || !usage.target.application_id) {
            if (continuity === 'continuous') continuity = 'incomplete';
            continue;
          }
          covered.add(usage.id);
          if (invalid.has(usage.id) || usage.invalid) continuity = 'discontinuous';
          const previous = chain[i - 1];
          if (!previous || previous.target.id === usage.source.id) continue;
          continuity = 'discontinuous';
          if (!steps.length) {
            signals.push({ code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: [previous.id, usage.id] });
          } else {
            // A recorded step must meet both neighbours. Report each physical conflict once.
            const first = i === 1;
            conflicts.set(sourceKey(previous.id, usage.id), {
              code: 'INTERFACE_PATH_CONTRADICTS_STEP', binding_id: first ? previous.id : usage.id,
              side: first ? 'target' : 'source', with_binding_id: first ? usage.id : previous.id,
            });
          }
        }
        branches.push({
          output_leg_id: delivery.output_leg_id, output_binding_id: output?.id ?? null,
          input_leg_id: inputLeg, input_binding_id: input?.id ?? null,
          step_binding_ids: steps.map((step) => step?.id ?? null), continuity,
        });
      }
    }
  }
  refusals.push(...conflicts.values());
  const continuity: Continuity = branches.some((branch) => branch.continuity === 'discontinuous') ? 'discontinuous'
    : !branches.length || branches.some((branch) => branch.continuity === 'incomplete')
      || [...cells.values()].some((cell) => cell.some((b) => !covered.has(b.id))) ? 'incomplete' : 'continuous';
  return { branches, continuity };
}

export function pathBinding(u: import('../interfaces/interface-usage-read').EffectiveBinding): PathBinding {
  return {
    id: u.id, interface_leg_id: u.interface_leg_id, invalid: u.anomalies.some((code) => code.startsWith('invalid_')),
    source: { id: u.source_instance_id, application_id: u.source_application_id, environment: u.source_environment },
    target: { id: u.target_instance_id, application_id: u.target_application_id, environment: u.target_environment },
  };
}
