import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Drawer, IconButton, MenuItem, Stack, Tab, Tabs, TextField, Tooltip, Typography, useTheme } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AddLinkIcon from '@mui/icons-material/AddLink';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ICellRendererParams } from 'ag-grid-community';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../components/csv/exportFormat';
import { downloadServerExport } from '../../components/csv/serverExport';
import { StatusDot } from '../../components/design';
import PageHeader from '../../components/PageHeader';
import { reportFilterMenuProps } from '../../components/reports/ReportLayout';
import ServerDataGrid, { DATE_COLUMN_FILTER, type EnhancedColDef, type ListRequest } from '../../components/ServerDataGrid';
import RelationAddPicker, { type RelationOption } from '../../components/workspace/RelationAddPicker';
import { RelationRef } from '../../components/workspace/RelationsTable';
import TextTooltip from '../../components/workspace/TextTooltip';
import { fetchClassificationDefaults } from '../../hooks/useClassificationDefaults';
import type { TaskTypeRecord } from '../../hooks/useLocalizedTaskTypes';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate } from '../../lib/dateFormat';
import { parseListFilters } from '../../lib/listContext';
import { drawerMenuItemSx, inlineControlSx, viewTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import { getDotColor, PROJECT_STATUS_COLORS, REQUEST_STATUS_COLORS, TASK_STATUS_COLORS } from '../../utils/statusColors';
import { type SupportState, supportStateColor } from '../../utils/supportState';
import ForbiddenPage from '../ForbiddenPage';
import DeadlineRecordDialog, { type DeadlineLinks } from './components/DeadlineRecordDialog';
import {
  DetailBlock, RecordLink, detailCloseButtonSx, detailDrawerBodySx, detailDrawerHeaderSx, detailDrawerPaperSx, detailDrawerShellSx, listSx, quietSx,
} from './vulnerabilities/detailParts';

const HORIZONS = [6, 12, 24, 36] as const;

/**
 * The horizon in the address. `horizon` (what the page writes) wins when it is one of
 * {@link HORIZONS}. Otherwise `horizon_months` (the API's name) is used the same way.
 * Anything else is 12.
 */
function horizonFromSearch(params: URLSearchParams): number {
  const known = (key: string): number | null => {
    const value = Number(params.get(key));
    return (HORIZONS as readonly number[]).includes(value) ? value : null;
  };
  return known('horizon') ?? known('horizon_months') ?? 12;
}

const DEADLINE_TYPES = ['technology', 'operating_system', 'application', 'hardware'] as const;
type DeadlineType = (typeof DEADLINE_TYPES)[number];
const DEADLINE_STATES = ['out_of_support', 'extended_support', 'upcoming'] as const;

const ACTION_TYPES = ['task', 'request', 'project'] as const;
type ActionType = (typeof ACTION_TYPES)[number];
/** What deals with a deadline: its states, and, in the filter alone, the servers left out. */
const ACTION_STATES = ['none', 'requested', 'late', 'planned', 'hidden'] as const;
const HANDLING_FILTER = [...ACTION_STATES, 'uncovered'] as const;

const GAP_KINDS_OF_APPLICATIONS: readonly string[] = ['application_without_server', 'sso_application_without_identity'];
const GAP_KINDS = [
  'application_without_server', 'vm_without_host', 'technology_not_installed', 'technology_without_hosting_type',
  'database_server_without_dbms', 'sso_application_without_identity', 'link_without_version', 'version_without_end_date',
] as const;

/**
 * The address the page writes for this one, or null when it is already so: the choices of before the list
 * (`?type=hardware,application`, `?handling=none,late`, `?horizon_months=24`) as column filters, and of the filters
 * only what this person can choose. The server ignores the rest: a filter shown must be one the list follows.
 */
function listAddress(params: URLSearchParams, columns: EnhancedColDef<any>[]): string | null {
  const next = new URLSearchParams(params);
  const asked: Record<string, any> = { ...parseListFilters(params.get('filters')) };
  for (const [key, column] of [['type', 'subject_type'], ['handling', 'action_state']]) {
    const values = (params.get(key) ?? '').split(',').map((part) => part.trim());
    if (params.has(key) && params.get('view') !== 'gaps') asked[column] = { filterType: 'set', values };
    next.delete(key);
  }
  next.delete('horizon_months');
  const filters = Object.entries(asked).flatMap(([id, model]) => {
    const column = columns.find(({ colId, field }) => (colId ?? field) === id);
    const choices: readonly string[] | undefined = column?.filterParams?.choices;
    if (!column || !choices || !Array.isArray(model?.values)) return column ? [[id, model]] : [];
    const values = model.values.filter((value: string) => choices.includes(value));
    if (values.length === model.values.length) return [[id, model]];
    return values.length > 0 ? [[id, { ...model, values }]] : [];
  });
  const known = ['type', 'handling', 'horizon_months'].every((key) => !params.has(key));
  if (known && JSON.stringify(filters) === JSON.stringify(Object.entries(asked))) return null;
  if (filters.length > 0) next.set('filters', JSON.stringify(Object.fromEntries(filters))); else next.delete('filters');
  next.delete('horizon');
  if (horizonFromSearch(params) !== 12) next.set('horizon', String(horizonFromSearch(params)));
  return `?${next}`;
}

type ServerRef = { id: string; name: string; reference: string | null };
type ApplicationRef = { id: string; name: string; reference: string | null };
export type ActionRef = {
  type: ActionType;
  id: string;
  name: string;
  reference: string;
  status: string;
  /** Planned end of a project, target delivery date of a request, due date of a task. */
  end: string | null;
  /** The request or the task attached to the deadline, when this one came out of it. No id: the person may not read it. */
  source?: { type: ActionType; id: string | null; reference: string | null } | null;
  /** How many of the row's servers it is linked to; null for an application or a piece of hardware. */
  server_count: number | null;
};
export type DeadlineRow = {
  key: string;
  type: DeadlineType;
  item_id: string | null;
  item_name: string;
  item_reference: string | null;
  version: string | null;
  milestone: 'end_of_life' | 'support_contract' | null;
  date: string;
  standard_support_end: string | null;
  extended_support_end: string | null;
  state: (typeof DEADLINE_STATES)[number];
  server_count: number;
  servers: ServerRef[];
  application_count: number | null;
  applications: ApplicationRef[] | null;
  /** The open projects, requests and tasks that deal with the deadline; null for a reader of none of them, which is not "nothing planned". */
  actions: ActionRef[] | null;
  /** How many more deal with it, which the person may not read. */
  hidden_actions: number | null;
  /** The other open projects and requests linked to the item or its servers: they do not count. */
  other_actions: Array<Omit<ActionRef, 'source'>> | null;
  action_state: (typeof ACTION_STATES)[number] | null;
  /** The servers of a version that nothing attached is linked to; null for an application or a piece of hardware, or when it cannot be known. */
  uncovered_servers: ServerRef[] | null;
};

/** The servers left out of what is planned: with nothing planned, the row says so already. */
const leftOut = (row: DeadlineRow) => (row.action_state === 'none' ? [] : row.uncovered_servers ?? []);

/** The date a deadline is shown at: in extended support, the standard end that passed. */
const shownEnd = (row: DeadlineRow) => (row.state === 'extended_support' ? row.standard_support_end ?? row.date : row.date);

export type GapRow = {
  key: string;
  gap: string;
  subject_type: 'application' | 'asset' | 'technology';
  subject_id: string;
  subject_name: string;
  subject_reference: string | null;
  related_type: 'asset' | 'application' | null;
  related_id: string | null;
  related_name: string | null;
  related_reference: string | null;
  version: string | null;
};

const ENDPOINT = '/technologies/reports/end-of-support';
const OPEN_ROW = ['technologies', 'end-of-support', 'open-row'];

/** Report types that share a record page: an operating system is a technology, hardware is an asset. */
const RECORD_ITEM = {
  technology: 'technology',
  operating_system: 'technology',
  application: 'application',
  asset: 'asset',
  hardware: 'asset',
} as const;

/** The page of a record. The business reference when the record has one, the id otherwise. */
function recordPath(type: string, id: string | null, reference?: string | null): string | null {
  const itemType = RECORD_ITEM[type as keyof typeof RECORD_ITEM];
  const key = reference || id;
  return itemType && key ? buildItemPath(itemType, key) : null;
}

/** The report's states in the shared table of support states (`utils/supportState.ts`). */
const SUPPORT_STATE_OF: Record<DeadlineRow['state'], SupportState> = {
  out_of_support: 'ended',
  extended_support: 'extended',
  upcoming: 'ending_soon',
};

/** A business reference and a name in one line. */
const named = (reference: string | null, name: string | null) => <>{reference && <RelationRef>{reference}</RelationRef>}{reference && name && ' '}{name}</>;

/** The state of a deadline. The extended support says until when it runs, on hover in the list, in full in the panel: the date shown is the standard end. */
function StateMark({ row, inFull = false }: { row: DeadlineRow; inFull?: boolean }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const theme = useTheme();
  const until = row.state === 'extended_support' && row.extended_support_end
    ? t('pages.endOfSupport.extendedUntil', { date: formatShortDate(row.extended_support_end, locale) }) : null;
  const mark = <Mark color={supportStateColor(SUPPORT_STATE_OF[row.state], theme)}>{t(`pages.endOfSupport.states.${row.state}`)}</Mark>;
  return inFull ? <>{mark}{' '}{until}</> : <TextTooltip title={until}>{mark}</TextTooltip>;
}

const STATUS_COLORS: Record<ActionType, Record<string, string>> = { project: PROJECT_STATUS_COLORS, request: REQUEST_STATUS_COLORS, task: TASK_STATUS_COLORS };

/** The end of a project, a request or a task, in words. */
function useEndText() {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const keys = { project: ['plannedEnd', 'noPlannedEnd'], request: ['target', 'noTarget'], task: ['due', 'noDue'] } as const;
  return ({ type, end }: Pick<ActionRef, 'type' | 'end'>) => (end
    ? t(`pages.endOfSupport.detail.${keys[type][0]}`, { date: formatShortDate(end, locale) })
    : t(`pages.endOfSupport.detail.${keys[type][1]}`));
}

/** What is attached to the deadline for this line: itself, or the request or the task it came out of. */
const attachedOf = ({ type, id, reference, source }: ActionRef) => source ?? { type, id, reference };

/** The option ids of what is attached to a row, for its picker. */
const attachedIds = (row: DeadlineRow) => new Set((row.actions ?? []).map((action) => { const { type, id } = attachedOf(action); return `${type}:${id}`; }));

/** What the page may do with what deals with a row: null when the person cannot edit its item. */
type RowActions = {
  pick: (anchor: HTMLElement) => void;
  attach: (action: { type: ActionType; id: string }) => void;
  detach: (action: { type: ActionType; id: string }) => void;
  /** Links servers and applications of the row to what is attached. */
  link: (action: ActionRef) => void;
  busy: boolean;
} | null;

function Mark({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color }}>
      <StatusDot color={color} />
      {children}
    </Box>
  );
}

/** What the page may do with each row, for the cells of the grid. */
const RowActionsContext = createContext<(row: DeadlineRow) => RowActions>(() => null);

function AttachButton({ rowActions }: { rowActions: NonNullable<RowActions> }) {
  const { t } = useTranslation('it');
  return (
    <Tooltip title={t('pages.endOfSupport.actions.attach')}>
      {/* A disabled button fires no events: the wrapper keeps the tooltip, and the click from opening the row. */}
      <span data-row-action="">
        <IconButton
          size="small"
          aria-label={t('pages.endOfSupport.actions.attach')}
          disabled={rowActions.busy}
          onClick={(event) => rowActions.pick(event.currentTarget)}
          sx={{ p: '2px', color: 'kanap.text.tertiary', '&:hover': { color: 'primary.main' } }}
        >
          <AddIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** What the state of a deadline adds to what deals with it: a request still to be converted, an end too late, servers left out, what the person may not read. */
function ActionMarks({ row }: { row: DeadlineRow }) {
  const { t } = useTranslation('it');
  const theme = useTheme();
  const warning = supportStateColor('ending_soon', theme);
  const uncovered = leftOut(row).length;
  return (
    <>
      {row.action_state === 'none' && <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.actionStates.none')}</Box>}
      {(row.action_state === 'late' || row.action_state === 'requested') && (
        <Mark color={row.action_state === 'late' ? warning : getDotColor('info', theme.palette.mode)}>{t(`pages.endOfSupport.actionStates.${row.action_state}`)}</Mark>
      )}
      {uncovered > 0 && <Mark color={warning}>{t('pages.endOfSupport.uncoveredCount', { count: uncovered })}</Mark>}
      {!!row.hidden_actions && <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.hiddenCount', { count: row.hidden_actions })}</Box>}
    </>
  );
}

/**
 * What deals with a deadline: the one record (its reference alone before the marks of its state), or how
 * many of each kind. The panel lists them. The "+" attaches one more.
 */
function HandlingCell({ data }: ICellRendererParams<DeadlineRow>) {
  const row = data!;
  const { t } = useTranslation('it');
  const endText = useEndText();
  const rowActions = useContext(RowActionsContext)(row);
  const actions = row.actions ?? [];
  const uncovered = leftOut(row).length;
  const marked = row.action_state === 'late' || row.action_state === 'requested' || uncovered > 0 || !!row.hidden_actions;
  const counts = ACTION_TYPES.flatMap((type) => {
    const count = actions.filter((action) => action.type === type).length;
    return count > 0 ? [t(`pages.endOfSupport.actionCount.${type}`, { count })] : [];
  }).reverse();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <TextTooltip
        title={[
          ...actions.map((action) => `${action.reference} ${action.name}: ${endText(action)}`),
          ...(row.action_state === 'late' || row.action_state === 'requested' ? [t(`pages.endOfSupport.actionStates.${row.action_state}`)] : []),
          ...(uncovered > 0 ? [t('pages.endOfSupport.uncoveredCount', { count: uncovered })] : []),
        ].join('\n')}
        sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', '& > :not(:last-child)': { mr: 1 } }}
      >
        {actions.length > 0 && <span>{actions.length === 1 ? named(actions[0].reference, marked ? null : actions[0].name) : counts.join(', ')}</span>}
        <ActionMarks row={row} />
      </TextTooltip>
      {rowActions && <AttachButton rowActions={rowActions} />}
    </Box>
  );
}

function LineButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <TextTooltip asChild title={label}>
      <IconButton size="small" disabled={disabled} aria-label={label} onClick={onClick} sx={{ p: '2px', color: 'kanap.text.tertiary' }}>
        {children}
      </IconButton>
    </TextTooltip>
  );
}

/** Projects, requests and tasks of the open deadline: name and action, then status, end, servers linked and where it comes from. */
function ActionList({ actions, serverCount, control }: { actions: ActionRef[]; serverCount: number; control?: (action: ActionRef) => React.ReactNode }) {
  const { t } = useTranslation(['it', 'portfolio']);
  const { palette } = useTheme();
  const endText = useEndText();
  const origin = ({ source }: ActionRef) => {
    if (source?.reference) return t('pages.endOfSupport.detail.from', { reference: source.reference });
    if (source) return t(`pages.endOfSupport.detail.${source.type === 'task' ? 'fromTask' : 'fromRequest'}`);
    return null;
  };
  return (
    <Box component="ul" sx={{ ...listSx, gap: 1 }}>
      {actions.map((action) => (
        <Box component="li" key={action.id} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <RecordLink to={buildItemPath(action.type, action.reference)}>{named(action.reference, action.name)}</RecordLink>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, color: 'kanap.text.secondary' }}>
              <Mark color={getDotColor(STATUS_COLORS[action.type][action.status], palette.mode)}>
                {t(`portfolio:statuses.${action.type}.${action.status}`, { defaultValue: action.status })}
              </Mark>
              <span>{endText(action)}</span>
              {action.server_count != null && serverCount > 0 && <span>{t('pages.endOfSupport.detail.linkedServers', { linked: action.server_count, count: serverCount })}</span>}
              {origin(action) && <span>{origin(action)}</span>}
            </Box>
          </Box>
          {control?.(action)}
        </Box>
      ))}
    </Box>
  );
}

/**
 * What a row touches, without the item itself: an application shows its servers, a piece of
 * hardware the servers it carries and the applications they host, an operating system its servers
 * and their applications, a technology its servers and applications.
 */
function touchedBy(row: DeadlineRow): { servers: ServerRef[]; applications: ApplicationRef[] } {
  return {
    servers: row.servers.filter((server) => server.id !== row.item_id),
    applications: (row.applications ?? []).filter((app) => app.id !== row.item_id),
  };
}

/** One deadline in the side panel: what deals with it, what is only linked, the servers and the applications it touches. */
function DeadlineDetail({ row, rowActions, error, onClose }: { row: DeadlineRow; rowActions: RowActions; error: string | null; onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const theme = useTheme();
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const { servers, applications } = touchedBy(row);
  const left = new Set(leftOut(row).map((server) => server.id));
  const own = recordPath(row.type, row.item_id, row.item_reference);
  const name = named(row.item_reference, row.item_name);
  const canLink = (action: ActionRef) => action.server_count !== null && action.server_count < row.server_count && hasLevel(FAMILIES[action.type].resource, FAMILIES[action.type].edit);
  return (
    <Box sx={detailDrawerShellSx} role="region" aria-label={row.item_name}>
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" sx={detailDrawerHeaderSx}>
        <Box sx={{ minWidth: 0, pt: '2px', fontSize: 13 }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500, lineHeight: 1.3 }}>
            {own ? <RecordLink to={own}>{name}</RecordLink> : name}{' '}{row.version ?? (row.milestone && t(`pages.endOfSupport.milestones.${row.milestone}`))}
          </Typography>
          <Box sx={{ mt: 0.5 }}>{formatShortDate(shownEnd(row), locale)}{' '}<StateMark row={row} inFull /></Box>
        </Box>
        <IconButton aria-label={t('common:buttons.close')} onClick={onClose} sx={detailCloseButtonSx}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <Box sx={{ ...detailDrawerBodySx, display: 'flex', flexDirection: 'column', gap: 3 }}>
        {error && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{error}</Typography>}
        {row.actions && (
          <DetailBlock title={t('pages.endOfSupport.detail.actions')}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, mb: 0.5, fontSize: 13 }}>
              <ActionMarks row={row} />
              {rowActions && <AttachButton rowActions={rowActions} />}
            </Box>
            <ActionList
              actions={row.actions}
              serverCount={row.server_count}
              control={rowActions ? (action) => {
                const { type, id, reference } = attachedOf(action);
                return (
                  <Box component="span" sx={{ display: 'inline-flex', gap: '4px' }}>
                    {canLink(action) && (
                      <LineButton label={t('pages.endOfSupport.dialog.linkTitle', { name: action.reference })} disabled={rowActions.busy} onClick={() => rowActions.link(action)}>
                        <AddLinkIcon sx={{ fontSize: 16 }} />
                      </LineButton>
                    )}
                    {/* Came out of a request or a task the person may not read: not theirs to detach. */}
                    {id && (
                      <LineButton label={t('pages.endOfSupport.actions.detach', { name: reference })} disabled={rowActions.busy} onClick={() => rowActions.detach({ type, id })}>
                        <CloseIcon sx={{ fontSize: 16 }} />
                      </LineButton>
                    )}
                  </Box>
                );
              } : undefined}
            />
          </DetailBlock>
        )}
        {!!row.other_actions?.length && (
          <DetailBlock title={t('pages.endOfSupport.detail.otherActions')}>
            <ActionList
              actions={row.other_actions}
              serverCount={row.server_count}
              control={rowActions ? (action) => (
                <Button
                  variant="action"
                  size="small"
                  disabled={rowActions.busy}
                  aria-label={t('pages.endOfSupport.actions.attachNamed', { name: action.reference })}
                  onClick={() => rowActions.attach(action)}
                >
                  {t('pages.endOfSupport.actions.attachThis')}
                </Button>
              ) : undefined}
            />
          </DetailBlock>
        )}
        {servers.length > 0 && (
          <DetailBlock title={t('pages.endOfSupport.detail.servers')}>
            <Box component="ul" sx={listSx}>
              {servers.map((server) => (
                <li key={server.id}>
                  <RecordLink to={recordPath('asset', server.id, server.reference)!}>{server.name}</RecordLink>{' '}
                  {left.has(server.id) && <Mark color={supportStateColor('ending_soon', theme)}>{t('pages.endOfSupport.detail.uncovered')}</Mark>}
                </li>
              ))}
            </Box>
          </DetailBlock>
        )}
        {applications.length > 0 && (
          <DetailBlock title={t('pages.endOfSupport.detail.applications')}>
            <Box component="ul" sx={listSx}>
              {applications.map((app) => (
                <li key={app.id}>
                  <RecordLink to={recordPath('application', app.id, app.reference)!}>{named(app.reference, app.name)}</RecordLink>
                </li>
              ))}
            </Box>
          </DetailBlock>
        )}
      </Box>
    </Box>
  );
}

/** How each family is searched, created and linked from the report. `dated`: the field that takes the date of the deadline; `edit`: the level its links ask for. */
const FAMILIES = {
  project: { list: '/portfolio/projects', create: '/portfolio/projects', name: 'name', dated: 'deadline', resource: 'portfolio_projects', edit: 'contributor', closed: ['done', 'cancelled'] },
  request: { list: '/portfolio/requests', create: '/portfolio/requests', name: 'name', dated: 'target_delivery_date', resource: 'portfolio_requests', edit: 'member', closed: ['rejected', 'converted'] },
  task: { list: '/tasks', create: '/tasks/standalone', name: 'title', dated: 'due_date', resource: 'tasks', edit: 'member', closed: ['done', 'cancelled'] },
} as const satisfies Record<ActionType, unknown>;

/** Offered at once for each family: few enough for the creation rows to stay in sight under them. */
const OPTIONS_PER_FAMILY = 3;
const PICKER_KEY = 'end-of-support-actions';

/** The open records of the families the person reads, less those of `excluded`, the last changed first. An option's id says its family: `task:<id>`. */
function searchOpenActions(types: readonly ActionType[], excluded: ReadonlySet<string>) {
  return async (q: string, signal?: AbortSignal): Promise<RelationOption[]> => (await Promise.all(types.map(async (type) => {
    const family = FAMILIES[type];
    const open = Object.keys(STATUS_COLORS[type]).filter((status) => !(family.closed as readonly string[]).includes(status));
    const { data } = await api.get<{ items: Array<{ id: string; item_number: number; name?: string; title?: string }> }>(family.list, {
      params: { page: 1, limit: OPTIONS_PER_FAMILY + excluded.size, sort: 'updated_at:DESC', filters: JSON.stringify({ status: { filterType: 'set', values: open } }), ...(q ? { q } : {}) }, signal,
    });
    return data.items.map((record) => ({ id: `${type}:${record.id}`, label: record[family.name] ?? '', ref: formatItemRef(type, record.item_number) }))
      .filter((option) => !excluded.has(option.id)).slice(0, OPTIONS_PER_FAMILY);
  }))).flat();
}

const pickedOption = (option: RelationOption) => {
  const [type, id] = option.id.split(':');
  return { type: type as ActionType, id };
};

/** What a new record holds beyond its name: the person's default classification, as its own page sets it. */
async function creationDefaults(type: ActionType, userId: string | null): Promise<Record<string, unknown>> {
  const classification = await fetchClassificationDefaults();
  if (type === 'project') return { ...classification, origin: 'fast_track' };
  if (type === 'request') return { ...classification };
  const { data: types } = await api.get<TaskTypeRecord[]>('/portfolio/classification/task-types');
  return { ...classification, assignee_user_id: userId, task_type_id: types.find((one) => one.code === 'task' && one.is_active)?.id ?? null };
}

type RecordIds = { type: ActionType; id: string };

/** The servers and the applications a record is linked to. */
async function linksOf({ type, id }: RecordIds): Promise<DeadlineLinks> {
  if (type === 'task') {
    const { data } = await api.get<{ asset_ids: string[] | null; application_ids: string[] | null }>(`/tasks/${id}`);
    return { serverIds: data.asset_ids ?? [], applicationIds: data.application_ids ?? [] };
  }
  const { data } = await api.get<{ assets: Array<{ id: string }> | null; applications: Array<{ id: string }> | null }>(`${FAMILIES[type].list}/${id}/relations`);
  return { serverIds: (data.assets ?? []).map(({ id: asset }) => asset), applicationIds: (data.applications ?? []).map(({ id: application }) => application) };
}

/** Links more servers and applications to a record, as its own page does: each set whole, with what it holds already. */
async function addLinks({ type, id }: RecordIds, links: DeadlineLinks, held: DeadlineLinks = { serverIds: [], applicationIds: [] }): Promise<void> {
  const sets = [
    { field: 'asset_ids', path: 'assets', added: links.serverIds, ids: [...held.serverIds, ...links.serverIds] },
    { field: 'application_ids', path: 'applications', added: links.applicationIds, ids: [...held.applicationIds, ...links.applicationIds] },
  ].filter(({ added }) => added.length > 0);
  if (type === 'task') {
    if (sets.length > 0) await api.patch(`/tasks/${id}`, Object.fromEntries(sets.map(({ field, ids }) => [field, ids])));
    return;
  }
  for (const { field, path, ids } of sets) await api.post(`${FAMILIES[type].list}/${id}/${path}/bulk-replace`, { [field]: ids });
}

/**
 * Attaching a project, a request or a task to a row, or detaching it: one of the list, or a new one
 * with the servers and the applications of the row it deals with. Each change is saved at once.
 */
function useDeadlineActions(onChanged: () => void) {
  const { t } = useTranslation(['it', 'errors']);
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Whether the write was made. A refusal goes to the page, or to `refused` (the window it was asked from). */
  const run = async (write: () => Promise<unknown>, failed: string, refused: (message: string) => void = setError): Promise<boolean> => {
    setBusy(true);
    setError(null);
    let done = true;
    try {
      await write();
    } catch (err) {
      done = false;
      refused(getApiErrorMessage(err, t, t(failed)));
    }
    // The next search leaves out what was attached and offers what was created, and the lists and records opened next show it.
    void queryClient.invalidateQueries({ refetchType: 'none' });
    onChanged();
    await queryClient.invalidateQueries({ queryKey: OPEN_ROW });
    setBusy(false);
    return done;
  };
  const address = (row: DeadlineRow) => `${ENDPOINT}/${encodeURIComponent(row.key)}/actions`;
  const post = (row: DeadlineRow, { type, id }: RecordIds) => api.post(address(row), { type, id });
  return {
    busy,
    error,
    forgetError: () => setError(null),
    attach: (row: DeadlineRow, action: RecordIds) => run(() => post(row, action), 'pages.endOfSupport.actions.attachFailed'),
    detach: (row: DeadlineRow, { type, id }: RecordIds) => run(() => api.delete(`${address(row)}/${type}/${id}`), 'pages.endOfSupport.actions.detachFailed'),
    /** Refused before the record exists, the window keeps what was typed; after, the page says what is missing. */
    create: (row: DeadlineRow, type: ActionType, record: { name: string; date: string } & DeadlineLinks, refused: (message: string) => void) => run(async () => {
      const family = FAMILIES[type];
      const { data: created } = await api.post<{ id: string }>(family.create, {
        ...(await creationDefaults(type, profile?.id ?? null)), [family.name]: record.name, ...(record.date ? { [family.dated]: record.date } : {}),
        // A task takes its links with it; a project and a request once they exist.
        ...(type === 'task' && record.serverIds.length > 0 ? { asset_ids: record.serverIds } : {}),
        ...(type === 'task' && record.applicationIds.length > 0 ? { application_ids: record.applicationIds } : {}),
      });
      // The links first: each set is written whole, and attaching adds the item's own.
      let linked = true;
      if (type !== 'task') await addLinks({ type, id: created.id }, record).catch(() => { linked = false; });
      try {
        await post(row, { type, id: created.id });
        if (!linked) setError(t('pages.endOfSupport.actions.createdNotLinked', { name: record.name }));
      } catch {
        setError(t('pages.endOfSupport.actions.createdNotAttached', { name: record.name }));
      }
    }, 'pages.endOfSupport.actions.createFailed', refused),
    /** What a record is linked to already, or null: the page says that it could not be read. */
    held: async (action: RecordIds) => {
      setError(null);
      try {
        const { serverIds, applicationIds } = await linksOf(action);
        return new Set([...serverIds, ...applicationIds]);
      } catch (err) {
        setError(getApiErrorMessage(err, t, t('pages.endOfSupport.actions.linkFailed')));
        return null;
      }
    },
    /** Read again just before: another person may have linked something meanwhile. */
    link: (action: RecordIds, links: DeadlineLinks, refused: (message: string) => void) => run(
      async () => addLinks(action, links, await linksOf(action)), 'pages.endOfSupport.actions.linkFailed', refused),
  };
}

/** A column of choices, several at once, each in the words of the cells. */
const choiceColumn = <T extends string>(options: readonly T[], label: (option: T) => string) => ({
  filter: CheckboxSetFilter,
  floatingFilterComponent: CheckboxSetFloatingFilter,
  filterParams: { choices: options, getValues: async () => options.map((value) => ({ value, label: label(value) })), searchable: false },
});
/** The choices of a reader of the applications, or those that say nothing of them: a choice that finds nothing would read as "none". */
const readChoices = <T extends string>(options: readonly T[], applicationsVisible: boolean) =>
  options.filter((option) => applicationsVisible || (option !== 'application' && !GAP_KINDS_OF_APPLICATIONS.includes(option)));
const namesOf = (records: Array<{ name: string }> | null) => (records ?? []).map(({ name }) => name).join(', ');

function useDeadlineColumns(applicationsVisible: boolean, handlingVisible: boolean): EnhancedColDef<DeadlineRow>[] {
  const { t } = useTranslation('it');
  const locale = useLocale();
  return useMemo(() => {
    const type = (option: DeadlineType) => t(`pages.endOfSupport.types.${option}`);
    const state = (option: DeadlineRow['state']) => t(`pages.endOfSupport.states.${option}`);
    const header = (key: string) => t(`pages.endOfSupport.columns.${key}`);
    const date = { ...DATE_COLUMN_FILTER, valueFormatter: ({ value }: { value?: string | null }) => (value ? formatShortDate(value, locale) : '') };
    const number = { filter: 'agNumberColumnFilter', type: 'rightAligned', width: 82 };
    const names = { sortable: false, defaultHidden: true, width: 260 };
    const lastEnd = (row?: DeadlineRow) => (row?.actions ?? []).reduce<string | null>((last, { end }) => (end && (!last || end > last) ? end : last), null);
    // The columns shown by default fit a window of 1,280 px (1,027 px of list), headers, types, states and dates whole
    // in the four languages: the item and what handles it share the rest.
    return [
      { colId: 'subject_type', field: 'type', headerName: header('type'), width: 164, ...choiceColumn(readChoices(DEADLINE_TYPES, applicationsVisible), type), cellRenderer: ({ data }: ICellRendererParams<DeadlineRow>) => type(data!.type) },
      { colId: 'subject_name', field: 'item_name', headerName: header('item'), flex: 3, minWidth: 134, required: true, cellRenderer: ({ data }: ICellRendererParams<DeadlineRow>) => named(data!.item_reference, data!.item_name) },
      {
        field: 'version', headerName: header('version'), width: 92,
        cellRenderer: ({ data }: ICellRendererParams<DeadlineRow>) => (data!.version ?? (data!.milestone && <Box component="span" sx={quietSx}>{t(`pages.endOfSupport.milestones.${data!.milestone}`)}</Box>)),
      },
      { field: 'date', headerName: header('date'), width: 160, ...date, valueGetter: ({ data }) => data && shownEnd(data) },
      { field: 'state', headerName: header('state'), width: 159, ...choiceColumn(DEADLINE_STATES, state), cellRenderer: ({ data }: ICellRendererParams<DeadlineRow>) => <StateMark row={data!} /> },
      ...(handlingVisible ? [{
        field: 'action_state' as const, headerName: header('handling'), flex: 5, minWidth: 134, cellRenderer: HandlingCell,
        ...choiceColumn(HANDLING_FILTER, (option) => t(`pages.endOfSupport.actionStates.${option}`)),
      }] : []),
      { field: 'server_count', headerName: header('servers'), ...number },
      ...(applicationsVisible ? [{ field: 'application_count' as const, headerName: header('applications'), ...number, width: 102 }] : []),
      { field: 'extended_support_end', headerName: header('extendedEnd'), width: 180, defaultHidden: true, ...date },
      { colId: 'servers', headerName: header('serverNames'), ...names, valueGetter: ({ data }) => data && namesOf(data.servers) },
      ...(applicationsVisible ? [{ colId: 'applications', headerName: header('applicationNames'), ...names, valueGetter: ({ data }: { data?: DeadlineRow }) => data && namesOf(data.applications) }] : []),
      ...(handlingVisible ? [
        { colId: 'action_end', headerName: header('latestEnd'), width: 170, defaultHidden: true, ...date, valueGetter: ({ data }: { data?: DeadlineRow }) => lastEnd(data) },
        { colId: 'uncovered_servers', headerName: t('pages.endOfSupport.actionStates.uncovered'), ...names, valueGetter: ({ data }: { data?: DeadlineRow }) => data && namesOf(data.uncovered_servers) },
      ] : []),
    ];
  }, [applicationsVisible, handlingVisible, locale, t]);
}

function useGapColumns(applicationsVisible: boolean): EnhancedColDef<GapRow>[] {
  const { t } = useTranslation('it');
  return useMemo(() => {
    const gap = (option: string) => t(`pages.endOfSupport.gaps.${option}`);
    const type = (option: string) => t(option === 'asset' ? 'workspace.application.relations.types.asset' : `pages.endOfSupport.types.${option}`);
    const header = (key: string) => t(`pages.endOfSupport.columns.${key}`);
    return [
      { field: 'gap', headerName: header('missing'), width: 380, ...choiceColumn(readChoices(GAP_KINDS, applicationsVisible), gap), cellRenderer: ({ data }: ICellRendererParams<GapRow>) => gap(data!.gap) },
      { field: 'subject_name', headerName: header('record'), flex: 4, minWidth: 250, required: true, cellRenderer: ({ data }: ICellRendererParams<GapRow>) => named(data!.subject_reference, data!.subject_name) },
      { colId: 'related', field: 'related_name', headerName: header('linkedTo'), flex: 3, minWidth: 200, cellRenderer: ({ data }: ICellRendererParams<GapRow>) => named(data!.related_reference, data!.related_name) },
      { field: 'version', headerName: header('version'), width: 140 },
      {
        field: 'subject_type', headerName: header('recordType'), width: 150, defaultHidden: true,
        ...choiceColumn(readChoices(['application', 'asset', 'technology'], applicationsVisible), type), cellRenderer: ({ data }: ICellRendererParams<GapRow>) => type(data!.subject_type),
      },
    ];
  }, [applicationsVisible, t]);
}

/** What the grid asks for, to compare a state of it with a request it sent. */
const askedKey = (sort: unknown, q: unknown, filters: Record<string, unknown> | null | undefined) =>
  JSON.stringify([sort, q || '', Object.entries(filters ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]);

/** The error line of the grid, which tells the page that the rows asked for are not on screen. */
function LoadError({ error, onShown }: { error: Error; onShown: () => void }) {
  const { t } = useTranslation(['common', 'errors']);
  useEffect(onShown, [error, onShown]);
  return <Alert severity="error">{getApiErrorMessage(error, t, t('common:messages.loadFailed'))}</Alert>;
}

const DEADLINE_SORT = { field: 'date', direction: 'ASC' } as const;
const GAP_SORT = { field: 'gap', direction: 'ASC' } as const;
const rowKey = (row: { key: string }) => row.key;
/** The controls of a cell, a disabled one included. */
const ROW_ACTION = 'button, [data-row-action]';
/** Opens a row on a click, or on Enter in one of its cells; a button of the cell keeps its own. */
const opening = <T,>(open: (row: T) => void) => ({
  onCellClicked: ({ data, event }: { data?: T; event?: Event | null }) => { if (data && !(event?.target as HTMLElement | null)?.closest?.(ROW_ACTION)) open(data); },
  onGridApiReady: (grid: any) => grid.addEventListener('cellKeyDown', ({ data, event }: { data?: T; event?: KeyboardEvent }) => {
    if (data && event?.key === 'Enter' && !(event.target as HTMLElement).closest(ROW_ACTION)) open(data);
  }),
});

/**
 * The "End of support" report: what reaches or has reached its end of support within a horizon and
 * what it touches, and the missing data that keeps it from answering, each a list filtered, sorted
 * and exported by the server.
 */
export default function EndOfSupportReportPage() {
  const { t, i18n } = useTranslation(['it', 'common']);
  const { hasLevel } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const allowed = hasLevel('infrastructure', 'reader');
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'gaps' ? 'gaps' : 'deadlines';
  const horizon = horizonFromSearch(params);
  const horizonParams = useMemo(() => ({ horizon_months: horizon }), [horizon]);
  // What the person reads, as the last answer says it: a Business Contributor reads less than their level.
  const [reads, setReads] = useState<{ applications_visible: boolean; action_types?: ActionType[] } | null>(null);
  const applicationsVisible = reads?.applications_visible ?? hasLevel('applications', 'reader');
  const actionTypes = reads?.action_types ?? ACTION_TYPES.filter((type) => hasLevel(FAMILIES[type].resource, 'reader'));
  const handlingVisible = actionTypes.length > 0;
  const columns = useDeadlineColumns(applicationsVisible, handlingVisible);
  const gapColumns = useGapColumns(applicationsVisible);

  // Its rows open records (a request approved, a server corrected) that change it: read again on the return from another tab.
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      void queryClient.invalidateQueries({ queryKey: OPEN_ROW });
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [queryClient, refresh]);

  const links = useDeadlineActions(refresh);
  const [opened, setOpened] = useState<DeadlineRow | null>(null);
  // The open row as the list gave it, read alone after a change: it may have left the filters or the page of the list.
  const { data: openRow = opened } = useQuery({
    queryKey: [...OPEN_ROW, opened?.key, horizon],
    queryFn: async () => (await api.get<{ items: DeadlineRow[] }>(ENDPOINT, { params: { ...horizonParams, key: opened!.key } })).data.items[0] ?? opened,
    enabled: !!opened,
    initialData: opened ?? undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  const [picking, setPicking] = useState<{ row: DeadlineRow; anchor: HTMLElement } | null>(null);
  // The window: a record to create, or servers and applications to link to one already attached.
  const [asked, setAsked] = useState<{ row: DeadlineRow } & ({ create: ActionType; name: string } | { link: ActionRef; held: ReadonlySet<string> }) | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const ask = (next: NonNullable<typeof asked>) => { setRefusal(null); setAsked(next); };
  const openLinks = async (row: DeadlineRow, action: ActionRef) => {
    const held = await links.held(action);
    if (held) ask({ row, link: action, held });
  };
  const actionsOf = (row: DeadlineRow): RowActions => (
    handlingVisible && hasLevel(row.type === 'application' ? 'applications' : 'infrastructure', 'member')
      ? {
        pick: (anchor) => setPicking({ row, anchor }),
        attach: (action) => void links.attach(row, action),
        detach: (action) => void links.detach(row, action),
        link: (action) => void openLinks(row, action),
        busy: links.busy,
      }
      : null
  );
  const newName = (row: DeadlineRow) => t('pages.endOfSupport.actions.newName', { name: [row.item_name, row.version].filter(Boolean).join(' ') });

  // The request the rows on screen answer: none while the grid waits for another one, or after it failed.
  // The file is built from it, so it never differs from the screen.
  const [answered, setAnswered] = useState<ListRequest['params'] | null>(null);
  const forgetAnswer = useCallback(() => setAnswered(null), []);
  const exportable = !!answered && (view === 'gaps' || answered.horizon_months === horizon);
  const gridRef = useRef<any>(null);
  const [exportFailed, setExportFailed] = useState(false);
  const exportFile = async (format: ExportFormat) => {
    if (!exportable) return;
    setExportFailed(false);
    try {
      await downloadServerExport({
        url: `${ENDPOINT}/export`,
        format,
        language: i18n.resolvedLanguage,
        params: { list: view, ...(answered as Record<string, string>), fields: gridRef.current?.getAllDisplayedColumns().map((column: any) => column.getColId()).join(',') },
        fileBase: `end-of-support-${view}`,
      });
    } catch {
      setExportFailed(true);
    }
  };

  if (!allowed) return <ForbiddenPage resource="infrastructure" level="reader" />;
  // Read again after each answer: what a Business Contributor does not read is known from the first one only.
  const current = listAddress(params, view === 'gaps' ? gapColumns : columns);
  if (current) return <Navigate to={{ search: current }} replace />;

  /** The other list has its own columns: its search, sort and filters start anew. */
  const openView = (next: typeof view) => {
    forgetAnswer();
    setParams({ ...(next === 'gaps' ? { view: next } : {}), ...(horizon === 12 ? {} : { horizon: String(horizon) }) }, { replace: true });
  };
  const list = <T,>(open: (row: T) => void) => {
    const { onCellClicked, onGridApiReady } = opening(open);
    return {
      getRowId: rowKey as any,
      onCellClicked,
      onGridApiReady: (grid: any) => { gridRef.current = grid; onGridApiReady(grid); },
      onListRequestChange: ({ params: asked }: ListRequest) => setAnswered(asked),
      onQueryStateChange: ({ sort, q, filterModel }: { sort: string; q: string; filterModel: any }) => setAnswered((last) => (
        last && askedKey(last.sort, last.q, JSON.parse(String(last.filters ?? '{}'))) === askedKey(sort, q, filterModel) ? last : null)),
      onListAnswer: (answer: Record<string, unknown>) => {
        const { applications_visible, action_types } = answer as NonNullable<typeof reads>;
        setReads((last) => ({ applications_visible, action_types: action_types ?? last?.action_types }));
      },
      renderLoadError: (error: Error) => <LoadError error={error} onShown={forgetAnswer} />,
      showFilteredColumns: true,
      filteredColumnsAfter: 'subject_name',
      refreshKey,
      showRowCount: true,
      emptyState: <Typography sx={quietSx}>{t(`pages.endOfSupport.empty.${view}`)}</Typography>,
    };
  };

  return (
    <RowActionsContext.Provider value={actionsOf}>
      <PageHeader title={t('pages.endOfSupport.title')} actions={<ExportFormatButton label={t('common:export.button')} onExport={exportFile} disabled={!exportable} />} />
      {(exportFailed || (links.error && !openRow)) && (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mb: 1 }}>{exportFailed ? t('pages.vulnerabilities.exportFailed') : links.error}</Typography>
      )}
      <Tabs value={view} onChange={(_, next) => openView(next)} aria-label={t('pages.endOfSupport.tabs.label')} sx={{ ...viewTabsSx, width: 'fit-content', mb: 1.5 }}>
        <Tab value="deadlines" label={t('pages.endOfSupport.tabs.deadlines')} />
        <Tab value="gaps" label={t('pages.endOfSupport.tabs.gaps')} />
      </Tabs>
      {view === 'gaps' ? (
        <ServerDataGrid<GapRow & { id?: string }>
          key="gaps"
          {...list<GapRow>((row) => navigate(recordPath(row.subject_type, row.subject_id, row.subject_reference)!))}
          columns={gapColumns}
          endpoint={`${ENDPOINT}/gaps`}
          queryKey="end-of-support-gaps"
          columnPreferencesKey="it-end-of-support-gaps"
          defaultSort={GAP_SORT}
        />
      ) : (
        <ServerDataGrid<DeadlineRow & { id?: string }>
          key="deadlines"
          {...list<DeadlineRow>((row) => { links.forgetError(); setOpened(row); })}
          columns={columns}
          endpoint={ENDPOINT}
          queryKey="end-of-support"
          columnPreferencesKey="it-end-of-support"
          defaultSort={DEADLINE_SORT}
          extraParams={horizonParams}
          toolbarExtras={(
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.endOfSupport.filters.horizon')}</Typography>
              <TextField
                select
                variant="standard"
                value={String(horizon)}
                onChange={(event) => setParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (event.target.value === '12') next.delete('horizon'); else next.set('horizon', event.target.value);
                  return next;
                }, { replace: true })}
                sx={inlineControlSx}
                SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.endOfSupport.filters.horizon') } }}
              >
                {HORIZONS.map((option) => (
                  <MenuItem key={option} value={String(option)} sx={drawerMenuItemSx}>{t('pages.endOfSupport.filters.months', { count: option })}</MenuItem>
                ))}
              </TextField>
            </Stack>
          )}
        />
      )}
      <Drawer anchor="right" open={!!openRow} onClose={() => setOpened(null)} PaperProps={{ sx: detailDrawerPaperSx }}>
        {openRow && <DeadlineDetail row={openRow} rowActions={actionsOf(openRow)} error={links.error} onClose={() => setOpened(null)} />}
      </Drawer>
      {picking && (
        <RelationAddPicker
          anchorEl={picking.anchor}
          searchKey={`${PICKER_KEY}:${picking.row.key}`}
          search={searchOpenActions(actionTypes, attachedIds(picking.row))}
          excludeIds={attachedIds(picking.row)}
          placeholder={t('pages.endOfSupport.actions.search')}
          ariaLabel={t('pages.endOfSupport.actions.attach')}
          onPick={(option) => { setPicking(null); void links.attach(picking.row, pickedOption(option)); }}
          onClose={() => setPicking(null)}
          creations={{
            title: (text) => t('pages.endOfSupport.actions.createTitle', { name: text || newName(picking.row) }),
            items: ACTION_TYPES.filter((type) => actionTypes.includes(type) && hasLevel(FAMILIES[type].resource, 'member')).map((type) => ({
              key: type,
              label: t(`pages.endOfSupport.actions.create.${type}`),
              onChoose: (text) => { setPicking(null); ask({ row: picking.row, create: type, name: text || newName(picking.row) }); },
            })),
          }}
        />
      )}
      {asked && ('create' in asked ? (
        <DeadlineRecordDialog
          title={t(`pages.endOfSupport.actions.create.${asked.create}`)}
          saveLabel={t('common:buttons.create')}
          dateLabel={t(`pages.endOfSupport.dialog.dates.${asked.create}`)}
          draft={{ name: asked.name, date: asked.row.state === 'out_of_support' ? '' : asked.row.date }}
          {...touchedBy(asked.row)}
          busy={links.busy}
          error={refusal}
          onSave={async (record) => { if (await links.create(asked.row, asked.create, record, setRefusal)) setAsked(null); }}
          onClose={() => setAsked(null)}
        />
      ) : (
        <DeadlineRecordDialog
          title={t('pages.endOfSupport.dialog.linkTitle', { name: asked.link.reference })}
          saveLabel={t('common:buttons.link')}
          {...touchedBy(asked.row)}
          linked={asked.held}
          busy={links.busy}
          error={refusal}
          onSave={async (record) => { if (await links.link(asked.link, record, setRefusal)) setAsked(null); }}
          onClose={() => setAsked(null)}
        />
      ))}
    </RowActionsContext.Provider>
  );
}
