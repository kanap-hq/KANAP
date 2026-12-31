import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Features } from '../config/features';
import { cveListEnabled } from './cve-list-feed.service';
import { NvdFeedService, type Behind } from './nvd-feed.service';
import type { EntityManager } from 'typeorm';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { InventoryNamesService } from '../inventory/inventory-names.service';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { assertSetFilterModes, escapeLikePattern } from '../common/ag-grid-filtering';
import { BULK_MAX_ROWS, bulkListChanged, bulkTooMany, parseBulkConfirmation, parseBulkSelection } from '../common/bulk-edit/bulk-edit';
import { languageOf } from '../common/csv-sheet';
import type { CsvLanguage } from '../common/csv-sheet/types';
import { typedTextRows, writeListExport, type ListExportFile } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import { packagedNumber } from '../technologies/package-version';
import { readSoftware, UUID_RE } from '../technologies/technology-rows';
import { effectiveCatalogProducts } from '../technologies/catalog/technology-catalog.service';
import { gridTextClause, gridTextModel } from '../technologies/technologies.service';
import { assetInServiceSql, inServiceSql, TechnologyReachService } from '../technologies/technology-reach.service';
import { compareVersionLabels, versionOrderSql } from '../technologies/version-order';
import type { ParsedAffected, ParsedAffectedVersion } from './cve-record';
import { probesOf } from './cve-affected-rules';
import { productsOf, readCveNames, VulnerabilityMatchService, type JudgedVersion } from './vulnerability-match.service';
import { rowAlertsSql, vulnerabilityAlertsSql } from './vulnerability-alerts';
import { mayBeFixedRowSql, numbersInUse, withoutNumber, type WithoutNumber } from './exact-number';
import { publishedNamingCount, vulnerabilitySearchStates, type VulnerabilitySearchState } from './vulnerability-search-state';
import { readDistributions } from './distribution-platforms';
import { distributionReadings, linuxPackagesOn } from './linux-packages/linux-advisories-feed.service';
import { BEHIND } from './inventory-links';
import { withWarning, type SourceWarning } from './vulnerability-source-state';
import { packagesInServiceSql, readContainers, type ContainerOf } from './linux-packages/package-counts';
import { packageLabelSql, packagesWithCve, readPackageCves, type PackageFilters } from './linux-packages/package-updates';
import { alertedLink, answeredLinkKey, answeredLinks, applicationCountsForTenantSql, applicationLinksSql, applicationsOfServers, assetCountLinksSql, assetCountsForTenantSql, assetLinksSql, carriersOfSubjects, countedNumbersSql, countingRowSql, countsLink, directReachOfTechnologies, EFFECTIVE_SCORE, EFFECTIVE_SEVERITY, exploitedSql, linkTestOf, numberNamesSql, openRowSql, reopenedRowSql, rowJoinsSql, rowOnApplicationsSql, rowOnAssetsSql, ruledOutRowSql, severeSql, technologyInEstateSql, type AlertMode, type LinkKey, type LinkTest, type PackageCarriers, type RowKey } from './vulnerability-reach-counts';
import type { VendorFix } from './kadratis-feed-format';
import type { CatalogBranches } from './vulnerability-arbitration';
import { KADRATIS_SOURCE, kadratisFeedOn, kadratisFeedShipped, kadratisGeneratedAt, presentVendorFix, vendorFixesOf } from './vendor-fixes';
import { publishedCounts } from './vulnerability-published';
import { withSqlServerUpdates } from './sql-server-names';
import { MATCH_SOURCES, NOT_RATED, severityOf, VULNERABILITY_STATES, type MatchBasis, type MatchSource, type VulnerabilityState } from './vulnerability-rules';
import { systemAlertsOf } from './vulnerability-settings.service';
import { SIGNAL_FEED_SOURCES, type SignalFeedSource } from './vulnerability-signals.service';
import { cumulativeMonthSql } from './windows-cumulative-updates';
import { APPLICATION_MARKS, firstApplications, firstNames, markedApplications, namedServers, readableApplications, topCriticality, type ReadableApplication } from './vulnerability-reach-names';
import { notVerified, softwareAskedAbout, softwareWithoutIdentifier, type NotVerified, type NotVerifiedScope } from './vulnerability-not-verified';
import { everyKind, isSoftwareKind, softwareReference, softwareReferenceSql, SOFTWARE_KINDS, type SoftwareKind } from '../technologies/software-kind';
import { applicationsOfSoftware, type SoftwareApplication } from '../technologies/software-applications';
import { announcedInMailSql } from './vulnerability-mail-log';

/** The sheet of the vulnerabilities workbook. */
const VULNERABILITIES_SHEET: Record<CsvLanguage, string> = { en: 'Vulnerabilities', fr: 'Vulnérabilités', de: 'Schwachstellen', es: 'Vulnerabilidades' };

export type VulnOpts = {
  manager: EntityManager;
  tenantId: string;
  userId?: string | null;
  /** The audit row's source: the screen leaves it out (`user`), Plaid names its preview. */
  audit?: AuditSourceOptions;
};
/** The applications the caller reads: null without the `applications` read right, a Business Contributor's own only. */
export type ApplicationsAccess = { scope?: ParticipationAccessScope } | null;

/** An option of the page's asset or application filter: its id, its business reference and its name. */
export type VulnerabilitySubjectOption = { id: string; reference: string | null; name: string };

/** A key no request can write: a filter of `outcome` is only ever read by the server. */
export const ROWS_LEFT = Symbol('rows left');
/** `rows`: their ids. `packages`: how many of the CVE are left on Linux packages alone, which the list does not hold. */
export type RowsLeft = { rows: string[]; packages: number };
/** The CVE a list of what is out of the alerts leaves aside, another row or a package having them in the alerts. As `ROWS_LEFT`, no request writes it. */
export const CVES_ALERTED = Symbol('cves alerted');

export type VulnerabilityFilters = {
  severity?: unknown;
  state?: unknown;
  editor?: unknown;
  technology?: unknown;
  /**
   * Assets (id or `AST-n`, comma separated): the rows in their direct links
   * (`vulnerability-reach-counts.ts`). An unknown asset is a 400.
   */
  asset?: unknown;
  /**
   * Applications (id or `APP-n`, comma separated): the rows they declare or their servers have in a
   * direct link. An unknown application, or one the user does not read, is a 400.
   */
  application?: unknown;
  /**
   * `critical` (the highest business criticality of the workspace), `external_facing` (open to the Internet), or both,
   * comma separated: the rows of the applications the user reads that have one of these marks, as `application` keeps
   * them. Anything else, or a user who reads no application, is a 400.
   */
  application_marks?: unknown;
  /**
   * `1`: the rows whose technology touches the estate (installed on an asset in service or declared
   * by an application in service, `technologyInEstateSql`), as the home tile counts them. `0` or
   * absent: no filter. Anything else is a 400.
   */
  estate?: unknown;
  /**
   * The id of a vulnerability e-mail: the rows it announced, whatever became of them (`announcedInMailSql`).
   * An id nobody knows here matches no row.
   */
  digest?: unknown;
  from?: unknown;
  to?: unknown;
  q?: unknown;
  limit?: unknown;
  offset?: unknown;
  /** The list grid (lot T6b): its JSON filter model, `field:DIR` sort and page from 1. */
  filters?: unknown;
  sort?: unknown;
  page?: unknown;
  /**
   * Which rows the list, the export, the filter values and a bulk `all` reach (lot V1).
   * `included` (default): the rows that alert. `excluded`: the others. `all`: both.
   */
  alerts?: unknown;
  /** `yes` or `no`: known to be exploited (CISA KEV or the EU KEV). */
  exploited?: unknown;
  /** A number: the minimum EPSS probability, from 0 to 1. */
  epss?: unknown;
  /**
   * Which feed produced the row. `nvd` keeps a row the NVD matched, `cve_org` a row CVE.org
   * matched, `kadratis` a row the vendors' fixes concern, `both` a row the NVD and CVE.org both
   * matched. A row several sources matched stays in each of them.
   */
  source?: unknown;
  /**
   * `partly_closed` or `not_closed`: the CVE one of the totals of the updates to make counts, on the rows where
   * no update closes them. The controller reads those rows (`VulnerabilityUpdatesService.withRowsLeft`) into `ROWS_LEFT`.
   * `out_of_alerts`: the CVE no total counts, every row of theirs being out of the alerts (`CVES_ALERTED`).
   */
  outcome?: unknown;
  /** With `outcome`: what the updates counted have to do (`update`, `version`, `restart`, `none`, comma separated), as their own filter says it. */
  action?: unknown;
  [ROWS_LEFT]?: RowsLeft;
  [CVES_ALERTED]?: string[];
};

/** At most this many rows (technology version and CVE) in one change of state in bulk (`common/bulk-edit`). */
export { BULK_MAX_ROWS };
/** Rows written by one statement of a bulk change. */
const BULK_BATCH = 500;

/** Known to be exploited: in the CISA KEV or the EU KEV (a null flag counts as not). */
const EXPLOITED_SQL = exploitedSql('c');
/** The page of a CVE in the European vulnerability database. */
const EUVD_VULNERABILITY_URL = 'https://euvd.enisa.europa.eu/vulnerability/';

/**
 * What the list, the detail, the export and the per-version summary show.
 * The NVD cache wins when it holds a score. A CVE the NVD received and has not scored yet
 * (`cvss_score` null) falls back to the CVE.org record (`r`). The summary text falls back only
 * when the cache summary is blank, whether or not the cache has a score.
 * The severity and the score are `EFFECTIVE_SEVERITY` and `EFFECTIVE_SCORE` of
 * `vulnerability-reach-counts.ts`, the one definition.
 * `score_source` is `nvd` when that cache score belongs to an NVD row (`nvd_status` set). A CVE
 * only CVE.org matched is copied into the cache with `nvd_status` null, and stays `cve_org`.
 */
export const EFFECTIVE_SUMMARY = `(CASE WHEN NULLIF(btrim(c.summary), '') IS NOT NULL THEN c.summary ELSE COALESCE(r.summary, c.summary) END)`;
export const EFFECTIVE_CVSS_VERSION = `(CASE WHEN c.cvss_score IS NOT NULL THEN c.cvss_version ELSE COALESCE(r.cvss_version, c.cvss_version) END)`;
export const EFFECTIVE_CVSS_VECTOR = `(CASE WHEN c.cvss_score IS NOT NULL THEN c.cvss_vector ELSE COALESCE(r.cvss_vector, c.cvss_vector) END)`;
export const SCORE_SOURCE_SQL = `(CASE WHEN COALESCE(c.cvss_score, r.cvss_score) IS NULL THEN NULL WHEN c.cvss_score IS NOT NULL AND c.nvd_status IS NOT NULL THEN 'nvd' ELSE 'cve_org' END)`;
/** What the severity filters read: a flaw without one has `NOT_RATED`. */
const FILTERED_SEVERITY = `COALESCE(${EFFECTIVE_SEVERITY}, '${NOT_RATED}')`;
const SEVERITY_ORDER = `CASE ${EFFECTIVE_SEVERITY} WHEN 'critical' THEN 5 WHEN 'high' THEN 4 WHEN 'medium' THEN 3 WHEN 'low' THEN 2 WHEN 'none' THEN 1 ELSE 0 END`;

/** The grid's sortable columns. */
const GRID_SORTS: Record<string, string> = {
  severity: 'severity', // SEVERITY_ORDER, then the score
  cvss_score: EFFECTIVE_SCORE,
  published_at: 'c.published_at',
  cve_id: 'c.cve_id',
  technology: 'lower(t.name)',
  epss: 'c.epss',
  exploited: EXPLOITED_SQL,
};

/** Signal columns of the cache, dates and ratios as text so the driver does not shift a day or a decimal. */
const SIGNAL_COLUMNS = `c.cisa_kev, c.kev_added_at::text AS kev_added_at, c.kev_ransomware, c.eu_kev,
            c.epss::text AS epss, c.epss_percentile::text AS epss_percentile, c.epss_date::text AS epss_date, c.euvd_id`;

/** A grid date filter (`equals`, `greaterThan`, `lessThan`, `inRange`) on a day column. */
function gridDateClause(expr: string, model: any, push: (value: unknown) => string): string | null {
  if (!model || model.filterType !== 'date') return null;
  // A real day or nothing: `2026-02-31` parses in JavaScript but not in PostgreSQL (a 400, never a 500).
  const day = (value: unknown) => {
    if (value === null || value === undefined || value === '') return null;
    const text = String(value).slice(0, 10);
    if (!DAY_RE.test(text) || Number.isNaN(Date.parse(text)) || new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) !== text) {
      throw new BadRequestException('The publication date filter must be a day (YYYY-MM-DD).');
    }
    return text;
  };
  const from = day(model.dateFrom);
  const to = day(model.dateTo);
  switch (model.type) {
    case 'blank': return `${expr} IS NULL`;
    case 'notBlank': return `${expr} IS NOT NULL`;
    case 'greaterThan': return from ? `${expr} >= (${push(from)}::date + 1)` : null;
    case 'lessThan': return from ? `${expr} < ${push(from)}::date` : null;
    case 'inRange': return from && to ? `${expr} >= ${push(from)}::date AND ${expr} < (${push(to)}::date + 1)` : null;
    default: return from ? `${expr} >= ${push(from)}::date AND ${expr} < (${push(from)}::date + 1)` : null;
  }
}

/** A grid number filter on `expr`. */
function gridNumberClause(expr: string, model: any, push: (value: unknown) => string): string | null {
  if (!model || model.filterType !== 'number') return null;
  const n = Number(model.filter);
  const ok = model.filter !== null && model.filter !== '' && Number.isFinite(n);
  const ops: Record<string, string> = { equals: '=', notEqual: '<>', lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=' };
  if (model.type === 'blank') return `${expr} IS NULL`;
  if (model.type === 'notBlank') return `${expr} IS NOT NULL`;
  if (model.type === 'inRange') {
    const to = Number(model.filterTo);
    return ok && Number.isFinite(to) ? `${expr} BETWEEN ${push(n)}::numeric AND ${push(to)}::numeric` : null;
  }
  return ok && ops[model.type ?? 'equals'] ? `${expr} ${ops[model.type ?? 'equals']} ${push(n)}::numeric` : null;
}

const CVE_RE = /^CVE-\d{4}-\d{4,}$/;
/** At most this many rows in one exported file. */
const EXPORT_LIMIT = 10000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Versions of one CVE.org block shown on a detail row. The rest stay counted. */
const MATCH_VERSION_CAP = 20;

type Row = {
  id: string;
  technology_id: string;
  technology_version_id: string | null;
  cve_id: string;
  state: VulnerabilityState;
  note: string | null;
  match_basis: MatchBasis;
  matching: boolean;
  detected_at: Date;
  state_changed_at: Date | null;
  state_changed_by_name: string | null;
  /** The versions newly concerned that put the row back to review; null when a person chose its state. */
  reopened_for: Array<string | null> | null;
  technology_name: string;
  technology_kind: SoftwareKind;
  technology_item_number: number;
  editor: string | null;
  version_label: string | null;
  /** The version as the matching reads it (`installedVersion`). */
  version_cpe: string | null;
  version_catalog_key: string | null;
  /** Whether this row alerts, for one of its links at least (`rowAlertsSql`). */
  alerts: boolean;
  /** The exact numbers it does not concern, and those it counts alone, null for all of them (`countsLink`). */
  cleared_versions: string[];
  counted_versions: string[] | null;
  /** The feeds that produced the row, as stored (`cve_org`, `nvd`, `kadratis`). */
  match_sources: string[] | null;
  /** The matching's last verdict: the source that decided, since when, and the fix it names. */
  verdict_source: MatchSource | null;
  verdict_at: Date | null;
  verdict_fixed_version: string | null;
  /** A link without an exact number may already have that fix (`exact-number.ts`). */
  may_be_fixed: boolean;
  /** Set aside by the cumulative updates of Windows: the month of the update that fixed it, `2020-08`. */
  verdict_update_month: string | null;
};

/** A row of the list grid: the row, with its CVE. */
type GridRow = Row & Omit<Cve, 'cvss_vector' | 'reference_urls'>;

type Cve = {
  cve_id: string;
  summary: string | null;
  cvss_score: string | null;
  /** `nvd` when the cache score is an NVD row, `cve_org` when the shown score is the record's, null with no score. */
  score_source: 'nvd' | 'cve_org' | null;
  severity: string | null;
  cvss_version: string | null;
  cvss_vector: string | null;
  published_at: Date | null;
  last_modified_at: Date | null;
  nvd_status: string | null;
  reference_urls: string[];
  cisa_kev: boolean | null;
  kev_added_at: string | null;
  kev_ransomware: boolean | null;
  eu_kev: boolean | null;
  epss: string | null;
  epss_percentile: string | null;
  epss_date: string | null;
  euvd_id: string | null;
};

/** The CVE.org record beside the cache, when `cves()` joined it. Absent from a list row. */
type CveWithRecord = Cve & {
  record_cve_id: string | null;
  record_assigner: string | null;
  record_published_at: Date | null;
  record_updated_at: Date | null;
  record_state: string | null;
};

function commaList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value.join(',') : String(value ?? '');
  return Array.from(new Set(raw.split(',').map((v) => v.trim()).filter(Boolean)));
}

function cveIdOrThrow(value: unknown): string {
  const id = String(value ?? '').trim().toUpperCase();
  if (!CVE_RE.test(id)) throw new NotFoundException('Vulnerability not found');
  return id;
}

function dayText(value: string | Date | null | undefined): string | null {
  if (value == null || value === '') return null;
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  return DAY_RE.test(text) ? text : null;
}

function ratio(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** `yes` / `true` / `1`, `no` / `false` / `0`, or nothing. Anything else is a 400. */
function exploitedChoice(value: unknown): boolean | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'yes' || raw === 'true' || raw === '1') return true;
  if (raw === 'no' || raw === 'false' || raw === '0') return false;
  throw new BadRequestException('exploited must be yes or no.');
}

/** `1`: only the rows touching the estate. `0` or nothing: no filter. Anything else is a 400. */
function estateChoice(value: unknown): boolean {
  const raw = String(value ?? '').trim();
  if (raw === '' || raw === '0') return false;
  if (raw === '1') return true;
  throw new BadRequestException('estate must be 1 or 0.');
}

/** The feeds of a row, in a stable order (`MATCH_SOURCES`). */
function sortedSources(value: unknown): MatchSource[] {
  const raw = Array.isArray(value) ? value : [];
  return MATCH_SOURCES.filter((source) => raw.includes(source));
}

/** The CSV cell: the names of the sources, such as `NVD, CVE.org`. */
function sourceLabel(sources: readonly MatchSource[]): string {
  const labels: string[] = [];
  if (sources.includes('nvd')) labels.push('NVD');
  if (sources.includes('cve_org')) labels.push('CVE.org');
  if (sources.includes('kadratis')) labels.push('Kadratis');
  return labels.join(', ');
}

type SourceChoice = MatchSource | 'both';

const isSourceChoice = (value: string): value is SourceChoice => value === 'both' || (MATCH_SOURCES as readonly string[]).includes(value);

/** A source or `both`, or nothing. Anything else is a 400. */
function sourceChoice(value: unknown): SourceChoice | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (isSourceChoice(raw)) return raw;
  throw new BadRequestException('source must be nvd, cve_org, kadratis or both.');
}

/** A row the named feed matched. `both` keeps a row the NVD and CVE.org both matched. */
const SOURCE_SQL: Record<SourceChoice, string> = {
  nvd: `'nvd' = ANY (tv.match_sources)`,
  cve_org: `'cve_org' = ANY (tv.match_sources)`,
  kadratis: `'kadratis' = ANY (tv.match_sources)`,
  both: `tv.match_sources @> ARRAY['cve_org', 'nvd']::text[]`,
};

/** The value of the `match` filter for the rows whose exact number may settle them (`exact-number.ts`). */
const MAY_BE_FIXED = 'may_be_fixed';

/**
 * The values of the `match` filter for the rows that no longer match: a source ruled the row out, or
 * none did (its version is no longer in use, for example).
 */
const UNMATCHED_SQL: Record<string, string> = {
  ruled_out: '(NOT tv.matching AND tv.verdict_source IS NOT NULL)',
  no_longer_matches: '(NOT tv.matching AND tv.verdict_source IS NULL)',
};

/** The minimum EPSS probability, or nothing. A value that is not a number from 0 to 1 is a 400. */
function epssMinimum(value: unknown): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new BadRequestException('epss must be a number from 0 to 1.');
  return n;
}

function presentCve(c: Omit<Cve, 'cvss_vector' | 'reference_urls'>) {
  const cisa = c.cisa_kev === true;
  const eu = c.eu_kev === true;
  return {
    cve_id: c.cve_id,
    summary: c.summary,
    cvss_score: c.cvss_score == null ? null : Number(c.cvss_score),
    score_source: c.score_source === 'nvd' || c.score_source === 'cve_org' ? c.score_source : null,
    severity: c.severity,
    cvss_version: c.cvss_version,
    published_at: c.published_at,
    last_modified_at: c.last_modified_at,
    nvd_status: c.nvd_status,
    cisa_kev: cisa,
    eu_kev: eu,
    exploited: cisa || eu,
    kev_added_at: dayText(c.kev_added_at),
    kev_ransomware: c.kev_ransomware == null ? null : c.kev_ransomware === true,
    epss: ratio(c.epss),
    epss_percentile: ratio(c.epss_percentile),
    epss_date: dayText(c.epss_date),
    euvd_id: c.euvd_id ?? null,
  };
}

/** The matching's last verdict, as every answer gives it. */
function presentVerdict(r: Row) {
  return { verdict_source: r.verdict_source, verdict_at: r.verdict_at, verdict_fixed_version: r.verdict_fixed_version, verdict_update_month: r.verdict_update_month };
}

/** A row to review that no longer matches: kept as a trace, it concerns nothing any more. */
const isRuledOut = (r: Row) => r.state === 'to_review' && !r.matching;

function presentRow(r: Row) {
  return {
    id: r.id,
    technology_version_id: r.technology_version_id,
    version_label: r.version_label,
    /** No version named: the technology is in use with links that name none. */
    potential: r.match_basis === 'version_unknown',
    match_basis: r.match_basis,
    matching: r.matching,
    state: r.state,
    note: r.note,
    state_changed_at: r.state_changed_at,
    state_changed_by_name: r.state_changed_by_name,
    reopened_for: r.reopened_for,
    detected_at: r.detected_at,
    alerts: r.alerts,
    match_sources: sortedSources(r.match_sources),
    ...presentVerdict(r),
    may_be_fixed: r.may_be_fixed,
  };
}

type FeedMatch = { source: MatchSource; [key: string]: unknown };

/** What the NVD and CVE.org name for a technology, and the vendor's fix with the catalog entry its branches are read in. */
type TechnologyMatches = { nvd: FeedMatch[]; cve_org: FeedMatch[]; vendor: { fix: VendorFix; catalog: CatalogBranches } | null };

/** The vendor's fix as this row's version reads it. */
function vendorMatches(row: Row, vendor: TechnologyMatches['vendor']): FeedMatch[] {
  if (!vendor) return [];
  const version = { label: row.version_label, cpe_version: row.version_cpe, catalog_key: row.version_catalog_key };
  return [{ source: 'kadratis', ...presentVendorFix(vendor.fix, version, vendor.catalog, row.verdict_fixed_version) }];
}

/** Rows of one CVE grouped per technology, versions by label (unknown version last). */
function groupByTechnology(rows: Row[], matchesByTechnology: Map<string, TechnologyMatches>, softwareOf: Map<string, SoftwareApplication[]>, unnumbered: Map<string, WithoutNumber>, reach: Parameters<typeof numbersOf>[1]) {
  const byTech = new Map<string, { technology_id: string; kind: SoftwareKind; software_of: SoftwareApplication[]; reference: string | null; name: string; editor: string | null; versions: Array<ReturnType<typeof presentRow> & { without_number: WithoutNumber | null; numbers: RowNumbers; matches: FeedMatch[] }> }>();
  for (const r of rows) {
    const entry = byTech.get(r.technology_id) ?? {
      technology_id: r.technology_id,
      kind: r.technology_kind,
      software_of: [],
      reference: softwareReference(r.technology_kind, r.technology_item_number),
      name: r.technology_name,
      editor: r.editor,
      versions: [],
    };
    const prepared = matchesByTechnology.get(r.technology_id) ?? { cve_org: [], nvd: [], vendor: null };
    // A version the feed did not match carries none of that feed's criteria, unless the sources
    // disagree on it or one of them ruled it out: every reading then shows.
    const everyReading = !r.matching || r.match_basis === 'sources_disagree';
    const matches = (everyReading ? MATCH_SOURCES : sortedSources(r.match_sources))
      .flatMap((source) => (source === 'kadratis' ? vendorMatches(r, prepared.vendor) : prepared[source]));
    entry.versions.push({ ...presentRow(r), without_number: withoutNumberOf(r, unnumbered), numbers: numbersOf(r, reach), matches });
    for (const one of softwareOf.get(rowKey(r.technology_id, r.technology_version_id)) ?? []) if (!entry.software_of.some(({ id }) => id === one.id)) entry.software_of.push(one);
    byTech.set(r.technology_id, entry);
  }
  const list = Array.from(byTech.values());
  for (const t of list) {
    t.software_of.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
    // Newest number first (`version-order.ts`), the unknown version last.
    t.versions.sort((a, b) => (a.version_label == null ? 1 : 0) - (b.version_label == null ? 1 : 0)
      || compareVersionLabels(a.version_label, b.version_label));
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** A row that counts, as the updates to make read it. */
export type RowToUpdate = RowKey & {
  id: string;
  cve_id: string;
  /** Whether it passes the filters on the vulnerabilities: only those are listed and counted. */
  shown: boolean;
  /** Whether the quick search finds it by itself, and not only on the servers and the applications it names (`carried`). */
  named: boolean;
  severe: boolean;
  exploited: boolean;
  /** Maybe fixed already on a link without an exact number (`exact-number.ts`). */
  may_be_fixed: boolean;
  cleared_versions: string[];
  counted_versions: string[] | null;
  /** When the NVD and CVE.org were last read on this CVE, as one text. */
  edition: string;
};

/** What one update changes: the links of one technology, one version and one exact number. */
export const updateLinkKey = (link: LinkKey) => JSON.stringify([link.technology_id, link.technology_version_id, link.installed_version]);

/** The filters and the columns that pick a software and where it is. The others pick vulnerabilities. */
const SOFTWARE_FILTERS = ['technology', 'technologies', 'editor', 'kind', 'version', 'asset', 'application', 'application_marks', 'estate'];
const pickFilters = (filters: object, ofSoftware: boolean) => Object.fromEntries(Object.entries(filters).filter(([key]) => SOFTWARE_FILTERS.includes(key) === ofSoftware));

/** The grid's filter model, empty when it cannot be read. */
export function gridModelOf(raw: unknown): Record<string, any> {
  try {
    const model = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return model && typeof model === 'object' ? model : {};
  } catch {
    return {};
  }
}

/** Whether the filters on the state, if any, keep what is to review. */
const asksToReview = (filters: VulnerabilityFilters) => {
  const states = commaList(filters.state);
  const ticked = gridModelOf(filters.filters).state?.values;
  return (states.length === 0 || states.includes('to_review')) && (!Array.isArray(ticked) || ticked.includes('to_review'));
};

const rowKey = (technologyId: string, versionId: string | null) => `${technologyId}|${versionId ?? ''}`;

/** The records without an exact number of a row it may settle; null for another row. */
const withoutNumberOf = (row: { technology_id: string; technology_version_id: string | null; may_be_fixed: boolean | number }, unnumbered: Map<string, WithoutNumber>): WithoutNumber | null => (
  row.may_be_fixed ? unnumbered.get(rowKey(row.technology_id, row.technology_version_id)) ?? null : null);

/** The links that name each row key (`rowKey`): the server or application, and the exact number. */
type LinksByKey = Map<string, Array<{ id: string; number: string | null }>>;

/**
 * The exact numbers a row concerns, newest first, as its servers and the applications the user reads hold them.
 * `unknown`: one of them gives none, and the version is all that is known there. A row no longer matching
 * concerns none: all of its numbers are given.
 */
export type RowNumbers = { names: string[]; total: number; unknown: boolean };
const NUMBERS_SHOWN = 10;
function numbersOf(row: Pick<Row, 'technology_id' | 'technology_version_id' | 'matching' | 'cleared_versions'>, reach: { installed: LinksByKey; apps: LinksByKey | null }, shown = NUMBERS_SHOWN): RowNumbers {
  const key = rowKey(row.technology_id, row.technology_version_id);
  const held = new Set([...(reach.installed.get(key) ?? []), ...(reach.apps?.get(key) ?? [])].map(({ number }) => number ?? '').filter((number) => !row.matching || !row.cleared_versions.includes(number)));
  const unknown = held.delete('');
  return { names: Array.from(held).sort(compareVersionLabels).slice(0, shown), total: held.size, unknown };
}

/** Whether a row of the page's queries alerts. */
const ROW_ALERTS = rowAlertsSql({ row: 'tv', technology: 't', version: 'v' });

/** The rows the `alerts` filter keeps: those that alert (the default), the others, or both. */
function alertMode(filters: VulnerabilityFilters): AlertMode {
  const mode = String(filters.alerts ?? '').trim().toLowerCase() || 'included';
  if (mode === 'included' || mode === 'excluded' || mode === 'all') return mode;
  throw new BadRequestException('alerts must be included, excluded or all.');
}

type NvdCriterion = {
  product: string;
  version_exact: string | null;
  version_start: string | null;
  start_including: boolean | null;
  version_end: string | null;
  end_including: boolean | null;
};

type AffectedRow = {
  id: string;
  container: 'cna' | 'adp';
  vendor: string | null;
  product: string | null;
  vendor_key: string;
  product_key: string;
  default_status: ParsedAffected['default_status'];
  versions: unknown;
  cpe_products: string[] | null;
  cpes: string[] | null;
  package_name: string | null;
  collection_url: string | null;
  platforms: string[] | null;
  modules: string[] | null;
};

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** One NVD bound, with only the ends the criterion carries. */
function presentBound(row: NvdCriterion): Record<string, string | boolean> {
  const bound: Record<string, string | boolean> = {};
  // The NVD escapes the signs of a version (`11.2.1\+security-01`): a person reads it as the publisher writes it.
  const written = (version: string) => version.replace(/\\(?=[^\w\s])/g, '');
  if (row.version_exact) bound.exact = written(row.version_exact);
  if (row.version_start) {
    bound.start = written(row.version_start);
    bound.start_including = row.start_including === true;
  }
  if (row.version_end) {
    bound.end = written(row.version_end);
    bound.end_including = row.end_including === true;
  }
  return bound;
}

function boundSortKey(bound: Record<string, string | boolean>): string {
  return `${bound.exact ?? ''}\0${bound.start ?? ''}\0${bound.end ?? ''}`;
}

/** `*`, `-` or nothing: that side of the bound is open, as the row's text reads it. */
function openBound(value: string | boolean | undefined): boolean {
  if (typeof value !== 'string') return true;
  const text = value.trim();
  return text === '' || text === '*' || text === '-';
}

/**
 * Identity of one displayed bound. An exact version is the whole text. An open end does not
 * count, and neither does its flag. The same key as the page (`feedText.ts`).
 */
function nvdBoundKey(bound: Record<string, string | boolean>): string {
  const text = (value: string | boolean | undefined) => (openBound(value) || typeof value !== 'string' ? '' : value.trim());
  const exact = text(bound.exact);
  if (exact) return `e\0${exact}`;
  const start = text(bound.start);
  const end = text(bound.end);
  const flag = (side: string, value: string | boolean | undefined) => (side && value === true ? '1' : '0');
  return ['r', start, flag(start, bound.start_including), end, flag(end, bound.end_including)].join('\0');
}

/** First occurrence of each bound. The caller sorts afterwards, so the order stays the sort order. */
export function dedupeNvdBounds(versions: Array<Record<string, string | boolean>>): Array<Record<string, string | boolean>> {
  const seen = new Set<string>();
  const out: Array<Record<string, string | boolean>> = [];
  for (const bound of versions) {
    const key = nvdBoundKey(bound);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(bound);
  }
  return out;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Vulnerable criteria of this CVE whose product the technology declares, one object per product. */
function nvdMatches(criteria: NvdCriterion[], products: string[]): FeedMatch[] {
  const wanted = new Set(products);
  const byProduct = new Map<string, Array<Record<string, string | boolean>>>();
  for (const row of criteria) {
    const product = String(row.product ?? '').toLowerCase();
    if (!wanted.has(product)) continue;
    const list = byProduct.get(product) ?? [];
    list.push(presentBound(row));
    byProduct.set(product, list);
  }
  return Array.from(byProduct.entries())
    .sort((a, b) => compareText(a[0], b[0]))
    .map(([cpe, versions]) => ({
      source: 'nvd' as const,
      cpe,
      versions: dedupeNvdBounds(versions).sort((a, b) => compareText(boundSortKey(a), boundSortKey(b))),
    }));
}

function compactVersion(value: unknown): ParsedAffectedVersion {
  const item = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    version: textOrNull(item.version),
    status: item.status === 'affected' || item.status === 'unaffected' || item.status === 'unknown' ? item.status : null,
    versionType: textOrNull(item.versionType),
    lessThan: textOrNull(item.lessThan),
    lessThanOrEqual: textOrNull(item.lessThanOrEqual),
    changes: Array.isArray(item.changes) ? item.changes as ParsedAffectedVersion['changes'] : [],
  };
}

/** CVE.org blocks this technology reaches, by a name or by a CPE product. `probesOf` decides. */
function orgMatches(blocks: AffectedRow[], names: ReturnType<typeof readCveNames>, products: string[]): FeedMatch[] {
  const matched = blocks.flatMap((block) => {
    const parsed: ParsedAffected = {
      container: block.container,
      vendor: block.vendor,
      product: block.product,
      vendor_key: block.vendor_key,
      product_key: block.product_key,
      default_status: block.default_status,
      versions: [],
      cpe_products: block.cpe_products ?? [],
      cpes: block.cpes ?? [],
      package_name: block.package_name,
      collection_url: block.collection_url,
      platforms: block.platforms ?? [],
      modules: block.modules ?? [],
    };
    const probes = probesOf(names, products, parsed);
    if (probes.length === 0) return [];
    const versions = Array.isArray(block.versions) ? block.versions : [];
    const item: FeedMatch = {
      source: 'cve_org',
      vendor: block.vendor,
      product: block.product,
      cpe: probes.find((probe) => probe.precisionProduct)?.precisionProduct ?? null,
      container: block.container,
      default_status: block.default_status,
      versions: versions.slice(0, MATCH_VERSION_CAP).map(compactVersion),
      versions_total: versions.length,
    };
    if (block.package_name) item.package_name = block.package_name;
    if (block.platforms && block.platforms.length > 0) item.platforms = block.platforms;
    if (block.modules && block.modules.length > 0) item.modules = block.modules;
    return [{ item, vendor: block.vendor ?? '', product: block.product ?? '', container: block.container, id: Number(block.id) }];
  });
  matched.sort((a, b) => compareText(a.vendor, b.vendor) || compareText(a.product, b.product) || compareText(a.container, b.container) || a.id - b.id);
  return matched.map((entry) => entry.item);
}

/** An error kept from an attempt that is newer than the last success. No success yet counts as newer. */
function feedFailing(row: { last_error: string | null; last_attempt_at: Date | string | null; last_success_at: Date | string | null } | undefined): boolean {
  if (!row?.last_error || !row.last_attempt_at) return false;
  if (!row.last_success_at) return true;
  return new Date(row.last_attempt_at).getTime() > new Date(row.last_success_at).getTime();
}

/**
 * How fresh each feed is, as the page reads it (`GET /vulnerabilities/sources`, field `items`)
 * and the assistant (`feeds`). The NVD and CVE.org are always named, with null dates when no pass
 * has written a row; the Kadratis feed is named when this version ships a key to check it, with the
 * date of the file it last read (`generated_at`). `warning` says when a source no longer says what it should
 * (`vulnerability-source-state.ts`). `failing` is true when the last attempt is newer than the last success and an
 * error was kept. The error text stays in the database: it can name a mirror.
 * `vulnerability_feed_sources` is a platform table, shared by every tenant: it has no tenant column.
 * The exploitation catalogues are `vulnerabilitySignalSources` (the route's `signals`).
 */
export async function vulnerabilityFeedSources(mg: Pick<EntityManager, 'query'>) {
  const sources = (['nvd', 'cve_org', 'kadratis'] as const).filter((source) => source !== 'kadratis' || kadratisFeedShipped());
  const rows: Array<{ source: string; last_success_at: Date | null; last_attempt_at: Date | null; last_error: string | null; cursor: unknown }> = await mg.query(
    `SELECT source, last_success_at, last_attempt_at, last_error, cursor
       FROM vulnerability_feed_sources
      WHERE source = ANY($1::text[])`,
    [sources],
  );
  const bySource = new Map(rows.map((row) => [row.source, row]));
  const enabled: Record<MatchSource, boolean> = {
    nvd: Features.VULNERABILITY_FEED_ENABLED,
    cve_org: cveListEnabled(),
    kadratis: kadratisFeedOn(),
  };
  return sources.map((source) => {
    const row = bySource.get(source);
    return withWarning({
      source,
      last_success_at: row?.last_success_at ?? null,
      last_attempt_at: row?.last_attempt_at ?? null,
      failing: feedFailing(row),
      enabled: enabled[source],
      ...(source === 'kadratis' ? { generated_at: kadratisGeneratedAt(row?.cursor) } : {}),
    });
  });
}

/** One exploitation catalogue of `GET /vulnerabilities/sources` (`signals`). */
export type VulnerabilitySignalSource = {
  source: SignalFeedSource;
  last_success_at: Date | null;
  last_attempt_at: Date | null;
  failing: boolean;
  /** The vulnerability feed: the catalogues are read by that task, and by no switch of their own. */
  enabled: boolean;
  /** EPSS: the day of the scores (`cursor.score_date`). Null for the other catalogues. */
  score_date: string | null;
  warning: SourceWarning | null;
};

const SCORE_DAY = /^\d{4}-\d{2}-\d{2}$/;

function scoreDateOf(cursor: unknown): string | null {
  if (!cursor || typeof cursor !== 'object') return null;
  const value = (cursor as { score_date?: unknown }).score_date;
  return typeof value === 'string' && SCORE_DAY.test(value) ? value : null;
}

/**
 * How fresh each exploitation catalogue is. The four are always named, with null dates when no
 * pass has written a row. Same `failing` rule as `vulnerabilityFeedSources`, and the error text
 * stays in the database. `score_date` is the EPSS file's day of scores. `enabled` follows the
 * vulnerability feed: there is no separate switch.
 */
export async function vulnerabilitySignalSources(mg: Pick<EntityManager, 'query'>): Promise<VulnerabilitySignalSource[]> {
  const rows: Array<{ source: string; last_success_at: Date | null; last_attempt_at: Date | null; last_error: string | null; cursor: unknown }> = await mg.query(
    `SELECT source, last_success_at, last_attempt_at, last_error, cursor
       FROM vulnerability_feed_sources
      WHERE source = ANY($1::text[])`,
    [SIGNAL_FEED_SOURCES],
  );
  const bySource = new Map(rows.map((row) => [row.source, row]));
  const enabled = Features.VULNERABILITY_FEED_ENABLED;
  return SIGNAL_FEED_SOURCES.map((source) => {
    const row = bySource.get(source);
    return withWarning({
      source,
      last_success_at: row?.last_success_at ?? null,
      last_attempt_at: row?.last_attempt_at ?? null,
      failing: feedFailing(row),
      enabled,
      score_date: source === 'epss' ? scoreDateOf(row?.cursor) : null,
    });
  });
}

/**
 * The comparison of the sources with this workspace, when the last run could not make it (`nvd-feed.service.ts`): what
 * the page shows is then of `last_success_at`, whatever the date of the sources. Null when it was made.
 */
async function failedComparison(mg: Pick<EntityManager, 'query'>, tenantId: string) {
  if (!Features.VULNERABILITY_FEED_ENABLED) return null;
  const [row]: Array<{ behind: Behind | null }> = await mg.query(`SELECT ${BEHIND} AS behind FROM vulnerability_feed_sources WHERE source = 'nvd'`, [tenantId]);
  const failed = ([['comparison', row?.behind?.software], ['packages_comparison', row?.behind?.packages]] as const).find(([, at]) => at !== undefined);
  return failed ? withWarning({ source: failed[0], enabled: true, failing: true, last_success_at: failed[1] ?? null }) : null;
}

/** Every source of the page, each with its warning: the feeds, the exploitation catalogues, and the Linux distributions read. */
export async function vulnerabilitySourceReadings(mg: Pick<EntityManager, 'query'>, tenantId: string) {
  return {
    comparison: await failedComparison(mg, tenantId),
    items: await vulnerabilityFeedSources(mg),
    signals: await vulnerabilitySignalSources(mg),
    distributions: linuxPackagesOn()
      ? (await distributionReadings(mg)).map(({ source, last_success_at, last_attempt_at, failing }) => withWarning({ source, last_success_at, last_attempt_at, failing, enabled: true }))
      : [],
  };
}

function presentRecord(cve: CveWithRecord) {
  if (!cve.record_cve_id) return null;
  return {
    assigner: cve.record_assigner,
    published_at: cve.record_published_at,
    updated_at: cve.record_updated_at,
    state: cve.record_state,
  };
}

/**
 * The ids of the assets or applications `refs` name (an id or a business reference, `AST-n` or
 * `APP-n`, without case), and the references that name none. An application the user does not
 * read is unknown. One query, before the rows are read: a filter never reads them per row (the
 * page's filters and the assistant's, `ai-vulnerabilities.query.ts`).
 */
export async function vulnerabilitySubjectIds(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  kind: 'asset' | 'application',
  refs: string[],
  applications: ApplicationsAccess,
): Promise<{ ids: string[]; unknown: string[] }> {
  if (kind === 'application' && !applications) return { ids: [], unknown: refs };
  const wanted = refs.map((ref) => ref.toUpperCase());
  const params: unknown[] = [tenantId, wanted];
  const [table, reference] = kind === 'asset' ? ['assets', 'asset_reference'] : ['applications', 'sequential_id'];
  const scopeSql = kind === 'application' && applications?.scope
    ? (params.push(applications.scope.userId), `AND ${applicationParticipantCondition('s', `$${params.length}`)}`)
    : '';
  const found: Array<{ id: string; ref: string | null }> = await mg.query(
    `SELECT s.id::text AS id, upper(s.${reference}) AS ref
       FROM ${table} s
      WHERE s.tenant_id = $1 AND (upper(s.id::text) = ANY($2::text[]) OR upper(s.${reference}) = ANY($2::text[])) ${scopeSql}`,
    params,
  );
  const ids = new Set<string>();
  const unknown: string[] = [];
  for (const [i, ref] of wanted.entries()) {
    const hits = found.filter((row) => row.id.toUpperCase() === ref || row.ref === ref);
    if (hits.length === 0) unknown.push(refs[i]);
    for (const hit of hits) ids.add(hit.id);
  }
  return { ids: Array.from(ids), unknown };
}

/** The servers, the applications the person reads and their containers that a text names. */
export type SubjectsNamed = { assets: string[]; applications: string[]; containers: string[] };

/** By a part of the name (a server: of its host name too), or by the whole reference: `AST-1` is not `AST-10`. Null when it names none. */
async function subjectsNamed(mg: Pick<EntityManager, 'query'>, tenantId: string, text: string, applications: ApplicationsAccess): Promise<SubjectsNamed | null> {
  if (text.length < 2) return null;
  const params: unknown[] = [tenantId, `%${escapeLikePattern(text)}%`, text.toUpperCase()];
  const scope = applications?.scope ? (params.push(applications.scope.userId), ` AND ${applicationParticipantCondition('ap', `$${params.length}`)}`) : '';
  const read = applications ? '' : ' AND false';
  const [row]: SubjectsNamed[] = await mg.query(
    `SELECT ARRAY(SELECT a.id FROM assets a WHERE a.tenant_id = $1 AND ${assetInServiceSql('a')} AND (a.name ILIKE $2 OR a.hostname ILIKE $2 OR upper(a.asset_reference) = $3)) AS assets,
            ARRAY(SELECT ap.id FROM applications ap WHERE ap.tenant_id = $1 AND ${inServiceSql('ap')} AND (ap.name ILIKE $2 OR upper(ap.sequential_id) = $3)${read}${scope}) AS applications,
            ARRAY(SELECT s.id FROM application_sboms s JOIN applications ap ON ap.tenant_id = s.tenant_id AND ap.id = s.application_id AND ${inServiceSql('ap')}
                   WHERE s.tenant_id = $1 AND s.name ILIKE $2${read}${scope}) AS containers`,
    params,
  );
  return row.assets.length + row.applications.length + row.containers.length > 0 ? row : null;
}

/** The number of a CVE, whole or begun: it names a vulnerability, and no record. */
const CVE_NUMBER = /^CVE-(\d|$)/i;

/**
 * The vulnerabilities of a tenant (lot T6a): the rows of `technology_vulnerabilities` with the
 * CVE of the platform cache, and the servers and applications they reach. A row with a version
 * reaches the servers and applications whose link names that version; a row without version,
 * those whose link names none. Every count of servers and applications is of direct links
 * (`vulnerability-reach-counts.ts`), the servers as the technology list counts them (clusters
 * excluded, `directReachOfTechnologies`); the panel also lists what the deductions of the technology
 * layer reach through another asset (`TechnologyReachService`), marked and not counted.
 */
@Injectable()
export class VulnerabilitiesService {
  constructor(
    private readonly reach: TechnologyReachService,
    private readonly matcher: VulnerabilityMatchService,
    private readonly audit: AuditService,
    @Optional() private readonly feed?: NvdFeedService,
    @Optional() private readonly names?: InventoryNamesService,
  ) {}

  /** `vulnerabilitySubjectIds` for the query parameters: a reference that names nothing is a 400. */
  private async subjectIdsOrThrow(
    mg: EntityManager,
    tenantId: string,
    kind: 'asset' | 'application',
    refs: string[],
    applications: ApplicationsAccess,
  ): Promise<string[]> {
    const { ids, unknown } = await vulnerabilitySubjectIds(mg, tenantId, kind, refs, applications);
    if (unknown.length) throw new BadRequestException(`${kind} ${unknown[0]} is not an ${kind} of this workspace.`);
    return ids;
  }

  /** The applications `application_marks` asks for, none when no application has the mark; null without that filter. */
  private async markedIds(mg: EntityManager, tenantId: string, filters: VulnerabilityFilters, applications: ApplicationsAccess): Promise<string[] | null> {
    const asked = commaList(filters.application_marks);
    if (asked.length === 0) return null;
    const marks = APPLICATION_MARKS.filter((mark) => asked.includes(mark));
    if (marks.length < new Set(asked).size) throw new BadRequestException(`application_marks must be ${APPLICATION_MARKS.join(' or ')}, or both.`);
    // "None" would read as "nothing to fix" to a person who cannot see which applications are.
    if (!applications) throw new BadRequestException('application_marks needs the right to read applications.');
    return markedApplications(mg, tenantId, marks, applications);
  }

  /**
   * The WHERE clause of the filters, on `tv` (rows), `t` (technologies), `c` (cache) and `r` (CVE.org
   * record). `applications` is what the user reads: the application filters stay inside it.
   * `params` starts with the tenant (`$1`), as every caller's `tv.tenant_id = $1`.
   */
  private async filterSql(mg: EntityManager, tenantId: string, filters: VulnerabilityFilters, params: unknown[], applications: ApplicationsAccess): Promise<string> {
    const where: string[] = [];
    const push = (value: unknown) => { params.push(value); return `$${params.length}`; };
    // On an asset or an application, its own links decide: a server without a number is out of the
    // alerts of a system whose other servers are in. The rows' own setting then adds nothing.
    const mode = alertMode(filters);
    const link = linkTestOf(mode);
    where.push(...this.cveClauses(filters, push));
    const states = commaList(filters.state);
    if (states.length) {
      if (states.some((s) => !(VULNERABILITY_STATES as readonly string[]).includes(s))) {
        throw new BadRequestException('state must be to_review, handled or not_affected.');
      }
      where.push(`tv.state = ANY(${push(states)}::text[])`);
    }
    const editors = commaList(filters.editor).map((e) => e.toLowerCase());
    if (editors.length) where.push(`lower(t.editor) = ANY(${push(editors)}::text[])`);
    const technologies = commaList(filters.technology);
    if (technologies.length) {
      const ids: string[] = [];
      for (const ref of technologies) {
        try {
          ids.push((await readSoftware(mg, tenantId, ref, SOFTWARE_KINDS)).id);
        } catch (error) {
          if (error instanceof NotFoundException) throw new BadRequestException(`technology ${ref} is not a technology of this workspace.`);
          throw error;
        }
      }
      where.push(`tv.technology_id = ANY(${push(ids)}::uuid[])`);
    }
    // Direct links only (`vulnerability-reach-counts.ts`), as the counts.
    const assets = commaList(filters.asset);
    if (assets.length) where.push(rowOnAssetsSql({ tenant: '$1', ids: push(await this.subjectIdsOrThrow(mg, tenantId, 'asset', assets, applications)) }, 'tv', link));
    const apps = commaList(filters.application);
    if (apps.length) where.push(rowOnApplicationsSql({ tenant: '$1', ids: push(await this.subjectIdsOrThrow(mg, tenantId, 'application', apps, applications)) }, 'tv', link));
    const marked = await this.markedIds(mg, tenantId, filters, applications);
    if (marked) where.push(marked.length ? rowOnApplicationsSql({ tenant: '$1', ids: push(marked) }, 'tv', link) : 'false');
    if (estateChoice(filters.estate)) where.push(technologyInEstateSql('tv'));
    if (filters[ROWS_LEFT]) where.push(`tv.id = ANY(${push(filters[ROWS_LEFT].rows)}::uuid[])`);
    if (filters[CVES_ALERTED]) where.push(`NOT tv.cve_id = ANY(${push(filters[CVES_ALERTED])}::text[])`);
    const inMail = announcedInMailSql('tv', filters.digest, push);
    if (inMail) where.push(inMail);
    const text = await this.textClauses(mg, tenantId, filters.q, push, applications, link);
    const source = sourceChoice(filters.source);
    if (source) where.push(SOURCE_SQL[source]);
    const grid = await this.gridClauses(mg, tenantId, filters.filters, push, applications, link);
    where.push(...grid.clauses);
    const alerts = mode !== 'all' && !assets.length && !apps.length && !marked && !grid.onSubjects ? (mode === 'included' ? ROW_ALERTS : `NOT ${ROW_ALERTS}`) : null;
    // What a record of the text carries is judged on its own links, as under a filter on it.
    if (text?.carried) where.push(`(${alerts ? `(${text.named} AND ${alerts})` : text.named} OR ${text.carried})`);
    else where.push(...(text ? [text.named] : []), ...(alerts ? [alerts] : []));
    // A row ruled out since an e-mail announced it shows under the Match filter only, or with that e-mail.
    if (!inMail && !this.asksRuledOut(filters.filters)) where.push(`NOT ${ruledOutRowSql('tv')}`);
    return where.length ? `AND ${where.join(' AND ')}` : '';
  }

  /**
   * The quick search on a row: `named`, by its CVE, its software or its summary; `carried`, by the servers and the
   * applications of its links, each link meeting `link` (null when the text names none). Null without a text.
   */
  private async textClauses(
    mg: EntityManager, tenantId: string, raw: unknown, push: (value: unknown) => string, applications: ApplicationsAccess, link: LinkTest,
  ): Promise<{ named: string; carried: string | null; subjects: SubjectsNamed | null } | null> {
    const q = String(raw ?? '').trim();
    if (!q) return null;
    const like = push(`%${escapeLikePattern(q)}%`);
    const subjects = await this.subjectsOfText(q, mg, tenantId, applications);
    const on = subjects ? [
      ...(subjects.assets.length > 0 ? [rowOnAssetsSql({ tenant: '$1', ids: push(subjects.assets) }, 'tv', link)] : []),
      ...(subjects.applications.length > 0 ? [rowOnApplicationsSql({ tenant: '$1', ids: push(subjects.applications) }, 'tv', link)] : []),
    ] : [];
    return {
      named: `(tv.cve_id ILIKE ${like} OR t.name ILIKE ${like} OR ${softwareReferenceSql('t')} = ${push(q.toUpperCase())}::text OR ${EFFECTIVE_SUMMARY} ILIKE ${like})`,
      // Read once, apart from the rows: beside an OR the links would be read again for each of them.
      carried: on.length > 0 ? `tv.id IN (${on.map((clause) => `SELECT tv.id FROM technology_vulnerabilities tv ${rowJoinsSql()} WHERE tv.tenant_id = $1 AND ${clause}`).join(' UNION ALL ')})` : null,
      subjects,
    };
  }

  private subjectsOfText(q: string, mg: EntityManager, tenantId: string, applications: ApplicationsAccess): Promise<SubjectsNamed | null> {
    return CVE_NUMBER.test(q) ? Promise.resolve(null) : subjectsNamed(mg, tenantId, q, applications);
  }

  /** The servers, the containers and the applications a text names, as a filter on them would give them. */
  private async carriersNamed(q: string, { manager: mg, tenantId }: VulnOpts, applications: ApplicationsAccess): Promise<NotVerifiedScope['on'][number] | null> {
    const subjects = q ? await this.subjectsOfText(q, mg, tenantId, applications) : null;
    if (!subjects) return null;
    const servers = await carriersOfSubjects(mg, tenantId, 'asset', subjects.assets);
    const hosts = await carriersOfSubjects(mg, tenantId, 'application', subjects.applications);
    return { servers: [...servers.servers, ...hosts.servers], containers: [...hosts.containers, ...subjects.containers], applications: subjects.applications };
  }

  /** The filters that read the CVE alone (`c`, `r`): severity, publication, exploitation and EPSS. */
  private cveClauses(filters: VulnerabilityFilters, push: (value: unknown) => string): string[] {
    const where: string[] = [];
    const severities = commaList(filters.severity);
    if (severities.length) {
      const valid = severities.map(severityOf);
      if (valid.some((s) => !s)) throw new BadRequestException('severity must be critical, high, medium, low, none or unknown.');
      where.push(`${FILTERED_SEVERITY} = ANY(${push(valid)}::text[])`);
    }
    for (const [key, op] of [['from', '>='], ['to', '<']] as const) {
      const value = String(filters[key] ?? '').trim();
      if (!value) continue;
      // A real day: `2026-02-31` parses in JavaScript but not in PostgreSQL.
      if (!DAY_RE.test(value) || Number.isNaN(Date.parse(value)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new BadRequestException(`${key} must be a day (YYYY-MM-DD).`);
      // `to` is inclusive: before the next day.
      where.push(key === 'from' ? `c.published_at ${op} ${push(value)}::date` : `c.published_at ${op} (${push(value)}::date + 1)`);
    }
    const exploited = exploitedChoice(filters.exploited);
    if (exploited !== null) where.push(exploited ? EXPLOITED_SQL : `NOT ${EXPLOITED_SQL}`);
    const epssMin = epssMinimum(filters.epss);
    if (epssMin !== null) where.push(`c.epss >= ${push(epssMin)}::numeric`);
    return where;
  }

  /**
   * The filters of the page on the packages to update of the Linux servers (`package-updates.ts`): the
   * conditions on their flaws, the text looked for, and the servers and containers of each filter on assets or
   * applications. Null under a filter on what a package does not have (a technology, its kind, its editor, its
   * version, the source of a row), or under an e-mail, which names none: no package meets it.
   */
  async packageFilters(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess): Promise<PackageFilters | null> {
    const { manager: mg, tenantId } = opts;
    const grid = gridModelOf(filters.filters);
    const flaws = ['severity', 'cve_id', 'summary', 'cvss_score', 'epss', 'exploited', 'published_at'];
    if ([filters.technology, filters.editor, filters.source, filters.digest].some((value) => commaList(value).length > 0)) return null;
    // An unknown column is ignored, as it is for the rows (`gridClauses`).
    if (['editor', 'version', 'source', 'match', 'kind'].some((key) => grid[key] != null)) return null;
    // The column holds the technologies and the packages ticked: without a package, no line of theirs.
    const ticked = grid.technology && (Array.isArray(grid.technology.values) ? grid.technology.values.map((value: unknown) => String(value).trim()) : []);
    const named: string[] | null = ticked ? ticked.filter((value: string) => value && !UUID_RE.test(value) && !/^(TEC|UTI)-\d+$/i.test(value)) : null;
    if (named?.length === 0) return null;
    const params: unknown[] = [tenantId];
    const push = (value: unknown) => { params.push(value); return `$${params.length}`; };
    const where = this.cveClauses(filters, push);
    const model = Object.fromEntries(flaws.filter((key) => grid[key] != null).map((key) => [key, grid[key]]));
    where.push(...(await this.gridClauses(mg, tenantId, model, push, applications, linkTestOf('all'))).clauses);
    const on = await this.carriersAsked(filters, opts, applications);
    const text = String(filters.q ?? '').trim();
    return { where, params, text: text || null, carriers: await this.carriersNamed(text, opts, applications), packages: named, on };
  }

  /** The servers, the containers and the applications of each filter on assets or applications. */
  private async carriersAsked(filters: VulnerabilityFilters, { manager: mg, tenantId }: VulnOpts, applications: ApplicationsAccess): Promise<NotVerifiedScope['on']> {
    const grid = gridModelOf(filters.filters);
    const on: NotVerifiedScope['on'] = [];
    for (const kind of ['asset', 'application'] as const) {
      const asked = commaList(filters[kind]);
      const chosen = grid[kind]?.filterType === 'set' && Array.isArray(grid[kind].values) ? [grid[kind].values.map(String)] : [];
      for (const refs of [...(asked.length > 0 ? [asked] : []), ...chosen]) {
        const { ids } = await vulnerabilitySubjectIds(mg, tenantId, kind, refs, applications);
        on.push({ ...await carriersOfSubjects(mg, tenantId, kind, ids), applications: kind === 'application' ? ids : [] });
      }
    }
    const marked = await this.markedIds(mg, tenantId, filters, applications);
    if (marked) on.push({ ...await carriersOfSubjects(mg, tenantId, 'application', marked), applications: marked });
    return on;
  }

  /** The filters of the page on what was not verified (`vulnerability-not-verified.ts`): the records and the software, not the vulnerabilities. */
  private async notVerifiedScope(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess): Promise<NotVerifiedScope> {
    const grid = gridModelOf(filters.filters);
    const ticked = (column: string): string[] | null => (grid[column]?.filterType === 'set' && Array.isArray(grid[column].values) ? grid[column].values.filter((value: unknown) => typeof value === 'string') : null);
    const editors = commaList(filters.editor);
    const text = String(filters.q ?? '').trim();
    return {
      on: await this.carriersAsked(filters, opts, applications),
      software: [commaList(filters.technology), ticked('technology')].filter((refs): refs is string[] => refs !== null && refs.length > 0),
      editors: editors.length > 0 ? editors : ticked('editor'),
      kinds: ticked('kind'),
      // Under the number of a CVE, all of it: any of what is not verified may have it.
      text: text && !CVE_NUMBER.test(text) ? text : null,
      named: await this.carriersNamed(text, opts, applications),
      packages: await this.packageFilters(filters, opts, applications) !== null,
    };
  }

  /** What was not verified, under the filters on the records and the software. */
  async notVerified(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess): Promise<NotVerified> {
    return this.notVerifiedIn(opts, applications, await this.notVerifiedScope(filters, opts, applications));
  }

  /** What was not verified, on these records and this software; everything without them. */
  notVerifiedIn({ manager: mg, tenantId }: VulnOpts, applications: ApplicationsAccess, scope?: NotVerifiedScope): Promise<NotVerified> {
    const { names } = this;
    return notVerified(mg, tenantId, applications, scope, names && ((asked) => names.clearApplications(mg, tenantId, asked)));
  }

  /** The software an empty list is about, under its filters. */
  async softwareAskedAbout(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess): Promise<string[]> {
    return softwareAskedAbout(opts.manager, opts.tenantId, await this.notVerifiedScope(filters, opts, applications));
  }

  /** Of an empty list: the software its search or its filter names, for which nothing can be looked up. */
  async withoutIdentifier(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess) {
    return softwareWithoutIdentifier(opts.manager, opts.tenantId, applications, await this.notVerifiedScope(filters, opts, applications));
  }

  /** Whether the grid's `match` filter ticks the rows that no longer match. */
  private asksRuledOut(raw: unknown): boolean {
    try {
      const model = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const values = (model as Record<string, any> | null)?.match?.values;
      return Array.isArray(values) && values.some((value) => typeof value === 'string' && Object.hasOwn(UNMATCHED_SQL, value));
    } catch {
      return false;
    }
  }

  /**
   * The list grid's filter model (lots T6b, T6c), on rows: set filters on `severity` (`unknown`: not rated), `state`,
   * `editor` (without case), `technology` (id, `TEC-n` or `UTI-n`; another one, such as a package, matches no row),
   * `kind` (`technology`, `utility`, `application`: `software-kind.ts`) and
   * `version` (labels, `null` for the rows without version), text filters on `cve_id` and
   * `summary`, a number filter on `cvss_score` and `epss`, a date filter on `published_at`, a set
   * filter on `exploited` (`yes` / `no`; an unknown value matches nothing; `yes` and `no`
   * together match every row) and on `source` (`nvd`, `cve_org`, `kadratis`, `both`; an unknown value
   * matches nothing, several match the rows any of them would keep) and on `match` (the bases of
   * `MATCH_BASES` for the rows that match, `ruled_out` and `no_longer_matches` for those that no
   * longer do, which only these values bring back while to review); set filters on `asset` and
   * `application` (id, `AST-n` or `APP-n`: the rows in their direct links, as
   * `vulnerability-reach-counts.ts` counts them; an unknown asset, or an application unknown or
   * outside what the user reads, matches nothing; several values keep the rows of any of them, and
   * the two columns together the rows of both: the page's Servers and Applications columns).
   * An unreadable model or another column is ignored; `technologies` (the name before T6c) reads
   * as `technology`; a set filter in exclude mode is a 400. The assets and applications are read
   * once (`vulnerabilitySubjectIds`), before the rows; the tenant is `$1`. `link` is what a link of
   * these must meet, and `onSubjects` says that one of the two columns narrows the rows by it.
   */
  private async gridClauses(
    mg: EntityManager, tenantId: string, raw: unknown, push: (value: unknown) => string, applications: ApplicationsAccess, link: LinkTest,
  ): Promise<{ clauses: string[]; onSubjects: boolean }> {
    const none = { clauses: [], onSubjects: false };
    let model: Record<string, any>;
    try {
      model = typeof raw === 'string' ? JSON.parse(raw) : (raw as Record<string, any>);
    } catch {
      return none;
    }
    if (!model || typeof model !== 'object') return none;
    // These set filters read the ticked values: an exclude model is a 400, never read as an include.
    assertSetFilterModes(model);
    // The column's name before lot T6c, in filters saved then (a link, a list context).
    if (model.technology === undefined && model.technologies !== undefined) model = { ...model, technology: model.technologies };
    const out: string[] = [];
    let onSubjects = false;
    const setValues = (column: string): string[] | null => {
      const m = model[column];
      if (!m || m.filterType !== 'set' || !Array.isArray(m.values)) return null;
      return m.values.filter((v: unknown): v is string => typeof v === 'string' && v.trim() !== '').map((v: string) => v.trim());
    };
    for (const [column, expr] of [['severity', FILTERED_SEVERITY], ['state', 'tv.state']] as const) {
      const values = setValues(column);
      if (values) out.push(values.length ? `${expr} = ANY(${push(values)}::text[])` : 'false');
    }
    const editors = setValues('editor');
    if (editors) out.push(editors.length ? `lower(t.editor) = ANY(${push(editors.map((e) => e.toLowerCase()))}::text[])` : 'false');
    const technologies = setValues('technology');
    if (technologies) {
      if (technologies.length === 0) out.push('false');
      else {
        const p = push(technologies.map((v) => v.toUpperCase()));
        out.push(`(upper(t.id::text) = ANY(${p}::text[]) OR ${softwareReferenceSql('t')} = ANY(${p}::text[]))`);
      }
    }
    const kinds = setValues('kind');
    if (kinds) out.push(kinds.some(isSoftwareKind) ? `t.kind = ANY(${push(kinds.filter(isSoftwareKind))}::text[])` : 'false');
    // Unknown references, or applications the user does not read, are left out; none left: nothing matches.
    for (const kind of ['asset', 'application'] as const) {
      const refs = setValues(kind);
      if (!refs) continue;
      onSubjects = true;
      const ids = refs.length ? (await vulnerabilitySubjectIds(mg, tenantId, kind, refs, applications)).ids : [];
      if (ids.length === 0) out.push('false');
      else out.push((kind === 'asset' ? rowOnAssetsSql : rowOnApplicationsSql)({ tenant: '$1', ids: push(ids) }, 'tv', link));
    }
    // Versions by label (one label may name a version of several technologies); `null`: not recorded.
    const versions = setValues('version');
    if (versions) {
      const parts: string[] = [];
      if (versions.length) parts.push(`v.label = ANY(${push(versions)}::text[])`);
      if ((model.version.values as unknown[]).some((value) => value === null)) parts.push('tv.technology_version_id IS NULL');
      out.push(parts.length ? `(${parts.join(' OR ')})` : 'false');
    }
    const json = typeof raw === 'string' ? raw : JSON.stringify(model);
    for (const [column, expr] of [['cve_id', 'tv.cve_id'], ['summary', EFFECTIVE_SUMMARY]] as const) {
      const clause = gridTextClause(expr, gridTextModel(json, column), push);
      if (clause) out.push(clause);
    }
    const score = gridNumberClause(EFFECTIVE_SCORE, model.cvss_score, push);
    if (score) out.push(score);
    const epss = gridNumberClause('c.epss', model.epss, push);
    if (epss) out.push(epss);
    const exploited = setValues('exploited');
    if (exploited) {
      const yes = exploited.some((v) => v.toLowerCase() === 'yes' || v.toLowerCase() === 'true' || v === '1');
      const no = exploited.some((v) => v.toLowerCase() === 'no' || v.toLowerCase() === 'false' || v === '0');
      if (!yes && !no) out.push('false');
      else if (yes && !no) out.push(EXPLOITED_SQL);
      else if (no && !yes) out.push(`NOT ${EXPLOITED_SQL}`);
    }
    const sources = setValues('source');
    if (sources) {
      const parts = sources
        .map((value) => value.toLowerCase())
        .filter(isSourceChoice)
        .map((value) => SOURCE_SQL[value]);
      out.push(parts.length ? `(${parts.join(' OR ')})` : 'false');
    }
    const bases = setValues('match');
    if (bases) {
      const parts = [`(tv.matching AND tv.match_basis = ANY(${push(bases)}::text[]))`];
      if (bases.includes(MAY_BE_FIXED)) parts.push(mayBeFixedRowSql());
      parts.push(...Object.keys(UNMATCHED_SQL).filter((value) => bases.includes(value)).map((value) => UNMATCHED_SQL[value]));
      out.push(`(${parts.join(' OR ')})`);
    }
    const published = gridDateClause('c.published_at', model.published_at, push);
    if (published) out.push(`(${published})`);
    return { clauses: out, onSubjects };
  }

  /**
   * What each feed matched, per technology, recomputed from the cache. A version drops a feed it
   * was not matched by (`groupByTechnology`). Nothing is stored.
   */
  private async sourceMatches(mg: EntityManager, tenantId: string, cveId: string, technologyIds: string[]) {
    const map = new Map<string, TechnologyMatches>();
    if (technologyIds.length === 0) return map;
    const techs: Array<{ id: string; cpe_products: string[] | null; cve_names: unknown; catalog_key: string | null }> = await mg.query(
      `SELECT id, cpe_products, cve_names, catalog_key FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])${everyKind('what matched the CVE')}`,
      [tenantId, technologyIds],
    );
    const criteria: NvdCriterion[] = await mg.query(
      `SELECT product, version_exact, version_start, start_including, version_end, end_including
         FROM vulnerability_cve_matches
        WHERE cve_id = $1 AND vulnerable`,
      [cveId],
    );
    const blocks: AffectedRow[] = await mg.query(
      `SELECT id::text AS id, container, vendor, product, vendor_key, product_key, default_status, versions,
              cpe_products, cpes, package_name, collection_url, platforms, modules
         FROM vulnerability_cve_affected
        WHERE cve_id = $1`,
      [cveId],
    );
    const { byProduct } = await vendorFixesOf(mg, techs.flatMap((tech) => tech.catalog_key ?? []), [cveId]);
    const catalog = byProduct.size > 0 ? await effectiveCatalogProducts(mg, Array.from(byProduct.keys())) : null;
    for (const tech of techs) {
      const products = productsOf(tech.cpe_products);
      const names = await withSqlServerUpdates(mg, readCveNames(tech.cve_names));
      const fix = tech.catalog_key ? byProduct.get(tech.catalog_key)?.get(cveId) : undefined;
      const entry = fix ? catalog?.get(fix.product) : undefined;
      const named = criteria.filter(({ product }) => products.includes(product));
      const platforms = (await readDistributions(mg, products, named.map((row) => ({ ...row, cve_id: cveId })))).get(cveId);
      map.set(tech.id, { nvd: nvdMatches(criteria, products).map((match) => (platforms ? { ...match, platforms: platforms.names } : match)), cve_org: orgMatches(blocks, names, products), vendor: fix && entry ? { fix, catalog: entry } : null });
    }
    return map;
  }

  /** The rows with their technology, CVE and version (`v`, none for the rows without version). */
  private readonly rowsFrom = `
    FROM technology_vulnerabilities tv
    JOIN technologies t ON t.tenant_id = tv.tenant_id AND t.id = tv.technology_id${everyKind('the page lists the three kinds, each with its own')}
    JOIN vulnerability_cves c ON c.cve_id = tv.cve_id
    LEFT JOIN vulnerability_cve_records r ON r.cve_id = c.cve_id
    LEFT JOIN technology_versions v ON v.tenant_id = tv.tenant_id AND v.id = tv.technology_version_id`;

  private readonly rowColumns = `tv.id, tv.technology_id, tv.technology_version_id, tv.cve_id, tv.state, tv.note, tv.match_basis, tv.matching,
    tv.detected_at, tv.state_changed_at, CASE WHEN ${reopenedRowSql('tv')} THEN ${numberNamesSql('tv.newly_concerned_versions')} END AS reopened_for,
    NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS state_changed_by_name,
    t.name AS technology_name, t.kind AS technology_kind, t.item_number AS technology_item_number, t.editor, v.label AS version_label,
    v.cpe_version AS version_cpe, v.catalog_key AS version_catalog_key,
    ${ROW_ALERTS} AS alerts, tv.cleared_versions, ${countedNumbersSql()} AS counted_versions, tv.match_sources, tv.verdict_source, tv.verdict_at, tv.verdict_fixed_version,
    ${mayBeFixedRowSql()} AS may_be_fixed, ${cumulativeMonthSql('tv', 't')} AS verdict_update_month`;

  private readonly usersJoin = `LEFT JOIN users u ON u.tenant_id = tv.tenant_id AND u.id = tv.state_changed_by`;

  private async rowsOf(mg: EntityManager, tenantId: string, extraWhere: string, params: unknown[]): Promise<Row[]> {
    return mg.query(
      `SELECT ${this.rowColumns}
         ${this.rowsFrom}
         ${this.usersJoin}
        WHERE tv.tenant_id = $1 ${extraWhere}
        ORDER BY t.name, ${versionOrderSql('v.label')}`,
      params,
    );
  }

  private async cves(mg: EntityManager, ids: string[]): Promise<Map<string, CveWithRecord>> {
    const rows: CveWithRecord[] = ids.length
      ? await mg.query(
        `SELECT c.cve_id, ${EFFECTIVE_SUMMARY} AS summary, ${EFFECTIVE_SCORE} AS cvss_score,
                ${EFFECTIVE_SEVERITY} AS severity, ${EFFECTIVE_CVSS_VERSION} AS cvss_version,
                ${EFFECTIVE_CVSS_VECTOR} AS cvss_vector, c.published_at,
                c.last_modified_at, c.nvd_status, c.reference_urls, ${SCORE_SOURCE_SQL} AS score_source,
                r.cve_id AS record_cve_id, r.assigner AS record_assigner,
                r.published_at AS record_published_at, r.updated_at AS record_updated_at, r.state AS record_state,
                ${SIGNAL_COLUMNS}
           FROM vulnerability_cves c
           LEFT JOIN vulnerability_cve_records r ON r.cve_id = c.cve_id
          WHERE c.cve_id = ANY($1::text[])`,
        [ids],
      )
      : [];
    return new Map(rows.map((r) => [r.cve_id, r]));
  }

  /**
   * The rows that count (`countingRowSql`) under the filters of the page, for the updates to make
   * (`vulnerability-updates.service.ts`): each version and CVE, with what sorts it and the links it
   * concerns. The state and the alerts are no choice there: what is handled asks for no update.
   * The filters that pick the software choose the rows. Those that pick vulnerabilities only mark them
   * (`shown`): the version to move to must close the others too. A version with none to show is left out.
   * `subjects`: under a filter on assets or applications, the links of those (`updateLinkKey`), one set
   * per filter, since a row may concern one number of its version and not the other.
   * `only`: the rows of one version.
   * In the order of the CVE: between two fixes whose numbers do not compare (`14.1.7`, `14.1-12.35`), the
   * first named is kept, and the same line must come back at each display.
   */
  async rowsToUpdate(
    filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess, only?: RowKey,
  ): Promise<{ rows: RowToUpdate[]; subjects: Array<Set<string>>; carried: Set<string> }> {
    const { manager: mg, tenantId } = opts;
    const { state: _state, ...grid } = gridModelOf(filters.filters);
    const params: unknown[] = [tenantId];
    let where = await this.filterSql(mg, tenantId, { ...pickFilters(filters, true), alerts: 'included', filters: pickFilters(grid, true) }, params, applications);
    const shown = await this.filterSql(mg, tenantId, { ...pickFilters(filters, false), q: undefined, state: undefined, alerts: 'all', filters: pickFilters(grid, false) }, params, applications);
    const text = await this.textClauses(mg, tenantId, filters.q, (value) => { params.push(value); return `$${params.length}`; }, applications, linkTestOf('all'));
    if (only) {
      params.push(only.technology_id, only.technology_version_id);
      where += ` AND tv.technology_id = $${params.length - 1}::uuid AND tv.technology_version_id IS NOT DISTINCT FROM $${params.length}::uuid`;
    }
    const found: Array<RowToUpdate & { carried: boolean }> = await mg.query(
      `SELECT tv.id, tv.technology_id, tv.technology_version_id, tv.cve_id, COALESCE((true ${shown}), false) AS shown, COALESCE(${text?.named ?? 'true'}, false) AS named, ${text?.carried ?? 'false'} AS carried, COALESCE(${severeSql()}, false) AS severe, ${EXPLOITED_SQL} AS exploited,
              ${mayBeFixedRowSql()} AS may_be_fixed, tv.cleared_versions, ${countedNumbersSql()} AS counted_versions,
              concat(extract(epoch FROM c.fetched_at), '|', extract(epoch FROM r.fetched_at), CASE WHEN f.cve_id IS NOT NULL THEN
                concat('|', f.fixed, '|', f.uncertain_from, '|', f.status, '|', extract(epoch FROM p.last_success_at), '|', (SELECT s.cursor->>'generated_at' FROM vulnerability_feed_sources s WHERE s.source = '${KADRATIS_SOURCE}')) END) AS edition
         ${this.rowsFrom}
         LEFT JOIN vulnerability_vendor_fixes f ON f.product = t.catalog_key AND f.cve_id = tv.cve_id
         LEFT JOIN technology_catalog_products p ON p.catalog_key = f.product
        WHERE tv.tenant_id = $1 AND ${countingRowSql()} ${where}
        ORDER BY tv.cve_id`,
      params,
    );
    const rows = found.map(({ carried, ...row }): RowToUpdate => ({ ...row, shown: row.shown && (row.named || carried) }));
    const linksOn = async (kind: 'asset' | 'application', ids: string[]) => {
      const links: LinkKey[] = await mg.query(
        `SELECT DISTINCT l.technology_id, l.technology_version_id, l.installed_version
           FROM (${(kind === 'asset' ? assetCountLinksSql : applicationLinksSql)({ tenant: '$1', ids: '$2' })}) l`,
        [tenantId, ids],
      );
      return links.map(updateLinkKey);
    };
    const subjects: Array<Set<string>> = [];
    for (const kind of ['asset', 'application'] as const) {
      const ticked = grid[kind]?.filterType === 'set' && Array.isArray(grid[kind].values) ? grid[kind].values.map(String) : [];
      for (const refs of [commaList(filters[kind]), ticked]) {
        if (refs.length === 0) continue;
        const { ids } = await vulnerabilitySubjectIds(mg, tenantId, kind, refs, applications);
        subjects.push(new Set(await linksOn(kind, ids)));
      }
    }
    const marked = await this.markedIds(mg, tenantId, filters, applications);
    if (marked) subjects.push(new Set(await linksOn('application', marked)));
    const versions = new Set(rows.filter((row) => row.shown).map((row) => rowKey(row.technology_id, row.technology_version_id)));
    const carried = new Set(text?.subjects ? [...await linksOn('asset', text.subjects.assets), ...await linksOn('application', text.subjects.applications)] : []);
    return { rows: rows.filter((row) => versions.has(rowKey(row.technology_id, row.technology_version_id))), subjects, carried };
  }

  /** The applications the software of each row is where its version is (`reach`), among those the user reads, by `rowKey`. */
  private async softwareOf(mg: EntityManager, tenantId: string, rows: Row[], reach: Pick<Awaited<ReturnType<VulnerabilitiesService['reachOf']>>, 'installed' | 'apps'>, applications: ApplicationsAccess): Promise<Map<string, SoftwareApplication[]>> {
    const software = new Map(rows.filter((r) => r.technology_kind === 'application').map((r) => [rowKey(r.technology_id, r.technology_version_id), r.technology_id]));
    const ids = (links: LinksByKey | null, key: string) => (links?.get(key) ?? []).map(({ id }) => id);
    const named = await applicationsOfSoftware(mg, tenantId, Array.from(software, ([key, id]) => ({ software: id, servers: ids(reach.installed, key), applications: ids(reach.apps, key) })), applications);
    return new Map(Array.from(software.keys(), (key, at) => [key, named[at]]));
  }

  /** Where the exact number is missing, for the rows it may settle, by `rowKey`. */
  private async unnumbered(mg: EntityManager, tenantId: string, rows: Array<{ technology_id: string; may_be_fixed: boolean | number }>, applications: ApplicationsAccess): Promise<Map<string, WithoutNumber>> {
    const marked = rows.filter((row) => row.may_be_fixed).map((row) => row.technology_id);
    return new Map((await numbersInUse(mg, tenantId, marked, applications, true)).map((one) => [rowKey(one.technology_id, one.technology_version_id), withoutNumber(one)]));
  }

  /**
   * What the rows reach through the asset graph, for the panel's lists: per (technology, version)
   * key, the servers (reached assets, directly or through another asset) and the visible
   * applications (hosted or declared). Applications are null without the read right. Not counted.
   */
  private async graphReach(mg: EntityManager, tenantId: string, rows: Row[], applications: ApplicationsAccess) {
    const techIds = Array.from(new Set(rows.map((r) => r.technology_id)));
    // What the packages of a server answer for reaches nothing, from it or through it.
    const answered = await answeredLinks(mg, tenantId, techIds);
    const concerned = (a: RowKey & { asset_id: string | null; via_asset_id: string | null }) => !answered.has(answeredLinkKey(a.via_asset_id ?? a.asset_id, a));
    const assets = (await this.reach.assetsOfTechnologies(mg, tenantId, techIds)).filter(concerned);
    const servers = new Map<string, typeof assets>();
    for (const a of assets) {
      const key = rowKey(a.technology_id, a.technology_version_id);
      const list = servers.get(key);
      if (list) list.push(a);
      else servers.set(key, [a]);
    }
    if (!applications) return { servers, apps: null };
    const reached = (await this.reach.applicationsOfTechnologies(mg, tenantId, techIds)).filter((a) => a.kind === 'declared' || concerned(a));
    const visible = await readableApplications(mg, tenantId, reached.map((r) => r.application_id), applications);
    const apps = new Map<string, typeof reached>();
    for (const a of reached) {
      if (!visible.has(a.application_id)) continue;
      const key = rowKey(a.technology_id, a.technology_version_id);
      const list = apps.get(key);
      if (list) list.push(a);
      else apps.set(key, [a]);
    }
    return { servers, apps };
  }

  /**
   * The direct reach of the rows (`vulnerability-reach-counts.ts`), what every count reads: per
   * (technology, version) key, the links that name it, with their exact number: the servers it is installed on (in service,
   * clusters excluded, those whose packages answer for it left out), the assets in
   * service whose direct links name it (`installed`, clusters included: the panel's direct marks),
   * and the visible applications that declare it or whose server has it in a direct link.
   * Applications are null without the read right.
   */
  private async reachOf(mg: EntityManager, tenantId: string, rows: Row[], applications: ApplicationsAccess) {
    const techIds = Array.from(new Set(rows.map((r) => r.technology_id)));
    const direct = await directReachOfTechnologies(mg, tenantId, techIds, applications !== null);
    const add = (map: LinksByKey, link: LinkKey, id: string) => {
      const key = rowKey(link.technology_id, link.technology_version_id);
      const links = map.get(key);
      if (links) links.push({ id, number: link.installed_version });
      else map.set(key, [{ id, number: link.installed_version }]);
    };
    const servers: LinksByKey = new Map();
    for (const a of direct.assets) if (!a.is_cluster) add(servers, a, a.asset_id);
    const installed: LinksByKey = new Map();
    for (const a of direct.assets) add(installed, a, a.asset_id);
    if (!applications) return { servers, installed, apps: null, readable: new Map<string, ReadableApplication>() };
    const visible = await readableApplications(mg, tenantId, direct.applications.map((a) => a.application_id), applications);
    const apps: LinksByKey = new Map();
    for (const a of direct.applications) {
      if (visible.has(a.application_id)) add(apps, a, a.application_id);
    }
    return { servers, installed, apps, readable: visible };
  }

  /** The servers of packages, and their applications the user reads. */
  private async packagedReach(mg: EntityManager, tenantId: string, assetIds: string[], sbomIds: string[], applications: ApplicationsAccess): Promise<{ servers: string[]; apps: string[]; hosted: Map<string, string[]>; containers: Map<string, ContainerOf> }> {
    const servers = Array.from(new Set(assetIds));
    if (!applications) return { servers, apps: [], hosted: new Map(), containers: new Map() };
    const hosted = await applicationsOfServers(mg, tenantId, servers);
    const containers = await readContainers(mg, tenantId, Array.from(new Set(sbomIds)));
    const seen = await readableApplications(mg, tenantId, [...Array.from(hosted.values()).flat(), ...Array.from(containers.values(), (one) => one.application_id)], applications);
    return {
      servers, apps: Array.from(seen.keys()), hosted: new Map(Array.from(hosted, ([server, ids]) => [server, ids.filter((id) => seen.has(id))])),
      containers: new Map(Array.from(containers).filter(([, one]) => seen.has(one.application_id))),
    };
  }

  /**
   * Counts of distinct servers and applications a set of rows reaches by the direct links that meet
   * `link`, with those of the packages (`packaged`).
   */
  private counts(...asked: Parameters<VulnerabilitiesService['reached']>) {
    const { servers, applications } = this.reached(...asked);
    return { servers: servers.size, applications: applications && applications.size };
  }

  private reached(rows: Row[], reach: Awaited<ReturnType<VulnerabilitiesService['reachOf']>>, link: (row: Row, number: string | null) => boolean, packaged?: { servers: string[]; apps: string[] }) {
    const servers = new Set<string>(packaged?.servers);
    const apps = new Set<string>(packaged?.apps);
    for (const r of rows) {
      const key = rowKey(r.technology_id, r.technology_version_id);
      for (const { id, number } of reach.servers.get(key) ?? []) if (link(r, number)) servers.add(id);
      for (const { id, number } of reach.apps?.get(key) ?? []) if (link(r, number)) apps.add(id);
    }
    return { servers, applications: reach.apps ? apps : null };
  }

  /** How fresh each feed is (`vulnerabilityFeedSources`), each exploitation catalogue (`vulnerabilitySignalSources`) and each Linux distribution read. */
  async sources(opts: VulnOpts) {
    return vulnerabilitySourceReadings(opts.manager, opts.tenantId);
  }

  /**
   * The rows (technology, version and CVE) that concern the tenant, filtered, exploited first and
   * then most severe, paged by row (lot T6c: the unit that carries the state).
   */
  async list(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess) {
    const { items, total, cves, limit, offset, where, params } = await this.listRows(filters, opts, applications, true);
    // The packages are to read with the updates to make, never line by line here: the page says how many CVE it leaves out. They are all to review.
    const left = filters[ROWS_LEFT];
    const packages = left || alertMode(filters) === 'excluded' || !asksToReview(filters) ? null : await this.packageFilters(filters, opts, applications);
    const { cves: packaged, lines: packages_updates } = packages ? await readPackageCves(opts.manager, opts.tenantId, packages) : { cves: [], lines: 0 };
    const [both] = packaged.length === 0 || cves === 0 ? [] : await opts.manager.query(
      `SELECT count(DISTINCT tv.cve_id)::int AS cves ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where} AND tv.cve_id = ANY($${params.length + 1}::text[])`, [...params, packaged],
    );
    const packages_cves = left ? left.packages : packaged.length - Number(both?.cves ?? 0);
    return {
      items, total, cves, limit, offset, packages_cves, cves_total: cves + packages_cves,
      /** How many packages to update those are on. */
      packages_updates,
      without_identifier: total > 0 ? [] : await this.withoutIdentifier(filters, opts, applications),
    };
  }

  /** The distinct CVE in the alerts under these filters, on the rows and on the packages to update. */
  async alertedCves(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess): Promise<string[]> {
    const params: unknown[] = [opts.tenantId];
    const where = await this.filterSql(opts.manager, opts.tenantId, { ...filters, alerts: 'included' }, params, applications);
    const rows: Array<{ cve_id: string }> = await opts.manager.query(`SELECT DISTINCT tv.cve_id ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where}`, params);
    const packages = asksToReview(filters) ? await this.packageFilters(filters, opts, applications) : null;
    const packaged = packages ? (await readPackageCves(opts.manager, opts.tenantId, packages)).cves : [];
    return Array.from(new Set([...rows.map((row) => row.cve_id), ...packaged]));
  }

  private async listRows(filters: VulnerabilityFilters, opts: VulnOpts, applications: ApplicationsAccess, paging: boolean) {
    const { manager: mg, tenantId } = opts;
    const whole = (value: unknown, fallback: number, max: number) => {
      const n = Math.floor(Number(value));
      return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : fallback;
    };
    const limit = paging ? Math.max(whole(filters.limit, 50, 200), 1) : EXPORT_LIMIT;
    // `offset`, or the grid's `page` (from 1).
    const offset = !paging ? 0
      : filters.offset !== undefined ? whole(filters.offset, 0, 1_000_000_000)
        : Math.max(whole(filters.page, 1, 10_000_000) - 1, 0) * limit;
    // The grid's `field:DIR`. Omitted: exploited first, then most severe.
    const [sortField, sortDir] = String(filters.sort ?? '').split(':');
    // Own keys only (`constructor` or `__proto__` would read the prototype); another column is a 400.
    if (sortField && !Object.prototype.hasOwnProperty.call(GRID_SORTS, sortField)) {
      throw new BadRequestException('sort must be severity, cvss_score, published_at, cve_id, technology, epss or exploited.');
    }
    const direction = String(sortDir ?? '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    // Then by CVE, technology, version and row: a stable order, so the pages neither repeat nor skip a row.
    const tail = `c.cve_id DESC, lower(t.name), t.id, ${versionOrderSql('v.label')}, tv.id`;
    const severityThen = `${SEVERITY_ORDER} DESC, ${EFFECTIVE_SCORE} DESC NULLS LAST`;
    // Exploited first (the default, and the column itself). An explicit severity sort stays on the
    // severity. Another column: that column, then most severe.
    const order = !sortField || sortField === 'exploited'
      ? `${EXPLOITED_SQL} ${sortField === 'exploited' ? direction : 'DESC'}, ${severityThen}, c.published_at DESC NULLS LAST, ${tail}`
      : sortField === 'severity'
        ? `${SEVERITY_ORDER} ${direction}, ${EFFECTIVE_SCORE} ${direction} NULLS LAST, c.published_at DESC NULLS LAST, ${tail}`
        : sortField === 'technology'
          ? `lower(t.name) ${direction}, t.id, ${severityThen}, ${tail}`
          : `${GRID_SORTS[sortField]} ${direction} NULLS LAST, ${severityThen}, ${tail}`;
    const params: unknown[] = [tenantId];
    const where = await this.filterSql(mg, tenantId, filters, params, applications);
    // The rows and the distinct CVE among them: the grid's total speaks of both.
    const [counted] = await mg.query(
      `SELECT count(*)::int AS rows, count(DISTINCT tv.cve_id)::int AS cves ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where}`,
      params,
    );
    const total = Number(counted?.rows ?? 0);
    const cves = Number(counted?.cves ?? 0);
    if (!paging && total > EXPORT_LIMIT) {
      throw new BadRequestException(`More than ${EXPORT_LIMIT} rows match: narrow the filters to export them.`);
    }
    const rows: GridRow[] = total === 0 ? [] : await mg.query(
      `SELECT ${this.rowColumns},
              ${EFFECTIVE_SUMMARY} AS summary, ${EFFECTIVE_SCORE} AS cvss_score, ${EFFECTIVE_SEVERITY} AS severity,
              ${EFFECTIVE_CVSS_VERSION} AS cvss_version, ${SCORE_SOURCE_SQL} AS score_source,
              c.published_at, c.last_modified_at, c.nvd_status,
              ${SIGNAL_COLUMNS}
         ${this.rowsFrom}
         ${this.usersJoin}
        WHERE tv.tenant_id = $1 ${where}
        ORDER BY ${order}
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    // A page past the end (the grid refreshing a block emptied by a change in bulk) keeps the real
    // total, never 0, or the grid would empty itself.
    if (rows.length === 0) return { items: [], total, cves, limit, offset, where, params, rows: [] as GridRow[] };
    const reach = await this.reachOf(mg, tenantId, rows, applications);
    const softwareOf = await this.softwareOf(mg, tenantId, rows, reach, applications);
    // The files name nobody.
    const unnumbered = paging ? await this.unnumbered(mg, tenantId, rows, applications) : new Map<string, WithoutNumber>();
    const reached = rows.map((r) => this.reached([r], reach, countsLink));
    const serverNames = await namedServers(mg, tenantId, reached.flatMap(({ servers }) => Array.from(servers)));
    const named = reached.map(({ servers, applications: apps }) => ({
      servers: servers.size,
      applications: apps && apps.size,
      /** The first of them, for the cells: by name, the applications at the highest criticality then those open to the Internet first. */
      server_names: firstNames(servers, serverNames).map(({ name }) => name),
      application_names: apps && firstApplications(apps, reach.readable),
    }));
    const items = rows.map((r, index) => ({
      id: r.id,
      ...presentCve(r),
      technology: { id: r.technology_id, kind: r.technology_kind, reference: softwareReference(r.technology_kind, r.technology_item_number), name: r.technology_name },
      /** The applications this software is, among those the user reads; empty for a technology or a utility. */
      software_of: softwareOf.get(rowKey(r.technology_id, r.technology_version_id)) ?? [],
      editor: r.editor,
      /** The version's label; null: none recorded, potentially concerned. */
      version: r.version_label,
      technology_version_id: r.technology_version_id,
      potential: r.match_basis === 'version_unknown',
      match_basis: r.match_basis,
      matching: r.matching,
      state: r.state,
      note: r.note,
      state_changed_at: r.state_changed_at,
      state_changed_by_name: r.state_changed_by_name,
      reopened_for: r.reopened_for,
      detected_at: r.detected_at,
      alerts: r.alerts,
      match_sources: sortedSources(r.match_sources),
      ...presentVerdict(r),
      /** Open, and maybe fixed already where the exact number is missing: `without_number` says where. */
      may_be_fixed: r.may_be_fixed,
      without_number: withoutNumberOf(r, unnumbered),
      numbers: numbersOf(r, reach, paging ? NUMBERS_SHOWN : Infinity),
      // The servers and applications of this version, by direct links: those that alert when it does.
      ...named[index],
    }));
    return { items, total, cves, limit, offset, where, params, rows };
  }

  /**
   * The values of the page's filters (`fields`, comma separated). `version`: the labels of the
   * versions the other filters reach, newest number first, `null` last when a row has no version.
   * `kind`: the kinds of software they reach (technology, utility, application), in that order.
   * `package`: the packages to update, `openssl (Ubuntu 24.04)`, which the technology filter takes beside the technologies.
   * `asset` and `application`: the assets and applications with at least one vulnerability that
   * counts (`vulnerability-reach-counts.ts`: to review, in the alerts, direct links, in service),
   * whatever the other filters, by name (`subjectOptions`).
   * `applications`: what the user reads (the application filter and options stay inside it).
   */
  async filterValues(
    query: VulnerabilityFilters & { fields?: unknown },
    opts: VulnOpts,
    applications: ApplicationsAccess = null,
  ): Promise<Record<string, Array<string | null> | VulnerabilitySubjectOption[]>> {
    const { manager: mg, tenantId } = opts;
    const out: Record<string, Array<string | null> | VulnerabilitySubjectOption[]> = {};
    const fields = commaList(query.fields);
    for (const kind of ['asset', 'application'] as const) {
      if (fields.includes(kind)) out[kind] = await this.subjectOptions(mg, tenantId, kind, applications);
    }
    if (fields.includes('package')) {
      const packages: Array<{ value: string }> = await mg.query(
        `SELECT DISTINCT ${packageLabelSql('p')} AS value FROM package_updates p WHERE p.tenant_id = $1 AND p.id = ANY(ARRAY(${packagesInServiceSql('$1')}))`, [tenantId],
      );
      out.package = packages.map(({ value }) => value).sort();
    }
    for (const field of ['version', 'kind'] as const) {
      if (!fields.includes(field)) continue;
      // The column's own filter does not narrow its values.
      let grid = query.filters;
      try {
        const model = typeof grid === 'string' ? JSON.parse(grid) : grid;
        if (model && typeof model === 'object') {
          const { [field]: _own, ...others } = model as Record<string, unknown>;
          grid = JSON.stringify(others);
        }
      } catch {
        grid = undefined;
      }
      const params: unknown[] = [tenantId];
      const where = await this.filterSql(mg, tenantId, { ...query, filters: grid }, params, applications);
      const rows: Array<{ value: string | null }> = await mg.query(
        `SELECT DISTINCT ${field === 'version' ? 'v.label' : 't.kind'} AS value ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where}`,
        params,
      );
      const values = rows.map((r) => r.value);
      // Newest number first (`version-order.ts`), as the grid; null last.
      out[field] = field === 'version'
        ? values.sort((a, b) => (a == null ? 1 : 0) - (b == null ? 1 : 0) || compareVersionLabels(a, b))
        : SOFTWARE_KINDS.filter((kind) => values.includes(kind));
    }
    return out;
  }

  /**
   * The options of the asset or application filter: the subjects whose counts
   * (`assetCountsForTenantSql`, `applicationCountsForTenantSql`) have at least one vulnerability
   * open, so an estate's hundreds of servers with none stay out. One query for the tenant; the
   * applications only for a user who reads them, inside the user's scope. By name.
   */
  private async subjectOptions(
    mg: EntityManager,
    tenantId: string,
    kind: 'asset' | 'application',
    applications: ApplicationsAccess,
  ): Promise<VulnerabilitySubjectOption[]> {
    if (kind === 'application' && !applications) return [];
    const params: unknown[] = [tenantId];
    const [table, reference, counts] = kind === 'asset'
      ? ['assets', 'asset_reference', assetCountsForTenantSql({ tenant: '$1' })]
      : ['applications', 'sequential_id', applicationCountsForTenantSql({ tenant: '$1' })];
    const scopeSql = kind === 'application' && applications?.scope
      ? (params.push(applications.scope.userId), `AND ${applicationParticipantCondition('s', `$${params.length}`)}`)
      : '';
    return mg.query(
      `SELECT s.id::text AS id, s.${reference} AS reference, s.name
         FROM ${table} s
         JOIN (${counts}) vc ON vc.id = s.id
        WHERE s.tenant_id = $1 AND vc.open > 0 ${scopeSql}
        ORDER BY lower(s.name), s.id`,
      params,
    );
  }

  /**
   * One CVE: its record, the technologies and versions it concerns, the servers and applications
   * reached. Every row is kept, alerting or not (lot V1): each version, server and application
   * carries `alerts`, the effective setting of its link. `servers` and `applications` count those
   * reached by direct links (`vulnerability-reach-counts.ts`), of every row; `alerting` counts those
   * that alert, as the page does. A server whose exact number the CVE does not concern is not here. `servers_list` and `applications_list` also hold what
   * is reached through another asset (`via_asset_name`), with `direct` false: listed, not counted.
   * A row to review that a source ruled out is in `technologies` only: it reaches nothing.
   */
  async detail(cveIdRaw: string, opts: VulnOpts, applications: ApplicationsAccess) {
    const { manager: mg, tenantId } = opts;
    const cveId = cveIdOrThrow(cveIdRaw);
    const rows = await this.rowsOf(mg, tenantId, `AND tv.cve_id = $2`, [tenantId, cveId]);
    const cve = (await this.cves(mg, [cveId])).get(cveId);
    const packages = await packagesWithCve(mg, tenantId, cveId);
    if (!cve || (rows.length === 0 && packages.length === 0)) throw new NotFoundException('Vulnerability not found');
    const concerned = rows.filter((r) => !isRuledOut(r));
    const direct = await this.reachOf(mg, tenantId, rows, applications);
    const packaged = await this.packagedReach(mg, tenantId, packages.flatMap(({ asset_ids }) => asset_ids), packages.flatMap(({ sbom_ids }) => sbom_ids), applications);
    const reach = await this.graphReach(mg, tenantId, concerned, applications);
    const versionOf = new Map(concerned.map((r) => [rowKey(r.technology_id, r.technology_version_id), r]));
    const concerns = (row: Row, number: string | null) => !row.cleared_versions.includes(number ?? '');
    const linked = <T extends LinkKey>(byKey: Map<string, T[]>) => concerned.flatMap((r) => (
      byKey.get(rowKey(r.technology_id, r.technology_version_id)) ?? []).filter((a) => concerns(r, a.installed_version)));

    const reachedAssets = linked(reach.servers);
    const reachedApps = reach.apps ? linked(reach.apps) : [];
    const directIds = (links: LinksByKey | null) => new Map(Array.from(links ?? [], ([key, list]) => [key, new Set(list.map(({ id }) => id))]));
    const [installedOn, declaredBy] = [directIds(direct.installed), directIds(direct.apps)];
    // The names of the servers, of the carriers they are reached through, and of the applications' servers, in one query.
    const assetIds = Array.from(new Set([...[...reachedAssets, ...reachedApps].flatMap((a) => [a.asset_id, a.via_asset_id]), ...packaged.servers].filter((id): id is string => !!id)));
    const assetRows: Array<{ id: string; name: string; asset_reference: string | null; environment: string | null; is_cluster: boolean }> = assetIds.length
      ? await mg.query(`SELECT id, name, asset_reference, environment, COALESCE(is_cluster, false) AS is_cluster FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, assetIds])
      : [];
    const assetsById = new Map(assetRows.map((a) => [a.id, a]));
    const serverOf = (id: string) => {
      const asset = assetsById.get(id);
      return { asset_id: id, name: asset?.name ?? null, reference: asset?.asset_reference ?? null, environment: asset?.environment ?? null, is_cluster: asset?.is_cluster === true };
    };
    // A package takes the place of the technology and its version: the server has it installed.
    const packageLink = (line: (typeof packages)[number]) => ({
      technology_id: null, technology_name: line.name, version_label: line.installed_version, installed_version: line.installed_version, match_basis: line.outcome === 'to_confirm' ? 'version_not_comparable' : null, via_asset_name: null, direct: true, alerts: true,
    });
    const servers = [...reachedAssets.map((a) => {
      const row = versionOf.get(rowKey(a.technology_id, a.technology_version_id))!;
      return {
        ...serverOf(a.asset_id),
        technology_id: a.technology_id,
        technology_name: row.technology_name,
        version_label: row.version_label,
        /** Its exact number; null when nobody recorded it. */
        installed_version: a.installed_version,
        /** The row's, except on a server whose version is a distribution's package: to confirm there, whatever the others say. */
        match_basis: packagedNumber(a.installed_version) ? 'version_not_comparable' : row.match_basis,
        via_asset_name: a.via_asset_id ? assetsById.get(a.via_asset_id)?.name ?? null : null,
        /** Installed on this server (counted), or reached through another asset (listed only). */
        direct: a.via_asset_id == null && installedOn.get(rowKey(a.technology_id, a.technology_version_id))?.has(a.asset_id) === true,
        alerts: alertedLink(row, a.installed_version),
      };
    }), ...packages.flatMap((line) => line.asset_ids.map((id) => ({ ...serverOf(id), ...packageLink(line) })))]
      .sort((x, y) => String(x.name ?? '').localeCompare(String(y.name ?? ''), 'en', { sensitivity: 'base' }));

    let apps: Array<Record<string, unknown>> | null = null;
    if (reach.apps) {
      const appIds = Array.from(new Set([...reachedApps.map((a) => a.application_id), ...packaged.apps]));
      const appRows: Array<{ id: string; name: string; sequential_id: string | null; criticality: string | null; external_facing: boolean | null }> = appIds.length
        ? await mg.query(`SELECT id, name, sequential_id, criticality, external_facing FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, appIds])
        : [];
      const appsById = new Map(appRows.map((a) => [a.id, a]));
      const top = await topCriticality(mg, tenantId);
      const appOf = (id: string) => {
        const app = appsById.get(id);
        return { application_id: id, name: app?.name ?? null, reference: app?.sequential_id ?? null, criticality: app?.criticality ?? null, critical: !!app?.criticality && app.criticality === top, external_facing: app?.external_facing === true };
      };
      apps = [...reachedApps.map((a) => {
        const row = versionOf.get(rowKey(a.technology_id, a.technology_version_id))!;
        return {
          ...appOf(a.application_id),
          kind: a.kind,
          environment: a.environment,
          // Hosted: the deployment and its label's pieces (an environment may hold several).
          app_instance_id: a.app_instance_id,
          deployment: a.deployment,
          server_name: a.asset_id ? assetsById.get(a.asset_id)?.name ?? null : null,
          /** Hosted on a server the technology reaches through another asset (a host, a cluster): that asset. */
          via_asset_name: a.via_asset_id ? assetsById.get(a.via_asset_id)?.name ?? null : null,
          technology_id: a.technology_id,
          technology_name: row.technology_name,
          version_label: row.version_label,
          installed_version: a.installed_version,
          /** Declared, or hosted on a server with a direct link (counted); else listed only. */
          direct: a.kind === 'declared'
            ? declaredBy.get(rowKey(a.technology_id, a.technology_version_id))?.has(a.application_id) === true
            : a.via_asset_id == null && !!a.asset_id && installedOn.get(rowKey(a.technology_id, a.technology_version_id))?.has(a.asset_id) === true,
          alerts: alertedLink(row, a.installed_version),
        };
      }), ...packages.flatMap((line) => line.asset_ids.flatMap((server) => (packaged.hosted.get(server) ?? []).map((id) => ({
        ...appOf(id), kind: 'hosted', environment: null, app_instance_id: null, deployment: null, server_name: assetsById.get(server)?.name ?? null, ...packageLink(line),
      })))), ...packages.flatMap((line) => line.sbom_ids.flatMap((id) => packaged.containers.get(id) ?? []).map((container) => ({
        ...appOf(container.application_id), kind: 'container', environment: null, app_instance_id: null, deployment: null, server_name: null,
        /** The image that has the package, with its tag. */
        container_name: container.version ? `${container.name}:${container.version}` : container.name, ...packageLink(line),
      })))].sort((x, y) => String(x.name ?? '').localeCompare(String(y.name ?? ''), 'en', { sensitivity: 'base' }));
    }
    const presented = presentCve(cve);
    const kevSources: Array<'cisa' | 'eu'> = [];
    if (presented.cisa_kev) kevSources.push('cisa');
    if (presented.eu_kev) kevSources.push('eu');
    const technologyIds = Array.from(new Set(rows.map((r) => r.technology_id)));
    return {
      ...presented,
      /** The European record: its EUVD id, or the CVE id when the mapping has none. */
      euvd_url: `${EUVD_VULNERABILITY_URL}${presented.euvd_id || cve.cve_id}`,
      kev_sources: kevSources,
      cvss_vector: cve.cvss_vector,
      reference_urls: cve.reference_urls ?? [],
      /** The CVE.org record, or null when this installation has not read it. */
      record: presentRecord(cve),
      technologies: groupByTechnology(rows, await this.sourceMatches(mg, tenantId, cveId, technologyIds), await this.softwareOf(mg, tenantId, rows, direct, applications), await this.unnumbered(mg, tenantId, rows, applications), direct),
      /** The packages to update that have it, of the Linux servers and of the containers of the applications the user reads. */
      packages: packages.map(({ asset_ids, sbom_ids, ...line }) => ({ ...line, servers: asset_ids.length, containers: applications ? sbom_ids.filter((id) => packaged.containers.has(id)).length : null })),
      ...this.counts(concerned, direct, concerns, packaged),
      alerting: this.counts(concerned, direct, alertedLink, packaged),
      servers_list: servers,
      applications_list: apps,
    };
  }

  /** The vulnerabilities of one technology, one item per version and CVE, most severe first. */
  async ofTechnology(idOrRef: string, opts: VulnOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, SOFTWARE_KINDS);
    const rows = await this.rowsOf(mg, tenantId, `AND tv.technology_id = $2`, [tenantId, tech.id]);
    const cves = await this.cves(mg, Array.from(new Set(rows.map((r) => r.cve_id))));
    const rank: Record<string, number> = { critical: 5, high: 4, medium: 3, low: 2, none: 1 };
    const items = rows.map((r) => ({ ...presentCve(cves.get(r.cve_id)!), ...presentRow(r) }))
      .sort((a, b) => (rank[b.severity ?? ''] ?? 0) - (rank[a.severity ?? ''] ?? 0)
        || (b.cvss_score ?? -1) - (a.cvss_score ?? -1)
        || b.cve_id.localeCompare(a.cve_id));
    const counts = await this.versionAlertCounts(mg, tenantId, tech.id);
    return {
      technology: { id: tech.id, kind: tech.kind, name: tech.name, reference: softwareReference(tech.kind, tech.item_number) },
      technology_alerts: tech.vulnerability_alerts,
      system_alerts: await systemAlertsOf(mg, tenantId, tech),
      ...counts,
      products: await this.productStates(mg, tech.cpe_products),
      items,
    };
  }

  /**
   * The vulnerabilities of one technology, one row per version (lot V4b), in the order of the
   * versions table, plus the unknown version when a link names none. `installed`: a direct link
   * of an asset in service or of an application in service names the version (for the unknown
   * version: a link that names no version). `servers`: the assets in service whose direct link names
   * the version, as every count (`vulnerability-reach-counts.ts`); an asset the graph carries the
   * version to does not count. A version that is not installed has `servers` and every count at 0. `open` counts distinct CVE still to
   * review by severity, `unknown` when neither the NVD cache nor the CVE.org record has a severity, and
   * `total` the same CVE together; `cves` counts every state. A row to review that a source ruled out
   * is in none of them. A version in the alerts counts the CVE in the alerts, as its list opens: on an
   * operating system nobody decided on, not those that only concern servers without a known number. One
   * out of the alerts counts every CVE to review. For the technology, `to_review` counts once each CVE
   * the lines count, `excluded` those out of the alerts (its list with `alerts=excluded`) and `cves` every CVE.
   * `versions_excluded` and `versions_included` count every version. `alerts`: the setting of the
   * version, or one of its rows alerts for the exact number of a server (`rowAlertsSql`).
   * `search`: what was looked up (`vulnerability-search-state.ts`), so that the screen never reads an
   * empty list as "none". `may_be_fixed`: of `total`, the CVE the missing exact number may settle
   * (`exact-number.ts`), with the first records without one (`without_number`).
   */
  async summary(idOrRef: string, opts: VulnOpts, applications: ApplicationsAccess = null) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, SOFTWARE_KINDS);
    // Read before the counts: a comparison that ends in between leaves one more read, never old counts said to be final.
    const pending = this.feed?.pendingTechnologyIds(tenantId).includes(tech.id) ?? false;
    const counts = await this.versionAlertCounts(mg, tenantId, tech.id);
    const products = await this.productStates(mg, tech.cpe_products);
    const search = (await vulnerabilitySearchStates(mg, tenantId, [tech.id])).get(tech.id) as VulnerabilitySearchState;
    // One statement: the direct links ($1 tenant, $2 this technology) and the rows ($3). A technology
    // with no version and no link still returns `cves` through the left join (the pad row has a null
    // `installed`). The servers are the assets in service, clusters excluded, whose direct link names the version
    // (`assetLinksSql`, nothing carried through the asset graph); a version is installed when a
    // direct link of an asset or an application names it (`assetLinksSql`, `applicationLinksSql`).
    // The rows are grouped by version first (`agg`), the links once per version (`servers`,
    // `in_use`), then both are joined to the few version lines.
    const rows: Array<{
      technology_version_id: string | null;
      label: string | null;
      alerts: boolean | null;
      installed: boolean | null;
      servers: number | null;
      critical: number | null;
      high: number | null;
      medium: number | null;
      low: number | null;
      none: number | null;
      unknown: number | null;
      total: number | null;
      may_be_fixed: number | null;
      version_cves: number | null;
      cves: number;
      to_review: number;
      excluded: number;
    }> = await mg.query(
      `WITH servers AS MATERIALIZED (
         SELECT l.technology_version_id, count(DISTINCT l.subject_id)::int AS servers
           FROM (${assetLinksSql({ tenant: '$1', technologies: '$2' })}) l
           JOIN assets sa ON sa.tenant_id = l.tenant_id AND sa.id = l.subject_id AND sa.is_cluster IS NOT TRUE
          GROUP BY l.technology_version_id
       ),
       in_use AS MATERIALIZED (
         SELECT DISTINCT l.technology_version_id
           FROM (${assetLinksSql({ tenant: '$1', technologies: '$2' })}
                 UNION ALL
                 ${applicationLinksSql({ tenant: '$1', technologies: '$2' })}) l
       ),
       matches AS MATERIALIZED (
         SELECT o.*, o.open AND (o.alerts OR NOT bool_or(o.alerts) OVER (PARTITION BY o.technology_version_id)) AS counted
           FROM (
             SELECT tv.technology_version_id, tv.cve_id, ${EFFECTIVE_SEVERITY} AS severity, ${openRowSql('tv')} AS open, ${openRowSql('tv')} AND ${ROW_ALERTS} AS alerts, ${mayBeFixedRowSql()} AS may_be_fixed
               FROM technology_vulnerabilities tv
               JOIN technologies t ON t.tenant_id = tv.tenant_id AND t.id = tv.technology_id${everyKind('the software read above')}
               LEFT JOIN technology_versions v ON v.tenant_id = tv.tenant_id AND v.id = tv.technology_version_id
               LEFT JOIN vulnerability_cves c ON c.cve_id = tv.cve_id
               LEFT JOIN vulnerability_cve_records r ON r.cve_id = c.cve_id
              WHERE tv.tenant_id = $1 AND tv.technology_id = $3 AND NOT ${ruledOutRowSql('tv')}
           ) o
       ),
       agg AS (
         SELECT x.technology_version_id,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity = 'critical')::int AS critical,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity = 'high')::int AS high,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity = 'medium')::int AS medium,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity = 'low')::int AS low,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity = 'none')::int AS none,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.severity IS NULL)::int AS unknown,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted)::int AS total,
                count(DISTINCT x.cve_id) FILTER (WHERE x.counted AND x.may_be_fixed)::int AS may_be_fixed,
                count(DISTINCT x.cve_id)::int AS cves,
                bool_or(x.alerts) AS alerts
           FROM matches x
          GROUP BY x.technology_version_id
       ),
       versions AS (
         SELECT v.id AS technology_version_id, v.label,
                (${vulnerabilityAlertsSql('v', 't')} OR COALESCE(ag.alerts, false)) AS alerts,
                EXISTS (SELECT 1 FROM in_use iu WHERE iu.technology_version_id = v.id) AS installed
           FROM technology_versions v
           JOIN technologies t ON t.tenant_id = v.tenant_id AND t.id = v.technology_id${everyKind('the software read above')}
           LEFT JOIN agg ag ON ag.technology_version_id = v.id
          WHERE v.tenant_id = $1 AND v.technology_id = $3
       ),
       unknown AS (
         SELECT (t.vulnerability_alerts OR COALESCE(ag.alerts, false)) AS alerts,
                EXISTS (SELECT 1 FROM in_use iu WHERE iu.technology_version_id IS NULL) AS installed
           FROM technologies t
           LEFT JOIN agg ag ON ag.technology_version_id IS NULL
          WHERE t.tenant_id = $1 AND t.id = $3${everyKind('the software read above')}
            AND (EXISTS (SELECT 1 FROM asset_technologies at
                          WHERE at.tenant_id = $1 AND at.technology_id = $3 AND at.technology_version_id IS NULL)
              OR EXISTS (SELECT 1 FROM application_technologies ad
                          WHERE ad.tenant_id = $1 AND ad.technology_id = $3 AND ad.technology_version_id IS NULL))
       ),
       lines AS (
         SELECT v.technology_version_id, v.label, v.alerts, v.installed,
                COALESCE(s.servers, 0)::int AS servers,
                COALESCE(a.critical, 0)::int AS critical,
                COALESCE(a.high, 0)::int AS high,
                COALESCE(a.medium, 0)::int AS medium,
                COALESCE(a.low, 0)::int AS low,
                COALESCE(a.none, 0)::int AS none,
                COALESCE(a.unknown, 0)::int AS unknown,
                COALESCE(a.total, 0)::int AS total,
                COALESCE(a.may_be_fixed, 0)::int AS may_be_fixed,
                COALESCE(a.cves, 0)::int AS cves
           FROM versions v
           LEFT JOIN servers s ON s.technology_version_id = v.technology_version_id
           LEFT JOIN agg a ON a.technology_version_id = v.technology_version_id
         UNION ALL
         SELECT NULL::uuid, NULL::text, u.alerts, u.installed,
                COALESCE(s.servers, 0)::int,
                COALESCE(a.critical, 0)::int,
                COALESCE(a.high, 0)::int,
                COALESCE(a.medium, 0)::int,
                COALESCE(a.low, 0)::int,
                COALESCE(a.none, 0)::int,
                COALESCE(a.unknown, 0)::int,
                COALESCE(a.total, 0)::int,
                COALESCE(a.may_be_fixed, 0)::int,
                COALESCE(a.cves, 0)::int
           FROM unknown u
           LEFT JOIN servers s ON s.technology_version_id IS NULL
           LEFT JOIN agg a ON a.technology_version_id IS NULL
       ),
       totals AS (
         SELECT count(DISTINCT m.cve_id)::int AS cves,
                count(DISTINCT m.cve_id) FILTER (WHERE m.counted AND EXISTS (
                  SELECT 1 FROM in_use iu WHERE iu.technology_version_id IS NOT DISTINCT FROM m.technology_version_id))::int AS to_review,
                count(DISTINCT m.cve_id) FILTER (WHERE m.open AND NOT m.alerts)::int AS excluded
           FROM matches m
       )
       SELECT l.technology_version_id, l.label, l.alerts, l.installed,
              (CASE WHEN l.installed THEN l.servers ELSE 0 END)::int AS servers,
              (CASE WHEN l.installed THEN l.critical ELSE 0 END)::int AS critical,
              (CASE WHEN l.installed THEN l.high ELSE 0 END)::int AS high,
              (CASE WHEN l.installed THEN l.medium ELSE 0 END)::int AS medium,
              (CASE WHEN l.installed THEN l.low ELSE 0 END)::int AS low,
              (CASE WHEN l.installed THEN l.none ELSE 0 END)::int AS none,
              (CASE WHEN l.installed THEN l.unknown ELSE 0 END)::int AS unknown,
              (CASE WHEN l.installed THEN l.total ELSE 0 END)::int AS total,
              (CASE WHEN l.installed THEN l.may_be_fixed ELSE 0 END)::int AS may_be_fixed,
              (CASE WHEN l.installed THEN l.cves ELSE 0 END)::int AS version_cves,
              t.cves, t.to_review, t.excluded
         FROM totals t
         LEFT JOIN lines l ON true
        ORDER BY ${versionOrderSql('l.label')}`,
      [tenantId, [tech.id], tech.id],
    );
    const lines = rows.map((row) => ({ technology_id: tech.id, technology_version_id: row.technology_version_id, may_be_fixed: Number(row.may_be_fixed ?? 0) }));
    const unnumbered = await this.unnumbered(mg, tenantId, lines, applications);
    const openOf = (row: (typeof rows)[number]) => ({
      critical: Number(row.critical),
      high: Number(row.high),
      medium: Number(row.medium),
      low: Number(row.low),
      none: Number(row.none),
      unknown: Number(row.unknown),
    });
    return {
      technology: { id: tech.id, kind: tech.kind, name: tech.name, reference: softwareReference(tech.kind, tech.item_number) },
      technology_alerts: tech.vulnerability_alerts,
      system_alerts: await systemAlertsOf(mg, tenantId, tech),
      ...counts,
      pending,
      collecting: products.some((product) => product.status === 'pending'),
      products,
      search,
      // No version to judge: how many published CVE name the technology instead.
      published_cves: search === 'no_version' ? await publishedNamingCount(mg, tech) : null,
      to_review: Number(rows[0]?.to_review ?? 0),
      excluded: Number(rows[0]?.excluded ?? 0),
      cves: Number(rows[0]?.cves ?? 0),
      versions: rows.filter((row) => row.installed != null).map((row) => ({
        version_id: row.technology_version_id,
        label: row.label,
        installed: row.installed === true,
        alerts: row.alerts === true,
        servers: Number(row.servers ?? 0),
        open: openOf(row),
        total: Number(row.total),
        may_be_fixed: Number(row.may_be_fixed),
        without_number: withoutNumberOf({ technology_id: tech.id, technology_version_id: row.technology_version_id, may_be_fixed: Number(row.may_be_fixed) }, unnumbered),
        cves: Number(row.version_cves),
      })),
    };
  }

  /**
   * The published vulnerabilities of the versions nothing uses (no server in service, no application
   * in service), by severity: the matching rule asked about them at read time (`wantedRows`), no row
   * written, no state, no counter and no alert. Every declared version nothing uses gets a line,
   * in the versions order; a retired technology and one with no identifier get none. Kept apart from
   * `summary`, which stays as fast as it is; judged in slices and kept in memory
   * (`vulnerability-published.ts`).
   */
  async publishedForUnused(idOrRef: string, opts: VulnOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, SOFTWARE_KINDS);
    const identifiers = { products: productsOf(tech.cpe_products), names: readCveNames(tech.cve_names), catalogKey: tech.catalog_key };
    if (tech.lifecycle === 'retired' || (identifiers.products.length === 0 && identifiers.names.length === 0)) return { versions: [] };
    const unused: Array<JudgedVersion & { id: string }> = await mg.query(
      `WITH in_use AS MATERIALIZED (
         SELECT DISTINCT l.technology_version_id
           FROM (${assetLinksSql({ tenant: '$1', technologies: '$2' })}
                 UNION ALL
                 ${applicationLinksSql({ tenant: '$1', technologies: '$2' })}) l
       )
       SELECT v.id, v.label, v.cpe_version, v.catalog_key
         FROM technology_versions v
        WHERE v.tenant_id = $1 AND v.technology_id = $3
          AND NOT EXISTS (SELECT 1 FROM in_use u WHERE u.technology_version_id = v.id)
        ORDER BY ${versionOrderSql('v.label')}`,
      [tenantId, [tech.id], tech.id],
    );
    if (unused.length === 0) return { versions: [] };
    const counts = await publishedCounts(this.matcher, mg, identifiers, unused as Array<JudgedVersion & { id: string }>);
    return {
      versions: unused.map((version, index) => {
        const { total, ...open } = counts[index];
        return { version_id: version.id, label: version.label, open, total };
      }),
    };
  }

  /** Every version of the technology, by its alerts as `summary` says them (a version with no match included). */
  private async versionAlertCounts(mg: EntityManager, tenantId: string, technologyId: string) {
    const [{ versions_excluded, versions_included }] = await mg.query(
      `SELECT count(*) FILTER (WHERE NOT a.alerts)::int AS versions_excluded, count(*) FILTER (WHERE a.alerts)::int AS versions_included
         FROM (SELECT ${vulnerabilityAlertsSql('v', 't')} OR (v.vulnerability_alerts IS NULL AND NOT t.vulnerability_alerts_chosen AND EXISTS (
                        SELECT 1 FROM technology_vulnerabilities tv
                         WHERE tv.tenant_id = v.tenant_id AND tv.technology_id = v.technology_id AND tv.technology_version_id = v.id
                           AND ${openRowSql('tv')} AND cardinality(tv.alerting_versions) > 0)) AS alerts
                 FROM technology_versions v
                 JOIN technologies t ON t.tenant_id = v.tenant_id AND t.id = v.technology_id${everyKind('the software read above')}
                WHERE v.tenant_id = $1 AND v.technology_id = $2) a`,
      [tenantId, technologyId],
    );
    return { versions_excluded: Number(versions_excluded), versions_included: Number(versions_included) };
  }

  /**
   * Where the feed stands on each CPE product of a technology (lot T6b): `collected` (its CVE are in
   * the cache), `failed` (never collected, the last attempt failed), `pending` (never collected yet:
   * the section says the search is under way).
   */
  private async productStates(mg: EntityManager, cpeProducts: unknown) {
    const products = Array.from(new Set((Array.isArray(cpeProducts) ? cpeProducts : []).map((p) => String(p).toLowerCase())));
    if (products.length === 0) return [];
    const rows: Array<{ product: string; last_success_at: Date | null; last_error: string | null }> = await mg.query(
      `SELECT product, last_success_at, last_error FROM vulnerability_feed_products WHERE product = ANY($1::text[])`,
      [products],
    );
    const byProduct = new Map(rows.map((r) => [r.product, r]));
    return products.map((product) => {
      const row = byProduct.get(product);
      const status = row?.last_success_at ? 'collected' : row?.last_error ? 'failed' : 'pending';
      return { product, status };
    });
  }

  /**
   * Sets the state and the note of the technology's rows for the CVE: every version, or the one
   * `technology_version_id` names (`null`: the unknown version). Without a version, a row to review
   * that was ruled out stays as it is. Each changed row is audited.
   */
  async update(idOrRef: string, cveIdRaw: string, body: Record<string, unknown>, opts: VulnOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, SOFTWARE_KINDS);
    const cveId = cveIdOrThrow(cveIdRaw);
    const patch: { state?: VulnerabilityState; note?: string | null } = {};
    if (body.state !== undefined) {
      if (!(VULNERABILITY_STATES as readonly string[]).includes(String(body.state))) {
        throw new BadRequestException('state must be to_review, handled or not_affected.');
      }
      patch.state = body.state as VulnerabilityState;
    }
    if (body.note !== undefined) {
      if (body.note !== null && typeof body.note !== 'string') throw new BadRequestException('note must be text.');
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      if (note.length > 4000) throw new BadRequestException('note must be at most 4000 characters.');
      patch.note = note || null;
    }
    if (patch.state === undefined && patch.note === undefined) throw new BadRequestException('Nothing to change: send state or note.');
    const params: unknown[] = [tenantId, tech.id, cveId];
    let versionSql = `AND NOT ${ruledOutRowSql('technology_vulnerabilities')}`;
    if (Object.prototype.hasOwnProperty.call(body, 'technology_version_id')) {
      const versionId = body.technology_version_id;
      if (versionId === null) versionSql = 'AND technology_version_id IS NULL';
      else if (typeof versionId === 'string' && UUID_RE.test(versionId)) { params.push(versionId); versionSql = `AND technology_version_id = $4`; }
      else throw new BadRequestException('technology_version_id must be a version id or null.');
    }
    const before: Array<Record<string, unknown>> = await mg.query(
      `SELECT id, technology_id, technology_version_id, cve_id, state, note, state_changed_by, state_changed_at
         FROM technology_vulnerabilities
        WHERE tenant_id = $1 AND technology_id = $2 AND cve_id = $3 ${versionSql}
        ORDER BY technology_version_id NULLS LAST FOR UPDATE`, // the order of the matching: (technology, version, CVE)
      params,
    );
    if (before.length === 0) throw new NotFoundException('Vulnerability not found');
    let changed = 0;
    for (const row of before) {
      const stateChanges = patch.state !== undefined && patch.state !== row.state;
      const noteChanges = patch.note !== undefined && patch.note !== row.note;
      if (!stateChanges && !noteChanges) continue;
      // An UPDATE answers [rows, rowCount], RETURNING included.
      const [[after]] = await mg.query(
        `UPDATE technology_vulnerabilities
            SET state = COALESCE($3, state),
                note = CASE WHEN $4::boolean THEN $5 ELSE note END,
                state_changed_by = CASE WHEN $6::boolean THEN $7::uuid ELSE state_changed_by END,
                state_changed_at = CASE WHEN $6::boolean THEN now() ELSE state_changed_at END
          WHERE tenant_id = $1 AND id = $2
          RETURNING id, technology_id, technology_version_id, cve_id, state, note, state_changed_by, state_changed_at`,
        [tenantId, row.id, stateChanges ? patch.state : null, noteChanges, patch.note ?? null, stateChanges, opts.userId ?? null],
      );
      await this.audit.log(
        { table: 'technology_vulnerabilities', recordId: String(row.id), action: 'update', before: row, after, userId: opts.userId ?? null, ...opts.audit },
        { manager: mg },
      );
      changed += 1;
    }
    return { ok: true, changed, ...(await this.ofTechnology(tech.id, opts)) };
  }

  /**
   * Changes in bulk (lots T6b, T6c) the state, and the note when one is sent, of grid rows
   * (technology, version and CVE): the chosen ones (`ids`, row ids), or every row the list's
   * filters reach (`all: true` with `filters`, the list's parameters, grid model included), less
   * the rows the user unticked (`exclude_ids`). The chosen rows are taken as they are: the filters
   * do not narrow them. The rows are locked in the matching's order (technology, version, CVE),
   * written in batches of 500, and each changed row is audited on `technology_vulnerabilities`.
   * `dry_run` counts without writing and returns `as_of`, the instant of the count: the write that
   * sends it back changes only the rows detected by then, so a row found after the count (a new CVE
   * matched while the user confirms) stays to review; `changed` says how many really changed. The
   * write also sends `expected_rows`, the rows of the count (required with `all`): when the locked
   * rows are more (a matching that began before the count committed after it), nothing is written
   * and the answer is a 409 `bulk_list_changed`. More than `BULK_MAX_ROWS` rows is a 400.
   * `applications`: what the user reads (the application filter stays inside it).
   */
  async bulkState(body: Record<string, unknown>, opts: VulnOpts, applications: ApplicationsAccess = null) {
    const { manager: mg, tenantId } = opts;
    const state = String(body.state ?? '');
    if (!(VULNERABILITY_STATES as readonly string[]).includes(state)) {
      throw new BadRequestException('state must be to_review, handled or not_affected.');
    }
    let note: string | null | undefined;
    if (body.note !== undefined) {
      if (body.note !== null && typeof body.note !== 'string') throw new BadRequestException('note must be text.');
      const text = typeof body.note === 'string' ? body.note.trim() : '';
      if (text.length > 4000) throw new BadRequestException('note must be at most 4000 characters.');
      note = text || null;
    }
    // The contract shared with the other lists (`common/bulk-edit`).
    const { all, ids, excluded } = parseBulkSelection(body);
    const filters = (body.filters && typeof body.filters === 'object' ? body.filters : {}) as VulnerabilityFilters;

    const params: unknown[] = [tenantId];
    let where: string;
    if (all) {
      where = await this.filterSql(mg, tenantId, { ...filters, limit: undefined, offset: undefined, page: undefined, sort: undefined }, params, applications);
      if (excluded.length > 0) {
        params.push(excluded);
        where += ` AND tv.id <> ALL($${params.length}::uuid[])`;
      }
    } else {
      params.push(ids);
      where = ` AND tv.id = ANY($${params.length}::uuid[])`;
    }
    // `as_of` (required with all) and `expected_rows`, the rows the user confirmed, checked under the lock.
    const { asOf, expectedRows } = parseBulkConfirmation(body, all);
    if (asOf !== null) {
      params.push(asOf);
      where += ` AND tv.detected_at <= $${params.length}::timestamptz`;
    }
    const scopeParams = [...params];
    const noteChanges = note !== undefined;
    params.push(state, note ?? null);
    const changeSql = `tv.state <> $${params.length - 1}::text${noteChanges ? ` OR tv.note IS DISTINCT FROM $${params.length}::text` : ` OR $${params.length}::text IS NOT NULL`}`;
    const [count] = await mg.query(
      `SELECT count(*)::int AS rows, count(DISTINCT tv.cve_id)::int AS cves, count(*) FILTER (WHERE ${changeSql})::int AS changes
         ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where}`,
      params,
    );
    const rows = Number(count?.rows ?? 0);
    // A code: the page says the cap in its own words, and any other refusal by its message.
    if (rows > BULK_MAX_ROWS) throw bulkTooMany(rows);
    const summary = { rows, cves: Number(count?.cves ?? 0) };
    if (body.dry_run === true) {
      const [{ as_of: asOf }] = await mg.query(`SELECT clock_timestamp() AS as_of`);
      return { ok: true, dry_run: true, ...summary, changes: Number(count?.changes ?? 0), as_of: new Date(asOf).toISOString() };
    }

    const before: Array<Record<string, unknown>> = await mg.query(
      `SELECT tv.id, tv.technology_id, tv.technology_version_id, tv.cve_id, tv.state, tv.note, tv.state_changed_by, tv.state_changed_at
         ${this.rowsFrom} WHERE tv.tenant_id = $1 ${where}
        ORDER BY tv.technology_id, tv.technology_version_id NULLS LAST, tv.cve_id
        FOR UPDATE OF tv`,
      scopeParams,
    );
    // More rows than confirmed: one the count did not see (a matching that began before the count and
    // committed after it has a detection instant before `as_of`). Nothing is written; the user counts again.
    if (expectedRows !== null && before.length > expectedRows) {
      throw bulkListChanged();
    }
    const toChange = before.filter((row) => row.state !== state || (noteChanges && row.note !== note));
    let changed = 0;
    for (let i = 0; i < toChange.length; i += BULK_BATCH) {
      const batch = toChange.slice(i, i + BULK_BATCH);
      // An UPDATE answers [rows, rowCount], RETURNING included.
      const [afterRows] = await mg.query(
        `UPDATE technology_vulnerabilities
            SET state = $3,
                note = CASE WHEN $4::boolean THEN $5 ELSE note END,
                state_changed_by = CASE WHEN state <> $3 THEN $6::uuid ELSE state_changed_by END,
                state_changed_at = CASE WHEN state <> $3 THEN now() ELSE state_changed_at END
          WHERE tenant_id = $1 AND id = ANY($2::uuid[])
          RETURNING id, technology_id, technology_version_id, cve_id, state, note, state_changed_by, state_changed_at`,
        [tenantId, batch.map((row) => row.id), state, noteChanges, note ?? null, opts.userId ?? null],
      );
      const afterById = new Map((afterRows as Array<Record<string, unknown>>).map((row) => [String(row.id), row]));
      for (const row of batch) {
        const after = afterById.get(String(row.id));
        if (!after) continue;
        await this.audit.log(
          { table: 'technology_vulnerabilities', recordId: String(row.id), action: 'update', before: row, after, userId: opts.userId ?? null, ...opts.audit },
          { manager: mg },
        );
        changed += 1;
      }
    }
    return { ok: true, ...summary, changed };
  }

  /** Matches the technology again with the cache, under a lock of its row. */
  async rematch(idOrRef: string, opts: VulnOpts) {
    const { manager: mg, tenantId } = opts;
    const tech = await readSoftware(mg, tenantId, idOrRef, SOFTWARE_KINDS, true);
    const result = await this.matcher.matchTenant(mg, tenantId, tech.id);
    // Its products the feed never collected are collected once this transaction has committed, in
    // the background (then matched).
    const fresh = this.feed ? await this.feed.neverCollected((tech.cpe_products ?? []) as string[]) : [];
    if (fresh.length > 0) await this.feed!.onCpeProductsAdded({ manager: mg, tenantId, technologyId: tech.id, products: fresh });
    return { ok: true, added: result.added, updated: result.updated, removed: result.removed, unmatched: result.unmatched, collecting: fresh };
  }

  /**
   * The list as a CSV file or a workbook (`format`), one line per grid row (technology, version and
   * CVE), with its filters and sort. The CSV writes the scores, counts and days as plain text in every
   * language; the workbook has them as numbers and dates.
   */
  async exportCsv<F extends ExportFileFormat = 'csv'>(
    filters: VulnerabilityFilters,
    language: unknown,
    opts: VulnOpts,
    applications: ApplicationsAccess,
    format?: F,
  ): Promise<ListExportFile<F>> {
    const { items } = await this.listRows(filters, opts, applications, false);
    const headers = ['CVE', 'Severity', 'Score', 'Published', 'Technology reference', 'Technology', 'Publisher', 'Version', 'Match', 'Source', 'State', 'Note', 'Servers', 'Applications', 'Exploited', 'KEV added', 'Ransomware', 'EPSS', 'EPSS percentile', 'EUVD', 'Alerts', 'Type', 'Software of', 'Exact versions'];
    const kindLabel: Record<SoftwareKind, string> = { technology: 'Technology', utility: 'Utility', application: 'Application' };
    const basisLabel: Record<MatchBasis, string> = {
      version_in_range: 'Version in range',
      sources_disagree: 'To confirm: the sources disagree',
      version_not_comparable: 'Version not comparable',
      version_unknown: 'Version unknown',
    };
    const stateLabel: Record<VulnerabilityState, string> = { to_review: 'To review', handled: 'Handled', not_affected: 'Not affected' };
    const lines = items.map((item) => [
      item.cve_id,
      item.severity ?? '',
      item.cvss_score == null ? '' : String(item.cvss_score),
      item.published_at ? new Date(item.published_at).toISOString().slice(0, 10) : '',
      item.technology.reference ?? '',
      item.technology.name,
      item.editor ?? '',
      item.version ?? 'Unknown',
      !item.matching ? (item.verdict_source ? 'Ruled out' : 'No longer matches')
        : item.may_be_fixed && item.match_basis === 'version_in_range' ? 'Exact number unknown' : basisLabel[item.match_basis],
      sourceLabel(item.match_sources),
      stateLabel[item.state],
      item.note ?? '',
      String(item.servers),
      item.applications == null ? '' : String(item.applications),
      item.exploited ? 'yes' : 'no',
      item.kev_added_at ?? '',
      item.kev_ransomware == null ? '' : item.kev_ransomware ? 'yes' : 'no',
      item.epss == null ? '' : String(item.epss),
      item.epss_percentile == null ? '' : String(item.epss_percentile),
      item.euvd_id ?? '',
      item.alerts ? 'yes' : 'no',
      kindLabel[item.technology.kind],
      item.software_of.map((application) => [application.reference, application.name].filter(Boolean).join(' ')).join('; '),
      [...item.numbers.names, ...(item.numbers.unknown && item.numbers.total > 0 ? ['not recorded elsewhere'] : [])].join('; '),
    ]);
    const fileFormat = format ?? ('csv' as F);
    return writeListExport({
      format: fileFormat,
      language: await languageOf(opts.manager, opts.tenantId, opts.userId ?? null, language),
      filename: 'vulnerabilities.csv',
      sheetNames: VULNERABILITIES_SHEET,
      headers,
      // Score, Published, Servers, Applications, KEV added, EPSS, EPSS percentile.
      rows: typedTextRows(fileFormat, lines, { 2: 'number', 3: 'date', 12: 'number', 13: 'number', 15: 'date', 17: 'number', 18: 'number' }),
    });
  }
}
