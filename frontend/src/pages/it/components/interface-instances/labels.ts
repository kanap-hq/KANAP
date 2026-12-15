import type { TFunction } from 'i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import type { InstanceUsage, InterfaceInstanceRow, UsageDeployment } from './types';

const base = 'it:workspace.interface.instances';

/** The instance's name; without one, its environment when it is alone there, else "No name". */
export function instanceName(t: TFunction, instance: InterfaceInstanceRow, all: readonly InterfaceInstanceRow[]): string {
  const name = instance.name?.trim();
  if (name) return name;
  const alone = all.filter((other) => other.environment === instance.environment).length === 1;
  return alone ? environmentLabel(t, instance.environment) : t(`${base}.unnamed`);
}

/** The instance named outside its group: its environment, then its name. */
export function instanceLabel(t: TFunction, instance: InterfaceInstanceRow, all: readonly InterfaceInstanceRow[]): string {
  const environment = environmentLabel(t, instance.environment);
  const name = instanceName(t, instance, all);
  return name === environment ? environment : `${environment} · ${name}`;
}

/** A deployment of a usage: its application, then its label with its real environment. */
export function deploymentText(t: TFunction, application: string | null, deployment: UsageDeployment | null): string {
  if (!deployment) return t('it:components.interfacePath.missingLink');
  return [application, deploymentLabelFull(t, deployment)].filter(Boolean).join(' ');
}

/** The leg of a usage and its two deployments. */
export function usageText(t: TFunction, usage: InstanceUsage): string {
  const ends = `${deploymentText(t, usage.source_application_name, usage.source_deployment)} → ${deploymentText(t, usage.target_application_name, usage.target_deployment)}`;
  return `${legTypeLabel(t, usage.leg_type)} · ${ends}`;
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
