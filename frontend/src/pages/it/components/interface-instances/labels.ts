import type { TFunction } from 'i18next';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import type { InterfacePathStop } from '../../../../components/interface-changes/InterfacePath';
import { form } from './model';
import type { BindingEnd, BindingEnds, DiagramData, InstanceUsage, InterfaceInstanceRow, JobChoice, Place, Runner, UsageDeployment } from './types';

const base = 'it:workspace.interface.instances';
export function stepLabel(leg: { leg_type: string; flow_label?: string | null; job_name: string | null }) {
  return leg.flow_label || (leg.leg_type === 'transform' ? leg.job_name : null);
}

/** Tells a leg from the others of its interface: a direct transfer by its two ends, any other leg by its application. */
export function legText(t: TFunction, leg: Parameters<typeof stepLabel>[0] & { source_name?: string; target_name?: string }) {
  const label = stepLabel(leg);
  if (leg.leg_type === 'direct') return [[leg.source_name, leg.target_name].filter(Boolean).join(' → ') || legTypeLabel(t, 'direct'), label].filter(Boolean).join(' · ');
  const app = leg.leg_type === 'extract' ? leg.source_name : leg.target_name;
  const name = label || legTypeLabel(t, leg.leg_type);
  return [app !== name && app, name].filter(Boolean).join(' · ');
}

type Company = { id: string; name: string };
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * What tells an instance apart within its environment: its name; without one, "No name 1", "No name 2"
 * in the read's order when several have none; nothing when it is the only one there.
 */
export function instanceTitle(t: TFunction, instance: InterfaceInstanceRow, all: readonly InterfaceInstanceRow[]): string | null {
  const name = instance.name?.trim();
  if (name) return name;
  if (instance.auto_name) return instance.auto_name;
  if (instance.provisional === false && instance.effective_companies.length === 1) {
    const company = instance.effective_companies[0];
    if (!all.some(other => other !== instance && other.environment === instance.environment &&
      (other.name === company.name || other.effective_companies.some(c => c.id === company.id)))) return company.name;
  }
  if (instance.flow_number) return t(`${base}.unnamedNumbered`, { number: instance.flow_number });
  const peers = all.filter((other) => other.environment === instance.environment);
  if (peers.length === 1) return null;
  const unnamed = peers.filter((other) => !other.name?.trim());
  return unnamed.length === 1 ? t(`${base}.unnamed`) : t(`${base}.unnamedNumbered`, { number: unnamed.indexOf(instance) + 1 });
}

/** The instance named outside its group: its environment, then what tells it apart. */
export function instanceLabel(t: TFunction, instance: InterfaceInstanceRow, all: readonly InterfaceInstanceRow[]): string {
  return [environmentLabel(t, instance.environment), instanceTitle(t, instance, all)].filter(Boolean).join(' · ');
}

/** The instance's own restriction, named by the interface's companies; those outside them are counted. Null without one. */
export function restrictionText(t: TFunction, instance: InterfaceInstanceRow, companies: readonly Company[]): string | null {
  if (instance.restriction.length === 0) return null;
  const names = new Map(companies.map((company) => [company.id, company.name]));
  const known = instance.restriction.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])).sort(byName).join(', ');
  const count = instance.restriction.length - instance.restriction.filter((id) => names.has(id)).length;
  if (count === 0) return t(`${base}.restrictedTo`, { names: known });
  return known ? t(`${base}.restrictedOutside`, { names: known, count }) : t(`${base}.restrictedOnlyOutside`, { count });
}

/** A deployment of a usage: its application, then its label with its real environment. */
export function deploymentText(t: TFunction, application: string | null, deployment: UsageDeployment | null): string {
  if (!deployment) return t('it:components.interfacePath.missingLink');
  return [application, deploymentLabelFull(t, deployment)].filter(Boolean).join(' ');
}

/** The place that runs a job, as the server names it. */
export const runnerText = (t: TFunction, runner: Runner) => runner.kind === 'server'
  ? runner.name ?? t(form + 'runnerHidden')
  : [runner.application_name, [environmentLabel(t, runner.environment), runner.name].filter(Boolean).join(' · ')].join(' ');

/** Where a job runs. Null when it is not said, or on a server the person may not read. */
export function placeOf(t: TFunction, job: JobChoice | undefined): Place | null {
  const id = job?.runner_instance_id || job?.runner_asset_id;
  return id && job.runner ? { id, kind: job.runner_instance_id ? 'deployment' : 'server', name: runnerText(t, job.runner) } : null;
}

/** Where a job runs, in words. Without a place, the environments of its flows tell it from the others of the same name. */
export const jobWhere = (t: TFunction, job: Pick<JobChoice, 'runner'>, environments: readonly string[] = []) =>
  (job.runner ? runnerText(t, job.runner) : [...environments].sort(compareEnvironments).map((code) => environmentLabel(t, code)).join(', '));

/** What tells a job from the others of the same name: its place, then the interfaces that use it. */
export const jobContext = (t: TFunction, job: JobChoice) =>
  [jobWhere(t, job, job.environments), job.used_by.map((use) => use.interface_reference || use.name).join(', ')].filter(Boolean).join(' · ');

/** These deployments of the interface, as places to run a job. */
export const placesOf = (t: TFunction, data: DiagramData, ids: string[]): Place[] =>
  ids.flatMap((id) => data.deployments.find((d) => d.id === id) ?? [])
    .map((d) => ({ kind: 'deployment', id: d.id, name: deploymentText(t, d.application_name, d) }));

/** The two deployments of a usage. */
export const endsText = (t: TFunction, usage: InstanceUsage) =>
  `${deploymentText(t, usage.source_application_name, usage.source_deployment)} → ${deploymentText(t, usage.target_application_name, usage.target_deployment)}`;

/** The leg of a usage, when known, and its two deployments. */
export function usageText(t: TFunction, usage: InstanceUsage): string {
  return [legTypeLabel(t, usage.leg_type), endsText(t, usage)].filter(Boolean).join(' · ');
}

/**
 * An instance's path in the route's order, for `InterfacePath`: the deployments one after the other,
 * a leg without both ends a missing link; and its two gaps, measured on the ends shown.
 */
export function pathOf(legs: ReadonlyArray<{ id: string }>, endsOf: (legId: string) => BindingEnds | null, attachment: string) {
  const stops: InterfacePathStop[] = [];
  const named = (end: BindingEnd): InterfacePathStop => ({ application: end.application_name ?? '', environment: end.environment });
  let last: string | null = null;
  let crossEnvironment = false;
  let outsideInstance = false;
  for (const leg of legs) {
    const { source, target } = endsOf(leg.id) ?? { source: null, target: null };
    if (!source || !target) {
      if (stops[stops.length - 1] !== null) stops.push(null);
      last = null;
      continue;
    }
    if (source.id !== last) stops.push(named(source));
    // A transformation on one deployment is one stop.
    if (target.id !== source.id) stops.push(named(target));
    last = target.id;
    crossEnvironment ||= source.environment !== target.environment;
    outsideInstance ||= source.environment !== attachment || target.environment !== attachment;
  }
  return { environment: attachment, stops, crossEnvironment, outsideInstance };
}

export type GapKey = 'crossEnvironment' | 'outsideInstance' | 'productionOutsideProduction';

/** The environment gaps of a binding, as the path labels name them; production outside production included. */
export function gapKeys(flags: { cross_environment: boolean | null; outside_interface_instance_environment: boolean | null;
  source_environment: string | null; target_environment: string | null }, attachment: string): GapKey[] {
  const production = attachment !== 'prod' && (flags.source_environment === 'prod' || flags.target_environment === 'prod');
  return ([
    flags.cross_environment && 'crossEnvironment',
    flags.outside_interface_instance_environment && 'outsideInstance',
    production && 'productionOutsideProduction',
  ] as const).filter((key): key is GapKey => !!key);
}
