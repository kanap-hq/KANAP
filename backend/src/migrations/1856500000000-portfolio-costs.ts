import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The costs of the portfolio: the table of the daily rates, and the `portfolio_costs` right.
 *
 * `portfolio_cost_rates`: a daily rate for a contract type (`employment_type_id`) or for one
 * person (`user_id`), exactly one of the two (CHECK), one per target and tenant (two unique keys),
 * no fiscal year. Both keys are composite with `tenant_id`, so a rate never names a type or a
 * person of another organisation: `portfolio_employment_types` gains the unique key
 * `(tenant_id, id)` they reference (as `users` has). `daily_rate` is an amount of the reporting
 * currency, 0 or more; no row for a person means they take their type's rate, 0 that their days
 * are not valued. Deleting the type or the person deletes the rate. RLS enabled and forced, policy
 * `portfolio_cost_rates_tenant_isolation` (USING and WITH CHECK). The table is new and holds
 * nothing: no backfill.
 *
 * The right, for every existing organisation (`BUILT_IN_ROLES` and the Administrator's rights in
 * `tenants.service.ts` / `roles.service.ts` cover new ones): the four shipped roles, one per level,
 * which nobody receives; and `portfolio_costs:admin` on each Administrator role (recognised by its
 * name as PermissionGuard does), so that the Roles screen and the assistant read the right the
 * guard already gives it.
 *
 * Idempotent: a role of that name already there is kept (a custom role of the same name is never
 * made built-in nor given the right), and the right of a built-in role or an Administrator is set
 * to its level again. `tenants` is the global registry (no RLS), so the cross-tenant SELECT reads
 * every organisation; the RLS of the tables written is lifted around the writes and put back as
 * found (not after a failed statement: the rollback restores it).
 *
 * down(): the persons whose main role is one of the four roles take another role of theirs as main
 * role (`users.role_id` and `user_roles.is_primary`), else the Contact role (the right they held
 * no longer exists), as the Roles screen never deletes a role a person holds; then the rows of the right, the four roles, the audit rows of the daily
 * rates (the log of before would show them to every organization reader), the table and the key
 * of the contract types. Each count is logged.
 */
const ROLES: ReadonlyArray<{ name: string; description: string; level: string }> = [
  { name: 'Portfolio Costs Administrator', description: 'Full control over portfolio costs, including the daily costs of contract types and people', level: 'admin' },
  { name: 'Portfolio Costs Member', description: 'Can read portfolio costs person by person and manage the costs of projects and requests', level: 'member' },
  { name: 'Portfolio Costs Detailed Reader', description: 'Read-only access to portfolio costs, person by person, daily costs included', level: 'contributor' },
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

/**
 * Runs `fn` with the RLS of `tables` lifted, then puts each table back as it was found. When `fn`
 * fails, its error is thrown as it is: the transaction is aborted, and its rollback restores the
 * row security.
 */
async function withoutRowSecurity(queryRunner: QueryRunner, tables: string[], fn: () => Promise<void>): Promise<void> {
  const found = new Map<string, { enabled: boolean; forced: boolean }>();
  for (const table of tables) found.set(table, await rowSecurity(queryRunner, table));
  for (const table of tables) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
  await fn();
  for (const [table, state] of found) {
    if (state.enabled) await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE ${table} ${state.forced ? 'FORCE' : 'NO FORCE'} ROW LEVEL SECURITY`);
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

/** The count a `WITH x AS (... RETURNING 1) SELECT count(*)` statement answers. */
async function counted(queryRunner: QueryRunner, sql: string, params: unknown[] = []): Promise<number> {
  const [row] = await queryRunner.query(sql, params);
  return Number(row?.n ?? 0);
}

export class PortfolioCosts1856500000000 implements MigrationInterface {
  name = 'PortfolioCosts1856500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'portfolio_employment_types_tenant_id_id_key') THEN
          ALTER TABLE portfolio_employment_types ADD CONSTRAINT portfolio_employment_types_tenant_id_id_key UNIQUE (tenant_id, id);
        END IF;
      END $$`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS portfolio_cost_rates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        employment_type_id uuid NULL,
        user_id uuid NULL,
        daily_rate numeric(12,2) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT portfolio_cost_rates_one_target CHECK ((employment_type_id IS NULL) <> (user_id IS NULL)),
        CONSTRAINT portfolio_cost_rates_daily_rate_check CHECK (daily_rate >= 0),
        CONSTRAINT portfolio_cost_rates_employment_type_fk FOREIGN KEY (tenant_id, employment_type_id)
          REFERENCES portfolio_employment_types (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT portfolio_cost_rates_user_fk FOREIGN KEY (tenant_id, user_id)
          REFERENCES users (tenant_id, id) ON DELETE CASCADE,
        -- One rate per target (NULLs are distinct: the rows of the other kind never collide); they
        -- also serve the two keys and the tenant key.
        CONSTRAINT portfolio_cost_rates_employment_type_key UNIQUE (tenant_id, employment_type_id),
        CONSTRAINT portfolio_cost_rates_user_key UNIQUE (tenant_id, user_id)
      )`);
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
    let administrators = 0;
    await withoutRowSecurity(queryRunner, ['roles', 'role_permissions'], async () => {
      rolesAdded = await counted(queryRunner,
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
      // The right of each built-in role, at its level, as a row of the role's own tenant.
      rightsWritten = await counted(queryRunner,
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
      // Each Administrator role holds every right at admin (`ensureAdministratorPermissions`).
      administrators = await counted(queryRunner,
        `WITH written AS (
           INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at)
           SELECT gen_random_uuid(), r.tenant_id, r.id, 'portfolio_costs', 'admin', now(), now()
             FROM roles r
            WHERE lower(r.role_name) = 'administrator'
           ON CONFLICT (role_id, resource) DO UPDATE
             SET level = 'admin', tenant_id = EXCLUDED.tenant_id, updated_at = now()
             WHERE role_permissions.level IS DISTINCT FROM 'admin'
                OR role_permissions.tenant_id IS DISTINCT FROM EXCLUDED.tenant_id
           RETURNING 1
         ) SELECT count(*)::int AS n FROM written`,
      );
    });
    console.log(`${LOG_PREFIX} done in ${Date.now() - started} ms: portfolio_cost_rates ready, ${rolesAdded} shipped role(s) added, `
      + `${rightsWritten} portfolio_costs right(s) written, ${administrators} Administrator role(s) given portfolio_costs:admin`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const names = ROLES.map((role) => role.name);
    let moved = 0;
    let contacts = 0;
    let rights = 0;
    let roles = 0;
    let auditRows = 0;
    await withoutRowSecurity(queryRunner, ['users', 'user_roles', 'roles', 'role_permissions', 'audit_log'], async () => {
      // The persons move one organisation at a time, under its tenant: the search index the update
      // of a person maintains is written under row level security.
      const tenants: Array<{ id: string }> = await queryRunner.query(
        `SELECT DISTINCT u.tenant_id::text AS id FROM users u JOIN roles r ON r.id = u.role_id
          WHERE r.is_built_in = true AND r.role_name = ANY($1::text[]) ORDER BY 1`,
        [names],
      );
      for (const tenant of tenants) {
        await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
        // A person whose main role is one of the four takes another role of theirs (the earliest)...
        moved += await counted(queryRunner,
          `WITH costs AS (SELECT id FROM roles WHERE tenant_id = $2 AND is_built_in = true AND role_name = ANY($1::text[])),
           other AS (
             SELECT DISTINCT ON (ur.user_id) ur.user_id, ur.role_id
               FROM user_roles ur
               JOIN users u ON u.id = ur.user_id AND u.tenant_id = $2 AND u.role_id IN (SELECT id FROM costs)
              WHERE ur.role_id NOT IN (SELECT id FROM costs)
              ORDER BY ur.user_id, ur.created_at, ur.role_id
           ),
           moved AS (UPDATE users u SET role_id = o.role_id FROM other o WHERE u.id = o.user_id RETURNING u.id, u.role_id),
           marked AS (
             UPDATE user_roles ur SET is_primary = true FROM moved m WHERE ur.user_id = m.id AND ur.role_id = m.role_id RETURNING 1
           )
           SELECT count(*)::int AS n FROM moved`,
          [names, tenant.id],
        );
        // ... else the Contact role of their organisation: the costs right they held is gone.
        contacts += await counted(queryRunner,
          `WITH costs AS (SELECT id FROM roles WHERE tenant_id = $2 AND is_built_in = true AND role_name = ANY($1::text[])),
           moved AS (
             UPDATE users u SET role_id = c.id
               FROM roles c
              WHERE u.tenant_id = $2 AND u.role_id IN (SELECT id FROM costs)
                AND c.tenant_id = u.tenant_id AND c.is_system = true AND lower(c.role_name) = 'contact'
             RETURNING u.id, u.role_id, u.tenant_id
           ),
           assigned AS (
             INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary)
             SELECT tenant_id, id, role_id, true FROM moved
             ON CONFLICT (user_id, role_id) DO UPDATE SET is_primary = true
             RETURNING 1
           )
           SELECT count(*)::int AS n FROM moved`,
          [names, tenant.id],
        );
      }
      if (tenants.length > 0) await queryRunner.query(`SELECT set_config('app.current_tenant', '', true)`);
      // Every row of the right, on any role: the right no longer exists before this migration.
      rights = await counted(queryRunner,
        `WITH gone AS (DELETE FROM role_permissions WHERE resource = 'portfolio_costs' RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      );
      // user_roles references roles(id) ON DELETE CASCADE: the extra assignments go with the roles.
      roles = await counted(queryRunner,
        `WITH gone AS (DELETE FROM roles WHERE is_built_in = true AND role_name = ANY($1::text[]) RETURNING 1) SELECT count(*)::int AS n FROM gone`,
        [names],
      );
      auditRows = await counted(queryRunner,
        `WITH gone AS (DELETE FROM audit_log WHERE table_name = 'portfolio_cost_rates' RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      );
    });
    await queryRunner.query(`DROP TABLE IF EXISTS portfolio_cost_rates`);
    await queryRunner.query(`ALTER TABLE portfolio_employment_types DROP CONSTRAINT IF EXISTS portfolio_employment_types_tenant_id_id_key`);
    console.log(`${LOG_PREFIX} down: ${moved} person(s) moved to another role of theirs, ${contacts} to the Contact role, `
      + `${rights} portfolio_costs right(s) and ${roles} shipped role(s) deleted, ${auditRows} audit row(s) of the daily rates deleted`);
  }
}
