import { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger } from '../common/updated-at-trigger';

/**
 * The dormant CAPEX tables, children before parents: since lot Z1 the CAPEX lines live in the
 * `spend_*` tables (`spend_items.nature`), and nothing reads or writes these any more. Their rows
 * are copies of the lines as they were on the day of the move: a row whose line is no longer in
 * `spend_items` was deleted since by a person.
 */
const DORMANT_TABLES = [
  'application_capex_items',
  'asset_capex_items',
  'contract_capex_items',
  'portfolio_project_capex',
  'portfolio_request_capex',
  'capex_item_analytics_values',
  'capex_item_contacts',
  'capex_attachments',
  'capex_links',
  'capex_round_input_lines',
  'capex_round_inputs',
  'capex_amounts',
  'capex_allocations',
  'capex_version_totals',
  'capex_versions',
  'capex_items',
] as const;

/** The trigger functions of the dormant tables alone (their triggers go first). */
const DORMANT_FUNCTIONS = [
  'capex_allocations_budget_rev',
  'capex_amounts_version_totals',
  'capex_amounts_version_totals_truncate',
  'capex_item_analytics_values_row_version',
  'capex_round_input_lines_budget_rev',
  'capex_round_inputs_budget_rev',
  'capex_versions_budget_year_guard',
] as const;

/** The CAPEX criteria columns of `spend_items`, dimensions since lot C1, never read since. */
const RETIRED_COLUMNS = ['ppe_type', 'investment_type', 'priority'] as const;

/** Their enums, used by no other column once the dormant tables and the columns are gone. */
const RETIRED_TYPES = ['ppe_type', 'capex_investment_type', 'priority_level'] as const;

const LOG = '[Migration] DropDormantCapexTables:';

/**
 * `budget_version_totals_rebuild` without its CAPEX block, which rebuilt `capex_version_totals`
 * from `capex_amounts`: the `spend_*` block (labelled OPEX) covers the lines of both natures.
 * SECURITY DEFINER and the pinned search_path as before (a `CREATE OR REPLACE` resets the first).
 */
const REBUILD_FUNCTION = `
  CREATE OR REPLACE FUNCTION budget_version_totals_rebuild(p_tenant uuid DEFAULT NULL)
  RETURNS TABLE (scope text, tenant_id uuid, inserted bigint, corrected bigint)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
    #variable_conflict use_column
    BEGIN
      LOCK TABLE spend_amounts IN SHARE MODE;

      RETURN QUERY
      WITH expected AS (
        SELECT a.tenant_id, a.version_id, sum(coalesce(a.planned, 0)) AS planned, sum(coalesce(a.committed, 0)) AS committed, sum(coalesce(a.forecast, 0)) AS forecast, sum(coalesce(a.actual, 0)) AS actual, sum(coalesce(a.expected_landing, 0)) AS expected_landing
          FROM spend_amounts a
          JOIN spend_versions v ON v.id = a.version_id AND v.tenant_id = a.tenant_id
         WHERE (p_tenant IS NULL OR a.tenant_id = p_tenant) AND EXTRACT(YEAR FROM a.period) = v.budget_year
         GROUP BY a.tenant_id, a.version_id
      ),
      written AS (
        INSERT INTO spend_version_totals AS t (tenant_id, version_id, planned, committed, forecast, actual, expected_landing)
        SELECT tenant_id, version_id, planned, committed, forecast, actual, expected_landing FROM expected
        ON CONFLICT (version_id) DO UPDATE
           SET tenant_id = excluded.tenant_id, planned = excluded.planned, committed = excluded.committed, forecast = excluded.forecast, actual = excluded.actual, expected_landing = excluded.expected_landing, updated_at = now()
         WHERE (t.tenant_id, t.planned, t.committed, t.forecast, t.actual, t.expected_landing) IS DISTINCT FROM (excluded.tenant_id, excluded.planned, excluded.committed, excluded.forecast, excluded.actual, excluded.expected_landing)
        RETURNING t.tenant_id, (t.xmax = 0) AS inserted
      ),
      zeroed AS (
        UPDATE spend_version_totals t
           SET planned = 0, committed = 0, forecast = 0, actual = 0, expected_landing = 0, updated_at = now()
         WHERE (p_tenant IS NULL OR t.tenant_id = p_tenant)
           AND (t.planned, t.committed, t.forecast, t.actual, t.expected_landing) IS DISTINCT FROM (0, 0, 0, 0, 0)
           AND NOT EXISTS (SELECT 1 FROM expected e WHERE e.version_id = t.version_id)
        RETURNING t.tenant_id
      ),
      changes AS (
        SELECT tenant_id, inserted FROM written
        UNION ALL
        SELECT tenant_id, false FROM zeroed
      )
      SELECT 'OPEX'::text, tenant_id, count(*) FILTER (WHERE inserted), count(*) FILTER (WHERE NOT inserted)
        FROM changes GROUP BY tenant_id;
    END
  $fn$
`;

/**
 * Drops the dormant CAPEX tables (lot Z2 of the unified budget), with what only they used.
 *
 * 1. Counts the rows of each table, every tenant together, and logs one total per table (no
 *    tenant named) as found, before the drops: a later failure rolls everything back. The migration
 *    runs without `app.current_tenant` and FORCE applies to the owner, so row level security is
 *    disabled on each table before its count; the table is dropped in the same transaction,
 *    nothing to restore.
 * 2. Redefines the one live function that names a dropped table, `budget_version_totals_rebuild`.
 *    The others that say `capex` name the labels kept: the task type `capex_item`, the search
 *    entry type `capex_items` (`search_index_refresh_capex_items` reads `spend_items`).
 * 3. Drops the triggers and policies of the tables, the trigger functions only they used, then the
 *    tables, children first. Never `CASCADE`: an object of another table that still depends on
 *    one of them (a key, a view, a trigger) makes the migration fail instead of vanishing.
 * 4. Drops the CAPEX criteria columns of `spend_items` and their enums, then the default of
 *    `spend_items.nature`: every insert names the nature (NOT NULL and its check stay).
 *
 * Rerun-safe: every step skips what is already gone. down() refuses: the way back is the backup
 * taken before the upgrade.
 */
export class DropDormantCapexTables1856470000000 implements MigrationInterface {
  name = 'DropDormantCapexTables1856470000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const present: Array<{ name: string }> = await queryRunner.query(
      `SELECT c.relname::text AS name FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
      [DORMANT_TABLES],
    );
    const tables = DORMANT_TABLES.filter((table) => present.some((row) => row.name === table));

    let total = 0;
    for (const table of tables) {
      await queryRunner.query(`ALTER TABLE public.${table} DISABLE ROW LEVEL SECURITY`);
      const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM public.${table}`);
      total += n;
      console.log(`${LOG} ${table}: ${n} row(s) found`);
    }
    console.log(tables.length === 0
      ? `${LOG} no dormant CAPEX table left, nothing to drop`
      : `${LOG} ${tables.length} table(s) found, ${total} row(s) in all, to drop`);

    await queryRunner.query(REBUILD_FUNCTION);

    if (tables.length > 0) {
      const triggers: Array<{ table: string; name: string }> = await queryRunner.query(
        `SELECT c.relname::text AS table, t.tgname::text AS name
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname = ANY($1::text[])
          ORDER BY 1, 2`,
        [tables],
      );
      for (const trigger of triggers) await queryRunner.query(`DROP TRIGGER IF EXISTS "${trigger.name}" ON public.${trigger.table}`);
      const policies: Array<{ table: string; name: string }> = await queryRunner.query(
        `SELECT tablename::text AS table, policyname::text AS name FROM pg_policies
          WHERE schemaname = 'public' AND tablename = ANY($1::text[]) ORDER BY 1, 2`,
        [tables],
      );
      for (const policy of policies) await queryRunner.query(`DROP POLICY IF EXISTS "${policy.name}" ON public.${policy.table}`);
    }
    for (const fn of DORMANT_FUNCTIONS) await queryRunner.query(`DROP FUNCTION IF EXISTS public.${fn}()`);
    for (const table of tables) await queryRunner.query(`DROP TABLE IF EXISTS public.${table}`);

    // The modification date trigger's WHEN names every column: placed again without the three.
    const dropped = await dropUpdatedAtTriggers(queryRunner, ['spend_items']);
    for (const column of RETIRED_COLUMNS) await queryRunner.query(`ALTER TABLE spend_items DROP COLUMN IF EXISTS ${column}`);
    if (dropped.length > 0) await syncUpdatedAtTrigger(queryRunner, 'spend_items');
    for (const type of RETIRED_TYPES) await queryRunner.query(`DROP TYPE IF EXISTS public.${type}`);

    await queryRunner.query(`ALTER TABLE spend_items ALTER COLUMN nature DROP DEFAULT`);
  }

  public async down(): Promise<void> {
    throw new Error('DropDormantCapexTables1856470000000 cannot be reverted: restore the backup taken before the upgrade.');
  }
}
