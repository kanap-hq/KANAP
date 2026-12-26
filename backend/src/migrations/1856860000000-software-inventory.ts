import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLES = ['inventory_software', 'inventory_installations'] as const;

/**
 * The software inventory (lot V6a of 26.12.5): what a file, GLPI and later Netbox say runs on the
 * servers, before and after a person applies it.
 *
 * - `inventory_software`: one row per software seen, whatever its versions, with what it becomes: the
 *   decision of a person or of Kad (`decided_as`, `decided_at` set) or what the rules say. It is the
 *   question asked once, so it belongs to no server and no source. `for_person`: a person took a
 *   decision back, and Kad does not answer in their place.
 * - `inventory_installations`: one row per server, software and version read. It holds what waits for
 *   a decision, what a next reading compares with, and what was written (`link_id`, `assignment_id`),
 *   which nothing else says: `asset_technologies` names a technology, not the software it came from,
 *   and has no row for the software set aside, that the security notices of the distributions need.
 *   `applied_version`: the version read when the link was written, or found written by somebody else.
 *   `applied_to`: the record and the product of that link (`<asset>|technology:<id>`, or
 *   `application:<id>`). With no link any more, a person deleted it: no inventory writes that product
 *   on that record again. A row written once is never deleted by a reading, or it would be forgotten.
 * - `asset_external_links` holds the machines of an inventory, as it holds those of Netbox: `observed`
 *   is what the source says of one, `proposal` what becomes of it on Apply, `system_asset_id` the
 *   record whose operating system came from it, for the same reason. The three are null for Netbox.
 *
 * Rerun-safe. `down()` drops the two tables and the machines of the inventories; the links they wrote
 * on the servers are the workspace's, and stay.
 */
export class SoftwareInventory1856860000000 implements MigrationInterface {
  name = 'SoftwareInventory1856860000000';

  public async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE asset_external_links
      ADD COLUMN IF NOT EXISTS observed jsonb NULL,
      ADD COLUMN IF NOT EXISTS proposal jsonb NULL,
      ADD COLUMN IF NOT EXISTS system_asset_id uuid NULL REFERENCES assets(id) ON DELETE SET NULL`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_asset_external_links_system_asset ON asset_external_links (system_asset_id)`);

    await runner.query(`
      CREATE TABLE IF NOT EXISTS inventory_software (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        software_key text NOT NULL,
        publisher text NULL,
        name text NOT NULL,
        package_format text NULL,
        component text NULL,
        state text NOT NULL,
        reason text NOT NULL,
        candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
        target_kind text NULL,
        target jsonb NULL,
        technology_id uuid NULL REFERENCES technologies(id) ON DELETE SET NULL,
        application_id uuid NULL REFERENCES applications(id) ON DELETE SET NULL,
        decided_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
        decided_at timestamptz NULL,
        decided_as text NULL,
        decision_note text NULL,
        for_person boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT inventory_software_state_check CHECK (state IN ('to_decide', 'ready', 'set_aside')),
        CONSTRAINT inventory_software_target_check CHECK (
          (state = 'ready') = (target_kind IS NOT NULL)
          AND (target_kind IS NULL OR target_kind IN ('technology', 'catalog', 'cve_name', 'new', 'application'))),
        CONSTRAINT inventory_software_decided_check CHECK (
          (decided_as IS NULL) = (decided_at IS NULL) AND (decided_as IS NULL OR decided_as IN ('kad', 'person'))
          AND (decided_as IS DISTINCT FROM 'kad' OR decision_note IS NOT NULL) AND char_length(decision_note) <= 500),
        CONSTRAINT inventory_software_name_check CHECK (char_length(name) BETWEEN 1 AND 300 AND char_length(publisher) <= 200)
      )`);
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_software_key ON inventory_software (tenant_id, software_key)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_software_state ON inventory_software (tenant_id, state)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_software_technology ON inventory_software (technology_id)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_software_application ON inventory_software (application_id)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_software_decided_by ON inventory_software (decided_by)`);

    await runner.query(`
      CREATE TABLE IF NOT EXISTS inventory_installations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        host_id uuid NOT NULL REFERENCES asset_external_links(id) ON DELETE CASCADE,
        software_id uuid NOT NULL REFERENCES inventory_software(id) ON DELETE CASCADE,
        version text NOT NULL DEFAULT '',
        link_id uuid NULL REFERENCES asset_technologies(id) ON DELETE SET NULL,
        assignment_id uuid NULL REFERENCES app_asset_assignments(id) ON DELETE SET NULL,
        applied_version text NULL,
        applied_to text NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        missing_since timestamptz NULL,
        CONSTRAINT inventory_installations_version_check CHECK (char_length(version) <= 100)
      )`);
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_installations_key ON inventory_installations (host_id, software_id, version)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_installations_tenant ON inventory_installations (tenant_id)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_installations_software ON inventory_installations (software_id)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_installations_link ON inventory_installations (link_id)`);
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_inventory_installations_assignment ON inventory_installations (assignment_id)`);

    for (const table of TABLES) {
      await runner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      await runner.query(`DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table}`);
      await runner.query(`CREATE POLICY ${table}_tenant_isolation ON ${table}
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())`);
    }
  }

  public async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE IF EXISTS inventory_installations');
    await runner.query('DROP TABLE IF EXISTS inventory_software');
    // The machines of an inventory mean nothing without them. The table is read tenant by tenant, under its own row level security.
    const [column] = await runner.query(
      `SELECT 1 AS present FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'asset_external_links' AND column_name = 'observed'`,
    );
    if (!column) return;
    const [{ found }]: Array<{ found: string | null }> = await runner.query(`SELECT current_setting('app.current_tenant', true) AS found`);
    const tenants: Array<{ id: string }> = await runner.query('SELECT id FROM tenants ORDER BY created_at, id');
    for (const tenant of tenants) {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
      await runner.query('DELETE FROM asset_external_links WHERE tenant_id = $1 AND observed IS NOT NULL', [tenant.id]);
    }
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);
    await runner.query(`ALTER TABLE asset_external_links DROP COLUMN IF EXISTS system_asset_id, DROP COLUMN IF EXISTS proposal, DROP COLUMN IF EXISTS observed`);
  }
}
