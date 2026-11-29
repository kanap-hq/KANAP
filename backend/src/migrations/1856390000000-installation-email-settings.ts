import { MigrationInterface, QueryRunner } from 'typeorm';

/** The bounds of the e-mail settings, as the screen and the API hold them (email-installation-settings.domain.ts). */
const CHECKS: ReadonlyArray<{ name: string; column: string; check: string }> = [
  { name: 'installation_email_settings_provider_check', column: 'provider', check: `provider IN ('smtp', 'resend')` },
  { name: 'installation_email_settings_smtp_host_check', column: 'smtp_host', check: 'char_length(smtp_host) BETWEEN 1 AND 253' },
  { name: 'installation_email_settings_smtp_port_check', column: 'smtp_port', check: 'smtp_port BETWEEN 1 AND 65535' },
  { name: 'installation_email_settings_smtp_user_check', column: 'smtp_user', check: 'char_length(smtp_user) BETWEEN 1 AND 320' },
  { name: 'installation_email_settings_smtp_password_check', column: 'smtp_password_encrypted', check: 'char_length(smtp_password_encrypted) BETWEEN 1 AND 8192' },
  { name: 'installation_email_settings_smtp_from_check', column: 'smtp_from', check: 'char_length(smtp_from) BETWEEN 1 AND 400' },
  { name: 'installation_email_settings_resend_key_check', column: 'resend_api_key_encrypted', check: 'char_length(resend_api_key_encrypted) BETWEEN 1 AND 8192' },
  { name: 'installation_email_settings_resend_from_check', column: 'resend_from_email', check: 'char_length(resend_from_email) BETWEEN 1 AND 400' },
];

/**
 * The e-mail settings of the installation set on the screen: one row (`singleton`), without
 * `tenant_id` or row level security, like `installation_ai_settings`. Every column is null until
 * it is set; the configuration file still wins over it. The password and the Resend key are
 * stored encrypted. No trigger: the service dates the row.
 *
 * Rerun-safe and self-healing: the table and each column are added when missing; before each
 * bound is added, a value outside it is set to null (the file, else the default, applies again),
 * with the count logged. Writes no row.
 */
export class InstallationEmailSettings1856390000000 implements MigrationInterface {
  name = 'InstallationEmailSettings1856390000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS installation_email_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      ALTER TABLE installation_email_settings
        ADD COLUMN IF NOT EXISTS provider text,
        ADD COLUMN IF NOT EXISTS smtp_host text,
        ADD COLUMN IF NOT EXISTS smtp_port integer,
        ADD COLUMN IF NOT EXISTS smtp_secure boolean,
        ADD COLUMN IF NOT EXISTS smtp_user text,
        ADD COLUMN IF NOT EXISTS smtp_password_encrypted text,
        ADD COLUMN IF NOT EXISTS smtp_from text,
        ADD COLUMN IF NOT EXISTS resend_api_key_encrypted text,
        ADD COLUMN IF NOT EXISTS resend_from_email text
    `);
    for (const { name, column, check } of CHECKS) {
      const [present] = await queryRunner.query(
        `SELECT 1 AS present FROM pg_constraint WHERE conname = $1 AND conrelid = 'installation_email_settings'::regclass`,
        [name],
      );
      if (present) continue;
      const [{ repaired }] = await queryRunner.query(`
        WITH repaired AS (
          UPDATE installation_email_settings SET ${column} = NULL WHERE ${column} IS NOT NULL AND NOT (${check}) RETURNING 1
        )
        SELECT count(*)::int AS repaired FROM repaired
      `);
      if (repaired > 0) {
        // eslint-disable-next-line no-console
        console.log(`[1856390000000] installation_email_settings.${column}: ${repaired} value(s) outside the bounds set to null`);
      }
      await queryRunner.query(`ALTER TABLE installation_email_settings ADD CONSTRAINT ${name} CHECK (${check})`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS installation_email_settings`);
  }
}
