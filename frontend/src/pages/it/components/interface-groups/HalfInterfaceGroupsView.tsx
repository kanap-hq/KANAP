import React from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, IconButton, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import type { Theme } from '@mui/material/styles';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useInfiniteQuery } from '@tanstack/react-query';
import { interfaceAccessMeta, useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { getWithListContext, isListContextNotFound } from '../../../../lib/listContext';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import InstanceSelectionButton from '../interface-selection/InstanceSelectionButton';
import { INSTANCE_SELECTION_PARAMS, instanceSelectionCount, type InstanceSelection } from '../interface-selection/instanceSelection';
import { InterfaceLink } from '../leg-inventory/LegInventoryDetails';
import { WITHOUT_HALF_INTERFACE, refusedField, type HalfInterfaceGroups } from './halfInterfaceView';

const base = 'pages.interfaces.byHalfInterface';
const legs = 'workspace.application.legs';
export const GROUP_PAGE_SIZE = 50;
export const GROUP_INTERFACE_LIMIT = 25;

type GroupInterface = {
  id: string;
  interface_reference: string | null;
  name: string;
  source_application_name: string | null;
  target_application_name: string | null;
  lifecycle: string | null;
};

const statusOf = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;
const muted = { fontSize: 13, color: 'kanap.text.tertiary' } as const;
const tableSx = (theme: Theme) => ({
  '& th': { fontSize: 11, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}`, py: '5px' },
  '& td': { fontSize: 13, color: theme.palette.kanap.text.primary, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`, py: '6px' },
});

/** A read that did not succeed: refused, a parameter refused, or failed with a retry. Never read as "none". */
function Failure({ error, onRetry, onReset }: { error: unknown; onRetry: () => void; onReset?: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const status = statusOf(error);
  // Saved filters gone: the page drops them from its address and the read starts again.
  if (isListContextNotFound(error)) return <Loading />;
  if (status === 403) return <Typography sx={muted}>{t(`${base}.withheld`)}</Typography>;
  if (status === 400) {
    return (
      <Alert severity="warning" action={onReset && <Button color="inherit" size="small" onClick={onReset}>{t('common:buttons.resetFilters')}</Button>}>
        {t((INSTANCE_SELECTION_PARAMS as readonly string[]).includes(refusedField(error) ?? '') ? 'components.interfaceSelection.invalid' : `${base}.invalid`)}
      </Alert>
    );
  }
  return (
    <Alert severity="error" action={<Button color="inherit" size="small" onClick={onRetry}>{t('common:buttons.retry')}</Button>}>
      {t(`${base}.loadFailed`)}
    </Alert>
  );
}

function Loading() {
  const { t } = useTranslation(['common']);
  return <Box sx={{ display: 'flex', py: 1.5 }}><CircularProgress size={20} aria-label={t('common:selects.loadingEllipsis')} /></Box>;
}

/**
 * The half-interface filter of the list by its name, cleared by its delete button. Without the name of the line the
 * person came from (a reload, a copied address), the name is read again; an id the server refuses or does not know
 * is reported through `onRefused`.
 */
export function HalfInterfaceFilterChip({ id, name, onClear, onRefused }: { id: string; name?: string; onClear: () => void; onRefused: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const none = id === WITHOUT_HALF_INTERFACE;
  const query = useInterfaceQuery({
    queryKey: ['interface-shared-leg-name', id],
    enabled: !none && !name,
    staleTime: 0,
    queryFn: async ({ signal }) => (await api.get<{ name: string }>(`/interface-shared-legs/${encodeURIComponent(id)}`, { signal })).data,
  });
  const found = query.data?.name;
  // Unknown or malformed: refused. Any other failure keeps the filter, its name unread.
  const refused = !none && !name && query.isError && [400, 404].includes(statusOf(query.error) ?? 0);
  const onRefusedRef = React.useRef(onRefused);
  onRefusedRef.current = onRefused;
  React.useEffect(() => { if (refused) onRefusedRef.current(); }, [refused]);
  const label = name ?? found ?? (query.isPending || query.isLoading ? t('common:selects.loadingEllipsis') : t(`${base}.filterUnread`));
  return <Chip size="small" variant="outlined" label={none ? t(`${base}.without`) : t(`${base}.filter`, { name: label })} onDelete={onClear} />;
}

type MemberProps = {
  id: string;
  name: string;
  params: Record<string, string>;
  sort: string;
  interfaceHref: (reference: string, sharedLegId: string) => string;
  lifecycleLabel: (code: string) => string;
  onSeeInList: (id: string, name: string) => void;
  onContextLost: () => void;
};

/** Reports saved filters of the address the server no longer has, once per failed read. */
function useContextLost(error: unknown, onContextLost: () => void) {
  const report = React.useRef(onContextLost);
  report.current = onContextLost;
  React.useEffect(() => { if (isListContextNotFound(error)) report.current(); }, [error]);
}

/** The interfaces of one group, read as the list filtered on it, the first ones only. */
function GroupInterfaces({ id, name, params, sort, interfaceHref, lifecycleLabel, onSeeInList, onContextLost }: MemberProps) {
  const { t } = useTranslation(['it', 'common']);
  const query = useInterfaceQuery({
    queryKey: ['interface-half-interface-members', id, params, sort],
    queryFn: async ({ signal }) => (await getWithListContext<{ items: GroupInterface[]; total: number }>(
      '/interfaces', { ...params, shared_leg_id: id, sort, page: 1, limit: GROUP_INTERFACE_LIMIT }, { signal },
    )).data,
  });
  useContextLost(query.error, onContextLost);
  let body: React.ReactNode;
  if (query.isError) body = <Failure error={query.error} onRetry={() => { void query.refetch(); }} />;
  else if (!query.data) body = <Loading />;
  else if (!query.data.items.length) body = <Typography sx={muted}>{t(`${base}.noInterface`)}</Typography>;
  else {
    body = (
      <Table size="small" sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>{t(`${legs}.interface`)}</TableCell>
            <TableCell sx={{ width: 200 }}>{t('pages.interfaces.columns.sourceApp')}</TableCell>
            <TableCell sx={{ width: 200 }}>{t('pages.interfaces.columns.targetApp')}</TableCell>
            <TableCell sx={{ width: 140 }}>{t('common.lifecycle')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {query.data.items.map((row) => (
            <TableRow key={row.id}>
              <TableCell><InterfaceLink item={row} href={(reference) => interfaceHref(reference, id)} /></TableCell>
              <TableCell>{row.source_application_name || '—'}</TableCell>
              <TableCell>{row.target_application_name || '—'}</TableCell>
              <TableCell>{row.lifecycle ? lifecycleLabel(row.lifecycle) : '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }
  const total = query.data?.total ?? 0;
  return (
    <Stack spacing={1} sx={{ py: 1, pl: 5 }}>
      {body}
      {query.data && total > query.data.items.length && (
        <Link component="button" type="button" underline="hover" sx={{ alignSelf: 'flex-start', fontSize: 13 }} onClick={() => onSeeInList(id, name)}>
          {t(`${base}.seeInList`, { count: total })}
        </Link>
      )}
    </Stack>
  );
}

type Props = Omit<MemberProps, 'id' | 'name' | 'params'> & {
  listQuery: Record<string, string>;
  selection: InstanceSelection;
  onSelection: (next: InstanceSelection) => void;
  onClearListQuery: () => void;
  onReset: () => void;
  emptyState: React.ReactNode;
};

/**
 * The interface list by half-interface: one line per half-interface the interfaces kept use (by name, as the server
 * sorts them), each unfolding into its interfaces, then the interfaces without any. The search, the column filters
 * and the instance selection of the list apply; only the selection is edited here.
 */
export default function HalfInterfaceGroupsView({ listQuery, selection, onSelection, onClearListQuery, onReset, emptyState, ...member }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const [open, setOpen] = React.useState<string | null>(null);
  const detailsId = React.useId();
  const params = React.useMemo(() => ({ view: 'usages', ...listQuery, ...selection }), [listQuery, selection]);
  const groups = useInfiniteQuery({
    queryKey: ['interface-half-interface-groups', params],
    meta: interfaceAccessMeta, refetchOnMount: 'always', staleTime: 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => (await getWithListContext<HalfInterfaceGroups>(
      '/interfaces/half-interfaces', { ...params, limit: GROUP_PAGE_SIZE, offset: pageParam }, { signal },
    )).data,
    getNextPageParam: (last) => {
      const next = last.offset + last.items.length;
      return last.items.length && next < last.total ? next : undefined;
    },
  });
  // A refusal on any page also hides previously downloaded names and counts.
  const loading = groups.isPending || groups.isPaused || (groups.isFetching && !groups.isFetchingNextPage);
  const pages = loading || groups.isError ? undefined : groups.data?.pages;
  const first = pages?.[0];
  const items = pages?.flatMap((page) => page.items) ?? [];
  const without = first?.without_half_interface_count ?? 0;
  const applied = Object.keys(listQuery).length > 0;
  useContextLost(groups.error, member.onContextLost);

  const line = (id: string, name: string, cells: React.ReactNode[], count: number) => {
    const expanded = open === id;
    const toggle = () => setOpen(expanded ? null : id);
    return (
      <React.Fragment key={id}>
        <TableRow className="group-line" onClick={toggle}>
          <TableCell sx={{ px: 0.5 }}>
            <IconButton size="small" aria-expanded={expanded} aria-controls={expanded ? `${detailsId}-${id}` : undefined}
              aria-label={t(`${base}.details`, { name })} onClick={(event) => { event.stopPropagation(); toggle(); }}>
              <ExpandMoreIcon sx={{ fontSize: 18, transform: expanded ? 'none' : 'rotate(-90deg)', transition: 'transform 150ms' }} />
            </IconButton>
          </TableCell>
          <TableCell>{name}</TableCell>
          {cells.map((cell, index) => <TableCell key={index}>{cell}</TableCell>)}
          <TableCell align="right">{count}</TableCell>
        </TableRow>
        {expanded && (
          <TableRow id={`${detailsId}-${id}`}>
            <TableCell colSpan={6} sx={{ p: 0 }}><GroupInterfaces {...member} id={id} name={name} params={params} /></TableCell>
          </TableRow>
        )}
      </React.Fragment>
    );
  };

  let body: React.ReactNode;
  if (loading) body = <Loading />;
  else if (!pages) body = <Failure error={groups.error} onRetry={() => { void groups.refetch(); }} onReset={onReset} />;
  else if (!items.length && !without) {
    body = applied || instanceSelectionCount(selection) ? <Typography sx={muted}>{t(`${base}.noMatch`)}</Typography> : emptyState;
  } else {
    body = (
      <Table size="small" sx={(theme) => ({ ...tableSx(theme), '& tbody tr.group-line': { cursor: 'pointer' }, '& tbody tr.group-line:hover': { bgcolor: theme.palette.kanap.bg.hover } })}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 36 }} />
            <TableCell>{t(`${legs}.columns.name`)}</TableCell>
            <TableCell sx={{ width: 130 }}>{t(`${legs}.columns.kind`)}</TableCell>
            <TableCell sx={{ width: 200 }}>{t(`${legs}.columns.application`)}</TableCell>
            <TableCell sx={{ width: 200 }}>{t('workspace.interface.flow.middleware')}</TableCell>
            <TableCell align="right" sx={{ width: 100 }}>{t(`${legs}.columns.interfaces`)}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((group) => line(group.id, group.name, [
            legTypeLabel(t, group.leg_type), group.business_application?.name || '—', group.middleware_application?.name || '—',
          ], group.interface_count))}
          {without > 0 && !groups.hasNextPage && line(WITHOUT_HALF_INTERFACE, t(`${base}.without`), ['', '', ''], without)}
        </TableBody>
      </Table>
    );
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} alignItems="center">
        <InstanceSelectionButton value={selection} onChange={onSelection} />
        {applied && (
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${base}.applied`)}</Typography>
            <Button variant="action" onClick={onClearListQuery}>{t('common:buttons.clear')}</Button>
          </Stack>
        )}
        <Box sx={{ flex: 1 }} />
        {first && <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${base}.count`, { count: first.interface_count })}</Typography>}
      </Stack>
      {body}
      {pages && groups.hasNextPage && (
        <Button variant="action" sx={{ alignSelf: 'flex-start' }} disabled={groups.isFetchingNextPage} onClick={() => { void groups.fetchNextPage(); }}>
          {t('common:buttons.loadMore')}
        </Button>
      )}
    </Stack>
  );
}
