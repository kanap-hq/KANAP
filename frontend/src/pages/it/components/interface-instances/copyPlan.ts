import type { TFunction } from 'i18next';
import api from '../../../../api';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { deploymentText } from './labels';
import type { InterfaceInstanceRow, UsageDeployment } from './types';

/** One binding of the source as a copy for a company takes it (`POST /interfaces/:id/duplicate/preview`). */
export type CopyPlanBinding = {
  binding_id: string;
  interface_instance_id: string;
  environment: string;
  interface_leg_id: string;
  leg_type: string;
  order_index: number;
  copied: boolean;
  reason: null | 'tie' | 'no_deployment' | 'not_selected';
  side: null | 'source' | 'target';
  source: UsageDeployment | null;
  target: UsageDeployment | null;
};

/** The plan of a copy for a company: each instance of the source and its outcome, each binding and its outcome. */
export type CopyPlan = {
  fingerprint?: string;
  company: { id: string; name: string };
  interface_instances: Array<{ id: string; name: string | null; environment: string; selected: boolean; copied: boolean }>;
  bindings: CopyPlanBinding[];
};

/** Reads the plan of a copy of `interfaceId` for `companyId`, limited to `instanceIds` when given. */
export async function readCopyPlan(interfaceId: string, companyId: string, instanceIds?: string[], signal?: AbortSignal): Promise<CopyPlan> {
  const body = instanceIds ? { company_id: companyId, interface_instance_ids: instanceIds } : { company_id: companyId };
  return (await api.post<CopyPlan>(`/interfaces/${interfaceId}/duplicate/preview`, body, { signal })).data;
}

type Named = {
  source_application_id?: string | null; source_application_name?: string | null;
  target_application_id?: string | null; target_application_name?: string | null;
  instances?: InterfaceInstanceRow[];
};

/** The names of the applications an interface's read knows, by id: its two ends and those of its bindings. */
export function applicationNames(read: Named): (id: string) => string | null {
  const names = new Map<string, string>();
  const add = (appId: string | null | undefined, name: string | null | undefined) => { if (appId && name) names.set(appId, name); };
  add(read.source_application_id, read.source_application_name);
  add(read.target_application_id, read.target_application_name);
  for (const usage of (read.instances ?? []).flatMap((row) => row.usages)) {
    add(usage.source_deployment?.application_id, usage.source_application_name);
    add(usage.target_deployment?.application_id, usage.target_application_name);
  }
  return (appId) => names.get(appId) ?? null;
}

/** A binding the copy takes: its leg, then its two deployments with their real environments. */
export function copiedText(t: TFunction, entry: CopyPlanBinding, appName: (id: string) => string | null): string {
  const end = (deployment: UsageDeployment | null) => deploymentText(t, deployment ? appName(deployment.application_id) : null, deployment);
  return [legTypeLabel(t, entry.leg_type), `${end(entry.source)} → ${end(entry.target)}`].filter(Boolean).join(' · ');
}

/** A binding the copy leaves out: its leg, then why, naming the application of the side that stops it. */
export function leftOutText(t: TFunction, entry: CopyPlanBinding, sideName: (side: 'source' | 'target' | null) => string): string {
  const reason = t(`it:pages.interfaces.duplicateReason.${entry.reason === 'tie' ? 'tie' : 'noDeployment'}`, { side: sideName(entry.side) });
  return [legTypeLabel(t, entry.leg_type), t('it:pages.interfaces.duplicateBindingLeftOut', { reason })].filter(Boolean).join(' · ');
}
