import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import type { LinkSource } from '../common/link-provenance';
import { deploymentPieces, readDeploymentDesignations } from '../app-instances/deployment-designation';
import { everyKind, kindAnd } from './software-kind';

/** The pieces of a deployment's label a hosted row carries beside its environment (`deploymentPieces`). */
export type ReachDeployment = NonNullable<ReturnType<typeof deploymentPieces>>;

/**
 * What a technology reaches, and what reaches an application or an asset (plan
 * planning/cartographie-technologies.md, "Déductions"). Nothing is stored: every answer is read
 * from the links and the asset graph at the time.
 *
 * The asset graph has two "carries" edges:
 * - `asset_relations` of type `contains`: the container carries what it contains (a host its VMs);
 * - `asset_cluster_members`: a member carries its cluster (the hosts carry the vSphere cluster, the
 *   SQL nodes carry the SQL cluster).
 * A technology installed on an asset (`asset_technologies`) reaches that asset and what it carries,
 * at most `MAX_DEPTH` edges away, never twice on one path (a `contains` cycle A <-> B stops). Every
 * reached asset keeps the asset the technology is installed on (`via`, null on that asset itself)
 * and the version of that link (null when unknown). The applications of a technology are those
 * that run on a reached asset (hosted), plus those that declare it (`application_technologies`).
 * The servers an application runs on are its effective assignments (`effectiveAssignmentsSql`): an
 * instance assigned to a cluster runs on the cluster and on its members in service. The fragment
 * is only called inside the methods, never at load (it imports `assetInServiceSql` from here).
 *
 * Retired assets (`assetInServiceSql`) take no part: their links count for nothing, and no edge
 * leads to or from them, so the traversal stops there.
 *
 * A path through at least one `contains` edge brings the platform underneath (`through_host`: the
 * ESXi of the host a VM runs on), not a technology of the asset itself; the member edges keep the
 * same layer of machine (the Windows of a cluster's members). A technology and version reached by
 * two paths, one of them without `contains`, is not through a host.
 *
 * Over-approximation is assumed and shown: an application on a server carrying SQL Server 2016 and
 * 2019 is listed with both. Each statement is static SQL, carries `tenant_id` on every table and
 * join besides RLS, and works on a batch of ids (`= ANY($n)`), never a query per row.
 */
export const MAX_DEPTH = 3;

/**
 * An asset in service: not retired (`retired` is a locked code of the lifecycle catalog, as in
 * `app-asset-assignments.service.ts`). A retired asset carries nothing, is reached by nothing and
 * cuts the traversal through it.
 */
export function assetInServiceSql(alias: string): string {
  return `${alias}.status IS DISTINCT FROM 'retired'`;
}

/** Joins the asset `alias` = `idExpr` of the tenant `tenant` (`$1` by default), in service. */
const ASSET_IN_SERVICE_JOIN = (alias: string, idExpr: string, tenant = '$1') =>
  `JOIN assets ${alias} ON ${alias}.tenant_id = ${tenant} AND ${alias}.id = ${idExpr} AND ${assetInServiceSql(alias)}`;

/**
 * The "carries" edges of the tenant `tenant` between assets in service: `carrier` carries `carried`,
 * `kind` the link (`contains`: a host and its VM; `member`: a member and its cluster).
 */
const edgesSql = (tenant: string) => `(
  SELECT r.asset_id AS carrier, r.related_asset_id AS carried, 'contains' AS kind
    FROM asset_relations r
    ${ASSET_IN_SERVICE_JOIN('ec', 'r.asset_id', tenant)}
    ${ASSET_IN_SERVICE_JOIN('ed', 'r.related_asset_id', tenant)}
   WHERE r.tenant_id = ${tenant} AND r.relation_type = 'contains'
  UNION ALL
  SELECT m.asset_id, m.cluster_id, 'member'
    FROM asset_cluster_members m
    ${ASSET_IN_SERVICE_JOIN('ec', 'm.asset_id', tenant)}
    ${ASSET_IN_SERVICE_JOIN('ed', 'm.cluster_id', tenant)}
   WHERE m.tenant_id = ${tenant}
)`;
const EDGES = edgesSql('$1');

/**
 * Down the edges from the installed links of the technologies `technology` names (a condition on
 * `at.technology_id`) in the tenant `tenant`: one row per reached asset and path, `through_host`
 * true when the path crosses a `contains` edge.
 */
const reachFromTechnologiesSql = (tenant: string, technology: string) => `
  reach AS (
    SELECT at.technology_id, at.id AS link_id, at.asset_id, at.asset_id AS installed_on, at.technology_version_id, at.installed_version,
           at.source, 0 AS depth, ARRAY[at.asset_id] AS path, false AS through_host
      FROM asset_technologies at
      ${ASSET_IN_SERVICE_JOIN('a0', 'at.asset_id', tenant)}
     WHERE at.tenant_id = ${tenant} AND at.technology_id ${technology}
    UNION ALL
    SELECT r.technology_id, r.link_id, e.carried, r.installed_on, r.technology_version_id, r.installed_version, r.source, r.depth + 1, r.path || e.carried,
           r.through_host OR e.kind = 'contains'
      FROM reach r
      JOIN ${edgesSql(tenant)} e ON e.carrier = r.asset_id
     WHERE r.depth < ${MAX_DEPTH} AND NOT e.carried = ANY(r.path)
  )`;

/** `reachFromTechnologiesSql` over the technologies `$2` of the tenant `$1`. */
export const REACH_FROM_TECHNOLOGIES = reachFromTechnologiesSql('$1', '= ANY($2::uuid[])');

/**
 * The servers of the technologies `technology` names (a condition on `at.technology_id`) in the
 * tenant `tenant` (decision of 2026-10-24, amending Q3 of the clusters pass): the assets in service
 * the technology is installed on (a direct link), clusters excluded. What the graph carries (the VMs
 * of a host, a cluster) does not count. One row per technology, version and server. The list, the
 * record, the versions, the end of support report and the assistant count these; the Servers tab of
 * a technology still lists the clusters and the carried assets.
 */
const serversOfTechnologiesSql = (tenant: string, technology: string) => `
  servers_of AS (
    SELECT DISTINCT at.technology_id, at.technology_version_id, at.installed_version, at.asset_id
      FROM asset_technologies at
      JOIN assets sa ON sa.tenant_id = ${tenant} AND sa.id = at.asset_id AND ${assetInServiceSql('sa')} AND sa.is_cluster IS NOT TRUE
     WHERE at.tenant_id = ${tenant} AND at.technology_id ${technology}
  )`;
const SERVERS_OF_TECHNOLOGIES = serversOfTechnologiesSql('$1', '= ANY($2::uuid[])');

/**
 * The servers (`serversOfTechnologiesSql`) of the technologies of the tenant `tenant` that
 * `technology` names (a condition on `at.technology_id`, every technology by default), as a
 * derived table to join on `technology_id`, one row per technology that has a server: `servers`,
 * and `version_servers`, the servers of each version (version id to count, a version with no
 * server absent). One statement: the assistant's list, its sort, its filters and its aggregates
 * join it.
 */
export function technologyServerFiguresSql(tenant: string, technology = 'IS NOT NULL'): string {
  return `(WITH ${serversOfTechnologiesSql(tenant, technology)},
           per_technology AS (
             SELECT technology_id, count(DISTINCT asset_id)::int AS servers FROM servers_of GROUP BY technology_id
           ),
           per_version AS (
             SELECT technology_id, technology_version_id, count(DISTINCT asset_id)::int AS servers
               FROM servers_of WHERE technology_version_id IS NOT NULL
              GROUP BY technology_id, technology_version_id
           ),
           version_servers AS (
             SELECT technology_id, jsonb_object_agg(technology_version_id, servers) AS version_servers
               FROM per_version GROUP BY technology_id
           )
           SELECT pt.technology_id, pt.servers, COALESCE(vs.version_servers, '{}'::jsonb) AS version_servers
             FROM per_technology pt
             LEFT JOIN version_servers vs ON vs.technology_id = pt.technology_id)`;
}

/**
 * Up the edges from the assets `$2`: one row per asset, carrier and path (the asset itself at depth
 * 0), `through_host` true when the path crosses a `contains` edge.
 */
const CARRIERS_OF_ASSETS = `
  up AS (
    SELECT a.id AS asset_id, a.id AS carrier_id, 0 AS depth, ARRAY[a.id] AS path, false AS through_host
      FROM assets a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) AND ${assetInServiceSql('a')}
    UNION ALL
    SELECT u.asset_id, e.carrier, u.depth + 1, u.path || e.carrier, u.through_host OR e.kind = 'contains'
      FROM up u
      JOIN ${EDGES} e ON e.carried = u.carrier_id
     WHERE u.depth < ${MAX_DEPTH} AND NOT e.carrier = ANY(u.path)
  )`;

/** An asset that carries the technology: directly (`via` null, with its link) or through `via`. */
export type ReachedAsset = {
  technology_id: string;
  asset_id: string;
  /** The asset the technology is installed on, when not this one. */
  via_asset_id: string | null;
  technology_version_id: string | null;
  /** The exact number of the link it is installed by. */
  installed_version: string | null;
  /** The link row, for a direct link only (removable, editable). */
  link_id: string | null;
  source: LinkSource;
  depth: number;
  /** Carried through at least one `contains` edge on every path (the platform underneath); false when installed. */
  through_host: boolean;
};

/** An application of the technology, hosted on a reached asset or declaring it. */
export type ReachedApplication = {
  technology_id: string;
  application_id: string;
  kind: 'hosted' | 'declared';
  /** Hosted: the instance's environment and the server it is assigned to. */
  environment: string | null;
  /** Hosted: the deployment, and the pieces of its label (an environment may hold several). Null when declared. */
  app_instance_id: string | null;
  deployment: ReachDeployment | null;
  asset_id: string | null;
  /** Hosted: the asset the technology is installed on, when not the server itself. */
  via_asset_id: string | null;
  technology_version_id: string | null;
  /** The exact number of the declaration, or of the link it is installed by. */
  installed_version: string | null;
  /** Declared: the link row. */
  link_id: string | null;
  source: LinkSource;
};

/** A technology of an application or an asset, with the path that brings it. */
export type ReachingTechnology = {
  /** The application or asset asked for. */
  subject_id: string;
  technology_id: string;
  kind: 'installed' | 'carried' | 'hosted' | 'declared';
  technology_version_id: string | null;
  /** The exact number of the link; carried by several assets, each of their numbers once. */
  installed_version: string | null;
  /** Hosted: the environment of the instance. */
  environment: string | null;
  /** Hosted: the deployment, and the pieces of its label (an environment may hold several). Null otherwise. */
  app_instance_id: string | null;
  deployment: ReachDeployment | null;
  /** Hosted (applications): the server the instance is assigned to. */
  asset_id: string | null;
  /** Carried or hosted through a carrier: the asset the technology is installed on (the first of `via_asset_ids`). */
  via_asset_id: string | null;
  /**
   * Carried to an asset: every asset that carries this technology and version to it (a host, the
   * members of a cluster), by name. Null otherwise.
   */
  via_asset_ids?: string[] | null;
  /** Carried to an asset: the exact number of each of its carriers' links, in the order of `via_asset_ids`. Null otherwise. */
  via_installed_versions?: Array<string | null> | null;
  link_id: string | null;
  source: LinkSource;
  /** True when this installed link is the server's operating system. */
  is_operating_system?: boolean;
  /**
   * Carried to an asset: true when every path that brings this technology and version crosses a
   * `contains` edge (the platform underneath: the hypervisor of the host). False otherwise.
   */
  through_host?: boolean;
};

export type TechnologyCounts = {
  technology_id: string;
  /** Assets in service it is installed on, clusters excluded (`serversOfTechnologiesSql`). */
  servers: number;
  applications: number;
  versions_in_use: number;
  /**
   * The earliest end of support still to come among the versions in use, YYYY-MM-DD: a standard
   * end, or an extended end once the standard ones have passed (`next_support_end_kind` says which).
   */
  next_support_end: string | null;
  /** Which end `next_support_end` is; standard when both come on the same day. Null without a date. */
  next_support_end_kind: 'standard' | 'extended' | null;
  /** Versions in use whose standard support has ended. */
  ended_versions: number;
  /** Versions in use without any support left, the extended one included, by the day it ended. */
  out_of_support: Array<{ version: string; ended_on: string }>;
};

/**
 * The one rule of the deductions on applications (decision of the lead, 2026-10-16): an application
 * counts while it is in service, and a hosting while its instance is in service too. Disabled
 * applications and instances (`status`, or `disabled_at` passed) are left out, hosted and declared.
 */
export function inServiceSql(application: string, instance?: string): string {
  const active = (alias: string) => `${alias}.status = 'enabled' AND (${alias}.disabled_at IS NULL OR ${alias}.disabled_at > now())`;
  return instance ? `(${active(application)} AND ${active(instance)})` : `(${active(application)})`;
}

/**
 * The software `software` of a server speaks for the application `application` that runs there: a
 * technology does, and what the application itself is (`application_technologies` names it). A utility of
 * the server does not, nor the software another application of the same server is. One rule for the
 * reach, the counters and the lists; what is no row of `technologies` (a package) is left as it is.
 */
export function hostedForApplicationSql(tenant: string, software: string, application: string): string {
  return `NOT EXISTS (SELECT 1 FROM technologies hk
                        WHERE hk.tenant_id = ${tenant} AND hk.id = ${software}${kindAnd('hk', ['utility', 'application'])}
                          AND NOT (hk.kind = 'application' AND EXISTS (SELECT 1 FROM application_technologies hd
                                    WHERE hd.tenant_id = ${tenant} AND hd.application_id = ${application} AND hd.technology_id = ${software})))`;
}

/** A hosting: the instance `i` and its application, both in service. */
const HOSTING_IN_SERVICE = `JOIN applications ap ON ap.tenant_id = $1 AND ap.id = i.application_id AND ${inServiceSql('ap', 'i')}`;
/** A declaration `d` whose application is in service. */
const DECLARED_IN_SERVICE = `EXISTS (SELECT 1 FROM applications ap WHERE ap.tenant_id = $1 AND ap.id = d.application_id AND ${inServiceSql('ap')})`;

const DAY = (expr: string) => `to_char(${expr}, 'YYYY-MM-DD')`;

/**
 * Distinct reached assets, keeping for each one a path without `contains` when there is one, then
 * the shortest (direct links first).
 */
const REACHED_ASSETS_SELECT = `
  SELECT DISTINCT ON (r.technology_id, r.asset_id, r.technology_version_id, r.installed_on)
         r.technology_id, r.asset_id,
         CASE WHEN r.depth = 0 THEN NULL ELSE r.installed_on END AS via_asset_id,
         r.technology_version_id, r.installed_version,
         CASE WHEN r.depth = 0 THEN r.link_id ELSE NULL END AS link_id,
         r.source, r.depth, r.through_host
    FROM reach r
   ORDER BY r.technology_id, r.asset_id, r.technology_version_id, r.installed_on, r.through_host, r.depth`;

/**
 * Runs a deduction with JIT compilation off for this statement. The planner cannot estimate a
 * recursive CTE: it expects millions of rows where there are thousands, the cost passes
 * `jit_above_cost`, and compiling the plan then takes about 300 ms for a query that runs in 50
 * (measured on a tenant of 16 000 assets). The setting is transaction-local and restored as found.
 */
export async function withoutJit<T>(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<T[]> {
  const [{ jit }]: Array<{ jit: string }> = await mg.query(`SELECT current_setting('jit') AS jit`);
  if (jit === 'off') return mg.query(sql, params);
  await mg.query(`SELECT set_config('jit', 'off', true)`);
  try {
    return await mg.query(sql, params);
  } finally {
    // After a failed statement the transaction refuses this; its rollback restores the setting.
    await mg.query(`SELECT set_config('jit', $1, true)`, [jit]).catch(() => undefined);
  }
}

/** The rows with the pieces of their deployment's label (`deployment`, null without a deployment), read in one statement. */
async function withDeployments<T extends { app_instance_id: string | null }>(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  rows: T[],
): Promise<Array<T & { deployment: ReachDeployment | null }>> {
  const designations = await readDeploymentDesignations(mg, tenantId, rows.map((row) => row.app_instance_id));
  return rows.map((row) => ({
    ...row,
    deployment: row.app_instance_id ? deploymentPieces(designations.get(row.app_instance_id.toLowerCase())) : null,
  }));
}

@Injectable()
export class TechnologyReachService {
  /** The assets that carry each technology of `technologyIds`, directly or through the graph. */
  async assetsOfTechnologies(mg: EntityManager, tenantId: string, technologyIds: string[]): Promise<ReachedAsset[]> {
    if (technologyIds.length === 0) return [];
    const rows: ReachedAsset[] = await withoutJit(mg, 
      `WITH RECURSIVE ${REACH_FROM_TECHNOLOGIES}
       ${REACHED_ASSETS_SELECT}`,
      [tenantId, technologyIds],
    );
    return rows.map((row) => ({ ...row, depth: Number(row.depth) }));
  }

  /**
   * What each asset of `assetIds` carries down the graph (the VMs a host contains, the cluster a
   * member carries and what that cluster contains), at most `MAX_DEPTH` edges away, the asset itself
   * excluded. Retired assets carry nothing and are not carried.
   */
  async assetsCarriedBy(mg: EntityManager, tenantId: string, assetIds: string[]): Promise<Array<{ asset_id: string; carried_id: string; depth: number }>> {
    if (assetIds.length === 0) return [];
    const rows: Array<{ asset_id: string; carried_id: string; depth: number }> = await withoutJit(mg,
      `WITH RECURSIVE down AS (
         SELECT a.id AS asset_id, a.id AS carried_id, 0 AS depth, ARRAY[a.id] AS path
           FROM assets a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) AND ${assetInServiceSql('a')}
         UNION ALL
         SELECT d.asset_id, e.carried, d.depth + 1, d.path || e.carried
           FROM down d
           JOIN ${EDGES} e ON e.carrier = d.carried_id
          WHERE d.depth < ${MAX_DEPTH} AND NOT e.carried = ANY(d.path)
       )
       SELECT DISTINCT ON (asset_id, carried_id) asset_id, carried_id, depth
         FROM down WHERE depth > 0
        ORDER BY asset_id, carried_id, depth`,
      [tenantId, Array.from(new Set(assetIds))],
    );
    return rows.map((row) => ({ ...row, depth: Number(row.depth) }));
  }

  /**
   * The applications of each technology of `technologyIds`: hosted (an instance running on a
   * reached asset, effective assignments, per environment, server and version) and declared.
   *
   * An instance starts from its effective servers: a path that passes through another of them
   * (the node of a cluster the instance runs on, carrying its technologies to the cluster) brings
   * nothing that server's own row does not, and is left out. A reached asset keeps a row while one
   * path to it passes through none; its provenance is that path's.
   */
  async applicationsOfTechnologies(mg: EntityManager, tenantId: string, technologyIds: string[]): Promise<ReachedApplication[]> {
    if (technologyIds.length === 0) return [];
    const rows = await withoutJit<Omit<ReachedApplication, 'deployment'>>(mg,
      `WITH RECURSIVE ${REACH_FROM_TECHNOLOGIES},
       -- One row per instance and server, whatever the roles.
       eff AS MATERIALIZED (SELECT DISTINCT a.app_instance_id, a.asset_id FROM (${effectiveAssignmentsSql({ tenant: '$1' })}) a),
       -- The paths that pass through a server of an instance before their end, by instance: looked up
       -- by hash below. One row per path and instance, so it grows with the assignments, never with
       -- the square of an instance's servers.
       blocked AS MATERIALIZED (
         SELECT DISTINCT p.path, y.app_instance_id
           FROM (SELECT DISTINCT path, depth FROM reach WHERE depth > 0) p
          CROSS JOIN LATERAL unnest(p.path[1:p.depth]) AS passed(asset_id)
           JOIN eff y ON y.asset_id = passed.asset_id)
       SELECT h.technology_id, h.application_id, 'hosted' AS kind, h.environment, h.app_instance_id, h.asset_id, h.via_asset_id,
              h.technology_version_id, h.installed_version, NULL::uuid AS link_id, h.source
         FROM (
           SELECT DISTINCT ON (r.technology_id, x.app_instance_id, r.asset_id, r.technology_version_id, r.installed_on)
                  r.technology_id, i.application_id, i.environment, x.app_instance_id, r.asset_id,
                  CASE WHEN r.depth = 0 THEN NULL ELSE r.installed_on END AS via_asset_id,
                  r.technology_version_id, r.installed_version, r.source
             FROM reach r
             JOIN eff x ON x.asset_id = r.asset_id
             JOIN app_instances i ON i.tenant_id = $1 AND i.id = x.app_instance_id
             ${HOSTING_IN_SERVICE}
            WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.app_instance_id = x.app_instance_id AND b.path = r.path)
              AND ${hostedForApplicationSql('$1', 'r.technology_id', 'i.application_id')}
            ORDER BY r.technology_id, x.app_instance_id, r.asset_id, r.technology_version_id, r.installed_on, r.through_host, r.depth
         ) h
       UNION ALL
       SELECT d.technology_id, d.application_id, 'declared', NULL, NULL, NULL, NULL, d.technology_version_id, d.installed_version, d.id, d.source
         FROM application_technologies d
        WHERE d.tenant_id = $1 AND d.technology_id = ANY($2::uuid[]) AND ${DECLARED_IN_SERVICE}`,
      [tenantId, technologyIds],
    );
    return withDeployments(mg, tenantId, rows);
  }

  /**
   * The technologies of each asset of `assetIds`: installed on it (one row per link), or carried to
   * it by the graph, one row per technology and version with every asset that carries it
   * (`via_asset_ids`, by name; `via_asset_id` the first, `link_id` and `source` its link's): a
   * cluster gets one row for a version its members carry, whatever their number (K2-1).
   */
  async technologiesOfAssets(mg: EntityManager, tenantId: string, assetIds: string[]): Promise<ReachingTechnology[]> {
    if (assetIds.length === 0) return [];
    const rows = await withoutJit<Omit<ReachingTechnology, 'deployment'>>(mg, 
      `WITH RECURSIVE ${CARRIERS_OF_ASSETS},
       found AS (
         SELECT DISTINCT ON (u.asset_id, at.id) u.asset_id, u.carrier_id, u.depth, u.through_host, at.id AS link_id, at.technology_id,
                at.technology_version_id, at.installed_version, at.source, at.is_operating_system
           FROM up u
           JOIN asset_technologies at ON at.tenant_id = $1 AND at.asset_id = u.carrier_id
          ORDER BY u.asset_id, at.id, u.through_host, u.depth
       )
       SELECT f.asset_id AS subject_id, f.technology_id, 'installed' AS kind, f.technology_version_id, f.installed_version,
              NULL::text AS environment, NULL::uuid AS app_instance_id, NULL::uuid AS asset_id, NULL::uuid AS via_asset_id, NULL::uuid[] AS via_asset_ids,
              NULL::text[] AS via_installed_versions, f.link_id, f.source, f.is_operating_system, false AS through_host
         FROM found f
        WHERE f.depth = 0
       UNION ALL
       SELECT c.asset_id, c.technology_id, 'carried', c.technology_version_id, c.installed_version, NULL, NULL, NULL,
              c.via_asset_ids[1], c.via_asset_ids, c.via_installed_versions, c.link_ids[1], c.sources[1], false, c.through_host
         FROM (
           -- One line per technology and version: through a host only when every carrier is.
           SELECT f.asset_id, f.technology_id, f.technology_version_id,
                  array_agg(f.carrier_id ORDER BY lower(ca.name), ca.id) AS via_asset_ids,
                  array_agg(f.installed_version ORDER BY lower(ca.name), ca.id) AS via_installed_versions,
                  array_agg(f.link_id ORDER BY lower(ca.name), ca.id) AS link_ids,
                  array_agg(f.source ORDER BY lower(ca.name), ca.id) AS sources,
                  string_agg(DISTINCT f.installed_version, ', ' ORDER BY f.installed_version) AS installed_version,
                  bool_and(f.through_host) AS through_host
             FROM found f
             JOIN assets ca ON ca.tenant_id = $1 AND ca.id = f.carrier_id
            WHERE f.depth > 0
            GROUP BY f.asset_id, f.technology_id, f.technology_version_id
         ) c`,
      [tenantId, assetIds],
    );
    return rows.map((row) => ({ ...row, deployment: null }));
  }

  /**
   * The technologies of each application of `applicationIds`: declared, and hosted (installed on
   * or carried to a server an instance runs on, effective assignments, per deployment and server).
   * As in `applicationsOfTechnologies`, a path from a server up to the asset a technology is
   * installed on that passes through another server of the same deployment (a cluster the
   * deployment runs on, carried by its nodes) is left out: that server's own row brings it. Two
   * deployments of one environment (one per set of companies) are two deployments: a server of one
   * never hides a path of the other.
   */
  async technologiesOfApplications(mg: EntityManager, tenantId: string, applicationIds: string[]): Promise<ReachingTechnology[]> {
    if (applicationIds.length === 0) return [];
    const rows = await withoutJit<Omit<ReachingTechnology, 'deployment'>>(mg,
      `WITH RECURSIVE servers AS (
         SELECT DISTINCT i.application_id, i.id AS app_instance_id, i.environment, x.asset_id
           FROM app_instances i
           JOIN (${effectiveAssignmentsSql({ tenant: '$1', applications: '$2' })}) x ON x.tenant_id = $1 AND x.app_instance_id = i.id
           ${ASSET_IN_SERVICE_JOIN('sa', 'x.asset_id')}
           ${HOSTING_IN_SERVICE}
          WHERE i.tenant_id = $1 AND i.application_id = ANY($2::uuid[])
       ),
       up AS (
         SELECT s.asset_id, s.asset_id AS carrier_id, 0 AS depth, ARRAY[s.asset_id] AS path
           FROM (SELECT DISTINCT asset_id FROM servers) s
         UNION ALL
         SELECT u.asset_id, e.carrier, u.depth + 1, u.path || e.carrier
           FROM up u
           JOIN ${EDGES} e ON e.carried = u.carrier_id
          WHERE u.depth < ${MAX_DEPTH} AND NOT e.carrier = ANY(u.path)
       ),
       hosted AS (
         SELECT DISTINCT ON (s.app_instance_id, s.asset_id, at.id)
                s.application_id, s.app_instance_id, s.environment, s.asset_id, u.carrier_id, u.depth, at.technology_id,
                at.technology_version_id, at.installed_version, at.source
           FROM servers s
           JOIN up u ON u.asset_id = s.asset_id
           JOIN asset_technologies at ON at.tenant_id = $1 AND at.asset_id = u.carrier_id
          WHERE (u.depth = 0
             OR NOT EXISTS (SELECT 1 FROM servers s2
                             WHERE s2.app_instance_id = s.app_instance_id
                               AND s2.asset_id = ANY(u.path) AND s2.asset_id <> s.asset_id))
            AND ${hostedForApplicationSql('$1', 'at.technology_id', 's.application_id')}
          ORDER BY s.app_instance_id, s.asset_id, at.id, u.depth
       )
       SELECT c.application_id AS subject_id, c.technology_id, 'hosted' AS kind, c.technology_version_id, c.installed_version,
              c.environment, c.app_instance_id, c.asset_id,
              CASE WHEN c.depth = 0 THEN NULL ELSE c.carrier_id END AS via_asset_id,
              NULL::uuid AS link_id, c.source
         FROM hosted c
       UNION ALL
       SELECT d.application_id, d.technology_id, 'declared', d.technology_version_id, d.installed_version, NULL, NULL, NULL, NULL, d.id, d.source
         FROM application_technologies d
        WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[]) AND ${DECLARED_IN_SERVICE}`,
      [tenantId, applicationIds],
    );
    return withDeployments(mg, tenantId, rows);
  }

  /**
   * The servers of each technology of `technologyIds` (`serversOfTechnologiesSql`): one row per
   * technology, version and server in service it is installed on, clusters excluded.
   */
  async serversOfTechnologies(mg: EntityManager, tenantId: string, technologyIds: string[]): Promise<Array<{ technology_id: string; technology_version_id: string | null; installed_version: string | null; asset_id: string }>> {
    if (technologyIds.length === 0) return [];
    return mg.query(
      `WITH ${SERVERS_OF_TECHNOLOGIES}
       SELECT technology_id, technology_version_id, installed_version, asset_id FROM servers_of`,
      [tenantId, technologyIds],
    );
  }

  /**
   * The counters of the technology list for a page of ids, in one statement: servers (`serversOfTechnologiesSql`),
   * applications (hosted or declared), versions in use (on an asset or declared), the next end of
   * support among them (standard or extended, the nearest still to come) and how many have passed
   * their standard end.
   */
  async countsOfTechnologies(mg: EntityManager, tenantId: string, technologyIds: string[]): Promise<Map<string, TechnologyCounts>> {
    const out = new Map<string, TechnologyCounts>();
    if (technologyIds.length === 0) return out;
    const rows: Array<Record<string, any>> = await withoutJit(mg, 
      `WITH RECURSIVE ${REACH_FROM_TECHNOLOGIES},
       ${SERVERS_OF_TECHNOLOGIES},
       servers AS (
         SELECT s.technology_id, count(DISTINCT s.asset_id)::int AS servers FROM servers_of s GROUP BY s.technology_id
       ),
       apps AS (
         SELECT h.technology_id, count(DISTINCT h.application_id)::int AS applications
           FROM (
             SELECT r.technology_id, i.application_id
               FROM reach r
               JOIN (${effectiveAssignmentsSql({ tenant: '$1' })}) x ON x.tenant_id = $1 AND x.asset_id = r.asset_id
               JOIN app_instances i ON i.tenant_id = $1 AND i.id = x.app_instance_id
               ${HOSTING_IN_SERVICE}
              WHERE ${hostedForApplicationSql('$1', 'r.technology_id', 'i.application_id')}
             UNION ALL
             SELECT d.technology_id, d.application_id FROM application_technologies d
              WHERE d.tenant_id = $1 AND d.technology_id = ANY($2::uuid[]) AND ${DECLARED_IN_SERVICE}
           ) h
          GROUP BY h.technology_id
       ),
       used AS (
         SELECT at.technology_id, at.technology_version_id FROM asset_technologies at
           ${ASSET_IN_SERVICE_JOIN('ua', 'at.asset_id')}
          WHERE at.tenant_id = $1 AND at.technology_id = ANY($2::uuid[]) AND at.technology_version_id IS NOT NULL
         UNION
         SELECT d.technology_id, d.technology_version_id FROM application_technologies d
          WHERE d.tenant_id = $1 AND d.technology_id = ANY($2::uuid[]) AND d.technology_version_id IS NOT NULL AND ${DECLARED_IN_SERVICE}
       ),
       versions AS (
         SELECT u.technology_id,
                count(*)::int AS versions_in_use,
                min(v.standard_support_end) FILTER (WHERE v.standard_support_end >= CURRENT_DATE) AS next_standard_end,
                min(v.extended_support_end) FILTER (WHERE v.extended_support_end >= CURRENT_DATE) AS next_extended_end,
                count(*) FILTER (WHERE v.standard_support_end < CURRENT_DATE)::int AS ended,
                json_agg(json_build_object('version', v.label, 'ended_on', ${DAY('GREATEST(v.standard_support_end, v.extended_support_end)')})
                         ORDER BY GREATEST(v.standard_support_end, v.extended_support_end), v.label)
                  FILTER (WHERE GREATEST(v.standard_support_end, v.extended_support_end) < CURRENT_DATE) AS out_of_support
           FROM used u
           JOIN technology_versions v ON v.tenant_id = $1 AND v.technology_id = u.technology_id AND v.id = u.technology_version_id
          GROUP BY u.technology_id
       )
       SELECT t.id AS technology_id,
              COALESCE(s.servers, 0) AS servers,
              COALESCE(a.applications, 0) AS applications,
              COALESCE(v.versions_in_use, 0) AS versions_in_use,
              ${DAY('LEAST(v.next_standard_end, v.next_extended_end)')} AS next_support_end,
              (CASE WHEN v.next_standard_end IS NOT NULL AND (v.next_extended_end IS NULL OR v.next_standard_end <= v.next_extended_end) THEN 'standard'
                    WHEN v.next_extended_end IS NOT NULL THEN 'extended' END) AS next_support_end_kind,
              COALESCE(v.ended, 0) AS ended_versions,
              COALESCE(v.out_of_support, '[]') AS out_of_support
         FROM technologies t
         LEFT JOIN servers s ON s.technology_id = t.id
         LEFT JOIN apps a ON a.technology_id = t.id
         LEFT JOIN versions v ON v.technology_id = t.id
        WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[])${everyKind('the counters of the rows the caller read')}`,
      [tenantId, technologyIds],
    );
    for (const row of rows) {
      out.set(row.technology_id, {
        technology_id: row.technology_id,
        servers: Number(row.servers) || 0,
        applications: Number(row.applications) || 0,
        versions_in_use: Number(row.versions_in_use) || 0,
        next_support_end: row.next_support_end ?? null,
        next_support_end_kind: row.next_support_end_kind ?? null,
        ended_versions: Number(row.ended_versions) || 0,
        out_of_support: row.out_of_support ?? [],
      });
    }
    return out;
  }
}
