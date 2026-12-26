import TextTooltip from '../../components/workspace/TextTooltip';
import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Link as MLink, MenuItem, Tab, Tabs, TextField, Tooltip, Typography, useTheme } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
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
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate } from '../../lib/dateFormat';
import { drawerMenuItemSx, textTabSx, textTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import { getDotColor, PROJECT_STATUS_COLORS } from '../../utils/statusColors';
import { type SupportState, supportStateColor } from '../../utils/supportState';
import ForbiddenPage from '../ForbiddenPage';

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

export const PROJECT_STATES = ['none', 'late'] as const;
type ProjectFilter = (typeof PROJECT_STATES)[number];

/** The project states of `?project=` (one, or both comma separated), in the order of the list. */
export function projectStatesFromSearch(params: URLSearchParams): ProjectFilter[] {
  const named = new Set((params.get('project') ?? '').split(',').map((part) => part.trim()));
  return PROJECT_STATES.filter((option) => named.has(option));
}

type View = 'deadlines' | 'gaps';

type ServerRef = { id: string; name: string; reference: string | null };
type ApplicationRef = { id: string; name: string; reference: string | null };
export type ProjectRef = {
  id: string;
  name: string;
  reference: string;
  status: string;
  planned_end: string | null;
};
/** An open project linked to the item or its servers, not attached to the deadline. */
export type OtherProjectRef = ProjectRef & {
  /** How many of the row's servers it is linked to, when it comes from them only. */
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
  state: 'out_of_support' | 'extended_support' | 'upcoming';
  server_count: number;
  servers: ServerRef[];
  application_count: number | null;
  applications: ApplicationRef[] | null;
  /** The open projects attached to the deadline; null for a reader who does not read them all, which is not "no project". */
  projects: ProjectRef[] | null;
  /** The other open projects linked to the item or its servers: they do not count. */
  other_projects: OtherProjectRef[] | null;
  project_state: ProjectFilter | 'linked' | null;
};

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

/** The planned end of a project, in words. */
function usePlannedEnd() {
  const { t } = useTranslation('it');
  const locale = useLocale();
  return (project: ProjectRef) => (project.planned_end
    ? t('pages.endOfSupport.detail.plannedEnd', { date: formatShortDate(project.planned_end, locale) })
    : t('pages.endOfSupport.detail.noPlannedEnd'));
}

function ProjectLink({ project }: { project: ProjectRef }) {
  return (
    <RecordLink to={buildItemPath('project', project.reference)}>
      <RelationRef>{project.reference}</RelationRef>{' '}{project.name}
    </RecordLink>
  );
}

/** What the page may do with the projects of a row: null when the person cannot edit its item. */
type ProjectActions = {
  pick: (anchor: HTMLElement) => void;
  attach: (project: ProjectRef) => void;
  detach: (project: ProjectRef) => void;
  busy: boolean;
} | null;

/**
 * The open projects attached to a deadline: the project itself, or their number (the open row lists
 * them). "Ends too late" stays beside a short name and goes under a long one. The "+" attaches one.
 */
function ProjectCell({ projects, state, actions }: { projects: ProjectRef[]; state: DeadlineRow['project_state']; actions: ProjectActions }) {
  const { t } = useTranslation('it');
  const theme = useTheme();
  const plannedEnd = usePlannedEnd();
  const [first] = projects;
  const color = supportStateColor('ending_soon', theme);
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1, minWidth: 0 }}>
        {projects.length === 0 && <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.projectStates.none')}</Box>}
        {projects.length === 1 && (
          <TextTooltip cutOnly title={`${first.reference} ${first.name}`} sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <ProjectLink project={first} />
          </TextTooltip>
        )}
        {projects.length > 1 && <span>{t('pages.endOfSupport.projectCount', { count: projects.length })}</span>}
        {state === 'late' && (
          <TextTooltip
            title={projects.map((project) => (projects.length === 1 ? plannedEnd(project) : `${project.reference} ${plannedEnd(project)}`)).join('\n')}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color }}
          >
            <StatusDot color={color} />
            {t('pages.endOfSupport.projectStates.late')}
          </TextTooltip>
        )}
      </Box>
      {actions && (
        <Tooltip title={t('pages.endOfSupport.projectActions.attach')}>
          {/* A disabled button fires no events: the wrapper keeps the tooltip, and the row closed. */}
          <Box component="span" onClick={(event) => event.stopPropagation()} sx={{ display: 'inline-flex', '@media print': { display: 'none' } }}>
            <IconButton
              size="small"
              aria-label={t('pages.endOfSupport.projectActions.attach')}
              disabled={actions.busy}
              onClick={(event) => actions.pick(event.currentTarget)}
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

/** Projects of an open row, one per line: name, status, planned end, the servers it comes from, and its action. */
function ProjectList({ title, projects, serverCount, action }: {
  title: string;
  projects: Array<ProjectRef & { server_count?: number | null }>;
  serverCount: number;
  action?: (project: ProjectRef) => React.ReactNode;
}) {
  const { t } = useTranslation(['it', 'portfolio']);
  const { palette } = useTheme();
  const plannedEnd = usePlannedEnd();
  return (
    <Box sx={{ minWidth: 0, gridColumn: '1 / -1' }}>
      <DetailTitle>{title}</DetailTitle>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: 'fit-content(420px) max-content max-content max-content 1fr', columnGap: 3, rowGap: '2px' }}>
        {projects.map((project) => {
          const color = getDotColor(PROJECT_STATUS_COLORS[project.status], palette.mode);
          return (
            <Box component="li" key={project.id} sx={{ display: 'grid', gridColumn: '1 / -1', gridTemplateColumns: 'subgrid', alignItems: 'baseline' }}>
              <span><ProjectLink project={project} /></span>
              <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color }}>
                <StatusDot color={color} />
                {t(`portfolio:statuses.project.${project.status}`, { defaultValue: project.status })}
              </Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{plannedEnd(project)}</Box>
              <Box component="span" sx={{ color: 'kanap.text.secondary' }}>
                {project.server_count != null && t('pages.endOfSupport.detail.projectServers', { linked: project.server_count, count: serverCount })}
              </Box>
              <Box component="span" sx={{ '@media print': { display: 'none' } }}>{action?.(project)}</Box>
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

function DeadlineDetail({ servers, applications, projects, otherProjects, serverCount, actions }: ReturnType<typeof touchedBy> & {
  projects: ProjectRef[];
  otherProjects: OtherProjectRef[];
  serverCount: number;
  actions: ProjectActions;
}) {
  const { t } = useTranslation('it');
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}>
      {projects.length > 0 && (
        <ProjectList
          title={t('pages.endOfSupport.detail.projects')}
          projects={projects}
          serverCount={serverCount}
          action={actions ? (project) => (
            <IconButton
              size="small"
              disabled={actions.busy}
              aria-label={t('pages.endOfSupport.projectActions.detach', { name: project.reference })}
              title={t('pages.endOfSupport.projectActions.detach', { name: project.reference })}
              onClick={() => actions.detach(project)}
              sx={{ p: '2px', my: '-2px', color: 'kanap.text.tertiary' }}
            >
              <CloseIcon sx={{ fontSize: 16 }} />
            </IconButton>
          ) : undefined}
        />
      )}
      {otherProjects.length > 0 && (
        <ProjectList
          title={t('pages.endOfSupport.detail.otherProjects')}
          projects={otherProjects}
          serverCount={serverCount}
          action={actions ? (project) => (
            <Button
              variant="action"
              size="small"
              disabled={actions.busy}
              aria-label={t('pages.endOfSupport.projectActions.attachNamed', { name: project.reference })}
              onClick={() => actions.attach(project)}
            >
              {t('pages.endOfSupport.projectActions.attachThis')}
            </Button>
          ) : undefined}
        />
      )}
      {servers.length > 0 && (
        <DetailList title={t('pages.endOfSupport.detail.servers')}>
          {servers.map((server) => <RecordLink key={server.id} to={recordPath('asset', server.id, server.reference)!}>{server.name}</RecordLink>)}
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
 * The widths of the columns before the project's and after it; the item takes what is left, shared
 * with the project. With the project column the others tighten so that a 1,280 px screen holds
 * them all: the state then grows with the window, the end of extended support going under it first.
 */
const WIDTHS = { type: 140, version: 140, date: 110, state: 260, servers: 80, applications: 100 } as const;
const WIDTHS_WITH_PROJECT = { type: 100, version: 120, date: 84, state: 'clamp(150px, 34vw - 285px, 260px)', servers: 72, applications: 88 } as const;

/** Projects offered at once: few enough for the creation row to stay in sight under them. */
const PROJECT_OPTIONS = 7;
const PICKER_KEY = 'end-of-support-projects';
/** The statuses of an open project: a project done or cancelled is attached to nothing. */
const OPEN_STATUSES = Object.keys(PROJECT_STATUS_COLORS).filter((status) => status !== 'done' && status !== 'cancelled');

async function searchOpenProjects(q: string, signal?: AbortSignal): Promise<RelationOption[]> {
  const { data } = await api.get<{ items: Array<{ id: string; name: string; item_number: number }> }>('/portfolio/projects', {
    params: { page: 1, limit: PROJECT_OPTIONS, sort: 'updated_at:DESC', filters: JSON.stringify({ status: { filterType: 'set', values: OPEN_STATUSES } }), ...(q ? { q } : {}) }, signal,
  });
  return data.items.map((project) => ({ id: project.id, label: project.name, ref: formatItemRef('project', project.item_number) }));
}

/**
 * Attaching a project to a row, or detaching it: a project of the list, or a new one, named after the
 * item and due on the date of the deadline when it is still to come. Each change is saved at once.
 */
function useDeadlineProjects() {
  const { t } = useTranslation(['it', 'errors']);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (write: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    setError(null);
    try {
      await write();
    } catch (err) {
      setError(getApiErrorMessage(err, t, t(failed)));
    }
    await queryClient.invalidateQueries({ queryKey: ['technologies', 'end-of-support'] });
    setBusy(false);
  };
  const address = (row: DeadlineRow) => `${ENDPOINT}/${encodeURIComponent(row.key)}/projects`;
  const post = (row: DeadlineRow, projectId: string) => api.post(address(row), { id: projectId });
  return {
    busy,
    error,
    attach: (row: DeadlineRow, projectId: string) => run(() => post(row, projectId), 'pages.endOfSupport.projectActions.attachFailed'),
    detach: (row: DeadlineRow, projectId: string) => run(() => api.delete(`${address(row)}/${projectId}`), 'pages.endOfSupport.projectActions.detachFailed'),
    create: (row: DeadlineRow, name: string) => run(async () => {
      const { data: created } = await api.post<{ id: string }>('/portfolio/projects', {
        ...(await fetchClassificationDefaults()), origin: 'fast_track', name, ...(row.state === 'out_of_support' ? {} : { deadline: row.date }),
      });
      void queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
      // The next search offers it: another row may need the same project.
      void queryClient.invalidateQueries({ queryKey: ['relation-add', PICKER_KEY] });
      try {
        await post(row, created.id);
      } catch {
        setError(t('pages.endOfSupport.projectActions.createdNotAttached', { name }));
      }
    }, 'pages.endOfSupport.projectActions.attachFailed'),
  };
}

function DeadlinesTable({ rows, applicationsVisible, projectsVisible, links }: {
  rows: DeadlineRow[];
  applicationsVisible: boolean;
  projectsVisible: boolean;
  links: ReturnType<typeof useDeadlineProjects>;
}) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const [picking, setPicking] = useState<{ row: DeadlineRow; anchor: HTMLElement } | null>(null);
  const actionsOf = (row: DeadlineRow): ProjectActions => (
    projectsVisible && hasLevel(row.type === 'application' ? 'applications' : 'infrastructure', 'member')
      ? {
        pick: (anchor) => setPicking({ row, anchor }),
        attach: (project) => void links.attach(row, project.id),
        detach: (project) => void links.detach(row, project.id),
        busy: links.busy,
      }
      : null
  );
  const newName = (row: DeadlineRow) => t('pages.endOfSupport.projectActions.newName', { name: [row.item_name, row.version].filter(Boolean).join(' ') });
  const sx = useTableSx();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const columns = 7 + (applicationsVisible ? 1 : 0) + (projectsVisible ? 1 : 0);
  const widths = projectsVisible ? WIDTHS_WITH_PROJECT : WIDTHS;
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
        {projectsVisible && <col />}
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
          {projectsVisible && <th>{t('pages.endOfSupport.columns.project')}</th>}
          <th className="r">{t('pages.endOfSupport.columns.servers')}</th>
          {applicationsVisible && <th className="r">{t('pages.endOfSupport.columns.applications')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const touched = touchedBy(row);
          const projects = row.projects ?? [];
          const otherProjects = row.other_projects ?? [];
          const actions = actionsOf(row);
          const expandable = touched.servers.length > 0 || touched.applications.length > 0 || projects.length > 0 || otherProjects.length > 0;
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
                {projectsVisible && <td><ProjectCell projects={projects} state={row.project_state} actions={actions} /></td>}
                <td className="r">{row.server_count}</td>
                {applicationsVisible && <td className="r">{row.application_count ?? ''}</td>}
              </tr>
              {expanded && (
                <tr className="detail">
                  <td colSpan={columns}><DeadlineDetail {...touched} projects={projects} otherProjects={otherProjects} serverCount={row.server_count} actions={actions} /></td>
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
        searchKey={PICKER_KEY}
        search={searchOpenProjects}
        excludeIds={new Set((picking.row.projects ?? []).map((project) => project.id))}
        placeholder={t('pages.endOfSupport.projectActions.search')}
        ariaLabel={t('pages.endOfSupport.projectActions.attach')}
        onPick={(option) => { setPicking(null); void links.attach(picking.row, option.id); }}
        onClose={() => setPicking(null)}
        action={hasLevel('portfolio_projects', 'member') ? {
          label: (text) => t('pages.endOfSupport.projectActions.create', { name: text || newName(picking.row) }),
          onChoose: (text) => { setPicking(null); void links.create(picking.row, text || newName(picking.row)); },
        } : undefined}
      />
    )}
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
export default function EndOfSupportReportPage() {
  const { t } = useTranslation('it');
  const { hasLevel } = useAuth();
  const allowed = hasLevel('infrastructure', 'reader');
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'gaps' ? 'gaps' : 'deadlines';
  const horizon = horizonFromSearch(params);
  // `?type=hardware,application`: the types ticked, in the order of the list; none: every type.
  const types = useMemo(() => typesFromSearch(params), [params]);
  // `?project=none,late`: the project states ticked; none: every deadline.
  const askedStates = useMemo(() => projectStatesFromSearch(params), [params]);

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
    queryFn: async () => (await api.get<{ until: string; applications_visible: boolean; projects_visible: boolean; items: DeadlineRow[] }>(ENDPOINT, { params: { horizon_months: horizon } })).data,
    enabled: allowed && view === 'deadlines',
    placeholderData: (previous) => previous,
  });
  const gaps = useQuery({
    queryKey: ['technologies', 'end-of-support', 'gaps'],
    queryFn: async () => (await api.get<{ applications_visible: boolean; items: GapRow[] }>(`${ENDPOINT}/gaps`)).data,
    enabled: allowed && view === 'gaps',
  });

  const links = useDeadlineProjects();

  // The column, the filter and the export of the projects exist for a reader who reads them all.
  const projectsVisible = deadlines.data?.projects_visible === true;
  const ofTypes = useMemo(
    () => (deadlines.data?.items ?? []).filter((row) => types.length === 0 || types.includes(row.type)),
    [deadlines.data, types],
  );
  const rows = useMemo(
    () => (projectsVisible && askedStates.length > 0
      ? ofTypes.filter((row) => (askedStates as readonly unknown[]).includes(row.project_state))
      : ofTypes),
    [ofTypes, projectsVisible, askedStates],
  );

  if (!allowed) return <ForbiddenPage resource="infrastructure" level="reader" />;

  const active = view === 'deadlines' ? deadlines : gaps;

  return (
    <ReportLayout
      title={t('pages.endOfSupport.title')}
      busy={active.isFetching}
      tableExport={{
        url: `${ENDPOINT}/export`,
        params: view === 'gaps' ? { list: 'gaps' } : {
          list: 'deadlines',
          horizon_months: horizon,
          type: types.join(','),
          ...(projectsVisible ? { project: askedStates.join(',') } : {}),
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
              {projectsVisible && (
                <ReportFilter label={t('pages.endOfSupport.filters.project')} width={180} fixedWidth>
                  <MultiChoiceField<ProjectFilter>
                    size="small"
                    options={PROJECT_STATES}
                    value={askedStates}
                    onChange={(next) => setParam('project', next.length > 0 ? PROJECT_STATES.filter((option) => next.includes(option)).join(',') : null)}
                    getOptionLabel={(option) => t(`pages.endOfSupport.projectStates.${option}`)}
                    allLabel={t('pages.endOfSupport.filters.allProjects')}
                    ariaLabel={t('pages.endOfSupport.filters.project')}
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
          ? <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(ofTypes.length > 0 ? 'pages.endOfSupport.empty.projects' : 'pages.endOfSupport.empty.deadlines')}</Typography>
          : <DeadlinesTable rows={rows} applicationsVisible={deadlines.data.applications_visible} projectsVisible={projectsVisible} links={links} />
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
