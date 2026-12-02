import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The external feeds of the installation set on the screen (feeds-installation-settings.domain.ts):
 * one row (`singleton`), without `tenant_id` or row level security, like
 * `installation_security_settings`. Every column is null until it is set; the configuration file
 * still wins over it. No trigger: the service dates the row. The NVD key is stored encrypted.
 *
 * Rerun-safe: the table and each column are added when missing. A column has no bound to repair
 * (switches and an encrypted text). Writes no row.
 */
export class InstallationFeedSettings1856410000000 implements MigrationInterface {
  name = 'InstallationFeedSettings1856410000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS installation_feed_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      ALTER TABLE installation_feed_settings
        ADD COLUMN IF NOT EXISTS vulnerability_feed_enabled boolean,
        ADD COLUMN IF NOT EXISTS cve_list_feed_enabled boolean,
        ADD COLUMN IF NOT EXISTS technology_catalog_sync_enabled boolean,
        ADD COLUMN IF NOT EXISTS nvd_api_key_encrypted text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS installation_feed_settings`);
  }
}
