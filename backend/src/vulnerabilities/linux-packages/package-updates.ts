import type { EntityManager } from 'typeorm';
import { escapeLikePattern } from '../../common/ag-grid-filtering';
import { applicationParticipantCondition } from '../../auth/business-contributor-scope';
import { withHashJoins } from '../../inventory/inventory-statement';
import { INVENTORY_HOST_TYPE } from '../../inventory/inventory.types';
import { assetInServiceSql, inServiceSql } from '../../technologies/technology-reach.service';
import { exploitedSql, severeSql, type PackageCarriers } from '../vulnerability-reach-counts';
import { byUrgency } from '../update-order';
import { packageCvesSql, packagesInServiceSql } from './package-counts';
import type { DoubtReason } from './package-judge';
import type { PackageCheck } from './linux-packages.service';

/**
 * The packages to update of the Linux servers and of the containers, read for the screens, their export and
 * the assistant from what the judgement wrote (`package_updates`). A line is a source package of a release
 * at one version, with the version to install, and the servers and the containers that have it.
 */

/** The filters of the vulnerabilities page, as a package reads them (`VulnerabilitiesService.packageFilters`). */
export type PackageFilters = {
  /** Conditions on a flaw: `tv.cve_id`, `c` (its CVE), `r` (its CVE.org record). `$1` of `params` is the tenant. */
  where: string[];
  params: unknown[];
  /** Looked for in the name, the packages and the release of the line, and in the number and the summary of its flaws. */
  text: string | null;
  /** The servers and the containers the text names: their lines are kept too. */
  carriers?: PackageCarriers | null;
  /** Some packages alone, as the list names them (`packageLabelSql`), or by their name on every distribution; null: all. */
  packages: string[] | null;
  /** The servers and the containers of each filter on assets or applications. */
  on: PackageCarriers[];
  /** What there is to do, as `packageActionSql` says it; absent: whatever it is. */
  actions?: readonly string[];
};

export type FlawFigures = { total: number; exploited: number; severe: number };

/**
 * What there is to do: install a version (`update`), move to another version of the software (`version`), restart on
 * the kernel already installed (`restart`), or nothing the sources name (`none`).
 */
export const UPDATE_ACTIONS = ['update', 'version', 'restart', 'none'] as const;
export type UpdateAction = (typeof UPDATE_ACTIONS)[number];

/** What says which package a line is about. */
export type UpdatedPackage = {
  /** The distribution and its version, `Ubuntu 24.04`. */
  release: string;
  /** The source package, whose name and version the distribution's advisories give. */
  name: string;
  /** The packages of that source the servers and the containers have. */
  packages: string[];
  kernel: boolean;
  /** Why some of its flaws are to be confirmed. */
  reasons: DoubtReason[];
  /** What Ubuntu fixes for the subscribers of Ubuntu Pro alone, and the version that does. */
  reserved: (FlawFigures & { version: string | null }) | null;
};

export type PackageLine = {
  id: string;
  package: UpdatedPackage;
  installed_version: string;
  target_version: string | null;
  /** Why there is no target: only the subscribers get the fixes, or some flaws are to be confirmed and `package.reasons` says why. */
  reason: 'reserved' | 'to_confirm' | null;
  asset_ids: string[];
  /** The containers, by id (`readContainers`). */
  sbom_ids: string[];
  open: FlawFigures;
  /** Those the target closes. */
  closed: FlawFigures;
  to_confirm: number;
};

type Row = {
  id: string; release: string; source: string; installed_version: string; kernel: boolean; uncertain: boolean; packages: string[]; target_version: string | null; reserved_version: string | null;
  reasons: DoubtReason[]; asset_ids: string[]; sbom_ids: string[];
} & Record<`${'cves' | 'doubtful' | 'reserved'}_${keyof FlawFigures}`, number>;

/**
 * `r`, the CVE.org record of a flaw the cache holds without a score or a summary: the screens read
 * nothing of the others, and joining the whole list of CVE.org (450,000 records) took longer than the rest.
 */
const NEEDED_RECORD = `LEFT JOIN LATERAL (
           SELECT o.* FROM vulnerability_cve_records o WHERE o.cve_id = c.cve_id AND (c.cvss_score IS NULL OR NULLIF(c.summary, '') IS NULL) OFFSET 0) r ON true`;

/** A package as the list names it, `openssl (Ubuntu 24.04)`: what its column filter holds. */
export const packageLabelSql = (line: string): string => `${line}.source || ' (' || ${line}.release || ')'`;

/** The `UpdateAction` of a line of `package_updates`. */
const packageActionSql = (line: string): string => `CASE WHEN ${line}.target_version IS NULL THEN 'none' WHEN 'restart' = ANY(${line}.reasons) THEN 'restart' ELSE 'update' END`;

/**
 * The lines under the filters (`kept`), and their flaws that pass (`flaws`). `params` grows with what
 * they need. The summaries are searched without the case of plain letters only ("C"): they are in
 * English, and the rules of a language double the time on 25,000 of them.
 */
function keptSql(filters: PackageFilters, params: unknown[], only?: string): string {
  const push = (value: unknown) => { params.push(value); return `$${params.length}`; };
  const like = filters.text ? push(`%${escapeLikePattern(filters.text)}%`) : null;
  const where = [...filters.on.map(({ servers, containers }) => `(p.asset_ids && ${push(servers)}::uuid[] OR p.sbom_ids && ${push(containers)}::uuid[])`),
    ...(filters.packages ? [`(p.source = ANY(${push(filters.packages)}::text[]) OR ${packageLabelSql('p')} = ANY($${params.length}::text[]))`] : []), ...(only ? [`p.id = ${push(only)}::uuid`] : []),
    ...(filters.actions ? [`${packageActionSql('p')} = ANY(${push(filters.actions)}::text[])`] : [])];
  const carried = like && filters.carriers ? ` OR p.asset_ids && ${push(filters.carriers.servers)}::uuid[] OR p.sbom_ids && ${push(filters.carriers.containers)}::uuid[]` : '';
  return `kept AS MATERIALIZED (
       SELECT p.*, ${like ? `(p.source ILIKE ${like} OR p.release ILIKE ${like} OR EXISTS (SELECT 1 FROM unnest(p.packages) AS n(name) WHERE n.name ILIKE ${like})${carried})` : 'true'} AS named
         FROM package_updates p WHERE p.tenant_id = $1 AND p.id = ANY(ARRAY(${packagesInServiceSql('$1')}))${where.map((clause) => ` AND ${clause}`).join('')}
     ), flaws AS MATERIALIZED (
       SELECT c.cve_id, COALESCE(${severeSql()}, false) AS severe, ${exploitedSql()} AS exploited,
              ${like ? `(c.cve_id ILIKE ${like} OR COALESCE(NULLIF(c.summary, ''), r.summary) COLLATE "C" ILIKE ${like})` : 'true'} AS named
         FROM (SELECT DISTINCT unnest(${packageCvesSql('kept')}) AS cve_id FROM kept) tv
         JOIN vulnerability_cves c ON c.cve_id = tv.cve_id
         ${NEEDED_RECORD}
        ${filters.where.length > 0 ? `WHERE ${filters.where.join(' AND ')}` : ''}
     )`;
}

/** Of one server, what to update first: `byUrgency`, whose applications are the same for every package. */
export function firstPackage(a: PackageLine, b: PackageLine): number {
  const same = { critical: false, external_facing: false };
  return byUrgency({ ...a, ...same }, { ...b, ...same }) || b.to_confirm - a.to_confirm || (a.package.name < b.package.name ? -1 : 1);
}

const KINDS = [['cves', 'cves'], ['doubtful', 'doubtful_cves'], ['reserved', 'reserved_cves']] as const;
/** Each flaw of each line kept, under the filters: `p` (the line, the kind, the flaw) and `f` (the flaw). */
const PAIRS = `(${KINDS.map(([kind, column]) => `SELECT id, named, '${kind}' AS kind, unnest(${column}) AS cve_id FROM kept`).join(' UNION ALL ')}) p
         JOIN flaws f ON f.cve_id = p.cve_id AND (p.named OR f.named)`;

/** The lines under the filters, unordered, each with at least one flaw that passes them. */
export const readPackageLines = async (mg: EntityManager, tenantId: string, filters: PackageFilters, only?: string): Promise<PackageLine[]> => (
  (await readPackageUpdates(mg, tenantId, filters, only)).lines);

/** The same lines, with the distinct flaws that an update closes on one of them, and those that stay open on one: a flaw may be in both. */
export async function readPackageUpdates(mg: EntityManager, tenantId: string, filters: PackageFilters, only?: string): Promise<{ lines: PackageLine[]; closed: string[]; left: string[] }> {
  const params = [...filters.params];
  const kept = keptSql(filters, params, only);
  const [{ rows, closed: closing, left }]: Array<{ rows: Row[] | null; closed: string[] | null; left: string[] | null }> = await withHashJoins(mg,
    `WITH ${kept}, pairs AS MATERIALIZED (
       SELECT p.id, p.kind, p.cve_id, f.severe, f.exploited
         FROM ${PAIRS}
     ), figures AS (
       SELECT p.id, ${KINDS.map(([kind]) => `count(*) FILTER (WHERE p.kind = '${kind}')::int AS ${kind}_total, count(*) FILTER (WHERE p.kind = '${kind}' AND p.exploited)::int AS ${kind}_exploited,
              count(*) FILTER (WHERE p.kind = '${kind}' AND p.severe)::int AS ${kind}_severe`).join(', ')}
         FROM pairs p GROUP BY p.id
     ), distinct_flaws AS (
       SELECT cve_id, bool_or(kind = 'cves') AS closed, bool_or(kind <> 'cves') AS left_open FROM pairs GROUP BY cve_id
     ), standing AS MATERIALIZED (
       SELECT id, COALESCE(array_agg(server) FILTER (WHERE server IS NOT NULL), '{}') AS asset_ids, COALESCE(array_agg(container) FILTER (WHERE container IS NOT NULL), '{}') AS sbom_ids FROM (
         SELECT k.id, a.id AS server, NULL::uuid AS container FROM kept k CROSS JOIN LATERAL unnest(k.asset_ids) AS s(asset_id)
           JOIN assets a ON a.tenant_id = $1 AND a.id = s.asset_id AND ${assetInServiceSql('a')}
         UNION ALL
         SELECT k.id, NULL, b.id FROM kept k CROSS JOIN LATERAL unnest(k.sbom_ids) AS s(sbom_id)
           JOIN application_sboms b ON b.tenant_id = $1 AND b.id = s.sbom_id
           JOIN applications ap ON ap.tenant_id = $1 AND ap.id = b.application_id AND ${inServiceSql('ap')}) c GROUP BY id
     )
     SELECT (SELECT array_agg(cve_id) FILTER (WHERE closed) FROM distinct_flaws) AS closed, (SELECT array_agg(cve_id) FILTER (WHERE left_open) FROM distinct_flaws) AS left, (
       SELECT json_agg(l) FROM (
         SELECT k.release, k.source, k.installed_version, k.kernel, k.packages, k.target_version, k.reserved_version, cardinality(k.doubtful_cves) > 0 AS uncertain, k.reasons, s.asset_ids, s.sbom_ids, f.*
           FROM kept k JOIN figures f ON f.id = k.id JOIN standing s ON s.id = k.id) l) AS rows`,
    params,
  );
  const lines = (rows ?? []).map((row): PackageLine => {
    const of = (kind: (typeof KINDS)[number][0]): FlawFigures => ({ total: row[`${kind}_total`], exploited: row[`${kind}_exploited`], severe: row[`${kind}_severe`] });
    const [closed, doubtful, reserved] = [of('cves'), of('doubtful'), of('reserved')];
    return {
      id: row.id,
      package: {
        release: row.release, name: row.source, packages: row.packages, kernel: row.kernel, reasons: row.reasons,
        reserved: reserved.total > 0 ? { ...reserved, version: row.reserved_version } : null,
      },
      installed_version: row.installed_version,
      target_version: row.target_version,
      reason: row.target_version !== null ? null : row.uncertain ? 'to_confirm' : 'reserved',
      asset_ids: row.asset_ids,
      sbom_ids: row.sbom_ids,
      open: { total: closed.total + doubtful.total + reserved.total, exploited: closed.exploited + doubtful.exploited + reserved.exploited, severe: closed.severe + doubtful.severe + reserved.severe },
      closed,
      to_confirm: doubtful.total,
    };
  });
  return { lines, closed: closing ?? [], left: left ?? [] };
}

/** The lines each of these flaws is on under the filters, and what becomes of it there. */
export async function readPackagePlaces(mg: EntityManager, tenantId: string, filters: PackageFilters, cves: string[]): Promise<Array<{ cve_id: string; id: string; outcome: 'closed' | 'to_confirm' | 'left' }>> {
  const params = [...filters.params, cves];
  const kept = keptSql({ ...filters, where: [...filters.where, `tv.cve_id = ANY($${params.length}::text[])`] }, params);
  return withHashJoins(mg,
    `WITH ${kept} SELECT p.cve_id, p.id, CASE p.kind WHEN 'cves' THEN 'closed' WHEN 'doubtful' THEN 'to_confirm' ELSE 'left' END AS outcome FROM ${PAIRS}`,
    params,
  );
}

/** The distinct flaws of the packages under the filters, and on how many lines they are. */
export async function readPackageCves(mg: EntityManager, tenantId: string, filters: PackageFilters): Promise<{ cves: string[]; lines: number }> {
  const params = [...filters.params];
  const [row]: Array<{ cves: string[] | null; lines: number }> = await withHashJoins(mg,
    `WITH ${keptSql(filters, params)}, pairs AS MATERIALIZED (SELECT id, named, unnest(${packageCvesSql('kept')}) AS cve_id FROM kept),
     found AS MATERIALIZED (SELECT p.id, f.cve_id FROM pairs p JOIN flaws f ON f.cve_id = p.cve_id AND (p.named OR f.named))
     SELECT (SELECT array_agg(cve_id) FROM (SELECT DISTINCT cve_id FROM found) d) AS cves, (SELECT count(*)::int FROM (SELECT DISTINCT id FROM found) l) AS lines`,
    params,
  );
  return { cves: row?.cves ?? [], lines: Number(row?.lines ?? 0) };
}

/** The flaws of one line under the filters, by what becomes of them. */
export async function readPackageFlaws(mg: EntityManager, tenantId: string, filters: PackageFilters, id: string): Promise<{ closed: string[]; to_confirm: string[]; reserved: string[] }> {
  const params = [...filters.params];
  const [row] = await mg.query(
    `WITH ${keptSql(filters, params, id)}
     SELECT ${KINDS.map(([kind, column]) => `ARRAY(SELECT f.cve_id FROM flaws f WHERE f.cve_id = ANY(k.${column}) AND (k.named OR f.named)) AS ${kind}`).join(', ')} FROM kept k`,
    params,
  );
  return { closed: row?.cves ?? [], to_confirm: row?.doubtful ?? [], reserved: row?.reserved ?? [] };
}

/**
 * Why the packages of a server or of a container were not examined: what the judgement says of its list (`PackageCheck`),
 * or, for a server without a list, `no_list` when its inventory gives none and `no_inventory` when none was imported.
 */
export type WhyNotExamined = Pick<PackageCheck, 'reason' | 'release'> & { state: PackageCheck['state'] | 'no_list' | 'no_inventory' };
/** A Linux server or a container whose packages were not examined. */
export type ServerNotExamined = { id: string; name: string; reference: string | null };
export type LinuxServerNotExamined = ServerNotExamined & { why: WhyNotExamined };
export type ContainerNotExamined = { id: string; name: string; version: string | null; application: { id: string; name: string; reference: string | null }; why: WhyNotExamined };

/** `check` as `WhyNotExamined`; `without`: the state said when it is null. */
const whySql = (check: string, without: string) => `json_strip_nulls(json_build_object('state', COALESCE(${check}->>'state', ${without}), 'reason', ${check}->>'reason'))::jsonb || jsonb_build_object('release', ${check}->>'release')`;

/**
 * The Linux servers and the containers in service whose packages were not examined, by name, among `on` or all of them.
 * A server is one whose list says so, or one without a list that has a distribution installed (`distributions`: the
 * technologies that are one). `readable`: whose containers are given: none without it, those of the applications of a
 * participant, or all of them.
 */
export async function carriersNotExamined(mg: Pick<EntityManager, 'query'>, tenantId: string, on: PackageCarriers[], readable: { userId: string | null } | null, distributions: string[]): Promise<{ servers: LinuxServerNotExamined[]; containers: ContainerNotExamined[] }> {
  const params: unknown[] = [tenantId, ...on.flatMap(({ servers, containers }) => [servers, containers])];
  const own = !readable ? ' AND false' : readable.userId === null ? '' : (params.push(readable.userId), ` AND ${applicationParticipantCondition('ap', `$${params.length}`)}`);
  const linux = `$${params.push(distributions)}`;
  const among = (column: string, first: number) => on.map((_, at) => ` AND ${column} = ANY($${at * 2 + first}::uuid[])`).join('');
  const [row] = await mg.query(
    `SELECT (SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'reference', a.asset_reference, 'why', ${whySql('said.package_check', `CASE WHEN said.host IS NULL THEN 'no_inventory' ELSE 'no_list' END`)}) ORDER BY lower(a.name), a.id)
               FROM assets a
               LEFT JOIN LATERAL (SELECT h.id AS host, h.package_check FROM asset_external_links h
                                   WHERE h.tenant_id = $1 AND h.asset_id = a.id AND h.external_type = '${INVENTORY_HOST_TYPE}' AND h.observed IS NOT NULL
                                   ORDER BY h.package_check IS NULL, h.package_check->>'state' = 'examined', h.id LIMIT 1) said ON true
              WHERE a.tenant_id = $1 AND ${assetInServiceSql('a')} AND a.is_cluster IS NOT TRUE AND COALESCE(
                (SELECT bool_or(h.package_check->>'state' <> 'examined') FROM asset_external_links h WHERE h.tenant_id = $1 AND h.asset_id = a.id AND h.package_check IS NOT NULL),
                EXISTS (SELECT 1 FROM asset_technologies l WHERE l.tenant_id = $1 AND l.asset_id = a.id AND l.technology_id = ANY(${linux}::uuid[])))${among('a.id', 2)}) AS servers,
            (SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'version', s.version, 'application', json_build_object('id', ap.id, 'name', ap.name, 'reference', ap.sequential_id), 'why', ${whySql('s.package_check', "'not_read'")}) ORDER BY lower(s.name), s.id)
               FROM application_sboms s JOIN applications ap ON ap.tenant_id = s.tenant_id AND ap.id = s.application_id AND ${inServiceSql('ap')}
              WHERE s.tenant_id = $1 AND COALESCE(s.package_check->>'state', '') <> 'examined'${among('s.id', 3)}${own}) AS containers`,
    params,
  );
  return { servers: row?.servers ?? [], containers: row?.containers ?? [] };
}

/** Whether a server or a container in service has a list of Linux packages. */
export async function carriesPackages(mg: EntityManager, tenantId: string): Promise<boolean> {
  const [row]: Array<{ found: boolean }> = await mg.query(
    `SELECT EXISTS (SELECT 1 FROM application_sboms s JOIN applications ap ON ap.tenant_id = s.tenant_id AND ap.id = s.application_id AND ${inServiceSql('ap')} WHERE s.tenant_id = $1)
         OR EXISTS (SELECT 1 FROM asset_external_links h JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id AND ${assetInServiceSql('a')}
                      JOIN inventory_installations i ON i.tenant_id = h.tenant_id AND i.host_id = h.id AND i.missing_since IS NULL
                      JOIN inventory_software w ON w.tenant_id = i.tenant_id AND w.id = i.software_id AND w.package_format IS NOT NULL
                     WHERE h.tenant_id = $1) AS found`,
    [tenantId],
  );
  return row?.found === true;
}

/** A package to update that has a CVE, for the CVE's own panel. */
export type PackageWithCve = {
  id: string; release: string; name: string; installed_version: string; target_version: string | null; reserved_version: string | null;
  /** What an update does of it there. */
  outcome: 'closed' | 'restart' | 'to_confirm' | 'reserved';
  asset_ids: string[];
  sbom_ids: string[];
};

export async function packagesWithCve(mg: EntityManager, tenantId: string, cveId: string): Promise<PackageWithCve[]> {
  return mg.query(
    `SELECT p.id, p.release, p.source AS name, p.installed_version, p.target_version, p.reserved_version,
            CASE WHEN $2 = ANY(p.cves) AND 'restart' = ANY(p.reasons) THEN 'restart' WHEN $2 = ANY(p.cves) THEN 'closed' WHEN $2 = ANY(p.doubtful_cves) THEN 'to_confirm' ELSE 'reserved' END AS outcome, s.asset_ids, b.sbom_ids
       FROM package_updates p
       CROSS JOIN LATERAL (SELECT COALESCE(array_agg(a.id), '{}') AS asset_ids FROM assets a WHERE a.tenant_id = $1 AND a.id = ANY(p.asset_ids) AND ${assetInServiceSql('a')}) s
       CROSS JOIN LATERAL (SELECT COALESCE(array_agg(c.id), '{}') AS sbom_ids FROM application_sboms c JOIN applications ap ON ap.tenant_id = $1 AND ap.id = c.application_id AND ${inServiceSql('ap')}
                            WHERE c.tenant_id = $1 AND c.id = ANY(p.sbom_ids)) b
      WHERE p.tenant_id = $1 AND $2 = ANY(${packageCvesSql('p')}) AND cardinality(s.asset_ids) + cardinality(b.sbom_ids) > 0
      ORDER BY cardinality(s.asset_ids) + cardinality(b.sbom_ids) DESC, p.release, p.source, p.installed_version`,
    [tenantId, cveId],
  );
}
