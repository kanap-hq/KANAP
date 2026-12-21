import React from 'react';
import {
  Alert, Box, Button, CircularProgress, IconButton, MenuItem, Select, Stack, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useQueryClient } from '@tanstack/react-query';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import api from '../../../../api';
import { useAuth } from '../../../../auth/AuthContext';
import ExportFormatButton from '../../../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../../../components/csv/exportFormat';
import { downloadServerExport } from '../../../../components/csv/serverExport';
import { useNotify } from '../../../../components/notify/NotifyProvider';
import SharedLegDialog from '../interface-sharing/SharedLegDialog';
import InstanceSelectionButton from '../interface-selection/InstanceSelectionButton';
import {
  INSTANCE_SELECTION_PARAMS, instanceSelectionCount, interfaceExportWarningKeys, readInstanceSelection, writeInstanceSelection,
  type InstanceSelection,
} from '../interface-selection/instanceSelection';
import { LEG_INVENTORY_KEY, useConfigurationDeletion } from './ConfigurationDeletion';
import LegInventoryDetails, { InterfaceLink } from './LegInventoryDetails';
import { exportRefusalKey } from './exportRefusal';
import type { LegInventoryPage, LegLine } from './types';

const base = 'workspace.application.legs';
export const LEG_PAGE_SIZE = 50;
/**
 * The tab's state in the page address, apart from the list context the page carries (`q`, `sort`, `filters`). It stays
 * on the tab of its application: the page leaves it out of every other address it builds (`withoutLegParams`).
 */
export const LEG_PARAMS = { q: 'legs_q', side: 'legs_side', page: 'legs_page' } as const;
/** The tab's instance selection, under the server's names after this prefix. */
const SELECTION_PREFIX = 'legs_';

/** The address parameters without the state of the Legs tab. */
export function withoutLegParams(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const name of Object.values(LEG_PARAMS)) next.delete(name);
  for (const name of INSTANCE_SELECTION_PARAMS) next.delete(`${SELECTION_PREFIX}${name}`);
  return next;
}
const SIDES = ['source', 'target'] as const;

const lineKey = (line: LegLine) => `${line.kind}:${line.shared_leg_id ?? line.interface_leg_id}`;
/** A half-interface's name: it opens its card. */
const nameSx = {
  p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer',
  '&:hover': { textDecoration: 'underline' },
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2, borderRadius: '2px' },
} as const;
const statusOf = (error: unknown) => (error as { response?: { status?: number } } | null)?.response?.status;

/**
 * The "Legs" tab of a middleware application: one line per half-interface of the middleware or private leg running
 * through it, read a page at a time on the server with its filters (search, direction), each line unfolding on the
 * data already read. A half-interface's name opens its card, where an administrator deletes it once unused; an
 * administrator deletes an unused shared configuration from its line. The state lives in the page address. The register export writes the whole interfaces of the
 * middleware, a file that imports again as is.
 */
export default function LegInventoryTab({ applicationId, interfaceHref }: {
  applicationId: string;
  interfaceHref: (id: string) => string;
}) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get(LEG_PARAMS.q) ?? '';
  const side = searchParams.get(LEG_PARAMS.side) ?? '';
  const rawPage = Number(searchParams.get(LEG_PARAMS.page));
  const page = Number.isSafeInteger(rawPage) && rawPage > 1 ? rawPage : 1;
  const offset = (page - 1) * LEG_PAGE_SIZE;
  const selection = readInstanceSelection(searchParams, SELECTION_PREFIX);
  const notify = useNotify();
  const [draft, setDraft] = React.useState(q);
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const [exportError, setExportError] = React.useState<string | null>(null);
  const detailsId = React.useId();
  const queryClient = useQueryClient();
  const canDelete = useAuth().hasLevel('applications', 'admin');
  const [definitionId, setDefinitionId] = React.useState<string | null>(null);
  const deletion = useConfigurationDeletion();

  const update = React.useCallback((changes: Partial<Record<keyof typeof LEG_PARAMS, string>>) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        const name = LEG_PARAMS[key as keyof typeof LEG_PARAMS];
        if (value) next.set(name, value); else next.delete(name);
      }
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const select = React.useCallback((next: InstanceSelection) => {
    setSearchParams((previous) => {
      const params = writeInstanceSelection(previous, next, SELECTION_PREFIX);
      params.delete(LEG_PARAMS.page);
      return params;
    }, { replace: true });
  }, [setSearchParams]);

  // The search is written to the address once typing pauses; a change of the address (filters cleared) shows in the field.
  React.useEffect(() => { setDraft((current) => (current === q ? current : q)); }, [q]);
  React.useEffect(() => {
    if (draft === q) return undefined;
    const timer = window.setTimeout(() => update({ q: draft, page: '' }), 300);
    return () => window.clearTimeout(timer);
  }, [draft, q, update]);

  const query = useInterfaceQuery({
    queryKey: [LEG_INVENTORY_KEY, applicationId, q.trim(), side, offset, selection],
    queryFn: async ({ signal }) => (await api.get<LegInventoryPage>('/interface-shared-legs/inventory', {
      signal,
      params: {
        middleware_application_id: applicationId, limit: LEG_PAGE_SIZE, offset,
        ...(q.trim() ? { q: q.trim() } : {}), ...(side ? { side } : {}), ...selection,
      },
    })).data,
  });

  const exportRegister = async (format: ExportFormat) => {
    setExportError(null);
    try {
      const result = await downloadServerExport({
        url: '/interface-files/export', format, language: i18n.resolvedLanguage,
        params: { middleware_application_id: applicationId, ...selection, file_version: 'auto' }, fileBase: 'interfaces',
      });
      const keys = interfaceExportWarningKeys(result?.warnings ?? []);
      if (keys.length) notify({ message: keys.map((key) => t(key)).join(' '), tone: 'info' });
    } catch (error) {
      setExportError(await exportRefusalKey(error));
    }
  };

  const status = statusOf(query.error);
  // A page beyond the last (a shorter list since, an address written by hand): the last page, or the first when none.
  const beyond = !!query.data && !query.data.items.length && offset > 0;
  const lastPage = Math.max(1, Math.ceil((query.data?.total ?? 0) / LEG_PAGE_SIZE));
  React.useEffect(() => {
    if (beyond) update({ page: lastPage > 1 ? String(lastPage) : '' });
  }, [beyond, lastPage, update]);
  const filtered = !!q.trim() || !!side || instanceSelectionCount(selection) > 0;
  const muted = { fontSize: 13, color: 'kanap.text.tertiary' } as const;
  const toggle = (key: string) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  if (status === 403) return <Typography sx={muted}>{t(`${base}.withheld`)}</Typography>;

  const data = query.data;
  const total = data?.total ?? 0;
  let body: React.ReactNode;
  if (query.isPending || query.isLoading || beyond) {
    body = <Box sx={{ display: 'flex', py: 2 }}><CircularProgress size={20} aria-label={t('common:selects.loadingEllipsis')} /></Box>;
  } else if (status === 400) {
    body = (
      <Alert severity="warning" action={(
        <Button color="inherit" size="small" onClick={() => { setDraft(''); setSearchParams((previous) => withoutLegParams(previous), { replace: true }); }}>
          {t('common:buttons.resetFilters')}
        </Button>
      )}>
        {t(`${base}.invalid`)}
      </Alert>
    );
  } else if (status === 404) {
    body = <Typography sx={muted}>{t(`${base}.gone`)}</Typography>;
  } else if (query.isError || !data) {
    body = (
      <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => { void query.refetch(); }}>{t('common:buttons.retry')}</Button>}>
        {t(`${base}.loadFailed`)}
      </Alert>
    );
  } else if (!data.items.length) {
    body = <Typography sx={muted}>{t(filtered ? `${base}.noMatch` : `${base}.empty`)}</Typography>;
  } else {
    body = (
      <Table
        size="small"
        sx={(theme) => ({
          '& th': { fontSize: 11, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}`, py: '5px' },
          '& td': { fontSize: 13, color: theme.palette.kanap.text.primary, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`, py: '6px' },
          '& tbody tr.leg-line': { cursor: 'pointer' },
          '& tbody tr.leg-line:hover': { bgcolor: theme.palette.kanap.bg.hover },
        })}
      >
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 36 }} />
            <TableCell>{t(`${base}.columns.name`)}</TableCell>
            <TableCell sx={{ width: 130 }}>{t(`${base}.columns.kind`)}</TableCell>
            <TableCell sx={{ width: 170 }}>{t(`${base}.side.label`)}</TableCell>
            <TableCell sx={{ width: 200 }}>{t(`${base}.columns.application`)}</TableCell>
            <TableCell align="right" sx={{ width: 90 }}>{t(`${base}.columns.interfaces`)}</TableCell>
            <TableCell align="right" sx={{ width: 90 }}>{t(`${base}.columns.instances`)}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {data.items.map((line) => {
            const key = lineKey(line);
            const expanded = open.has(key);
            const name = line.kind === 'definition' ? line.shared_leg_name ?? '' : line.interface?.name ?? '';
            return (
              <React.Fragment key={key}>
                <TableRow className="leg-line" onClick={() => toggle(key)}>
                  <TableCell sx={{ px: 0.5 }}>
                    <IconButton size="small" aria-expanded={expanded} aria-controls={expanded ? `${detailsId}-${key}` : undefined}
                      aria-label={t(`${base}.details`, { name })}
                      onClick={(event) => { event.stopPropagation(); toggle(key); }}>
                      <ExpandMoreIcon sx={{ fontSize: 18, transform: expanded ? 'none' : 'rotate(-90deg)', transition: 'transform 150ms' }} />
                    </IconButton>
                  </TableCell>
                  <TableCell>
                    {line.kind === 'private_leg' && line.interface ? <InterfaceLink item={line.interface} href={interfaceHref} />
                      : line.shared_leg_id ? (
                        <Box component="button" type="button" sx={nameSx}
                          onClick={(event: React.MouseEvent) => { event.stopPropagation(); setDefinitionId(line.shared_leg_id); }}>
                          {name}
                        </Box>
                      ) : name}
                  </TableCell>
                  <TableCell>{t(`${base}.kind.${line.kind === 'definition' ? 'definition' : 'private'}`)}</TableCell>
                  <TableCell>{t(`${base}.side.${line.side}`)}</TableCell>
                  <TableCell>{line.business_application?.name || '—'}</TableCell>
                  <TableCell align="right">{line.interface_count}</TableCell>
                  <TableCell align="right">{line.interface_instance_count}</TableCell>
                </TableRow>
                {expanded && (
                  <TableRow id={`${detailsId}-${key}`}>
                    <TableCell colSpan={7} sx={{ p: 0 }}>
                      <LegInventoryDetails line={line} interfaceHref={interfaceHref} onDelete={canDelete ? deletion.start : undefined} />
                    </TableCell>
                  </TableRow>
                )}
              </React.Fragment>
            );
          })}
        </TableBody>
      </Table>
    );
  }

  const pages = Math.max(1, Math.ceil(total / LEG_PAGE_SIZE));
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} alignItems="center">
        <TextField variant="standard" size="small" value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder={t('common:filters.search')} inputProps={{ 'aria-label': t(`${base}.search`) }} sx={{ width: 260 }} />
        <Select variant="standard" size="small" displayEmpty value={SIDES.includes(side as typeof SIDES[number]) ? side : ''}
          onChange={(event) => update({ side: String(event.target.value), page: '' })}
          inputProps={{ 'aria-label': t(`${base}.side.label`) }} sx={{ width: 200 }}>
          <MenuItem value="">{t(`${base}.side.all`)}</MenuItem>
          {SIDES.map((value) => <MenuItem key={value} value={value}>{t(`${base}.side.${value}`)}</MenuItem>)}
        </Select>
        <InstanceSelectionButton value={selection} onChange={select} />
        <Box sx={{ flex: 1 }} />
        {data && <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${base}.count`, { count: total })}</Typography>}
        {status !== 404 && <ExportFormatButton label={t(`${base}.export`)} tooltip={t(`${base}.exportHint`)} onExport={exportRegister} />}
      </Stack>
      {exportError && <Alert severity="error" onClose={() => setExportError(null)}>{t(`${base}.${exportError}`)}</Alert>}
      {body}
      {data && (total > LEG_PAGE_SIZE || page > 1) && (
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end">
          {data.items.length > 0 && (
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {t(`${base}.range`, { from: offset + 1, to: offset + data.items.length, total })}
            </Typography>
          )}
          <IconButton size="small" disabled={page <= 1} aria-label={t(`${base}.previousPage`)}
            onClick={() => update({ page: page > 2 ? String(page - 1) : '' })}>
            <ChevronLeftIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" disabled={page >= pages || !data.items.length} aria-label={t(`${base}.nextPage`)}
            onClick={() => update({ page: String(page + 1) })}>
            <ChevronRightIcon fontSize="small" />
          </IconButton>
        </Stack>
      )}
      {definitionId && (
        <SharedLegDialog id={definitionId} onClose={() => setDefinitionId(null)}
          onDeleted={() => { void queryClient.invalidateQueries({ queryKey: [LEG_INVENTORY_KEY] }); }} />
      )}
      {deletion.dialog}
    </Stack>
  );
}
