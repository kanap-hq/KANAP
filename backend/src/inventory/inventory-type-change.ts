import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import { isProduct } from './inventory-names.service';
import { VERSION_WRITTEN } from './inventory-plan';
import type { SoftwareProduct, SoftwareTarget } from './inventory.types';
import { productOf } from './software-recognition';

/**
 * The import follows a software that changes type: its lines name the record it is now, whoever decided them, and what
 * is remembered of each server is said of that record. Read again, an inventory then writes what it would have written had
 * the software always been of that type. Between a technology and a utility the record is the same row: nothing moves.
 */

type Software = { id: string; name: string; editor: string | null; catalog_key: string | null; cve_names: Array<{ vendor: string; product: string }> | null };

/** The product a software is, as a line of the import says it. */
function productOfSoftware({ name, editor, catalog_key, cve_names }: Software): SoftwareProduct {
  if (catalog_key) return { kind: 'catalog', key: catalog_key, name, editor };
  const published = cve_names?.[0];
  return published ? { kind: 'cve_name', vendor: published.vendor, product: published.product, name, editor } : { kind: 'new', name, editor };
}

/** The lines and what they become. The reason of a line somebody decided stays that person's. */
async function retarget(mg: EntityManager, tenantId: string, lines: ReadonlyArray<{ id: string; target: SoftwareTarget }>, reason: 'technology_name' | 'application_name'): Promise<void> {
  if (lines.length === 0) return;
  await mg.query(
    `UPDATE inventory_software s
        SET target_kind = w.target->>'kind', target = w.target,
            technology_id = CASE WHEN w.target->>'kind' = 'technology' THEN (w.target->>'id')::uuid END,
            application_id = CASE WHEN w.target->>'kind' = 'application' THEN (w.target->>'id')::uuid END,
            reason = CASE WHEN s.decided_at IS NULL THEN $3 ELSE s.reason END,
            candidates = CASE WHEN s.decided_at IS NULL THEN jsonb_build_array(w.target) ELSE s.candidates END
       FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, target jsonb) WHERE s.tenant_id = $1 AND s.id = w.id`,
    [tenantId, JSON.stringify(lines), reason],
  );
}

/** The technology or the utility `software` is the application `applicationId` from now on, deployed on its servers already. */
export async function carryToApplication(mg: EntityManager, tenantId: string, software: Software, applicationId: string): Promise<void> {
  const lines: Array<{ id: string; target: SoftwareTarget }> = await mg.query(
    `SELECT id, target FROM inventory_software
      WHERE tenant_id = $1 AND state = 'ready' AND (technology_id = $2 OR target_kind IN ('catalog', 'cve_name', 'new') AND target->>'kind' <> 'new_application') ORDER BY id`, [tenantId, software.id],
  );
  const own = productOfSoftware(software);
  await retarget(mg, tenantId, lines.flatMap(({ id, target }) => {
    const product = productOf(target);
    return target.kind === 'technology' || (product && isProduct({ ...software, cve_names: software.cve_names ?? [] }, product)) ? [{ id, target: { kind: 'application' as const, id: applicationId, product: product ?? own } }] : [];
  }), 'application_name');
  // Without a deployment (a server out of service), the import still has one to make. What a person took off stays off.
  await mg.query(
    `WITH deployed AS (
       SELECT DISTINCT ON (e.asset_id) e.asset_id, e.assignment_id FROM (${effectiveAssignmentsSql({ tenant: '$1', applications: 'ARRAY[$3::uuid]' })}) e ORDER BY e.asset_id, e.inherited, e.assignment_id
     ), known AS (
       SELECT i.id, i.link_id, split_part(i.applied_to, '|', 1) AS asset_id FROM inventory_installations i
        WHERE i.tenant_id = $1 AND split_part(i.applied_to, '|', 2) = 'technology:' || $2::text
     )
     UPDATE inventory_installations i
        SET assignment_id = d.assignment_id,
            applied_to = CASE WHEN d.assignment_id IS NOT NULL OR k.link_id IS NULL THEN k.asset_id || '|application:' || $3::text || '${VERSION_WRITTEN}' END
       FROM known k LEFT JOIN deployed d ON d.asset_id::text = k.asset_id
      WHERE i.tenant_id = $1 AND i.id = k.id`,
    [tenantId, software.id, applicationId],
  );
}

/** The software `softwareId` is a technology or a utility from now on, and `applicationIds` follow it no longer: the record is on its servers already. */
export async function carryToRecord(mg: EntityManager, tenantId: string, softwareId: string, applicationIds: readonly string[]): Promise<void> {
  const lines: Array<{ id: string }> = await mg.query(
    `SELECT s.id FROM inventory_software s
      WHERE s.tenant_id = $1 AND s.state = 'ready' AND (s.application_id = ANY($2::uuid[]) OR s.target->>'kind' = 'new_application' AND lower(s.target->>'name') IN (
        SELECT lower(a.name) FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]))) ORDER BY s.id`, [tenantId, applicationIds],
  );
  await retarget(mg, tenantId, lines.map(({ id }) => ({ id, target: { kind: 'technology' as const, id: softwareId } })), 'technology_name');
  // A deployment whose version was never written has it to write still. What a person took off stays off, unless the record is there.
  await mg.query(
    `WITH known AS (
       SELECT i.id, i.link_id IS NULL AND i.assignment_id IS NOT NULL AND i.applied_to NOT LIKE '%${VERSION_WRITTEN}' AS waits,
              split_part(i.applied_to, '|', 1) AS asset_id,
              COALESCE(i.link_id, (SELECT l.id FROM asset_technologies l WHERE l.tenant_id = $1 AND l.technology_id = $2 AND l.asset_id::text = split_part(i.applied_to, '|', 1)
                                    ORDER BY l.created_at, l.id LIMIT 1)) AS link_id
         FROM inventory_installations i
        WHERE i.tenant_id = $1 AND i.applied_to LIKE '%|application:%' AND substr(split_part(i.applied_to, '|', 2), 13) = ANY($3::text[])
     )
     UPDATE inventory_installations i
        SET assignment_id = NULL, link_id = CASE WHEN NOT k.waits THEN k.link_id END,
            applied_version = CASE WHEN NOT k.waits THEN i.applied_version END,
            applied_to = CASE WHEN NOT k.waits THEN k.asset_id || '|technology:' || $2::text END
       FROM known k WHERE i.tenant_id = $1 AND i.id = k.id`,
    [tenantId, softwareId, applicationIds],
  );
}
