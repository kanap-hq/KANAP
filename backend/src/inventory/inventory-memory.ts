import type { EntityManager } from 'typeorm';
import { FOLLOWS_NOTHING, forgetVersionSql } from './inventory-plan';

/**
 * What the import remembers of the versions it wrote follows the software: when a link goes for another reason than a
 * person removing that version, or when the application is another software, the version is written again once read.
 */

/** Readings, decisions and applications of one tenant run one after the other. Taken before any row. */
export async function lockInventory(mg: EntityManager, tenantId: string): Promise<void> {
  await mg.query(`SELECT pg_advisory_xact_lock(hashtext('software-inventory:' || $1))`, [tenantId]);
}

/** Forgets the versions written on these links of servers, which go. */
export async function forgetLinks(mg: EntityManager, tenantId: string, linkIds: readonly string[]): Promise<void> {
  await mg.query(
    `UPDATE inventory_installations SET ${forgetVersionSql()}
      WHERE tenant_id = $1 AND (link_id = ANY($2::uuid[]) OR applied_to IN (SELECT 'link:' || d FROM unnest($2::uuid[]) AS d))`,
    [tenantId, linkIds],
  );
}

/** The application is another software from now on, or none (`followsNothing`): the versions of the former one are forgotten. */
export async function forgetApplicationVersions(mg: EntityManager, tenantId: string, applicationId: string, followsNothing: boolean): Promise<void> {
  await mg.query(
    `UPDATE inventory_installations SET ${forgetVersionSql(followsNothing ? FOLLOWS_NOTHING : '')}
      WHERE tenant_id = $1 AND (split_part(applied_to, '|', 2) = 'application:' || $2::text
         OR applied_to IS NULL AND link_id IS NOT NULL AND software_id IN (SELECT id FROM inventory_software WHERE tenant_id = $1 AND application_id = $2::uuid))`,
    [tenantId, applicationId],
  );
}

/** The applications a person chose to follow no software for, among those the import deployed. */
export async function followingNothing(mg: EntityManager, tenantId: string): Promise<Set<string>> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT DISTINCT substr(split_part(applied_to, '|', 2), 13) AS id FROM inventory_installations WHERE tenant_id = $1 AND applied_to LIKE '%|application:%${FOLLOWS_NOTHING}'`, [tenantId],
  );
  return new Set(rows.map(({ id }) => id));
}
