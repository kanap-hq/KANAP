// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { DropDormantCapexTables1856470000000 } from '../../migrations/1856470000000-drop-dormant-capex-tables';
import { applyPerson, EXPECTED, seed } from '../../data-access/__tests__/data-access-line-seed';
import { PgClient, roleExists, sorted } from '../../data-access/__tests__/data-access-test-helpers';

/**
 * Migration 1856470000000 on a database of before it, in a rolled-back transaction: the sixteen
 * dormant CAPEX tables are rebuilt (keys between them, forced row level security, their tenant
 * policy, a trigger on each of their own functions) with rows of two tenants, with the three CAPEX
 * criteria columns and their enums on `spend_items`, the default of `nature`, and the totals
 * rebuild still reading `capex_amounts`.
 *
 * The migration counts the rows of each table every tenant together (no tenant named in the log),
 * then drops it all; the `spend_*` rows of both tenants are intact; the totals rebuild, the search
 * refresh of a CAPEX line and a read under data-scoped access still work. Rerun, it does nothing
 * and raises nothing. down() refuses.
 */

/** Each dormant table with its parent (null: under the tenant only). */
const DORMANT: ReadonlyArray<[string, string | null]> = [
  ['capex_items', null],
  ['capex_versions', 'capex_items'],
  ['capex_amounts', 'capex_versions'],
  ['capex_allocations', 'capex_versions'],
  ['capex_version_totals', 'capex_versions'],
  ['capex_round_inputs', 'capex_versions'],
  ['capex_round_input_lines', 'capex_round_inputs'],
  ['capex_item_analytics_values', 'capex_items'],
  ['capex_item_contacts', 'capex_items'],
  ['capex_attachments', 'capex_items'],
  ['capex_links', 'capex_items'],
  ['application_capex_items', 'capex_items'],
  ['asset_capex_items', 'capex_items'],
  ['contract_capex_items', 'capex_items'],
  ['portfolio_project_capex', 'capex_items'],
  ['portfolio_request_capex', 'capex_items'],
];
const TABLES = DORMANT.map(([table]) => table);
const OWN_FUNCTIONS = [
  'capex_allocations_budget_rev',
  'capex_amounts_version_totals',
  'capex_amounts_version_totals_truncate',
  'capex_item_analytics_values_row_version',
  'capex_round_input_lines_budget_rev',
  'capex_round_inputs_budget_rev',
  'capex_versions_budget_year_guard',
];
const TYPES = ['ppe_type', 'capex_investment_type', 'priority_level'];
const YEAR = 2031;

type Tenant = { id: string; slug: string; opexLine: string; capexLine: string; version: string };

function clientOf(runner: QueryRunner): PgClient {
  return { query: async (sql: string, params?: unknown[]) => ({ rows: await runner.query(sql, params as any[]) }) } as unknown as PgClient;
}

async function setTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

/** The schema of before the migration, inside the caller's transaction. */
async function rebuildSchemaOfBefore(runner: QueryRunner) {
  await runner.query(`CREATE TYPE ppe_type AS ENUM ('hardware', 'software')`);
  await runner.query(`CREATE TYPE capex_investment_type AS ENUM ('replacement', 'capacity')`);
  await runner.query(`CREATE TYPE priority_level AS ENUM ('high', 'medium')`);
  await runner.query(
    `ALTER TABLE spend_items ADD COLUMN ppe_type ppe_type, ADD COLUMN investment_type capex_investment_type, ADD COLUMN priority priority_level`,
  );
  await runner.query(`ALTER TABLE spend_items ALTER COLUMN nature SET DEFAULT 'opex'`);
  for (const [table, parent] of DORMANT) {
    const criteria = table === 'capex_items' ? ', ppe_type ppe_type, investment_type capex_investment_type, priority priority_level' : '';
    const parentKey = parent ? `, parent_id uuid NOT NULL REFERENCES ${parent}(id)` : '';
    await runner.query(
      `CREATE TABLE ${table} (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id)${parentKey}${criteria})`,
    );
    await runner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
    await runner.query(
      `CREATE POLICY ${table}_tenant_isolation ON ${table} USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())`,
    );
  }
  for (const fn of OWN_FUNCTIONS) {
    await runner.query(`CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN RETURN NULL; END $fn$`);
    await runner.query(`CREATE TRIGGER ${fn}_trigger AFTER INSERT ON capex_items FOR EACH STATEMENT EXECUTE FUNCTION ${fn}()`);
  }
  // The totals rebuild of before also locked (and rebuilt) the CAPEX amounts.
  const [{ def }] = await runner.query(`SELECT pg_get_functiondef('budget_version_totals_rebuild(uuid)'::regprocedure) AS def`);
  const lock = 'LOCK TABLE spend_amounts IN SHARE MODE';
  assert.ok(def.includes(lock), 'the rebuild locks the amounts');
  await runner.query(def.replace(lock, 'LOCK TABLE capex_amounts, spend_amounts IN SHARE MODE'));
}

/** A tenant with an OPEX and a CAPEX line in spend_*, a version and a month, and `dormantRows` rows per dormant table. */
async function seedTenant(runner: QueryRunner, tag: string, dormantRows: number): Promise<Tenant> {
  const id = randomUUID();
  const slug = `ddc-${tag}-${id.slice(0, 8)}`;
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [id, slug, `Dormant CAPEX ${tag}`],
  );
  await setTenant(runner, id);
  const [opex] = await runner.query(
    `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number)
     VALUES ($1, 'opex', 'Licences', 'EUR', '${YEAR}-01-01', 1) RETURNING id`,
    [id],
  );
  const [capex] = await runner.query(
    `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number, legacy_number)
     VALUES ($1, 'capex', 'Servers ${tag}', 'EUR', '${YEAR}-01-01', 2, 'CPX-1') RETURNING id`,
    [id],
  );
  const [version] = await runner.query(
    `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, input_grain, as_of_date, budget_year, allocation_method)
     VALUES ($1, $2, 'Budget', 'monthly', '${YEAR}-01-01', ${YEAR}, 'default') RETURNING id`,
    [id, capex.id],
  );
  await runner.query(
    `INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, '${YEAR}-03-01', 123)`,
    [id, version.id],
  );
  for (let n = 0; n < dormantRows; n++) {
    const ids: Record<string, string> = {};
    for (const [table, parent] of DORMANT) {
      const [row] = parent
        ? await runner.query(`INSERT INTO ${table} (tenant_id, parent_id) VALUES ($1, $2) RETURNING id`, [id, ids[parent]])
        : await runner.query(`INSERT INTO ${table} (tenant_id, ppe_type) VALUES ($1, 'hardware') RETURNING id`, [id]);
      ids[table] = row.id;
    }
  }
  return { id, slug, opexLine: opex.id, capexLine: capex.id, version: version.id };
}

/** Runs a write that the database must refuse with `code` (and `constraint`), inside a savepoint. */
async function refuses(runner: QueryRunner, write: () => Promise<unknown>, code: string, constraint: string | null, what: string) {
  await runner.query('SAVEPOINT refused');
  try {
    await assert.rejects(write(), (error: any) => {
      assert.equal(error.code, code, `${what}: ${error.message}`);
      if (constraint) assert.equal(error.constraint, constraint, what);
      return true;
    }, what);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT refused');
  }
}

async function runMigration(runner: QueryRunner): Promise<string[]> {
  const logged: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    await new DropDormantCapexTables1856470000000().up(runner);
  } finally {
    console.log = log;
  }
  return logged;
}

async function schemaState(runner: QueryRunner) {
  const [state] = await runner.query(
    `SELECT
       (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1::text[])) AS tables,
       (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY($2::text[])) AS functions,
       (SELECT count(*)::int FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typname = ANY($3::text[])) AS types,
       (SELECT count(*)::int FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'spend_items' AND column_name IN ('ppe_type', 'investment_type', 'priority')) AS columns,
       (SELECT column_default FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'spend_items' AND column_name = 'nature') AS nature_default,
       (SELECT is_nullable FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'spend_items' AND column_name = 'nature') AS nature_nullable,
       (SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'spend_items'::regclass AND conname = 'spend_items_nature_check') AS nature_check,
       (SELECT count(*)::int FROM pg_trigger WHERE tgrelid = 'spend_items'::regclass AND tgname = 'spend_items_updated_at') AS updated_at_trigger`,
    [TABLES, OWN_FUNCTIONS, TYPES],
  );
  return state;
}

const AFTER = {
  tables: 0, functions: 0, types: 0, columns: 0, nature_default: null, nature_nullable: 'NO', nature_check: 1, updated_at_trigger: 1,
};

async function testDropsTheDormantTablesAndKeepsTheLines() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await rebuildSchemaOfBefore(runner);
    const a = await seedTenant(runner, 'a', 2);
    const b = await seedTenant(runner, 'b', 1);
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);

    const logged = await runMigration(runner);
    for (const table of TABLES) {
      assert.ok(logged.includes(`[Migration] DropDormantCapexTables: ${table}: 3 row(s) found`), `${table} counted, both tenants together`);
    }
    assert.ok(logged.includes('[Migration] DropDormantCapexTables: 16 table(s) found, 48 row(s) in all, to drop'), logged.join('\n'));
    for (const t of [a, b]) {
      assert.ok(!logged.some((line) => line.includes(t.id) || line.includes(t.slug)), 'no tenant named in the log');
    }
    assert.deepEqual(await schemaState(runner), AFTER, 'tables, functions, enums, columns and default are gone');

    // Without the default, NOT NULL and the check are the only guards of the nature.
    await setTenant(runner, a.id);
    const insertLine = (columns: string, values: string) => runner.query(
      `INSERT INTO spend_items (tenant_id, product_name, currency, effective_start, item_number${columns})
       VALUES ($1, 'Refused', 'EUR', '${YEAR}-01-01', 9${values})`,
      [a.id],
    );
    await refuses(runner, () => insertLine('', ''), '23502', null, 'a line without a nature');
    await refuses(runner, () => insertLine(', nature', ", 'both'"), '23514', 'spend_items_nature_check', 'a nature outside the list');
    await refuses(runner, () => insertLine(', nature, legacy_number', ", 'capex', 'CPX-1'"), '23505', 'uq_spend_items_tenant_legacy_number', 'a legacy number twice in a tenant');

    for (const t of [a, b]) {
      await setTenant(runner, t.id);
      const [lines] = await runner.query(
        `SELECT count(*)::int AS n, (SELECT planned::text FROM spend_amounts WHERE tenant_id = $1 AND version_id = $2) AS planned
           FROM spend_items WHERE tenant_id = $1 AND nature IN ('opex', 'capex')`,
        [t.id, t.version],
      );
      assert.deepEqual({ ...lines }, { n: 2, planned: '123.00' }, 'the lines of each tenant are intact');
    }

    // The totals rebuild, redefined without the CAPEX tables.
    await setTenant(runner, a.id);
    await runner.query(`UPDATE spend_version_totals SET planned = 0 WHERE version_id = $1`, [a.version]);
    const report = await runner.query(
      `SELECT scope, inserted::int, corrected::int FROM budget_version_totals_rebuild($1)`,
      [a.id],
    );
    assert.deepEqual(report.map((row: any) => ({ ...row })), [{ scope: 'OPEX', inserted: 0, corrected: 1 }], 'the rebuild repairs the totals');
    const [totals] = await runner.query(`SELECT planned::text AS planned FROM spend_version_totals WHERE version_id = $1`, [a.version]);
    assert.equal(totals.planned, '123.00', 'the version total again');
    const [rebuild] = await runner.query(
      `SELECT prosecdef, proconfig::text AS config, prosrc ~ 'capex' AS names_capex FROM pg_proc WHERE oid = 'budget_version_totals_rebuild(uuid)'::regprocedure`,
    );
    assert.deepEqual({ ...rebuild }, { prosecdef: true, config: '{"search_path=public, pg_temp"}', names_capex: false }, 'SECURITY DEFINER and search_path kept');

    // The search entry of a CAPEX line (type capex_items, read from spend_items).
    await runner.query(`DELETE FROM search_index WHERE tenant_id = $1 AND entity_id = $2`, [a.id, a.capexLine]);
    await runner.query(`SELECT search_index_refresh_budget_lines('spend_items', $1, ARRAY[$2]::uuid[])`, [a.id, a.capexLine]);
    const entries = await runner.query(`SELECT entity_type, label FROM search_index WHERE tenant_id = $1 AND entity_id = $2`, [a.id, a.capexLine]);
    assert.deepEqual(entries.map((row: any) => ({ ...row })), [{ entity_type: 'capex_items', label: 'Servers a' }], 'the CAPEX line is indexed again');

    // A read under data-scoped access (the reference example of the line policies).
    if (await roleExists(clientOf(runner))) {
      await runner.query('SAVEPOINT limited_read');
      const s = await seed(clientOf(runner));
      assert.equal(await applyPerson(clientOf(runner), s.persons.paul), 'limited');
      const read = await runner.query(`SELECT id FROM spend_items WHERE tenant_id = $1`, [s.tenantId]);
      assert.deepEqual(sorted(read.map((row: any) => row.id)), sorted(EXPECTED.paul.readable.map((label) => s.lines[label])), 'Paul reads the lines of his group');
      await runner.query('ROLLBACK TO SAVEPOINT limited_read');
    } else if (process.env.CI) {
      throw new Error('role kanap_data_limited is missing');
    }

    // Rerun: nothing left to do, nothing raised.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    const rerun = await runMigration(runner);
    assert.deepEqual(rerun, ['[Migration] DropDormantCapexTables: no dormant CAPEX table left, nothing to drop'], 'the rerun does nothing');
    assert.deepEqual(await schemaState(runner), AFTER, 'the rerun leaves the schema as it is');

    await assert.rejects(new DropDormantCapexTables1856470000000().down(), /restore the backup taken before the upgrade/);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testDropsTheDormantTablesAndKeepsTheLines();
  } finally {
    await dataSource.destroy();
  }
  console.log('drop-dormant-capex-tables-migration.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
