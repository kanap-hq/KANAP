import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition } from '../../auth/business-contributor-scope';
import { escapeLikePattern } from '../../common/ag-grid-filtering';
import { throwFeatureDisabled } from '../../common/feature-gates';
import { gridTextClause } from '../../technologies/technologies.service';
import { versionOrderSql } from '../../technologies/version-order';
import { DISTRIBUTION_NAMES } from '../../vulnerabilities/linux-packages/linux-advisories-feed.service';
import { packagesInServiceSql } from '../../vulnerabilities/linux-packages/package-counts';
import type { SourceReading, SourceWarning } from '../../vulnerabilities/vulnerability-source-state';
import { VulnerabilitySearchState, vulnerabilitySearchStates } from '../../vulnerabilities/vulnerability-search-state';
import {
  EFFECTIVE_CVSS_VECTOR,
  EFFECTIVE_CVSS_VERSION,
  EFFECTIVE_SUMMARY,
  SCORE_SOURCE_SQL,
  vulnerabilitySourceReadings,
  vulnerabilitySubjectIds,
} from '../../vulnerabilities/vulnerabilities.service';
import { mayBeFixedRowSql, numbersInUse, type NumberInUse } from '../../vulnerabilities/exact-number';
import { kadratisFeedShipped } from '../../vulnerabilities/vendor-fixes';
import { rowAlertsSql } from '../../vulnerabilities/vulnerability-alerts';
import {
  applicationLinksSql,
  assetLinksSql,
  countedNumbersSql,
  EFFECTIVE_SCORE,
  EFFECTIVE_SEVERITY,
  directReachOfTechnologies,
  exploitedSql,
  linkCountedSql,
  linkNamesRowSql,
  numberNamesSql,
  reopenedRowSql,
  rowJoinsSql,
  rowOnApplicationsSql,
  rowOnAssetsSql,
  ruledOutRowSql,
  technologyInEstateSql,
  vulnerabilityCountsEnabled,
  type AlertMode,
  type LinkTest,
} from '../../vulnerabilities/vulnerability-reach-counts';
import { cumulativeMonthSql } from '../../vulnerabilities/windows-cumulative-updates';
import { DATE_OPS, NUMBER_OPS, filterModels, day, finite } from './ai-filter-input';
import type { AiVulnerabilityFeed } from './ai-filter.types';
import type { AiApplicationsReach } from './ai-technologies.query';
import { applicationsOfSoftware } from '../../technologies/software-applications';
import { everyKind, softwareReference, softwareReferenceSql, type SoftwareKind } from '../../technologies/software-kind';
import type { ContractCoveredRecord } from './ai-contract-coverage';
import { announcedInMailSql } from '../../vulnerabilities/vulnerability-mail-log';

/**
 * The vulnerabilities as the assistant and the MCP server read them (`query_entities`,
 * `aggregate_entities`, `get_entity_detail`), as the vulnerabilities page lists them: one item is
 * one `technology_vulnerabilities` row, a CVE on one version of a technology (or on the technology
 * with no version recorded), whose CVE is in the cache. "Technology" is any of the three types of
 * software (`software_type`, `software-kind.ts`); the software of an application has no reference
 * and is named by its applications (`software_of`), among those the caller reads. As the page, a list or an aggregate with no
 * filter on `state` or `alerts` keeps the rows to review that alert (`DEFAULT_ROWS`); `all` on
 * either lifts that default. A read by id or by CVE keeps every row.
 *
 * The CVE fields are the page's (`vulnerabilities.service.ts`): effective summary, score and its
 * source, effective severity (`vulnerability-reach-counts.ts`). The reach is by direct links only,
 * as the page's Servers and Applications columns (`vulnerability-reach-counts.ts`):
 * - `servers_reached`: the assets in service whose own `asset_technologies` row names the row's
 *   technology and version, with an exact number the row concerns; nothing is carried through a host
 *   or a cluster. On an operating system nobody decided on, those whose number alerts only.
 * - `applications_reached`: the applications in service that declare the technology and version,
 *   or whose server (instance in service) carries it directly, within the caller's read scope (a
 *   Business Contributor's own); null for a caller who cannot read applications.
 * `estate`: the row's technology is in use in the estate, as the page's "In use in the estate"
 * filter (`technologyInEstateSql`: installed on an asset in service or declared by an application
 * in service, whatever the version). A boolean on the technology, read over every application as
 * the page does: it names none. `matching`: the matching still finds the row. A row to review that
 * no longer matches (a source ruled it out after an e-mail announced it) is left out unless a
 * filter names `matching`, as the page leaves it out unless its Match filter asks for it.
 * A list, and the id list of the aggregates, also count the distinct CVE among every row they keep
 * (`distinct_total`, beyond the page and the ids cap), as the page's total ("117 rows (112 CVE)").
 * The `asset` and `application` filters keep the rows in those direct links
 * (`rowOnAssetsSql`, `rowOnApplicationsSql`); an unknown asset, or an application unknown or out of
 * the caller's scope, matches nothing. Their references are resolved once, before the rows
 * (`vulnerabilitySubjectIds`, as the page), never in a subquery read per row.
 *
 * With the vulnerability feed off, the family is unavailable (`throwFeatureDisabled`, as the
 * page's routes), and the policy leaves it out of the readable families.
 *
 * Every statement carries the tenant on every tenant table besides RLS; the CVE cache is shared.
 */

/** The family is read only with the vulnerability feed on. */
export function assertAiVulnerabilitiesAvailable(): void {
  if (!vulnerabilityCountsEnabled()) throwFeatureDisabled('vulnerabilityFeed');
}

/** The joins of a row (`tv`): technology `t`, cache `c`, CVE.org record `r`, version `v`. */
export const VULNERABILITY_ROW_JOINS = rowJoinsSql();

/**
 * The reach of the rows of the tenant `tenant` (among `ids` when given), rows first: one row
 * `(id, n)` per row that reaches something, the tenant's links read once, counted per technology,
 * version and numbers the row counts (`linkCountedSql`, as the page), and joined to its rows
 * (lot 5b, performance: a subquery per row cost 0.8 to 2.4 s on 13,500 rows when a sort, a filter
 * or a sum read every row). A row missing here reaches nothing. Read by itself, or through
 * `reachCountSql`; never joined to the rows: with row level security the planner expects one row of a
 * workspace, joins by a nested loop and computes the reach again for each row (162 s on 8,327 rows).
 */
function reachByRowSql(links: string, tenant: string, ids?: string): string {
  // The subjects counted per set of rows that count the same links first: a version has few of them,
  // the numbers on each side of a fix.
  const a = { row: 'vrt', technology: 'vrtt', version: 'vrtv' };
  return `WITH vrr AS MATERIALIZED (
            SELECT vrt.id, vrt.tenant_id, vrt.technology_id, vrt.technology_version_id, vrt.cleared_versions AS cleared, ${countedNumbersSql(a)} AS counted
              FROM technology_vulnerabilities vrt
              JOIN technologies vrtt ON vrtt.tenant_id = vrt.tenant_id AND vrtt.id = vrt.technology_id${everyKind('the reach of the rows of the three kinds')}
              LEFT JOIN technology_versions vrtv ON vrtv.tenant_id = vrt.tenant_id AND vrtv.id = vrt.technology_version_id
             WHERE vrt.tenant_id = ${tenant}${ids ? ` AND vrt.id = ANY(${ids}::uuid[])` : ''}),
          vrk AS MATERIALIZED (
            SELECT vrs.tenant_id, vrs.technology_id, vrs.technology_version_id, vrs.cleared, vrs.counted, count(DISTINCT vrl.subject_id)::int AS n
              FROM (SELECT DISTINCT tenant_id, technology_id, technology_version_id, cleared, counted FROM vrr) vrs
              JOIN (${links}) vrl ON ${linkNamesRowSql('vrl', 'vrs')} AND ${linkCountedSql('vrl.installed_version', 'vrs.cleared', 'vrs.counted')}
             GROUP BY vrs.tenant_id, vrs.technology_id, vrs.technology_version_id, vrs.cleared, vrs.counted)
          SELECT vrr.id, vrk.n
            FROM vrr
            JOIN vrk ON ${linkNamesRowSql('vrk', 'vrr')} AND vrk.cleared = vrr.cleared AND vrk.counted IS NOT DISTINCT FROM vrr.counted`;
}

/**
 * The count of the row `id` in a reach (`reachByRowSql`), 0 when it has none. The reach names nothing of
 * the rows around it, so PostgreSQL computes it once for the statement, whatever it expects of them.
 */
export function reachCountSql(reach: string, id: string): string {
  return `COALESCE(((SELECT jsonb_object_agg(vro.id, vro.n) FROM (${reach}) vro) ->> ${id}::text)::int, 0)`;
}

/** Per row: the assets in service whose direct links it counts (same technology and version, by their number). */
export function vulnerabilityServersReachedByRowSql(tenant: string, ids?: string): string {
  return reachByRowSql(assetLinksSql({ tenant }), tenant, ids);
}

/**
 * Per row: the applications in service whose links name it, declared or hosted on a server's
 * direct link. `userRef`: the bound user id of a Business Contributor (own applications only), or
 * null for every application.
 */
export function vulnerabilityApplicationsReachedByRowSql(tenant: string, userRef: string | null, ids?: string): string {
  const links = userRef
    ? `SELECT val.* FROM (${applicationLinksSql({ tenant })}) val
         JOIN applications vala ON vala.tenant_id = val.tenant_id AND vala.id = val.subject_id AND ${applicationParticipantCondition('vala', userRef)}`
    : applicationLinksSql({ tenant });
  return reachByRowSql(links, tenant, ids);
}

/** The effective severity, the most severe first (null, not rated yet: 0). */
const SEVERITY_RANK = (severity: string) =>
  `(CASE ${severity} WHEN 'critical' THEN 5 WHEN 'high' THEN 4 WHEN 'medium' THEN 3 WHEN 'low' THEN 2 WHEN 'none' THEN 1 ELSE 0 END)`;

export const VULNERABILITY_SEVERITIES = ['critical', 'high', 'medium', 'low', 'none'] as const;
export const VULNERABILITY_ROW_STATES = ['to_review', 'handled', 'not_affected'] as const;
/** The Kadratis feed is a source only in a version that ships a key to read it (`kadratisFeedShipped`). */
export const vulnerabilitySources = () => (['nvd', 'cve_org', 'kadratis'] as const).filter((source) => source !== 'kadratis' || kadratisFeedShipped());

/** The values of `match_basis` on a row that no longer matches, as the page's Match filter. */
export const VULNERABILITY_UNMATCHED_BASES = ['ruled_out', 'no_longer_matches'] as const;
const UNMATCHED_BASES: ReadonlySet<unknown> = new Set(VULNERABILITY_UNMATCHED_BASES);

/** Why the row matches (`MATCH_BASES`), or that it no longer does, ruled out by a source or not. */
export const VULNERABILITY_MATCH_BASIS_SQL = `(CASE WHEN tv.matching THEN tv.match_basis WHEN tv.verdict_source IS NOT NULL THEN 'ruled_out' ELSE 'no_longer_matches' END)`;

/** The vulnerabilities page, filtered on the row: its CVE, technology and version, every state and alert setting. */
export function vulnerabilityPageUrl(row: { cve_id: string; technology: string; technology_id?: string; software_type?: SoftwareKind; version: string | null; match_basis?: string }): string {
  // The page takes a reference or an id: the software of an application has no reference.
  const technology = row.software_type === 'application' && row.technology_id ? row.technology_id : row.technology;
  const params = new URLSearchParams({ q: row.cve_id, technology, version: row.version ?? 'none', state: 'all', alerts: 'all' });
  if (UNMATCHED_BASES.has(row.match_basis ?? '')) params.set('match', row.match_basis!);
  return `/it/vulnerabilities?${params.toString()}`;
}

/**
 * The name of a software among the rows of the three types: a technology and an application may
 * have the same one, which these two words tell apart. The groups name it, and the filter takes it.
 */
export function softwareGroupNameSql(kind: string, name: string): string {
  return `(CASE ${kind} WHEN 'application' THEN ${name} || ' (application)' ELSE ${name} END)`;
}

/** The value of `state` and `alerts` that keeps every row, as the page's `state=all` and `alerts=all`. */
export const ALL = 'all';

/**
 * The page's default (`VulnerabilitiesPage.tsx`, `vulnerabilities.service.ts`): without a filter on
 * the state or on the alert setting, the list and the aggregates keep the rows to review and the
 * rows that alert. `all` lifts either default. The rows ruled out since an e-mail announced them
 * come back with a filter on `matching`, or on `match_basis` when it asks for them.
 */
const DEFAULT_ROWS: Record<string, string> = {
  state: `x.state = 'to_review'`,
  alerts: 'x.alerts',
  matching: `NOT ${ruledOutRowSql('x')}`,
};

/** The columns whose `all` lifts their default. */
const ALL_COLUMNS = new Set(['state', 'alerts']);

/** Set columns, by how they compare. */
const SET_COLUMNS: Record<string, 'text' | 'boolean'> = {
  severity: 'text',
  state: 'text',
  score_source: 'text',
  exploited: 'boolean',
  alerts: 'boolean',
  estate: 'boolean',
  matching: 'boolean',
  may_be_fixed: 'boolean',
  match_basis: 'text',
  software_type: 'text',
};
const TEXT_COLUMNS = new Set(['cve_id', 'summary', 'note']);
const NUMBER_COLUMNS = new Set(['cvss_score', 'epss', 'servers_reached', 'applications_reached']);
const DATE_COLUMNS = new Set(['published_at', 'detected_at']);

const SORTS: Record<string, string> = {
  cve_id: 'x.cve_id',
  severity: SEVERITY_RANK('x.severity'),
  cvss_score: 'x.cvss_score',
  epss: 'x.epss',
  exploited: 'x.exploited',
  state: 'x.state',
  technology: 'lower(x.technology_name)',
  published_at: 'x.published_at',
  detected_at: 'x.detected_at',
  servers_reached: 'x.servers_reached',
  applications_reached: 'x.applications_reached',
  created_at: 'x.created_at',
  updated_at: 'x.updated_at',
};

/** A set filter's ticked values: the non-blank strings, trimmed, and whether `null` (blank) is ticked. */
function setModel(column: string, model: any): { values: string[]; blank: boolean } {
  if (model?.filterType !== 'set' || model.mode === 'exclude' || !Array.isArray(model.values)) {
    throw new BadRequestException(`Unsupported filter on ${column}.`);
  }
  return {
    values: model.values.filter((v: unknown): v is string => typeof v === 'string' && v.trim() !== '').map((v: string) => v.trim()),
    blank: model.values.some((v: unknown) => v === null || v === ''),
  };
}

/** The ids the `asset` and `application` filters name, resolved before the rows. */
type SubjectFilterIds = Partial<Record<'asset' | 'application', string[]>>;

/**
 * The ids the `asset` and `application` filter models name (an id or `AST-n` / `APP-n`, without
 * case; an application within what the caller reads), one query each, before the rows are read.
 */
async function subjectFilterIds(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  models: Record<string, any>,
  applications: AiApplicationsReach,
): Promise<SubjectFilterIds> {
  const out: SubjectFilterIds = {};
  for (const kind of ['asset', 'application'] as const) {
    if (!Object.prototype.hasOwnProperty.call(models, kind)) continue;
    const { values } = setModel(kind, models[kind]);
    out[kind] = values.length ? (await vulnerabilitySubjectIds(mg, tenantId, kind, values, applications)).ids : [];
  }
  return out;
}

/** The rows the filter on `alerts` keeps, as `DEFAULT_ROWS` without one; null when it matches nothing. */
function alertModeOf(models: Record<string, any>): AlertMode | null {
  if (!Object.prototype.hasOwnProperty.call(models, 'alerts')) return 'included';
  const values = setModel('alerts', models.alerts).values.map((value) => value.toLowerCase());
  const [yes, no] = [values.includes('true'), values.includes('false')];
  return values.includes(ALL) || (yes && no) ? 'all' : yes ? 'included' : no ? 'excluded' : null;
}

/** What a link of a filtered asset or application must meet, on the columns of `x` (`linkTestOf`, as the page). */
function subjectLink(mode: AlertMode | null): LinkTest {
  const alerts = (number: string) => `(x.alerts AND ${linkCountedSql(number, 'x.cleared_versions', 'x.counted_versions')})`;
  return (number) => `COALESCE(${number}, '') <> ALL(x.cleared_versions)${
    mode === 'included' ? ` AND ${alerts(number)}` : mode === 'excluded' ? ` AND NOT ${alerts(number)}` : ''}`;
}

/** One grid filter model on a column of `x`, or a 400 for a model this list cannot take. */
function filterClause(
  column: string, model: any, bind: (value: unknown) => string, applications: AiApplicationsReach, subjects: SubjectFilterIds, link: LinkTest,
): string | null {
  const expr = `x.${column}`;
  if (SET_COLUMNS[column]) {
    const { values, blank } = setModel(column, model);
    // `all` on the state or the alert setting lifts the page's default (`DEFAULT_ROWS`).
    if (ALL_COLUMNS.has(column) && values.includes(ALL)) return null;
    if (SET_COLUMNS[column] === 'boolean') {
      const yes = values.some((v) => v.toLowerCase() === 'true');
      const no = values.some((v) => v.toLowerCase() === 'false');
      return yes && no ? 'true' : yes ? expr : no ? `NOT ${expr}` : 'false';
    }
    const parts = [
      ...(values.length ? [`${expr} = ANY(${bind(values)}::text[])`] : []),
      ...(blank ? [`${expr} IS NULL`] : []),
    ];
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  if (column === 'technology') {
    // A reference, an id or a name, without case.
    const { values } = setModel(column, model);
    if (!values.length) return 'false';
    const p = bind(values.map((v) => v.toUpperCase()));
    return `(upper(x.technology) = ANY(${p}::text[]) OR upper(x.technology_id::text) = ANY(${p}::text[]) OR upper(x.technology_name) = ANY(${p}::text[])
             OR upper(${softwareGroupNameSql('x.software_type', 'x.technology_name')}) = ANY(${p}::text[]))`;
  }
  if (column === 'version') {
    // Labels; `null`: the rows with no version recorded.
    const { values, blank } = setModel(column, model);
    const parts = [
      ...(values.length ? [`x.version = ANY(${bind(values)}::text[])`] : []),
      ...(blank ? ['x.technology_version_id IS NULL'] : []),
    ];
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  if (column === 'sources') {
    // A row both feeds matched is in both.
    const { values } = setModel(column, model);
    const known = values.map((v) => v.toLowerCase()).filter((v) => (vulnerabilitySources() as readonly string[]).includes(v));
    return known.length ? `x.match_sources && ${bind(known)}::text[]` : 'false';
  }
  if (column === 'digest') {
    // The rows an e-mail announced, as its button opens them; an unknown id matches nothing.
    const { values } = setModel(column, model);
    const parts = values.map((value) => announcedInMailSql('x', value, bind));
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  if (column === 'asset') {
    // Direct links only, as the page (`rowOnAssetsSql`); an unknown asset matches nothing.
    setModel(column, model);
    const ids = subjects.asset ?? [];
    return ids.length ? rowOnAssetsSql({ tenant: '$1', ids: bind(ids) }, 'x', link) : 'false';
  }
  if (column === 'application') {
    // Declared or hosted on a server's direct link (`rowOnApplicationsSql`), within what the caller
    // reads; an unknown application, or one out of that scope, matches nothing.
    setModel(column, model);
    const ids = applications ? subjects.application ?? [] : [];
    return ids.length ? rowOnApplicationsSql({ tenant: '$1', ids: bind(ids) }, 'x', link) : 'false';
  }
  if (TEXT_COLUMNS.has(column)) {
    if (model?.filterType !== 'text') throw new BadRequestException(`Unsupported filter on ${column}.`);
    return gridTextClause(expr, model, bind);
  }
  if (NUMBER_COLUMNS.has(column)) {
    if (model?.filterType !== 'number') throw new BadRequestException(`Unsupported filter on ${column}.`);
    if (model.type === 'inRange') return `${expr} BETWEEN ${bind(finite(model.filter))} AND ${bind(finite(model.filterTo))}`;
    if (model.type === 'blank') return `${expr} IS NULL`;
    if (model.type === 'notBlank') return `${expr} IS NOT NULL`;
    const op = NUMBER_OPS[model.type];
    if (!op) throw new BadRequestException(`Unsupported filter on ${column}.`);
    return `${expr} ${op} ${bind(finite(model.filter))}`;
  }
  if (DATE_COLUMNS.has(column)) {
    if (model?.filterType !== 'date') throw new BadRequestException(`Unsupported filter on ${column}.`);
    if (model.operator && Array.isArray(model.conditions)) {
      const parts = model.conditions.map((condition: any) => filterClause(column, { filterType: 'date', ...condition }, bind, applications, subjects, link)).filter(Boolean);
      return parts.length ? `(${parts.join(model.operator === 'OR' ? ' OR ' : ' AND ')})` : null;
    }
    if (model.type === 'blank') return `${expr} IS NULL`;
    if (model.type === 'notBlank') return `${expr} IS NOT NULL`;
    if (model.type === 'inRange') return `${expr} BETWEEN ${bind(day(model.dateFrom))}::date AND ${bind(day(model.dateTo))}::date`;
    const op = DATE_OPS[model.type];
    if (!op) throw new BadRequestException(`Unsupported filter on ${column}.`);
    return `${expr} ${op} ${bind(day(model.dateFrom))}::date`;
  }
  throw new BadRequestException(`Unsupported filter field: ${column}.`);
}

export type AiVulnerabilityRow = {
  id: string;
  cve_id: string;
  summary: string | null;
  severity: string | null;
  cvss_score: number | null;
  score_source: 'nvd' | 'cve_org' | null;
  exploited: boolean;
  epss: number | null;
  state: string;
  note: string | null;
  /** Its reference (`TEC-n`, `UTI-n` for a utility) and name; the name twice for the software of an application, which has no reference. */
  technology: string;
  technology_name: string;
  software_type: SoftwareKind;
  /** The applications this software is, among those the caller reads; null for the two other types, and for a caller who reads no application. */
  software_of: ContractCoveredRecord[] | null;
  /** The version's label; null: none recorded, the CVE potentially concerns it. */
  version: string | null;
  /** The feeds that matched the row, sorted. */
  sources: string[];
  alerts: boolean;
  /** The technology is in use in the estate (`technologyInEstateSql`). */
  estate: boolean;
  /** The matching still finds the row; false: no longer matches. */
  matching: boolean;
  /** Why the row matches (`MATCH_BASES`), or `ruled_out` / `no_longer_matches` (`VULNERABILITY_MATCH_BASIS_SQL`). */
  match_basis: string;
  /** The matching's last verdict: the source that decided, the day, and the fix it names. */
  verdict_source: string | null;
  verdict_at: string | null;
  fixed_version: string | null;
  /** Open, and maybe fixed already on a link without an exact number (`exact-number.ts`). */
  may_be_fixed: boolean;
  /** Set aside by the cumulative updates of Windows: the month of Microsoft's update, `2020-08`. */
  fixed_by_update_of: string | null;
  published_at: string | null;
  detected_at: string | null;
  /** The first detection, to the second: the item's created_at. */
  created_at: Date | string | null;
  updated_at: Date | string | null;
  servers_reached: number;
  applications_reached: number | null;
  /** The vulnerabilities page, filtered on this row. */
  page_url: string;
};

/** What the detail adds to a row. */
export type AiVulnerabilityDetailRow = AiVulnerabilityRow & {
  cvss_version: string | null;
  cvss_vector: string | null;
  cisa_kev: boolean;
  eu_kev: boolean;
  kev_added_at: string | null;
  kev_ransomware: boolean | null;
  epss_percentile: number | null;
  epss_date: string | null;
  euvd_id: string | null;
  last_modified_at: string | null;
  potential: boolean;
  state_changed_at: Date | string | null;
  state_changed_by: string | null;
  /** The versions newly concerned that put a handled row back to to_review by itself; null otherwise. */
  reopened_for: Array<string | null> | null;
  installed_versions: Array<AiInstalledNumber & { concerned: boolean }>;
  installed_versions_total: number;
};

/** An exact number in use of a version, null where nobody recorded it, and who has it: three names each. */
export type AiInstalledNumber = {
  installed_version: string | null;
  servers: string[];
  server_count: number;
  /** Those that declare the version themselves; null when the caller reads no application. */
  applications: string[] | null;
  application_count: number | null;
};

/** The numbers given per version: the missing ones come first. */
export const INSTALLED_NUMBERS = 20;

export const aiInstalledNumber = ({ installed_version, assets, applications }: NumberInUse, access: AiApplicationsReach): AiInstalledNumber => ({
  installed_version,
  servers: assets.names,
  server_count: assets.total,
  applications: access ? applications.names : null,
  application_count: access ? applications.total : null,
});

const numberOrNull = (value: unknown): number | null => (value == null || value === '' ? null : Number(value));

/**
 * A page of vulnerability rows (`page`, `limit`, `sort` as `field:DIR`, `q` on the CVE id, the
 * technology name and the summary, `filters` keyed by grid column), or their ids only (`idsOnly`,
 * for the aggregates). Default order, as the page: exploited first, then the most severe, the
 * highest score, the latest published. `ids` narrows to those rows, `cveIds` to those CVE (the
 * detail, which also reads the `detail` columns).
 */
export async function listAiVulnerabilities(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  query: Record<string, any>,
  applications: AiApplicationsReach,
  opts: { idsOnly?: boolean; ids?: string[]; cveIds?: string[]; detail?: boolean } = {},
): Promise<{ items: AiVulnerabilityDetailRow[]; ids: string[]; total: number; distinct_total: number; page: number; limit: number }> {
  assertAiVulnerabilitiesAvailable();
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const narrow = [
    ...(opts.ids ? [`tv.id = ANY(${bind(opts.ids)}::uuid[])`] : []),
    ...(opts.cveIds ? [`tv.cve_id = ANY(${bind(opts.cveIds)}::text[])`] : []),
  ];
  const where: string[] = [];
  const models = filterModels(query.filters);
  const subjects = await subjectFilterIds(mg, tenantId, models, applications);
  // On an asset or an application, its own links say what alerts: the rows' setting is not asked again.
  const mode = alertModeOf(models);
  const onSubjects = subjects.asset !== undefined || subjects.application !== undefined;
  for (const [column, model] of Object.entries(models)) {
    if (column === 'alerts' && onSubjects && mode) continue;
    const clause = filterClause(column, model, bind, applications, subjects, subjectLink(mode));
    if (clause) where.push(clause);
  }
  // The page's default, on a list or an aggregate; a read by id or by CVE (the detail) keeps every row.
  // An e-mail keeps every row it announced, as the page its button opens.
  if (!opts.ids && !opts.cveIds && !Object.prototype.hasOwnProperty.call(models, 'digest')) {
    const asksUnmatched = Array.isArray(models.match_basis?.values) && models.match_basis.values.some((value: unknown) => UNMATCHED_BASES.has(value));
    for (const [column, clause] of Object.entries(DEFAULT_ROWS)) {
      if (column === 'matching' && asksUnmatched) continue;
      if (!Object.prototype.hasOwnProperty.call(models, column)) where.push(clause);
    }
  }
  const q = String(query.q ?? '').trim().slice(0, 100);
  if (q) {
    const needle = bind(`%${escapeLikePattern(q)}%`);
    where.push(`(x.cve_id ILIKE ${needle} OR x.technology_name ILIKE ${needle} OR x.technology ILIKE ${needle} OR x.summary ILIKE ${needle})`);
  }
  const [sortField, sortDirection] = String(query.sort ?? '').split(':');
  // The reach of every row only when the sort or a filter reads it; otherwise that of the page alone, after it.
  const reachFirst = (column: string) => sortField === column || Object.prototype.hasOwnProperty.call(models, column);
  const serversFirst = reachFirst('servers_reached');
  const applicationsFirst = !!applications && reachFirst('applications_reached');
  const reachColumns = [
    serversFirst ? reachCountSql(vulnerabilityServersReachedByRowSql('$1'), 'tv.id') : 'NULL::int',
    applicationsFirst
      ? reachCountSql(vulnerabilityApplicationsReachedByRowSql('$1', applications.scope ? bind(applications.scope.userId) : null), 'tv.id')
      : 'NULL::int',
  ];
  const direction = String(sortDirection ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const severityThen = `${SEVERITY_RANK('x.severity')} DESC, x.cvss_score DESC NULLS LAST`;
  const tail = `x.cve_id DESC, lower(x.technology_name), x.technology_id, ${versionOrderSql('x.version')}, x.id`;
  const order = sortField === 'severity'
    ? `${SORTS.severity} ${direction}, x.cvss_score ${direction} NULLS LAST, x.published_at DESC NULLS LAST, ${tail}`
    : Object.prototype.hasOwnProperty.call(SORTS, sortField) && sortField !== 'exploited'
      ? `${SORTS[sortField]} ${direction} NULLS LAST, ${severityThen}, ${tail}`
      // Exploited first, the default and the column itself.
      : `x.exploited ${sortField === 'exploited' ? direction : 'DESC'}, ${severityThen}, x.published_at DESC NULLS LAST, ${tail}`;
  const limit = opts.idsOnly
    ? Math.min(Math.max(Number(query.limit) || 10_000, 1), 10_000)
    : Math.min(Math.max(Number(query.limit) || 25, 1), 500);
  const page = Math.max(Number(query.page) || 1, 1);
  const offset = opts.idsOnly ? 0 : (page - 1) * limit;
  const detailColumns = opts.detail
    ? `, ${EFFECTIVE_CVSS_VERSION} AS cvss_version, ${EFFECTIVE_CVSS_VECTOR} AS cvss_vector,
       COALESCE(c.cisa_kev, false) AS cisa_kev, COALESCE(c.eu_kev, false) AS eu_kev, c.kev_added_at::text AS kev_added_at,
       c.kev_ransomware, c.epss_percentile::text AS epss_percentile, c.epss_date::text AS epss_date, c.euvd_id,
       to_char(c.last_modified_at, 'YYYY-MM-DD') AS last_modified_at, (tv.match_basis = 'version_unknown') AS potential,
       tv.state_changed_at, CASE WHEN ${reopenedRowSql('tv')} THEN ${numberNamesSql('tv.newly_concerned_versions')} END AS reopened_for,
       (SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') FROM users u
         WHERE u.tenant_id = tv.tenant_id AND u.id = tv.state_changed_by) AS state_changed_by`
    : '';
  const rows: any[] = await mg.query(
    `WITH x AS (
       SELECT tv.id, tv.tenant_id, tv.technology_id, tv.technology_version_id, tv.cve_id,
              ${EFFECTIVE_SUMMARY} AS summary, ${EFFECTIVE_SEVERITY} AS severity, ${EFFECTIVE_SCORE} AS cvss_score,
              ${SCORE_SOURCE_SQL} AS score_source, ${exploitedSql('c')} AS exploited, c.epss,
              tv.state, tv.note, COALESCE(${softwareReferenceSql('t')}, t.name) AS technology, t.name AS technology_name, t.kind AS software_type, v.label AS version,
              tv.match_sources, ${rowAlertsSql({ row: 'tv', technology: 't', version: 'v' })} AS alerts,
              tv.cleared_versions, ${countedNumbersSql()} AS counted_versions,
              ${technologyInEstateSql('tv')} AS estate, tv.matching, ${VULNERABILITY_MATCH_BASIS_SQL} AS match_basis,
              tv.verdict_source, to_char(tv.verdict_at, 'YYYY-MM-DD') AS verdict_at, tv.verdict_fixed_version, ${mayBeFixedRowSql()} AS may_be_fixed,
              ${cumulativeMonthSql('tv', 't')} AS verdict_update_month,
              c.published_at::date AS published_at, tv.detected_at::date AS detected_at, tv.detected_at AS created_at, tv.updated_at,
              -- As text too: the driver would read a date at local midnight.
              to_char(c.published_at::date, 'YYYY-MM-DD') AS published_day, to_char(tv.detected_at::date, 'YYYY-MM-DD') AS detected_day,
              ${reachColumns[0]} AS servers_reached,
              ${reachColumns[1]} AS applications_reached
              ${detailColumns}
         FROM technology_vulnerabilities tv
         ${VULNERABILITY_ROW_JOINS}
        WHERE tv.tenant_id = $1 ${narrow.map((clause) => `AND ${clause}`).join(' ')}
     ),
     -- Inlined: read twice (the rows and the distinct CVE), a materialized f cost a full scan of it
     -- and most of the time in JIT (lot E review: 75-103 ms against 28 ms on 10,131 rows).
     f AS NOT MATERIALIZED (SELECT x.* FROM x ${where.length ? `WHERE ${where.join(' AND ')}` : ''})
     -- The distinct CVE of every row kept, as the page's total: over the whole set, never the page or the ids cap.
     SELECT ${opts.idsOnly ? 'x.id' : 'x.*'}, (SELECT count(DISTINCT fd.cve_id) FROM f fd)::int AS distinct_total, count(*) OVER () AS total
       FROM f x
      ORDER BY ${order}
      LIMIT ${bind(limit)} OFFSET ${bind(offset)}`,
    params,
  );
  const pageIds = rows.map((row) => row.id);
  const reachOf = async (reach: string, more: unknown[] = []): Promise<Map<string, number>> =>
    new Map((await mg.query(reach, [tenantId, pageIds, ...more])).map((row: { id: string; n: number }) => [row.id, Number(row.n)]));
  const read = !opts.idsOnly && rows.length > 0;
  const servers = read && !serversFirst ? await reachOf(vulnerabilityServersReachedByRowSql('$1', '$2')) : null;
  const reached = read && applications && !applicationsFirst
    ? await reachOf(vulnerabilityApplicationsReachedByRowSql('$1', applications.scope ? '$3' : null, '$2'), applications.scope ? [applications.scope.userId] : [])
    : null;
  // Each row names the applications its software is where that version is, as the page does.
  const own = opts.idsOnly || !applications ? [] : rows.filter((row) => row.software_type === 'application');
  const direct = own.length ? await directReachOfTechnologies(mg, tenantId, Array.from(new Set(own.map((row) => row.technology_id))), true) : null;
  const ofRow = <L extends { technology_id: string; technology_version_id: string | null }>(links: readonly L[], row: { technology_id: string; technology_version_id: string | null }) => (
    links.filter((link) => link.technology_id === row.technology_id && link.technology_version_id === row.technology_version_id));
  const named = direct ? await applicationsOfSoftware(mg, tenantId, own.map((row) => ({
    software: row.technology_id, servers: ofRow(direct.assets, row).map((link) => link.asset_id), applications: ofRow(direct.applications, row).map((link) => link.application_id),
  })), applications) : [];
  const softwareOf = new Map(own.map((row, at) => [row.id, named[at]]));
  const numbers = opts.detail ? await numbersInUse(mg, tenantId, rows.map((row) => row.technology_id), applications) : [];
  const items = opts.idsOnly ? [] : rows.map((row): AiVulnerabilityDetailRow => {
    const installed = ofRow(numbers, row);
    const sources = (Array.isArray(row.match_sources) ? row.match_sources as string[] : []).filter((s) => (vulnerabilitySources() as readonly string[]).includes(s)).sort();
    return {
      id: row.id,
      cve_id: row.cve_id,
      summary: row.summary ?? null,
      severity: row.severity ?? null,
      cvss_score: numberOrNull(row.cvss_score),
      score_source: row.score_source === 'nvd' || row.score_source === 'cve_org' ? row.score_source : null,
      exploited: row.exploited === true,
      epss: numberOrNull(row.epss),
      state: row.state,
      note: row.note ?? null,
      technology: row.technology,
      technology_name: row.technology_name,
      software_type: row.software_type,
      software_of: row.software_type === 'application' && applications ? softwareOf.get(row.id) ?? [] : null,
      version: row.version ?? null,
      sources,
      alerts: row.alerts === true,
      estate: row.estate === true,
      matching: row.matching === true,
      match_basis: row.match_basis,
      verdict_source: row.verdict_source ?? null,
      verdict_at: row.verdict_at ?? null,
      fixed_version: row.verdict_fixed_version ?? null,
      may_be_fixed: row.may_be_fixed === true,
      fixed_by_update_of: row.verdict_update_month ?? null,
      published_at: row.published_day ?? null,
      detected_at: row.detected_day ?? null,
      created_at: row.created_at ?? null,
      updated_at: row.updated_at ?? null,
      servers_reached: servers ? servers.get(row.id) ?? 0 : Number(row.servers_reached) || 0,
      applications_reached: reached ? reached.get(row.id) ?? 0 : row.applications_reached == null ? null : Number(row.applications_reached),
      page_url: vulnerabilityPageUrl(row),
      cvss_version: row.cvss_version ?? null,
      cvss_vector: row.cvss_vector ?? null,
      cisa_kev: row.cisa_kev === true,
      eu_kev: row.eu_kev === true,
      kev_added_at: row.kev_added_at ?? null,
      kev_ransomware: row.kev_ransomware ?? null,
      epss_percentile: numberOrNull(row.epss_percentile),
      epss_date: row.epss_date ?? null,
      euvd_id: row.euvd_id ?? null,
      last_modified_at: row.last_modified_at ?? null,
      potential: row.potential === true,
      state_changed_at: row.state_changed_at ?? null,
      state_changed_by: row.state_changed_by ?? null,
      reopened_for: row.reopened_for ?? null,
      installed_versions: installed.slice(0, INSTALLED_NUMBERS).map((one) => ({
        ...aiInstalledNumber(one, applications), concerned: row.matching === true && !row.cleared_versions.includes(one.installed_version ?? ''),
      })),
      installed_versions_total: installed.length,
    };
  });
  return {
    items,
    ids: pageIds,
    total: Number(rows[0]?.total ?? 0),
    distinct_total: Number(rows[0]?.distinct_total ?? 0),
    page,
    limit,
  };
}

/** What was searched on a technology a list or an aggregate is filtered on. */
export type AiTechnologySearch = { technology: string; technology_name: string; software_type: SoftwareKind; vulnerability_search: VulnerabilitySearchState };

/**
 * For each technology the `technology` filter names (reference, id or name): what was searched. An
 * empty answer about one whose state is not `searched` does not say it has no vulnerability.
 */
export async function readAiTechnologySearches(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  filters: unknown,
): Promise<AiTechnologySearch[]> {
  assertAiVulnerabilitiesAvailable();
  const model = filterModels(filters).technology;
  if (!model) return [];
  const values = setModel('technology', model).values.map((value) => value.toUpperCase());
  const rows: Array<{ id: string; kind: SoftwareKind; item_number: number; name: string }> = await mg.query(
    `SELECT t.id, t.kind, t.item_number, t.name FROM technologies t
      WHERE t.tenant_id = $1${everyKind('a filter on vulnerabilities names any of the three')}
        AND (${softwareReferenceSql('t')} = ANY($2::text[]) OR upper(t.id::text) = ANY($2::text[]) OR upper(t.name) = ANY($2::text[])
             OR upper(${softwareGroupNameSql('t.kind', 't.name')}) = ANY($2::text[]))
      ORDER BY t.item_number
      LIMIT 50`,
    [tenantId, values],
  );
  const states = await vulnerabilitySearchStates(mg, tenantId, rows.map((row) => row.id));
  return rows.map((row) => ({ technology: softwareReference(row.kind, row.item_number) ?? row.name, technology_name: row.name, software_type: row.kind, vulnerability_search: states.get(row.id)! }));
}

const FEED_NAMES: Readonly<Record<string, string>> = {
  comparison: 'Comparison of the sources with the software of this workspace', packages_comparison: 'Comparison of the sources with the Linux packages of this workspace', nvd: 'NVD', cve_org: 'CVE.org', kadratis: 'Kadratis', cisa_kev: 'CISA KEV', eu_kev: 'EU KEV', epss: 'EPSS', euvd: 'EUVD', ...DISTRIBUTION_NAMES,
};

/**
 * How fresh the feeds are, as the page's feed line (`vulnerabilitySourceReadings`): those that are on, by name, with their last
 * success, whether the last attempt failed and what the page warns about. Never the error text. `comparison` comes first,
 * when the last run could not compare them with the software of this workspace.
 */
export async function readAiVulnerabilityFeeds(mg: Pick<EntityManager, 'query'>, tenantId: string): Promise<AiVulnerabilityFeed[]> {
  assertAiVulnerabilitiesAvailable();
  const { comparison, items, signals, distributions } = await vulnerabilitySourceReadings(mg, tenantId);
  const readings: Array<SourceReading & { warning: SourceWarning | null }> = [...(comparison ? [comparison] : []), ...items.filter((feed) => feed.enabled), ...[...signals, ...distributions].filter((feed) => feed.warning)];
  return readings.map((feed) => ({
    source: feed.source,
    name: FEED_NAMES[feed.source] ?? feed.source,
    // As text: the dispatcher's redaction (MCP and chat) walks objects and would empty a Date.
    last_success_at: feed.last_success_at ? new Date(feed.last_success_at).toISOString() : null,
    failing: feed.failing === true,
    ...(feed.source === 'kadratis' ? { file_generated_at: feed.generated_at ?? null } : {}),
    warning: feed.warning && { state: feed.warning.state, days: feed.warning.days },
  }));
}

/** What the rows leave out: the vulnerabilities of the packages of servers and containers, read by package, or by nobody while their source is turned off. Nothing without them. */
export async function readAiLinuxPackagesNote(mg: Pick<EntityManager, 'query'>, tenantId: string): Promise<{ linux_packages?: string }> {
  const [row] = await mg.query(
    `SELECT (SELECT count(*) FROM package_updates p WHERE p.tenant_id = $1 AND p.id = ANY(ARRAY(${packagesInServiceSql('$1')})))::int AS n,
            (EXISTS (SELECT 1 FROM asset_external_links h WHERE h.tenant_id = $1 AND h.package_check->>'reason' = 'turned_off')
              OR EXISTS (SELECT 1 FROM application_sboms s WHERE s.tenant_id = $1 AND s.package_check->>'reason' = 'turned_off')) AS turned_off`,
    [tenantId],
  );
  if (row?.turned_off) return { linux_packages: 'The packages of Linux servers and containers are not examined, as the Linux packages source is turned off on the External feeds page: their vulnerabilities are missing here.' };
  return row?.n > 0
    ? { linux_packages: `The vulnerabilities of the packages of Linux servers and containers (${row.n} packages to update in the workspace) are not in these rows and not in this total: get_vulnerability_updates gives them.` }
    : {};
}
