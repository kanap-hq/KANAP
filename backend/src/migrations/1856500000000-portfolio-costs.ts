import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The costs of the portfolio: the table of the daily rates, and the four shipped roles of the `portfolio_costs` right for every
 * existing organisation (`BUILT_IN_ROLES` in `tenants.service.ts` gives them to new ones), one per
 * level. Nobody receives them: the Administrator holds every right by its name.
 *
 * Idempotent: a role of that name already there is kept (a custom role of the same name is never
 * made built-in nor given the right), and the right of a built-in one is set to its level again.
 * `tenants` is the global registry (no RLS), so the cross-tenant SELECT reads every organisation;
 * the RLS of `roles` and `role_permissions` is lifted around the writes and put back as found.
 *
 * `portfolio_cost_rates`: a daily rate for a contract type (`employment_type_id`) or for one
 * person (`user_id`, a person of the same tenant by the composite key), exactly one of the two
 * (CHECK), one per target and tenant (two unique keys), no fiscal year. `daily_rate` is an
 * amount of the reporting currency, 0 or more; no row for a person means they take their type's
 * rate, 0 that their days are not valued. Deleting the type or the person deletes the rate. RLS
 * enabled and forced, policy `portfolio_cost_rates_tenant_isolation` (USING and WITH CHECK). The
 * table is new and holds nothing: no backfill. down() drops it and the roles.
 */
const ROLES: ReadonlyArray<{ name: string; description: string; level: string }> = [
  { name: 'Portfolio Costs Administrator', description: 'Full control over portfolio costs, including the daily rates of contract types and people', level: 'admin' },
  { name: 'Portfolio Costs Member', description: 'Can read portfolio costs person by person and manage the costs of projects and requests', level: 'member' },
  { name: 'Portfolio Costs Detailed Reader', description: 'Read-only access to portfolio costs, person by person, daily rates included', level: 'contributor' },
  { name: 'Portfolio Costs Reader', description: 'Read-only access to portfolio cost summaries, by contract type', level: 'reader' },
];

const LOG_PREFIX = '[Migration] PortfolioCosts:';

async function rowSecurity(queryRunner: QueryRunner, table: string): Promise<{ enabled: boolean; forced: boolean }> {
  const [row] = await queryRunner.query(
    `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = $1::regclass`,
    [table],
  );
  return { enabled: row?.enabled === true, forced: row?.forced === true };
}

/** Runs `fn` with the RLS of `tables` lifted, then puts each table back as it was found. */
async function withoutRowSecurity(queryRunner: QueryRunner, tables: string[], fn: () => Promise<void>): Promise<void> {
  const found = new Map<string, { enabled: boolean; forced: boolean }>();
  for (const table of tables) found.set(table, await rowSecurity(queryRunner, table));
  for (const table of tables) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
  try {
    await fn();
  } finally {
    for (const [table, state] of found) {
      if (state.enabled) await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE ${table} ${state.forced ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY`);
    }
  }
}

function rolesValues(): { sql: string; params: string[] } {
  const params: string[] = [];
  const rows = ROLES.map((role) => {
    params.push(role.name, role.description, role.level);
    const n = params.length;
    return `($${n - 2}::text, $${n - 1}::text, $${n}::text)`;
  });
  return { sql: `(VALUES ${rows.join(', ')}) AS v(role_name, role_description, level)`, params };
}

export class PortfolioCosts1856500000000 implements MigrationInterface {
  name = 'PortfolioCosts1856500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS portfolio_cost_rates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        employment_type_id uuid NULL REFERENCES portfolio_employment_types(id) ON DELETE CASCADE,
        user_id uuid NULL,
        daily_rate numeric(12,2) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT portfolio_cost_rates_one_target CHECK ((employment_type_id IS NULL) <> (user_id IS NULL)),
        CONSTRAINT portfolio_cost_rates_daily_rate_check CHECK (daily_rate >= 0),
        CONSTRAINT portfolio_cost_rates_user_fk FOREIGN KEY (tenant_id, user_id)
          REFERENCES users (tenant_id, id) ON DELETE CASCADE,
        -- One rate per target (NULLs are distinct: the rows of the other kind never collide); the
        -- second also serves the person key and the tenant key.
        CONSTRAINT portfolio_cost_rates_employment_type_key UNIQUE (tenant_id, employment_type_id),
        CONSTRAINT portfolio_cost_rates_user_key UNIQUE (tenant_id, user_id)
      )`);
    // The delete of a contract type finds its rate by this key.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_fk_portfolio_cost_rates_employment_type_id ON portfolio_cost_rates (employment_type_id)`,
    );
    await queryRunner.query(`ALTER TABLE portfolio_cost_rates ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE portfolio_cost_rates FORCE ROW LEVEL SECURITY`);
    await queryRunner.query(`DROP POLICY IF EXISTS portfolio_cost_rates_tenant_isolation ON portfolio_cost_rates`);
    await queryRunner.query(`
      CREATE POLICY portfolio_cost_rates_tenant_isolation ON portfolio_cost_rates
        USING (tenant_id = app_current_tenant())
        WITH CHECK (tenant_id = app_current_tenant())
    `);

    const values = rolesValues();
    let rolesAdded = 0;
    let rightsWritten = 0;
    await withoutRowSecurity(queryRunner, ['roles', 'role_permissions'], async () => {
      const [{ n: added }] = await queryRunner.query(
        `WITH added AS (
           INSERT INTO roles (id, tenant_id, role_name, role_description, is_built_in, is_system, created_at, updated_at)
           SELECT gen_random_uuid(), t.id, v.role_name, v.role_description, true, false, now(), now()
             FROM tenants t
            CROSS JOIN ${values.sql}
            WHERE t.deleted_at IS NULL
           ON CONFLICT (tenant_id, role_name) DO NOTHING
           RETURNING 1
         ) SELECT count(*)::int AS n FROM added`,
        values.params,
      );
      rolesAdded = added;
      // The right of each built-in role, at its level, as a row of the role's own tenant.
      const [{ n: written }] = await queryRunner.query(
        `WITH written AS (
           INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at)
           SELECT gen_random_uuid(), r.tenant_id, r.id, 'portfolio_costs', v.level, now(), now()
             FROM roles r
             JOIN ${values.sql} ON v.role_name = r.role_name
            WHERE r.is_built_in = true
           ON CONFLICT (role_id, resource) DO UPDATE
             SET level = EXCLUDED.level, tenant_id = EXCLUDED.tenant_id, updated_at = now()
             WHERE role_permissions.level IS DISTINCT FROM EXCLUDED.level
                OR role_permissions.tenant_id IS DISTINCT FROM EXCLUDED.tenant_id
           RETURNING 1
         ) SELECT count(*)::int AS n FROM written`,
        values.params,
      );
      rightsWritten = written;
    });
    console.log(`${LOG_PREFIX} done in ${Date.now() - started} ms: portfolio_cost_rates ready, ${rolesAdded} shipped role(s) added, ${rightsWritten} portfolio_costs right(s) written`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const names = ROLES.map((role) => role.name);
    await queryRunner.query(`DROP TABLE IF EXISTS portfolio_cost_rates`);
    await withoutRowSecurity(queryRunner, ['roles', 'role_permissions'], async () => {
      // Every row of the right, on any role: the right no longer exists before this migration.
      await queryRunner.query(`DELETE FROM role_permissions WHERE resource = 'portfolio_costs'`);
      // user_roles references roles(id) ON DELETE CASCADE: the assignments go with the roles.
      await queryRunner.query(`DELETE FROM roles WHERE is_built_in = true AND role_name = ANY($1::text[])`, [names]);
    });
  }
}
