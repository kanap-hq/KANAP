import type { MigrationInterface, QueryRunner } from 'typeorm';

const SBOMS = 'application_sboms';
const UPDATES = 'package_updates';
const FEED_SOURCES = ['nvd', 'cve_org', 'cisa_kev', 'eu_kev', 'epss', 'euvd', 'kadratis', 'ubuntu', 'debian', 'redhat', 'almalinux'];

const list = (values: string[]) => values.map((value) => `'${value}'`).join(', ');

async function feedSources(runner: QueryRunner, sources: string[]): Promise<void> {
  await runner.query(`ALTER TABLE vulnerability_feed_sources DROP CONSTRAINT IF EXISTS vulnerability_feed_sources_source_check`);
  await runner.query(`ALTER TABLE vulnerability_feed_sources ADD CONSTRAINT vulnerability_feed_sources_source_check CHECK (source IN (${list(sources)}))`);
}

/**
 * The containers of an application (lot V7b of 26.12.5), from the lists of components (SBOM, CycloneDX)
 * that a person puts on it.
 *
 * - `application_sboms`: one row per container of an application, the last file read. `packages` keeps the
 *   packages of its Linux distribution alone, `[name, version, publisher]`, to compare them again with what
 *   the distribution publishes every day; `others` counts the rest by kind (`{"npm": 412}`), which is not
 *   examined. `package_check` is what the judgement says of it, as on a server.
 * - `package_updates.sbom_ids`: the containers that have the package, beside the servers. A line has at
 *   least one of the two.
 * - `vulnerability_feed_sources` takes the readings of Alpine.
 *
 * Rerun-safe. `down()` removes the containers and the lines that only they have.
 */
export class ApplicationContainers1856880000000 implements MigrationInterface {
  name = 'ApplicationContainers1856880000000';

  async up(runner: QueryRunner): Promise<void> {
    await feedSources(runner, [...FEED_SOURCES, 'alpine']);
    await runner.query(`
      CREATE TABLE IF NOT EXISTS ${SBOMS} (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        application_id uuid NOT NULL,
        name text NOT NULL,
        version text NULL,
        file_name text NOT NULL,
        system text NULL,
        packages jsonb NOT NULL DEFAULT '[]',
        others jsonb NOT NULL DEFAULT '{}',
        package_check jsonb NULL,
        generated_at timestamptz NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        imported_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT ${SBOMS}_application_fk FOREIGN KEY (tenant_id, application_id) REFERENCES applications (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT ${SBOMS}_name_key UNIQUE (tenant_id, application_id, name)
      )`);
    await runner.query(`CREATE INDEX IF NOT EXISTS ix_fk_${SBOMS}_imported_by ON ${SBOMS} (imported_by)`);
    await runner.query(`ALTER TABLE ${SBOMS} ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${SBOMS} FORCE ROW LEVEL SECURITY`);
    await runner.query(`DROP POLICY IF EXISTS ${SBOMS}_tenant_isolation ON ${SBOMS}`);
    await runner.query(`CREATE POLICY ${SBOMS}_tenant_isolation ON ${SBOMS}
      USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())`);
    await runner.query(`ALTER TABLE ${UPDATES} ADD COLUMN IF NOT EXISTS sbom_ids uuid[] NOT NULL DEFAULT '{}'`);
    await runner.query(`ALTER TABLE ${UPDATES} DROP CONSTRAINT IF EXISTS ${UPDATES}_assets_check`);
    await runner.query(`ALTER TABLE ${UPDATES} ADD CONSTRAINT ${UPDATES}_assets_check CHECK (cardinality(asset_ids) + cardinality(sbom_ids) > 0)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    // The lines of every workspace: no tenant is set here, and the policy would hide them all.
    await runner.query(`ALTER TABLE ${UPDATES} DISABLE ROW LEVEL SECURITY`);
    await runner.query(`DELETE FROM ${UPDATES} WHERE cardinality(asset_ids) = 0`);
    await runner.query(`ALTER TABLE ${UPDATES} ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${UPDATES} DROP CONSTRAINT IF EXISTS ${UPDATES}_assets_check, DROP COLUMN IF EXISTS sbom_ids`);
    await runner.query(`ALTER TABLE ${UPDATES} ADD CONSTRAINT ${UPDATES}_assets_check CHECK (cardinality(asset_ids) > 0)`);
    await runner.query(`DROP TABLE IF EXISTS ${SBOMS}`);
    await runner.query(`DELETE FROM vulnerability_feed_sources WHERE source = 'alpine'`);
    await feedSources(runner, FEED_SOURCES);
  }
}
