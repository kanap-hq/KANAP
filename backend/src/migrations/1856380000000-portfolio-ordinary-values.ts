import { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

/**
 * The sources, categories, task types and teams an older version marked as shipped (`is_system`)
 * become ordinary values: they are deleted like any other once nothing uses them. The services no
 * longer refuse a value for its mark, and nothing creates a marked value any more; this repairs
 * the rows already marked (sources and categories from 1772000000000, teams from 1798000000000,
 * the "Task" type from 1809000000000).
 *
 * Left alone: the contract types (`portfolio_employment_types`), whose four shipped types stay
 * built in (a new contributor's default type is read from the mark), the streams (no mark), and
 * the phase templates (their mark no longer changes anything).
 *
 * One statement per table, every tenant at once, with RLS disabled around it (migrations run
 * without `app.current_tenant`). `updated_at` is not written (no trigger on these tables) and no
 * audit row is written. Counts are logged per tenant and table. A rerun finds nothing to repair.
 * `down()` does nothing: which values were shipped is no longer known, and the snapshot taken
 * before the deploy is the way back.
 */

const TABLES = ['portfolio_sources', 'portfolio_categories', 'portfolio_task_types', 'portfolio_teams'] as const;
const PREFIX = '[Migration] PortfolioOrdinaryValues:';

export class PortfolioOrdinaryValues1856380000000 implements MigrationInterface {
  name = 'PortfolioOrdinaryValues1856380000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    let repaired = 0;
    await withRlsDisabled(queryRunner, TABLES, async () => {
      for (const table of TABLES) {
        const rows: Array<{ tenant_id: string; slug: string | null; n: number }> = await queryRunner.query(
          `WITH changed AS (
             UPDATE ${table} SET is_system = false WHERE is_system = true RETURNING tenant_id
           )
           SELECT c.tenant_id::text AS tenant_id, t.slug, count(*)::int AS n
             FROM changed c LEFT JOIN tenants t ON t.id = c.tenant_id
            GROUP BY 1, 2
            ORDER BY 2, 1`,
        );
        for (const row of rows) {
          repaired += row.n;
          console.log(`${PREFIX} tenant ${row.slug ?? '(unknown)'} (${row.tenant_id}): ${row.n} ${table}`);
        }
      }
    });
    if (repaired === 0) console.log(`${PREFIX} nothing to repair`);
  }

  public async down(): Promise<void> {
    // Nothing: which values were shipped is no longer known.
  }
}
