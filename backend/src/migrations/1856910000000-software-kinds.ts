import type { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger } from '../common/updated-at-trigger';

const KINDS = ['technology', 'utility', 'application'];

/** One name and one entry of the catalog among the records (technologies and utilities), and apart among the software of the applications. */
const UNIQUE: Array<[name: string, columns: string, where: string]> = [
  ['uq_technologies_tenant_name', 'tenant_id, lower(name)', `kind <> 'application'`],
  ['uq_technologies_tenant_application_name', 'tenant_id, lower(name)', `kind = 'application'`],
  ['uq_technologies_tenant_catalog_key', 'tenant_id, catalog_key', `catalog_key IS NOT NULL AND kind <> 'application'`],
  ['uq_technologies_tenant_application_catalog_key', 'tenant_id, catalog_key', `catalog_key IS NOT NULL AND kind = 'application'`],
];

/**
 * Three kinds of software share one tracking: `technologies.kind` says a technology, a utility, or the
 * software an application is (`technologies/software-kind.ts`). Every row that exists is a technology.
 *
 * `technologies.former_reference`: the reference of the application a row was (`APP-26`), so that its
 * links still lead to it; a technology and a utility share one number, and need none.
 * `applications.in_house`: developed by the organisation, so no vulnerability is published under its name.
 *
 * The search index gives a utility its own family, and the software of an application none: the
 * application is what a person looks for. A row that changes kind leaves the family it was in, and the
 * incidents linked to it are found by its new reference.
 *
 * Rerun-safe. `down()` turns the utilities back into technologies and removes the software of the
 * applications, which had no row before.
 */
export class SoftwareKinds1856910000000 implements MigrationInterface {
  name = 'SoftwareKinds1856910000000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE technologies ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'technology'`);
    await runner.query(`ALTER TABLE technologies DROP CONSTRAINT IF EXISTS technologies_kind_check`);
    await runner.query(`ALTER TABLE technologies ADD CONSTRAINT technologies_kind_check CHECK (kind IN (${KINDS.map((kind) => `'${kind}'`).join(', ')}))`);
    await runner.query(`ALTER TABLE technologies ADD COLUMN IF NOT EXISTS former_reference text NULL`);
    await runner.query(`ALTER TABLE technologies DROP CONSTRAINT IF EXISTS technologies_former_reference_check`);
    await runner.query(`ALTER TABLE technologies ADD CONSTRAINT technologies_former_reference_check CHECK (former_reference IS NULL OR char_length(former_reference) BETWEEN 1 AND 50)`);
    await runner.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS in_house boolean NOT NULL DEFAULT false`);
    for (const [name, columns, where] of UNIQUE) {
      await runner.query(`DROP INDEX IF EXISTS ${name}`);
      await runner.query(`CREATE UNIQUE INDEX ${name} ON technologies (${columns}) WHERE ${where}`);
    }
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_technologies_tenant_kind ON technologies (tenant_id, kind)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_technologies_tenant_former_reference ON technologies (tenant_id, former_reference) WHERE former_reference IS NOT NULL`);
    for (const table of ['technologies', 'applications']) await syncUpdatedAtTrigger(runner, table);
    for (const statement of [refreshFunction(true), ...incidentSearch(true)]) await runner.query(statement);
  }

  async down(runner: QueryRunner): Promise<void> {
    for (const statement of [refreshFunction(false), ...incidentSearch(false)]) await runner.query(statement);
    // The rows of every workspace: no tenant is set here, and the policy would hide them all.
    await runner.query(`ALTER TABLE technologies NO FORCE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE technologies DISABLE ROW LEVEL SECURITY`);
    const [{ n }]: Array<{ n: number }> = await runner.query(
      `WITH gone AS (DELETE FROM technologies WHERE kind = 'application' RETURNING 1) SELECT count(*)::int AS n FROM gone`,
    );
    const utilities: Array<{ tenant_id: string; ids: string[] }> = await runner.query(
      `SELECT tenant_id, array_agg(id::text) AS ids FROM technologies WHERE kind = 'utility' GROUP BY tenant_id`,
    );
    await runner.query(`ALTER TABLE technologies ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE technologies FORCE ROW LEVEL SECURITY`);
    console.log(`[SoftwareKinds] down: ${n} software of applications removed, ${utilities.reduce((sum, row) => sum + row.ids.length, 0)} utilities back to technologies`);
    // The search index has its own policy: each workspace in its turn.
    for (const { tenant_id, ids } of utilities) {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant_id]);
      await runner.query(`DELETE FROM search_index WHERE tenant_id = $1 AND entity_type = 'utilities'`, [tenant_id]);
      await runner.query(`SELECT search_index_refresh_technologies($1::uuid, $2::uuid[])`, [tenant_id, ids]);
      await runner.query(
        `SELECT search_index_refresh_incidents($1::uuid, ARRAY(SELECT DISTINCT incident_id FROM incident_technologies WHERE tenant_id = $1::uuid AND technology_id = ANY($2::uuid[])))`, [tenant_id, ids],
      );
    }
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    for (const [name] of UNIQUE) await runner.query(`DROP INDEX IF EXISTS ${name}`);
    await runner.query(`DROP INDEX IF EXISTS idx_technologies_tenant_kind`);
    await runner.query(`DROP INDEX IF EXISTS idx_technologies_tenant_former_reference`);
    // The triggers name every column.
    const dated = await dropUpdatedAtTriggers(runner, ['technologies', 'applications']);
    await runner.query(`ALTER TABLE technologies DROP COLUMN IF EXISTS kind`);
    await runner.query(`ALTER TABLE technologies DROP COLUMN IF EXISTS former_reference`);
    await runner.query(`ALTER TABLE applications DROP COLUMN IF EXISTS in_house`);
    await runner.query(`CREATE UNIQUE INDEX uq_technologies_tenant_name ON technologies (tenant_id, lower(name))`);
    await runner.query(`CREATE UNIQUE INDEX uq_technologies_tenant_catalog_key ON technologies (tenant_id, catalog_key) WHERE catalog_key IS NOT NULL`);
    for (const table of dated) await syncUpdatedAtTrigger(runner, table);
  }
}

/** `search_index_refresh_technologies` with a family for the utilities, or as `1854310000000` left it. */
function refreshFunction(kinds: boolean): string {
  const family = kinds ? `CASE t.kind WHEN 'utility' THEN 'utilities' ELSE 'technologies' END` : `'technologies'`;
  const prefix = kinds ? `CASE t.kind WHEN 'utility' THEN 'UTI' ELSE 'TEC' END` : `'TEC'`;
  return `CREATE OR REPLACE FUNCTION public.search_index_refresh_technologies(p_tenant uuid, p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    DELETE FROM search_index si_del
    WHERE si_del.tenant_id = p_tenant
      AND si_del.entity_type ${kinds ? `IN ('technologies', 'utilities')` : `= 'technologies'`}
      AND (p_ids IS NULL OR si_del.entity_id = ANY(p_ids))
      AND NOT EXISTS (
        SELECT 1 FROM technologies src
        WHERE src.id = si_del.entity_id AND src.tenant_id = p_tenant${kinds ? `
          AND src.kind = CASE si_del.entity_type WHEN 'utilities' THEN 'utility' ELSE 'technology' END` : ''}
      );
    INSERT INTO search_index (
      tenant_id, entity_type, entity_id, ref_prefix, ref_number,
      label, summary, status, extra_json, search_vector, source_updated_at, indexed_at
    )
    SELECT t.tenant_id,
           ${family},
           t.id,
           ${prefix},
           t.item_number,
           t.name,
           t.description,
           t.lifecycle,
           jsonb_build_object('family', t.family, 'editor', t.editor, 'hosting_type', t.hosting_type),
           search_index_tsv('A', CONCAT_WS(' ', ${kinds ? `(${prefix}) || '-'` : `'TEC-'`} || t.item_number::text, t.name, t.editor)) || search_index_tsv('B', CONCAT_WS(' ', t.description, t.family)) || search_index_tsv('C', CONCAT_WS(' ', t.notes, array_to_string(t.cpe_products, ' '))),
           t.updated_at,
           now()
    FROM technologies t
    WHERE t.tenant_id = p_tenant${kinds ? `
      AND t.kind <> 'application'` : ''}
      AND (p_ids IS NULL OR t.id = ANY(p_ids))
    ON CONFLICT (tenant_id, entity_type, entity_id) DO UPDATE SET
      ref_prefix = EXCLUDED.ref_prefix,
      ref_number = EXCLUDED.ref_number,
      label = EXCLUDED.label,
      summary = EXCLUDED.summary,
      status = EXCLUDED.status,
      extra_json = EXCLUDED.extra_json,
      search_vector = EXCLUDED.search_vector,
      source_updated_at = EXCLUDED.source_updated_at,
      indexed_at = EXCLUDED.indexed_at;
  $function$`;
}

/**
 * What the search of an incident reads of the software linked to it, as `1856030000000` left it: its name and its
 * reference, `UTI-n` for a utility. It follows a change of kind like a change of name.
 */
function incidentSearch(kinds: boolean): string[] {
  const reference = kinds ? `CASE tec.kind WHEN 'technology' THEN 'TEC-' WHEN 'utility' THEN 'UTI-' END` : `'TEC-'`;
  const columns = ['name', 'item_number', ...(kinds ? ['kind'] : [])];
  return [
    `CREATE OR REPLACE FUNCTION search_index_refresh_incidents(p_tenant uuid, p_ids uuid[] DEFAULT NULL)
  RETURNS void AS $fn$
    DELETE FROM search_index si_del
    WHERE si_del.tenant_id = p_tenant
      AND si_del.entity_type = 'incidents'
      AND (p_ids IS NULL OR si_del.entity_id = ANY(p_ids))
      AND NOT EXISTS (
        SELECT 1 FROM incidents src
        WHERE src.id = si_del.entity_id AND src.tenant_id = p_tenant
      );
    INSERT INTO search_index (
      tenant_id, entity_type, entity_id, ref_prefix, ref_number,
      label, summary, status, extra_json, search_vector, source_updated_at, indexed_at
    )
    SELECT i.tenant_id,
           'incidents',
           i.id,
           'INC',
           i.item_number,
           i.title,
           i.description,
           i.status,
           jsonb_build_object('severity', i.severity, 'category', i.category),
           search_index_tsv('A', CONCAT_WS(' ', 'INC-' || i.item_number::text, i.title))
             || search_index_tsv('B', CONCAT_WS(' ', i.description))
             || search_index_tsv('C', CONCAT_WS(' ', i.source_ref, d.content_plain, (
        SELECT string_agg(CONCAT_WS(' ', a.name, a.asset_reference, a.hostname, a.fqdn), ' ' ORDER BY a.id)
        FROM incident_assets ia
        JOIN assets a
          ON a.id = ia.asset_id
         AND a.tenant_id = ia.tenant_id
        WHERE ia.tenant_id = i.tenant_id
          AND ia.incident_id = i.id
      ), (
        SELECT string_agg(CONCAT_WS(' ', app.name, app.sequential_id), ' ' ORDER BY app.id)
        FROM incident_applications iap
        JOIN applications app
          ON app.id = iap.application_id
         AND app.tenant_id = iap.tenant_id
        WHERE iap.tenant_id = i.tenant_id
          AND iap.incident_id = i.id
      ), (
        SELECT string_agg(CONCAT_WS(' ', tec.name, ${reference} || tec.item_number::text), ' ' ORDER BY tec.id)
        FROM incident_technologies it
        JOIN technologies tec
          ON tec.id = it.technology_id
         AND tec.tenant_id = it.tenant_id
        WHERE it.tenant_id = i.tenant_id
          AND it.incident_id = i.id
      ))),
           i.updated_at,
           now()
    FROM incidents i
    LEFT JOIN integrated_document_bindings b
      ON b.tenant_id = i.tenant_id
     AND b.source_entity_type = 'incidents'
     AND b.source_entity_id = i.id
     AND b.slot_key = 'review'
    LEFT JOIN documents d
      ON d.id = b.document_id
     AND d.tenant_id = b.tenant_id
    WHERE i.tenant_id = p_tenant
      AND (p_ids IS NULL OR i.id = ANY(p_ids))
    ON CONFLICT (tenant_id, entity_type, entity_id) DO UPDATE SET
      ref_prefix = EXCLUDED.ref_prefix,
      ref_number = EXCLUDED.ref_number,
      label = EXCLUDED.label,
      summary = EXCLUDED.summary,
      status = EXCLUDED.status,
      extra_json = EXCLUDED.extra_json,
      search_vector = EXCLUDED.search_vector,
      source_updated_at = EXCLUDED.source_updated_at,
      indexed_at = EXCLUDED.indexed_at;
  $fn$ LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp`,
    `CREATE OR REPLACE FUNCTION search_index_sync_incident_technologies_on_technology()
  RETURNS trigger AS $fn$
  DECLARE
    k_incidents uuid[];
  BEGIN
    IF ${columns.map((column) => `NEW.${column} IS NOT DISTINCT FROM OLD.${column}`).join(' AND ')} THEN
      RETURN NULL;
    END IF;

    SELECT array_agg(DISTINCT link.incident_id)
      INTO k_incidents
    FROM incident_technologies link
    WHERE link.tenant_id = NEW.tenant_id
      AND link.technology_id = NEW.id;

    IF k_incidents IS NOT NULL THEN
      PERFORM search_index_refresh_incidents(NEW.tenant_id, k_incidents);
    END IF;
    RETURN NULL;
  END
  $fn$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp`,
    `DROP TRIGGER IF EXISTS trg_search_index_incident_technologies_on_technology ON technologies`,
    `CREATE TRIGGER trg_search_index_incident_technologies_on_technology
  AFTER UPDATE OF ${columns.join(', ')} ON technologies
  FOR EACH ROW
  EXECUTE FUNCTION search_index_sync_incident_technologies_on_technology()`,
  ];
}
