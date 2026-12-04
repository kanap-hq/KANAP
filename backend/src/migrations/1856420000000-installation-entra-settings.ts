import { MigrationInterface, QueryRunner } from 'typeorm';

/** The bounds of the Microsoft application, as the screen and the API hold them (entra-installation-settings.domain.ts). */
const CHECKS: ReadonlyArray<{ name: string; column: string; check: string }> = [
  { name: 'installation_entra_settings_client_id_check', column: 'client_id', check: 'char_length(client_id) BETWEEN 1 AND 200' },
  { name: 'installation_entra_settings_client_secret_check', column: 'client_secret_encrypted', check: 'char_length(client_secret_encrypted) BETWEEN 1 AND 8192' },
  { name: 'installation_entra_settings_authority_check', column: 'authority', check: 'char_length(authority) BETWEEN 1 AND 400' },
  { name: 'installation_entra_settings_redirect_uri_check', column: 'redirect_uri', check: 'char_length(redirect_uri) BETWEEN 1 AND 400' },
];

/**
 * The Microsoft Entra application of the installation set on the screen: one row (`singleton`),
 * without `tenant_id` or row level security, like `installation_email_settings`. Every column is
 * null until it is set; the configuration file still wins over it. The secret is stored encrypted.
 * No trigger: the service dates the row.
 *
 * Rerun-safe and self-healing: the table and each column are added when missing; before each
 * bound is added, a value outside it is set to null (the file, else the default, applies again),
 * with the count logged. Writes no row.
 */
export class InstallationEntraSettings1856420000000 implements MigrationInterface {
  name = 'InstallationEntraSettings1856420000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS installation_entra_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      ALTER TABLE installation_entra_settings
        ADD COLUMN IF NOT EXISTS client_id text,
        ADD COLUMN IF NOT EXISTS client_secret_encrypted text,
        ADD COLUMN IF NOT EXISTS authority text,
        ADD COLUMN IF NOT EXISTS redirect_uri text
    `);
    for (const { name, column, check } of CHECKS) {
      const [present] = await queryRunner.query(
        `SELECT 1 AS present FROM pg_constraint WHERE conname = $1 AND conrelid = 'installation_entra_settings'::regclass`,
        [name],
      );
      if (present) continue;
      const [{ repaired }] = await queryRunner.query(`
        WITH repaired AS (
          UPDATE installation_entra_settings SET ${column} = NULL WHERE ${column} IS NOT NULL AND NOT (${check}) RETURNING 1
        )
        SELECT count(*)::int AS repaired FROM repaired
      `);
      if (repaired > 0) {
        // eslint-disable-next-line no-console
        console.log(`[1856420000000] installation_entra_settings.${column}: ${repaired} value(s) outside the bounds set to null`);
      }
      await queryRunner.query(`ALTER TABLE installation_entra_settings ADD CONSTRAINT ${name} CHECK (${check})`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS installation_entra_settings`);
  }
}
