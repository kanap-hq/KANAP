import type { TFunction } from 'i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../../utils/deploymentLabel';

/** An option of `GET /connections/:id/interface-link-options?view=usages`: always a private binding. */
export type TargetLinkOption = {
  binding_id: string;
  interface_id: string;
  environment: string;
  leg_type: string;
  /** Absent without `view=usages`. */
  interface_instance_id?: string | null;
  interface_instance_name?: string | null;
  source_deployment?: DeploymentLabelPieces | null;
  target_deployment?: DeploymentLabelPieces | null;
};

/**
 * How each option names its instance, by binding: its name and attachment ("North · Production"), else its
 * attachment. Two options of one interface and one leg that would still read the same also name their two deployments,
 * in brackets ("Prod (Prod · Europe → Prod)"): the options carry no application name, only the deployments' labels.
 */
export function linkOptionInstanceLines(t: TFunction, options: TargetLinkOption[]): Map<string, string> {
  const env = (value: string) => environmentLabel((key) => t(`it:${key}`), value);
  const label = (opt: TargetLinkOption) => [opt.interface_instance_name?.trim(), env(opt.environment)].filter(Boolean).join(' · ');
  const sameAs = (opt: TargetLinkOption) => `${opt.interface_id}|${opt.leg_type}|${label(opt)}`;
  const seen = new Map<string, number>();
  for (const opt of options) seen.set(sameAs(opt), (seen.get(sameAs(opt)) ?? 0) + 1);
  const deployment = (value: DeploymentLabelPieces | null | undefined) => (value ? deploymentLabelFull(t, value) : '—');
  return new Map(options.map((opt) => [opt.binding_id, (seen.get(sameAs(opt)) ?? 0) > 1
    ? `${label(opt)} (${deployment(opt.source_deployment)} → ${deployment(opt.target_deployment)})`
    : label(opt)]));
}
