import React from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, List, ListItemButton, ListItemText, Stack, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQueryClient } from '@tanstack/react-query';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import { getApiErrorCode } from '../../../../utils/apiErrorMessage';
import { SHARED_LEGS_KEY } from '../interface-sharing/sharedLegs';
import type { After } from '../interface-flow/MessagePanel';
import { INTERFACE_LINKS_KEY } from './UsageLinks';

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
export const useBindingLinks = (bindingId: string | null) => useInterfaceQuery({
  queryKey: [SHARED_LEGS_KEY, 'links', bindingId],
  enabled: !!bindingId,
  staleTime: 0,
  queryFn: async ({ signal }) => (await api.get<{ items: ConfigLink[]; withheld: 'infrastructure' | null }>(
    `/interface-bindings/${bindingId}/connection-links`, { params: { view: 'usages' }, signal })).data,
});

/** Connections read per search: those already linked are left out of them. */
const SEARCH_LIMIT = 50;
const optionText = (option: ConnectionOption) => [option.name, option.connection_reference].filter(Boolean).join(' · ');

/**
 * The choice of an existing connection, by name or reference; nothing is chosen for the person. The
 * connections of the servers of the two deployments come alone while there are some, every connection a
 * box away; with none, or no server known, every connection is offered at once.
 */
function AddLinkDialog({ linked, deployments = [], saveLabel, onClose, onChoose }: {
  linked: Set<string>; deployments?: string[]; saveLabel: string; onClose: () => void; onChoose: (option: ConnectionOption) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [search, setSearch] = React.useState('');
  // The search is sent once the typing pauses.
  const [query, setQuery] = React.useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [everywhere, setEverywhere] = React.useState(false);
  const ends = [...new Set(deployments.filter(Boolean))].sort().join(',');
  const read = (q: string, near: string) => ({
    queryKey: ['interface-shared-config-connections', q, near],
    staleTime: 0,
    queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<{ items: ConnectionOption[]; total: number }>('/connections', {
      params: { q: q || undefined, deployments: near || undefined, limit: SEARCH_LIMIT }, signal })).data,
  });
  const near = useInterfaceQuery({ ...read('', ends), enabled: !!ends });
  const known = !!near.data?.items.some((option) => !linked.has(option.id));
  const settled = !ends || !!near.data || near.isError;
  const options = useInterfaceQuery({ ...read(query, known && !everywhere ? ends : ''), enabled: settled });
  const shown = (options.data?.items ?? []).filter((option) => !linked.has(option.id));
  const selected = shown.find((option) => option.id === selectedId);
  // More connections than read: the person narrows the search, never told there is none.
  const more = !!options.data && options.data.total > options.data.items.length;
  return (
    <KanapDialog open title={t(`${base}.addTitle`)} onClose={onClose} onSave={() => { if (selected) onChoose(selected); }}
      saveLabel={saveLabel} saveDisabled={!selected}>
      <Stack spacing={1}>
        <TextField variant="standard" fullWidth value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder={t('workspace.interface.bindings.searchConnections')} inputProps={{ 'aria-label': t('workspace.interface.bindings.searchConnections') }} />
        {known && <FormControlLabel label={t(`${base}.nearOnly`)} sx={{ ml: '-7px', '& .MuiCheckbox-root': { p: '5px' }, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
          control={<Checkbox size="small" checked={!everywhere} onChange={(_, only) => setEverywhere(!only)} />} />}
        {options.isError ? <Typography role="alert" sx={failedSx}>{t(`${base}.searchFailed`)}</Typography>
          : !options.data ? <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>
            : shown.length === 0 ? <Typography sx={quietSx}>{t(more ? `${base}.refine` : 'workspace.interface.bindings.noConnectionsFound')}</Typography>
              : (
                <List dense disablePadding>
                  {shown.map((option) => (
                    <ListItemButton key={option.id} selected={selected?.id === option.id} onClick={() => setSelectedId(option.id)} sx={{ borderRadius: 1 }}>
                      <ListItemText primary={optionText(option)} />
                    </ListItemButton>
                  ))}
                </List>
              )}
        {more && shown.length > 0 && <Typography sx={quietSx}>{t(`${base}.refine`)}</Typography>}
      </Stack>
    </KanapDialog>
  );
}

/** The refusals of a 403 that are a matter of rights; another one (a feature turned off, a frozen subscription) is a failure. */
const RIGHTS = ['', 'Forbidden', 'MODULE_RIGHT_REQUIRED', 'BUSINESS_CONTRIBUTOR_NO_ACCESS', 'BUSINESS_CONTRIBUTOR_SCOPE', 'DATA_ACCESS_LIMITED', 'NO_ACCESS'];
const isRefused = (error: unknown) => {
  const response = (error as { response?: { status?: number } } | null)?.response;
  return response?.status === 403 && RIGHTS.includes(getApiErrorCode({ response } as Parameters<typeof getApiErrorCode>[0]));
};

/**
 * The network connections of a binding, of one owner: those of its shared configuration (the default),
 * or its own. Their names, or why they are not shown (a read running, failed, refused or withheld is
 * never "none"). Without `onAdd` and `onRemove` they are only shown; `busy` holds the gestures while a
 * write runs, `error` says how the last one ended.
 */
export default function SharedConfigLinks({ bindingId, owner = 'shared_config', deployments, onAdd, onRemove, onAccessLost, busy = false, error = null }: {
  bindingId: string;
  /** The two ends of the binding: the connections of their servers are offered first. */
  deployments?: string[];
  owner?: ConfigLink['owner'];
  onAdd?: (option: ConnectionOption) => void;
  onRemove?: (link: ConfigLink) => void;
  onAccessLost?: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const { t } = useTranslation(['it', 'common']);
  const links = useBindingLinks(bindingId);
  const [adding, setAdding] = React.useState(false);
  React.useLayoutEffect(() => {
    if (links.data?.withheld || (!links.data && links.isError)) {
      setAdding(false);
      onAccessLost?.();
    }
  }, [links.data, links.isError, onAccessLost]);
  const own = (links.data?.items ?? []).filter((link) => link.owner === owner);
  const body = links.isError ? (isRefused(links.error) ? <Typography sx={quietSx}>{t(`${base}.readRefused`)}</Typography> : (
    <Stack direction="row" spacing={1} alignItems="center">
      <Typography role="alert" sx={failedSx}>{t(`${base}.loadFailed`)}</Typography>
      <Button size="small" variant="text" onClick={() => { void links.refetch(); }}>{t('common:buttons.retry')}</Button>
    </Stack>
  ))
    : !links.data ? <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>
      : links.data.withheld ? <Typography sx={quietSx}>{t(`${base}.withheld`)}</Typography>
        : (
          <Stack spacing={0.25}>
            {own.length === 0 && <Typography sx={{ ...lineSx, color: 'kanap.text.tertiary' }}>{t(`${base}.none`)}</Typography>}
            {own.map((link) => (
              <Stack key={link.id} direction="row" alignItems="center" spacing={0.5}>
                <Box component="a" href={`/it/connections/${link.connection.id}/overview`} target="_blank" rel="noopener noreferrer"
                  sx={{ ...lineSx, color: 'kanap.teal' }}>{link.connection.name}</Box>
                {onRemove && (
                  <IconButton size="small" sx={{ p: 0.25 }} disabled={busy} aria-label={t(`${base}.remove`, { name: link.connection.name })} onClick={() => onRemove(link)}>
                    <CloseIcon sx={{ fontSize: 14 }} />
                  </IconButton>
                )}
              </Stack>
            ))}
            {onAdd && (
              <Box>
                <Button size="small" variant="text" disabled={busy} onClick={() => setAdding(true)}>{t('common:buttons.add')}</Button>
              </Box>
            )}
            {error && <Typography role="alert" sx={failedSx}>{error}</Typography>}
          </Stack>
        );
  return (
    <Box sx={{ mt: 1.5 }}>
      <PropertyRow label={t(`${base}.title`)}>{body}</PropertyRow>
      {adding && onAdd && links.data && !links.data.withheld && !links.isError && (
        <AddLinkDialog deployments={deployments} saveLabel={t(owner === 'binding' ? 'common:buttons.add' : 'common:buttons.continue')} linked={new Set(own.map((link) => link.connection_id))} onClose={() => setAdding(false)}
          onChoose={(option) => { setAdding(false); onAdd(option); }} />
      )}
    </Box>
  );
}

/**
 * The network connections of a private binding, added and removed at once (`/interface-bindings/:id/connection-links`).
 * A refusal is said in the screen's words; a binding or link gone meanwhile reads the interface again (`onGone`):
 * the cell's window closes once the read no longer holds its binding as it was.
 */
export function BindingLinks({ bindingId, deployments, onGone, after }: {
  bindingId: string; deployments: string[]; onGone: () => void; after: After;
}) {
  const { t } = useTranslation(['it', 'common']);
  const queryClient = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const write = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await after(run);
    } catch (failure) {
      const status = (failure as { response?: { status?: number } } | null)?.response?.status;
      const code = getApiErrorCode(failure as Parameters<typeof getApiErrorCode>[0]);
      const gone = status === 404 || code === 'INTERFACE_BINDING_SHARED';
      // A 400 or 409 to an addition: the connection chosen was deleted meanwhile.
      setError(t(isRefused(failure) ? `${base}.writeRefused` : gone ? 'workspace.interface.instances.changedMeanwhile'
        : status === 400 || status === 409 ? `${base}.connectionGone` : 'components.interfaceChanges.failed'));
      if (gone) onGone();
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY, 'links', bindingId] });
      void queryClient.invalidateQueries({ queryKey: INTERFACE_LINKS_KEY });
      void queryClient.invalidateQueries({ queryKey: ['interface-instances'] });
    }
  };
  return (
    <SharedConfigLinks bindingId={bindingId} owner="binding" deployments={deployments} busy={busy} error={error}
      onAdd={(option) => { void write(() => api.post(`/interface-bindings/${bindingId}/connection-links`, { connection_id: option.id })); }}
      onRemove={(link) => { void write(() => api.delete(`/interface-bindings/${bindingId}/connection-links/${link.id}`)); }} />
  );
}
