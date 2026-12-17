import React from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { SHARED_LEGS_KEY } from '../interface-sharing/sharedLegs';
import type { InstanceUsage } from './types';

/** The network links of an interface, under the sharing key: every sharing write reads them again. */
export const INTERFACE_LINKS_KEY = [SHARED_LEGS_KEY, 'interface-links'] as const;

type LinkConnection = { id: string; connection_reference: string | null; name: string };
/** One physical link of `GET /interfaces/:id/connection-links?view=usages`, with the usages of the interface it serves. */
type InterfaceLink = { id: string; connection: LinkConnection; usages: Array<{ interface_binding_id: string }> };
/** The connections of each usage, its own or its shared configuration's; or withheld without Infrastructure. */
export type CellLinks = { withheld: boolean; byBinding: Map<string, LinkConnection[]> };

/** Read once per interface; null while it is read or when it failed: the cells then say nothing of their links. */
export function useInterfaceLinks(interfaceId: string): CellLinks | null {
  const query = useInterfaceQuery({
    queryKey: [...INTERFACE_LINKS_KEY, interfaceId],
    refetchOnMount: 'always',
    queryFn: async ({ signal }) => (await api.get<{ items?: InterfaceLink[]; withheld?: 'infrastructure' | null }>(
      `/interfaces/${interfaceId}/connection-links`, { params: { view: 'usages' }, signal })).data,
  });
  const { data, isError } = query;
  return React.useMemo(() => {
    if (!data || isError) return null;
    const byBinding = new Map<string, LinkConnection[]>();
    for (const link of data.items ?? []) {
      for (const { interface_binding_id: id } of link.usages ?? []) {
        const list = byBinding.get(id) ?? byBinding.set(id, []).get(id)!;
        if (!list.some((one) => one.id === link.connection.id)) list.push(link.connection);
      }
    }
    return { withheld: !!data.withheld, byBinding };
  }, [data, isError]);
}

const lineSx = { fontSize: 12, lineHeight: 1.35, mt: 0.5, color: 'kanap.text.secondary' } as const;

/** The first connection of a cell, "reference · name", and how many more; or that they are withheld. */
export function LinksLine({ usage, links }: { usage: InstanceUsage; links: CellLinks | null }) {
  const { t } = useTranslation(['it', 'common']);
  if (!links) return null;
  if (links.withheld) return <Typography sx={{ ...lineSx, color: 'kanap.text.tertiary' }}>{t('pages.interfaceMap.technical.connectionsWithheld')}</Typography>;
  const list = links.byBinding.get(usage.id) ?? [];
  if (list.length === 0) return null;
  const first = [list[0].connection_reference, list[0].name].filter(Boolean).join(' · ');
  return <Typography sx={lineSx}>{list.length > 1 ? `${first} +${list.length - 1}` : first}</Typography>;
}

/** An active binding without any network link, once the links are read and not withheld: an icon, its word on hover and focus. */
export function MissingConnectionMark({ usage, links }: { usage: InstanceUsage; links: CellLinks | null }) {
  const { t } = useTranslation(['it', 'common']);
  if (!links || links.withheld || usage.status !== 'active' || (links.byBinding.get(usage.id)?.length ?? 0) > 0) return null;
  const text = t('workspace.interface.bindings.missingConnection');
  return (
    <Tooltip title={text}>
      <Box component="span" role="img" aria-label={text} tabIndex={0} sx={{ display: 'inline-flex', flexShrink: 0 }}>
        <LinkOffOutlinedIcon aria-hidden sx={{ fontSize: 15, color: 'kanap.orange' }} />
      </Box>
    </Tooltip>
  );
}
