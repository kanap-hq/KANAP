import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The composite keys name rows of the same tenant: foreign key checks bypass row level security. */
const KEYS = { technology_versions: 'technology_versions_tenant_id_id_key', tasks: 'tasks_tenant_id_id_key' } as const;

/**
 * What deals with a deadline of the "End of support" report, chosen by a person: a project, a
 * request or a task. The links these records already have to a technology, an application or an
 * asset say neither why they are linked nor, for a technology, which version they concern.
 *
 * One row per record and deadline. The deadline is a technology version (operating systems
 * included), an application, or one of the two dates of a piece of hardware (`asset_milestone`).
 * The row goes with its record or with what it names. What a request or a task became (a converted
 * request's projects) is read, never copied here.
 *
 * `technology_versions` and `tasks` get UNIQUE (tenant_id, id) for the composite keys
 * (`portfolio_projects` and `portfolio_requests` have it). The table is new and holds nothing: no
 * backfill. It can run again.
 */
export class EndOfSupportActions1856820000000 implements MigrationInterface {
  name = 'EndOfSupportActions1856820000000';

  async up(runner: QueryRunner): Promise<void> {
    for (const [table, key] of Object.entries(KEYS)) {
      const existing = await runner.query(`SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`, [table, key]);
      if (existing.length === 0) await runner.query(`ALTER TABLE ${table} ADD CONSTRAINT ${key} UNIQUE (tenant_id, id)`);
    }
    await runner.query(`
      CREATE TABLE IF NOT EXISTS end_of_support_actions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        project_id uuid NULL,
        request_id uuid NULL,
        task_id uuid NULL,
        technology_version_id uuid NULL,
        application_id uuid NULL,
        asset_id uuid NULL,
        asset_milestone text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT end_of_support_actions_one_record_check CHECK (num_nonnulls(project_id, request_id, task_id) = 1),
        CONSTRAINT end_of_support_actions_one_deadline_check CHECK (num_nonnulls(technology_version_id, application_id, asset_id) = 1),
        CONSTRAINT end_of_support_actions_milestone_check
          CHECK ((asset_id IS NULL) = (asset_milestone IS NULL) AND (asset_milestone IS NULL OR asset_milestone IN ('end_of_life', 'support_contract'))),
        CONSTRAINT end_of_support_actions_key
          UNIQUE NULLS NOT DISTINCT (tenant_id, project_id, request_id, task_id, technology_version_id, application_id, asset_id, asset_milestone),
        CONSTRAINT end_of_support_actions_project_fk
          FOREIGN KEY (tenant_id, project_id) REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_actions_request_fk
          FOREIGN KEY (tenant_id, request_id) REFERENCES portfolio_requests (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_actions_task_fk
          FOREIGN KEY (tenant_id, task_id) REFERENCES tasks (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_actions_version_fk
          FOREIGN KEY (tenant_id, technology_version_id) REFERENCES technology_versions (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_actions_application_fk
          FOREIGN KEY (tenant_id, application_id) REFERENCES applications (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT end_of_support_actions_asset_fk
          FOREIGN KEY (tenant_id, asset_id) REFERENCES assets (tenant_id, id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_end_of_support_actions_request ON end_of_support_actions (tenant_id, request_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_actions_task ON end_of_support_actions (tenant_id, task_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_actions_version ON end_of_support_actions (tenant_id, technology_version_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_actions_application ON end_of_support_actions (tenant_id, application_id);
      CREATE INDEX IF NOT EXISTS idx_end_of_support_actions_asset ON end_of_support_actions (tenant_id, asset_id);
      ALTER TABLE end_of_support_actions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE end_of_support_actions FORCE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS end_of_support_actions_tenant_isolation ON end_of_support_actions;
      CREATE POLICY end_of_support_actions_tenant_isolation ON end_of_support_actions
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE IF EXISTS end_of_support_actions`);
    for (const [table, key] of Object.entries(KEYS)) await runner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${key}`);
  }
}
