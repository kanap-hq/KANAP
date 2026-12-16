import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import type { InterfaceChangeBlocker } from '../../../../api/endpoints/interfaceChanges';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import type { DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import type { InterfaceLeg } from '../interface-workspace/types';

/**
 * The reads of the shared leg definitions ("half-interfaces"). Their routes answer 403 while the
 * interface model is off: call them only behind `useInterfaceTargetModel()`.
 */

type Named = { id: string; name: string };
export type InterfaceRef = { id: string; interface_reference: string | null; name: string };
export type SharedLeg = {
  id: string; name: string; leg_type: 'extract' | 'load'; side: 'source' | 'target';
  business_application: Named; middleware_application: Named;
  trigger_type: string; integration_pattern: string; data_format: string; job_name: string | null;
  /** Local legs of interfaces that use it, those without any binding included. */
  leg_count: number;
  interface_count: number; interface_instance_count: number;
};
export type SharedLegUsages = {
  items: Array<{ interface_binding_id: string; interface: InterfaceRef; interface_instance_id: string | null; interface_instance_name: string | null; environment: string }>;
  unbound_interfaces: InterfaceRef[];
};
type ConfigurationEnd = (DeploymentLabelPieces & { id: string }) | null;
export type SharedLegConfiguration = { id: string; source_deployment: ConfigurationEnd; target_deployment: ConfigurationEnd };
/** A leg as the interface read gives it while the model is open. */
export type SharingLeg = InterfaceLeg & { shared_leg_id?: string | null; shared_leg_name?: string | null };
export type CandidateFilters = { side: 'source' | 'target'; application_id: string; middleware_application_id: string };

/** A refusal of the screen itself: the reads that name a preview's scope are missing, its confirmation stays closed. */
export const SCOPE_UNREAD = 'SCOPE_UNREAD';
/** Every read of this module starts with this key: a write invalidates them all. */
export const SHARED_LEGS_KEY = 'interface-shared-legs';
const read = async <T>(url: string, params?: Record<string, unknown>) => (await api.get<T>(url, { params })).data;

export const useSharedLeg = (id: string | null) => useQuery({
  queryKey: [SHARED_LEGS_KEY, id], enabled: !!id, queryFn: () => read<SharedLeg>(`/interface-shared-legs/${id}`),
});
/** Never served stale: a preview's scope is named from it. */
export const useSharedLegUsages = (id: string | null) => useQuery({
  queryKey: [SHARED_LEGS_KEY, id, 'usages'], enabled: !!id, staleTime: 0, queryFn: () => read<SharedLegUsages>(`/interface-shared-legs/${id}/usages`),
});
export const useSharedLegConfigurations = (id: string | null) => useQuery({
  queryKey: [SHARED_LEGS_KEY, id, 'configurations'], enabled: !!id,
  queryFn: async () => (await read<{ items: SharedLegConfiguration[] }>(`/interface-shared-legs/${id}/configurations`)).items,
});
/** The definitions a private leg could use: same side, business application and middleware. */
export const useSharedLegCandidates = (filters: CandidateFilters) => useQuery({
  queryKey: [SHARED_LEGS_KEY, 'candidates', filters],
  queryFn: async () => (await read<{ items: SharedLeg[] }>('/interface-shared-legs', { ...filters, limit: 100 })).items,
});
/** The instances of an interface, to name them in a preview. */
export const useInterfaceInstances = (interfaceId: string, enabled = true) => useQuery({
  queryKey: [SHARED_LEGS_KEY, 'instances', interfaceId],
  enabled: enabled && !!interfaceId,
  queryFn: async () => (await read<{ instances?: Array<{ id: string; name: string | null; environment: string }> }>(
    `/interfaces/${interfaceId}`, { include: 'instances' })).instances ?? [],
});

export const LEG_PROPERTIES = [
  { field: 'trigger_type', label: 'triggerType', catalog: 'interfaceTriggerType' },
  { field: 'integration_pattern', label: 'pattern', catalog: 'interfacePattern' },
  { field: 'data_format', label: 'format', catalog: 'interfaceFormat' },
  { field: 'job_name', label: 'jobName', catalog: null },
] as const;
export type LegProperty = (typeof LEG_PROPERTIES)[number]['field'];

/** The words of this module: interfaces, instances, property names and values, blockers. */
export function useSharingWords() {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  return React.useMemo(() => {
    const base = 'it:components.interfaceSharing';
    const property = (field: string) => LEG_PROPERTIES.find((item) => item.field === field);
    const blockerCodes = new Set(['INTERFACE_SHARING_LEG_SHARED', 'INTERFACE_SHARING_LEG_PRIVATE', 'INTERFACE_SHARING_LEG_TYPE', 'INTERFACE_SHARING_WRONG_APPLICATION', 'INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED',
      'INTERFACE_SHARING_CELL_MIDDLEWARE', 'INTERFACE_SHARING_CELL_APPLICATION', 'INTERFACE_SHARING_MIDDLEWARE_UNKNOWN', 'INTERFACE_SHARED_LEG_IN_USE']);
    return {
      t,
      text: (key: string, options?: Record<string, unknown>) => t(`${base}.${key}`, options),
      interfaceLabel: (item: Pick<InterfaceRef, 'interface_reference' | 'name'>) => (item.interface_reference
        ? t(`${base}.interfaceLabel`, { reference: item.interface_reference, name: item.name }) : item.name),
      instanceLabel: (name: string | null, environment: string) => {
        const shown = environmentLabel((key) => t(`it:${key}`), environment);
        return name ? t(`${base}.instanceLabel`, { name, environment: shown }) : t('it:components.interfacePath.instance', { environment: shown });
      },
      fieldName: (field: string) => (field === 'name' ? t(`${base}.name`) : t(`it:workspace.interface.flow.${property(field)?.label ?? field}`)),
      value: (field: string, value: string | null | undefined) => {
        if (!value) return t('common:selects.notSet');
        const catalog = property(field)?.catalog;
        return catalog ? labelFor(catalog, value) || value : value;
      },
      blocker: (blocker: InterfaceChangeBlocker) => (blocker.code === SCOPE_UNREAD ? t('it:workspace.interface.instances.scopeUnread')
        : blockerCodes.has(blocker.code) ? t(`${base}.blockers.${blocker.code}`, blocker.code === 'INTERFACE_SHARED_LEG_IN_USE' ? { count: Number(blocker.params.interfaces) || 0 } : undefined)
        : null),
    };
  }, [labelFor, t]);
}
