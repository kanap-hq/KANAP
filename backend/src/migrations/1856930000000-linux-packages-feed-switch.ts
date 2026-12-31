import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The switch of the Linux packages on the External feeds page (feeds-installation-settings.domain.ts):
 * one column of the installation's row, null until it is set, and then as the vulnerabilities.
 * Rerun-safe: added when missing. Writes no row, so an installation keeps comparing its packages as before.
 */
export class LinuxPackagesFeedSwitch1856930000000 implements MigrationInterface {
  name = 'LinuxPackagesFeedSwitch1856930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE installation_feed_settings ADD COLUMN IF NOT EXISTS linux_packages_feed_enabled boolean`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE installation_feed_settings DROP COLUMN IF EXISTS linux_packages_feed_enabled`);
  }
}
