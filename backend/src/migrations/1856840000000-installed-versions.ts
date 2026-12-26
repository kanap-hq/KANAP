import type { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger } from '../common/updated-at-trigger';

const LOG = '[migration 1856840000000 installed-versions]';
const LINK_TABLES = ['asset_technologies', 'application_technologies'] as const;
const DATED_TABLES = ['technologies', 'technology_vulnerabilities'] as const;

/**
 * The exact number of a link (`installed_version`): a technology follows a branch (`13.2`, its
 * version), and a fix is decided at the number installed (`13.2.9`). It lives on the link, on a
 * server and on an application, null when nobody gave it; the branch stays the version.
 *
 * What the matching writes on a vulnerability of a branch, from the numbers of the links that name it
 * (technical columns of the date inventory, never a person's):
 * - `cleared_versions`: the exact numbers it does not concern;
 * - `alerting_versions`: the exact numbers that count although the alerts of the technology are off,
 *   for an operating system nobody decided on (an empty text: the links without a number).
 *
 * `technologies.vulnerability_alerts_chosen`: a person set the alerts of this technology. An operating
 * system starts out of the alerts, and that default gives way once the exact version of a server is
 * known; a "no" that a person chose never does, and the same `false` says both. The value of the
 * technologies already there is read from their history: the last `update` of `audit_log` whose alert
 * setting differs before and after, unless that write attached the technology to the catalog (its default).
 * The audit log is read tenant by tenant, under its own row level security, and nothing is dated: the
 * date trigger compares the column afterwards only.
 *
 * Rerun-safe: the history is read once, when the column is added. `down()` drops the columns.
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
    await runner.query(`ALTER TABLE technology_vulnerabilities
      ADD COLUMN IF NOT EXISTS cleared_versions text[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS alerting_versions text[] NOT NULL DEFAULT '{}'`);
    const [known] = await runner.query(
      `SELECT 1 AS present FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'technologies' AND column_name = 'vulnerability_alerts_chosen'`,
    );
    await runner.query(`ALTER TABLE technologies ADD COLUMN IF NOT EXISTS vulnerability_alerts_chosen boolean NOT NULL DEFAULT false`);
    if (!known) await this.readChoices(runner);
    for (const table of DATED_TABLES) await syncUpdatedAtTrigger(runner, table);
  }

  public async down(runner: QueryRunner): Promise<void> {
    // A trigger whose WHEN names a column keeps PostgreSQL from dropping it.
    const dropped = await dropUpdatedAtTriggers(runner, [...DATED_TABLES]);
    await runner.query('ALTER TABLE technologies DROP COLUMN IF EXISTS vulnerability_alerts_chosen');
    await runner.query(`ALTER TABLE technology_vulnerabilities
      DROP COLUMN IF EXISTS alerting_versions, DROP COLUMN IF EXISTS cleared_versions`);
    if (dropped.length > 0) for (const table of DATED_TABLES) await syncUpdatedAtTrigger(runner, table);
    for (const table of LINK_TABLES) {
      await runner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS installed_version`);
    }
  }

  /** The technologies whose alert setting a person changed last, tenant by tenant. */
  private async readChoices(runner: QueryRunner): Promise<void> {
    const [{ found }]: Array<{ found: string | null }> = await runner.query(`SELECT current_setting('app.current_tenant', true) AS found`);
    const tenants: Array<{ id: string }> = await runner.query('SELECT id FROM tenants ORDER BY created_at, id');
    let chosen = 0;
    for (const tenant of tenants) {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
      const [row]: Array<{ count: number }> = await runner.query(
        `WITH changed AS (
           UPDATE technologies t SET vulnerability_alerts_chosen = true
            WHERE t.tenant_id = $1 AND NOT t.vulnerability_alerts_chosen
              AND (
                SELECT a.before_json->>'catalog_key' IS NOT DISTINCT FROM a.after_json->>'catalog_key' FROM audit_log a
                 WHERE a.tenant_id = $1 AND a.record_id = t.id AND a.table_name = 'technologies' AND a.action = 'update'
                   AND a.before_json ? 'vulnerability_alerts' AND a.after_json ? 'vulnerability_alerts'
                   AND a.before_json->>'vulnerability_alerts' IS DISTINCT FROM a.after_json->>'vulnerability_alerts'
                 ORDER BY a.created_at DESC, a.id DESC LIMIT 1)
           RETURNING 1)
         SELECT count(*)::int AS count FROM changed`,
        [tenant.id],
      );
      chosen += Number(row.count);
    }
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);
    console.log(`${LOG} technologies.vulnerability_alerts_chosen: ${chosen} technologies whose alerts a person set`);
  }
}
