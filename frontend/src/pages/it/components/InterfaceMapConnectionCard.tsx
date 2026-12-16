import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';

/** The connection of a link to an interface, as both reads of the map's panel give it. */
export type MapLinkConnection = {
  id: string;
  connection_reference: string;
  name: string;
  lifecycle?: string;
  protocol_codes?: string[];
  source_server_id?: string | null;
  destination_server_id?: string | null;
  source_entity_code?: string | null;
  destination_entity_code?: string | null;
  source_server_name?: string | null;
  destination_server_name?: string | null;
  source_is_cluster?: boolean;
  destination_is_cluster?: boolean;
  source_entity_label?: string | null;
  destination_entity_label?: string | null;
  server_ids?: string[];
};

/**
 * One network connection in the panel of the interface map: its reference and name, its two ends, its protocols,
 * then one line per usage it carries (`captions`), and the ways to its page and to the connection map.
 */
export default function InterfaceMapConnectionCard({ connection, captions }: { connection: MapLinkConnection; captions: string[] }) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const { settings, entityName } = useItOpsEnumOptions();
  const protocolLabelMap = React.useMemo(
    () => new Map((settings?.connectionTypes || []).map((ct: any) => [String(ct.code || ''), ct.label || ct.code])),
    [settings?.connectionTypes],
  );
  return (
    <Box
      sx={{
        borderRadius: 1,
        border: (theme) => `1px solid ${theme.palette.divider}`,
        p: 0.75,
      }}
    >
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
        {(() => {
          const protocolLabels = (connection.protocol_codes || []).map((code) => protocolLabelMap.get(code) || code);
          const formatEndpoint = (
            serverName?: string | null,
            entityLabel?: string | null,
            serverId?: string | null,
            entityCode?: string | null,
            isCluster?: boolean | null,
          ) => {
            const label = serverName || (entityCode ? entityName(entityCode, entityLabel) : entityLabel) || serverId;
            if (!label) return '-';
            return isCluster ? t('pages.interfaceMap.clusterEndpoint', { name: label }) : label;
          };
          const source = formatEndpoint(
            connection.source_server_name,
            connection.source_entity_label,
            connection.source_server_id,
            connection.source_entity_code,
            connection.source_is_cluster,
          );
          const destination = formatEndpoint(
            connection.destination_server_name,
            connection.destination_entity_label,
            connection.destination_server_id,
            connection.destination_entity_code,
            connection.destination_is_cluster,
          );
          return (
            <Stack spacing={0.35}>
              <Typography variant="body2" fontWeight={600}>
                <Typography component="span" sx={{ fontFamily: "'JetBrains Mono Variable', monospace", fontSize: '0.75rem', color: 'text.secondary', mr: 0.5 }}>
                  {connection.connection_reference}
                </Typography>
                · {connection.name}
              </Typography>
              <Typography variant="body2">{t('pages.interfaceMap.sourceValue', { value: source })}</Typography>
              <Typography variant="body2">{t('pages.interfaceMap.destinationValue', { value: destination })}</Typography>
              <Typography variant="body2">
                {t('pages.interfaceMap.protocolsValue', { value: protocolLabels.length > 0 ? protocolLabels.join(', ') : '—' })}
              </Typography>
              {captions.map((caption, index) => (
                <Typography key={index} variant="caption" color="text.secondary">{caption}</Typography>
              ))}
            </Stack>
          );
        })()}
        <Stack spacing={0.5}>
          <Button
            size="small"
            variant="text"
            onClick={() => {
              navigate(`/it/connections/${connection.connection_reference || connection.id}/overview`);
            }}
          >
            {t('pages.interfaceMap.openConnection')}
          </Button>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              const serverIds = new Set<string>();
              (connection.server_ids || []).forEach((sid) => sid && serverIds.add(sid));
              if (connection.source_server_id) serverIds.add(connection.source_server_id);
              if (connection.destination_server_id) serverIds.add(connection.destination_server_id);
              const params = new URLSearchParams({
                lifecycles: connection.lifecycle || 'active',
                focusConnectionId: connection.id,
                depth: '1',
              });
              if (serverIds.size > 0) {
                params.set('rootIds', Array.from(serverIds).join(','));
              }
              navigate(`/it/connection-map?${params.toString()}`);
            }}
          >
            {t('pages.interfaceMap.viewInConnectionMap')}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
