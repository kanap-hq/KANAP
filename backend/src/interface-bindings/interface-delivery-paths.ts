import type { EntityManager } from 'typeorm';
import { groupBy, type Delivery } from '../interfaces/interface-deliveries';
import type { PathBinding, PathRefusal, PathSignal } from './interface-path-rule';

/**
 * What feeds one delivery occurrence, leg by leg. Without a row, every deployment of an input that reaches its
 * middleware feeds it (`reaching`): rows restrict it to those they name, and a row that names none leaves
 * the question open (the chosen one is gone). A step is a job: one at most per delivery, and a row that names
 * none says the delivery has no such job.
 */
export type BindingSource = {
  output_binding_id: string;
  upstream_leg_id: string;
  upstream_binding_id: string | null;
};

export const sourceKey = (output: string, leg: string) => output + ':' + leg;
export const keyOf = (row: BindingSource) => sourceKey(row.output_binding_id, row.upstream_leg_id);

/** What feeds a delivery that names nothing: what arrives on the deployment it leaves from, else all of it. */
export function reaching<T>(relay: string | undefined, rows: readonly T[], target: (row: T) => string): T[] {
  const near = rows.filter((row) => target(row) === relay);
  return near.length ? near : [...rows];
}
export const defaultSources = (output: PathBinding | null, candidates: readonly PathBinding[]) =>
  reaching(output?.source.id, candidates, (row) => row.target.id);

/** The rows once some of the upstreams they name are gone: those left, or the open question. */
export function keepSources<T extends BindingSource>(rows: readonly T[], held: (id: string) => boolean): T[] {
  return [...groupBy(rows, keyOf).values()].flatMap((group) => {
    const left = group.filter((row) => row.upstream_binding_id && held(row.upstream_binding_id));
    return left.length ? left : [{ ...group[0], upstream_binding_id: null }];
  });
}

export async function readBindingSources(mg: EntityManager, tenantId: string, ids: string[]) {
  const rows = await mg.query<Array<BindingSource & { interface_id: string; interface_instance_id: string }>>(`
    SELECT interface_id, interface_instance_id, output_binding_id, upstream_leg_id, upstream_binding_id
      FROM interface_binding_sources WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     ORDER BY interface_instance_id, output_binding_id, upstream_leg_id, upstream_binding_id`, [tenantId, ids]);
  // The foreign key empties the row of a deleted upstream: it says nothing next to one that is left.
  return keepSources(rows, () => true);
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

/** Only declared inputs and ordered steps can feed a delivery (`BindingSource`). */
export function deliveryPaths(
  routes: OccurrencePaths, cells: Map<string, PathBinding[]>, refusals: PathRefusal[], signals: PathSignal[],
) {
  const sources = groupBy(routes.choices, keyOf);
  const invalid = new Set(refusals.map((r) => r.binding_id));
  const branches: DeliveryBranch[] = [];
  const covered = new Set<string>();
  const conflicts = new Map<string, PathRefusal>();
  for (const delivery of routes.deliveries) {
    const outputs = cells.get(delivery.output_leg_id) ?? [null];
    for (const output of outputs) {
      const chosen = (leg: string) => {
        const rows = output && sources.get(sourceKey(output.id, leg));
        const candidates = cells.get(leg) ?? [];
        return { rows, found: rows ? candidates.filter((c) => rows.some((row) => row.upstream_binding_id === c.id)) : defaultSources(output, candidates) };
      };
      const unresolved = (leg: string) => {
        if (output) signals.push({ code: 'INTERFACE_PATH_SOURCE_UNRESOLVED', binding_id: output.id, interface_leg_id: leg });
      };
      const direct = delivery.route === 'direct';
      // A delivery without a job on a step goes straight through it.
      const steps = direct ? [] : delivery.step_leg_ids.flatMap((leg): Array<PathBinding | null> => {
        const { found } = chosen(leg);
        if (found.length <= 1) return found;
        unresolved(leg);
        return [null];
      });
      const inputs = (delivery.input_leg_ids.length ? delivery.input_leg_ids : [null]).flatMap((leg): Array<[string | null, PathBinding | null]> => {
        if (direct) return [[leg, output]];
        const { rows, found } = leg ? chosen(leg) : { rows: null, found: [] };
        if (leg && rows && !found.length) unresolved(leg);
        return found.length ? found.map((usage) => [leg, usage]) : [[leg, null]];
      });
      for (const [inputLeg, input] of inputs) {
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
