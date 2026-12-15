import type { TFunction } from 'i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import type { InstanceUsage, InterfaceInstanceRow, UsageDeployment } from './types';

const base = 'it:workspace.interface.instances';
type Company = { id: string; name: string };
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * What tells an instance apart within its environment: its name; without one, "No name 1", "No name 2"
 * in the read's order when several have none; nothing when it is the only one there.
 */
export function instanceTitle(t: TFunction, instance: InterfaceInstanceRow, all: readonly InterfaceInstanceRow[]): string | null {
  const name = instance.name?.trim();
  if (name) return name;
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

/** The leg of a usage, when known, and its two deployments. */
export function usageText(t: TFunction, usage: InstanceUsage): string {
  const ends = `${deploymentText(t, usage.source_application_name, usage.source_deployment)} → ${deploymentText(t, usage.target_application_name, usage.target_deployment)}`;
  return [legTypeLabel(t, usage.leg_type), ends].filter(Boolean).join(' · ');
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
