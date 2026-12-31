import { levelCellSx } from '../../components/grid/renderers';
import InfoHint from '../../components/workspace/InfoHint';
import TextTooltip from '../../components/workspace/TextTooltip';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Box, Button, Checkbox, Drawer, FormControlLabel, IconButton, Link as MLink, MenuItem, Stack, Switch, Tab, Tabs, TextField, Tooltip, Typography,
  useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import type { ICellRendererParams } from 'ag-grid-community';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import CheckboxSetFilter, { type CheckboxSetFilterOption } from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import PageHeader from '../../components/PageHeader';
import ReportDataStatus from '../../components/reports/ReportDataStatus';
import { reportFilterMenuProps } from '../../components/reports/ReportLayout';
import ServerDataGrid, { EnhancedColDef, type ColumnLayoutStamp, type ListRequest } from '../../components/ServerDataGrid';
import { SELECT_CELL_STYLE } from '../../components/bulk-edit/bulkSelection';
import { KanapDialog, PropertyRow } from '../../components/design';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import { RelationRef } from '../../components/workspace/RelationsTable';
import { useFeatures } from '../../config/FeaturesContext';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate } from '../../lib/dateFormat';
import { getWithListContext, parseListFilters } from '../../lib/listContext';
import { oneLine } from '../../lib/oneLineText';
import { drawerMenuItemSx, drawerSelectSx, inlineControlSx, viewTabsSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { SOFTWARE_KINDS, type SoftwareKind } from '../../utils/softwareKind';
import { otherApplications, softwareName, softwareRecord, softwareText } from '../../utils/softwareRecord';
import { getDotColor } from '../../utils/statusColors';
import { downloadBlob, extractFilenameFromDisposition } from '../../utils/downloadBlob';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../components/csv/exportFormat';
import { screenLanguage } from '../../components/csv/readings';
import ForbiddenPage from '../ForbiddenPage';
import {
  DoubtMark,
  EPSS_HOME,
  ExploitedBadge,
  SEVERITY_FILTER_VALUES,
  ScoreSourceMark,
  SeverityCell,
  formatCvssScore,
  MATCH_VALUES,
  matchValueKey,
  MatchCell,
  sourceBadgeHint,
  SourceBadges,
  VULNERABILITY_STATES,
  VulnerabilityStateCell,
  exploitationSources,
  formatEpssCell,
  formatEpssPercent,
  formatEpssPercentInput,
  parseEpssPercent,
  hasExploitationData,
  groupApplications,
  isDirectServer,
  isInDoubt,
  verdictText,
  versionText,
  type VulnerabilityDetail,
  type VulnerabilityGridRow,
  type VulnerabilityState,
  type VulnerabilityVersion,
} from './vulnerabilities/vulnerabilityTypes';
import { ExactNumberMark, InstalledVersion, exactNumber, installedVersions } from './vulnerabilities/ExactNumberMark';
import {
  DetailBlock, RecordLink, detailCloseButtonSx, detailDrawerBodySx, detailDrawerHeaderSx, detailDrawerPaperSx, detailDrawerShellSx, listSx, quietSx,
  SoftwareLink,
} from './vulnerabilities/detailParts';
import { APPLICATION_MARKS, ApplicationNames, ServerNames, useTopCriticality, type ApplicationMark } from './vulnerabilities/ReachNames';
import { CannotLookUp, NotVerifiedLine, NotVerifiedPanel, unverifiedFromSearch, type NotVerified, type NotVerifiedKind, type SoftwareWithoutIdentifier } from './vulnerabilities/NotVerified';
import { OutOfAlertsLine, UPDATE_OUTCOMES, UpdateCvesPanel, UpdateSummaryLine, type UpdateFigures, type UpdateOutcome } from './vulnerabilities/UpdateSummary';
import { UPDATE_ACTIONS, UPDATES_ENDPOINT, UpdateDetailPanel, hiddenFilters, updateColumns, updateName, type VulnerabilityUpdate } from './vulnerabilities/VulnerabilityUpdates';
import { useSearching } from './vulnerabilities/useSearching';
import { describeFeedAges, describeMatch, groupMatchesByCpe, nvdState, type FeedSourceStatus, type KadratisMatch } from './vulnerabilities/feedText';
import { reservedKey } from './vulnerabilities/linuxPackages';

const ENDPOINT = '/vulnerabilities';

/** The filters the page opens on, with no link: rows to review. Reset filters goes back to them. */
const OPENING_FILTER_MODEL: Record<string, unknown> = {
  state: { filterType: 'set', values: ['to_review'] },
};

/** Exploited first, in both views. Stable: the grid reads it again when it changes. */
const OPENING_SORT = { field: 'exploited', direction: 'DESC' } as const;

/** A list row: one software, version and CVE (`GET /vulnerabilities`). */
export type VulnerabilityRow = VulnerabilityGridRow;

/**
 * The grid's filter model from the address: "to review" unless `state` says otherwise (`all`: every
 * state); `editor`, `technology` (`TEC-n`, `UTI-n`), `kind` (one or more of `SOFTWARE_KINDS`, separated by commas), `version` (a label, `none`: not recorded) and `severity`
 * as set filters, as `match` (`MATCH_VALUES`: `ruled_out` and `no_longer_matches` for a row that no
 * longer matches, which the assistant links to); `q` on the CVE id when it is a whole one; `period` (days) on the publication date; `asset` (`AST-n` or id)
 * and `application` (`APP-n` or id) on the Servers and Applications columns. These are the entries
 * from the technologies, assets and applications lists, the records, the home tile and the emails.
 */
export function filterModelFromSearch(search: string): Record<string, unknown> {
  const params = new URLSearchParams(search);
  const model: Record<string, unknown> = {};
  const set = (values: Array<string | null>) => ({ filterType: 'set', values });
  const state = params.get('state') ?? (digestFromSearch(search) ? 'all' : null);
  if (state !== 'all') model.state = set([(VULNERABILITY_STATES as readonly string[]).includes(state ?? '') ? state! : 'to_review']);
  const editor = params.get('editor');
  if (editor) model.editor = set([editor]);
  const technology = params.get('technology');
  if (technology) model.technology = set([technology]);
  const kinds = (params.get('kind') ?? '').split(',').filter((value) => (SOFTWARE_KINDS as readonly string[]).includes(value));
  if (kinds.length > 0) model.kind = set(kinds);
  const version = params.get('version');
  if (version) model.version = set([version === 'none' ? null : version]);
  const severity = params.get('severity');
  if (severity && (SEVERITY_FILTER_VALUES as readonly string[]).includes(severity)) model.severity = set([severity]);
  const match = params.get('match');
  if (match && (MATCH_VALUES as readonly string[]).includes(match)) model.match = set([match]);
  for (const kind of SUBJECT_KINDS) {
    const subject = subjectValue(params.get(kind));
    if (subject) model[kind] = set([subject]);
  }
  // Any other text is the quick filter's own, which the grid reads from the address: on the CVE id it finds nothing.
  const q = params.get('q')?.trim();
  if (q && /^CVE-\d{4}-\d{4,}$/i.test(q)) model.cve_id = { filterType: 'text', type: 'contains', filter: q };
  // `period=<days>` (the emails' link): as the email, from now less that many days, in UTC. The
  // filter takes days: "after" the day before that instant's day, so every CVE of the email shows.
  const period = Number(params.get('period'));
  if (Number.isInteger(period) && period > 0 && period <= 3650) {
    const DAY = 24 * 60 * 60 * 1000;
    const since = new Date(Date.now() - period * DAY);
    const dayBefore = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()) - DAY);
    model.published_at = { filterType: 'date', type: 'greaterThan', dateFrom: `${dayBefore.toISOString().slice(0, 10)} 00:00:00`, dateTo: null };
  }
  return model;
}

export type SubjectKind = 'asset' | 'application';
const SUBJECT_KINDS: readonly SubjectKind[] = ['asset', 'application'];

/**
 * The value an asset or application of the address takes in its column filter: a business
 * reference (`AST-n`, `APP-n`) in capitals, an id in lower case, as the options carry them.
 */
function subjectValue(raw: string | null): string | null {
  const ref = raw?.trim();
  if (!ref) return null;
  return /^[a-z]+-\d+$/i.test(ref) ? ref.toUpperCase() : ref.toLowerCase();
}

/** An option of the Servers or Applications column filter (`GET /vulnerabilities/filter-values`). */
export type SubjectOption = { id: string; reference: string | null; name: string };

/** The name of an asset or application the options do not hold, `null` when unreadable. */
async function subjectName(kind: SubjectKind, ref: string): Promise<string | null> {
  const path = kind === 'asset'
    ? (/^AST-\d+$/i.test(ref) ? `/assets/by-ref/${encodeURIComponent(ref)}` : `/assets/${encodeURIComponent(ref)}`)
    : `/applications/${encodeURIComponent(ref)}`;
  try {
    return (await api.get<{ name?: string | null }>(path)).data?.name || null;
  } catch {
    return null;
  }
}

/**
 * The values of the Servers or Applications column filter: the subjects with a vulnerability that
 * counts, by name only, searched by name or reference (`keywords`). The value is the reference (the
 * id of a subject without one), as the links write it. A value the column holds outside them (a
 * link from a record whose rows are all handled) is listed first, by its name.
 */
async function subjectFilterValues(kind: SubjectKind, context: any): Promise<CheckboxSetFilterOption[]> {
  const res = await api.get<Partial<Record<SubjectKind, SubjectOption[]>>>(`${ENDPOINT}/filter-values`, { params: { fields: kind } });
  const list = Array.isArray(res.data?.[kind]) ? res.data![kind]! : [];
  const options = list.map((option) => ({ value: option.reference ?? option.id, label: option.name, keywords: option.reference ?? '' }));
  const known = new Set(options.map((option) => option.value.toUpperCase()));
  const chosen: unknown[] = context?.getQueryState?.()?.filters?.[kind]?.values ?? [];
  const missing = chosen.filter((value): value is string => typeof value === 'string' && !known.has(value.toUpperCase()));
  const extra = await Promise.all(missing.map(async (value) => {
    const byId = list.find((option) => option.id.toUpperCase() === value.toUpperCase());
    return { value, label: byId?.name ?? (await subjectName(kind, value)) ?? value, keywords: value };
  }));
  return [...extra, ...options];
}

/** `estate=1` on the address: only the CVE touching the estate, as the home tile counts them. */
export function estateFromSearch(search: string): boolean {
  return new URLSearchParams(search).get('estate') === '1';
}

/** `digest=<id>` on the address (an email's button): only the vulnerabilities that email announced, in every state. */
export function digestFromSearch(search: string): string | null {
  return new URLSearchParams(search).get('digest')?.trim() || null;
}

/** What the list opens on from the updates: one of their totals, or the CVE none of them counts, all of their rows being out of the alerts. */
type ListedOutcome = UpdateOutcome | typeof OUT_OF_ALERTS;
const OUT_OF_ALERTS = 'out_of_alerts';

/** `outcome=<total>` on the address: the CVE one of the totals of the updates counts, where no update closes them. The updates themselves do not read it. */
export function outcomeFromSearch(search: string): ListedOutcome | null {
  const value = new URLSearchParams(search).get('outcome');
  return [...UPDATE_OUTCOMES, OUT_OF_ALERTS].find((outcome): outcome is ListedOutcome => outcome === value) ?? null;
}

/** `action=<what to do>` beside `outcome`: the updates that total was counted on, comma separated. */
export function actionsFromSearch(search: string): string[] {
  return (new URLSearchParams(search).get('action') ?? '').split(',').filter((value) => (UPDATE_ACTIONS as readonly string[]).includes(value));
}

/** `cve=<id>` on the address (a CVE named in an email): its panel opens with the page. */
export function cveFromSearch(search: string): string | null {
  const cve = new URLSearchParams(search).get('cve')?.trim().toUpperCase() ?? '';
  return /^CVE-\d{4}-\d{4,}$/.test(cve) ? cve : null;
}

/** What an address may hold and still ask for no filter: the sort is written by the lists themselves. */
const NOT_FILTERS = new Set(['view', 'sort', 'unverified']);

/**
 * The updates to make, or the vulnerabilities one by one (`view=updates`, `view=list`). Without a view, the page
 * opens on the updates, and an address with filters (an email already sent, a record, the assistant) on the list it was written for.
 */
export function updatesFromSearch(search: string): boolean {
  const params = new URLSearchParams(search);
  const view = params.get('view');
  if (view === 'updates' || view === 'list') return view === 'updates';
  return Array.from(params.keys()).every((key) => NOT_FILTERS.has(key));
}

const mentionRemoveSx = { fontSize: 13, verticalAlign: 'baseline' } as const;

/** "In use in the estate · remove", or "Announced by one email · remove", its meaning in a tooltip. */
function AddressMention({ filter, name = `${filter}Filter`, also, onRemove }: { filter: 'estate' | 'digest' | 'outcome'; name?: string; also?: string; onRemove: () => void }) {
  const { t } = useTranslation('it');
  return (
    <Box component="span" data-testid={`vulnerabilities-${filter}`}>
      <Tooltip title={t(`pages.vulnerabilities.${name}.hint`)}>
        <span>{[t(`pages.vulnerabilities.${name}.label`), also].filter(Boolean).join(' · ')}</span>
      </Tooltip>
      {' · '}
      <MLink component="button" type="button" underline="hover" onClick={onRemove} sx={mentionRemoveSx}>
        {t('pages.vulnerabilities.subjectFilter.remove')}
      </MLink>
    </Box>
  );
}

/** The filters without a control on screen, on one quiet line: the email and the estate of the address, and in the updates those of the other view's columns. */
function AddressFilterLine({ outcome, actions, onRemoveOutcome, digest, onRemoveDigest, estate, onRemoveEstate, columns = [], onRemoveColumns }: {
  outcome: ListedOutcome | null;
  /** What the updates had to do, when the total was counted under that filter. */
  actions: string[];
  onRemoveOutcome: () => void;
  digest: boolean;
  onRemoveDigest: () => void;
  estate: boolean;
  onRemoveEstate: () => void;
  columns?: string[];
  onRemoveColumns?: () => void;
}) {
  const { t } = useTranslation('it');
  if (!outcome && !digest && !estate && columns.length === 0) return null;
  return (
    <Typography component="div" sx={{ fontSize: 13, color: 'kanap.text.secondary', mb: 1, display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
      {outcome && (
        <AddressMention
          filter="outcome"
          name={`outcomeFilter.${outcome}`}
          also={actions.length > 0 ? t('pages.vulnerabilities.outcomeFilter.actions', { actions: actions.map((action) => t(`pages.vulnerabilities.updates.actions.${action}`)).join(', ') }) : undefined}
          onRemove={onRemoveOutcome}
        />
      )}
      {digest && <AddressMention filter="digest" onRemove={onRemoveDigest} />}
      {estate && <AddressMention filter="estate" onRemove={onRemoveEstate} />}
      {columns.length > 0 && (
        <Box component="span" data-testid="vulnerabilities-other-filters">
          {t('pages.vulnerabilities.updates.otherFilters', { columns: columns.join(', ') })}
          {' · '}
          <MLink component="button" type="button" underline="hover" onClick={onRemoveColumns} sx={mentionRemoveSx}>
            {t('pages.vulnerabilities.subjectFilter.remove')}
          </MLink>
        </Box>
      )}
    </Typography>
  );
}

export type AlertsFilter = 'included' | 'excluded' | 'all';

/** `alerts` on the address: when it is absent or unknown, all with an email's vulnerabilities, else included. */
export function alertsFromSearch(search: string): AlertsFilter {
  const value = new URLSearchParams(search).get('alerts');
  if (value === 'included' || value === 'excluded' || value === 'all') return value;
  return digestFromSearch(search) ? 'all' : 'included';
}

/** `exploited=1` on the address. Any other value leaves the shortcut off, and the API then receives no `exploited`. */
export function exploitedOnlyFromSearch(search: string): boolean {
  return new URLSearchParams(search).get('exploited') === '1';
}

/** `application_marks` on the address: the applications at the highest criticality, those open to the Internet, or both. An unknown one is left out. */
export function applicationMarksFromSearch(search: string): ApplicationMark[] {
  const asked = (new URLSearchParams(search).get('application_marks') ?? '').split(',');
  return APPLICATION_MARKS.filter((mark) => asked.includes(mark));
}

/**
 * EPSS filter: the user types a percentage (`90` is 90%). The model keeps the probability from 0 to 1,
 * which is what the API compares with the stored ratio. A column's filterParams replace the grid's
 * number operators, so the whole set is named here. The text field accepts a comma or a dot.
 */
const EPSS_FILTER_PARAMS = {
  suppressAndOrCondition: true,
  maxNumConditions: 1,
  buttons: ['clear'],
  filterOptions: ['greaterThanOrEqual'],
  defaultOption: 'greaterThanOrEqual',
  allowedCharPattern: '\\d\\,\\.',
  numberParser: (text: string | null) => parseEpssPercent(text),
};

/** A relative publication window. Absent or unknown reads as every date. Distinct from `period` (the emails' link). */
export const PUBLISHED_PERIODS = ['7d', '30d', '90d', '1y', 'older1y'] as const;
export type PublishedPeriod = 'all' | (typeof PUBLISHED_PERIODS)[number];

/** `published` on the address stays relative, so a saved link keeps meaning "the last 30 days". */
export function publishedFromSearch(search: string): PublishedPeriod {
  const value = new URLSearchParams(search).get('published');
  return (PUBLISHED_PERIODS as readonly string[]).includes(value ?? '') ? (value as PublishedPeriod) : 'all';
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `day` (YYYY-MM-DD) shifted by calendar days and years, in UTC. */
function shiftUtcDay(day: string, days: number, years = 0): string {
  const [year, month, date] = day.split('-').map(Number);
  return utcDay(new Date(Date.UTC(year + years, month - 1, date + days)));
}

/**
 * Inclusive `from` and `to` for the publication date (`GET /vulnerabilities` keeps both days), from
 * the UTC day of `now`. Less than N days covers exactly N days, today included (`from` is N - 1 days
 * back). Less than a year starts the day after the anniversary; more than a year stops on it and
 * sends no `from`, so the two share no day and miss none. All sends neither.
 */
export function publishedRange(period: PublishedPeriod, now = new Date()): { from?: string; to?: string } {
  if (period === 'all') return {};
  const today = utcDay(now);
  const anniversary = shiftUtcDay(today, 0, -1);
  if (period === 'older1y') return { to: anniversary };
  const from = period === '1y' ? shiftUtcDay(anniversary, 1) : shiftUtcDay(today, 1 - Number(period.slice(0, -1)));
  return { from, to: today };
}

/** The list's parameters, without its paging, for the export and the change in bulk. */
function scopeParams(request: ListRequest | null): Record<string, unknown> {
  const { page: _page, limit: _limit, ...rest } = (request?.params ?? {}) as Record<string, unknown>;
  return rest;
}

/** The Type column asks for the utilities alone. */
function onlyUtilities(filters: unknown): boolean {
  try {
    const values = (typeof filters === 'string' ? JSON.parse(filters) : filters)?.kind?.values;
    return Array.isArray(values) && values.length === 1 && values[0] === 'utility';
  } catch {
    return false;
  }
}

/** The same list query for the rows kept out of the alerts. One row is enough to know they exist. */
function excludedProbeOf(request: ListRequest): Record<string, unknown> {
  const { alerts: _alerts, ...rest } = scopeParams(request);
  return { ...rest, alerts: 'excluded', page: 1, limit: 1 };
}

/** What the filters of the updates say of the exploited vulnerabilities that are out of the alerts everywhere: no total counts them. */
function exploitedOutOfAlertsOf(request: ListRequest): Record<string, unknown> {
  const { target: _target, ...filters } = parseListFilters(String(request.params?.filters ?? '')) ?? {};
  return { ...excludedProbeOf(request), exploited: 'yes', outcome: OUT_OF_ALERTS, filters: JSON.stringify({ ...filters, ...OPENING_FILTER_MODEL }) };
}

/** Long-form description, off the drawer surface in light and dark. */
const detailDescriptionSx = {
  bgcolor: 'kanap.bg.composer',
  border: '1px solid',
  borderColor: 'kanap.border.default',
  borderRadius: '8px',
  px: 2,
  py: 1.75,
} as const;

const versionRowSx = {
  display: 'grid',
  gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) 150px minmax(0, 1.15fr)' },
  columnGap: 1,
  rowGap: 1,
  alignItems: 'center',
} as const;

const versionCellSx = {
  minHeight: 32,
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
} as const;

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <MLink href={href} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontSize: 13 }}>
      {children}
    </MLink>
  );
}

/** The count line when some of the rows stay out of the alerts. */
function inAlertsLine(
  total: number,
  alerting: number | undefined,
  t: (key: string, opts: { count: number; alerting: number }) => string,
  key: string,
): string | null {
  if (alerting == null || alerting === total) return null;
  return t(key, { count: total, alerting });
}

/**
 * The state and the note of one technology version for a CVE: a member changes them in place
 * (`PATCH /technologies/:id/vulnerabilities/:cveId`, the state on change, the note on blur).
 */
function VersionStateRow({ technologyId, cveId, version, servers, canEdit, onSaved }: {
  technologyId: string;
  cveId: string;
  version: VulnerabilityVersion;
  /** The servers it is installed on: a state holds for all of them. */
  servers: number;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [note, setNote] = useState(() => oneLine(version.note ?? ''));
  const [failed, setFailed] = useState(false);
  useEffect(() => { setNote(oneLine(version.note ?? '')); }, [version.note]);
  // The exact number in place stands for its version when it is the only one; several are listed under it.
  const installed = version.version_label == null ? null : installedVersions(version.version_label, version.numbers, t);
  const label = installed?.all.length === 1 ? installed.first : versionText(version, t);
  // A version out of the alerts reads quieter, as its servers and applications below; so does one that no longer matches.
  const excluded = version.alerts === false;
  const quiet = excluded || version.matching === false;
  const save = async (body: { state?: VulnerabilityState; note?: string | null }) => {
    setFailed(false);
    try {
      await api.patch(`/technologies/${technologyId}/vulnerabilities/${cveId}`, { ...body, technology_version_id: version.technology_version_id });
      onSaved();
    } catch {
      setFailed(true);
    }
  };
  return (
    <Box component="li" sx={versionRowSx}>
      <TextTooltip asChild title={excluded ? `${label} · ${t('pages.vulnerabilities.section.alerts.excluded')}` : label}>
        <Box
          sx={{
            ...versionCellSx,
            color: quiet ? 'kanap.text.tertiary' : version.potential ? 'kanap.text.secondary' : 'kanap.text.primary',
          }}
        >
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</Box>
        </Box>
      </TextTooltip>
      {canEdit ? (
        <TextField
          select
          variant="standard"
          value={version.state}
          onChange={(event) => void save({ state: event.target.value as VulnerabilityState })}
          SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.vulnerabilities.detail.stateOf', { version: label }) } }}
          sx={drawerSelectSx}
        >
          {VULNERABILITY_STATES.map((state) => (
            <MenuItem key={state} value={state} sx={drawerMenuItemSx}><VulnerabilityStateCell state={state} /></MenuItem>
          ))}
        </TextField>
      ) : (
        <Box sx={versionCellSx}><VulnerabilityStateCell state={version.state} /></Box>
      )}
      {canEdit ? (
        <TextField
          variant="standard"
          value={note}
          placeholder={t('pages.vulnerabilities.detail.notePlaceholder')}
          inputProps={{ 'aria-label': t('pages.vulnerabilities.detail.noteOf', { version: label }), maxLength: 4000 }}
          onChange={(event) => setNote(event.target.value)}
          onBlur={() => {
            // Leaving without typing writes nothing: the field shows the note on one line.
            if (note === oneLine(version.note ?? '')) return;
            const next = note.trim() || null;
            if (next !== (version.note ?? null)) void save({ note: next });
          }}
          sx={{ width: '100%' }}
        />
      ) : (
        <Box sx={{ ...versionCellSx, color: quiet ? 'kanap.text.tertiary' : 'kanap.text.primary' }}>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{oneLine(version.note ?? '')}</Box>
        </Box>
      )}
      {installed && installed.all.length > 1 && (
        <Typography data-testid="vulnerability-installed" sx={{ gridColumn: '1 / -1', mt: '-2px', fontSize: 12, color: 'kanap.text.secondary', overflowWrap: 'anywhere' }}>
          {t('pages.vulnerabilities.detail.installed', { list: installed.all.join(' · ') })}
        </Typography>
      )}
      {canEdit && servers > 0 && (
        <Typography data-testid="vulnerability-state-scope" sx={{ gridColumn: '1 / -1', mt: '-2px', fontSize: 12, color: 'kanap.text.tertiary' }}>
          {t(`pages.vulnerabilities.detail.${version.version_label == null ? 'stateScopeNoVersion' : 'stateScope'}`, { count: servers, version: version.version_label })}
        </Typography>
      )}
      {failed && (
        <Typography role="alert" sx={{ gridColumn: '1 / -1', fontSize: 12, color: 'kanap.text.secondary' }}>
          {t('pages.vulnerabilities.saveFailed')}
        </Typography>
      )}
      {version.reopened_for && version.state_changed_at && (
        <Typography data-testid="vulnerability-reopened" sx={{ gridColumn: '1 / -1', mt: '-2px', fontSize: 12, color: 'kanap.text.secondary' }}>
          {t('pages.vulnerabilities.detail.reopened', {
            date: formatShortDate(version.state_changed_at, locale),
            versions: version.reopened_for.map((name) => name ?? label).join(', '),
          })}
        </Typography>
      )}
      <VersionMatches version={version} label={label} />
    </Box>
  );
}

/** The vendor's page (https only) and the passage read there, as plain text: someone else wrote it. */
function VendorPassage({ match }: { match: KadratisMatch }) {
  const { t } = useTranslation('it');
  return (
    <>
      {match.source_url?.startsWith('https://') && (
        <>{' · '}<ExternalLink href={match.source_url}>{t('pages.vulnerabilities.feeds.why.vendor.link')}</ExternalLink></>
      )}
      {match.quote.trim() && (
        <Box component="q" data-testid="vendor-quote" sx={{ display: 'block', color: 'kanap.text.tertiary', overflowWrap: 'anywhere' }}>{match.quote.trim()}</Box>
      )}
    </>
  );
}

/**
 * Under a version: the feeds that matched it, who decided and since when, and "Why this row", which
 * lists each CPE once, with its distinct bounds: closed by default, open when the sources disagree
 * (their readings are what the person has to compare). Nothing on an answer that names no feed.
 */
function VersionMatches({ version, label }: { version: VulnerabilityVersion; label: string }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [open, setOpen] = useState(version.matching !== false && version.match_basis === 'sources_disagree');
  // The feeds that matched a row which no longer does say nothing of today.
  const sources = version.matching === false ? [] : version.match_sources ?? [];
  const matches = version.matches ?? [];
  const verdict = verdictText(version, t, locale);
  if (sources.length === 0 && matches.length === 0 && !verdict) return null;
  const shown = groupMatchesByCpe(matches);
  const listId = `why-${version.id}`;
  return (
    <Box sx={{ gridColumn: '1 / -1', minWidth: 0, mt: '-2px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: '2px', minWidth: 0 }}>
        <SourceBadges sources={sources} />
        {verdict && (
          <Typography data-testid="vulnerability-verdict" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{verdict}</Typography>
        )}
        <ExactNumberMark row={version} />
        {matches.length > 0 && (
          <MLink
            component="button"
            type="button"
            underline="hover"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={t('pages.vulnerabilities.feeds.why.toggleOf', { version: label })}
            onClick={() => setOpen((value) => !value)}
            sx={{ fontSize: 12, color: 'kanap.text.secondary', '&:hover': { color: 'primary.main' } }}
          >
            {t('pages.vulnerabilities.feeds.why.toggle')}
          </MLink>
        )}
      </Box>
      {open && (
        <Box component="ul" id={listId} sx={{ ...listSx, mt: 0.5, fontSize: 12, color: 'kanap.text.secondary' }}>
          {shown.map((match, index) => (
            <li key={`${match.source}:${index}`}>
              {t('pages.vulnerabilities.feeds.why.line', { source: t(`pages.vulnerabilities.feeds.why.sourceName.${match.source}`), text: describeMatch(match, t, label) })}
              {match.source === 'kadratis' && <VendorPassage match={match} />}
            </li>
          ))}
        </Box>
      )}
    </Box>
  );
}

/** The NVD status and the publisher's record of a CVE, in two lines at most. */
function FeedSourcesBlock({ detail }: { detail: VulnerabilityDetail }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const record = detail.record ?? null;
  const day = (value: string | null) => (value ? formatShortDate(value, locale) : '');
  const recordParts: string[] = [];
  if (record) {
    const published = day(record.published_at);
    if (record.assigner && published) recordParts.push(t('pages.vulnerabilities.feeds.record.publishedBy', { assigner: record.assigner, date: published }));
    else if (record.assigner) recordParts.push(t('pages.vulnerabilities.feeds.record.publishedByOnly', { assigner: record.assigner }));
    else if (published) recordParts.push(t('pages.vulnerabilities.feeds.record.publishedOn', { date: published }));
    const updated = day(record.updated_at);
    if (updated) recordParts.push(t('pages.vulnerabilities.feeds.record.updatedOn', { date: updated }));
  }
  return (
    <DetailBlock title={t('pages.vulnerabilities.feeds.title')} divided>
      <Box data-testid="vulnerability-feeds" sx={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
          <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.feeds.nvdLabel')}</Box>
          {' '}
          <Box component="span" data-nvd-state={nvdState(detail.nvd_status)}>
            {t(`pages.vulnerabilities.feeds.nvdStatus.${nvdState(detail.nvd_status)}`)}
          </Box>
          {' · '}
          <ExternalLink href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(detail.cve_id)}`}>
            {t('pages.vulnerabilities.feeds.nvdLink')}
          </ExternalLink>
        </Typography>
        {record && (
          <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
            <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.feeds.record.label')}</Box>
            {' '}
            {recordParts.length > 0 ? recordParts.join(', ') : t('pages.vulnerabilities.feeds.record.available')}
            {' · '}
            <ExternalLink href={`https://www.cve.org/CVERecord?id=${encodeURIComponent(detail.cve_id)}`}>
              {t('pages.vulnerabilities.feeds.record.link')}
            </ExternalLink>
          </Typography>
        )}
      </Box>
    </DetailBlock>
  );
}

type FeedSources = Partial<Record<'items' | 'signals' | 'distributions', FeedSourceStatus[]>> & {
  /** Only when the last run could not compare the sources with this workspace. */
  comparison?: FeedSourceStatus | null;
};

/**
 * What the last run could not do for this workspace, then the NVD, CVE.org, the exploitation catalogues and the Linux distributions read, in that order. A
 * missing answer shows no line.
 */
function feedAgeItems(data: FeedSources | undefined): FeedSourceStatus[] | null {
  if (!data || !Array.isArray(data.items)) return null;
  return [...(data.comparison ? [data.comparison] : []), ...data.items, ...(Array.isArray(data.signals) ? data.signals : []), ...(Array.isArray(data.distributions) ? data.distributions : [])];
}

/**
 * How fresh the data of each feed is: an information icon beside the title, whose tooltip gives one
 * line per source. A feed that is off is left out. A source whose data is too old, whose last read failed or that was
 * never read shows beside the icon in the warning color: the sentence of the source, or how many sources when there are
 * several, named in the tooltip. EPSS gives the day of its scores. `failed`: their state itself could not be read.
 */
export function FeedAge({ items, failed = false }: { items: FeedSourceStatus[] | null | undefined; failed?: boolean }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const mode = useTheme().palette.mode;
  const described = describeFeedAges(items, t, locale);
  if (!described && !failed) return null;
  const { text, warnings } = described ?? { text: null, warnings: [t('pages.vulnerabilities.feeds.age.unknown')] };
  return (
    <Box data-testid="vulnerability-feed-age" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      {text && <InfoHint text={[...warnings, text].join('\n')} />}
      {warnings.length > 0 && (
        <Box
          component="span"
          role="status"
          data-feed-warning=""
          sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: 12, color: getDotColor('warning', mode), minWidth: 0 }}
        >
          <WarningAmberOutlined aria-hidden sx={{ fontSize: 14, flexShrink: 0 }} />
          {warnings.length === 1 ? warnings[0] : t('pages.vulnerabilities.feeds.age.warnings', { count: warnings.length })}
        </Box>
      )}
    </Box>
  );
}

/** A quiet text button of the panel ("See more", "Also show..."): secondary, teal on hover. */
const panelToggleSx = { fontSize: 12, color: 'kanap.text.secondary', textAlign: 'left', '&:hover': { color: 'primary.main' } } as const;

/**
 * The summary, cut at three lines. "See more" shows only when the text really overflows, measured
 * again when the text changes; "See less" cuts it again.
 */
function ClampedSummary({ text }: { text: string }) {
  const { t } = useTranslation('it');
  const ref = useRef<HTMLParagraphElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => { setExpanded(false); }, [text]);
  useLayoutEffect(() => {
    // Measured while cut: the full height beyond the three visible lines.
    if (expanded) return;
    const el = ref.current;
    setOverflows(el != null && el.scrollHeight > el.clientHeight + 1);
  }, [text, expanded]);
  return (
    <>
      <Typography
        ref={ref}
        data-testid="vulnerability-summary"
        sx={{
          fontSize: 14,
          lineHeight: 1.6,
          color: 'kanap.text.primary',
          ...(expanded ? {} : { display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }),
        }}
      >
        {text}
      </Typography>
      {overflows && (
        <MLink
          component="button"
          type="button"
          underline="hover"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          sx={{ ...panelToggleSx, mt: 0.5 }}
        >
          {t(expanded ? 'pages.vulnerabilities.detail.seeLess' : 'pages.vulnerabilities.detail.seeMore')}
        </MLink>
      )}
    </>
  );
}

/**
 * The servers or applications of the panel, direct ones first. Those reached through another asset
 * stay hidden behind a text button, and show after a soft rule under their own small heading.
 */
function DirectFirstList<T>({ direct, indirect, indirectCount, renderItem, noDirect, showKey, hideKey, testId }: {
  direct: T[];
  indirect: T[];
  /** Distinct servers or applications of the indirect part, for the button. */
  indirectCount: number;
  renderItem: (item: T, index: number) => React.ReactNode;
  noDirect: string;
  showKey: string;
  hideKey: string;
  testId: string;
}) {
  const { t } = useTranslation('it');
  const [showIndirect, setShowIndirect] = useState(false);
  const groupId = `${testId}-indirect`;
  return (
    <Box data-testid={testId}>
      {direct.length > 0 ? (
        <Box component="ul" sx={listSx}>{direct.map(renderItem)}</Box>
      ) : (
        <Typography sx={quietSx}>{noDirect}</Typography>
      )}
      {indirect.length > 0 && (
        <MLink
          component="button"
          type="button"
          underline="hover"
          aria-expanded={showIndirect}
          aria-controls={showIndirect ? groupId : undefined}
          onClick={() => setShowIndirect((value) => !value)}
          sx={{ ...panelToggleSx, mt: 0.75 }}
        >
          {t(showIndirect ? hideKey : showKey, { count: indirectCount })}
        </MLink>
      )}
      {showIndirect && indirect.length > 0 && (
        <Box id={groupId} data-indirect="" sx={{ mt: 1, pt: 1, borderTop: '1px solid', borderColor: 'kanap.border.soft' }}>
          <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary', mb: 0.5 }}>{t('pages.vulnerabilities.detail.indirect')}</Typography>
          <Box component="ul" sx={listSx}>{indirect.map(renderItem)}</Box>
        </Box>
      )}
    </Box>
  );
}

function DetailHeader({ cveId, detail, onClose }: {
  cveId: string;
  detail?: VulnerabilityDetail;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const sources = detail ? exploitationSources(detail) : [];
  return (
    <Stack direction="row" alignItems="flex-start" justifyContent="space-between" sx={detailDrawerHeaderSx}>
      <Box sx={{ minWidth: 0, pt: '2px' }}>
        <Typography component="h2" sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 14, fontWeight: 500, color: 'kanap.text.primary', lineHeight: 1.3 }}>
          {cveId}
        </Typography>
        {detail && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', mt: 0.5, minWidth: 0, flexWrap: 'wrap' }}>
            <SeverityCell severity={detail.severity} score={detail.cvss_score} />
            <ScoreSourceMark source={detail.score_source} />
            {(detail.exploited || sources.length > 0) && <ExploitedBadge row={detail} />}
          </Box>
        )}
      </Box>
      <IconButton aria-label={t('pages.vulnerabilities.panel.close')} onClick={onClose} sx={detailCloseButtonSx}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Stack>
  );
}

/**
 * One CVE in the side panel: its state per technology version first, where it is changed, then
 * what it says, its feeds, its exploitation, and the servers and applications it touches.
 */
function VulnerabilityDetailPanel({ cveId, canEdit, onClose, onChanged }: {
  cveId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['vulnerabilities', 'detail', cveId],
    queryFn: async () => (await api.get<VulnerabilityDetail>(`${ENDPOINT}/${encodeURIComponent(cveId)}`)).data,
  });
  const d = detail.data;
  const sources = d ? exploitationSources(d) : [];
  const epssKnown = d != null && d.epss != null && Number.isFinite(Number(d.epss));
  const serversLine = d ? inAlertsLine(d.servers, d.alerting?.servers, t, 'pages.vulnerabilities.detail.serversInAlerts') : null;
  const applicationsLine = !d || d.applications == null
    ? null
    : inAlertsLine(d.applications, d.alerting?.applications, t, 'pages.vulnerabilities.detail.applicationsInAlerts');
  const packages = d?.packages ?? [];
  const indirectServers = d ? d.servers_list.filter((server) => !isDirectServer(server)) : [];
  // One line per application and technology version, whatever the number of servers that bring it.
  const applicationGroups = d?.applications_list ? groupApplications(d.applications_list) : null;
  // What is installed there: the exact number, or the version, which says so where the others have a number or the fix may be in place.
  const versionKey = (technology: string, version: string | null) => `${technology}\u0000${version ?? ''}`;
  const unnumbered = new Set((d?.technologies ?? []).flatMap((tech) => tech.versions
    .filter(({ numbers, may_be_fixed }) => numbers?.unknown && (numbers.total > 0 || may_be_fixed)).map((one) => versionKey(tech.name, one.version_label))));
  const installedOn = (one: { technology_name: string; version_label: string | null; installed_version?: string | null }) => {
    if (one.version_label == null) return versionText(one, t);
    if (one.installed_version) return exactNumber(one.version_label, one.installed_version);
    return unnumbered.has(versionKey(one.technology_name, one.version_label)) ? t('pages.vulnerabilities.exactNumber.without', { version: one.version_label }) : one.version_label;
  };
  const showDescription = Boolean(d && (d.summary || d.cvss_vector || d.reference_urls.length > 0));
  const showExploitation = Boolean(d && hasExploitationData(d));
  // The panel stays open; the grid, which does not read react-query, is refreshed by its caller.
  const onSaved = () => {
    void queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
    onChanged?.();
  };
  return (
    <>
      <DetailHeader cveId={cveId} detail={d} onClose={onClose} />
      <Box sx={detailDrawerBodySx}>
        {!d ? (
          <ReportDataStatus loading={detail.isLoading} error={detail.isError} onRetry={() => void detail.refetch()} />
        ) : (
    <Box data-testid="vulnerability-detail">
      {packages.length > 0 && (
        <DetailBlock title={t('pages.vulnerabilities.packages.title')}>
          <Box component="ul" sx={{ ...listSx, gap: '6px', mb: d.technologies.length > 0 ? 2 : 0 }} data-testid="vulnerability-packages">
            {packages.map((line) => (
              <li key={line.id}>
                {`${line.name} ${line.installed_version}`}
                <Box component="span" sx={{ color: 'kanap.text.secondary' }}>
                  {[
                    line.release,
                    t(`pages.vulnerabilities.packages.outcome.${line.outcome === 'reserved' ? reservedKey(line.release) : line.outcome === 'to_confirm' && !line.target_version ? 'toConfirmOnly' : line.outcome}`, { version: line.outcome === 'reserved' ? line.reserved_version : line.target_version }),
                    line.servers > 0 || !line.containers ? t('pages.vulnerabilities.packages.servers', { count: line.servers }) : null,
                    line.containers ? t('pages.vulnerabilities.packages.containers', { count: line.containers }) : null,
                  ].filter(Boolean).map((text) => ` · ${text}`).join('')}
                </Box>
              </li>
            ))}
          </Box>
        </DetailBlock>
      )}
      {(d.technologies.length > 0 || packages.length === 0) && (
      <DetailBlock title={t('pages.vulnerabilities.detail.versions')}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {d.technologies.map((tech) => (
            <Box key={tech.technology_id}>
              <Box sx={{ mb: 0.5 }}>
                <SoftwareLink record={softwareRecord({ id: tech.technology_id, kind: tech.kind, reference: tech.reference, name: tech.name }, tech.software_of)} />
              </Box>
              <Box component="ul" sx={{ ...listSx, gap: '6px' }}>
                {tech.versions.map((version) => (
                  <VersionStateRow
                    key={version.id}
                    technologyId={tech.technology_id}
                    cveId={d.cve_id}
                    version={version}
                    servers={new Set(d.servers_list.filter((server) => isDirectServer(server) && !server.is_cluster && server.technology_id === tech.technology_id && server.version_label === version.version_label).map((server) => server.asset_id)).size}
                    canEdit={canEdit}
                    onSaved={onSaved}
                  />
                ))}
              </Box>
            </Box>
          ))}
        </Box>
      </DetailBlock>
      )}
      {showDescription && (
        <DetailBlock divided>
          <Box sx={detailDescriptionSx}>
            {d.summary && <ClampedSummary text={d.summary} />}
            {d.cvss_vector && (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.primary', mt: d.summary ? 1 : 0 }}>
                <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.detail.vector')}</Box>
                {' '}
                <Box component="span" sx={{ fontFamily: MONO_FONT_FAMILY }}>{d.cvss_vector}</Box>
              </Typography>
            )}
            {d.reference_urls.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', mt: 1 }}>
                {d.reference_urls.slice(0, 6).map((url) => (
                  <ExternalLink key={url} href={url}>{url.replace(/^https?:\/\//, '').slice(0, 60)}</ExternalLink>
                ))}
              </Box>
            )}
          </Box>
        </DetailBlock>
      )}
      <FeedSourcesBlock detail={d} />
      {showExploitation && (
        <DetailBlock title={t('pages.vulnerabilities.detail.exploitation')} divided>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {sources.length > 0 && (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
                <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.detail.sources')}</Box>
                {' '}
                {sources.map((source) => t(source === 'cisa' ? 'pages.vulnerabilities.detail.sourceCisa' : 'pages.vulnerabilities.detail.sourceEu')).join(', ')}
              </Typography>
            )}
            {d.kev_added_at && (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
                <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.detail.kevAdded')}</Box>
                {' '}
                {formatShortDate(d.kev_added_at, locale)}
              </Typography>
            )}
            {d.kev_ransomware === true && (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{t('pages.vulnerabilities.exploited.ransomware')}</Typography>
            )}
            {epssKnown && (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
                <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.detail.epss')}</Box>
                {' '}
                {formatEpssCell(d.epss, d.epss_percentile, locale, t)}
                {d.epss_date ? ` ${t('pages.vulnerabilities.detail.epssOn', { date: formatShortDate(d.epss_date, locale) })}` : ''}
                {' · '}
                <ExternalLink href={EPSS_HOME}>{t('pages.vulnerabilities.detail.epssFirst')}</ExternalLink>
              </Typography>
            )}
            {(d.euvd_id || d.euvd_url) && (
              <Box>
                {d.euvd_id && (
                  <Typography sx={{ fontSize: 13, fontFamily: MONO_FONT_FAMILY, color: 'kanap.text.primary' }}>{d.euvd_id}</Typography>
                )}
                {d.euvd_url && (
                  <ExternalLink href={d.euvd_url}>{t('pages.vulnerabilities.detail.euvdLink')}</ExternalLink>
                )}
                <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.detail.euvdSource')}</Typography>
              </Box>
            )}
          </Box>
        </DetailBlock>
      )}
      <Box sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
        columnGap: 3,
        alignItems: 'start',
        mt: 3,
        pt: 3,
        borderTop: '1px solid',
        borderColor: 'kanap.border.soft',
        // One column on a phone: the two lists stay separate sections.
        '& > * + *': {
          borderTop: { xs: '1px solid', md: 'none' },
          borderColor: 'kanap.border.soft',
          mt: { xs: 3, md: 0 },
          pt: { xs: 3, md: 0 },
        },
      }}
      >
        <DetailBlock title={t('pages.vulnerabilities.detail.servers')}>
          {serversLine && <Typography sx={{ ...quietSx, mb: 0.5 }}>{serversLine}</Typography>}
          {d.servers_list.length === 0 ? (
            <Typography sx={quietSx}>{t('pages.vulnerabilities.detail.noServers')}</Typography>
          ) : (
            <DirectFirstList
              testId="vulnerability-servers"
              direct={d.servers_list.filter(isDirectServer)}
              indirect={indirectServers}
              indirectCount={new Set(indirectServers.map((server) => server.asset_id)).size}
              noDirect={t('pages.vulnerabilities.detail.noDirectServers')}
              showKey="pages.vulnerabilities.detail.showIndirectServers"
              hideKey="pages.vulnerabilities.detail.hideIndirectServers"
              renderItem={(server, index) => {
                const quiet = server.alerts === false;
                return (
                  <li key={`${server.asset_id}:${server.technology_id}:${index}`}>
                    <RecordLink to={`/it/assets/${server.reference || server.asset_id}`} quiet={quiet}>{server.name ?? server.reference ?? ''}</RecordLink>
                    <Box component="span" sx={{ color: quiet ? 'kanap.text.tertiary' : 'kanap.text.secondary' }}>
                      {' · '}{server.technology_name} {installedOn(server)}
                      {server.via_asset_name && <>{' · '}{t('pages.vulnerabilities.detail.via', { name: server.via_asset_name })}</>}
                    </Box>
                  </li>
                );
              }}
            />
          )}
        </DetailBlock>
        <DetailBlock title={t('pages.vulnerabilities.detail.applications')}>
          {applicationsLine && <Typography sx={{ ...quietSx, mb: 0.5 }}>{applicationsLine}</Typography>}
          {d.applications_list === null ? (
            <Typography sx={quietSx}>{t('pages.vulnerabilities.detail.applicationsHidden')}</Typography>
          ) : d.applications_list.length === 0 ? (
            <Typography sx={quietSx}>{t('pages.vulnerabilities.detail.noApplications')}</Typography>
          ) : (
            <DirectFirstList
              testId="vulnerability-applications"
              direct={applicationGroups!.direct}
              indirect={applicationGroups!.indirect}
              indirectCount={new Set(applicationGroups!.indirect.map((group) => group.application_id)).size}
              noDirect={t('pages.vulnerabilities.detail.noDirectApplications')}
              showKey="pages.vulnerabilities.detail.showIndirectApplications"
              hideKey="pages.vulnerabilities.detail.hideIndirectApplications"
              renderItem={(app) => {
                const quiet = app.alerts === false;
                const names = app.servers.map((server) => (server.via ? `${server.name} ${t('pages.vulnerabilities.detail.via', { name: server.via })}` : server.name));
                const shown = names.slice(0, 3).join(', ');
                const servers = names.length > 3 ? `${shown} ${t('pages.vulnerabilities.detail.moreServers', { count: names.length - 3 })}` : shown;
                return (
                  <li key={app.key}>
                    <RecordLink to={`/it/applications/${app.reference || app.application_id}`} quiet={quiet}>
                      {app.reference && <><RelationRef>{app.reference}</RelationRef>{' '}</>}
                      {app.name ?? ''}
                    </RecordLink>
                    <Box component="span" sx={{ color: quiet ? 'kanap.text.tertiary' : 'kanap.text.secondary' }}>
                      {' · '}{app.technology_name} {installedOn(app)}
                      {servers && <>{' · '}{servers}</>}
                    </Box>
                  </li>
                );
              }}
            />
          )}
        </DetailBlock>
      </Box>
    </Box>
        )}
      </Box>
    </>
  );
}

/**
 * The rows chosen for a change in bulk: the ticked rows (`all` false, `ids` the ticked ones), or every
 * row of the current filter, loaded or not (`all` true, `ids` the rows unticked since).
 */
type Selection = { all: boolean; ids: Set<string> };
const NO_SELECTION: Selection = { all: false, ids: new Set() };

type SelectionApi = { selection: Selection; count: number; toggleRow: (id: string) => void; toggleAll: () => void };
/** Read by the selection column's cells and header, which the grid renders inside the page. */
const SelectionContext = createContext<SelectionApi | null>(null);

const isSelected = (selection: Selection, id: string) => (selection.all ? !selection.ids.has(id) : selection.ids.has(id));
const checkboxSx = { p: 0.25 } as const;

/** A row's box in the selection column. */
function SelectRowCell({ data }: ICellRendererParams<VulnerabilityRow>) {
  const { t } = useTranslation('it');
  const api = useContext(SelectionContext);
  if (!data || !api) return null;
  return (
    <Checkbox
      size="small"
      sx={checkboxSx}
      checked={isSelected(api.selection, data.id)}
      onChange={() => api.toggleRow(data.id)}
      inputProps={{ 'aria-label': t('pages.vulnerabilities.selection.row', { cve: data.cve_id, technology: softwareName(softwareRecord(data.technology, data.software_of)), version: data.version ?? t('pages.vulnerabilities.versionNone') }) }}
    />
  );
}

/** The selection column's header: every row of the current filter, loaded or not; again to clear. */
function SelectAllHeader() {
  const { t } = useTranslation('it');
  const api = useContext(SelectionContext);
  if (!api) return null;
  const whole = api.selection.all && api.selection.ids.size === 0;
  return (
    <Checkbox
      size="small"
      sx={checkboxSx}
      checked={whole}
      indeterminate={!whole && api.count > 0}
      onChange={api.toggleAll}
      inputProps={{ 'aria-label': t('pages.vulnerabilities.selection.all') }}
    />
  );
}

/** What a row concerns: the exact numbers in place, else the version, or "Not recorded" (potentially concerned) in quiet text. */
function VersionCell({ data, kadratisShown = false }: ICellRendererParams<VulnerabilityRow> & { kadratisShown?: boolean }) {
  const { t } = useTranslation('it');
  if (!data) return null;
  if (data.version != null) {
    return (
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%', ...levelCellSx }}>
        <InstalledVersion version={data.version} numbers={data.numbers} />
        <DoubtMark row={data} kadratisShown={kadratisShown} />
      </Box>
    );
  }
  return (
    <Tooltip title={t('pages.vulnerabilities.versionNoneHint')}>
      <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('pages.vulnerabilities.versionNone')}</Box>
    </Tooltip>
  );
}

/**
 * The change of state in bulk: a state and a common note for the selected rows, or for every row of
 * the current filter but the unticked ones; the count comes from a dry run before the change.
 */
function BulkStateDialog({ open, onClose, selection, request, onDone }: {
  open: boolean;
  onClose: () => void;
  selection: Selection;
  request: ListRequest | null;
  onDone: () => void;
}) {
  const { t } = useTranslation('it');
  const [state, setState] = useState<VulnerabilityState>('handled');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Each opening starts afresh: a note of the previous change never goes on the next rows.
  useEffect(() => {
    if (!open) return;
    setState('handled');
    setNote('');
    setError(null);
  }, [open]);
  const ids = useMemo(() => Array.from(selection.ids), [selection.ids]);
  // The count does not depend on the note: typing it counts nothing again.
  const scope = useMemo(() => ({
    state,
    ...(selection.all
      ? { all: true, filters: scopeParams(request), ...(ids.length > 0 ? { exclude_ids: ids } : {}) }
      : { ids }),
  }), [ids, request, selection.all, state]);
  const count = useQuery({
    queryKey: ['vulnerabilities', 'bulk-count', scope],
    queryFn: async () => (await api.post<{ rows: number; cves: number; changes: number; as_of: string }>(`${ENDPOINT}/bulk-state`, { ...scope, dry_run: true })).data,
    enabled: open,
    retry: false,
    // The previous count stays on screen while the next one runs.
    placeholderData: keepPreviousData,
  });
  const body = { ...scope, ...(note.trim() ? { note: note.trim() } : {}) };
  // The cap in the page's words; another refusal (400) by its own reason; anything else (busy,
  // network) is a failed count.
  const countError = count.error as any;
  const tooMany = count.isError && countError?.response?.data?.code === 'bulk_too_many';
  const refused = count.isError && !tooMany && countError?.response?.status === 400
    ? getApiErrorMessage(countError, t, t('pages.vulnerabilities.bulk.countFailed'))
    : null;
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // Only the rows of the count: a row found after it stays to review, and more rows than
      // counted is refused (409).
      await api.post(`${ENDPOINT}/bulk-state`, { ...body, as_of: count.data?.as_of, expected_rows: count.data?.rows });
      onDone();
    } catch (failure: any) {
      if (failure?.response?.status === 409) {
        setError(t('pages.vulnerabilities.bulk.changed'));
        void count.refetch();
      } else {
        setError(t('pages.vulnerabilities.bulk.failed'));
      }
    } finally {
      setSaving(false);
    }
  };
  return (
    <KanapDialog
      open={open}
      title={t('pages.vulnerabilities.bulk.title')}
      onClose={onClose}
      onSave={save}
      saveLabel={t('pages.vulnerabilities.bulk.save')}
      saveDisabled={!count.data || count.isPlaceholderData || count.isError || count.data.rows === 0 || (count.data.changes === 0 && note.trim() === '')}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <PropertyRow label={t('pages.vulnerabilities.bulk.state')}>
          <TextField
            select
            variant="standard"
            value={state}
            onChange={(event) => setState(event.target.value as VulnerabilityState)}
            SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.vulnerabilities.bulk.state') } }}
            sx={drawerSelectSx}
          >
            {VULNERABILITY_STATES.map((option) => (
              <MenuItem key={option} value={option} sx={drawerMenuItemSx}><VulnerabilityStateCell state={option} /></MenuItem>
            ))}
          </TextField>
        </PropertyRow>
        <PropertyRow label={t('pages.vulnerabilities.bulk.note')}>
          <TextField
            variant="standard"
            fullWidth
            value={note}
            placeholder={t('pages.vulnerabilities.detail.notePlaceholder')}
            inputProps={{ 'aria-label': t('pages.vulnerabilities.bulk.note'), maxLength: 4000 }}
            onChange={(event) => setNote(event.target.value)}
          />
        </PropertyRow>
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
          {selection.all
            ? ids.length > 0 ? t('pages.vulnerabilities.bulk.scopeAllBut', { count: ids.length }) : t('pages.vulnerabilities.bulk.scopeAll')
            : t('pages.vulnerabilities.bulk.scopeSelected', { count: ids.length })}
        </Typography>
        <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
          {tooMany
            ? t('pages.vulnerabilities.bulk.tooMany')
            : refused
              ? refused
              : count.isError
                ? t('pages.vulnerabilities.bulk.countFailed')
                : count.data
                  ? `${t('pages.vulnerabilities.bulk.count', { count: count.data.changes, rows: count.data.rows })} ${t('pages.vulnerabilities.bulk.countCves', { count: count.data.cves })}`
                  : t('pages.vulnerabilities.bulk.counting')}
        </Typography>
        <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
          {note.trim() === ''
            ? t('pages.vulnerabilities.bulk.noteKept')
            : t('pages.vulnerabilities.bulk.noteAll', { count: count.data?.rows ?? 0 })}
        </Typography>
        {error && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{error}</Typography>}
      </Stack>
    </KanapDialog>
  );
}

/** What an answer says beside its lines. */
type Said = {
  /** Updates: the technologies still to be looked up, when no update is listed. */
  notSearched: number;
  /** The software the filters name and nothing can be looked up for, when the list is empty. */
  withoutIdentifier: SoftwareWithoutIdentifier[];
  /** Updates: the CVE of the lines, by what the updates do of them. */
  figures: UpdateFigures | null;
  /** List: the CVE on Linux packages alone, the packages to update that have them, and the CVE of both together. */
  packageCves: number;
  packages: number;
  allCves: number;
};
const NOTHING_SAID: Said = { notSearched: 0, withoutIdentifier: [], figures: null, packageCves: 0, packages: 0, allCves: 0 };
function saidBy(answer: Record<string, unknown>): Said {
  const number = (key: string) => Number(answer[key] ?? 0);
  return {
    notSearched: number('not_searched'),
    withoutIdentifier: Array.isArray(answer.without_identifier) ? answer.without_identifier : [],
    figures: { cves: number('cves'), cves_partly_closed: number('cves_partly_closed'), cves_not_closed: number('cves_not_closed') },
    packageCves: number('packages_cves'),
    packages: number('packages_updates'),
    allCves: number('cves_total'),
  };
}

/** The whole CVE id a request is about, from its search or from the filter of its column. */
function askedCve(request: ListRequest | null): string | null {
  const { q, filters } = (request?.params ?? {}) as Record<string, unknown>;
  let model: Record<string, any> = {};
  try { model = (typeof filters === 'string' ? JSON.parse(filters) : filters) ?? {}; } catch { /* no filter to read */ }
  const text = String(q || model.cve_id?.filter || '').trim();
  return /^CVE-\d{4}-\d{4,}$/i.test(text) ? text.toUpperCase() : null;
}

/** The column of the row boxes: its header ticks every row of the filter. */
const SELECTION_COLUMN = 'select';
/** The columns of the list until 26.12.4, in the order it opened with; `hidden`: chosen by the person. */
const FORMER_COLUMNS = ['cve_id', 'severity', 'exploited', 'cvss_score', 'epss', 'summary', 'technology', 'version', 'source', 'editor', 'asset', 'application', 'state', 'note', 'published_at'];
const FORMER_HIDDEN = ['exploited', 'cvss_score', 'editor', 'note'];
/**
 * A list saves its columns as soon as it opens, chosen or not. A layout that is still the former one is nobody's
 * choice: the list opens with its columns of today. Any other stays as it is.
 */
export const LIST_LAYOUT: ColumnLayoutStamp = {
  value: '26.12.5',
  migrate: (saved) => {
    const former = saved.filter(({ colId }) => FORMER_COLUMNS.includes(colId));
    const order = FORMER_COLUMNS.filter((id) => former.some(({ colId }) => colId === id));
    return former.length > 0 && former.every(({ colId, hide }, at) => colId === order[at] && !!hide === FORMER_HIDDEN.includes(colId)) ? [] : saved;
  },
};
/** Stable: a new function would have AG Grid draw its rows again. */
const rowId = (row: { id: string }) => row.id;

/**
 * IT › Vulnerabilities (lots T6b, T6c): one row per technology, version and published CVE (NVD) of
 * the workspace, on the list grid of the repository (filters per column, version included, columns
 * chosen and kept, sort, total, export). It opens on the rows to review, exploited first and then
 * most severe. Ticked rows, or every row of the filter (the header box), change state at once; a
 * row opens its CVE in a side panel. Shown only while the vulnerability feed is on
 * (`features.vulnerabilityFeed`). Its other view, "To update", groups the same rows by the update that
 * closes them (`vulnerabilities/VulnerabilityUpdates.tsx`), under the same filters.
 */
export default function VulnerabilitiesPage() {
  const { t, i18n } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const updates = updatesFromSearch(location.search);
  // The updates count the rows in the alerts only: the address keeps the choice for the other view.
  const alerts = updates ? 'included' : alertsFromSearch(location.search);
  const published = publishedFromSearch(location.search);
  const exploitedOnly = exploitedOnlyFromSearch(location.search);
  const { hasLevel } = useAuth();
  // The filters on the applications only for a user who reads the applications (the API keeps the user's own).
  const readsApplications = hasLevel('applications', 'reader');
  const applicationMarks = readsApplications ? applicationMarksFromSearch(location.search).join(',') : '';
  const estate = estateFromSearch(location.search);
  const digest = digestFromSearch(location.search);
  const outcome = updates ? null : outcomeFromSearch(location.search);
  const outcomeActions = outcome ? actionsFromSearch(location.search).join(',') : '';
  const addressCve = cveFromSearch(location.search);
  // Recomputed when the period changes. A page left open past midnight UTC keeps the day it opened on.
  const publishedDays = useMemo(() => publishedRange(published), [published]);
  // `exploited=1` becomes the API's `yes`. Off sends nothing, so the list contract stays on `alerts` alone.
  const extraParams = useMemo(
    () => ({
      alerts,
      ...publishedDays,
      ...(exploitedOnly ? { exploited: 'yes' } : {}),
      ...(applicationMarks ? { application_marks: applicationMarks } : {}),
      ...(estate ? { estate: '1' } : {}),
      ...(digest ? { digest } : {}),
      ...(outcome ? { outcome } : {}),
      ...(outcomeActions ? { action: outcomeActions } : {}),
    }),
    [alerts, applicationMarks, digest, estate, exploitedOnly, outcome, outcomeActions, publishedDays],
  );
  const queryClient = useQueryClient();
  const { config } = useFeatures();
  const enabled = config.features.vulnerabilityFeed === true;
  const allowed = hasLevel('infrastructure', 'reader');
  const topCriticality = useTopCriticality({ enabled: enabled && allowed && readsApplications });
  const canEdit = hasLevel('infrastructure', 'member');
  // The Applications column has a filter only for a user who reads the applications.
  const initialModel = useMemo(() => {
    // Once the list has started, `filters` holds all of its filters, a cleared opening one as null: a reload and the way back keep them.
    const stored = parseListFilters(new URLSearchParams(location.search).get('filters'));
    const model = stored ? Object.fromEntries(Object.entries(stored).filter(([, filter]) => filter != null)) : filterModelFromSearch(location.search);
    if (!readsApplications) delete model.application;
    return model;
  }, [location.search, readsApplications]);
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const [refreshKey, setRefreshKey] = useState(0);
  const [openCve, setOpenCve] = useState<string | null>(addressCve);
  useEffect(() => { if (addressCve) setOpenCve(addressCve); }, [addressCve]);
  const [openUpdate, setOpenUpdate] = useState<VulnerabilityUpdate | null>(null);
  // One of the numbers of the lines above the grid: what was not verified, or the vulnerabilities the updates leave.
  const addressUnverified = unverifiedFromSearch(location.search);
  const [openUnverified, setOpenUnverified] = useState<NotVerifiedKind | null>(addressUnverified);
  useEffect(() => { if (addressUnverified) setOpenUnverified(addressUnverified); }, [addressUnverified]);
  const [openOutcome, setOpenOutcome] = useState<UpdateOutcome | null>(null);
  const [request, setRequest] = useState<ListRequest | null>(null);
  // What the last answer says beside its lines.
  const [said, setSaid] = useState<Said>(NOTHING_SAID);
  const gridApiRef = useRef<any>(null);
  // The column filters taken from one view to the other: each has its own grid. The browser's way back reads those of the address.
  const viewFiltersRef = useRef<{ view: 'list' | 'updates'; model: Record<string, unknown> } | null>(null);
  const view = updates ? 'updates' : 'list';
  const openingModel = viewFiltersRef.current?.view === view ? viewFiltersRef.current.model : initialModel;
  // What the other view showed says nothing of this one, whatever led here.
  const [viewShown, setViewShown] = useState(view);
  if (viewShown !== view) {
    setViewShown(view);
    setSelection(NO_SELECTION);
    setRequest(null);
    setOpenUpdate(null);
    setOpenOutcome(null);
    setSaid(NOTHING_SAID);
  }
  // The view is written on the address before its list, which adds its own search and filters there: they would
  // otherwise say another view than the one they were typed in.
  const hasView = ['updates', 'list'].includes(new URLSearchParams(location.search).get('view') ?? '');
  useEffect(() => {
    if (hasView || !enabled || !allowed) return;
    const params = new URLSearchParams(location.search);
    params.set('view', updates ? 'updates' : 'list');
    viewFiltersRef.current = null;
    navigate({ pathname: location.pathname, search: `?${params}`, hash: location.hash }, { replace: true, state: location.state });
  }, [allowed, enabled, hasView, location, navigate, updates]);
  // A vulnerability opened from an update closes on that update.
  // The CVE of the address leaves it with its panel, so a reload does not open it again.
  const leaveAddress = useCallback((...keys: Array<'cve' | 'unverified'>) => {
    const params = new URLSearchParams(location.search);
    if (!keys.some((key) => params.has(key))) return;
    for (const key of keys) params.delete(key);
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, { replace: true });
  }, [location.pathname, location.search, navigate]);
  const closeCve = useCallback(() => {
    setOpenCve(null);
    leaveAddress('cve');
  }, [leaveAddress]);
  const closeAll = useCallback(() => {
    setOpenCve(null);
    setOpenUpdate(null);
    setOpenOutcome(null);
    setOpenUnverified(null);
    leaveAddress('cve', 'unverified');
  }, [leaveAddress]);
  const closeDrawer = openCve ? closeCve : closeAll;
  const drawerOpen = !!openCve || !!openUpdate || !!openUnverified || !!openOutcome;
  // Escape closes the drawer even when a note field has the focus. An open menu takes the first one.
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.MuiMenu-root, .MuiPopover-root')) return;
      closeDrawer();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [closeDrawer, drawerOpen]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [exportError, setExportError] = useState(false);
  const requestRef = useRef<ListRequest | null>(null);
  // The filters (and search) of the rows on screen: a change clears the selection.
  const scopeKeyRef = useRef<string | null>(null);

  const selectedCount = selection.all ? Math.max((request?.total ?? 0) - selection.ids.size, 0) : selection.ids.size;
  const toggleRow = useCallback((id: string) => setSelection((current) => {
    const ids = new Set(current.ids);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    return { all: current.all, ids };
  }), []);
  const toggleAll = useCallback(() => setSelection((current) => (
    current.all && current.ids.size === 0 ? NO_SELECTION : { all: true, ids: new Set<string>() }
  )), []);
  const selectionApi = useMemo<SelectionApi>(
    () => ({ selection, count: selectedCount, toggleRow, toggleAll }),
    [selection, selectedCount, toggleRow, toggleAll],
  );

  // A search ended: the list has its lines now. The selection stays, as the rows asked for are the same.
  const { searching, noteAnswer } = useSearching(() => setRefreshKey((k) => k + 1), updates);
  // Beside the total, while technologies wait for their vulnerabilities: the figures lack them.
  const withSearching = useCallback(
    (total: string) => {
      if (!searching) return total;
      const said = !searching.packages ? 'searching' : searching.technologies > 0 ? 'searchingWithPackages' : 'searchingPackages';
      return `${total} · ${t(`pages.vulnerabilities.${said}`, { count: searching.technologies })}`;
    },
    [searching, t],
  );
  // The grid's total in rows, and in CVE as the counters of the technologies list and record.
  const rowCountText = useCallback(
    (answer: { total: number } & Record<string, unknown>) => withSearching(t('pages.vulnerabilities.total', { count: answer.total, cves: Number(answer.cves ?? 0) })),
    [t, withSearching],
  );
  const updateCountText = useCallback(
    (answer: { total: number } & Record<string, unknown>) => withSearching(t('pages.vulnerabilities.updates.total', { count: answer.total })),
    [t, withSearching],
  );
  const kindValues = useCallback(async () => SOFTWARE_KINDS.map((kind) => ({ value: kind, label: t(`pages.vulnerabilities.kinds.${kind}`) })), [t]);
  const severityValues = useCallback(async () => SEVERITY_FILTER_VALUES.map((s) => ({ value: s, label: t(`pages.vulnerabilities.severities.${s}`) })), [t]);
  const exploitedValues = useCallback(async () => [
    { value: 'yes', label: t('pages.vulnerabilities.columns.exploitedYes') },
    { value: 'no', label: t('pages.vulnerabilities.columns.exploitedNo') },
  ], [t]);
  // How fresh each feed is, beside the title.
  const feedSources = useQuery({
    queryKey: ['vulnerabilities', 'sources'],
    queryFn: async () => (await api.get<FeedSources>(`${ENDPOINT}/sources`)).data,
    enabled: enabled && allowed,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  // The server names the Kadratis feed only where it exists.
  const kadratisShown = (feedAgeItems(feedSources.data) ?? []).some((item) => item.source === 'kadratis');
  // Each source keeps a row several feeds matched; `both` keeps those of the NVD and the publisher.
  const sourceValues = useCallback(async () => [
    { value: 'nvd', label: t('pages.vulnerabilities.feeds.badge.nvd') },
    { value: 'cve_org', label: t('pages.vulnerabilities.feeds.badge.cve_org') },
    ...(kadratisShown ? [{ value: 'kadratis', label: t('pages.vulnerabilities.feeds.badge.kadratis') }] : []),
    { value: 'both', label: t(`pages.vulnerabilities.feeds.filter.${kadratisShown ? 'nvdAndPublisher' : 'both'}`) },
  ], [kadratisShown, t]);
  const matchValues = useCallback(async () => MATCH_VALUES.map((value) => ({
    value,
    label: t(matchValueKey(value)),
  })), [t]);
  const stateValues = useCallback(async () => VULNERABILITY_STATES.map((s) => ({ value: s, label: t(`pages.vulnerabilities.states.${s}`) })), [t]);
  const editorValues = useCallback(async () => {
    const res = await api.get<{ editor?: Array<string | null> }>('/technologies/filter-values', { params: { fields: 'editor' } });
    return (res.data?.editor || []).filter((e): e is string => !!e).map((e) => ({ value: e, label: e }));
  }, []);
  const technologyValues = useCallback(async () => {
    const lists = await Promise.all(['/technologies', '/utilities'].map((path) => (
      api.get<{ items: Array<{ reference: string; name: string }> }>(path, { params: { limit: 500, sort: 'name:ASC' } }))));
    const technologies = lists.flatMap((res) => res.data?.items || [])
      .map((tech) => ({ value: tech.reference, label: `${tech.reference} ${tech.name}` }));
    if (!updates) return technologies;
    // The updates have the packages in the same column, and its cells name them as the server does.
    const { data } = await api.get<{ package?: string[] }>(`${ENDPOINT}/filter-values`, { params: { fields: 'package' } });
    return [...technologies, ...(data?.package ?? []).map((value) => ({ value, label: value }))];
  }, [updates]);
  // The labels of the versions the other filters reach, then "Not recorded".
  const versionValues = useCallback(async ({ context }: { context?: any }) => {
    const state = context?.getQueryState?.() ?? {};
    const filters = { ...(state.filters || {}) };
    delete filters.version;
    if (updates) Object.assign(filters, OPENING_FILTER_MODEL);
    const params: Record<string, unknown> = { fields: 'version' };
    if (state.q) params.q = state.q;
    if (Object.keys(filters).length > 0) params.filters = JSON.stringify(filters);
    params.alerts = alerts;
    if (exploitedOnly) params.exploited = 'yes';
    if (applicationMarks) params.application_marks = applicationMarks;
    if (publishedDays.from) params.from = publishedDays.from;
    if (publishedDays.to) params.to = publishedDays.to;
    if (estate) params.estate = '1';
    if (digest) params.digest = digest;
    if (outcome) params.outcome = outcome;
    if (outcomeActions) params.action = outcomeActions;
    const res = await getWithListContext<{ version?: Array<string | null> }>(`${ENDPOINT}/filter-values`, params);
    return (res.data?.version || []).map((value) => ({ value, label: value ?? t('pages.vulnerabilities.versionNone') }));
  }, [alerts, applicationMarks, digest, estate, exploitedOnly, outcome, outcomeActions, publishedDays, t, updates]);

  const assetValues = useCallback(({ context }: { context?: any }) => subjectFilterValues('asset', context), []);
  const applicationValues = useCallback(({ context }: { context?: any }) => subjectFilterValues('application', context), []);

  const columns: EnhancedColDef<VulnerabilityRow>[] = useMemo(() => [
    ...(canEdit ? [{
      colId: SELECTION_COLUMN,
      headerName: '',
      width: 44,
      minWidth: 44,
      maxWidth: 44,
      lockPosition: 'left' as const,
      suppressColumnsToolPanel: true,
      suppressMovable: true,
      resizable: false,
      sortable: false,
      filter: false,
      suppressHeaderMenuButton: true,
      cellStyle: SELECT_CELL_STYLE,
      headerComponent: SelectAllHeader,
      cellRenderer: SelectRowCell,
      // Space on the focused cell or header ticks, as the box would (AG Grid keeps the focus on the cell).
      suppressKeyboardEvent: (params: any) => {
        if (params.editing || params.event.key !== ' ') return false;
        if (params.event.type === 'keydown' && params.data?.id) {
          params.event.preventDefault();
          toggleRow(params.data.id);
        }
        return true;
      },
      suppressHeaderKeyboardEvent: (params: any) => {
        if (params.event.key !== ' ') return false;
        if (params.event.type === 'keydown') {
          params.event.preventDefault();
          toggleAll();
        }
        return true;
      },
    }] : []),
    { headerName: t('pages.vulnerabilities.columns.cve'), field: 'cve_id', width: 135, cellStyle: { fontFamily: MONO_FONT_FAMILY, fontSize: '12px' } },
    {
      headerName: t('pages.vulnerabilities.columns.severity'),
      field: 'severity',
      // The score, and the actively exploited icon when the row is listed.
      width: 150,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: severityValues, searchable: false },
      cellRenderer: (p: ICellRendererParams<VulnerabilityRow>) => (p.data ? (
        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%', ...levelCellSx }}>
          <SeverityCell severity={p.data.severity} score={p.data.cvss_score} />
          <ScoreSourceMark source={p.data.score_source} />
          {p.data.exploited ? <ExploitedBadge row={p.data} /> : null}
        </Box>
      ) : null),
    },
    {
      headerName: t('pages.vulnerabilities.columns.exploited'),
      field: 'exploited',
      width: 120,
      defaultHidden: true,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: exploitedValues, searchable: false },
      valueFormatter: (p: { value?: boolean }) => (p.value ? t('pages.vulnerabilities.columns.exploitedYes') : t('pages.vulnerabilities.columns.exploitedNo')),
    },
    {
      headerName: t('pages.vulnerabilities.columns.score'), field: 'cvss_score', width: 90,
      type: 'rightAligned', defaultHidden: true, filter: 'agNumberColumnFilter',
      valueFormatter: (p: any) => formatCvssScore(p.value, locale),
    },
    {
      headerName: t('pages.vulnerabilities.columns.epss'),
      field: 'epss',
      // The cell is the probability only (`15.3%`). The percentile stays in the detail drawer.
      width: 80,
      type: 'rightAligned',
      headerTooltip: t('pages.vulnerabilities.epss.minimumHint'),
      filter: 'agNumberColumnFilter',
      filterParams: {
        ...EPSS_FILTER_PARAMS,
        numberFormatter: (value: number | null) => formatEpssPercentInput(value, locale),
      },
      valueFormatter: (p: { value?: number | null; data?: VulnerabilityRow }) => {
        const value = p.data?.epss ?? p.value;
        return value == null || !Number.isFinite(Number(value)) ? '' : formatEpssPercent(Number(value), locale);
      },
    },
    { headerName: t('pages.vulnerabilities.columns.summary'), field: 'summary', width: 260, defaultHidden: true, sortable: false, tooltipField: 'summary' },
    {
      headerName: t('pages.vulnerabilities.columns.technology'),
      field: 'technology',
      width: 150,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: technologyValues },
      valueFormatter: (p: { data?: VulnerabilityRow }) => (p.data?.technology ? softwareText(softwareRecord(p.data.technology, p.data.software_of)) : ''),
      tooltipValueGetter: (p: { data?: VulnerabilityRow }) => {
        if (!p.data?.technology) return undefined;
        const record = softwareRecord(p.data.technology, p.data.software_of);
        return [softwareText({ ...record, others: [] }), otherApplications(record)].filter(Boolean).join(', ').replace(/\n/g, ', ');
      },
    },
    {
      headerName: t('pages.vulnerabilities.columns.kind'),
      colId: 'kind',
      valueGetter: (p: { data?: VulnerabilityRow }) => (p.data?.technology ? p.data.technology.kind ?? 'technology' : null),
      valueFormatter: (p: { value?: SoftwareKind | null }) => (p.value ? t(`pages.vulnerabilities.kinds.${p.value}`) : ''),
      // The filter's "1 selected" and its icon, in the longest language.
      width: 135,
      defaultHidden: true,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: kindValues, searchable: false },
    },
    {
      headerName: t('pages.vulnerabilities.columns.version'),
      field: 'version',
      // An exact number of a distribution, and how many more: `2.4.52-1ubuntu4.6 + 1`.
      width: 150,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: versionValues, emptyLabel: t('pages.vulnerabilities.versionNone') },
      cellRenderer: VersionCell,
      cellRendererParams: { kadratisShown },
    },
    {
      headerName: t('pages.vulnerabilities.columns.fixed'),
      colId: 'fixed',
      field: 'verdict_fixed_version',
      width: 130,
      sortable: false,
      filter: false,
      cellRenderer: ({ data }: ICellRendererParams<VulnerabilityRow>) => (data?.id ? (
        data.verdict_fixed_version
          ? <>{data.verdict_fixed_version}</>
          : <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t(isInDoubt(data) ? 'pages.vulnerabilities.updates.columns.toConfirm' : 'pages.vulnerabilities.fixedNotGiven')}</Box>
      ) : null),
    },
    {
      headerName: t('pages.vulnerabilities.feeds.column'),
      colId: 'source',
      field: 'match_sources',
      // "NVD" and "Hersteller" side by side.
      width: kadratisShown ? 185 : 130,
      defaultHidden: true,
      sortable: false,
      headerTooltip: sourceBadgeHint(t, kadratisShown),
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: sourceValues, searchable: false },
      cellRenderer: (p: ICellRendererParams<VulnerabilityRow>) => (p.data ? <SourceBadges sources={p.data.match_sources} /> : null),
    },
    {
      headerName: t('pages.vulnerabilities.columns.editor'),
      field: 'editor',
      width: 130,
      // Hidden by default. The chooser shows it. EPSS is shown; the badge carries the exploited signal.
      defaultHidden: true,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: editorValues },
      tooltipField: 'editor',
    },
    // The Servers and Applications columns filter the rows by their direct links (`asset`, `application`
    // in the grid model): several values keep the rows of any of them, both columns the rows of both.
    {
      headerName: t('pages.vulnerabilities.columns.servers'),
      colId: 'asset',
      valueGetter: (p: { data?: VulnerabilityRow }) => p.data?.servers,
      cellRenderer: ({ data }: ICellRendererParams<VulnerabilityRow>) => (data?.id ? <ServerNames names={data.server_names} total={data.servers} /> : null),
      width: 150,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: assetValues },
    },
    {
      headerName: t('pages.vulnerabilities.columns.applications'),
      colId: 'application',
      valueGetter: (p: { data?: VulnerabilityRow }) => p.data?.applications,
      cellRenderer: ({ data }: ICellRendererParams<VulnerabilityRow>) => (data?.id && data.applications != null ? <ApplicationNames names={data.application_names} total={data.applications} /> : null),
      minWidth: 150,
      flex: 1,
      sortable: false,
      ...(readsApplications
        ? { filter: CheckboxSetFilter, floatingFilterComponent: CheckboxSetFloatingFilter, filterParams: { getValues: applicationValues } }
        : { filter: false }),
    },
    {
      headerName: t('pages.vulnerabilities.columns.state'),
      field: 'state',
      width: 115,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: stateValues, searchable: false },
      cellRenderer: (p: ICellRendererParams<VulnerabilityRow>) => (p.data ? <VulnerabilityStateCell state={p.data.state} /> : null),
    },
    { headerName: t('pages.vulnerabilities.columns.note'), field: 'note', width: 200, defaultHidden: true, sortable: false, filter: false, tooltipField: 'note', valueFormatter: (p: { value?: string | null }) => oneLine(p.value ?? '') },
    {
      headerName: t('pages.vulnerabilities.columns.published'),
      field: 'published_at',
      minWidth: 140,
      width: 140,
      filter: 'agDateColumnFilter',
      valueFormatter: (p: any) => (p.value ? formatShortDate(p.value as string, locale) : ''),
    },
    // The rows that no longer match show under this filter only: the list leaves them out otherwise.
    {
      headerName: t('pages.vulnerabilities.columns.match'),
      colId: 'match',
      field: 'match_basis',
      // Last, as most rows leave it empty: what is not certain is marked beside the version.
      width: 165,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: matchValues, searchable: false },
      cellRenderer: (p: ICellRendererParams<VulnerabilityRow>) => (p.data ? <MatchCell row={p.data} kadratisShown={kadratisShown} /> : null),
    },
  ], [applicationValues, assetValues, canEdit, editorValues, exploitedValues, kadratisShown, kindValues, locale, matchValues, readsApplications, severityValues, sourceValues, stateValues, t, technologyValues, toggleAll, toggleRow, versionValues]);

  const onGridApiReady = useCallback((gridApi: unknown) => { gridApiRef.current = gridApi; }, []);
  const updateCols = useMemo(() => updateColumns(columns, t, locale), [columns, locale, t]);
  const otherFilters = updates ? hiddenFilters(request?.params?.filters, columns) : [];
  const removeOtherFilters = () => {
    const model = { ...(gridApiRef.current?.getFilterModel?.() ?? {}) };
    for (const { id } of otherFilters) delete model[id];
    gridApiRef.current?.setFilterModel?.(model);
  };
  /**
   * `left`: the list opens on what one of the totals of the updates counts, or on the exploited ones kept out of the
   * alerts, and the way back returns to the updates.
   */
  const openView = (next: 'list' | 'updates', left?: ListedOutcome) => {
    const params = new URLSearchParams(location.search);
    params.set('view', next);
    for (const key of ['outcome', 'action']) params.delete(key);
    const shown: Record<string, unknown> | null = gridApiRef.current?.getFilterModel?.() ?? null;
    const { target, ...model }: Record<string, unknown> = shown ?? {};
    viewFiltersRef.current = shown || left ? { view: next, model } : null;
    if (left === OUT_OF_ALERTS) {
      params.set('outcome', left);
      params.set('alerts', 'excluded');
      params.set('exploited', '1');
      Object.assign(model, OPENING_FILTER_MODEL);
      params.delete('filters');
    } else if (left) {
      params.set('outcome', left);
      const chosen = ((target as { values?: unknown[] } | undefined)?.values ?? []).filter((value) => (UPDATE_ACTIONS as readonly unknown[]).includes(value));
      if (chosen.length > 0) params.set('action', chosen.join(','));
      // The updates count what is to review, in the alerts, whatever the other view was left on.
      params.set('alerts', 'included');
      Object.assign(model, OPENING_FILTER_MODEL);
      params.delete('filters');
    } else if (target) model.target = target;
    // The updates a total was counted on, back in their own filter.
    else if (next === 'updates' && outcomeActions) model.target = { filterType: 'set', values: outcomeActions.split(',') };
    requestRef.current = null;
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, { replace: !left });
  };

  // One write, so resetting the alerts, the publication window and the shortcut cannot overwrite each other.
  // `subject: null` drops the address's asset and application, read once into their column filters.
  const writeSearch = (next: {
    alerts?: AlertsFilter;
    published?: PublishedPeriod;
    exploitedOnly?: boolean;
    applicationMarks?: ApplicationMark[];
    subject?: null;
    estate?: false;
    digest?: null;
    outcome?: null;
  }) => {
    const params = new URLSearchParams(location.search);
    if (next.digest === null) params.delete('digest');
    if (next.outcome === null) for (const key of ['outcome', 'action']) params.delete(key);
    if (next.alerts !== undefined) {
      if (params.get('outcome') === OUT_OF_ALERTS) params.delete('outcome');
      // Absent, it reads "all" beside an email: "included" is then written.
      if (next.alerts === 'included' && !params.has('digest')) params.delete('alerts');
      else params.set('alerts', next.alerts);
    }
    if (next.published !== undefined) {
      if (next.published === 'all') params.delete('published');
      else params.set('published', next.published);
    }
    if (next.exploitedOnly !== undefined) {
      if (next.exploitedOnly) params.set('exploited', '1');
      else params.delete('exploited');
    }
    if (next.applicationMarks !== undefined) {
      if (next.applicationMarks.length > 0) params.set('application_marks', next.applicationMarks.join(','));
      else params.delete('application_marks');
    }
    if (next.subject === null) for (const kind of SUBJECT_KINDS) params.delete(kind);
    if (next.estate === false) params.delete('estate');
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
  };
  const setAlerts = (next: AlertsFilter) => writeSearch({ alerts: next });

  // Muted rows inform only when both kinds are listed: under "Excluded" every row would be muted.
  // A row that no longer matches is always muted: it concerns nothing any more.
  const getRowClass = useCallback(
    ({ data }: { data?: VulnerabilityRow }) => (data?.matching === false || (alerts === 'all' && data?.alerts === false) ? 'vulnerability-row-muted' : undefined),
    [alerts],
  );

  // The rows in the alerts are none. The same query, for the rows kept out, says whether the empty
  // line can offer them. The offer keeps every other filter.
  const excludedProbe = useMemo(() => {
    if (updates || alerts !== 'included' || !request || request.total !== 0) return null;
    return excludedProbeOf(request);
  }, [alerts, request, updates]);
  const excludedRows = useQuery({
    queryKey: ['vulnerabilities', 'excluded-rows', excludedProbe],
    queryFn: async () => Number((await api.get<{ total: number }>(ENDPOINT, { params: excludedProbe ?? {} })).data?.total ?? 0),
    enabled: enabled && allowed && excludedProbe != null,
    retry: false,
  });

  const exploitedOutProbe = useMemo(() => (updates && request ? exploitedOutOfAlertsOf(request) : null), [request, updates]);
  const exploitedOut = useQuery({
    queryKey: ['vulnerabilities', 'exploited-out-of-alerts', exploitedOutProbe, refreshKey],
    queryFn: async () => Number((await getWithListContext<{ cves?: number }>(ENDPOINT, exploitedOutProbe ?? {})).data?.cves ?? 0),
    enabled: enabled && allowed && exploitedOutProbe != null,
    retry: false,
  });

  // The utilities stay out of the alerts until the settings say otherwise: the empty line names them.
  const utilitiesOnly = onlyUtilities(request?.params?.filters);

  // An empty list whose rows wait outside the alerts, whatever filters it carries; whether some do could not be read.
  const outOfAlerts = excludedProbe != null && excludedRows.isError ? (
    <OutOfAlertsLine exploited={0} onOpen={() => setAlerts('excluded')} onRetry={() => { void excludedRows.refetch(); }} />
  ) : excludedProbe != null && (excludedRows.data ?? 0) > 0 ? (
    <Stack alignItems="center" spacing={0.5} data-testid="vulnerabilities-empty">
      <Typography sx={quietSx}>{t(utilitiesOnly ? 'pages.vulnerabilities.empty.utilitiesNotInAlerts' : 'pages.vulnerabilities.empty.noneInAlerts')}</Typography>
      <Button size="small" onClick={() => setAlerts(utilitiesOnly ? 'all' : 'excluded')}>
        {t(utilitiesOnly ? 'pages.vulnerabilities.empty.showAll' : 'pages.vulnerabilities.empty.showExcluded')}
      </Button>
    </Stack>
  ) : undefined;

  // A software nothing can be looked up for: "no result" would read as "nothing to fix".
  const cannotLookUp = said.withoutIdentifier.length > 0 ? <CannotLookUp software={said.withoutIdentifier} /> : undefined;
  // What the filters ask for is on Linux packages, which the updates list.
  const asked = askedCve(request);
  const onPackages = !updates && request?.total === 0 && said.packages > 0 ? (
    <Stack alignItems="center" spacing={0.5} data-testid="vulnerabilities-empty">
      <Typography sx={quietSx}>
        {asked ? t('pages.vulnerabilities.empty.onPackages', { cve: asked, count: said.packages }) : t('pages.vulnerabilities.empty.packagesMatch', { count: said.packages })}
      </Typography>
      <Button size="small" onClick={() => openView('updates')}>{t('pages.vulnerabilities.empty.seePackages', { count: said.packages })}</Button>
    </Stack>
  ) : undefined;

  // An email whose list is empty while nothing else narrows it: this workspace does not know it.
  const onlyDigest = !updates && digest != null && alerts === 'all' && published === 'all' && !exploitedOnly && !applicationMarks && !estate && outcome == null
    && !request?.params?.filters && !request?.params?.q;
  const unknownDigest = onlyDigest ? (
    <Typography sx={quietSx} data-testid="vulnerabilities-empty">{t('pages.vulnerabilities.empty.unknownDigest')}</Typography>
  ) : undefined;

  const alertsFilter = (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.alerts.label')}</Typography>
      <TextField
        select
        variant="standard"
        value={alerts}
        onChange={(event) => setAlerts(event.target.value as AlertsFilter)}
        sx={inlineControlSx}
        SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.vulnerabilities.alerts.label') } }}
      >
        <MenuItem value="included" sx={drawerMenuItemSx}>{t('pages.vulnerabilities.alerts.included')}</MenuItem>
        <MenuItem value="excluded" sx={drawerMenuItemSx}>{t('pages.vulnerabilities.alerts.excluded')}</MenuItem>
        <MenuItem value="all" sx={drawerMenuItemSx}>{t('pages.vulnerabilities.alerts.all')}</MenuItem>
      </TextField>
      <InfoHint text={t('pages.vulnerabilities.alerts.hint')} />
    </Stack>
  );

  const publishedFilter = (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.published.label')}</Typography>
      <TextField
        select
        variant="standard"
        value={published}
        onChange={(event) => writeSearch({ published: event.target.value as PublishedPeriod })}
        sx={inlineControlSx}
        SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.vulnerabilities.published.label') } }}
      >
        <MenuItem value="all" sx={drawerMenuItemSx}>{t('pages.vulnerabilities.published.all')}</MenuItem>
        {PUBLISHED_PERIODS.map((period) => (
          <MenuItem key={period} value={period} sx={drawerMenuItemSx}>{t(`pages.vulnerabilities.published.${period}`)}</MenuItem>
        ))}
      </TextField>
    </Stack>
  );

  const applicationsFilter = readsApplications && (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.applicationMarks.label')}</Typography>
      <MultiChoiceField<ApplicationMark>
        fullWidth={false}
        keepOrder
        options={[...APPLICATION_MARKS]}
        value={applicationMarksFromSearch(location.search)}
        onChange={(chosen) => writeSearch({ applicationMarks: APPLICATION_MARKS.filter((mark) => chosen.includes(mark)) })}
        getOptionLabel={(mark) => (mark === 'critical' ? topCriticality : t('pages.vulnerabilities.internetFacing'))}
        ariaLabel={t('pages.vulnerabilities.applicationMarks.label')}
        allLabel={t('pages.vulnerabilities.applicationMarks.all')}
        sx={inlineControlSx}
      />
    </Stack>
  );

  const { sort: _sort, ...updateParams } = scopeParams(request);
  // Read apart, under the same filters on the records and the software: the list does not wait for it.
  const notVerified = useQuery({
    queryKey: ['vulnerabilities', 'not-verified', updateParams, refreshKey],
    queryFn: async () => (await getWithListContext<NotVerified>(`${ENDPOINT}/not-verified`, updateParams)).data,
    enabled: enabled && allowed && request != null,
    placeholderData: keepPreviousData,
    retry: false,
  });

  if (!enabled) return null;
  if (!allowed) return <ForbiddenPage resource="infrastructure" level="reader" />;
  if (!hasView) return null;

  const exportFile = async (format: ExportFormat) => {
    setExportError(false);
    try {
      // Long filters go as a saved list context, as the other list exports.
      const res = await getWithListContext<Blob>(`${updates ? UPDATES_ENDPOINT : ENDPOINT}/export`, { ...scopeParams(requestRef.current), format, language: screenLanguage(i18n.resolvedLanguage || i18n.language) }, { responseType: 'blob' });
      const headers = (res.headers ?? {}) as Record<string, unknown>;
      const disposition = (headers['content-disposition'] ?? headers['Content-Disposition']) as string | undefined;
      downloadBlob(res.data instanceof Blob ? res.data : new Blob([res.data]), extractFilenameFromDisposition(disposition) || `${updates ? 'vulnerability-updates' : 'vulnerabilities'}.${format}`);
    } catch {
      setExportError(true);
    }
  };

  const actions = (
    <Stack direction="row" spacing={1} alignItems="center">
      {canEdit && selectedCount > 0 && (
        <>
          <Typography data-testid="vulnerabilities-selection" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {selection.all
              ? t('pages.vulnerabilities.selection.whole', { count: selectedCount })
              : t('pages.vulnerabilities.selection.some', { count: selectedCount })}
          </Typography>
          <Button variant="action" onClick={() => setSelection(NO_SELECTION)}>{t('pages.vulnerabilities.selection.clear')}</Button>
        </>
      )}
      {canEdit && !updates && (
        <Button variant="action" onClick={() => setBulkOpen(true)} disabled={selectedCount === 0}>
          {selectedCount > 0
            ? t('pages.vulnerabilities.actions.changeStateSelected', { count: selectedCount })
            : t('pages.vulnerabilities.actions.changeState')}
        </Button>
      )}
      <ExportFormatButton label={t('common:export.button')} onExport={exportFile} />
    </Stack>
  );

  const toolbar = (
    <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" sx={{ columnGap: 2, rowGap: 1 }}>
      {!updates && alertsFilter}
      {publishedFilter}
      {applicationsFilter}
      <FormControlLabel
        sx={{ mr: 0 }}
        control={(
          <Switch
            size="small"
            checked={exploitedOnly}
            onChange={(_event, checked) => writeSearch({ exploitedOnly: checked })}
            inputProps={{ 'aria-label': t('pages.vulnerabilities.shortcut.exploitedOnly') }}
          />
        )}
        label={<Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.vulnerabilities.shortcut.exploitedOnly')}</Typography>}
      />
    </Stack>
  );
  const resetFilters = () => writeSearch({ alerts: 'included', published: 'all', exploitedOnly: false, applicationMarks: [], subject: null, estate: false, digest: null, outcome: null });
  // The rows change: a selection made on the rows before would not be the one on screen.
  const onRowsChanged = () => { setSelection(NO_SELECTION); setRefreshKey((k) => k + 1); };

  return (
    <SelectionContext.Provider value={selectionApi}>
      <PageHeader
        title={t('pages.vulnerabilities.title')}
        titleContent={(
          <>
            <Typography variant="h5">{t('pages.vulnerabilities.title')}</Typography>
            <FeedAge items={feedAgeItems(feedSources.data)} failed={feedSources.isError} />
          </>
        )}
        actions={actions}
      />
      {exportError && (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.text.secondary', mb: 1 }}>{t('pages.vulnerabilities.exportFailed')}</Typography>
      )}
      <Tabs value={updates ? 'updates' : 'list'} onChange={(_event, next) => openView(next)} aria-label={t('pages.vulnerabilities.updates.view')} sx={{ ...viewTabsSx, width: 'fit-content', mb: 1.5 }}>
        <Tab value="updates" label={t('pages.vulnerabilities.updates.tab')} />
        <Tab value="list" label={t('pages.vulnerabilities.updates.listTab')} />
      </Tabs>
      <AddressFilterLine
        outcome={outcome}
        actions={outcomeActions ? outcomeActions.split(',') : []}
        onRemoveOutcome={() => writeSearch({ outcome: null })}
        digest={digest != null}
        onRemoveDigest={() => writeSearch({ digest: null })}
        estate={estate}
        onRemoveEstate={() => writeSearch({ estate: false })}
        columns={otherFilters.map(({ name }) => name)}
        onRemoveColumns={removeOtherFilters}
      />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '4px', '&:not(:empty)': { mb: 1 } }}>
        {updates && said.figures && <UpdateSummaryLine figures={said.figures} exploitedOnly={exploitedOnly} onOpen={(left) => openView('list', left)} />}
        {updates && <OutOfAlertsLine exploited={exploitedOut.data ?? 0} onOpen={() => openView('list', OUT_OF_ALERTS)} onRetry={exploitedOut.isError ? () => { void exploitedOut.refetch(); } : undefined} />}
        {!updates && said.packageCves > 0 && !onPackages && (
          <Typography component="div" data-testid="vulnerabilities-aside" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {t(`pages.vulnerabilities.packages.${outcome ? 'onlyOnPackages' : 'inUpdates'}`, { count: said.packageCves, total: said.allCves })}
            {' · '}
            <MLink component="button" type="button" underline="hover" onClick={() => (outcome && outcome !== OUT_OF_ALERTS ? setOpenOutcome(outcome) : openView('updates'))} sx={mentionRemoveSx}>
              {t(`pages.vulnerabilities.packages.${outcome ? 'seeCves' : 'seeUpdates'}`, { count: said.packageCves })}
            </MLink>
          </Typography>
        )}
        <NotVerifiedLine data={notVerified.isError ? null : notVerified.data} onOpen={setOpenUnverified} onRetry={notVerified.isError ? () => { void notVerified.refetch(); } : undefined} />
      </Box>
      {/* The header of the box column: the box alone, centred, without the cell's padding. */}
      <Box sx={{
        '& .ag-header-cell[col-id="select"]': { px: 0 },
        '& .ag-header-cell[col-id="select"] .ag-header-cell-comp-wrapper': { justifyContent: 'center' },
        '& .vulnerability-row-muted .ag-cell': { color: 'kanap.text.tertiary' },
      }}
      >
      {updates ? (
      <ServerDataGrid<VulnerabilityUpdate>
        key="updates"
        columns={updateCols}
        endpoint={UPDATES_ENDPOINT}
        queryKey="vulnerability-updates"
        extraParams={extraParams}
        extraNarrows={published !== 'all' || exploitedOnly || !!applicationMarks || estate || digest != null}
        onResetFilters={resetFilters}
        defaultFilterModel={OPENING_FILTER_MODEL}
        toolbarExtras={toolbar}
        getRowId={rowId}
        showRowCount
        rowCountText={updateCountText}
        defaultSort={OPENING_SORT}
        initialState={{ filter: { filterModel: openingModel } }}
        requiredColumns={['technology', 'target']}
        enableColumnChooser
        columnPreferencesKey="it-updates-to-make"
        refreshKey={refreshKey}
        enableSearch
        onGridApiReady={onGridApiReady}
        onCellClicked={(event: any) => { if (event?.data?.id) setOpenUpdate(event.data); }}
        onListRequestChange={(next) => { requestRef.current = next; setRequest(next); }}
        onListAnswer={(answer) => { setSaid(saidBy(answer)); noteAnswer(answer); }}
        filteredEmptyState={cannotLookUp}
        emptyState={cannotLookUp ?? (
          <Typography sx={quietSx} data-testid="vulnerabilities-empty">
            {said.notSearched > 0
              ? t('pages.vulnerabilities.updates.empty.notSearched', { count: said.notSearched })
              : published !== 'all' || exploitedOnly || !!applicationMarks || estate || digest != null
                ? t('pages.vulnerabilities.updates.empty.filtered')
                : t('pages.vulnerabilities.updates.empty.none')}
          </Typography>
        )}
      />
      ) : (
      <ServerDataGrid<VulnerabilityRow>
        key="list"
        columns={columns}
        endpoint={ENDPOINT}
        queryKey="vulnerabilities"
        extraParams={extraParams}
        extraNarrows={alerts !== 'included' || published !== 'all' || exploitedOnly || !!applicationMarks || estate || digest != null || outcome != null}
        onResetFilters={resetFilters}
        defaultFilterModel={OPENING_FILTER_MODEL}
        resetSortOnReset
        toolbarExtras={toolbar}
        getRowClass={getRowClass}
        getRowId={rowId}
        showRowCount
        rowCountText={rowCountText}
        defaultSort={OPENING_SORT}
        initialState={{ filter: { filterModel: openingModel } }}
        requiredColumns={['cve_id']}
        enableColumnChooser
        columnPreferencesKey="it-vulnerabilities"
        columnLayoutStamp={LIST_LAYOUT}
        refreshKey={refreshKey}
        enableSearch
        onGridApiReady={onGridApiReady}
        onCellClicked={(event: any) => {
          if (!event?.data?.id) return;
          if (event.column?.getColId?.() !== SELECTION_COLUMN) {
            setOpenCve(event.data.cve_id);
            return;
          }
          // A click in the selection cell beside the box ticks it too; the box ticks itself.
          const target = event.event?.target as HTMLElement | undefined;
          if (!target?.closest?.('input')) toggleRow(event.data.id);
        }}
        onListRequestChange={(next) => {
          requestRef.current = next;
          setRequest(next);
          const { sort: _sort, ...scope } = scopeParams(next);
          const key = JSON.stringify(scope);
          if (scopeKeyRef.current !== null && scopeKeyRef.current !== key) setSelection(NO_SELECTION);
          scopeKeyRef.current = key;
        }}
        onListAnswer={(answer) => { setSaid(saidBy(answer)); noteAnswer(answer); }}
        filteredEmptyState={onPackages ?? outOfAlerts ?? cannotLookUp ?? unknownDigest}
        emptyState={(
          onPackages ?? outOfAlerts ?? cannotLookUp ?? unknownDigest ?? (
            <Typography sx={quietSx} data-testid="vulnerabilities-empty">
              {request?.params?.filters || request?.params?.q || alerts !== 'included' || published !== 'all' || exploitedOnly || !!applicationMarks || estate || outcome != null
                ? t('pages.vulnerabilities.empty.filtered')
                : t(said.packageCves > 0 ? 'pages.vulnerabilities.packages.noneElse' : 'pages.vulnerabilities.empty.none')}
            </Typography>
          )
        )}
      />
      )}
      </Box>
      <Drawer
        anchor="right"
        open={drawerOpen}
        // Escape is read above: one press closes one step.
        onClose={(_event, reason) => { if (reason === 'backdropClick') closeAll(); }}
        PaperProps={{ sx: detailDrawerPaperSx }}
      >
        {openCve && (
          <Box sx={detailDrawerShellSx} role="region" aria-label={openCve}>
            <VulnerabilityDetailPanel
              cveId={openCve}
              canEdit={canEdit}
              onClose={closeDrawer}
              onChanged={onRowsChanged}
            />
          </Box>
        )}
        {!openCve && openUnverified && (
          <Box sx={detailDrawerShellSx} role="region" aria-label={t('pages.vulnerabilities.notVerified.label')}>
            <NotVerifiedPanel kind={openUnverified} data={notVerified.data} onClose={closeDrawer} />
          </Box>
        )}
        {!openUnverified && openOutcome && (
          <Box sx={openCve ? { display: 'none' } : detailDrawerShellSx} role="region" aria-label={t('pages.vulnerabilities.updates.tab')}>
            <UpdateCvesPanel outcome={openOutcome} exploitedOnly={exploitedOnly} covered={!!openCve} params={updateParams} refreshKey={refreshKey} onOpenCve={setOpenCve} onClose={closeDrawer} />
          </Box>
        )}
        {!openUnverified && !openOutcome && openUpdate && (
          <Box key={openUpdate.id} sx={openCve ? { display: 'none' } : detailDrawerShellSx} role="region" aria-label={updateName(openUpdate)}>
            <UpdateDetailPanel update={openUpdate} covered={!!openCve} params={updateParams} refreshKey={refreshKey} onOpenCve={setOpenCve} onClose={closeDrawer} />
          </Box>
        )}
      </Drawer>
      {canEdit && (
        <BulkStateDialog
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          selection={selection}
          request={request}
          onDone={() => {
            setBulkOpen(false);
            setSelection(NO_SELECTION);
            setRefreshKey((k) => k + 1);
            void queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
          }}
        />
      )}
    </SelectionContext.Provider>
  );
}
