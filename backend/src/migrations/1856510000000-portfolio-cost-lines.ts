import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The costs of a project or a request beyond its time: the shares of its budget lines, the team
 * members a line covers, and the costs entered by hand.
 *
 * No table of shares: the links to a line (`portfolio_project_opex`, `portfolio_request_opex`) are
 * under the data-access policies of their line, so a child table would show the ids of the lines a
 * limited person cannot read. Columns on the links instead, covered by those policies:
 * - `shares`, on both links: the share of the line per fiscal year, `{ "2026": { "pct": 10 } }` or
 *   `{ "2026": { "amount": 3000 } }` (the last value entered wins); a year absent counts the whole
 *   line. Always an object.
 * - `covered_user_ids`, on a project's link only: the team members the line covers (their time is
 *   not counted twice), as a list of user ids without a key, like `tasks.viewer_ids`: deleting a
 *   person removes them (`UsersDeleteService`). Always an array. A request has no time per person
 *   (its effort is valued at one rate): nothing to cover.
 *
 * `portfolio_cost_items`: a cost entered by hand on a project or on a request (exactly one, CHECK),
 * with a label, an optional value of the cost nature dimension and an amount per fiscal year in the
 * reporting currency (`amounts`, `{ "2026": 12000 }`). Every key is composite with `tenant_id`, so an
 * item never names a project, a request or a value of another organisation: `portfolio_requests`
 * and `analytics_categories` gain the unique key `(tenant_id, id)` they reference (as
 * `portfolio_projects` has). Deleting the project or the request deletes its items; deleting the
 * value leaves the item unclassified (`ON DELETE SET NULL (category_id)`). RLS enabled and forced,
 * policy `portfolio_cost_items_tenant_isolation` (USING and WITH CHECK). The columns have defaults
 * and the table is new: no backfill.
 *
 * down(): the audit rows of the three labels the writes leave (`portfolio_cost_shares`,
 * `portfolio_cost_coverage`, `portfolio_cost_items`: the log of before would show them to every
 * reader of the audit log), the table, the two columns of each link and the two keys. Each count is
 * logged.
 */
const LOG_PREFIX = '[Migration] PortfolioCostLines:';
const LINK_TABLES = ['portfolio_project_opex', 'portfolio_request_opex'] as const;
const AUDIT_LABELS = ['portfolio_cost_shares', 'portfolio_cost_coverage', 'portfolio_cost_items'];

async function addUniqueKey(queryRunner: QueryRunner, table: string, name: string): Promise<void> {
  await queryRunner.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${name}') THEN
        ALTER TABLE ${table} ADD CONSTRAINT ${name} UNIQUE (tenant_id, id);
      END IF;
    END $$`);
}

export class PortfolioCostLines1856510000000 implements MigrationInterface {
  name = 'PortfolioCostLines1856510000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    for (const table of LINK_TABLES) {
      const covered = table === 'portfolio_project_opex';
      await queryRunner.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS shares jsonb NOT NULL DEFAULT '{}'::jsonb`);
      if (covered) await queryRunner.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS covered_user_ids jsonb NOT NULL DEFAULT '[]'::jsonb`);
      const check = covered ? `jsonb_typeof(shares) = 'object' AND jsonb_typeof(covered_user_ids) = 'array'` : `jsonb_typeof(shares) = 'object'`;
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${table}_cost_columns_check') THEN
            ALTER TABLE ${table} ADD CONSTRAINT ${table}_cost_columns_check CHECK (${check});
          END IF;
        END $$`);
    }
    await addUniqueKey(queryRunner, 'portfolio_requests', 'portfolio_requests_tenant_id_id_key');
    await addUniqueKey(queryRunner, 'analytics_categories', 'analytics_categories_tenant_id_id_key');
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS portfolio_cost_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        project_id uuid NULL,
        request_id uuid NULL,
        label text NOT NULL,
        category_id uuid NULL,
        amounts jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT portfolio_cost_items_one_owner CHECK ((project_id IS NULL) <> (request_id IS NULL)),
        CONSTRAINT portfolio_cost_items_label_check CHECK (length(btrim(label)) BETWEEN 1 AND 200),
        CONSTRAINT portfolio_cost_items_amounts_check CHECK (jsonb_typeof(amounts) = 'object'),
        CONSTRAINT portfolio_cost_items_project_fk FOREIGN KEY (tenant_id, project_id)
          REFERENCES portfolio_projects (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT portfolio_cost_items_request_fk FOREIGN KEY (tenant_id, request_id)
          REFERENCES portfolio_requests (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT portfolio_cost_items_category_fk FOREIGN KEY (tenant_id, category_id)
          REFERENCES analytics_categories (tenant_id, id) ON DELETE SET NULL (category_id)
      )`);
    // One index per key that deletes or clears rows, leading with its columns.
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS portfolio_cost_items_project_idx ON portfolio_cost_items (tenant_id, project_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS portfolio_cost_items_request_idx ON portfolio_cost_items (tenant_id, request_id)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS portfolio_cost_items_category_idx ON portfolio_cost_items (tenant_id, category_id)`);
    await queryRunner.query(`ALTER TABLE portfolio_cost_items ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE portfolio_cost_items FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP POLICY IF EXISTS portfolio_cost_items_tenant_isolation ON portfolio_cost_items`);
    await queryRunner.query(`
      CREATE POLICY portfolio_cost_items_tenant_isolation ON portfolio_cost_items
        USING (tenant_id = app_current_tenant())
        WITH CHECK (tenant_id = app_current_tenant())
    `);
    console.log(`${LOG_PREFIX} done in ${Date.now() - started} ms: shares on the links to a line, covered members on a project's, portfolio_cost_items ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [audit] = await queryRunner.query(`SELECT relforcerowsecurity AS forced, relrowsecurity AS enabled FROM pg_class WHERE oid = 'audit_log'::regclass`);
    await queryRunner.query(`ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY`);
    const [gone] = await queryRunner.query(
      `WITH gone AS (DELETE FROM audit_log WHERE table_name = ANY($1::text[]) RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      [AUDIT_LABELS],
    );
    if (audit?.enabled) await queryRunner.query(`ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE audit_log ${audit?.forced ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP TABLE IF EXISTS portfolio_cost_items`);
    for (const table of LINK_TABLES) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${table}_cost_columns_check`);
      await queryRunner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS covered_user_ids`);
      await queryRunner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS shares`);
    }
    await queryRunner.query(`ALTER TABLE analytics_categories DROP CONSTRAINT IF EXISTS analytics_categories_tenant_id_id_key`);
    await queryRunner.query(`ALTER TABLE portfolio_requests DROP CONSTRAINT IF EXISTS portfolio_requests_tenant_id_id_key`);
    console.log(`${LOG_PREFIX} down: ${Number(gone?.n ?? 0)} audit row(s) of the shares, covered members and entered costs deleted, `
      + `portfolio_cost_items and the columns of the links dropped`);
  }
}
