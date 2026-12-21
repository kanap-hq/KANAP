import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Existing bindings keep their leg defaults until the first local choice. */
export class InterfaceBindingSettings1856700000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE interface_bindings
      ADD COLUMN IF NOT EXISTS trigger_type text,
      ADD COLUMN IF NOT EXISTS integration_pattern text`);
  }

  async down(): Promise<never> {
    throw new Error('Removing local settings would lose instance choices. Restore the pre-upgrade backup.');
  }
}
