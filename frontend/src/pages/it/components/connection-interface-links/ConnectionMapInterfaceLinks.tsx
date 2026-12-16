import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { instanceLabel, namedDeploymentLabel, useConnectionInterfaceLinks, type ConnectionLinkUsage } from './connectionInterfaceLinks';

/**
 * The linked interfaces of the connection selected on the connection map, on the interface model: each usage
 * with its leg and instance, those of a shared configuration under it. The interface map opens on the
 * instance's attachment, with the parameters it takes today.
 */
export default function ConnectionMapInterfaceLinks({ connectionId }: { connectionId: string }) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const { data, isLoading, isError } = useConnectionInterfaceLinks(connectionId);
  const line = (text: string, color = 'text.secondary') => <Typography variant="body2" color={color}>{text}</Typography>;
  if (isError) return line(t('messages.loadLinkedInterfacesFailed'), 'error');
  if (!data) return isLoading ? line(t('workspace.connection.interfaces.loadingLinked')) : null;
  if (data.withheld) return line(t('workspace.application.interfaces.instances.withheld'));
  if (data.items.length === 0) return line(t('pages.connectionMap.noLinked'));

  const openMap = (usage: ConnectionLinkUsage) => {
    const roots = [usage.source_application_id, usage.target_application_id].filter(Boolean) as string[];
    const params = new URLSearchParams({
      environment: usage.environment ?? '',
      lifecycles: usage.interface_lifecycle || 'active',
      focusInterfaceId: usage.interface_reference || usage.interface_id,
      depth: '1',
    });
    if (roots.length > 0) params.set('rootIds', roots.join(','));
    navigate(`/it/interface-map?${params.toString()}`);
  };
  const card = (usage: ConnectionLinkUsage, key: string) => (
    <Box key={key} sx={{ borderRadius: 1, border: (theme) => `1px solid ${theme.palette.divider}`, p: 0.75 }}>
      <Stack spacing={0.35}>
        <Typography variant="body2" fontWeight={500}>
          {usage.interface_name} ({usage.interface_reference || usage.interface_code})
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t('pages.connectionMap.interfaceUsage', { leg: legTypeLabel(t, usage.leg_type), instance: instanceLabel(t, usage) })}
        </Typography>
        <Typography variant="body2">
          {`${namedDeploymentLabel(t, usage.source_deployment)} → ${namedDeploymentLabel(t, usage.target_deployment)}`}
        </Typography>
      </Stack>
      <Stack direction="row" spacing={0.5} sx={{ mt: 0.75 }}>
        <Button size="small" variant="text" onClick={() => navigate(`/it/interfaces/${usage.interface_reference || usage.interface_id}/overview`)}>
          {t('pages.connectionMap.openInterface')}
        </Button>
        <Button size="small" variant="outlined" onClick={() => openMap(usage)}>
          {t('pages.connectionMap.viewInInterfaceMap')}
        </Button>
      </Stack>
    </Box>
  );
  return (
    <Stack spacing={0.75} sx={{ mt: 0.5 }}>
      {data.items.map((link) => (link.owner === 'shared_config' ? (
        <Stack key={link.id} spacing={0.5}>
          <Typography variant="caption" color="text.secondary">
            {link.usages.length > 0
              ? t('workspace.connection.interfaceLinks.sharedConfiguration', { count: link.usage_count })
              : t('workspace.connection.interfaceLinks.sharedConfigurationUnused')}
          </Typography>
          {link.usages.map((usage) => card(usage, `${link.id}:${usage.interface_binding_id}`))}
        </Stack>
      ) : link.usages.map((usage) => card(usage, `${link.id}:${usage.interface_binding_id}`))))}
    </Stack>
  );
}
