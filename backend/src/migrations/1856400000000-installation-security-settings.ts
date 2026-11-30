import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The bounds of the security settings, as the screen and the API hold them
 * (security-installation-settings.domain.ts): a duration is a whole number of minutes.
 */
const CHECKS: ReadonlyArray<{ name: string; column: string; check: string }> = [
  // 15 minutes to 30 days, whole minutes.
  { name: 'installation_security_settings_session_idle_check', column: 'session_idle_seconds', check: 'session_idle_seconds BETWEEN 900 AND 2592000 AND session_idle_seconds % 60 = 0' },
  // 5 minutes to 7 days, whole minutes.
  { name: 'installation_security_settings_reset_link_check', column: 'password_reset_link_seconds', check: 'password_reset_link_seconds BETWEEN 300 AND 604800 AND password_reset_link_seconds % 60 = 0' },
  // 1 hour to 30 days, whole minutes.
  { name: 'installation_security_settings_invitation_link_check', column: 'invitation_link_seconds', check: 'invitation_link_seconds BETWEEN 3600 AND 2592000 AND invitation_link_seconds % 60 = 0' },
  // 30 to 3,650 days.
  { name: 'installation_security_settings_sign_in_retention_check', column: 'sign_in_event_retention_days', check: 'sign_in_event_retention_days BETWEEN 30 AND 3650' },
];

/**
 * The security settings of the installation set on the screen: one row (`singleton`), without
 * `tenant_id` or row level security, like `installation_email_settings`. Every column is null until
 * it is set; the configuration file still wins over it. No trigger: the service dates the row.
 *
 * Rerun-safe and self-healing: the table and each column are added when missing; before each
 * bound is added, a value outside it is set to null (the file, else the default, applies again),
 * with the count logged. Writes no row.
 */
export class InstallationSecuritySettings1856400000000 implements MigrationInterface {
  name = 'InstallationSecuritySettings1856400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS installation_security_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      ALTER TABLE installation_security_settings
        ADD COLUMN IF NOT EXISTS session_idle_seconds integer,
        ADD COLUMN IF NOT EXISTS password_reset_link_seconds integer,
        ADD COLUMN IF NOT EXISTS invitation_link_seconds integer,
        ADD COLUMN IF NOT EXISTS sign_in_event_retention_days integer
    `);
    for (const { name, column, check } of CHECKS) {
      const [present] = await queryRunner.query(
        `SELECT 1 AS present FROM pg_constraint WHERE conname = $1 AND conrelid = 'installation_security_settings'::regclass`,
        [name],
      );
      if (present) continue;
      const [{ repaired }] = await queryRunner.query(`
        WITH repaired AS (
          UPDATE installation_security_settings SET ${column} = NULL WHERE ${column} IS NOT NULL AND NOT (${check}) RETURNING 1
        )
        SELECT count(*)::int AS repaired FROM repaired
      `);
      if (repaired > 0) {
        // eslint-disable-next-line no-console
        console.log(`[1856400000000] installation_security_settings.${column}: ${repaired} value(s) outside the bounds set to null`);
      }
      await queryRunner.query(`ALTER TABLE installation_security_settings ADD CONSTRAINT ${name} CHECK (${check})`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS installation_security_settings`);
  }
}
