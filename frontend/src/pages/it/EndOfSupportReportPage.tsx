import TextTooltip from '../../components/workspace/TextTooltip';
import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Link as MLink, MenuItem, Tab, Tabs, TextField, Tooltip, Typography, useTheme } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AddLinkIcon from '@mui/icons-material/AddLink';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { StatusDot } from '../../components/design';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import ReportDataStatus from '../../components/reports/ReportDataStatus';
import ReportLayout, { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import RelationAddPicker, { type RelationOption } from '../../components/workspace/RelationAddPicker';
import { RelationRef } from '../../components/workspace/RelationsTable';
import { fetchClassificationDefaults } from '../../hooks/useClassificationDefaults';
import type { TaskTypeRecord } from '../../hooks/useLocalizedTaskTypes';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate } from '../../lib/dateFormat';
import { drawerMenuItemSx, textTabSx, textTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import { getDotColor, PROJECT_STATUS_COLORS, REQUEST_STATUS_COLORS, TASK_STATUS_COLORS } from '../../utils/statusColors';
import { type SupportState, supportStateColor } from '../../utils/supportState';
import ForbiddenPage from '../ForbiddenPage';
import DeadlineRecordDialog, { type DeadlineLinks } from './components/DeadlineRecordDialog';

export const HORIZONS = [6, 12, 24, 36] as const;

/**
 * The horizon in the address. `horizon` (what the page writes) wins when it is one of
 * {@link HORIZONS}. Otherwise `horizon_months` (the API's name) is used the same way.
 * Anything else is 12.
 */
export function horizonFromSearch(params: URLSearchParams): number {
  const known = (key: string): number | null => {
    const value = Number(params.get(key));
    return (HORIZONS as readonly number[]).includes(value) ? value : null;
  };
  return known('horizon') ?? known('horizon_months') ?? 12;
}

export const DEADLINE_TYPES = ['technology', 'operating_system', 'application', 'hardware'] as const;
type DeadlineType = (typeof DEADLINE_TYPES)[number];

/** The types of `?type=` (one, or several comma separated), each once, in the order of the list. */
export function typesFromSearch(params: URLSearchParams): DeadlineType[] {
  const named = new Set((params.get('type') ?? '').split(',').map((part) => part.trim()));
  return DEADLINE_TYPES.filter((option) => named.has(option));
}

/** What deals with a deadline, and what of it calls for something (the filter): its states, and the servers left out. */
const ACTION_TYPES = ['task', 'request', 'project'] as const;
type ActionType = (typeof ACTION_TYPES)[number];
export const HANDLING_STATES = ['none', 'requested', 'late', 'uncovered'] as const;
type HandlingFilter = (typeof HANDLING_STATES)[number];

/** The states of `?handling=` (one, or several comma separated), in the order of the list. */
export function handlingFromSearch(params: URLSearchParams): HandlingFilter[] {
  const named = new Set((params.get('handling') ?? '').split(',').map((part) => part.trim()));
  return HANDLING_STATES.filter((option) => named.has(option));
}

const NO_TYPES: readonly ActionType[] = [];

type View = 'deadlines' | 'gaps';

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
/** An open project or request linked to the item or its servers, not attached to the deadline. */
export type OtherActionRef = Omit<ActionRef, 'source'>;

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
  state: 'out_of_support' | 'extended_support' | 'upcoming';
  server_count: number;
  servers: ServerRef[];
  application_count: number | null;
  applications: ApplicationRef[] | null;
  /** The open projects, requests and tasks that deal with the deadline; null for a reader of none of them, which is not "nothing planned". */
  actions: ActionRef[] | null;
  /** How many more deal with it, which the person may not read. */
  hidden_actions: number | null;
  /** The other open projects and requests linked to the item or its servers: they do not count. */
  other_actions: OtherActionRef[] | null;
  action_state: Exclude<HandlingFilter, 'uncovered'> | 'planned' | 'hidden' | null;
  /** The servers of a version that nothing attached is linked to; null for an application or a piece of hardware, or when it cannot be known. */
  uncovered_servers: ServerRef[] | null;
};

/** The servers left out of what is planned: with nothing planned, the row says so already. */
const leftOut = (row: DeadlineRow) => (row.action_state === 'none' ? [] : row.uncovered_servers ?? []);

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
  version: string | null;
};

const ENDPOINT = '/technologies/reports/end-of-support';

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

/** Dense table chrome, as `RelationsTable`: 12/500 tertiary headers, 13px cells, horizontal borders only. */
function useTableSx() {
  const theme = useTheme();
  return {
    width: '100%',
    borderCollapse: 'collapse',
    tableLayout: 'fixed',
    '& th': {
      fontSize: 12,
      fontWeight: 500,
      color: 'kanap.text.tertiary',
      textAlign: 'left',
      p: '0 8px 6px 0',
      borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
    },
    '& td': {
      fontSize: 13,
      color: 'kanap.text.primary',
      p: '7px 8px 7px 0',
      borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      verticalAlign: 'top',
    },
    '& .r': { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
    '& tbody tr.row:hover td': { backgroundColor: theme.palette.kanap.bg.hover },
    '& tbody tr.row': { cursor: 'pointer' },
    '& tbody tr.row:focus-visible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
    '& tbody tr.detail td': { whiteSpace: 'normal', backgroundColor: theme.palette.kanap.bg.drawer, p: '10px 12px 12px 28px' },
  } as const;
}

/** The report's states in the shared table of support states (`utils/supportState.ts`). */
const SUPPORT_STATE_OF: Record<DeadlineRow['state'], SupportState> = {
  out_of_support: 'ended',
  extended_support: 'extended',
  upcoming: 'ending_soon',
};

/** The state of a deadline. The extended support says until when it runs: the date column holds the standard end. */
function StateCell({ state, extendedEnd }: { state: DeadlineRow['state']; extendedEnd: string | null }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const theme = useTheme();
  const color = supportStateColor(SUPPORT_STATE_OF[state], theme);
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '6px', fontWeight: 500, color }}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <StatusDot color={color} />
        {t(`pages.endOfSupport.states.${state}`)}
      </Box>
      {state === 'extended_support' && extendedEnd && (
        <Box component="span" sx={{ fontWeight: 400, color: 'kanap.text.tertiary' }}>
          {t('pages.endOfSupport.extendedUntil', { date: formatShortDate(extendedEnd, locale) })}
        </Box>
      )}
    </Box>
  );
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

function ActionLink({ action }: { action: Pick<ActionRef, 'type' | 'reference' | 'name'> }) {
  return (
    <RecordLink to={buildItemPath(action.type, action.reference)}>
      <RelationRef>{action.reference}</RelationRef>{' '}{action.name}
    </RecordLink>
  );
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

/**
 * What deals with a deadline: the one record, or how many of each kind (the open row lists them),
 * then what the state adds: a request still to be converted, an end too late, servers left out, what
 * the person may not read. The "+" attaches one more.
 */
function HandlingCell({ row, rowActions }: { row: DeadlineRow; rowActions: RowActions }) {
  const { t } = useTranslation('it');
  const { palette } = useTheme();
  const theme = useTheme();
  const endText = useEndText();
  const actions = row.actions ?? [];
  const hidden = row.hidden_actions ?? 0;
  const uncovered = leftOut(row).length;
  const [first] = actions;
  const counts = ACTION_TYPES.flatMap((type) => {
    const count = actions.filter((action) => action.type === type).length;
    return count > 0 ? [t(`pages.endOfSupport.actionCount.${type}`, { count })] : [];
  }).reverse();
  const mark = row.action_state === 'late' ? supportStateColor('ending_soon', theme)
    : row.action_state === 'requested' ? getDotColor('info', palette.mode) : null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1, minWidth: 0 }}>
        {row.action_state === 'none' && <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.actionStates.none')}</Box>}
        {actions.length === 1 && (
          <TextTooltip cutOnly title={`${first.reference} ${first.name}`} sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <ActionLink action={first} />
          </TextTooltip>
        )}
        {actions.length > 1 && <span>{counts.join(', ')}</span>}
        {mark && (
          <TextTooltip
            title={actions.map((action) => (actions.length === 1 ? endText(action) : `${action.reference} ${endText(action)}`)).join('\n')}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color: mark }}
          >
            <StatusDot color={mark} />
            {t(`pages.endOfSupport.actionStates.${row.action_state}`)}
          </TextTooltip>
        )}
        {uncovered > 0 && <Mark color={supportStateColor('ending_soon', theme)}>{t('pages.endOfSupport.uncoveredCount', { count: uncovered })}</Mark>}
        {hidden > 0 && <Box component="span" sx={{ whiteSpace: 'normal', color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.hiddenCount', { count: hidden })}</Box>}
      </Box>
      {rowActions && (
        <Tooltip title={t('pages.endOfSupport.actions.attach')}>
          {/* A disabled button fires no events: the wrapper keeps the tooltip, and the row closed. */}
          <Box component="span" onClick={(event) => event.stopPropagation()} sx={{ display: 'inline-flex', '@media print': { display: 'none' } }}>
            <IconButton
              size="small"
              aria-label={t('pages.endOfSupport.actions.attach')}
              disabled={rowActions.busy}
              onClick={(event) => rowActions.pick(event.currentTarget)}
              sx={{ p: '2px', my: '-1px', color: 'kanap.text.tertiary', '&:hover': { color: 'primary.main' } }}
            >
              <AddIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>
        </Tooltip>
      )}
    </Box>
  );
}

/** A neutral link (an item, a server, an application): underline and teal on hover only. */
function RecordLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <MLink
      component={RouterLink}
      to={to}
      underline="hover"
      onClick={(event: React.MouseEvent) => event.stopPropagation()}
      sx={{ color: 'kanap.text.primary', fontSize: 13, '&:hover': { color: 'primary.main' } }}
    >
      {children}
    </MLink>
  );
}

function LineButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <TextTooltip asChild title={label}>
      <IconButton size="small" disabled={disabled} aria-label={label} onClick={onClick} sx={{ p: '2px', my: '-2px', color: 'kanap.text.tertiary' }}>
        {children}
      </IconButton>
    </TextTooltip>
  );
}

function DetailTitle({ children }: { children: string }) {
  return <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', mb: 0.5 }}>{children}</Typography>;
}

function DetailList({ title, children }: { title: string; children: React.ReactNode[] }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <DetailTitle>{title}</DetailTitle>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {children.map((child, index) => <li key={index}>{child}</li>)}
      </Box>
    </Box>
  );
}

/** Projects, requests and tasks of an open row, one per line: name, status, end, where it comes from, and its action. */
function ActionList({ title, actions, serverCount, control }: {
  title: string;
  actions: ActionRef[];
  serverCount: number;
  control?: (action: ActionRef) => React.ReactNode;
}) {
  const { t } = useTranslation(['it', 'portfolio']);
  const { palette } = useTheme();
  const endText = useEndText();
  const origin = ({ source }: ActionRef) => {
    if (source?.reference) return t('pages.endOfSupport.detail.from', { reference: source.reference });
    if (source) return t(`pages.endOfSupport.detail.${source.type === 'task' ? 'fromTask' : 'fromRequest'}`);
    return null;
  };
  return (
    <Box sx={{ minWidth: 0, gridColumn: '1 / -1' }}>
      <DetailTitle>{title}</DetailTitle>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: 'fit-content(420px) repeat(4, max-content) 1fr', columnGap: 3, rowGap: '2px' }}>
        {actions.map((action) => {
          const color = getDotColor(STATUS_COLORS[action.type][action.status], palette.mode);
          return (
            <Box component="li" key={action.id} sx={{ display: 'grid', gridColumn: '1 / -1', gridTemplateColumns: 'subgrid', alignItems: 'baseline' }}>
              <span><ActionLink action={action} /></span>
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color }}>
                <StatusDot color={color} />
                {t(`portfolio:statuses.${action.type}.${action.status}`, { defaultValue: action.status })}
              </Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{endText(action)}</Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary' }}>
                {action.server_count != null && serverCount > 0 && t('pages.endOfSupport.detail.linkedServers', { linked: action.server_count, count: serverCount })}
              </Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{origin(action)}</Box>
              <Box component="span" sx={{ '@media print': { display: 'none' } }}>{control?.(action)}</Box>
            </Box>
          );
        })}
      </Box>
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

function DeadlineDetail({ servers, applications, uncovered, actions, otherActions, serverCount, rowActions }: ReturnType<typeof touchedBy> & {
  uncovered: ServerRef[];
  actions: ActionRef[];
  otherActions: OtherActionRef[];
  serverCount: number;
  rowActions: RowActions;
}) {
  const { t } = useTranslation('it');
  const theme = useTheme();
  const { hasLevel } = useAuth();
  const left = new Set(uncovered.map((server) => server.id));
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}>
      {actions.length > 0 && (
        <ActionList
          title={t('pages.endOfSupport.detail.actions')}
          actions={actions}
          serverCount={serverCount}
          control={rowActions ? (action) => {
            const { type, id, reference } = attachedOf(action);
            const short = action.server_count !== null && action.server_count < serverCount && hasLevel(FAMILIES[action.type].resource, FAMILIES[action.type].edit);
            return (
              <Box component="span" sx={{ display: 'inline-flex', gap: '4px' }}>
                {short && (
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
      )}
      {otherActions.length > 0 && (
        <ActionList
          title={t('pages.endOfSupport.detail.otherActions')}
          actions={otherActions}
          serverCount={serverCount}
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
      )}
      {servers.length > 0 && (
        <DetailList title={t('pages.endOfSupport.detail.servers')}>
          {servers.map((server) => (
            <Box component="span" key={server.id} sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1.5 }}>
              <RecordLink to={recordPath('asset', server.id, server.reference)!}>{server.name}</RecordLink>
              {left.has(server.id) && <Mark color={supportStateColor('ending_soon', theme)}>{t('pages.endOfSupport.detail.uncovered')}</Mark>}
            </Box>
          ))}
        </DetailList>
      )}
      {applications.length > 0 && (
        <DetailList title={t('pages.endOfSupport.detail.applications')}>
          {applications.map((app) => (
            <RecordLink key={app.id} to={recordPath('application', app.id, app.reference)!}>
              {app.reference && <><RelationRef>{app.reference}</RelationRef>{' '}</>}
              {app.name}
            </RecordLink>
          ))}
        </DetailList>
      )}
    </Box>
  );
}

/**
 * The widths of the columns before "Handled by" and after it; the item takes what is left, shared
 * with it. With that column the others tighten so that a 1,280 px screen holds
 * them all: the state then grows with the window, the end of extended support going under it first.
 */
const WIDTHS = { type: 140, version: 140, date: 110, state: 260, servers: 80, applications: 100 } as const;
const WIDTHS_WITH_HANDLING = { type: 100, version: 120, date: 84, state: 'clamp(150px, 34vw - 285px, 260px)', servers: 72, applications: 88 } as const;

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
function useDeadlineActions() {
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
    await queryClient.invalidateQueries({ queryKey: ['technologies', 'end-of-support'] });
    setBusy(false);
    return done;
  };
  const address = (row: DeadlineRow) => `${ENDPOINT}/${encodeURIComponent(row.key)}/actions`;
  const post = (row: DeadlineRow, { type, id }: RecordIds) => api.post(address(row), { type, id });
  return {
    busy,
    error,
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

function DeadlinesTable({ rows, applicationsVisible, actionTypes, links }: {
  rows: DeadlineRow[];
  applicationsVisible: boolean;
  /** The families the person reads: none, no column. */
  actionTypes: readonly ActionType[];
  links: ReturnType<typeof useDeadlineActions>;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const [picking, setPicking] = useState<{ row: DeadlineRow; anchor: HTMLElement } | null>(null);
  // The window: a record to create, or servers and applications to link to one already attached.
  const [asked, setAsked] = useState<{ row: DeadlineRow } & ({ create: ActionType; name: string } | { link: ActionRef; held: ReadonlySet<string> }) | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const ask = (next: NonNullable<typeof asked>) => { setRefusal(null); setAsked(next); };
  const openLinks = async (row: DeadlineRow, action: ActionRef) => {
    const held = await links.held(action);
    if (held) ask({ row, link: action, held });
  };
  const handlingVisible = actionTypes.length > 0;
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
  const sx = useTableSx();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const columns = 7 + (applicationsVisible ? 1 : 0) + (handlingVisible ? 1 : 0);
  const widths = handlingVisible ? WIDTHS_WITH_HANDLING : WIDTHS;
  return (
    <>
    <Box component="table" sx={sx} aria-label={t('pages.endOfSupport.tabs.deadlines')}>
      <colgroup>
        <col style={{ width: 24 }} />
        <col style={{ width: widths.type }} />
        <col />
        <col style={{ width: widths.version }} />
        <col style={{ width: widths.date }} />
        <col style={{ width: widths.state }} />
        {handlingVisible && <col />}
        <col style={{ width: widths.servers }} />
        {applicationsVisible && <col style={{ width: widths.applications }} />}
      </colgroup>
      <thead>
        <tr>
          <th aria-hidden />
          <th>{t('pages.endOfSupport.columns.type')}</th>
          <th>{t('pages.endOfSupport.columns.item')}</th>
          <th>{t('pages.endOfSupport.columns.version')}</th>
          <th>{t('pages.endOfSupport.columns.date')}</th>
          <th>{t('pages.endOfSupport.columns.state')}</th>
          {handlingVisible && <th>{t('pages.endOfSupport.columns.handling')}</th>}
          <th className="r">{t('pages.endOfSupport.columns.servers')}</th>
          {applicationsVisible && <th className="r">{t('pages.endOfSupport.columns.applications')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const touched = touchedBy(row);
          const actions = row.actions ?? [];
          const otherActions = row.other_actions ?? [];
          const rowActions = actionsOf(row);
          const expandable = touched.servers.length > 0 || touched.applications.length > 0 || actions.length > 0 || otherActions.length > 0;
          const expanded = expandable && open.has(row.key);
          const own = recordPath(row.type, row.item_id, row.item_reference);
          const item = <>{row.item_reference && <><RelationRef>{row.item_reference}</RelationRef>{' '}</>}{row.item_name}</>;
          return (
            <React.Fragment key={row.key}>
              <tr
                className={expandable ? 'row' : undefined}
                {...(expandable ? {
                  tabIndex: 0,
                  'aria-expanded': expanded,
                  onClick: () => toggle(row.key),
                  onKeyDown: (event: React.KeyboardEvent<HTMLTableRowElement>) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(row.key); }
                  },
                } : {})}
              >
                <td>
                  {expandable && (expanded
                    ? <KeyboardArrowDownIcon sx={{ fontSize: 16, color: 'kanap.text.tertiary', verticalAlign: 'middle' }} />
                    : <KeyboardArrowRightIcon sx={{ fontSize: 16, color: 'kanap.text.tertiary', verticalAlign: 'middle' }} />)}
                </td>
                <TextTooltip asChild title={t(`pages.endOfSupport.types.${row.type}`)}><td>{t(`pages.endOfSupport.typesShort.${row.type}`)}</td></TextTooltip>
                <td>{own ? <RecordLink to={own}>{item}</RecordLink> : item}</td>
                <td>{row.version ?? (row.milestone ? t(`pages.endOfSupport.milestones.${row.milestone}`) : '')}</td>
                <td>{formatShortDate(row.state === 'extended_support' ? row.standard_support_end ?? row.date : row.date, locale)}</td>
                <td><StateCell state={row.state} extendedEnd={row.extended_support_end} /></td>
                {handlingVisible && <td><HandlingCell row={row} rowActions={rowActions} /></td>}
                <td className="r">{row.server_count}</td>
                {applicationsVisible && <td className="r">{row.application_count ?? ''}</td>}
              </tr>
              {expanded && (
                <tr className="detail">
                  <td colSpan={columns}><DeadlineDetail {...touched} uncovered={leftOut(row)} actions={actions} otherActions={otherActions} serverCount={row.server_count} rowActions={rowActions} /></td>
                </tr>
              )}
            </React.Fragment>
          );
        })}
      </tbody>
    </Box>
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
    </>
  );
}

function GapsTable({ rows }: { rows: GapRow[] }) {
  const { t } = useTranslation('it');
  const navigate = useNavigate();
  const sx = useTableSx();
  return (
    <Box component="table" sx={sx} aria-label={t('pages.endOfSupport.tabs.gaps')}>
      <colgroup>
        <col style={{ width: '38%' }} />
        <col />
        <col style={{ width: '24%' }} />
        <col style={{ width: 110 }} />
      </colgroup>
      <thead>
        <tr>
          <th>{t('pages.endOfSupport.columns.missing')}</th>
          <th>{t('pages.endOfSupport.columns.record')}</th>
          <th>{t('pages.endOfSupport.columns.linkedTo')}</th>
          <th>{t('pages.endOfSupport.columns.version')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const href = recordPath(row.subject_type, row.subject_id, row.subject_reference)!;
          return (
            <tr
              key={row.key}
              className="row"
              tabIndex={0}
              data-href={href}
              onClick={() => navigate(href)}
              onKeyDown={(event) => { if (event.key === 'Enter') navigate(href); }}
            >
              <td>{t(`pages.endOfSupport.gaps.${row.gap}`)}</td>
              <td>
                {row.subject_reference && <><RelationRef>{row.subject_reference}</RelationRef>{' '}</>}
                {row.subject_name}
              </td>
              <td>{row.related_name ?? ''}</td>
              <td>{row.version ?? ''}</td>
            </tr>
          );
        })}
      </tbody>
    </Box>
  );
}

/**
 * The "End of support" report (lot T4): what reaches or has reached its end of support within a
 * horizon and what it touches, and the missing data that keeps it from answering. Built on
 * `ReportLayout`, as the FTE reports (`pages/reports/CostPerFteReport.tsx`).
 */
/** Its rows open records (a request approved, a server corrected) that change it: read again on every return, from a page or another tab. */
const READ_AGAIN = { refetchOnMount: 'always', refetchOnWindowFocus: 'always' } as const;

export default function EndOfSupportReportPage() {
  const { t } = useTranslation('it');
  const { hasLevel } = useAuth();
  const allowed = hasLevel('infrastructure', 'reader');
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'gaps' ? 'gaps' : 'deadlines';
  const horizon = horizonFromSearch(params);
  // `?type=hardware,application`: the types ticked, in the order of the list; none: every type.
  const types = useMemo(() => typesFromSearch(params), [params]);
  // `?handling=none,requested,late,uncovered`: those ticked; none: every deadline.
  const askedStates = useMemo(() => handlingFromSearch(params), [params]);

  const setParam = (key: string, value: string | null) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      // Drop the API alias once the page writes its own parameter, so returning to 12 months
      // (which omits `horizon`) does not reopen the horizon the address arrived with.
      if (key === 'horizon') next.delete('horizon_months');
      return next;
    }, { replace: true });
  };

  const deadlines = useQuery({
    queryKey: ['technologies', 'end-of-support', horizon],
    queryFn: async () => (await api.get<{ until: string; applications_visible: boolean; action_types: ActionType[]; items: DeadlineRow[] }>(ENDPOINT, { params: { horizon_months: horizon } })).data,
    enabled: allowed && view === 'deadlines',
    placeholderData: (previous) => previous,
    ...READ_AGAIN,
  });
  const gaps = useQuery({
    queryKey: ['technologies', 'end-of-support', 'gaps'],
    queryFn: async () => (await api.get<{ applications_visible: boolean; items: GapRow[] }>(`${ENDPOINT}/gaps`)).data,
    enabled: allowed && view === 'gaps',
    ...READ_AGAIN,
  });

  const links = useDeadlineActions();

  // The column, the filter and the export columns exist for a reader of one family at least.
  const actionTypes = deadlines.data?.action_types ?? NO_TYPES;
  const handlingVisible = actionTypes.length > 0;
  const ofTypes = useMemo(
    () => (deadlines.data?.items ?? []).filter((row) => types.length === 0 || types.includes(row.type)),
    [deadlines.data, types],
  );
  const rows = useMemo(
    () => (handlingVisible && askedStates.length > 0
      ? ofTypes.filter((row) => askedStates.some((state) => (state === 'uncovered' ? leftOut(row).length > 0 : row.action_state === state)))
      : ofTypes),
    [ofTypes, handlingVisible, askedStates],
  );

  if (!allowed) return <ForbiddenPage resource="infrastructure" level="reader" />;

  const active = view === 'deadlines' ? deadlines : gaps;

  return (
    <ReportLayout
      title={t('pages.endOfSupport.title')}
      tableMinWidth={view === 'gaps' ? 640 : 1080}
      busy={active.isFetching}
      tableExport={{
        url: `${ENDPOINT}/export`,
        params: view === 'gaps' ? { list: 'gaps' } : {
          list: 'deadlines',
          horizon_months: horizon,
          type: types.join(','),
          ...(handlingVisible ? { handling: askedStates.join(',') } : {}),
        },
        fileBase: `end-of-support-${view}`,
      }}
      filters={(
        <>
          <Tabs
            value={view}
            onChange={(_, next: View) => setParam('view', next === 'gaps' ? 'gaps' : null)}
            aria-label={t('pages.endOfSupport.tabs.label')}
            sx={[textTabsSx, { alignSelf: 'center' }]}
          >
            <Tab value="deadlines" label={t('pages.endOfSupport.tabs.deadlines')} sx={textTabSx(view === 'deadlines')} />
            <Tab value="gaps" label={t('pages.endOfSupport.tabs.gaps')} sx={textTabSx(view === 'gaps')} />
          </Tabs>
          {view === 'deadlines' && (
            <>
              <ReportFilter label={t('pages.endOfSupport.filters.type')} width={180} fixedWidth>
                <MultiChoiceField<DeadlineType>
                  size="small"
                  options={DEADLINE_TYPES}
                  value={types}
                  onChange={(next) => setParam('type', next.length > 0 ? DEADLINE_TYPES.filter((option) => next.includes(option)).join(',') : null)}
                  getOptionLabel={(option) => t(`pages.endOfSupport.types.${option}`)}
                  allLabel={t('pages.endOfSupport.filters.allTypes')}
                  allChosenLabel={t('pages.endOfSupport.filters.allTypes')}
                  ariaLabel={t('pages.endOfSupport.filters.type')}
                  sx={reportFilterSelectSx}
                />
              </ReportFilter>
              <ReportFilter label={t('pages.endOfSupport.filters.horizon')} width={140}>
                <TextField
                  select
                  size="small"
                  value={String(horizon)}
                  onChange={(event) => setParam('horizon', event.target.value === '12' ? null : event.target.value)}
                  SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.endOfSupport.filters.horizon') } }}
                  sx={reportFilterSelectSx}
                >
                  {HORIZONS.map((option) => (
                    <MenuItem key={option} value={String(option)} sx={drawerMenuItemSx}>{t('pages.endOfSupport.filters.months', { count: option })}</MenuItem>
                  ))}
                </TextField>
              </ReportFilter>
              {handlingVisible && (
                <ReportFilter label={t('pages.endOfSupport.filters.handling')} width={180} fixedWidth>
                  <MultiChoiceField<HandlingFilter>
                    size="small"
                    options={HANDLING_STATES}
                    value={askedStates}
                    onChange={(next) => setParam('handling', next.length > 0 ? HANDLING_STATES.filter((option) => next.includes(option)).join(',') : null)}
                    getOptionLabel={(option) => t(option === 'uncovered' ? 'pages.endOfSupport.uncovered' : `pages.endOfSupport.actionStates.${option}`)}
                    allLabel={t('pages.endOfSupport.filters.allHandling')}
                    ariaLabel={t('pages.endOfSupport.filters.handling')}
                    sx={reportFilterSelectSx}
                  />
                </ReportFilter>
              )}
            </>
          )}
        </>
      )}
    >
      {view === 'deadlines' && links.error && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mb: 1 }}>{links.error}</Typography>}
      {view === 'deadlines' && deadlines.data && (
        rows.length === 0
          ? <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(ofTypes.length > 0 ? 'pages.endOfSupport.empty.filtered' : 'pages.endOfSupport.empty.deadlines')}</Typography>
          : <DeadlinesTable rows={rows} applicationsVisible={deadlines.data.applications_visible} actionTypes={actionTypes} links={links} />
      )}
      {view === 'gaps' && gaps.data && (
        gaps.data.items.length === 0
          ? <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.empty.gaps')}</Typography>
          : <GapsTable rows={gaps.data.items} />
      )}
      {(!active.data || active.isError) && (
        <ReportDataStatus loading={active.isLoading} error={active.isError} onRetry={() => void active.refetch()} />
      )}
    </ReportLayout>
  );
}
