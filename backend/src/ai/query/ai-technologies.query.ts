import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../../auth/business-contributor-scope';
import { escapeLikePattern } from '../../common/ag-grid-filtering';
import { gridTextClause } from '../../technologies/technologies.service';
import { catalogEntryName, catalogKeysNameContaining } from '../../technologies/catalog/technology-catalog.service';
import { versionInUseSql, versionSupportSql } from '../../technologies/reports/version-support';
import { mayBeFixedRowSql } from '../../vulnerabilities/exact-number';
import { countingRowSql, openRowSql, rowJoinsSql, vulnerabilityCountsEnabled } from '../../vulnerabilities/vulnerability-reach-counts';
import { withoutIdentifierSql } from '../../vulnerabilities/vulnerability-search-state';
import { inServiceSql, technologyServerFiguresSql } from '../../technologies/technology-reach.service';
import type { ActionReach } from '../../technologies/reports/deadline-actions';
import type { AiContextEntityType, AiExecutionContextWithManager, AiSearchEntityType } from '../ai.types';
import { DATE_OPS, NUMBER_OPS, filterModels, day, finite } from './ai-filter-input';
import { resolveAiIncidentViewer, resolveAiParticipationAccessScope } from './ai-query-scope.util';
import { kindAnd, softwareReferenceSql, type RecordKind } from '../../technologies/software-kind';

/**
 * The technologies as the assistant and the MCP server read them (`query_entities`,
 * `aggregate_entities`, `get_entity_detail`): the record's columns plus figures computed at
 * read time, each one statement shared by the list, its filters, its sort and the aggregates.
 *
 * - `server_count`: the servers of the technology as the technology list counts them
 *   (`technologyServerFiguresSql`): assets in service it is installed on (a direct link), clusters
 *   excluded; what the asset graph carries does not count. The servers of each version follow the
 *   same definition.
 * - `application_count`: the applications that declare it, in service (`inServiceSql`), within the
 *   caller's read scope (a Business Contributor's own); null for a caller who cannot read
 *   applications, never a count of applications the caller cannot see.
 * - Support, over the versions in use (on an asset in service or declared by an application in
 *   service), each version dated by the rule of the End of support report (`versionSupportSql`):
 *   `support_status`, the most severe state (out_of_support, extended_support, supported; unknown
 *   when no version in use has a date); `end_of_standard_support`, the earliest first end;
 *   `end_of_support`, the earliest last end, after which that version has no support at all;
 *   `versions_in_use`, each version with its state, date and servers, the most severe first.
 * - `open_vulnerabilities`: the CVE still to review that alert (as the technology list counts
 *   them). A version follows its technology unless that version has its own setting, and a row
 *   with no version follows the technology. Operating systems start excluded. null while the
 *   vulnerability feed is off.
 *
 * The filters also name a version label (`version`: a technology with a version of that exact
 * label, without case) and an owner (`owner` of any type, `it_owner`, `business_owner`: the exact
 * display name of a user, without case). Both are many-to-many on the technology and filter
 * through `EXISTS`, never a column of `technologies`. The IT and business owners also group.
 *
 * `technology_versions` (`listAiTechnologyVersions`) reads one row per version of a technology,
 * its support dates and state by the same rule, its servers and the applications that declare
 * that version. It shares `technologyVersionFiguresColumns` with the technology detail, so the
 * details of a technology and that family cannot disagree.
 *
 * The utilities are the same rows of another kind, read by the same statements with
 * `kind: 'utility'`; their registry (`utilities.registry.ts`) offers only what a utility shows.
 *
 * Every statement carries the tenant on every table besides RLS.
 */

/** What the caller may see of the applications: none (null), all, or a Business Contributor's own. */
export type AiApplicationsReach = { scope?: ParticipationAccessScope } | null;

/**
 * The servers of every technology, one definition with the technology list
 * (`technologyServerFiguresSql`), joined as `tsf` on the technology row `t`; `$1` is the tenant.
 */
export function technologyServerFiguresJoin(t: string): string {
  return `LEFT JOIN ${technologyServerFiguresSql('$1')} tsf ON tsf.technology_id = ${t}.id`;
}

/** The servers of the technology row, over `technologyServerFiguresJoin`. */
export const TECHNOLOGY_SERVER_COUNT = 'COALESCE(tsf.servers, 0)';

/** `userRef`: the bound user id of a Business Contributor, or null for every application. */
export function technologyApplicationCountSql(t: string, userRef: string | null): string {
  return `(SELECT count(DISTINCT cd.application_id)::int
             FROM application_technologies cd
             JOIN applications cap ON cap.tenant_id = cd.tenant_id AND cap.id = cd.application_id AND ${inServiceSql('cap')}
                  ${userRef ? `AND ${applicationParticipantCondition('cap', userRef)}` : ''}
            WHERE cd.tenant_id = ${t}.tenant_id AND cd.technology_id = ${t}.id)`;
}

/**
 * The applications in service that declare the version `v` itself, within the same caller scope
 * as `technologyApplicationCountSql`: a version of one technology only, never the technology's
 * other versions.
 */
export function technologyVersionApplicationCountSql(v: string, userRef: string | null): string {
  return `(SELECT count(DISTINCT cd.application_id)::int
             FROM application_technologies cd
             JOIN applications cap ON cap.tenant_id = cd.tenant_id AND cap.id = cd.application_id AND ${inServiceSql('cap')}
                  ${userRef ? `AND ${applicationParticipantCondition('cap', userRef)}` : ''}
            WHERE cd.tenant_id = ${v}.tenant_id AND cd.technology_version_id = ${v}.id)`;
}

/** The most severe first: the rank of a version's state (null, no date: 0). */
const STATE_RANK = (state: string) => `(CASE ${state} WHEN 'out_of_support' THEN 3 WHEN 'extended_support' THEN 2 WHEN 'supported' THEN 1 ELSE 0 END)`;
export const SUPPORT_STATUSES = ['out_of_support', 'extended_support', 'supported', 'unknown'] as const;

/** `select` over the versions in use of the technology `t` (alias `ev`). */
function overVersionsInUse(t: string, select: string): string {
  return `(SELECT ${select}
             FROM technology_versions ev
            WHERE ev.tenant_id = ${t}.tenant_id AND ev.technology_id = ${t}.id AND ${versionInUseSql('ev')})`;
}

/** The most severe state among the versions in use; unknown when none of them has a date. */
export function technologySupportStatusSql(t: string): string {
  const rank = STATE_RANK(versionSupportSql('ev').state);
  return overVersionsInUse(t, `(ARRAY['unknown', 'supported', 'extended_support', 'out_of_support'])[COALESCE(max(${rank}), 0) + 1]`);
}

/** The earliest end of standard support among the versions in use (their first end). */
export function technologyEndOfStandardSupportSql(t: string): string {
  return overVersionsInUse(t, `min(${versionSupportSql('ev').first})`);
}

/** The earliest end of all support among the versions in use (their last end). */
export function technologyEndOfSupportSql(t: string): string {
  return overVersionsInUse(t, `min(${versionSupportSql('ev').last})`);
}

/** The versions in use listed in a row, at most. */
const VERSIONS_IN_USE_LIMIT = 10;

/**
 * The versions in use of `t` as JSON: the first `VERSIONS_IN_USE_LIMIT`, the most severe first,
 * then by date, each with its state, date, servers (`versionServers`, the `version_servers` of
 * `technologyServerFiguresSql`), and the number of versions in use.
 */
function technologyVersionsInUseSql(t: string, versionServers: string): string {
  const support = versionSupportSql('ev');
  return `(SELECT json_agg(json_build_object('label', x.label, 'state', x.state, 'date', x.day, 'standard_end', x.standard_end,
                                              'servers', x.servers, 'total', x.total) ORDER BY x.n)
             FROM (SELECT ev.label, COALESCE(${support.state}, 'unknown') AS state, to_char(${support.date}, 'YYYY-MM-DD') AS day,
                          (ev.standard_support_end IS NOT NULL AND ev.extended_support_end > ev.standard_support_end) AS standard_end,
                          COALESCE((${versionServers} ->> ev.id::text)::int, 0) AS servers,
                          count(*) OVER () AS total,
                          row_number() OVER (ORDER BY ${STATE_RANK(support.state)} DESC, ${support.date} ASC NULLS LAST, ev.label, ev.id) AS n
                     FROM technology_versions ev
                    WHERE ev.tenant_id = ${t}.tenant_id AND ev.technology_id = ${t}.id AND ${versionInUseSql('ev')}) x
            WHERE x.n <= ${VERSIONS_IN_USE_LIMIT})`;
}

type VersionInUse = { label: string; state: string; date: string | null; standard_end: boolean; servers: number; total: number };

/** One line for the model: each version, its state and date, its servers; the rest counted. */
export function versionsInUseText(versions: VersionInUse[] | null): string | null {
  if (!versions?.length) return null;
  const parts = versions.map((v) => {
    const state = v.state === 'out_of_support' ? `out of support since ${v.date}`
      : v.state === 'extended_support' ? `extended support until ${v.date}`
      : v.state === 'supported' ? (v.standard_end ? `supported, standard support until ${v.date}` : `supported until ${v.date}`)
      : 'no end of support date';
    return `${v.label}: ${state}, ${v.servers} ${v.servers === 1 ? 'server' : 'servers'}`;
  });
  const rest = Number(versions[0].total) - versions.length;
  if (rest > 0) parts.push(`and ${rest} other ${rest === 1 ? 'version' : 'versions'}`);
  return parts.join('; ');
}

/**
 * The distinct CVE of the technology `t` that count (`vulnerability-reach-counts.ts`), or those to
 * review that stay out of the alerts (`excluded`); null with the feed off.
 */
export function technologyOpenVulnerabilitiesSql(t: string, excluded = false): string {
  if (!vulnerabilityCountsEnabled()) return 'NULL::int';
  const a = { row: 'tv', technology: t, version: 'ver', cve: 'vc', record: 'vr' };
  return `(SELECT count(DISTINCT tv.cve_id)::int
             FROM technology_vulnerabilities tv
             ${rowJoinsSql(a, false)}
            WHERE tv.tenant_id = ${t}.tenant_id AND tv.technology_id = ${t}.id
              AND ${excluded ? `${openRowSql('tv')} AND NOT ${countingRowSql(a)}` : countingRowSql(a)})`;
}

/**
 * The applications reach of the caller, once per AI execution context: null without the
 * `applications` read right, else the Business Contributor scope (undefined: every application).
 */
export async function resolveAiApplicationsReach(
  context: AiExecutionContextWithManager,
  policy?: { canReadEntityType(context: AiExecutionContextWithManager, entityType: AiSearchEntityType | AiContextEntityType, manager: EntityManager): Promise<boolean> },
): Promise<AiApplicationsReach> {
  const host = context as AiExecutionContextWithManager & { __aiApplicationsReach?: Promise<AiApplicationsReach> };
  if (host.__aiApplicationsReach) return host.__aiApplicationsReach;
  const pending = (async () => {
    if (!policy || !(await policy.canReadEntityType(context, 'applications', context.manager))) return null;
    return { scope: await resolveAiParticipationAccessScope(context, 'applications') };
  })();
  host.__aiApplicationsReach = pending;
  // A failure is not kept: the next call of the same context asks again.
  pending.catch(() => {
    if (host.__aiApplicationsReach === pending) host.__aiApplicationsReach = undefined;
  });
  return pending;
}

/**
 * The families of actions the caller reads whole, as the End of support report asks (`actionReach` of
 * its controller): not one without its read, nor for a Business Contributor, whose missing records
 * would read as "none". The viewer keeps the tasks of a confidential incident from who may not read it.
 */
export async function resolveAiActionReach(
  context: AiExecutionContextWithManager,
  policy?: { canReadEntityType(context: AiExecutionContextWithManager, entityType: AiSearchEntityType | AiContextEntityType, manager: EntityManager): Promise<boolean> },
): Promise<ActionReach> {
  const reads = async (family: 'projects' | 'requests' | 'tasks') => !!policy
    && (await policy.canReadEntityType(context, family, context.manager))
    && !(await resolveAiParticipationAccessScope(context, family));
  return {
    reads: { project: await reads('projects'), request: await reads('requests'), task: await reads('tasks') },
    viewer: await resolveAiIncidentViewer(context),
  };
}

/** Set columns (registry `grid`), compared without case where `ci`. */
const SET_COLUMNS: Record<string, { ci: boolean }> = {
  reference: { ci: true },
  family: { ci: false },
  editor: { ci: true },
  hosting_type: { ci: false },
  lifecycle: { ci: false },
  admin_zone: { ci: false },
  support_status: { ci: false },
  has_identifier: { ci: false },
  vulnerability_alerts: { ci: false },
};
const TEXT_COLUMNS = new Set(['name']);
const NUMBER_COLUMNS = new Set(['server_count', 'application_count', 'open_vulnerabilities']);
const DATE_COLUMNS = new Set(['end_of_support', 'end_of_standard_support']);

const SORTS: Record<string, string> = {
  name: 'lower(r.name)',
  reference: 'r.item_number',
  family: 'r.family',
  editor: 'lower(r.editor)',
  hosting_type: 'r.hosting_type',
  lifecycle: 'r.lifecycle',
  admin_zone: 'r.admin_zone',
  server_count: 'r.server_count',
  application_count: 'r.application_count',
  support_status: STATE_RANK('r.support_status'),
  end_of_standard_support: 'r.end_of_standard_support',
  end_of_support: 'r.end_of_support',
  open_vulnerabilities: 'r.open_vulnerabilities',
  created_at: 'r.created_at',
  updated_at: 'r.updated_at',
};

/** A set filter's ticked values: the strings, trimmed, and whether `null` (blank) is ticked. */
function setModel(column: string, model: any): { values: string[]; blank: boolean } {
  if (model?.filterType !== 'set' || model.mode === 'exclude' || !Array.isArray(model.values)) {
    throw new BadRequestException(`Unsupported filter on ${column}.`);
  }
  return {
    values: model.values.filter((v: unknown): v is string => typeof v === 'string' && v.trim() !== '').map((v: string) => v.trim()),
    blank: model.values.some((v: unknown) => v === null || v === ''),
  };
}

/** The owner type each owner filter names; `owner` reads both. The keys are the grid columns. */
const OWNER_COLUMNS: Record<string, 'it' | 'business' | null> = {
  owner_name: null,
  it_owner_name: 'it',
  business_owner_name: 'business',
};

/**
 * The technologies whose versions include one of these labels (`version`), or one of whose owners
 * (of the filter's type) has one of these display names. A blank tick means no version, or no owner
 * of that type. Both are read through `EXISTS` on the tenant's links, never a column of `r`.
 */
function manyToManyClause(column: string, model: any, bind: (value: unknown) => string): string {
  const { values, blank } = setModel(column, model);
  if (column === 'version') {
    const labels = values.map((value) => value.toLowerCase());
    const hasVersion = labels.length
      ? `EXISTS (SELECT 1 FROM technology_versions ev
                 WHERE ev.tenant_id = $1 AND ev.technology_id = r.id
                   AND lower(ev.label) = ANY(${bind(labels)}::text[]))`
      : null;
    const noVersion = blank
      ? `NOT EXISTS (SELECT 1 FROM technology_versions ev WHERE ev.tenant_id = $1 AND ev.technology_id = r.id)`
      : null;
    const parts = [hasVersion, noVersion].filter((part): part is string => !!part);
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  const type = OWNER_COLUMNS[column];
  const typeSql = type ? ` AND o.owner_type = '${type}'` : '';
  const names = values.map((value) => value.toLowerCase());
  const hasOwner = names.length
    ? `EXISTS (SELECT 1 FROM technology_owners o
               JOIN users u ON u.id = o.user_id AND u.tenant_id = o.tenant_id
              WHERE o.tenant_id = $1 AND o.technology_id = r.id${typeSql}
                AND lower(btrim(concat_ws(' ', u.first_name, u.last_name))) = ANY(${bind(names)}::text[]))`
    : null;
  const noOwner = blank
    ? `NOT EXISTS (SELECT 1 FROM technology_owners o
                   WHERE o.tenant_id = $1 AND o.technology_id = r.id${typeSql})`
    : null;
  const parts = [hasOwner, noOwner].filter((part): part is string => !!part);
  return parts.length ? `(${parts.join(' OR ')})` : 'false';
}

/**
 * The technologies adopted from a catalog entry whose name contains `text`, without case: the
 * keys are read from the shipped catalog in memory, then matched on `r.catalog_key`. Null when no
 * entry matches.
 */
function catalogEntryClause(text: string, bind: (value: unknown) => string): string | null {
  const keys = catalogKeysNameContaining(text);
  return keys.length ? `r.catalog_key = ANY(${bind(keys)}::text[])` : null;
}

/** One grid filter model on a column of `r`, or a 400 for a model this list cannot take. */
function filterClause(column: string, model: any, bind: (value: unknown) => string): string | null {
  if (column === 'version' || Object.prototype.hasOwnProperty.call(OWNER_COLUMNS, column)) {
    return manyToManyClause(column, model, bind);
  }
  const expr = `r.${column}`;
  if (SET_COLUMNS[column]) {
    const { values, blank } = setModel(column, model);
    const { ci } = SET_COLUMNS[column];
    const compared = ci ? values.map((value) => value.toLowerCase()) : values;
    const parts = [
      ...(compared.length ? [`${ci ? `lower(${expr})` : expr} = ANY(${bind(compared)}::text[])`] : []),
      ...(blank ? [`${expr} IS NULL`] : []),
    ];
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  if (TEXT_COLUMNS.has(column)) {
    if (model?.filterType !== 'text') throw new BadRequestException(`Unsupported filter on ${column}.`);
    const clause = gridTextClause(expr, model, bind);
    // A name that contains the text, or the name of the catalog entry the technology was adopted from.
    const entry = clause && column === 'name' && (model.type || 'contains') === 'contains'
      ? catalogEntryClause(String(model.filter ?? ''), bind)
      : null;
    return entry ? `(${clause} OR ${entry})` : clause;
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
      const parts = model.conditions.map((condition: any) => filterClause(column, { filterType: 'date', ...condition }, bind)).filter(Boolean);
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

export type AiTechnologyRow = {
  id: string;
  item_number: number;
  reference: string;
  name: string;
  /** The name of the catalog entry the technology was adopted from (`catalogEntryName`), null when typed by hand. */
  catalog_entry: string | null;
  editor: string | null;
  family: string | null;
  hosting_type: string | null;
  lifecycle: string | null;
  admin_zone: string | null;
  description: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
  server_count: number;
  application_count: number | null;
  support_status: (typeof SUPPORT_STATUSES)[number];
  end_of_standard_support: string | null;
  end_of_support: string | null;
  /** The versions in use, the most severe first (`versionsInUseText`), null without one. */
  versions_in_use: string | null;
  open_vulnerabilities: number | null;
  /** To review and out of the alerts: read with `ids` (the detail), and for the utilities, whose alerts are often off. */
  excluded_vulnerabilities: number | null;
  /** Whether its vulnerabilities count in the alerts. */
  vulnerability_alerts: 'true' | 'false';
};

/**
 * A page of technologies (`page`, `limit`, `sort` as `field:DIR`, `q` on name, publisher,
 * reference and catalog entry name, `filters` keyed by grid column), or its ids only (`idsOnly`,
 * for the aggregates). The name filter also matches the name of the catalog entry a technology was
 * adopted from; `catalog_entry` is that name, read from the shipped catalog by key after the query.
 * An unknown sort falls back to the name. `ids` narrows to those technologies (the detail);
 * `kind` reads the utilities instead.
 */
export async function listAiTechnologies(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  query: Record<string, any>,
  applications: AiApplicationsReach,
  opts: { idsOnly?: boolean; ids?: string[]; kind?: RecordKind } = {},
): Promise<{ items: AiTechnologyRow[]; ids: string[]; total: number; page: number; limit: number }> {
  const kind = opts.kind ?? 'technology';
  const withExcluded = !opts.idsOnly && (!!opts.ids || kind === 'utility');
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const idFilter = opts.ids ? `AND t.id = ANY(${bind(opts.ids)}::uuid[])` : '';
  const applicationCount = applications
    ? technologyApplicationCountSql('t', applications.scope ? bind(applications.scope.userId) : null)
    : 'NULL::int';
  const where: string[] = [];
  for (const [column, model] of Object.entries(filterModels(query.filters))) {
    const clause = filterClause(column, model, bind);
    if (clause) where.push(clause);
  }
  const q = String(query.q ?? '').trim().slice(0, 100);
  if (q) {
    const needle = bind(`%${escapeLikePattern(q)}%`);
    const entry = catalogEntryClause(q, bind);
    where.push(`(r.name ILIKE ${needle} OR r.editor ILIKE ${needle} OR r.reference ILIKE ${needle}${entry ? ` OR ${entry}` : ''})`);
  }
  const [sortField, sortDirection] = String(query.sort ?? 'name').split(':');
  const sort = SORTS[sortField] ?? SORTS.name;
  const direction = String(sortDirection ?? 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const limit = opts.idsOnly
    ? Math.min(Math.max(Number(query.limit) || 10_000, 1), 10_000)
    : Math.min(Math.max(Number(query.limit) || 25, 1), 500);
  const page = Math.max(Number(query.page) || 1, 1);
  const offset = opts.idsOnly ? 0 : (page - 1) * limit;
  const rows: Array<Omit<AiTechnologyRow, 'versions_in_use' | 'catalog_entry'> & {
    catalog_key: string | null;
    versions_in_use: VersionInUse[] | null;
    total: string;
  }> = await mg.query(
    `WITH r AS (
       SELECT t.id, t.item_number, ${softwareReferenceSql('t')} AS reference, t.name, t.editor, t.family, t.hosting_type,
              t.lifecycle, t.admin_zone, t.description, t.created_at, t.updated_at, t.catalog_key,
              ${TECHNOLOGY_SERVER_COUNT} AS server_count,
              ${applicationCount} AS application_count,
              ${technologySupportStatusSql('t')} AS support_status,
              ${technologyEndOfStandardSupportSql('t')} AS end_of_standard_support,
              ${technologyEndOfSupportSql('t')} AS end_of_support,
              ${technologyOpenVulnerabilitiesSql('t')} AS open_vulnerabilities,
              CASE WHEN ${withoutIdentifierSql('t')} THEN 'false' ELSE 'true' END AS has_identifier,
              t.vulnerability_alerts::text AS vulnerability_alerts
              ${withExcluded ? `, ${technologyOpenVulnerabilitiesSql('t', true)} AS excluded_vulnerabilities` : ''}
              ${opts.idsOnly ? '' : `, ${technologyVersionsInUseSql('t', 'tsf.version_servers')} AS versions_in_use`}
         FROM technologies t
         ${technologyServerFiguresJoin('t')}
        WHERE t.tenant_id = $1${kindAnd('t', [kind])} ${idFilter}
     )
     SELECT ${opts.idsOnly ? 'r.id' : `r.id, r.item_number, r.reference, r.name, r.catalog_key, r.editor, r.family, r.hosting_type, r.lifecycle,
            r.admin_zone, r.description, r.created_at, r.updated_at, r.server_count, r.application_count, r.support_status,
            to_char(r.end_of_standard_support, 'YYYY-MM-DD') AS end_of_standard_support,
            to_char(r.end_of_support, 'YYYY-MM-DD') AS end_of_support, r.open_vulnerabilities, r.vulnerability_alerts, r.versions_in_use${withExcluded ? ', r.excluded_vulnerabilities' : ''}`},
            count(*) OVER () AS total
       FROM r
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${sort} ${direction} NULLS LAST, r.id
      LIMIT ${bind(limit)} OFFSET ${bind(offset)}`,
    params,
  );
  const items = opts.idsOnly ? [] : rows.map(({ total: _total, catalog_key, ...row }) => ({
    ...row,
    catalog_entry: catalogEntryName(catalog_key),
    server_count: Number(row.server_count) || 0,
    application_count: row.application_count == null ? null : Number(row.application_count),
    open_vulnerabilities: row.open_vulnerabilities == null ? null : Number(row.open_vulnerabilities),
    excluded_vulnerabilities: row.excluded_vulnerabilities == null ? null : Number(row.excluded_vulnerabilities),
    versions_in_use: versionsInUseText(row.versions_in_use),
  }));
  return { items, ids: rows.map((row) => row.id), total: Number(rows[0]?.total ?? 0), page, limit };
}

/**
 * The figures of one version (`v`), shared by the technology detail and the `technology_versions`
 * family: its servers (`sf` is the `technologyServerFiguresSql` derived table joined on the
 * technology, `version_servers` the servers of that version), whether it is in use, and its
 * support state (unknown without a date) and that state's date, by the End of support report rule.
 */
export function technologyVersionFiguresColumns(
  v: string,
  sf: string,
): { servers: string; in_use: string; support_status: string; support_date: string; support_year: string } {
  const support = versionSupportSql(v);
  return {
    servers: `COALESCE((${sf}.version_servers ->> ${v}.id::text)::int, 0)`,
    in_use: versionInUseSql(v),
    support_status: `COALESCE(${support.state}, 'unknown')`,
    support_date: `to_char(${support.date}, 'YYYY-MM-DD')`,
    support_year: `to_char(${support.date}, 'YYYY')`,
  };
}

/**
 * Each version of the technology: its servers (`technologyServerFiguresSql`: in service, the
 * version installed on them, clusters excluded), whether it is in use, and its
 * support state (unknown without a date) and that state's date, by the End of support report rule.
 * With them the CVE to review that alert (`open_vulnerabilities`) and those out of the alerts
 * (`excluded_vulnerabilities`), as the technology's Vulnerabilities section shows them, and those of the first a missing
 * exact number may settle (`exact-number.ts`); null with the feed off.
 */
export async function technologyVersionFigures(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  technologyId: string,
): Promise<Map<string, {
  servers: number; in_use: boolean; support_status: string; support_date: string | null;
  open_vulnerabilities: number | null; excluded_vulnerabilities: number | null; may_be_fixed_vulnerabilities: number | null;
}>> {
  const figures = technologyVersionFiguresColumns('v', 'sf');
  const a = { row: 'tv', technology: 'tc', version: 'ver', cve: 'vc', record: 'vr' };
  const rows: Array<{
    id: string; servers: number; in_use: boolean; support_status: string; support_date: string | null;
    open_vulnerabilities: number | null; to_review: number | null; may_be_fixed: number | null;
  }> = await mg.query(
    `SELECT v.id, ${figures.servers} AS servers, ${figures.in_use} AS in_use,
            ${figures.support_status} AS support_status, ${figures.support_date} AS support_date,
            ${vulnerabilityCountsEnabled() ? 'COALESCE(cv.alerting, 0)' : 'NULL::int'} AS open_vulnerabilities,
            ${vulnerabilityCountsEnabled() ? 'COALESCE(cv.to_review, 0)' : 'NULL::int'} AS to_review,
            ${vulnerabilityCountsEnabled() ? 'COALESCE(cv.may_be_fixed, 0)' : 'NULL::int'} AS may_be_fixed
       FROM technology_versions v
       LEFT JOIN ${technologyServerFiguresSql('$1', '= $2::uuid')} sf ON sf.technology_id = v.technology_id
       ${vulnerabilityCountsEnabled() ? `LEFT JOIN (
         SELECT tv.technology_version_id, count(DISTINCT tv.cve_id)::int AS to_review,
                count(DISTINCT tv.cve_id) FILTER (WHERE ${countingRowSql(a)})::int AS alerting,
                count(DISTINCT tv.cve_id) FILTER (WHERE ${countingRowSql(a)} AND ${mayBeFixedRowSql(a)})::int AS may_be_fixed
           FROM technology_vulnerabilities tv
           ${rowJoinsSql(a)}
          WHERE tv.tenant_id = $1 AND tv.technology_id = $2 AND ${openRowSql('tv')}
          GROUP BY tv.technology_version_id
       ) cv ON cv.technology_version_id = v.id` : ''}
      WHERE v.tenant_id = $1 AND v.technology_id = $2`,
    [tenantId, technologyId],
  );
  return new Map(rows.map((row) => [row.id, {
    servers: Number(row.servers) || 0,
    in_use: row.in_use === true,
    support_status: row.support_status,
    support_date: row.support_date ?? null,
    open_vulnerabilities: row.open_vulnerabilities == null ? null : Number(row.open_vulnerabilities),
    // One row per version and CVE: what does not alert is the rest.
    excluded_vulnerabilities: row.to_review == null ? null : Number(row.to_review) - Number(row.open_vulnerabilities),
    may_be_fixed_vulnerabilities: row.may_be_fixed == null ? null : Number(row.may_be_fixed),
  }]));
}

/** Set columns of a version (`technology_versions`), compared exactly, without case where `ci`. */
const VERSION_SET_COLUMNS: Record<string, { ci: boolean }> = {
  technology: { ci: true },
  label: { ci: true },
  support_status: { ci: false },
  in_use: { ci: false },
  family: { ci: false },
  lifecycle: { ci: false },
  end_of_support_year: { ci: false },
};
const VERSION_DATE_COLUMNS = new Set(['end_of_standard_support', 'end_of_support']);
const VERSION_NUMBER_COLUMNS = new Set(['server_count', 'application_count']);

const VERSION_SORTS: Record<string, string> = {
  label: 'lower(x.label)',
  technology: 'lower(x.technology_name)',
  support_status: STATE_RANK('x.support_status'),
  in_use: 'x.in_use',
  end_of_standard_support: 'x.end_of_standard_support',
  end_of_support: 'x.end_of_support',
  family: 'x.family',
  lifecycle: 'x.lifecycle',
  server_count: 'x.server_count',
  application_count: 'x.application_count',
  created_at: 'x.created_at',
  updated_at: 'x.updated_at',
};

/**
 * One grid filter model on a column of the version row `x`, or a 400 for a model this list cannot
 * take. `technology` takes a `TEC-n` reference or an exact name; `label` an exact version label;
 * `in_use` the strings true and false; `end_of_support_year` the year the support state's date
 * falls in. A blank tick on a many-to-many field (`technology`) matches no row, a technology
 * always being named.
 */
function versionFilterClause(column: string, model: any, bind: (value: unknown) => string): string | null {
  const expr = `x.${column}`;
  if (VERSION_SET_COLUMNS[column]) {
    const { values, blank } = setModel(column, model);
    if (column === 'technology') {
      const names = values.map((value) => value.toLowerCase());
      if (!names.length) return 'false';
      const parameter = bind(names);
      return `(lower(x.technology) = ANY(${parameter}::text[]) OR lower(x.technology_name) = ANY(${parameter}::text[]))`;
    }
    if (column === 'in_use') {
      const yes = values.some((value) => value.toLowerCase() === 'true');
      const no = values.some((value) => value.toLowerCase() === 'false');
      return yes && no ? 'true' : yes ? expr : no ? `NOT ${expr}` : 'false';
    }
    const { ci } = VERSION_SET_COLUMNS[column];
    const compared = ci ? values.map((value) => value.toLowerCase()) : values;
    const parts = [
      ...(compared.length ? [`${ci ? `lower(${expr})` : expr} = ANY(${bind(compared)}::text[])`] : []),
      ...(blank ? [`${expr} IS NULL`] : []),
    ];
    return parts.length ? `(${parts.join(' OR ')})` : 'false';
  }
  if (VERSION_NUMBER_COLUMNS.has(column)) {
    if (model?.filterType !== 'number') throw new BadRequestException(`Unsupported filter on ${column}.`);
    if (model.type === 'inRange') return `${expr} BETWEEN ${bind(finite(model.filter))} AND ${bind(finite(model.filterTo))}`;
    if (model.type === 'blank') return `${expr} IS NULL`;
    if (model.type === 'notBlank') return `${expr} IS NOT NULL`;
    const op = NUMBER_OPS[model.type];
    if (!op) throw new BadRequestException(`Unsupported filter on ${column}.`);
    return `${expr} ${op} ${bind(finite(model.filter))}`;
  }
  if (VERSION_DATE_COLUMNS.has(column)) {
    if (model?.filterType !== 'date') throw new BadRequestException(`Unsupported filter on ${column}.`);
    if (model.operator && Array.isArray(model.conditions)) {
      const parts = model.conditions.map((condition: any) => versionFilterClause(column, { filterType: 'date', ...condition }, bind)).filter(Boolean);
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

export type AiTechnologyVersionRow = {
  id: string;
  /** The technology's reference (`TEC-n`) and name; a version has no reference of its own. */
  technology: string;
  technology_name: string;
  label: string;
  end_of_standard_support: string | null;
  end_of_support: string | null;
  support_status: (typeof SUPPORT_STATUSES)[number];
  support_date: string | null;
  in_use: boolean;
  server_count: number;
  application_count: number | null;
  family: string | null;
  lifecycle: string | null;
  /** The year of `support_date`, the year support ends (or ended) for that version. */
  end_of_support_year: string | null;
  created_at: Date | string | null;
  updated_at: Date | string | null;
};

/**
 * A page of technology versions (`page`, `limit`, `sort` as `field:DIR`, `q` on the technology
 * reference and name and on the label, `filters` keyed by grid column), one row per version, or
 * their ids only (`idsOnly`, for the aggregates). `application_count` is the count of the version
 * itself: applications in service that declare this version, within the caller's application
 * scope, null without that right.
 * `ids` narrows to those version rows.
 */
export async function listAiTechnologyVersions(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  query: Record<string, any>,
  applications: AiApplicationsReach,
  opts: { idsOnly?: boolean; ids?: string[] } = {},
): Promise<{ items: AiTechnologyVersionRow[]; ids: string[]; total: number; page: number; limit: number }> {
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const idFilter = opts.ids ? `AND v.id = ANY(${bind(opts.ids)}::uuid[])` : '';
  const applicationCount = applications
    ? technologyVersionApplicationCountSql('v', applications.scope ? bind(applications.scope.userId) : null)
    : 'NULL::int';
  const figures = technologyVersionFiguresColumns('v', 'sf');
  const where: string[] = [];
  for (const [column, model] of Object.entries(filterModels(query.filters))) {
    const clause = versionFilterClause(column, model, bind);
    if (clause) where.push(clause);
  }
  const q = String(query.q ?? '').trim().slice(0, 100);
  if (q) {
    const needle = bind(`%${escapeLikePattern(q)}%`);
    where.push(`(x.technology ILIKE ${needle} OR x.technology_name ILIKE ${needle} OR x.label ILIKE ${needle})`);
  }
  const [sortField, sortDirection] = String(query.sort ?? 'technology').split(':');
  const sort = VERSION_SORTS[sortField] ?? VERSION_SORTS.technology;
  const direction = String(sortDirection ?? 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const limit = opts.idsOnly
    ? Math.min(Math.max(Number(query.limit) || 10_000, 1), 10_000)
    : Math.min(Math.max(Number(query.limit) || 25, 1), 500);
  const page = Math.max(Number(query.page) || 1, 1);
  const offset = opts.idsOnly ? 0 : (page - 1) * limit;
  const rows: Array<Omit<AiTechnologyVersionRow, 'server_count' | 'application_count' | 'in_use'> & {
    server_count: number;
    application_count: number | null;
    in_use: boolean;
    total: string;
  }> = await mg.query(
    `WITH x AS (
       SELECT v.id, ('TEC-' || t.item_number) AS technology, t.name AS technology_name, v.label,
              v.standard_support_end AS end_of_standard_support, v.extended_support_end AS end_of_support,
              t.family, t.lifecycle,
              ${figures.support_status} AS support_status,
              ${figures.support_date} AS support_date,
              ${figures.support_year} AS end_of_support_year,
              ${figures.in_use} AS in_use,
              ${figures.servers} AS server_count,
              ${applicationCount} AS application_count,
              v.created_at, v.updated_at
         FROM technology_versions v
         JOIN technologies t ON t.tenant_id = v.tenant_id AND t.id = v.technology_id${kindAnd('t', ['technology'])}
         LEFT JOIN ${technologyServerFiguresSql('$1')} sf ON sf.technology_id = v.technology_id
        WHERE v.tenant_id = $1 ${idFilter}
     )
     SELECT ${opts.idsOnly ? 'x.id' : `x.id, x.technology, x.technology_name, x.label, x.support_status, x.support_date,
            x.end_of_support_year, x.in_use, x.server_count, x.application_count, x.family, x.lifecycle,
            to_char(x.end_of_standard_support, 'YYYY-MM-DD') AS end_of_standard_support,
            to_char(x.end_of_support, 'YYYY-MM-DD') AS end_of_support,
            x.created_at, x.updated_at`},
            count(*) OVER () AS total
       FROM x
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${sort} ${direction} NULLS LAST, lower(x.technology_name), lower(x.label), x.id
      LIMIT ${bind(limit)} OFFSET ${bind(offset)}`,
    params,
  );
  const items = opts.idsOnly ? [] : rows.map(({ total: _total, ...row }) => ({
    ...row,
    in_use: row.in_use === true,
    server_count: Number(row.server_count) || 0,
    application_count: row.application_count == null ? null : Number(row.application_count),
  }));
  return { items, ids: rows.map((row) => row.id), total: Number(rows[0]?.total ?? 0), page, limit };
}

/** The contracts linked to the technology. */
export async function technologyContractCount(mg: Pick<EntityManager, 'query'>, tenantId: string, technologyId: string): Promise<number> {
  const [row]: Array<{ count: number }> = await mg.query(
    `SELECT count(*)::int AS count FROM technology_contracts WHERE tenant_id = $1 AND technology_id = $2`,
    [tenantId, technologyId],
  );
  return Number(row?.count) || 0;
}
