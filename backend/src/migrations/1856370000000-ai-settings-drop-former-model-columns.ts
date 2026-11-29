import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drops the former model columns of `ai_settings`: `llm_provider`, `llm_api_key_encrypted`,
 * `llm_endpoint_url`, `llm_model`, `provider_source` and `llm_supports_vision`. The workspace's
 * models live in the model registry (`ai_model_configs`, migration 1853400000000, which copied
 * them there) and nothing reads these columns any more.
 *
 * Before the drop it logs, for every workspace together, how many rows still held a former value
 * (the values go with the columns). That count reads across workspaces: `ai_settings` is under
 * forced row level security and migrations run without a tenant, so row level security is
 * disabled around the count only, then enabled and forced again. No trigger, constraint or policy
 * names these columns (only the defaults of two of them): the drop needs no CASCADE.
 *
 * Rerun-safe: only the columns still there are counted and dropped. down() adds the columns back
 * with their former types and defaults, empty (`provider_source` 'builtin', `llm_supports_vision`
 * true): the values dropped are not restored.
 */
const TABLE = 'ai_settings';
const FORMER_VALUES: Record<string, string> = {
  llm_provider: 'llm_provider IS NOT NULL',
  llm_api_key_encrypted: 'llm_api_key_encrypted IS NOT NULL',
  llm_endpoint_url: 'llm_endpoint_url IS NOT NULL',
  llm_model: 'llm_model IS NOT NULL',
  provider_source: `provider_source = 'custom'`,
  llm_supports_vision: 'llm_supports_vision = false',
};
const FORMER_DEFINITIONS: Array<[string, string]> = [
  ['llm_provider', 'varchar(50) NULL'],
  ['llm_api_key_encrypted', 'text NULL'],
  ['llm_endpoint_url', 'text NULL'],
  ['llm_model', 'varchar(100) NULL'],
  ['provider_source', `varchar(10) NOT NULL DEFAULT 'builtin'`],
  ['llm_supports_vision', 'boolean NOT NULL DEFAULT true'],
];
const PREFIX = '[migration 1856370000000]';

export class AiSettingsDropFormerModelColumns1856370000000 implements MigrationInterface {
  name = 'AiSettingsDropFormerModelColumns1856370000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows: Array<{ column_name: string }> = await queryRunner.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = $1 AND column_name = ANY($2)
        ORDER BY column_name`,
      [TABLE, Object.keys(FORMER_VALUES)],
    );
    const present = rows.map((row) => row.column_name);
    if (present.length === 0) {
      console.log(`${PREFIX} the former model columns of ${TABLE} are already gone, nothing to drop`);
      return;
    }

    await queryRunner.query(`ALTER TABLE ${TABLE} DISABLE ROW LEVEL SECURITY`);
    const [counted] = await queryRunner.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE ${present.map((column) => FORMER_VALUES[column]).join(' OR ')})::int AS held
         FROM ${TABLE}`,
    );
    await queryRunner.query(`ALTER TABLE ${TABLE} ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE ${TABLE} FORCE ROW LEVEL SECURITY`);

    await queryRunner.query(
      `ALTER TABLE ${TABLE} ${present.map((column) => `DROP COLUMN IF EXISTS ${column}`).join(', ')}`,
    );
    console.log(
      `${PREFIX} dropped ${present.join(', ')} from ${TABLE}: `
      + `${counted?.held ?? 0} of ${counted?.total ?? 0} row(s) still held a former value`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${TABLE} ${FORMER_DEFINITIONS.map(([column, type]) => `ADD COLUMN IF NOT EXISTS ${column} ${type}`).join(', ')}`,
    );
  }
}
