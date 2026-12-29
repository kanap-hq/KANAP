import type { TFunction } from 'i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { namedDeploymentLabel, outsideAttachment, type NamedDeployment } from './connectionInterfaceLinks';

/** An option of `GET /connections/:id/interface-link-options?view=usages`: always a private binding. */
export type TargetLinkOption = {
  binding_id: string;
  interface_id: string;
  environment: string;
  leg_type: string;
  /** Absent without `view=usages`. */
  interface_instance_id?: string | null;
  interface_instance_name?: string | null;
  source_deployment?: NamedDeployment | null;
  target_deployment?: NamedDeployment | null;
};

/**
 * How each option names its instance, by binding: the instance's name when it has one, else its attachment, then the
 * two ends of the flow with their applications, as the links of the connection show them once made
 * ("North · DPI · Prod → EAI · Prod"). The attachment is left to the ends, unless one runs outside it.
 */
export function linkOptionInstanceLines(t: TFunction, options: TargetLinkOption[]): Map<string, string> {
  return new Map(options.map((opt) => {
    const ends = opt.source_deployment || opt.target_deployment
      ? `${namedDeploymentLabel(t, opt.source_deployment ?? null)} → ${namedDeploymentLabel(t, opt.target_deployment ?? null)}` : null;
    const outside = [opt.source_deployment, opt.target_deployment].some((end) => outsideAttachment(end ?? null, opt.environment));
    const attachment = !ends || outside ? environmentLabel((key) => t(`it:${key}`), opt.environment) : null;
    return [opt.binding_id, [opt.interface_instance_name?.trim(), attachment, ends].filter(Boolean).join(' · ')];
  }));
}
