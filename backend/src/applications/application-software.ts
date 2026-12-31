import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import type { AuditEntry, AuditService, AuditSourceOptions } from '../audit/audit.service';
import { forgetLinks } from '../inventory/inventory-memory';
import { versionSupportSql } from '../technologies/reports/version-support';
import { kindAnd } from '../technologies/software-kind';
import type { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { assetInServiceSql } from '../technologies/technology-reach.service';
import { TECHNOLOGY_COLUMNS, type TechnologyRow } from '../technologies/technology-rows';
import { versionOrderSql } from '../technologies/version-order';

/**
 * The software an application is: a row of `technologies` of kind `application`, that one line of
 * `application_technologies` names. An application has one at most (its writers hold the row of the
 * application), several applications may be the same software, and a software no application is any
 * more goes, with its versions and its links. It is on the servers where one of them is deployed, and on
 * no other (`leaveServers`).
 */

/** What a write of this module needs to be audited, and the vulnerabilities matched again. */
export type SoftwareWrite = { audit: Pick<AuditService, 'log' | 'logMany'>; userId: string | null; cpeEvents?: TechnologyCpeEvents; source?: AuditSourceOptions };

/**
 * The servers in service of the deployments in service of an application. Its own status is left out:
 * an application one stops does not change version. `tenant`, `application`: a placeholder or a column.
 */
export function applicationSoftwareServersSql(tenant: string, application: string): string {
  return softwareServersSql(tenant, `ARRAY[${application}]`);
}

/** The same, for several applications: `applications` is an array. */
export function softwareServersSql(tenant: string, applications: string): string {
  return `SELECT DISTINCT sw_x.asset_id
            FROM (${effectiveAssignmentsSql({ tenant, applications })}) sw_x
            JOIN app_instances sw_i ON sw_i.tenant_id = ${tenant} AND sw_i.id = sw_x.app_instance_id
             AND sw_i.status = 'enabled' AND (sw_i.disabled_at IS NULL OR sw_i.disabled_at > now())
            JOIN assets sw_s ON sw_s.tenant_id = ${tenant} AND sw_s.id = sw_x.asset_id AND ${assetInServiceSql('sw_s')}`;
}

/** The versions of the software the application `a` is: on its servers, and the one its own link says. */
function softwareVersionsSql(a: string): string {
  const software = `SELECT sw_l.technology_id FROM application_technologies sw_l
     JOIN technologies sw_t ON sw_t.tenant_id = sw_l.tenant_id AND sw_t.id = sw_l.technology_id${kindAnd('sw_t', ['application'])}
    WHERE sw_l.tenant_id = ${a}.tenant_id AND sw_l.application_id = ${a}.id`;
  return `(SELECT sw_a.technology_version_id, sw_a.installed_version FROM asset_technologies sw_a
            WHERE sw_a.tenant_id = ${a}.tenant_id AND sw_a.technology_id IN (${software})
              AND sw_a.asset_id IN (${applicationSoftwareServersSql(`${a}.tenant_id`, `${a}.id`)})
           UNION ALL
           SELECT sw_d.technology_version_id, sw_d.installed_version FROM application_technologies sw_d
            WHERE sw_d.tenant_id = ${a}.tenant_id AND sw_d.application_id = ${a}.id AND sw_d.technology_id IN (${software}))`;
}

/** Few applications have a tracked software: the others answer from their own row. */
const trackedSql = (a: string) => `EXISTS (SELECT 1 FROM application_technologies sw_e
     JOIN technologies sw_k ON sw_k.tenant_id = sw_e.tenant_id AND sw_k.id = sw_e.technology_id${kindAnd('sw_k', ['application'])}
    WHERE sw_e.tenant_id = ${a}.tenant_id AND sw_e.application_id = ${a}.id)`;

/** The version an application shows, on its row `a`: those of its tracked software, newest first, else the one typed. */
export function applicationVersionSql(a: string): string {
  return `(CASE WHEN ${trackedSql(a)} THEN COALESCE((
      SELECT string_agg(sw_n.label, ', ' ORDER BY ${versionOrderSql('sw_n.label')}) FROM (
        SELECT DISTINCT COALESCE(sw_u.installed_version, sw_v.label) AS label FROM ${softwareVersionsSql(a)} sw_u
          LEFT JOIN technology_versions sw_v ON sw_v.tenant_id = ${a}.tenant_id AND sw_v.id = sw_u.technology_version_id) sw_n
       WHERE sw_n.label IS NOT NULL), ${a}.version) ELSE ${a}.version END)`;
}

/** The end of support an application shows, on its row `a`: the date typed, else the earliest of the versions of its tracked software. */
export function applicationEndOfSupportSql(a: string): string {
  return `(CASE WHEN ${a}.end_of_support_date IS NULL AND ${trackedSql(a)} THEN (
      SELECT min(${versionSupportSql('sw_v').date}) FROM ${softwareVersionsSql(a)} sw_u
        JOIN technology_versions sw_v ON sw_v.tenant_id = ${a}.tenant_id AND sw_v.id = sw_u.technology_version_id) ELSE ${a}.end_of_support_date END)`;
}

/** What the application `a` says of its software: `tracked`, `in_house` (nothing is published under its name), or `none`. */
export function applicationSoftwareStateSql(a: string): string {
  return `(CASE WHEN ${trackedSql(a)} THEN 'tracked' WHEN ${a}.in_house THEN 'in_house' ELSE 'none' END)`;
}

/** The name of the software the application `a` follows, null without one. */
export function applicationSoftwareNameSql(a: string): string {
  return `(SELECT sw_t.name FROM application_technologies sw_l
     JOIN technologies sw_t ON sw_t.tenant_id = sw_l.tenant_id AND sw_t.id = sw_l.technology_id${kindAnd('sw_t', ['application'])}
    WHERE sw_l.tenant_id = ${a}.tenant_id AND sw_l.application_id = ${a}.id ORDER BY sw_l.created_at, sw_l.id LIMIT 1)`;
}

/** The software of these applications, by id: its state, and its name when they follow one. */
export async function applicationSoftwareNames(mg: Pick<EntityManager, 'query'>, tenantId: string, ids: readonly string[]): Promise<Map<string, { state: string; name: string | null }>> {
  if (ids.length === 0) return new Map();
  const rows: Array<{ id: string; state: string; name: string | null }> = await mg.query(
    `SELECT a.id, ${applicationSoftwareStateSql('a')} AS state, ${applicationSoftwareNameSql('a')} AS name
       FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  return new Map(rows.map(({ id, ...software }) => [id, software]));
}

export type ShownVersion = { version: string | null; end_of_support_date: string | null };

/** What these applications show as their version and end of support, by id. */
export async function shownVersions(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<Map<string, ShownVersion>> {
  if (ids.length === 0) return new Map();
  const rows: Array<ShownVersion & { id: string }> = await mg.query(
    `SELECT a.id, ${applicationVersionSql('a')} AS version, to_char(${applicationEndOfSupportSql('a')}, 'YYYY-MM-DD') AS end_of_support_date
       FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  return new Map(rows.map(({ id, ...shown }) => [id, shown]));
}

export type TrackedSoftware = TechnologyRow & { link_id: string };

/** The software the application is, with the line that says so; null when it follows none. */
export async function trackedSoftware(mg: EntityManager, tenantId: string, applicationId: string): Promise<TrackedSoftware | null> {
  const [row]: TrackedSoftware[] = await mg.query(
    `SELECT ${TECHNOLOGY_COLUMNS}, l.id AS link_id FROM application_technologies l
       JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
      WHERE l.tenant_id = $1 AND l.application_id = $2 ORDER BY l.created_at, l.id LIMIT 1`,
    [tenantId, applicationId],
  );
  return row ?? null;
}

/** Removes, of these software, those no application is any more, with their versions, their links and what was decided on them. */
export async function dropUnusedSoftware(mg: EntityManager, tenantId: string, ids: readonly string[], write: SoftwareWrite): Promise<void> {
  if (ids.length === 0) return;
  // Held first, then read: an application that takes one at the same time holds it too.
  await mg.query(`SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, ['application'])} AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, ids]);
  const gone: TechnologyRow[] = await mg.query(
    `WITH d AS (DELETE FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', ['application'])} AND t.id = ANY($2::uuid[])
        AND NOT EXISTS (SELECT 1 FROM application_technologies l WHERE l.tenant_id = $1 AND l.technology_id = t.id) RETURNING ${TECHNOLOGY_COLUMNS})
     SELECT * FROM d ORDER BY id`,
    [tenantId, ids],
  );
  for (const row of gone) {
    await write.audit.log({ table: 'technologies', recordId: row.id, action: 'delete', before: row, after: null, userId: write.userId, ...write.source }, { manager: mg });
  }
}

/** The servers an application is deployed on, those of its clusters included, whatever the state of its deployments. */
export async function deployedServers(mg: EntityManager, tenantId: string, applicationId: string): Promise<string[]> {
  const rows: Array<{ asset_id: string }> = await mg.query(
    `SELECT DISTINCT asset_id FROM (${effectiveAssignmentsSql({ tenant: '$1', applications: 'ARRAY[$2::uuid]' })}) e`, [tenantId, applicationId],
  );
  return rows.map(({ asset_id }) => asset_id);
}

/**
 * The deployments of these servers changed (a cluster: of its members too). What an application declares without a number
 * counts only while none of its servers says it (`saidByOwnServersSql`): the software these servers have, and that an
 * application declares so, is matched again. `leaveServers` calls it; the paths that add a deployment, or stop one, do too.
 */
export async function matchDeclaredAgain(mg: EntityManager, tenantId: string, assetIds: readonly string[], cpeEvents?: TechnologyCpeEvents): Promise<void> {
  if (!cpeEvents || assetIds.length === 0) return;
  const rows: Array<{ technology_id: string }> = await mg.query(
    `SELECT DISTINCT l.technology_id FROM asset_technologies l
      WHERE l.tenant_id = $1
        AND (l.asset_id = ANY($2::uuid[]) OR l.asset_id IN (SELECT m.asset_id FROM asset_cluster_members m WHERE m.tenant_id = $1 AND m.cluster_id = ANY($2::uuid[])))
        AND EXISTS (SELECT 1 FROM application_technologies d WHERE d.tenant_id = $1 AND d.technology_id = l.technology_id AND d.installed_version IS NULL)
      ORDER BY 1`,
    [tenantId, assetIds],
  );
  for (const { technology_id } of rows) await cpeEvents.emit({ manager: mg, tenantId, technologyId: technology_id, products: [] });
}

/**
 * These servers may have lost a deployment (a cluster: its members too): the software of an application leaves those
 * where no application that follows it is deployed any more. Every path that takes a deployment, a server or a software
 * away calls it once that is written. The import writes the version again where the application comes back
 * (`forgetLinks`). A server out of service keeps what it has.
 */
export async function leaveServers(mg: EntityManager, tenantId: string, assetIds: readonly string[], write: SoftwareWrite): Promise<void> {
  if (assetIds.length === 0) return;
  await matchDeclaredAgain(mg, tenantId, assetIds, write.cpeEvents);
  const left: Array<{ id: string }> = await mg.query(
    `WITH held AS MATERIALIZED (
       SELECT l.id, l.asset_id, l.technology_id FROM asset_technologies l
         JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
         JOIN assets s ON s.tenant_id = l.tenant_id AND s.id = l.asset_id AND ${assetInServiceSql('s')}
        WHERE l.tenant_id = $1 AND (l.asset_id = ANY($2::uuid[])
           OR l.asset_id IN (SELECT m.asset_id FROM asset_cluster_members m WHERE m.tenant_id = $1 AND m.cluster_id = ANY($2::uuid[]))))
     SELECT h.id FROM held h WHERE NOT EXISTS (
       SELECT 1 FROM (${effectiveAssignmentsSql({ tenant: '$1', assets: 'ARRAY(SELECT asset_id FROM held)' })}) e
         JOIN app_instances i ON i.tenant_id = $1 AND i.id = e.app_instance_id
         JOIN application_technologies f ON f.tenant_id = $1 AND f.application_id = i.application_id
        WHERE e.asset_id = h.asset_id AND f.technology_id = h.technology_id)
      ORDER BY h.id`,
    [tenantId, assetIds],
  );
  if (left.length === 0) return;
  const ids = left.map(({ id }) => id);
  await forgetLinks(mg, tenantId, ids);
  const gone: Array<{ row: Record<string, unknown> & { technology_id: string } }> = await mg.query(
    `WITH d AS (DELETE FROM asset_technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) RETURNING *) SELECT to_jsonb(d) AS row FROM d ORDER BY id`, [tenantId, ids],
  );
  await write.audit.logMany(gone.map(({ row }): AuditEntry => (
    { table: 'asset_technologies', recordId: row.technology_id, action: 'delete', before: row, after: null, userId: write.userId, ...write.source })), { manager: mg });
  for (const technologyId of new Set(gone.map(({ row }) => row.technology_id))) await write.cpeEvents?.emit({ manager: mg, tenantId, technologyId, products: [] });
}

/**
 * A copy of an application, or its next version, is the same software, developed in-house or not. The
 * servers say its versions; `version`: the one the link of the source says goes along (a copy, never the next version).
 */
export async function carryApplicationSoftware(mg: EntityManager, tenantId: string, sourceId: string, targetId: string, write: SoftwareWrite, { version }: { version: boolean }): Promise<void> {
  await mg.query(
    `UPDATE applications n SET in_house = true FROM applications s WHERE n.tenant_id = $1 AND n.id = $3 AND s.tenant_id = $1 AND s.id = $2 AND s.in_house`,
    [tenantId, sourceId, targetId],
  );
  const software = await trackedSoftware(mg, tenantId, sourceId);
  if (!software) return;
  const [link]: Array<{ id: string }> = await mg.query(
    `INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id, installed_version, source)
     SELECT $1, $3, l.technology_id, CASE WHEN $4 THEN l.technology_version_id END, CASE WHEN $4 THEN l.installed_version END, 'manual'
       FROM application_technologies l WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.id = $5
     RETURNING id, technology_version_id, installed_version`,
    [tenantId, sourceId, targetId, version, software.link_id],
  );
  await write.audit.log({ table: 'application_technologies', recordId: software.id, action: 'create', before: null, after: { ...link, application_id: targetId }, userId: write.userId, ...write.source }, { manager: mg });
  await write.cpeEvents?.emit({ manager: mg, tenantId, technologyId: software.id, products: [] });
}
