import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The budget of a project: a photo of its costs (`portfolio-cost-baselines.service.ts`), taken at
 * its first move to In progress, frozen by hand on a project already under way, or taken again by
 * an administrator of the costs.
 *
 * `portfolio_project_cost_baselines` is written by additions only: a photo is never changed, the
 * latest one is the budget, and the earlier ones are the trace. Each row holds the project, the
 * moment, its author, its kind (`first`, `manual`, `redone`), its total and the whole calculation
 * (`detail`, jsonb): the time by person, the lines with their share and the members they cover,
 * the entered costs, by fiscal year, as amounts in the reporting currency of the moment, never a
 * rate. The detail names the lines by id inside the jsonb, without a key to `spend_items`: the
 * table stays outside the data-access policies (no line is a column of it), and the reading masks
 * the lines a person does not read, as the live costs do.
 *
 * The project's key is composite with `tenant_id`: deleting the project deletes its photos. The
 * author's key is the one of the onboarding answers (`chosen_by`): `users (id) ON DELETE SET NULL`,
 * so that deleting a person is never refused by a photo, which stays without an author (a composite
 * key would set `tenant_id` to null too, or need a column list the delete check does not read).
 * The service writes only the person of the request. `created_at` takes the
 * clock, so two photos of one transaction keep their order. RLS enabled and forced, policy
 * `portfolio_project_cost_baselines_tenant_isolation` (USING and WITH CHECK). The table is new: no
 * backfill (a project already under way has no photo and reads "not frozen").
 *
 * down(): the audit rows of the photos (`portfolio_project_cost_baselines`: the log would show their
 * totals to every reader of the audit log), then the table. Each count is logged.
 */
const LOG_PREFIX = '[Migration] PortfolioProjectCostBaselines:';
const TABLE = 'portfolio_project_cost_baselines';

export class PortfolioProjectCostBaselines1856520000000 implements MigrationInterface {
  name = 'PortfolioProjectCostBaselines1856520000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        project_id uuid NOT NULL,
        kind text NOT NULL,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        total numeric(18,2) NOT NULL,
        detail jsonb NOT NULL,
        CONSTRAINT ${TABLE}_kind_check CHECK (kind IN ('first', 'manual', 'redone')),
        CONSTRAINT ${TABLE}_detail_check CHECK (jsonb_typeof(detail) = 'object'),
        CONSTRAINT ${TABLE}_project_fk FOREIGN KEY (tenant_id, project_id)
          REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE
      )`);
    // The latest photo of a project; one index per key that deletes or clears rows.
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${TABLE}_project_idx ON ${TABLE} (tenant_id, project_id, created_at DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${TABLE}_created_by_idx ON ${TABLE} (created_by)`);
    await queryRunner.query(`ALTER TABLE ${TABLE} ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE ${TABLE} FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP POLICY IF EXISTS ${TABLE}_tenant_isolation ON ${TABLE}`);
    await queryRunner.query(`
      CREATE POLICY ${TABLE}_tenant_isolation ON ${TABLE}
        USING (tenant_id = app_current_tenant())
        WITH CHECK (tenant_id = app_current_tenant())
    `);
    console.log(`${LOG_PREFIX} done in ${Date.now() - started} ms: ${TABLE} ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [audit] = await queryRunner.query(`SELECT relforcerowsecurity AS forced, relrowsecurity AS enabled FROM pg_class WHERE oid = 'audit_log'::regclass`);
    await queryRunner.query(`ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY`);
    const [gone] = await queryRunner.query(
      `WITH gone AS (DELETE FROM audit_log WHERE table_name = $1 RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      [TABLE],
    );
    if (audit?.enabled) await queryRunner.query(`ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE audit_log ${audit?.forced ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY`);
    const [photos] = await queryRunner.query(`SELECT to_regclass('${TABLE}') IS NOT NULL AS present`);
    let dropped = 0;
    if (photos?.present) {
      await queryRunner.query(`ALTER TABLE ${TABLE} NO FORCE ROW LEVEL SECURITY`);
      const [count] = await queryRunner.query(`SELECT count(*)::int AS n FROM ${TABLE}`);
      dropped = Number(count?.n ?? 0);
    }
    await queryRunner.query(`DROP TABLE IF EXISTS ${TABLE}`);
    console.log(`${LOG_PREFIX} down: ${Number(gone?.n ?? 0)} audit row(s) of the photos deleted, ${dropped} photo(s) dropped with ${TABLE}`);
  }
}
