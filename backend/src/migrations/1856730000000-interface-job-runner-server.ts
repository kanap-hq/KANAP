import type { MigrationInterface, QueryRunner } from 'typeorm';
import { withRlsDisabled } from '../common/migration-rls';

const TABLES = ['interface_bindings', 'interface_shared_configs'] as const;

/** A binding that uses a shared configuration owns no value (`1856660000000`), the runner included. */
const owner = (runner: string) => `
  ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS ck_interface_bindings_owner;
  ALTER TABLE interface_bindings ADD CONSTRAINT ck_interface_bindings_owner CHECK (
    is_private = (shared_config_id IS NULL) AND is_private = (config_leg_type IS NULL)
    AND ((is_private AND shared_leg_id IS NULL AND status IS NOT NULL)
      OR (NOT is_private AND source_endpoint IS NULL AND target_endpoint IS NULL AND trigger_details IS NULL
        AND env_job_name IS NULL AND authentication_mode IS NULL AND monitoring_url IS NULL AND env_notes IS NULL
        AND integration_tool_application_id IS NULL AND produced_format IS NULL AND result_name IS NULL
        AND job_runner_instance_id IS NULL AND ${runner} IS NULL)))`;

/**
 * A job runs on a deployment or on a server: `job_runner_asset_id` takes the place of the free text
 * `job_runner_label` on the bindings and the shared configurations, at most one of the two runners.
 * The labels dropped are counted in the log: no released version ever wrote one. Rerun-safe.
 *
 * down() puts the label back, empty. It refuses, with nothing changed, while a job runs on a server.
 */
export class InterfaceJobRunnerServer1856730000000 implements MigrationInterface {
  name = 'InterfaceJobRunnerServer1856730000000';

  public async up(runner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      const labels = await this.count(runner, table, 'job_runner_label');
      if (labels > 0) console.log(`[Migration] InterfaceJobRunnerServer: ${labels} runner label(s) dropped from ${table}`);
    }
    for (const table of TABLES) {
      await runner.query(`
        ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS job_runner_asset_id uuid NULL;
        CREATE INDEX IF NOT EXISTS ix_${table}_runner_asset ON ${table} (tenant_id, job_runner_asset_id);
        ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_runner_asset, DROP CONSTRAINT IF EXISTS ck_${table}_runner;
        ALTER TABLE ${table}
          ADD CONSTRAINT fk_${table}_runner_asset FOREIGN KEY (tenant_id, job_runner_asset_id)
            REFERENCES assets (tenant_id, id) ON DELETE RESTRICT,
          ADD CONSTRAINT ck_${table}_runner CHECK (job_runner_instance_id IS NULL OR job_runner_asset_id IS NULL)`);
    }
    await runner.query(owner('job_runner_asset_id'));
    for (const table of TABLES) await runner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS job_runner_label`);
  }

  public async down(runner: QueryRunner): Promise<void> {
    let servers = 0;
    for (const table of TABLES) servers += await this.count(runner, table, 'job_runner_asset_id');
    if (servers > 0) throw new Error(`${servers} job(s) run on a server: remove those servers before going back.`);
    for (const table of TABLES) {
      await runner.query(`
        ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS job_runner_label text NULL;
        ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ck_${table}_runner;
        ALTER TABLE ${table} ADD CONSTRAINT ck_${table}_runner CHECK (job_runner_label IS NULL
          OR (job_runner_instance_id IS NULL AND btrim(job_runner_label) <> ''))`);
    }
    await runner.query(owner('job_runner_label'));
    for (const table of TABLES) await runner.query(`ALTER TABLE ${table} DROP COLUMN IF EXISTS job_runner_asset_id`);
  }

  /** The rows of every tenant that hold `column` (migrations run without a current tenant); 0 without the column. */
  private async count(runner: QueryRunner, table: string, column: string): Promise<number> {
    const [present] = await runner.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`, [table, column]);
    if (!present) return 0;
    return withRlsDisabled(runner, [table], async () =>
      (await runner.query(`SELECT count(*)::int AS count FROM ${table} WHERE ${column} IS NOT NULL`))[0].count);
  }
}
