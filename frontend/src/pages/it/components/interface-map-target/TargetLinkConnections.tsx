import { Box, Button, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import api from '../../../../api';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';

/** One physical link of `GET /interfaces/:id/connection-links?view=usages`, the fields the panel reads. */
type TargetConnectionLink = {
  id: string;
  owner: 'binding' | 'shared_config';
  shared_config_id: string | null;
  connection: {
    id: string;
    connection_reference: string;
    name: string;
    source_server_name?: string | null;
    destination_server_name?: string | null;
    source_entity_label?: string | null;
    destination_entity_label?: string | null;
  };
  usages: Array<{ interface_binding_id: string }>;
};

type TargetConnectionLinks = { items: TargetConnectionLink[]; withheld: 'infrastructure' | null };

const lineSx = { fontSize: 12, lineHeight: 1.35 } as const;

/**
 * The network connections of a link of the map, read once by panel with the instance selection: those of the
 * interface (business view), or only those of one shared configuration or one usage (`keep`, technical view). A read
 * withheld or failed says so, never "no connection".
 */
export default function TargetLinkConnections({ interfaceId, params, keep, heading }: {
  interfaceId: string;
  /** The usage view and the instance selection of the map. */
  params: Record<string, string>;
  keep?: (link: TargetConnectionLink) => boolean;
  heading: string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const read = useQuery({
    queryKey: ['interface-map-connections', interfaceId, params],
    queryFn: async ({ signal }) => (await api.get<TargetConnectionLinks>(`/interfaces/${interfaceId}/connection-links`, { params, signal })).data,
    staleTime: 0,
  });
  const links = (read.data?.items ?? []).filter((link) => !keep || keep(link));
  const quiet = (text: string, color = 'text.secondary') => <Typography variant="body2" color={color}>{text}</Typography>;
  const end = (server?: string | null, entity?: string | null) => server || entity || '-';

  return (
    <Stack spacing={0.5} sx={{ mt: 1 }}>
      <Typography variant="subtitle2">{heading}</Typography>
      {read.isPending && quiet(t('pages.interfaceMap.loadingInfra'))}
      {read.isError && quiet(getApiErrorMessage(read.error, t, t('messages.loadConnectionsFailed')), 'error')}
      {read.data?.withheld && quiet(t('pages.interfaceMap.technical.connectionsWithheld'))}
      {read.data && !read.data.withheld && links.length === 0 && quiet(t('pages.interfaceMap.technical.noConnections'))}
      {links.map((link) => (
        <Box key={link.id} sx={{ borderRadius: 1, border: (theme) => `1px solid ${theme.palette.divider}`, p: 0.75 }}>
          <Typography variant="body2" fontWeight={500}>{`${link.connection.connection_reference} · ${link.connection.name}`}</Typography>
          <Typography sx={lineSx}>
            {`${end(link.connection.source_server_name, link.connection.source_entity_label)} → ${end(link.connection.destination_server_name, link.connection.destination_entity_label)}`}
          </Typography>
          <Button size="small" variant="text" sx={{ px: 0, minWidth: 0 }}
            onClick={() => navigate(`/it/connections/${link.connection.connection_reference || link.connection.id}/overview`)}>
            {t('pages.interfaceMap.openConnection')}
          </Button>
        </Box>
      ))}
    </Stack>
  );
}

export type { TargetConnectionLink };
