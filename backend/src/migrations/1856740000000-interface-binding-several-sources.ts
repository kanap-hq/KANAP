import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

const TABLE = 'interface_binding_sources';
const COLUMNS = ['tenant_id', 'interface_id', 'interface_instance_id', 'output_leg_id', 'output_binding_id', 'upstream_leg_id'];
const ROW = COLUMNS.join(', ');
const SAME = COLUMNS.map((column) => `a.${column} = b.${column}`).join(' AND ');

/**
 * An output may be fed by several deployments of one source: `interface_binding_sources` holds one row per
 * upstream usage, where it held one per leg. The key of the leg gives way to a unique index with the usage.
 * Several rows without a usage stay possible: the foreign key empties each row whose usage is deleted, and the
 * index must let two of them go in one statement. Rerun-safe.
 *
 * While the key is there, a row without a usage on an input means a question nobody answered: every deployment
 * feeds an output by default from now on, so it goes. The rows that name a usage stay.
 *
 * down() puts the key back. It refuses, with nothing changed, while an output names several usages on one leg.
 */
export class InterfaceBindingSeveralSources1856740000000 implements MigrationInterface {
  name = 'InterfaceBindingSeveralSources1856740000000';

  public async up(runner: QueryRunner): Promise<void> {
    const [key] = await this.key(runner);
    await withRlsDisabled(runner, [TABLE, 'interface_legs'], async () => {
      if (key) {
        await runner.query(`DELETE FROM ${TABLE} s USING interface_legs l
          WHERE l.tenant_id = s.tenant_id AND l.id = s.upstream_leg_id AND l.leg_type = 'extract' AND s.upstream_binding_id IS NULL`);
        await runner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${key.name}`);
      }
      // Without the key nor the index, the same usage may have been named twice.
      await runner.query(`DELETE FROM ${TABLE} a USING ${TABLE} b
        WHERE ${SAME} AND a.upstream_binding_id = b.upstream_binding_id AND a.ctid > b.ctid`);
    });
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_binding_source ON ${TABLE} (${ROW}, upstream_binding_id)`);
  }

  public async down(runner: QueryRunner): Promise<void> {
    await withRlsDisabled(runner, [TABLE], async () => {
      // A row whose usage was deleted says nothing next to another one of its leg.
      await runner.query(`DELETE FROM ${TABLE} a USING ${TABLE} b
        WHERE ${SAME} AND a.upstream_binding_id IS NULL AND (b.upstream_binding_id IS NOT NULL OR a.ctid > b.ctid)`);
      const [{ several }] = await runner.query(`SELECT count(*)::int AS several FROM (
        SELECT 1 FROM ${TABLE} GROUP BY ${ROW} HAVING count(*) > 1) x`);
      if (several > 0) throw new Error(`${several} output(s) name several deployments of one source: keep one before going back.`);
    });
    const [key] = await this.key(runner);
    if (!key) await runner.query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${TABLE}_pkey PRIMARY KEY (${ROW})`);
    await runner.query('DROP INDEX IF EXISTS uq_binding_source');
  }

  /** The primary key, whatever its name. */
  private key(runner: QueryRunner): Promise<Array<{ name: string }>> {
    return runner.query(`SELECT quote_ident(conname) AS name FROM pg_constraint WHERE conrelid = '${TABLE}'::regclass AND contype = 'p'`);
  }
}
