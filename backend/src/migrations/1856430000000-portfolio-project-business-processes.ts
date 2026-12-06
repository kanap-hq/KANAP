import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The project's link to the business processes it serves (lot N3), the project's own version of
 * `portfolio_request_business_processes`: one row per (project, process), unique in the tenant,
 * each end deleted with the record that names it.
 *
 * The composite foreign keys name a row of the same tenant. The unique keys `(tenant_id, id)` they
 * reference already exist on `portfolio_projects` and `business_processes`
 * (`1854190000000-technologies.ts` added the second): they are not recreated here.
 *
 * The table is new and holds nothing: no backfill, and row level security is never disabled. Every
 * step uses IF NOT EXISTS or drops first, so a second run changes nothing. `down()` drops the table.
 */
export class PortfolioProjectBusinessProcesses1856430000000 implements MigrationInterface {
  name = 'PortfolioProjectBusinessProcesses1856430000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS portfolio_project_business_processes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        project_id uuid NOT NULL,
        business_process_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT portfolio_project_business_processes_key UNIQUE (tenant_id, project_id, business_process_id),
        CONSTRAINT portfolio_project_business_processes_project_fk
          FOREIGN KEY (tenant_id, project_id) REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT portfolio_project_business_processes_process_fk
          FOREIGN KEY (tenant_id, business_process_id) REFERENCES business_processes (tenant_id, id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_portfolio_project_business_processes_process
         ON portfolio_project_business_processes (tenant_id, business_process_id)`,
    );
    await queryRunner.query(`ALTER TABLE portfolio_project_business_processes ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE portfolio_project_business_processes FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP POLICY IF EXISTS portfolio_project_business_processes_tenant_isolation ON portfolio_project_business_processes`);
    await queryRunner.query(`
      CREATE POLICY portfolio_project_business_processes_tenant_isolation ON portfolio_project_business_processes
        USING (tenant_id = app_current_tenant()::uuid)
        WITH CHECK (tenant_id = app_current_tenant()::uuid)
    `);
    console.log('[Migration] Project business processes: table ready');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS portfolio_project_business_processes`);
  }
}
