import React from 'react';
import { Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { InterfaceChangeBlocker, InterfaceSharingChangePreview, InterfaceSharingCommand } from '../../../../api/endpoints/interfaceChanges';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { deploymentLabelFull } from '../../../../utils/deploymentLabel';
import { lineSx } from '../interface-sharing/SharingScope';
import { SHARED_LEGS_KEY } from '../interface-sharing/sharedLegs';
import type { InventoryConfiguration, InventoryDeployment } from './types';

/** Every read of the inventory starts with this key. */
export const LEG_INVENTORY_KEY = 'interface-leg-inventory';
const base = 'workspace.application.legs.deleteConfiguration';
const IN_USE = 'INTERFACE_SHARED_CONFIG_IN_USE';
const GONE = 'INTERFACE_SHARED_CONFIG_NOT_FOUND';
const codeOf = (error: unknown) => (error as { response?: { data?: { code?: string } } } | null)?.response?.data?.code;

/** A configuration by its two deployments, as its line shows them. */
export function configurationPath(t: (key: string, options?: Record<string, unknown>) => string, configuration: Pick<InventoryConfiguration, 'source_deployment' | 'target_deployment'>) {
  const end = (deployment: InventoryDeployment | null) => (deployment
    ? `${deployment.application_name} · ${deploymentLabelFull(t, deployment)}` : t('workspace.application.interfaces.instances.unknownDeployment'));
  return `${end(configuration.source_deployment)} → ${end(configuration.target_deployment)}`;
}

/**
 * The deletion of an unused shared configuration, through its preview: the network links deleted with it.
 * A configuration used or deleted meanwhile is said so in the screen's words, and the inventory is read again.
 */
export function useConfigurationDeletion() {
  const { t } = useTranslation(['it', 'common']);
  const queryClient = useQueryClient();
  const [target, setTarget] = React.useState<InventoryConfiguration | null>(null);
  const reread = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: [LEG_INVENTORY_KEY] });
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
  }, [queryClient]);
  // A configuration gone meanwhile in the screen's words; any other refusal through the shared messages.
  const change = useInterfaceChange<InterfaceSharingCommand>(reread, { describeError: (error) => (codeOf(error) === GONE ? t(`${base}.gone`) : null) });
  const stale = change.errorCode === GONE || change.blockers.some((blocker) => blocker.code === IN_USE);
  React.useEffect(() => { if (stale) reread(); }, [stale, reread]);

  const blocker = (item: InterfaceChangeBlocker) => t(item.code === IN_USE ? `${base}.inUse` : 'components.interfaceChanges.failed');
  const effects = (preview: InterfaceSharingChangePreview) => {
    const links = preview.removes.filter((item) => item.table === 'interface_connection_links').length;
    return (
      <Stack spacing={1}>
        <Typography sx={lineSx}>{t(`${base}.deletes`)}</Typography>
        {links > 0 && <Typography sx={lineSx}>{t(`${base}.links`, { count: links })}</Typography>}
      </Stack>
    );
  };

  const start = (configuration: InventoryConfiguration) => {
    setTarget(configuration);
    change.requestPreview({ operation: 'delete_shared_config', shared_config_id: configuration.id });
  };
  const dialog = target && (
    <InterfaceChangeDialog<InterfaceSharingCommand>
      change={change}
      title={t(`${base}.title`)}
      subtitle={configurationPath(t, target)}
      confirmLabel={t('common:buttons.delete')}
      confirmVariant="action-danger"
      renderEffects={effects}
      renderBlocker={blocker}
    />
  );
  return { start, dialog };
}
