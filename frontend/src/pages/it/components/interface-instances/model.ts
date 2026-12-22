import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import type { BindingEnd, DiagramData, InstanceUsage, InterfaceInstanceRow, Stage, Treatment } from './types';

export const ui = 'it:workspace.interface.instances.';
export const form = ui + 'editor.';
export const binding = 'it:workspace.interface.bindings.';
export const ownerKey = (o: Treatment) => o.shared_config_id ?? o.source_binding_id!;
export const ownerOf = (data: DiagramData, u: InstanceUsage) =>
  data.treatments.find((o) => ownerKey(o) === (u.shared_config_id ?? u.id));

export function candidates(data: DiagramData, leg: Stage, source: string, target: string, instance?: string) {
  if (leg.leg_type === 'direct') return [];
  return data.treatments.filter(
    (o) =>
      o.leg_type === leg.leg_type &&
      o.produced_format === leg.data_format &&
      o.source_instance_id === source &&
      o.target_instance_id === target &&
      o.usages.length &&
      !o.usages.some((u) => u.interface_instance_id === instance),
  );
}

export function ends(data: DiagramData, leg: Stage, side: 'source' | 'target', environment: string, companies: string[] = []) {
  const business = leg[side === 'source' ? 'from_role' : 'to_role'] !== 'middleware';
  const options = data.deployments.filter((d) => leg[side].includes(d.id));
  const held = new Set(options.flatMap((d) => d.companies?.map((c) => c.id) ?? []));
  return options
    .filter(
      (d) =>
        !business ||
        !companies.some((id) => held.has(id)) ||
        !d.companies?.length ||
        d.companies.some((c) => companies.includes(c.id!)),
    )
    .sort((a, b) => Number(b.environment === environment) - Number(a.environment === environment));
}

export const suggest = (options: BindingEnd[], environment: string) => {
  const exact = options.filter((d) => d.environment === environment);
  return exact.length === 1 ? exact[0].id : '';
};

/**
 * The environments a new instance can take: those where the applications of the interface are deployed,
 * every one while none is. The first without an instance comes first to mind.
 */
export function instanceEnvironments(data: DiagramData) {
  const deployed = new Set(data.deployments.map((d) => d.environment));
  const taken = new Set(data.instances.map((i) => i.environment));
  const options = APPLICATION_ENVIRONMENTS.filter((e) => !deployed.size || deployed.has(e.value));
  const offered = options.length ? options : [...APPLICATION_ENVIRONMENTS];
  return { offered, first: (offered.find((e) => !taken.has(e.value)) ?? offered[0]).value as string };
}

export const outside = 'out-of-scope';
/** The choice of a place that is no deployment of the interface: its name is typed. */
export const elsewhere = 'other';
/** `twin`: a direct transfer deployed once more, on a destination card of its own. */
export type Draft = { excluded?: boolean; twin?: number; leg: Stage; source: string; target: string; job: string; key: number;
  /** Where its job runs: a deployment, or a place outside them typed by name. */
  runner: string; place: string };
/** Along the way of the data, whatever the order the legs were added in. */
const along = ['direct', 'extract', 'transform', 'load'];
export function initialDraft(data: DiagramData, environment: string, companies: string[]): Draft[] {
  return data.legs
    .filter(
      (l) =>
        l.leg_type !== 'transform' ||
        data.deliveries.some((d) => d.step_leg_ids.includes(l.id) && !d.historical) ||
        l.job_name ||
        l.flow_label,
    )
    .sort((a, b) => along.indexOf(a.leg_type) - along.indexOf(b.leg_type))
    .map((leg, key) => ({
      leg,
      key,
      job: '',
      runner: '',
      place: '',
      source: suggest(ends(data, leg, 'source', environment, companies), environment),
      target: suggest(ends(data, leg, 'target', environment, companies), environment),
    }));
}

// Group only actual shared inputs. The dialog chooses the local usage to edit.
// Direct transfers bring no input here: `directJobs` draws their cards.
export function diagramGroups(rows: InterfaceInstanceRow[]) {
  const inputs = new Map<string, InstanceUsage[]>(),
    outputs: InstanceUsage[] = [];
  const keyOf = new Map<string, string>();
  for (const row of rows)
    for (const u of row.usages) {
      if (u.leg_type === 'extract') {
        const key = u.shared_config_id ?? u.id;
        const group = inputs.get(key) ?? [];
        group.push(u);
        inputs.set(key, group);
        keyOf.set(u.id, key);
      }
      if (u.leg_type === 'direct' || u.leg_type === 'load') outputs.push(u);
    }
  const parents = new Map(rows.map((r) => [r.id, r]));
  const steps = new Set<string>();
  const deliveries = outputs.map((usage) => {
    const row = parents.get(usage.interface_instance_id)!;
    const branches = row.branches?.filter((b) => b.output_binding_id === usage.id) ?? [];
    const through = new Set(branches.flatMap((b) => b.step_binding_ids));
    const selected = row.usages.filter((u) => through.has(u.id));
    selected.forEach((u) => steps.add(u.id));
    // A branch with no binding already has a named action under its instance.
    // Only show a gap on the relay when the deployments disagree or a choice remains.
    const undecided = branches.some(b => b.continuity === 'incomplete' && (
      !b.input_leg_id || (!b.input_binding_id && row.usages.some(u => u.interface_leg_id === b.input_leg_id))
      || b.step_binding_ids.some((id, i) => !id && row.usages.some(u => u.interface_leg_id ===
        row.deliveries?.find(d => d.output_leg_id === b.output_leg_id)?.step_leg_ids[i]))));
    return {
      usage,
      row,
      steps: selected,
      gap: branches.some(b => b.continuity === 'discontinuous') ? 'relayMismatch' : undecided ? 'selectUpstream' : null,
      inputs: [
        ...new Set(
          branches.flatMap((b) => (b.input_binding_id && keyOf.has(b.input_binding_id) ? [keyOf.get(b.input_binding_id)!] : [])),
        ),
      ],
    };
  });
  const other = rows.flatMap((r) => r.usages).filter((u) => !steps.has(u.id) && u.leg_type === 'transform');
  return { inputs, deliveries, other };
}
