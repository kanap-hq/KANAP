import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { instanceHref } from '../interface-map-target/targetMap';
import type { TFunction } from 'i18next';
import api from '../../../../api';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../../utils/interfaceLegType';

/** A deployment of a usage, with its application's name and APP-n (`GET /connections/:id/interface-links?view=usages`). */
export type NamedDeployment = DeploymentLabelPieces & {
  id: string;
  application_id: string;
  application_name: string | null;
  application_reference: string | null;
};

/** A usage of a physical link: the interface, the instance with its attachment (`environment`), the two deployments. */
export type ConnectionLinkUsage = {
  interface_binding_id: string;
  interface_id: string;
  interface_reference: string | null;
  interface_code: string | null;
  interface_name: string;
  interface_lifecycle: string | null;
  interface_criticality: string | null;
  interface_data_class: string | null;
  interface_contains_pii: boolean | null;
  source_application_id: string | null;
  target_application_id: string | null;
  interface_instance_id: string | null;
  interface_instance_name: string | null;
  environment: string | null;
  leg_type: string | null;
  binding_status: string;
  source_deployment: NamedDeployment | null;
  target_deployment: NamedDeployment | null;
};

/** One physical link of the connection, held by a private binding or by a shared configuration. */
export type ConnectionPhysicalLink = {
  id: string;
  owner: 'binding' | 'shared_config';
  shared_config_id: string | null;
  notes: string | null;
  usages: ConnectionLinkUsage[];
  usage_count: number;
  /** A shared configuration's link: its half-interface and leg type; absent from an older server. */
  shared_leg_name?: string | null;
  shared_leg_type?: string | null;
};

/** The links of a connection on the interface model; a reader without Applications gets them withheld. */
export type TargetInterfaceLinks =
  | { items: never[]; withheld: 'applications' }
  | {
    items: ConnectionPhysicalLink[];
    withheld: null;
    interface_count: number;
    interface_instance_count: number;
    usage_count: number;
    link_count: number;
  };

/** The reading of the links as a screen holds it: a reading in progress or failed is never read as none. */
export type InterfaceLinksReading = { data: TargetInterfaceLinks | undefined; loading: boolean; failed: boolean };

export const connectionInterfaceLinksKey = (connectionId: string) => ['connection-interface-links', connectionId, 'usages'] as const;

/** The links of a connection read by their usages; never served stale, as a deletion's count depends on it. */
export function useConnectionInterfaceLinks(connectionId: string | null) {
  return useInterfaceQuery({
    queryKey: connectionInterfaceLinksKey(connectionId ?? ''),
    enabled: !!connectionId,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const res = await api.get<TargetInterfaceLinks>(`/connections/${connectionId}/interface-links`, { params: { view: 'usages' }, signal });
      return res.data;
    },
  });
}

export function usageHref(usage: ConnectionLinkUsage): string {
  return usage.interface_instance_id
    ? instanceHref({ id: usage.interface_id, interface_reference: usage.interface_reference }, usage.interface_instance_id)
    : `/it/interfaces/${usage.interface_reference || usage.interface_id}/environments`;
}

export const usagesOf = (links: TargetInterfaceLinks | undefined): ConnectionLinkUsage[] =>
  (links && links.withheld === null ? links.items.flatMap((link) => link.usages) : []);

/** The instance as a person names it: its name, else its attachment. */
export function instanceLabel(t: TFunction, usage: Pick<ConnectionLinkUsage, 'interface_instance_name' | 'environment'>): string {
  return usage.interface_instance_name?.trim() || environmentLabel((key) => t(`it:${key}`), usage.environment);
}

/** A deployment as "EAI · Prod": the application's name, then the deployment's label. */
export function namedDeploymentLabel(t: TFunction, deployment: NamedDeployment | null): string {
  if (!deployment) return '—';
  return [deployment.application_name, deploymentLabelFull(t, deployment)].filter(Boolean).join(' · ');
}

/** The deployment runs outside the instance's attachment (an instance of QA on a Prod deployment). */
export const outsideAttachment = (deployment: NamedDeployment | null, attachment: string | null) =>
  !!deployment && !!attachment && deployment.environment.toLowerCase() !== attachment.toLowerCase();

/** The heading of a shared configuration's link: its half-interface and leg type when the read gives them. */
export function sharedConfigurationText(t: TFunction, link: ConnectionPhysicalLink): string {
  const name = link.shared_leg_name?.trim();
  const values = name && link.shared_leg_type ? { name, type: legTypeLabel(t, link.shared_leg_type) } : { context: 'bare' };
  return link.usages.length > 0
    ? t('it:workspace.connection.interfaceLinks.sharedConfiguration', { ...values, count: link.usage_count })
    : t('it:workspace.connection.interfaceLinks.sharedConfigurationUnused', values);
}
