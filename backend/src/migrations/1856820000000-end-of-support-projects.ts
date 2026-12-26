import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The composite key to a version names a row of the same tenant: foreign key checks bypass row level security. */
const VERSION_KEY = 'technology_versions_tenant_id_id_key';

/**
 * The projects that deal with a deadline of the "End of support" report, chosen by a person. The
 * links a project already has (`technology_projects`, `application_projects`, `asset_projects`) say
 * neither why the project is linked nor, for a technology, which version it concerns.
 *
 * One row per project and deadline: a technology version (operating systems included), an
 * application, or one of the two dates of a piece of hardware (`asset_milestone`). The row goes with
 * its project or with what it names.
 *
 * `technology_versions` gets UNIQUE (tenant_id, id) for the composite key. The table is new and
 * holds nothing: no backfill. It can run again.
 */
export class EndOfSupportProjects1856820000000 implements MigrationInterface {
  name = 'EndOfSupportProjects1856820000000';

  async up(runner: QueryRunner): Promise<void> {
    const existing = await runner.query(
      `SELECT 1 FROM pg_constraint WHERE conrelid = 'technology_versions'::regclass AND conname = $1`, [VERSION_KEY]);
    if (existing.length === 0) await runner.query(`ALTER TABLE technology_versions ADD CONSTRAINT ${VERSION_KEY} UNIQUE (tenant_id, id)`);
    await runner.query(`
      CREATE TABLE IF NOT EXISTS end_of_support_projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        project_id uuid NOT NULL,
        technology_version_id uuid NULL,
        application_id uuid NULL,
        asset_id uuid NULL,
        asset_milestone text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT end_of_support_projects_one_deadline_check CHECK (num_nonnulls(technology_version_id, application_id, asset_id) = 1),
        CONSTRAINT end_of_support_projects_milestone_check
          CHECK ((asset_id IS NULL) = (asset_milestone IS NULL) AND (asset_milestone IS NULL OR asset_milestone IN ('end_of_life', 'support_contract'))),
        CONSTRAINT end_of_support_projects_key
          UNIQUE NULLS NOT DISTINCT (tenant_id, project_id, technology_version_id, application_id, asset_id, asset_milestone),
        CONSTRAINT end_of_support_projects_project_fk
          FOREIGN KEY (tenant_id, project_id) REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_projects_version_fk
          FOREIGN KEY (tenant_id, technology_version_id) REFERENCES technology_versions (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_projects_application_fk
          FOREIGN KEY (tenant_id, application_id) REFERENCES applications (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_projects_asset_fk
          FOREIGN KEY (tenant_id, asset_id) REFERENCES assets (tenant_id, id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_end_of_support_projects_version ON end_of_support_projects (tenant_id, technology_version_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_projects_application ON end_of_support_projects (tenant_id, application_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_projects_asset ON end_of_support_projects (tenant_id, asset_id);
      ALTER TABLE end_of_support_projects ENABLE ROW LEVEL SECURITY;
      ALTER TABLE end_of_support_projects FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS end_of_support_projects_tenant_isolation ON end_of_support_projects;
      CREATE POLICY end_of_support_projects_tenant_isolation ON end_of_support_projects
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE IF EXISTS end_of_support_projects`);
    await runner.query(`ALTER TABLE technology_versions DROP CONSTRAINT IF EXISTS ${VERSION_KEY}`);
  }
}
