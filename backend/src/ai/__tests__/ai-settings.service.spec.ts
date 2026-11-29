import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { AI_LIMIT_OUT_OF_RANGE, AI_SETTINGS_DAY_BOUNDS } from '../ai-limit-bounds';
import { AiSettingsService } from '../ai-settings.service';
import { AiSettings } from '../ai-settings.entity';
import { Features } from '../../config/features';

function createMockSettings(overrides?: Partial<AiSettings>): AiSettings {
  return {
    id: 'settings-1',
    tenant_id: 'tenant-1',
    chat_enabled: false,
    mcp_enabled: false,
    chat_model_config_id: null,
    mcp_key_max_lifetime_days: null,
    conversation_retention_days: null,
    web_search_enabled: false,
    glpi_enabled: false,
    glpi_url: null,
    glpi_user_token_encrypted: null,
    glpi_app_token_encrypted: null,
    glpi_last_test: null,
    builtin_accepted_key: null,
    builtin_accepted_at: null,
    builtin_accepted_by: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

type Readiness = { errors: string[]; errorCode: string | null; usesBuiltin: boolean; builtinIdentity: unknown };
const READY: Readiness = { errors: [], errorCode: null, usesBuiltin: false, builtinIdentity: null };

function createService(settings: AiSettings, opts?: { readiness?: (configId: string | null) => Readiness; saved?: AiSettings[] }) {
  const queryBuilder: any = {
    addSelect: () => queryBuilder,
    where: () => queryBuilder,
    setLock: () => queryBuilder,
    getOne: async () => settings,
  };
  const repo = {
    manager: {
      getRepository: () => ({
        createQueryBuilder: () => queryBuilder,
        save: async (entity: AiSettings) => { opts?.saved?.push({ ...entity }); return entity; },
        create: (data: any) => ({ ...settings, ...data }),
        // The registry entries a save may assign: every id is an active entry of the workspace.
        findOne: async ({ where }: any) => ({ id: where.id, tenant_id: where.tenant_id, status: 'active' }),
      }),
    },
  };

  const providerRegistry = {
    validate: () => [],
    get: () => true,
  };

  const cipher = {
    encrypt: (v: string) => `enc:${v}`,
    canEncrypt: () => true,
  };

  const platformAiConfig = {
    isConfigured: async () => true,
  };

  const modelResolver = {
    readiness: async (_tenantId: string, configId: string | null) => (opts?.readiness ? opts.readiness(configId) : READY),
  };

  return new AiSettingsService(repo as any, providerRegistry as any, cipher as any, platformAiConfig as any, modelResolver as any);
}

async function testRejectsWebSearchWhenEnvVarAbsent() {
  const original = Features.AI_WEB_SEARCH_READY;
  try {
    (Features as any).AI_WEB_SEARCH_READY = false;
    const service = createService(createMockSettings());

    await assert.rejects(
      () => service.update('tenant-1', { web_search_enabled: true }),
      (error: any) => error.message === 'Web search is not available on this installation.',
    );
  } finally {
    (Features as any).AI_WEB_SEARCH_READY = original;
  }
}

async function testAcceptsWebSearchWhenEnvVarPresent() {
  const original = Features.AI_WEB_SEARCH_READY;
  try {
    (Features as any).AI_WEB_SEARCH_READY = true;
    const service = createService(createMockSettings());

    const result = await service.update('tenant-1', { web_search_enabled: true });
    assert.equal(result.web_search_enabled, true);
  } finally {
    (Features as any).AI_WEB_SEARCH_READY = original;
  }
}

async function testUnrelatedSaveDoesNotBlockWhenEnvVarRemoved() {
  const original = Features.AI_WEB_SEARCH_READY;
  try {
    // Simulate env var removed after web_search was already enabled
    (Features as any).AI_WEB_SEARCH_READY = false;
    const service = createService(createMockSettings({
      web_search_enabled: true,
    }));

    // Changing an unrelated field should not fail
    const result = await service.update('tenant-1', { conversation_retention_days: 30 });
    assert.equal(result.conversation_retention_days, 30);
    // web_search_enabled remains true from the original settings
    assert.equal(result.web_search_enabled, true);
  } finally {
    (Features as any).AI_WEB_SEARCH_READY = original;
  }
}

async function testEnablingGlpiRequiresUrlAndToken() {
  const service = createService(createMockSettings());

  await assert.rejects(
    () => service.update('tenant-1', { glpi_enabled: true }),
    (error: any) => {
      const msg = error.message || error.response?.message || '';
      return msg.includes('glpi_url');
    },
  );

  await assert.rejects(
    () => service.update('tenant-1', {
      glpi_url: 'https://glpi.internal',
      glpi_enabled: true,
    }),
    (error: any) => {
      const msg = error.message || error.response?.message || '';
      return msg.includes('glpi_user_token');
    },
  );
}

async function testGlpiSecretsAreStoredEncryptedAndHiddenInView() {
  const service = createService(createMockSettings());

  const updated = await service.update('tenant-1', {
    glpi_enabled: true,
    glpi_url: 'https://glpi.internal/helpdesk',
    glpi_user_token: 'user-secret',
    glpi_app_token: 'app-secret',
  });
  const view = await service.toView(updated);

  assert.equal(updated.glpi_enabled, true);
  assert.equal(updated.glpi_url, 'https://glpi.internal/helpdesk');
  assert.equal(updated.glpi_user_token_encrypted, 'enc:user-secret');
  assert.equal(updated.glpi_app_token_encrypted, 'enc:app-secret');
  assert.equal(view.glpi_enabled, true);
  assert.equal(view.glpi_url, 'https://glpi.internal/helpdesk');
  assert.equal(view.has_glpi_user_token, true);
  assert.equal(view.has_glpi_app_token, true);
}

async function testGlpiUrlNormalizesApiEndpointToBaseUrl() {
  const service = createService(createMockSettings());

  const updated = await service.update('tenant-1', {
    glpi_url: 'https://glpi.internal/helpdesk/apirest.php',
  });

  assert.equal(updated.glpi_url, 'https://glpi.internal/helpdesk');
}

async function testGlpiUrlNormalizesCopiedApiRoutes() {
  for (const root of ['https://glpi.internal', 'https://glpi.internal/HelpDesk']) {
    for (const suffix of ['', '/', '/apirest.php/', '/apirest.php/initsession', '/apirest.php/initSession/', '/apirest.php/Ticket/42', '/api.php/v1', '/api.php/v1/initSession/']) {
      const service = createService(createMockSettings());
      const updated = await service.update('tenant-1', {
        glpi_url: `${root}${suffix}?get_full_session=true#documentation`,
      });
      assert.equal(updated.glpi_url, new URL(root).toString(), `${root}${suffix}`);
    }
  }
  // Only complete legacy API path segments are stripped.
  for (const path of ['/my-apirest.php', '/apirest.php-backup', '/api.php/v10', '/api.php/v2']) {
    const service = createService(createMockSettings());
    const url = `https://glpi.internal${path}`;
    const updated = await service.update('tenant-1', { glpi_url: url });
    assert.equal(updated.glpi_url, url);
  }
}

// F1 SSRF: in multi-tenant (default here), saving an internal-IP outbound URL is rejected.
async function testRejectsInternalGlpiUrlInCloud() {
  const service = createService(createMockSettings());
  await assert.rejects(
    () => service.update('tenant-1', { glpi_url: 'http://10.0.0.5' }),
    (err: any) => /private or internal/i.test(String(err?.message)),
  );
}

const INCOMPLETE: Readiness = { errors: ['API key is required.'], errorCode: 'provider_invalid', usesBuiltin: false, builtinIdentity: null };
const NOT_CONFIRMED: Readiness = { errors: ['Confirm the included model.'], errorCode: 'builtin_not_accepted', usesBuiltin: true, builtinIdentity: { name: 'Included', location: 'EU', key: 'k1' } };

const refusedAsIncomplete = (error: any) => {
  assert.equal(error?.response?.message, 'AI chat cannot be enabled until the provider is fully configured.');
  assert.deepEqual(error?.response?.errors, ['API key is required.']);
  return true;
};

// The assistant is on and its model lost its key: the other settings still save; only turning the
// assistant on and changing its model are refused while the model is incomplete.
async function testIncompleteModelRefusesOnlyTurningOnAndChangingTheModel() {
  const active = () => createMockSettings({ chat_enabled: true, chat_model_config_id: 'model-a' });
  const incomplete = { readiness: () => INCOMPLETE };

  for (const input of [
    { conversation_retention_days: 30 },
    { mcp_key_max_lifetime_days: 90 },
    { mcp_enabled: true },
    { chat_model_config_id: 'model-a' }, // the same model: nothing changes
    { chat_enabled: false },
  ]) {
    const saved: AiSettings[] = [];
    const result = await createService(active(), { ...incomplete, saved }).update('tenant-1', input);
    assert.equal(saved.length, 1, `${JSON.stringify(input)} saves`);
    for (const [key, value] of Object.entries(input)) assert.equal((result as any)[key], value, key);
  }

  for (const input of [
    { chat_enabled: true },
    { chat_model_config_id: 'model-b' },
    { chat_model_config_id: null }, // back to the default entry, incomplete too
    { chat_enabled: true, conversation_retention_days: 30 },
  ]) {
    const saved: AiSettings[] = [];
    await assert.rejects(() => createService(active(), { ...incomplete, saved }).update('tenant-1', input), refusedAsIncomplete);
    assert.equal(saved.length, 0, `${JSON.stringify(input)} writes nothing`);
  }
}

// The assistant is off: its model may change to an incomplete one; turning it on is refused, in
// the same request as the model change too.
async function testIncompleteModelWhileTheAssistantIsOff() {
  const off = () => createMockSettings({ chat_enabled: false, chat_model_config_id: 'model-a' });
  const saved: AiSettings[] = [];
  const result = await createService(off(), { readiness: () => INCOMPLETE, saved }).update('tenant-1', { chat_model_config_id: 'model-b' });
  assert.equal(result.chat_model_config_id, 'model-b');
  assert.equal(saved.length, 1);

  await assert.rejects(
    () => createService(off(), { readiness: () => INCOMPLETE }).update('tenant-1', { chat_enabled: true, chat_model_config_id: 'model-b' }),
    refusedAsIncomplete,
  );
  // A complete model in the same request turns the assistant on.
  const on = await createService(off(), { readiness: (id) => (id === 'model-c' ? READY : INCOMPLETE) })
    .update('tenant-1', { chat_enabled: true, chat_model_config_id: 'model-c' });
  assert.equal(on.chat_enabled, true);
}

// The included model not confirmed: turning the assistant on needs the confirmation; any other
// change saves, as before.
async function testIncludedModelConfirmationStillRequiredToTurnOn() {
  await assert.rejects(
    () => createService(createMockSettings(), { readiness: () => NOT_CONFIRMED }).update('tenant-1', { chat_enabled: true }),
    (error: any) => error?.response?.code === 'BUILTIN_PROVIDER_CONFIRMATION_REQUIRED',
  );
  const active = createMockSettings({ chat_enabled: true });
  const result = await createService(active, { readiness: () => NOT_CONFIRMED }).update('tenant-1', { chat_model_config_id: 'model-b', conversation_retention_days: 7 });
  assert.equal(result.chat_model_config_id, 'model-b');
  assert.equal(result.conversation_retention_days, 7);
}

// The former model columns are gone: the request pipe drops their fields (whitelist), and a field
// that reaches the service anyway writes nothing.
async function testRemovedFieldsAreDropped() {
  const { ValidationPipe } = await import('@nestjs/common');
  const { UpdateAiSettingsDto } = await import('../dto/update-ai-settings.dto');
  const removed = {
    llm_provider: 'openai',
    llm_api_key: 'sk-removed',
    llm_endpoint_url: 'http://127.0.0.1:11434',
    llm_model: 'gpt-4o',
    provider_source: 'custom',
    llm_supports_vision: false,
  };
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const body = await pipe.transform({ ...removed, conversation_retention_days: 3 }, { type: 'body', metatype: UpdateAiSettingsDto });
  assert.deepEqual({ ...body }, { conversation_retention_days: 3 });

  const saved: AiSettings[] = [];
  const service = createService(createMockSettings(), { saved });
  const result = await service.update('tenant-1', { ...removed, conversation_retention_days: 3 } as any);
  for (const key of Object.keys(removed)) assert.equal(key in saved[0], false, `${key} is not written`);
  const view = await service.toView(result);
  for (const key of [...Object.keys(removed), 'has_llm_api_key']) assert.equal(key in view, false, `${key} is not in the view`);
}

async function testDaysOutOfTheirBoundsAreRefusedWithTheirCode() {
  // 3000000000 days passed the old check and overflowed the integer column (a 500).
  for (const field of ['conversation_retention_days', 'mcp_key_max_lifetime_days'] as const) {
    for (const value of [3_000_000_000, 3_651, 0, 1.5]) {
      const saved: AiSettings[] = [];
      const service = createService(createMockSettings(), { saved });
      const body = await service.update('tenant-1', { [field]: value }).then(
        () => assert.fail(`${field} ${value} should be refused`),
        (error: unknown) => {
          assert.ok(error instanceof BadRequestException, `${field} ${value}: expected a 400, got ${String(error)}`);
          return error.getResponse() as any;
        },
      );
      assert.equal(body.code, AI_LIMIT_OUT_OF_RANGE, `${field} ${value}`);
      assert.deepEqual(body.params, { min: 1, max: 3650 });
      assert.equal(saved.length, 0);
    }
    const accepted = await createService(createMockSettings()).update('tenant-1', { [field]: 3650 });
    assert.equal(accepted[field], 3650);
  }
  assert.deepEqual(AI_SETTINGS_DAY_BOUNDS, { min: 1, max: 3650 });
}

async function run() {
  await testRejectsWebSearchWhenEnvVarAbsent();
  await testAcceptsWebSearchWhenEnvVarPresent();
  await testUnrelatedSaveDoesNotBlockWhenEnvVarRemoved();
  await testEnablingGlpiRequiresUrlAndToken();
  await testGlpiSecretsAreStoredEncryptedAndHiddenInView();
  await testGlpiUrlNormalizesApiEndpointToBaseUrl();
  await testGlpiUrlNormalizesCopiedApiRoutes();
  await testRejectsInternalGlpiUrlInCloud();
  await testIncompleteModelRefusesOnlyTurningOnAndChangingTheModel();
  await testIncompleteModelWhileTheAssistantIsOff();
  await testIncludedModelConfirmationStillRequiredToTurnOn();
  await testRemovedFieldsAreDropped();
  await testDaysOutOfTheirBoundsAreRefusedWithTheirCode();
  console.log('ai-settings.service.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
