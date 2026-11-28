import * as assert from 'node:assert/strict';
import { AuditService, unchangedAuditEntry, writeAuditLog, writeAuditLogs, type AuditEntry } from '../audit.service';
import { recordsToDate, unchangedAuditUpdate } from '../record-dating';
import { AiSettingsService } from '../../ai/ai-settings.service';
import { AiModelConfigService } from '../../ai/ai-model-config.service';
import { PlatformAiConfigService } from '../../ai/platform/platform-ai-config.service';
import { AiSettings } from '../../ai/ai-settings.entity';
import { insertAccountAudits } from '../../accounts/consolidation';
import { presentItem, type PageContext } from '../record-history/presenters';
import { recordHistoryEntry } from '../record-history.inventory';

// The audit log writes no update that changes nothing (`unchangedAuditEntry`, shared with the
// dating): both sides present and equal in their stored form, keys in any order, secrets left out,
// `updated_at` and `updated_by` aside. Every other action, an update with one side missing, and an
// update whose only change is a secret the writer flags (`password_changed`, `<secret>_replaced`)
// are written as before.

/** A manager that records the inserted audit rows and its statements (a dating counts no row). */
function recordingManager() {
  const inserted: any[] = [];
  const queries: string[] = [];
  const manager: any = {
    getRepository: () => ({
      insert: async (rows: any) => {
        const list = Array.isArray(rows) ? rows : [rows];
        inserted.push(...list);
        return { identifiers: list.map((_, index) => ({ id: `row-${inserted.length - list.length + index}` })) };
      },
    }),
    query: async (sql: string) => {
      queries.push(sql);
      return [{ count: 0 }];
    },
  };
  return { manager, inserted, queries };
}

const entry = (overrides: Partial<AuditEntry>): AuditEntry => ({ table: 'tenants', recordId: null, action: 'update', ...overrides });

function testEqualSidesAreUnchanged() {
  assert.equal(unchangedAuditEntry(entry({ before: { name: 'A', n: 1 }, after: { name: 'A', n: 1 } })), true, 'equal');
  assert.equal(unchangedAuditEntry(entry({ before: { name: 'A' }, after: { name: 'B' } })), false, 'different');
  assert.equal(unchangedAuditEntry(entry({ before: { a: 1, b: { x: 1, y: 2 } }, after: { b: { y: 2, x: 1 }, a: 1 } })), true, 'key order, at every depth');
  assert.equal(unchangedAuditEntry(entry({ before: { list: [1, 2] }, after: { list: [2, 1] } })), false, 'a list keeps its order');
  const at = new Date('2026-11-28T10:00:00.000Z');
  assert.equal(unchangedAuditEntry(entry({ before: { due: at }, after: { due: '2026-11-28T10:00:00.000Z' } })), true, 'a date and its stored text');
  assert.equal(unchangedAuditEntry(entry({ before: { amount: '12.50' }, after: { amount: '12.50' } })), true, 'a number stored as text, the same text');
  assert.equal(unchangedAuditEntry(entry({ before: { amount: '12.5' }, after: { amount: 12.5 } })), false, 'never compared by column type');
  assert.equal(unchangedAuditEntry(entry({ before: { id: 'ABCDEF01-0000-4000-8000-000000000001' }, after: { id: 'abcdef01-0000-4000-8000-000000000001' } })), true, 'the case of an id');
  assert.equal(unchangedAuditEntry(entry({ before: { name: 'A', missing: undefined }, after: { name: 'A' } })), true, 'undefined is not stored');
}

function testBookkeepingAndSecretsAreNoChange() {
  assert.equal(unchangedAuditEntry(entry({
    before: { name: 'A', updated_at: '2026-01-01T00:00:00.000Z', updated_by: 'u1' },
    after: { name: 'A', updated_at: '2026-02-01T00:00:00.000Z', updated_by: 'u2' },
  })), true, 'updated_at and updated_by alone');
  assert.equal(unchangedAuditEntry(entry({
    before: { nested: { updated_at: 'a' } }, after: { nested: { updated_at: 'b' } },
  })), false, 'only the top level is bookkeeping');
  assert.equal(unchangedAuditEntry(entry({
    table: 'users', before: { email: 'a@example.com', password_hash: 'h1' }, after: { email: 'a@example.com', password_hash: 'h2' },
  })), true, 'a secret alone, once left out, is no change');
  assert.equal(unchangedAuditEntry(entry({
    table: 'users', before: { email: 'a@example.com' }, after: { email: 'a@example.com', password_changed: true },
  })), false, 'the writer flags the change of password');
  // The integration connections name their replaced secret the same way (`secret_replaced`, GLPI tokens).
  for (const flag of ['secret_replaced', 'glpi_user_token_replaced', 'glpi_app_token_replaced', 'api_key_replaced']) {
    assert.equal(unchangedAuditEntry(entry({
      table: 'ai_adapter_configs',
      before: { base_url: 'https://prtg.example.com', credential: { present: true }, updated_at: 'a' },
      after: { base_url: 'https://prtg.example.com', credential: { present: true }, updated_at: 'b', [flag]: true },
    })), false, `${flag} keeps its row`);
  }
}

function testOnlyAnUpdateWithBothSides() {
  const same = { name: 'A' };
  for (const action of ['create', 'delete', 'disable', 'restored', 'import', 'export', 'sign_in']) {
    assert.equal(unchangedAuditEntry(entry({ action, before: same, after: same })), false, `${action} is always written`);
  }
  assert.equal(unchangedAuditEntry(entry({ before: null, after: null })), false, 'an update with no content');
  assert.equal(unchangedAuditEntry(entry({ before: same, after: null })), false, 'an update with one side');
  assert.equal(unchangedAuditEntry(entry({ before: {}, after: {} })), true, 'two empty objects are equal');
}

async function testWriteAuditLogReturnsNullAndDatesNothing() {
  const { manager, inserted, queries } = recordingManager();
  const supplier = '11111111-1111-4111-8111-111111111111';
  const id = await writeAuditLog(manager, entry({ table: 'suppliers', recordId: supplier, before: { name: 'A' }, after: { name: 'A' } }));
  assert.equal(id, null);
  assert.equal(inserted.length, 0, 'nothing written');
  assert.equal(queries.length, 0, 'nothing dated, no parent read');

  const written = await writeAuditLog(manager, entry({ table: 'suppliers', recordId: supplier, before: { name: 'A' }, after: { name: 'B' } }));
  assert.equal(written, 'row-0');
  assert.equal(inserted.length, 1);
}

async function testWriteAuditLogsKeepsTheChangedEntriesOfABatch() {
  const { manager, inserted } = recordingManager();
  await writeAuditLogs(manager, [
    entry({ recordId: null, before: { a: 1 }, after: { a: 1 } }),
    entry({ recordId: null, before: { a: 1 }, after: { a: 2 } }),
    entry({ recordId: null, action: 'create', before: null, after: { a: 1 } }),
    entry({ recordId: null, before: { a: 1, updated_at: 'x' }, after: { a: 1, updated_at: 'y' } }),
  ]);
  assert.deepEqual(inserted.map((row) => [row.action, row.after_json]), [['update', { a: 2 }], ['create', { a: 1 }]]);

  const empty = recordingManager();
  await writeAuditLogs(empty.manager, [entry({ before: { a: 1 }, after: { a: 1 } })]);
  assert.equal(empty.inserted.length, 0, 'a batch with nothing changed writes nothing');
  assert.equal(empty.queries.length, 0, 'and dates nothing');
}

function testTheDatingSharesTheDefinition() {
  const row = { table: 'suppliers', recordId: '11111111-1111-4111-8111-111111111111', action: 'update' };
  assert.equal(unchangedAuditUpdate({ ...row, before: { name: 'A', updated_at: 'a' }, after: { name: 'A', updated_at: 'b' } }), true);
  assert.equal(recordsToDate([{ ...row, before: { name: 'A', updated_at: 'a' }, after: { name: 'A', updated_at: 'b' } }]).size, 0);
  assert.deepEqual(Array.from(recordsToDate([{ ...row, before: { name: 'A' }, after: { name: 'B' } }]).keys()), ['suppliers']);
}

/** The accounts writer in SQL (a CSV import) leaves out the same updates. */
async function testAccountImportLines() {
  const statements: Array<{ sql: string; params: any[] }> = [];
  const mg: any = { query: async (sql: string, params: any[]) => { statements.push({ sql, params }); return [{ count: 0 }]; } };
  const id = '11111111-1111-4111-8111-111111111111';
  await insertAccountAudits(mg, [
    { recordId: id, action: 'update', before: { account_name: 'Travel' }, after: { account_name: 'Travel' } },
    { recordId: id, action: 'update', before: { account_name: 'Travel' }, after: { account_name: 'Trips' } },
  ], { userId: null });
  const insert = statements.find((statement) => statement.sql.includes('INSERT INTO audit_log'))!;
  assert.deepEqual(insert.params[3], [JSON.stringify({ account_name: 'Trips' })], 'only the changed line is written');

  statements.length = 0;
  await insertAccountAudits(mg, [{ recordId: id, action: 'update', before: { a: 1 }, after: { a: 1 } }], { userId: null });
  assert.equal(statements.length, 0, 'nothing written, nothing dated');
}

// --- The writers whose only change may be a secret they never write (point 8 of the lot) ---

const cipher = { encrypt: (value: string) => `enc:${value}`, canEncrypt: () => true, decrypt: (value: string) => value.replace(/^enc:/, '') };
const providerRegistry = { validate: () => [], get: () => true };

function auditServiceOn(manager: any) {
  return new AuditService({ manager } as any);
}

/** A query builder whose every step returns itself; `getOne` reads `result`, the lists are empty. */
function chain(result: () => unknown): any {
  const builder: any = new Proxy({}, {
    get: (_target, name) => {
      if (name === 'then') return undefined;
      if (name === 'getOne') return async () => result();
      if (name === 'getMany' || name === 'getRawMany') return async () => [];
      return () => builder;
    },
  });
  return builder;
}

function aiSettings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    id: 'settings-1', tenant_id: 'tenant-1', chat_enabled: false, mcp_enabled: false, provider_source: 'custom',
    chat_model_config_id: null, llm_provider: 'openai', llm_api_key_encrypted: 'enc:old-key', llm_endpoint_url: null,
    llm_model: 'gpt', mcp_key_max_lifetime_days: null, conversation_retention_days: null, web_search_enabled: false,
    llm_supports_vision: true, glpi_enabled: false, glpi_url: null, glpi_user_token_encrypted: null,
    glpi_app_token_encrypted: null, builtin_accepted_key: null, builtin_accepted_at: null, builtin_accepted_by: null,
    created_at: new Date('2026-01-01T00:00:00Z'), updated_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as AiSettings;
}

async function testAiSettingsModelKey() {
  const { manager, inserted } = recordingManager();
  const settings = aiSettings();
  manager.getRepository = (target: unknown) => (target === AiSettings
    ? { createQueryBuilder: () => chain(() => settings), save: async (value: AiSettings) => value, create: (data: any) => ({ ...settings, ...data }) }
    : { insert: async (row: any) => { inserted.push(row); return { identifiers: [{ id: 'row' }] }; } });
  const service = new AiSettingsService(
    { manager } as any,
    providerRegistry as any,
    cipher as any,
    { isConfigured: async () => true } as any,
    { readiness: async () => ({ errors: [], errorCode: null, usesBuiltin: false, builtinIdentity: null }) } as any,
    auditServiceOn(manager),
  );
  await service.update('tenant-1', { llm_model: 'gpt' });
  assert.equal(inserted.length, 0, 'a save with the same values and no key typed writes nothing');
  await service.update('tenant-1', { llm_api_key: 'new-key' });
  assert.equal(inserted.length, 1, 'a replaced key keeps its row');
  assert.equal(inserted[0].after_json.llm_api_key_replaced, true);
  assert.equal(inserted[0].before_json.llm_api_key_replaced, undefined);
  assert.ok(!JSON.stringify(inserted).includes('new-key') && !JSON.stringify(inserted).includes('old-key'), 'never the key, nor its cipher');
}

async function testAiSettingsGlpiTokens() {
  const { manager, inserted } = recordingManager();
  const settings = aiSettings({
    glpi_enabled: true, glpi_url: 'https://glpi.example.com/', glpi_user_token_encrypted: 'enc:old-user-token',
    glpi_app_token_encrypted: 'enc:old-app-token', glpi_last_test: null,
  } as Partial<AiSettings>);
  manager.getRepository = (target: unknown) => (target === AiSettings
    ? { createQueryBuilder: () => chain(() => settings), save: async (value: AiSettings) => value, create: (data: any) => ({ ...settings, ...data }) }
    : { insert: async (row: any) => { inserted.push(row); return { identifiers: [{ id: 'row' }] }; } });
  const service = new AiSettingsService(
    { manager } as any,
    providerRegistry as any,
    cipher as any,
    { isConfigured: async () => true } as any,
    { readiness: async () => ({ errors: [], errorCode: null, usesBuiltin: false, builtinIdentity: null }) } as any,
    auditServiceOn(manager),
  );
  await service.update('tenant-1', { glpi_enabled: true, glpi_url: 'https://glpi.example.com' });
  assert.equal(inserted.length, 0, 'the connection saved with the same values writes nothing');
  await service.update('tenant-1', { glpi_url: 'https://glpi.example.com', glpi_user_token: 'rotated-user-token' });
  assert.equal(inserted.length, 1, 'a replaced token keeps its row');
  assert.equal(inserted[0].after_json.glpi_user_token_replaced, true);
  assert.equal(inserted[0].after_json.glpi_app_token_replaced, undefined);
  assert.equal(inserted[0].after_json.llm_api_key_replaced, undefined);
  await service.update('tenant-1', { glpi_app_token: 'rotated-app-token' });
  assert.equal(inserted.length, 2, 'a replaced application token keeps its row');
  assert.equal(inserted[1].after_json.glpi_app_token_replaced, true);
  assert.ok(!/rotated-|old-user-token|old-app-token|enc:/.test(JSON.stringify(inserted)), 'never a token, nor its cipher');
}

async function testModelConfigKey() {
  const { manager, inserted } = recordingManager();
  const config: any = {
    id: 'model-1', tenant_id: 'tenant-1', name: 'Main', provider: 'openai', model: 'gpt', endpoint_url: null,
    api_key_encrypted: 'enc:old-key', supports_vision: true, price_input_eur_per_mtok: null, price_output_eur_per_mtok: null,
    price_cache_read_eur_per_mtok: null, reasoning_effort: null, llm_timeout_ms: null, status: 'active', is_default: false,
    created_at: new Date('2026-01-01T00:00:00Z'), updated_at: new Date('2026-01-01T00:00:00Z'), updated_by: 'someone',
  };
  manager.getRepository = (target: unknown) => (typeof target === 'function' && (target as any).name === 'AiModelConfig'
    ? { createQueryBuilder: () => chain(() => config), save: async (value: any) => value }
    : {
      insert: async (row: any) => { inserted.push(row); return { identifiers: [{ id: 'row' }] }; },
      findOne: async () => null,
      find: async () => [],
      createQueryBuilder: () => chain(() => null),
    });
  const service = new AiModelConfigService({ manager } as any, providerRegistry as any, cipher as any, auditServiceOn(manager));
  await service.update('tenant-1', 'model-1', { name: 'Main' }, { manager, userId: 'person-1' });
  assert.equal(inserted.length, 0, 'the same values: only updated_at and updated_by moved, nothing written');
  await service.update('tenant-1', 'model-1', { api_key: 'new-key' }, { manager, userId: 'person-1' });
  assert.equal(inserted.length, 1, 'a replaced key keeps its row');
  assert.equal(inserted[0].after_json.api_key_replaced, true);
  assert.ok(!JSON.stringify(inserted).includes('new-key'), 'never the key');
}

async function testPlatformKey() {
  const { manager, inserted } = recordingManager();
  const record: any = {
    id: 'platform-1', singleton: true, provider: 'openai', model: 'gpt', endpoint_url: null, api_key_encrypted: 'enc:old-key',
    rate_limit_tenant_per_minute: 30, rate_limit_user_per_hour: 60, updated_at: new Date('2026-01-01T00:00:00Z'),
    updated_by: 'someone', disclosure_name: 'Provider', disclosure_location: 'EU',
  };
  manager.getRepository = (target: unknown) => (typeof target === 'function' && (target as any).name === 'PlatformAiConfig'
    ? { createQueryBuilder: () => chain(() => ({ ...record })) }
    : { insert: async (row: any) => { inserted.push(row); return { identifiers: [{ id: 'row' }] }; } });
  manager.query = async (sql: string, params: unknown[]) => {
    if (!sql.includes('INSERT INTO platform_ai_config')) return [];
    const [provider, model, apiKey, endpoint, tenantLimit, userLimit, userId, name, location] = params as any[];
    Object.assign(record, {
      provider, model, api_key_encrypted: apiKey, endpoint_url: endpoint, rate_limit_tenant_per_minute: tenantLimit,
      rate_limit_user_per_hour: userLimit, updated_by: userId, disclosure_name: name, disclosure_location: location,
      updated_at: new Date(record.updated_at.getTime() + 60_000),
    });
    return [{ id: record.id }];
  };
  const service = new PlatformAiConfigService({ getRepository: manager.getRepository } as any, providerRegistry as any, cipher as any, auditServiceOn(manager));
  await service.updateConfig({}, 'person-1', { manager });
  assert.equal(inserted.length, 0, 'the same values: only updated_at and updated_by moved, nothing written');
  await service.updateConfig({ api_key: 'new-key' }, 'person-1', { manager });
  assert.equal(inserted.length, 1, 'a replaced key keeps its row');
  assert.equal(inserted[0].after_json.api_key_replaced, true);
  assert.ok(!JSON.stringify(inserted).includes('new-key'), 'never the key');
}

/**
 * A save that changed only rows of their own (a connection's protocols, an interface's middleware,
 * a document's lists) names it by a flag: the row is written, the record is dated, and its History
 * shows the flag as a change of its own (the screen labels it, `auditLogs.fields.<flag>`).
 */
function testChildListFlagsShowInTheHistory() {
  const cases: Array<[string, string]> = [
    ['connections', 'protocols_changed'],
    ['connections', 'servers_changed'],
    ['interfaces', 'middleware_applications_changed'],
    ['documents', 'contributors_changed'],
    ['documents', 'classifications_changed'],
    ['documents', 'relations_changed'],
  ];
  for (const [table, flag] of cases) {
    const recordId = '00000000-0000-4000-8000-000000000001';
    const before = { id: recordId, name: 'Same', updated_at: '2026-11-01T00:00:00.000Z' };
    const after = { ...before, updated_at: '2026-11-02T00:00:00.000Z', [flag]: true };
    assert.equal(unchangedAuditEntry({ action: 'update', before, after }), false, `${flag}: the row is written`);
    assert.deepEqual(recordsToDate([{ table, recordId, action: 'update', before, after, parent: null }]).get(table), [recordId], `${flag}: the record is dated`);
    const entry = recordHistoryEntry(table)!;
    const ctx = {
      entry, recordId, users: new Map(), versions: new Map(), references: new Map(), deleted: new Map(),
      readable: new Proxy({}, { get: () => true }), dimensions: new Map(), categories: new Map(), entityLabels: new Map(),
    } as unknown as PageContext;
    const item = presentItem({
      id: 'row-1', table_name: table, record_id: recordId, action: 'update', before_json: before, after_json: after,
      user_id: null, source: null, created_at: '2026-11-02T00:00:00.000Z', created_at_text: '2026-11-02T00:00:00.000Z',
    }, entry, ctx);
    assert.deepEqual(item.changes.map((change: any) => [change.field, change.after]), [[flag, true]], `${flag}: shown in the History`);
  }
}

async function run() {
  testEqualSidesAreUnchanged();
  testBookkeepingAndSecretsAreNoChange();
  testOnlyAnUpdateWithBothSides();
  await testWriteAuditLogReturnsNullAndDatesNothing();
  await testWriteAuditLogsKeepsTheChangedEntriesOfABatch();
  testTheDatingSharesTheDefinition();
  await testAccountImportLines();
  await testAiSettingsModelKey();
  await testAiSettingsGlpiTokens();
  await testModelConfigKey();
  await testPlatformKey();
  testChildListFlagsShowInTheHistory();
}

run().then(() => console.log('audit-unchanged-guard.spec: ok'), (error) => {
  console.error(error);
  process.exit(1);
});
