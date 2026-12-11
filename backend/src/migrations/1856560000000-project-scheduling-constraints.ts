import { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger, withUpdatedAtTriggersDisabled } from '../common/updated-at-trigger';

const LOG = '[migration 1856560000000 project-scheduling-constraints]';

/**
 * The constraints a project sets on its schedule:
 * - `portfolio_projects.deadline date NULL`: the date the project must be delivered by;
 * - `portfolio_projects.not_before date NULL`: the project starts no earlier than this date;
 * - the default of `scheduling_mode` becomes `collaborative` (the team works on the project
 *   together), where it was `independent` (each contributor on their own).
 *
 * The projects still in `independent` move to `collaborative`, except those whose mode a person
 * changed: an `update` row of `audit_log` whose mode differs before and after. Those keep their
 * value, whichever it is. A project created with `independent` and never changed reads as the old
 * default. The audit log is read tenant by tenant, under its own row level security
 * (`app.current_tenant`, as migration 1856277000000), so that the search index triggers of the
 * update write in the project's tenant. The move changes nothing a person entered: it runs with
 * the modification date trigger disabled and writes no audit row.
 *
 * Rerun-safe: the columns are added once (`IF NOT EXISTS`), and the move runs only while the
 * column default is still `independent`, then the default changes. The date trigger is placed again
 * so that its `WHEN` compares the new columns.
 *
 * down() drops the two columns and puts the default back to `independent`; the projects moved keep
 * `collaborative` (nothing records which ones moved).
 */
export class ProjectSchedulingConstraints1856560000000 implements MigrationInterface {
  name = 'ProjectSchedulingConstraints1856560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE portfolio_projects ADD COLUMN IF NOT EXISTS deadline date NULL`);
    await queryRunner.query(`ALTER TABLE portfolio_projects ADD COLUMN IF NOT EXISTS not_before date NULL`);

    const [column]: Array<{ column_default: string | null }> = await queryRunner.query(
      `SELECT column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'portfolio_projects' AND column_name = 'scheduling_mode'`,
    );
    if (column && /^'independent'/.test(column.column_default ?? '')) {
      const [{ found }]: Array<{ found: string | null }> = await queryRunner.query(
        `SELECT current_setting('app.current_tenant', true) AS found`,
      );
      const tenants: Array<{ id: string }> = await queryRunner.query(`SELECT id FROM tenants ORDER BY created_at ASC, id ASC`);
      let switched = 0;
      let kept = 0;
      // No `finally`: after a failed statement the transaction is aborted, a reset would fail in turn
      // and hide the cause; the setting is transaction-local and leaves with the rolled back transaction.
      await withUpdatedAtTriggersDisabled(queryRunner, ['portfolio_projects'], async () => {
        for (const tenant of tenants) {
          await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
          const [counts]: Array<{ switched: number; kept: number }> = await queryRunner.query(
            `WITH chosen AS (
               SELECT DISTINCT record_id FROM audit_log
                WHERE tenant_id = $1 AND table_name = 'portfolio_projects' AND action = 'update' AND record_id IS NOT NULL
                  AND before_json->>'scheduling_mode' IS DISTINCT FROM after_json->>'scheduling_mode'
             ), changed AS (
               UPDATE portfolio_projects p SET scheduling_mode = 'collaborative'
                WHERE p.tenant_id = $1 AND p.scheduling_mode = 'independent'
                  AND NOT EXISTS (SELECT 1 FROM chosen c WHERE c.record_id = p.id)
               RETURNING 1
             )
             SELECT (SELECT count(*) FROM changed)::int AS switched,
                    (SELECT count(*) FROM portfolio_projects p JOIN chosen c ON c.record_id = p.id WHERE p.tenant_id = $1)::int AS kept`,
            [tenant.id],
          );
          switched += counts.switched;
          kept += counts.kept;
        }
      });
      await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);
      await queryRunner.query(`ALTER TABLE portfolio_projects ALTER COLUMN scheduling_mode SET DEFAULT 'collaborative'`);
      console.log(`${LOG} ${switched} project(s) moved to collaborative, ${kept} kept as a person set them, in ${tenants.length} tenant(s)`);
    }

    await syncUpdatedAtTrigger(queryRunner, 'portfolio_projects');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE portfolio_projects ALTER COLUMN scheduling_mode SET DEFAULT 'independent'`);
    // The trigger's WHEN names the columns: PostgreSQL refuses to drop them while the trigger stands.
    const dropped = await dropUpdatedAtTriggers(queryRunner, ['portfolio_projects']);
    await queryRunner.query(`ALTER TABLE portfolio_projects DROP COLUMN IF EXISTS not_before`);
    await queryRunner.query(`ALTER TABLE portfolio_projects DROP COLUMN IF EXISTS deadline`);
    if (dropped.length > 0) await syncUpdatedAtTrigger(queryRunner, 'portfolio_projects');
  }
}
