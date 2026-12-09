import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The row of a budget line a covered member's time is valued at.
 *
 * - `spend_round_input_lines.row_key`: a durable key of each quantity × price row, kept by every
 *   save of its column (`replaceLines`), a copy and a restore, while the rows themselves are written
 *   again at each save (their `id` does not last). Unique per record (`tenant_id`, `round_input_id`,
 *   `row_key`); the rows of before get theirs from the default.
 * - `portfolio_project_opex.covered_rate_rows`: on a project's link to a line, one entry per covered
 *   member who has one, keyed by the person's id, `{ "<user id>": { "row_key": "...", "label":
 *   "Senior consultant" } }`: the key of a row priced per day and its label when it was chosen.
 *   Always an object; a member without an entry takes the cost of their contributor profile.
 *   Deleting a person removes their entry (`UsersDeleteService`), unticking a member too, and
 *   unlinking the line removes the link and all of it. A column of the link, covered by the
 *   data-access policies of its line, as `covered_user_ids`.
 *
 * Both columns have a default: no backfill. down() drops them, their check and their key.
 */
const LOG_PREFIX = '[Migration] PortfolioCostRateRows:';

export class PortfolioCostRateRows1856530000000 implements MigrationInterface {
  name = 'PortfolioCostRateRows1856530000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE spend_round_input_lines ADD COLUMN IF NOT EXISTS row_key uuid NOT NULL DEFAULT gen_random_uuid()`);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spend_round_input_lines_round_row_key') THEN
          ALTER TABLE spend_round_input_lines ADD CONSTRAINT spend_round_input_lines_round_row_key UNIQUE (tenant_id, round_input_id, row_key);
        END IF;
      END $$`);
    await queryRunner.query(`ALTER TABLE portfolio_project_opex ADD COLUMN IF NOT EXISTS covered_rate_rows jsonb NOT NULL DEFAULT '{}'::jsonb`);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'portfolio_project_opex_covered_rate_rows_check') THEN
          ALTER TABLE portfolio_project_opex ADD CONSTRAINT portfolio_project_opex_covered_rate_rows_check
            CHECK (jsonb_typeof(covered_rate_rows) = 'object');
        END IF;
      END $$`);
    console.log(`${LOG_PREFIX} row_key on spend_round_input_lines and covered_rate_rows on portfolio_project_opex ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE portfolio_project_opex DROP CONSTRAINT IF EXISTS portfolio_project_opex_covered_rate_rows_check`);
    await queryRunner.query(`ALTER TABLE portfolio_project_opex DROP COLUMN IF EXISTS covered_rate_rows`);
    await queryRunner.query(`ALTER TABLE spend_round_input_lines DROP CONSTRAINT IF EXISTS spend_round_input_lines_round_row_key`);
    await queryRunner.query(`ALTER TABLE spend_round_input_lines DROP COLUMN IF EXISTS row_key`);
    console.log(`${LOG_PREFIX} down: covered_rate_rows and row_key dropped`);
  }
}
