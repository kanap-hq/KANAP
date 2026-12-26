import TextTooltip from '../../components/workspace/TextTooltip';
import React, { useMemo, useState } from 'react';
import { Box, Link as MLink, MenuItem, Tab, Tabs, TextField, Typography, useTheme } from '@mui/material';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { StatusDot } from '../../components/design';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import ReportDataStatus from '../../components/reports/ReportDataStatus';
import ReportLayout, { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import { RelationRef } from '../../components/workspace/RelationsTable';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate } from '../../lib/dateFormat';
import { drawerMenuItemSx, textTabSx, textTabsSx } from '../../theme/formSx';
import { buildItemPath } from '../../utils/item-ref';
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
type View = 'deadlines' | 'gaps';

type ServerRef = { id: string; name: string; reference: string | null };
type ApplicationRef = { id: string; name: string; reference: string | null };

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
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500, color }}>
      <StatusDot color={color} />
      {t(`pages.endOfSupport.states.${state}`)}
      {state === 'extended_support' && extendedEnd && (
        <Box component="span" sx={{ fontWeight: 400, color: 'kanap.text.tertiary' }}>
          {t('pages.endOfSupport.extendedUntil', { date: formatShortDate(extendedEnd, locale) })}
        </Box>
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

function DetailList({ title, children }: { title: string; children: React.ReactNode[] }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', mb: 0.5 }}>{title}</Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {children.map((child, index) => <li key={index}>{child}</li>)}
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

function DeadlineDetail({ servers, applications }: ReturnType<typeof touchedBy>) {
  const { t } = useTranslation('it');
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}>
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

function DeadlinesTable({ rows, applicationsVisible }: { rows: DeadlineRow[]; applicationsVisible: boolean }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const sx = useTableSx();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const columns = applicationsVisible ? 8 : 7;
  return (
    <Box sx={{ overflowX: 'auto', '@media print': { overflow: 'visible' } }}>
    <Box component="table" sx={{ ...sx, minWidth: 1080, '@media print': { minWidth: 0 } }} aria-label={t('pages.endOfSupport.tabs.deadlines')}>
      <colgroup>
        <col style={{ width: 24 }} />
        <col style={{ width: 140 }} />
        <col />
        <col style={{ width: 140 }} />
        <col style={{ width: 110 }} />
        <col style={{ width: 260 }} />
        <col style={{ width: 80 }} />
        {applicationsVisible && <col style={{ width: 100 }} />}
      </colgroup>
      <thead>
        <tr>
          <th aria-hidden />
          <th>{t('pages.endOfSupport.columns.type')}</th>
          <th>{t('pages.endOfSupport.columns.item')}</th>
          <th>{t('pages.endOfSupport.columns.version')}</th>
          <th>{t('pages.endOfSupport.columns.date')}</th>
          <th>{t('pages.endOfSupport.columns.state')}</th>
          <th className="r">{t('pages.endOfSupport.columns.servers')}</th>
          {applicationsVisible && <th className="r">{t('pages.endOfSupport.columns.applications')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const touched = touchedBy(row);
          const expandable = touched.servers.length > 0 || touched.applications.length > 0;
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
                <td className="r">{row.server_count}</td>
                {applicationsVisible && <td className="r">{row.application_count ?? ''}</td>}
              </tr>
              {expanded && (
                <tr className="detail">
                  <td colSpan={columns}><DeadlineDetail {...touched} /></td>
                </tr>
              )}
            </React.Fragment>
          );
        })}
      </tbody>
    </Box>
    </Box>
  );
}

function GapsTable({ rows }: { rows: GapRow[] }) {
  const { t } = useTranslation('it');
  const navigate = useNavigate();
  const sx = useTableSx();
  return (
    <Box sx={{ overflowX: 'auto', '@media print': { overflow: 'visible' } }}>
    <Box component="table" sx={{ ...sx, minWidth: 640, '@media print': { minWidth: 0 } }} aria-label={t('pages.endOfSupport.tabs.gaps')}>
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
    queryFn: async () => (await api.get<{ until: string; applications_visible: boolean; items: DeadlineRow[] }>(ENDPOINT, { params: { horizon_months: horizon } })).data,
    enabled: allowed && view === 'deadlines',
    placeholderData: (previous) => previous,
  });
  const gaps = useQuery({
    queryKey: ['technologies', 'end-of-support', 'gaps'],
    queryFn: async () => (await api.get<{ applications_visible: boolean; items: GapRow[] }>(`${ENDPOINT}/gaps`)).data,
    enabled: allowed && view === 'gaps',
  });

  const rows = useMemo(
    () => (deadlines.data?.items ?? []).filter((row) => types.length === 0 || types.includes(row.type)),
    [deadlines.data, types],
  );

  if (!allowed) return <ForbiddenPage resource="infrastructure" level="reader" />;

  const active = view === 'deadlines' ? deadlines : gaps;

  return (
    <ReportLayout
      title={t('pages.endOfSupport.title')}
      busy={active.isFetching}
      tableExport={{
        url: `${ENDPOINT}/export`,
        params: view === 'gaps' ? { list: 'gaps' } : { list: 'deadlines', horizon_months: horizon, type: types.join(',') },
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
            </>
          )}
        </>
      )}
    >
      {view === 'deadlines' && deadlines.data && (
        rows.length === 0
          ? <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('pages.endOfSupport.empty.deadlines')}</Typography>
          : <DeadlinesTable rows={rows} applicationsVisible={deadlines.data.applications_visible} />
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
