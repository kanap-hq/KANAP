import type { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger, withUpdatedAtTriggersDisabled } from '../common/updated-at-trigger';

/**
 * The type of an interface (`interfaces.interface_type`, a code of the tenant's `interfaceTypes`
 * list) and an optional data category: both are null when not set.
 *
 * A blank data category becomes null, the only form of "not set", tenant by tenant (the search index
 * trigger of the table writes under the tenant's policies) and with the modification dates left as
 * they are; the count is logged. The date trigger is then placed again so that it compares the new
 * column. Rerun-safe.
 *
 * down() drops the column and makes the category required again. It refuses, with nothing changed,
 * while an interface has no category: none can be guessed.
 */
export class InterfaceType1856720000000 implements MigrationInterface {
  name = 'InterfaceType1856720000000';

  public async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE interfaces ADD COLUMN IF NOT EXISTS interface_type text NULL');
    await runner.query('ALTER TABLE interfaces ALTER COLUMN data_category DROP NOT NULL');
    const count = await withUpdatedAtTriggersDisabled(runner, ['interfaces'], () => this.inEachTenant(runner,
      `WITH changed AS (UPDATE interfaces SET data_category = NULL WHERE tenant_id = $1 AND btrim(data_category) = '' RETURNING 1)
       SELECT count(*)::int AS count FROM changed`,
    ));
    if (count > 0) console.log(`[Migration] InterfaceType: ${count} blank data category(ies) set to null`);
    await syncUpdatedAtTrigger(runner, 'interfaces');
  }

  public async down(runner: QueryRunner): Promise<void> {
    const count = await this.inEachTenant(runner, 'SELECT count(*)::int AS count FROM interfaces WHERE tenant_id = $1 AND data_category IS NULL');
    if (count > 0) throw new Error(`${count} interface(s) have no data category: choose one for each before going back.`);
    // The trigger's WHEN names the column: PostgreSQL refuses to drop it while the trigger stands.
    const dropped = await dropUpdatedAtTriggers(runner, ['interfaces']);
    await runner.query('ALTER TABLE interfaces DROP COLUMN IF EXISTS interface_type');
    await runner.query('ALTER TABLE interfaces ALTER COLUMN data_category SET NOT NULL');
    if (dropped.length > 0) await syncUpdatedAtTrigger(runner, 'interfaces');
  }

  /** Runs a count in each tenant, set as the current one (migrations run without), and adds them up. */
  private async inEachTenant(runner: QueryRunner, sql: string): Promise<number> {
    const [previous] = await runner.query(`SELECT current_setting('app.current_tenant', true) AS value`);
    let total = 0;
    for (const { id } of await runner.query('SELECT id FROM tenants ORDER BY id')) {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
      const [row] = await runner.query(sql, [id]);
      total += row.count;
    }
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [previous.value ?? '']);
    return total;
  }
}
