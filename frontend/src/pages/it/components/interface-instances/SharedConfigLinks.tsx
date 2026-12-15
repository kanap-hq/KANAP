import React from 'react';
import { Box, Button, IconButton, List, ListItemButton, ListItemText, Stack, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import { SHARED_LEGS_KEY } from '../interface-sharing/sharedLegs';

/** One network link a binding reaches, its own or its shared configuration's (`view=usages`). */
export type ConfigLink = {
  id: string; connection_id: string; owner: 'binding' | 'shared_config'; shared_config_id: string | null; usage_count: number;
  connection: { id: string; name: string; connection_reference: string };
};
export type ConnectionOption = { id: string; name: string; connection_reference: string };

const base = 'workspace.interface.instances.sharedConfig.links';
const lineSx = { fontSize: 13 } as const;
const quietSx = { ...lineSx, color: 'kanap.text.secondary' } as const;
const failedSx = { ...lineSx, color: 'kanap.danger' } as const;

/**
 * The network links of a binding: its own, or those of the shared configuration it uses. Without the
 * Infrastructure right the server withholds them. Under the sharing key: every sharing write reads them again.
 */
export const useBindingLinks = (bindingId: string | null) => useQuery({
  queryKey: [SHARED_LEGS_KEY, 'links', bindingId],
  enabled: !!bindingId,
  staleTime: 0,
  queryFn: async ({ signal }) => (await api.get<{ items: ConfigLink[]; withheld: 'infrastructure' | null }>(
    `/interface-bindings/${bindingId}/connection-links`, { params: { view: 'usages' }, signal })).data,
});

const optionText = (option: ConnectionOption) => [option.name, option.connection_reference].filter(Boolean).join(' · ');

/** The choice of an existing connection, by name or reference; nothing is chosen for the person. */
function AddLinkDialog({ linked, onClose, onChoose }: { linked: Set<string>; onClose: () => void; onChoose: (option: ConnectionOption) => void }) {
  const { t } = useTranslation(['it', 'common']);
  const [search, setSearch] = React.useState('');
  const [selected, setSelected] = React.useState<ConnectionOption | null>(null);
  const options = useQuery({
    queryKey: ['interface-shared-config-connections', search],
    staleTime: 0,
    queryFn: async ({ signal }) => (await api.get<{ items: ConnectionOption[] }>('/connections', { params: { q: search || undefined, limit: 20 }, signal })).data.items,
  });
  const shown = (options.data ?? []).filter((option) => !linked.has(option.id));
  return (
    <KanapDialog open title={t(`${base}.addTitle`)} onClose={onClose} onSave={() => { if (selected) onChoose(selected); }}
      saveLabel={t('common:buttons.continue')} saveDisabled={!selected}>
      <Stack spacing={1}>
        <TextField variant="standard" fullWidth value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder={t('workspace.interface.bindings.searchConnections')} inputProps={{ 'aria-label': t('workspace.interface.bindings.searchConnections') }} />
        {options.isError ? <Typography role="alert" sx={failedSx}>{t(`${base}.searchFailed`)}</Typography>
          : !options.data ? <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>
            : shown.length === 0 ? <Typography sx={quietSx}>{t('workspace.interface.bindings.noConnectionsFound')}</Typography>
              : (
                <List dense disablePadding>
                  {shown.map((option) => (
                    <ListItemButton key={option.id} selected={selected?.id === option.id} onClick={() => setSelected(option)} sx={{ borderRadius: 1 }}>
                      <ListItemText primary={optionText(option)} />
                    </ListItemButton>
                  ))}
                </List>
              )}
      </Stack>
    </KanapDialog>
  );
}

/**
 * The network connections of a shared configuration, in the view of a cell that uses it: their names,
 * or why they are not shown (a read running, refused or withheld is never "none"). An existing connection
 * is added, or a link removed, for every binding of the configuration, through its preview.
 */
export default function SharedConfigLinks({ bindingId, onAdd, onRemove }: {
  bindingId: string;
  onAdd: (option: ConnectionOption) => void;
  onRemove: (link: ConfigLink) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const links = useBindingLinks(bindingId);
  const [adding, setAdding] = React.useState(false);
  const shared = (links.data?.items ?? []).filter((link) => link.owner === 'shared_config');
  const body = links.isError ? <Typography role="alert" sx={failedSx}>{t(`${base}.loadFailed`)}</Typography>
    : !links.data ? <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>
      : links.data.withheld ? <Typography sx={quietSx}>{t(`${base}.withheld`)}</Typography>
        : (
          <Stack spacing={0.25}>
            {shared.length === 0 && <Typography sx={{ ...lineSx, color: 'kanap.text.tertiary' }}>{t(`${base}.none`)}</Typography>}
            {shared.map((link) => (
              <Stack key={link.id} direction="row" alignItems="center" spacing={0.5}>
                <Typography sx={lineSx}>{link.connection.name}</Typography>
                <IconButton size="small" sx={{ p: 0.25 }} aria-label={t(`${base}.remove`, { name: link.connection.name })} onClick={() => onRemove(link)}>
                  <CloseIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Stack>
            ))}
            <Box>
              <Button size="small" variant="text" onClick={() => setAdding(true)}>{t('common:buttons.add')}</Button>
            </Box>
          </Stack>
        );
  return (
    <Box sx={{ mt: 1.5 }}>
      <PropertyRow label={t(`${base}.title`)}>{body}</PropertyRow>
      {adding && (
        <AddLinkDialog linked={new Set(shared.map((link) => link.connection_id))} onClose={() => setAdding(false)}
          onChoose={(option) => { setAdding(false); onAdd(option); }} />
      )}
    </Box>
  );
}
