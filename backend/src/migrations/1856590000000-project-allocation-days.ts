import { MigrationInterface, QueryRunner } from 'typeorm';

/** Percentages alone cannot preserve everyone's days after a change to the project total.
 * Existing and percentage-based allocations keep using their original weights. */
export class ProjectAllocationDays1856590000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`ALTER TABLE portfolio_project_effort_allocations
      ADD COLUMN IF NOT EXISTS allocation_days numeric(12,4) CHECK (allocation_days >= 0)`);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query('ALTER TABLE portfolio_project_effort_allocations DROP COLUMN IF EXISTS allocation_days');
  }
}
