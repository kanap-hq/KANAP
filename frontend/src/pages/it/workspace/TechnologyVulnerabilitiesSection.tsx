import { useState } from 'react';
import { Box, Button, Link, Typography, useTheme } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import api from '../../../api';
import InfoHint from '../../../components/workspace/InfoHint';
import { useFeatures } from '../../../config/FeaturesContext';
import { useLocalStorageState } from '../../../hooks/useLocalStorageState';
import { RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import { VersionWithNumberMark, type WithoutNumber } from '../vulnerabilities/ExactNumberMark';
import { versionText } from '../vulnerabilities/vulnerabilityTypes';
import { SOFTWARE_IDENTIFIERS_ANCHOR } from './SoftwareIdentifiers';
import { TECHNOLOGY_VERSIONS_ANCHOR } from './TechnologyOverviewTab';
import TechnologyVersionSuggestionsDialog from './TechnologyVersionSuggestionsDialog';
import { numberSx, openSeverityColumns, VulnerabilityCount, type VulnerabilityOpenCounts } from './vulnerabilityOpenColumns';

export type { VulnerabilityOpenCounts };

/** One version of `GET /technologies/:id/vulnerabilities/summary`. */
export type TechnologyVulnerabilityVersion = {
  version_id: string | null;
  label: string | null;
  /** In the alerts: the version's own setting, the technology's when it has none, or a server whose exact version is known. */
  alerts: boolean;
  /** In use: on a server in service, or declared by an application in service. */
  installed: boolean;
  /** Servers in service that carry this version. 0 when the version is not installed. */
  servers: number;
  open: VulnerabilityOpenCounts;
  /** Distinct CVE the severity columns count, together. */
  total: number;
  /** Of `total`, those that may already be fixed where the exact number is missing (`without_number`). */
  may_be_fixed?: number;
  without_number?: WithoutNumber | null;
  /** Distinct CVE of this version, every state. */
  cves: number;
};

/** What was looked up (`vulnerability-search-state.ts`): only `searched` lets an empty list mean "none known". */
export type VulnerabilitySearchState =
  | 'searched' | 'unused' | 'no_version' | 'no_identifier' | 'collecting' | 'failed' | 'cve_org_not_read' | 'retired';

/** One version nothing uses, of `GET /technologies/:id/vulnerabilities/published`. */
export type PublishedVersion = { version_id: string; label: string; open: VulnerabilityOpenCounts; total: number };

/** The lines of the table: the versions in use, then, under their own title, those nothing uses. */
type Row =
  | { kind: 'installed'; version: TechnologyVulnerabilityVersion }
  | { kind: 'title' }
  | { kind: 'unused'; version: PublishedVersion };

type VulnerabilitySectionData = {
  technology: { id: string; name?: string; reference: string | null };
  technology_alerts?: boolean;
  /** An operating system nobody decided on: which of its servers are in the alerts (`TechnologyDetail.system_alerts`). */
  system_alerts?: 'when_known' | 'always' | null;
  versions_excluded?: number;
  versions_included?: number;
  /** True from a change of the technology or of its links to the end of the comparison that follows. */
  pending?: boolean;
  /** True while a CPE product of the technology has never been collected. */
  collecting?: boolean;
  products?: Array<{ product: string; status: 'collected' | 'pending' | 'failed' }>;
  search: VulnerabilitySearchState;
  /** In the state `no_version`: the published CVE that name the technology, whatever the version. */
  published_cves?: number | null;
  /** Distinct CVE the lines count, across versions. */
  to_review?: number;
  /** Distinct CVE still to review that stay out of the alerts. */
  excluded?: number;
  /** Distinct CVE of the technology, across versions, every state. */
  cves?: number;
  versions: TechnologyVulnerabilityVersion[];
};

/** The one quiet line when the technology or some of its versions stay out of the alerts. */
function alertsBanner(data: VulnerabilitySectionData | undefined, t: TFunction): string | null {
  if (!data) return null;
  const includedVersions = data.versions_included ?? 0;
  const excludedVersions = data.versions_excluded ?? 0;
  if (data.system_alerts === 'when_known') return t('pages.vulnerabilities.section.alerts.knownServers');
  if (data.system_alerts === 'always') return null;
  if (data.technology_alerts === false && includedVersions === 0) return t('pages.vulnerabilities.section.alerts.excluded');
  if (data.technology_alerts === false && includedVersions > 0) return t('pages.vulnerabilities.section.alerts.excludedExcept', { count: includedVersions });
  if (data.technology_alerts !== false && excludedVersions > 0) return t('pages.vulnerabilities.section.alerts.versionsExcluded', { count: excludedVersions });
  return null;
}

/** The one sentence of a state where nothing, or not everything, was looked up. */
const STATE_SENTENCES: Record<Exclude<VulnerabilitySearchState, 'searched'>, string> = {
  unused: 'pages.vulnerabilities.section.unused',
  no_version: 'pages.vulnerabilities.section.noVersion',
  no_identifier: 'pages.vulnerabilities.section.noIdentifier',
  collecting: 'pages.vulnerabilities.section.searching',
  failed: 'pages.vulnerabilities.section.searchFailed',
  cve_org_not_read: 'pages.vulnerabilities.section.cveOrgNotRead',
  retired: 'pages.vulnerabilities.section.retired',
};

/** A neutral table link: underline and teal on hover only. */
const seeLinkSx = { color: 'kanap.text.primary', fontSize: 13, '&:hover': { color: 'primary.main' } } as const;

/**
 * What is read again once a change of a record is saved, by the first word of its query: the product proposed for it,
 * asked on screen before the change was written, and its vulnerabilities when its identifiers are other ones.
 */
export const readAgainAfter = (patch: object, head: unknown): boolean => head === 'technology-catalog-suggestion'
  || (head === 'vulnerabilities' && ('cpe_products' in patch || 'cve_names' in patch));

/** One read for the tab's badge and its section. */
export const useTechnologyVulnerabilities = (technologyId: string, enabled: boolean) => useQuery({
  queryKey: ['vulnerabilities', 'technology', technologyId, 'summary'],
  queryFn: async () => (await api.get<VulnerabilitySectionData>(`/technologies/${technologyId}/vulnerabilities/summary`)).data,
  enabled: enabled && !!technologyId,
  // The comparison that follows a change takes a few seconds; the collection of a new product, more.
  refetchInterval: (q) => {
    const data = q.state.data;
    if (!data) return false;
    if (data.pending) return 2_000;
    return data.collecting || (data.products ?? []).some((product) => product.status === 'pending') ? 10_000 : false;
  },
});

type Props = {
  /** The technology's id (or `TEC-n`). */
  technologyId: string;
  /** `infrastructure:member`: may match the technology again. */
  canEdit: boolean;
  /** The page that holds the versions: the technology's Overview tab without it, a utility's own page. */
  recordPath?: string;
};

/** On the page that already shows them, the versions come into view: its address alone moves nothing. */
const reveal = (anchor: string) => document.getElementById(anchor)?.scrollIntoView?.({ block: 'start' });

/**
 * The vulnerabilities of a technology (its Vulnerabilities tab) or of a utility (its page): one line per version in use, with
 * its servers, the CVE still to review in one column per severity, and their total. Under their own
 * title come the versions nothing uses, with their published CVE by severity, read apart and after
 * (no alert, no counter). That title folds them, on every technology, and the browser keeps the choice. "See" opens the Vulnerabilities page on an installed version that has a
 * CVE: on those the line counts when it has some, on every state otherwise. The count next to the
 * title is of distinct CVE the lines count. What they leave out, on an operating system in the alerts
 * for some of its servers, is said above them with its own link; "See everything" opens every state.
 * A member can match the technology again.
 * Renders nothing while the vulnerability feed is off (`features.vulnerabilityFeed`).
 */
export default function TechnologyVulnerabilitiesSection({ technologyId, canEdit, recordPath }: Props) {
  const { t, i18n } = useTranslation('it');
  const mode = useTheme().palette.mode;
  const location = useLocation();
  const { config } = useFeatures();
  const enabled = config.features.vulnerabilityFeed === true;
  const queryClient = useQueryClient();
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [unusedFolded, setUnusedFolded] = useLocalStorageState('kanap.technologyVulnerabilities.unusedFolded', false);
  const query = useTechnologyVulnerabilities(technologyId, enabled);
  const data = query.data;
  const versions = data?.versions ?? [];
  const search = data?.search;
  const cves = data?.cves ?? 0;
  const toReview = data?.to_review ?? 0;
  // Only the versions in use get a line; the others are named once, under the table.
  const installed = versions.filter((row) => row.installed);
  // The versions nothing uses: their published CVE are computed by the server at each read.
  const unusedIds = versions.filter((row) => !row.installed && row.version_id).map((row) => row.version_id);
  const readPublished = enabled && unusedIds.length > 0 && search !== 'retired' && search !== 'no_identifier';
  const published = useQuery({
    queryKey: ['vulnerabilities', 'technology', technologyId, 'published', unusedIds.join(','), search],
    queryFn: async () => (await api.get<{ versions: PublishedVersion[] }>(`/technologies/${technologyId}/vulnerabilities/published`)).data,
    enabled: readPublished && !unusedFolded,
    // The heaviest technologies take a few seconds: not read again on every return to the window.
    staleTime: 5 * 60 * 1000,
  });
  // While something was not looked up, a line of dots would read as "none known".
  const complete = search === 'searched' || search === 'unused';
  const unused = (readPublished && !unusedFolded ? published.data?.versions ?? [] : []).filter((row) => complete || row.total > 0);
  // A line of dots reads as "none known": only a successful search shows one.
  const showInstalled = installed.length > 0 && (installed.some((row) => row.cves > 0) || (search === 'searched' && cves > 0));
  // The page's technology filter takes the reference: a raw id would show in it.
  const technologyRef = data?.technology?.reference ?? data?.technology?.id ?? technologyId;
  const banner = alertsBanner(data, t);
  // The address keeps the list context of the workspace (its search), as its other links do.
  const overviewHref = `${recordPath ?? `/it/technologies/${encodeURIComponent(technologyRef)}/overview`}${location.search}`;
  const settingsHref = `${overviewHref}#${TECHNOLOGY_VERSIONS_ANCHOR}`;
  const pageBase = `/it/vulnerabilities?technology=${encodeURIComponent(technologyRef)}`;
  // The page opens on "To review" and "In alerts" by default: what the line of a version in the alerts
  // counts. Out of them, the line counts every CVE to review. A version whose CVE are all reviewed
  // opens on every state (`state=all`).
  const pageOf = (row: TechnologyVulnerabilityVersion) => `${pageBase}&version=${encodeURIComponent(row.label ?? 'none')}${
    row.total === 0 ? '&alerts=all&state=all' : row.alerts === false ? '&alerts=all' : ''}`;

  // The exact numbers are filled in on the tab of the servers, or of the applications. A utility has them on this page.
  const numberPageOf = (row: TechnologyVulnerabilityVersion) => (recordPath
    ? null : `/it/technologies/${encodeURIComponent(technologyRef)}/${row.without_number?.on === 'applications' ? 'applications' : 'servers'}`);

  const rematch = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await api.post<{ added: number; removed: number }>(`/technologies/${technologyId}/vulnerabilities/rematch`);
      setResult(t('pages.vulnerabilities.section.rematched', { added: res.data?.added ?? 0, removed: res.data?.removed ?? 0 }));
      await queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
    } catch {
      setResult(t('pages.vulnerabilities.section.rematchFailed'));
    } finally {
      setBusy(false);
    }
  };

  const rows: Row[] = [
    ...(showInstalled ? installed.map((version) => ({ kind: 'installed' as const, version })) : []),
    ...(unused.length > 0 || (readPublished && unusedFolded) ? [{ kind: 'title' as const }] : []),
    ...unused.map((version) => ({ kind: 'unused' as const, version })),
  ];
  // One header serves both kinds of lines: it says what its figures count.
  const openHint = unused.length === 0 ? 'openHint' : showInstalled ? 'openHintBoth' : 'openHintPublished';
  const columns: Array<RelationsColumn<Row>> = [
    {
      key: 'version',
      header: t('pages.vulnerabilities.columns.version'),
      span: (row) => (row.kind === 'title' ? Number.MAX_SAFE_INTEGER : 1),
      // The first column without a width is the one the table fades when the version is excluded.
      render: (row) => {
        if (row.kind === 'title') {
          return (
            <Box component="span" data-testid="vulnerabilities-unused-title" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500, color: 'kanap.text.secondary', pt: 1 }}>
              <Box
                component="button"
                type="button"
                aria-expanded={!unusedFolded}
                onClick={() => setUnusedFolded((folded) => !folded)}
                sx={{
                  all: 'unset',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.5,
                  cursor: 'pointer',
                  '&:hover': { color: 'kanap.text.primary' },
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2, borderRadius: '2px' },
                }}
              >
                <KeyboardArrowRightIcon aria-hidden sx={{ fontSize: 16, transition: 'transform 120ms', transform: unusedFolded ? 'none' : 'rotate(90deg)' }} />
                {t('pages.vulnerabilities.section.unusedVersions')}
              </Box>
              <InfoHint text={t('pages.vulnerabilities.section.unusedVersionsHint')} />
            </Box>
          );
        }
        return (
          <>
            {row.kind === 'installed' ? (
              <VersionWithNumberMark
                text={versionText({ version_label: row.version.label }, t)}
                count={row.version.may_be_fixed}
                where={row.version.without_number}
                to={numberPageOf(row.version)}
              />
            ) : versionText({ version_label: row.version.label }, t)}
            {row.kind === 'installed' && row.version.alerts === false && (
              <Box component="span" data-muted-reason="" sx={{ ml: 1, fontSize: 11, color: 'kanap.text.tertiary' }}>
                {t('pages.vulnerabilities.section.alerts.excluded')}
              </Box>
            )}
          </>
        );
      },
    },
    {
      key: 'servers',
      header: t('pages.vulnerabilities.columns.servers'),
      width: 64,
      align: 'right',
      render: (row) => row.kind === 'installed' ? <Box component="span" sx={numberSx}>{row.version.servers}</Box> : null,
    },
    // The CVE by severity: still to review for a version in use, published for one nothing uses.
    ...openSeverityColumns<Row>(
      (row) => (row as Exclude<Row, { kind: 'title' }>).version.open,
      t,
      mode,
      (severity) => t(`pages.vulnerabilities.section.columns.${openHint}`, { severity }),
    ),
    {
      key: 'total',
      header: t('pages.vulnerabilities.section.columns.total'),
      width: 56,
      align: 'right',
      render: (row) => row.kind !== 'title' ? <VulnerabilityCount count={row.version.total} total /> : null,
    },
    {
      key: 'see',
      header: '',
      // Room for "Ansehen".
      width: 72,
      align: 'right',
      render: (row) => row.kind === 'installed' && row.version.cves > 0 ? (
        <Link
          component={RouterLink}
          to={pageOf(row.version)}
          underline="hover"
          onClick={(event) => event.stopPropagation()}
          sx={seeLinkSx}
        >
          {t('pages.vulnerabilities.section.see')}
        </Link>
      ) : null,
    },
  ];

  if (!enabled) return null;

  return (
    <RelationsSection
      title={t('pages.vulnerabilities.section.title')}
      // No "0" next to the title when nothing was looked up.
      count={data && ((search === 'searched' && !data.pending) || toReview > 0) ? toReview.toLocaleString(i18n.language) : undefined}
      actions={canEdit ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          {result && <Typography role="status" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{result}</Typography>}
          <Button variant="text" size="small" onClick={() => void rematch()} disabled={busy} sx={{ fontSize: 12, minWidth: 0, px: 1 }}>
            {t('pages.vulnerabilities.section.rematch')}
          </Button>
        </Box>
      ) : undefined}
    >
      {banner && (
        <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary', py: 0.5 }}>
          <Box component="span">{banner}</Box>
          {canEdit && (
            <>
              {' '}
              <Link component={RouterLink} to={settingsHref} underline="hover" onClick={() => reveal(TECHNOLOGY_VERSIONS_ANCHOR)}>
                {t('pages.vulnerabilities.section.alerts.set')}
              </Link>
            </>
          )}
        </Typography>
      )}
      {/* The other cases need no line: a version out of the alerts says so, and counts its own. */}
      {data?.system_alerts === 'when_known' && !!data.excluded && (
        <Box sx={{ mb: 0.5 }}>
          <Link component={RouterLink} to={`${pageBase}&alerts=excluded`} underline="hover" sx={{ ...seeLinkSx, color: 'kanap.text.secondary' }}>
            {t('pages.vulnerabilities.reach.excluded', { count: data.excluded })}
          </Link>
        </Box>
      )}
      {search && search !== 'searched' && (
        <RelationsEmpty>
          <span
            role={search === 'collecting' || search === 'failed' ? 'status' : undefined}
            data-testid={search === 'failed' ? 'technology-vulnerabilities-failed' : 'technology-vulnerabilities-state'}
          >
            {search === 'no_version' && !!data?.published_cves
              ? t('pages.vulnerabilities.section.noVersionPublished', { count: data.published_cves })
              : t(STATE_SENTENCES[search])}
          </span>
          {search === 'no_version' && canEdit && (
            <>
              {' '}
              <Link component={RouterLink} to={settingsHref} underline="hover" onClick={() => reveal(TECHNOLOGY_VERSIONS_ANCHOR)}>
                {t('pages.vulnerabilities.section.addVersion')}
              </Link>
              {' · '}
              <Link component="button" type="button" underline="hover" onClick={() => setSuggesting(true)} sx={{ font: 'inherit', verticalAlign: 'baseline' }}>
                {t('workspace.technology.versions.suggest.open')}
              </Link>
            </>
          )}
          {search === 'no_identifier' && canEdit && (
            <>
              {' '}
              <Link component={RouterLink} to={`${location.pathname}${location.search}#${SOFTWARE_IDENTIFIERS_ANCHOR}`} replace underline="hover">
                {t('pages.vulnerabilities.section.addIdentifier')}
              </Link>
            </>
          )}
        </RelationsEmpty>
      )}
      {suggesting && <TechnologyVersionSuggestionsDialog technologyId={technologyId} onClose={() => setSuggesting(false)} />}
      {search === 'searched' && cves === 0 && (
        <RelationsEmpty>
          {data?.pending ? <span role="status">{t(STATE_SENTENCES.collecting)}</span> : t('pages.vulnerabilities.section.empty')}
        </RelationsEmpty>
      )}
      {query.isError && <RelationsEmpty>{t('pages.vulnerabilities.section.loadFailed')}</RelationsEmpty>}
      {versions.length > 0 && (
        <>
          {rows.length > 0 && (
            <RelationsTable
              columns={columns}
              rows={rows}
              rowKey={(row) => (row.kind === 'title' ? 'unused' : `${row.kind}:${row.version.version_id ?? 'none'}`)}
              rowMuted={(row) => row.kind === 'installed' && row.version.alerts === false}
              ariaLabel={t('pages.vulnerabilities.section.title')}
            />
          )}
          {readPublished && !unusedFolded && published.isLoading && (
            <RelationsEmpty><span role="status">{t('pages.vulnerabilities.section.publishedLoading')}</span></RelationsEmpty>
          )}
          {readPublished && !unusedFolded && published.isError && <RelationsEmpty>{t('pages.vulnerabilities.section.publishedFailed')}</RelationsEmpty>}
          {cves > 0 && (
            <Box sx={{ mt: 1 }}>
              <Link component={RouterLink} to={`${pageBase}&alerts=all&state=all`} underline="hover" sx={{ fontSize: 13 }}>
                {t('pages.vulnerabilities.section.seeAll')}
              </Link>
            </Box>
          )}
        </>
      )}
    </RelationsSection>
  );
}
