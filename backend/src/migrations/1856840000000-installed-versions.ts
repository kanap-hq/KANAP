import type { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger } from '../common/updated-at-trigger';

const LINK_TABLES = ['asset_technologies', 'application_technologies'] as const;

/**
 * The exact number of a link (`installed_version`): a technology follows a branch (`13.2`, its
 * version), and a fix is decided at the number installed (`13.2.9`). It lives on the link, on a
 * server and on an application, null when nobody gave it; the branch stays the version.
 *
 * `technology_vulnerabilities.cleared_versions` holds, for a vulnerability of a branch, the exact
 * numbers it does not concern. The matching writes it, never a person: the column is a technical one
 * of the date inventory, and the table's date trigger is placed again to say so.
 *
 * Nothing stored is read or changed. Rerun-safe; `down()` drops the three columns.
 */
export class InstalledVersions1856840000000 implements MigrationInterface {
  name = 'InstalledVersions1856840000000';

  public async up(runner: QueryRunner): Promise<void> {
    for (const table of LINK_TABLES) {
      const constraint = `${table}_installed_version_check`;
      await runner.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS installed_version text NULL`);
      await runner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${constraint}`);
      await runner.query(`ALTER TABLE ${table} ADD CONSTRAINT ${constraint}
        CHECK (installed_version IS NULL OR (btrim(installed_version) <> '' AND char_length(installed_version) <= 100))`);
    }
    await runner.query(`ALTER TABLE technology_vulnerabilities ADD COLUMN IF NOT EXISTS cleared_versions text[] NOT NULL DEFAULT '{}'`);
    await syncUpdatedAtTrigger(runner, 'technology_vulnerabilities');
  }

  public async down(runner: QueryRunner): Promise<void> {
    // A trigger whose WHEN names a column keeps PostgreSQL from dropping it.
    const dropped = await dropUpdatedAtTriggers(runner, ['technology_vulnerabilities']);
    await runner.query('ALTER TABLE technology_vulnerabilities DROP COLUMN IF EXISTS cleared_versions');
    if (dropped.length > 0) await syncUpdatedAtTrigger(runner, 'technology_vulnerabilities');
    for (const table of LINK_TABLES) {
      await runner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS installed_version`);
    }
  }
}
