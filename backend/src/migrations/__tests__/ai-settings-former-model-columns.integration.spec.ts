// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AiSettings } from '../../ai/ai-settings.entity';
import { AiSettingsDropFormerModelColumns1856370000000 as Migration } from '../1856370000000-ai-settings-drop-former-model-columns';

// The former model columns of ai_settings go: on a database where workspaces still hold former
// values, up() logs how many rows held one and drops the six columns, keeping every other value;
// a rerun does nothing; down() adds them back empty; up() drops them again. Everything runs in
// one transaction rolled back at the end.

const FORMER = ['llm_api_key_encrypted', 'llm_endpoint_url', 'llm_model', 'llm_provider', 'llm_supports_vision', 'provider_source'];

async function formerColumns(runner: QueryRunner): Promise<string[]> {
  const rows: Array<{ column_name: string }> = await runner.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'ai_settings' AND column_name = ANY($1)
      ORDER BY column_name`,
    [FORMER],
  );
  return rows.map((row) => row.column_name);
}

/** The rows of every workspace, and those holding a former value, read as the migration reads them. */
async function counts(runner: QueryRunner): Promise<{ total: number; held: number }> {
  await runner.query(`ALTER TABLE ai_settings DISABLE ROW LEVEL SECURITY`);
  const [row] = await runner.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE llm_provider IS NOT NULL OR llm_api_key_encrypted IS NOT NULL OR llm_endpoint_url IS NOT NULL
                               OR llm_model IS NOT NULL OR provider_source = 'custom' OR llm_supports_vision = false)::int AS held
       FROM ai_settings`,
  );
  await runner.query(`ALTER TABLE ai_settings ENABLE ROW LEVEL SECURITY`);
  await runner.query(`ALTER TABLE ai_settings FORCE ROW LEVEL SECURITY`);
  return row;
}

async function tenant(runner: QueryRunner, label: string): Promise<string> {
  const id = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [id, `former-model-${label}-${id.slice(0, 8)}`, `Former model ${label}`],
  );
  return id;
}

async function asTenant<T>(runner: QueryRunner, tenantId: string, fn: () => Promise<T>): Promise<T> {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return fn();
}

/** The lines the migration logs while `fn` runs. */
async function logged(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return lines.filter((line) => line.startsWith('[migration 1856370000000]'));
}

async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const migration = new Migration();
    // The database may be migrated already: the columns come back first, as an older one has them.
    await migration.down(runner);
    assert.deepEqual(await formerColumns(runner), FORMER, 'down adds the six columns');
    const before = await counts(runner);

    const custom = await tenant(runner, 'custom');
    const builtin = await tenant(runner, 'builtin');
    const clean = await tenant(runner, 'clean');
    await asTenant(runner, custom, () => runner.query(
      `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, llm_provider, llm_api_key_encrypted, llm_model,
                                provider_source, llm_supports_vision, conversation_retention_days, glpi_url)
       VALUES ($1, true, true, 'openai', 'v1:a:b:c', 'gpt-4o', 'custom', false, 30, 'https://glpi.example.com/')`,
      [custom],
    ));
    await asTenant(runner, builtin, () => runner.query(
      `INSERT INTO ai_settings (tenant_id, llm_endpoint_url, llm_model, provider_source, web_search_enabled, mcp_key_max_lifetime_days)
       VALUES ($1, 'https://llm.example.com/v1', 'mistral', 'builtin', true, 90)`,
      [builtin],
    ));
    await asTenant(runner, clean, () => runner.query(`INSERT INTO ai_settings (tenant_id) VALUES ($1)`, [clean]));

    const first = await logged(() => migration.up(runner));
    assert.deepEqual(first, [
      `[migration 1856370000000] dropped ${FORMER.join(', ')} from ai_settings: `
      + `${before.held + 2} of ${before.total + 3} row(s) still held a former value`,
    ]);
    assert.deepEqual(await formerColumns(runner), [], 'the six columns are gone');
    const [security] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'ai_settings'::regclass`);
    assert.deepEqual(security, { relrowsecurity: true, relforcerowsecurity: true }, 'row level security enabled and forced again');

    // Every other value stays, and the entity reads the table as it now is.
    const repo = runner.manager.getRepository(AiSettings);
    const customRow = await asTenant(runner, custom, () => repo.findOneByOrFail({ tenant_id: custom }));
    assert.deepEqual(
      [customRow.chat_enabled, customRow.mcp_enabled, customRow.conversation_retention_days, customRow.glpi_url],
      [true, true, 30, 'https://glpi.example.com/'],
    );
    const builtinRow = await asTenant(runner, builtin, () => repo.findOneByOrFail({ tenant_id: builtin }));
    assert.deepEqual([builtinRow.web_search_enabled, builtinRow.mcp_key_max_lifetime_days], [true, 90]);
    // Each workspace still reads its own row only.
    const visible = await asTenant(runner, clean, () => runner.query(`SELECT tenant_id FROM ai_settings WHERE tenant_id = ANY($1)`, [[custom, builtin, clean]]));
    assert.deepEqual(visible, [{ tenant_id: clean }]);

    assert.deepEqual(await logged(() => migration.up(runner)), [
      '[migration 1856370000000] the former model columns of ai_settings are already gone, nothing to drop',
    ], 'a rerun does nothing');

    await migration.down(runner);
    assert.deepEqual(await formerColumns(runner), FORMER, 'down adds them back');
    const restored = await asTenant(runner, custom, () => runner.query(
      `SELECT llm_provider, llm_api_key_encrypted, llm_endpoint_url, llm_model, provider_source, llm_supports_vision
         FROM ai_settings WHERE tenant_id = $1`,
      [custom],
    ));
    assert.deepEqual(restored, [{
      llm_provider: null, llm_api_key_encrypted: null, llm_endpoint_url: null, llm_model: null,
      provider_source: 'builtin', llm_supports_vision: true,
    }], 'empty, with the former defaults');

    const again = await logged(() => migration.up(runner));
    const total = before.total + 3;
    assert.deepEqual(again, [
      `[migration 1856370000000] dropped ${FORMER.join(', ')} from ai_settings: 0 of ${total} row(s) still held a former value`,
    ]);
    assert.deepEqual(await formerColumns(runner), []);
    console.log('ok - ai_settings former model columns: up, rerun, down, up');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
