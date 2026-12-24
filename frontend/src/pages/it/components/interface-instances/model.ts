import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import type { BindingEnd, DiagramData, InstanceUsage, InterfaceInstanceRow, Place, SourceChoice, Stage, Treatment } from './types';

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
      (!o.produced_format || !leg.data_format || o.produced_format === leg.data_format) &&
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

export type Side = 'source' | 'target';
/** A deployment an instance can still take on one side, with every exchange it brings. */
export type Addition = {
  id: string; leg: Stage; deployment: BindingEnd;
  bindings: { interface_leg_id: string; source_instance_id: string; target_instance_id: string }[];
};
/**
 * What an instance can still take as a source or as a destination, its own environment first. A deployment
 * exchanges with the ones its application already exchanges with there, else with those already on the
 * other side. The direct flows of one deployment come together, as its card draws them.
 */
export function additions(data: DiagramData, instance: InterfaceInstanceRow, side: Side): Addition[] {
  const peer = side === 'source' ? 'target' : 'source';
  const at = (u: InstanceUsage, end: Side) => u[`${end}_deployment`]?.id;
  const found = new Map<string, Addition>();
  for (const leg of data.legs) {
    if (leg.leg_type !== 'direct' && leg.leg_type !== (side === 'source' ? 'extract' : 'load')) continue;
    if (instance.excluded_leg_ids?.includes(leg.id)) continue;
    const held = instance.usages.filter((u) => u.interface_leg_id === leg.id);
    const options = ends(data, leg, peer, instance.environment, instance.restriction);
    const there = held.length ? held.flatMap((u) => at(u, peer) ?? [])
      : options.filter((d) => instance.usages.some((u) => at(u, peer) === d.id)).map((d) => d.id);
    const peers = there.length ? [...new Set(there)] : [suggest(options, instance.environment)].filter(Boolean);
    for (const deployment of ends(data, leg, side, instance.environment, instance.restriction)) {
      const bindings = peers.filter((id) => !held.some((u) => at(u, side) === deployment.id && at(u, peer) === id))
        .map((id) => ({ interface_leg_id: leg.id,
          source_instance_id: side === 'source' ? deployment.id : id, target_instance_id: side === 'source' ? id : deployment.id }));
      if (!bindings.length) continue;
      const id = leg.leg_type === 'direct' ? deployment.id : leg.id + deployment.id;
      const same = found.get(id);
      if (same) same.bindings.push(...bindings);
      else found.set(id, { id, leg, deployment, bindings });
    }
  }
  const here = (row: Addition) => Number(row.deployment.environment === instance.environment);
  return [...found.values()].sort((a, b) => here(b) - here(a));
}

/**
 * What one input of an output can take and what feeds it now. Every deployment that reaches its middleware
 * does by default (`all`), as on the server; `open` when what it had named is gone.
 */
export function supply(instance: InterfaceInstanceRow, output: InstanceUsage, legId: string) {
  const usages = instance.usages.filter((u) => u.interface_leg_id === legId);
  const near = usages.filter((u) => u.target_deployment?.id === output.source_deployment?.id);
  const reaching = near.length ? near : usages;
  const read = new Set(instance.branches?.filter((b) => b.output_binding_id === output.id).map((b) => b.input_binding_id));
  const current = usages.filter((u) => read.has(u.id));
  return {
    options: usages.filter((u) => reaching.includes(u) || read.has(u.id)), current,
    all: current.length === reaching.length && current.every((u) => reaching.includes(u)),
    open: usages.length > 0 && !current.length,
  };
}

/** A source just added feeds the outputs that take them all. When each one names its own, it feeds every one: a source feeds something. */
export function fedByAdded(instance: InterfaceInstanceRow, bindings: Addition['bindings']): SourceChoice[] {
  return bindings.flatMap((row, i) => {
    const outputs = instance.usages.filter((o) => o.source_deployment?.id === row.target_instance_id && instance.deliveries?.some((d) =>
      d.output_leg_id === o.interface_leg_id && d.input_leg_ids.includes(row.interface_leg_id)))
      .map((output) => ({ output, ...supply(instance, output, row.interface_leg_id) }));
    const taking = outputs.filter((o) => o.all || o.open);
    return (taking.length ? taking : outputs).flatMap(({ output, current }) =>
      [...current.map((u) => u.id), `new:${i}`].map((id) => ({ output_binding_id: output.id, upstream_binding_id: id })));
  });
}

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
/** `twin`: a direct transfer deployed once more, on a destination card of its own. */
export type Draft = { excluded?: boolean; twin?: number; leg: Stage; source: string; target: string; job: string; key: number; runner: Place | null };
/** Along the way of the data, whatever the order the legs were added in. */
const along = ['direct', 'extract', 'transform', 'load'];
export function initialDraft(data: DiagramData, environment: string, companies: string[]): Draft[] {
  return data.legs
    // A middleware needs no job: only those the flow names come with a new instance.
    .filter((l) => l.leg_type !== 'transform' || l.job_name || l.flow_label)
    .sort((a, b) => along.indexOf(a.leg_type) - along.indexOf(b.leg_type))
    .map((leg, key) => ({
      leg,
      key,
      job: '',
      runner: null,
      source: suggest(ends(data, leg, 'source', environment, companies), environment),
      target: suggest(ends(data, leg, 'target', environment, companies), environment),
    }));
}

/** The jobs a middleware runs for an output, in their order. */
export const jobsOf = (row: InterfaceInstanceRow, output: string): InstanceUsage[] =>
  (row.branches?.find((b) => b.output_binding_id === output)?.step_binding_ids ?? []).flatMap((id) => row.usages.find((u) => u.id === id) ?? []);

/** The outputs a job of a middleware serves. */
export const servedBy = (row: InterfaceInstanceRow, job: string): InstanceUsage[] =>
  row.usages.filter((o) => row.branches?.some((b) => b.output_binding_id === o.id && b.step_binding_ids.includes(job)));

/** The deployment of the card of a source or a destination, then that of its middleware. */
const places = (u: InstanceUsage) => {
  const ends = [u.source_deployment?.id, u.target_deployment?.id];
  return u.leg_type === 'extract' ? ends : ends.reverse();
};

/** The jobs of the middleware that the deployment of a source or a destination runs: its card marks them, its window holds them. */
export function jobsHere(row: InterfaceInstanceRow, usage: InstanceUsage): InstanceUsage[] {
  const [card, relay] = places(usage);
  if (!card || card === relay || !['extract', 'load'].includes(usage.leg_type ?? '')) return [];
  const steps = new Set(row.branches?.filter((b) => [b.input_binding_id, b.output_binding_id].includes(usage.id)).flatMap((b) => b.step_binding_ids));
  return [...steps].flatMap((id) => row.usages.find((u) => u.id === id && u.job_runner_instance_id === card) ?? []);
}

/** The jobs of the sources and destinations of a middleware that their cards do not run: its box marks them, its window holds them. */
export function jobsThrough(row: InterfaceInstanceRow, outputs: InstanceUsage[]): InstanceUsage[] {
  const fed = new Set(row.branches?.filter((b) => outputs.some((o) => o.id === b.output_binding_id)).map((b) => b.input_binding_id));
  return [...row.usages.filter((u) => fed.has(u.id)), ...outputs].filter((u) => {
    const [card, relay] = places(u);
    const runner = u.job_runner_instance_id;
    return (runner || u.job_runner_asset_id || u.job_runner_withheld || u.effective_job_name?.trim()) && (!runner || runner !== card || runner === relay);
  });
}

/** The deployments a middleware exchanges with for these outputs, its own first: the places offered to run its jobs. */
export function connected(row: InterfaceInstanceRow, outputs: InstanceUsage[]): string[] {
  const fed = new Set(row.branches?.filter((b) => outputs.some((o) => o.id === b.output_binding_id)).map((b) => b.input_binding_id));
  return [...new Set([
    ...outputs.map((o) => o.source_deployment?.id),
    ...row.usages.filter((u) => fed.has(u.id)).map((u) => u.source_deployment?.id),
    ...outputs.map((o) => o.target_deployment?.id),
  ])].flatMap((id) => id ?? []);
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
  const known = new Set<string>();
  const deliveries = outputs.map((usage) => {
    const row = parents.get(usage.interface_instance_id)!;
    const branches = row.branches?.filter((b) => b.output_binding_id === usage.id) ?? [];
    const steps = jobsOf(row, usage.id);
    steps.forEach((u) => known.add(u.id));
    // A branch with no binding already has a named action under its instance.
    // Only show a gap on the relay when the deployments disagree or a choice remains.
    const undecided = branches.some(b => b.continuity === 'incomplete' && (
      !b.input_leg_id || (!b.input_binding_id && row.usages.some(u => u.interface_leg_id === b.input_leg_id))));
    return {
      usage,
      row,
      steps,
      gap: branches.some(b => b.continuity === 'discontinuous') ? 'relayMismatch' : undecided ? 'selectUpstream' : null,
      inputs: [
        ...new Set(
          branches.flatMap((b) => (b.input_binding_id && keyOf.has(b.input_binding_id) ? [keyOf.get(b.input_binding_id)!] : [])),
        ),
      ],
    };
  });
  const other = rows.flatMap((r) => r.usages).filter((u) => !known.has(u.id) && u.leg_type === 'transform');
  return { inputs, deliveries, other };
}
