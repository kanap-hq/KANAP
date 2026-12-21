import { Stack, Typography } from '@mui/material';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import InterfaceMapConnectionCard, { type MapLinkConnection } from '../InterfaceMapConnectionCard';

/** One physical link of `GET /interfaces/:id/connection-links?view=usages`, the fields the panel reads. */
type TargetConnectionLink = {
  id: string;
  owner: 'binding' | 'shared_config';
  shared_config_id: string | null;
  connection: MapLinkConnection;
  usages: Array<{ interface_binding_id: string; interface_instance_name: string | null; environment: string; leg_type: string }>;
};

type TargetConnectionLinks = { items: TargetConnectionLink[]; withheld: 'infrastructure' | null };

/**
 * The network connections of a link of the map, read once by panel with the instance selection: those of the
 * interface (business view), or only those of one shared configuration or one usage (`keep`, technical view). A read
 * withheld or failed says so, never "no connection".
 */
export default function TargetLinkConnections({ interfaceId, params, keep, heading, bindingIds }: {
  bindingIds?: string[];
  interfaceId: string;
  /** The usage view and the instance selection of the map. */
  params: Record<string, string>;
  keep?: (link: TargetConnectionLink) => boolean;
  heading: string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const read = useInterfaceQuery({
    queryKey: ['interface-map-connections', interfaceId, params],
    queryFn: async ({ signal }) => (await api.get<TargetConnectionLinks>(`/interfaces/${interfaceId}/connection-links`, { params, signal })).data,
    staleTime: 0,
  });
  const allowed = bindingIds && new Set(bindingIds);
  const links = read.isError || read.data?.withheld ? [] : (read.data?.items ?? []).flatMap(link => {
    if (keep && !keep(link)) return [];
    if (!allowed) return [link];
    const usages = link.usages.filter(row => allowed.has(row.interface_binding_id));
    return usages.length ? [{ ...link, usages }] : [];
  });
  const quiet = (text: string, color = 'text.secondary') => <Typography variant="body2" color={color}>{text}</Typography>;
  // Each usage the link carries reads alone: its instance (title, environment) and its leg.
  const captions = (link: TargetConnectionLink) => link.usages.map((usage) => {
    const environment = environmentLabel(t, usage.environment);
    const name = usage.interface_instance_name?.trim();
    return t('pages.interfaceMap.bindingValue', { env: name ? `${name} · ${environment}` : environment, leg: legTypeLabel(t, usage.leg_type) });
  });

  return (
    <Stack spacing={0.5} sx={{ mt: 1 }}>
      <Typography variant="subtitle2">{heading}</Typography>
      {read.isLoading && quiet(t('pages.interfaceMap.loadingInfra'))}
      {read.isError && quiet(getApiErrorMessage(read.error, t, t('messages.loadConnectionsFailed')), 'error')}
      {read.data?.withheld && quiet(t('pages.interfaceMap.technical.connectionsWithheld'))}
      {!read.isError && read.data && !read.data.withheld && links.length === 0 && quiet(t('pages.interfaceMap.technical.noConnections'))}
      {links.length > 0 && (
        <Stack spacing={0.75}>
          {links.map((link) => <InterfaceMapConnectionCard key={link.id} connection={link.connection} captions={captions(link)} />)}
        </Stack>
      )}
    </Stack>
  );
}

export type { TargetConnectionLink };
