import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Features } from '../../config/features';
import { AiToolRegistry } from '../ai-tool.registry';
import { FIND_SETTING_MAX_RESULTS, findSettingWords } from '../ai-settings-pages';

// find_setting, called as the chat and POST /mcp call a tool (`AiToolRegistry.execute`): where a
// setting is set, in the person's language, and what this person may do there. The rights, the
// data access, the mode and the AI settings capability are simulated; the server's reading of
// them on a database is `ai-settings-access.spec.ts`.

type Persona = {
  isAdmin?: boolean;
  permissions?: Record<string, string>;
  limited?: boolean;
  aiSettingsAvailable?: boolean;
  locale?: string | null;
  frozen?: boolean;
};

function registry(persona: Persona) {
  const policy = {
    assertSurfaceAccess: async () => {
      if (persona.frozen) throw new ForbiddenException({ error: 'trial_expired', message: 'The trial has ended.' });
    },
    listReadableFamilies: async () => ({ readable: [], meeting: new Set<string>() }),
    canReadKnowledge: async () => false,
    assertWriteAccess: async () => { throw new Error('no write'); },
    effectiveAccess: async () => ({ isAdmin: persona.isAdmin === true, permissions: persona.permissions ?? {} }),
    getCapabilities: async () => ({ surfaces: { settings: { available: persona.aiSettingsAvailable === true } } }),
  };
  return new AiToolRegistry(
    {} as any, {} as any, policy as any, {} as any, {} as any,
    { find: async () => ({ web_search_enabled: false }) } as any,
    {} as any,
    { hasExecutedUndoablePreviewInConversation: async () => false } as any,
    { listOperations: () => [], getOperationOrNull: () => null } as any,
  );
}

function context(surface: 'chat' | 'mcp', persona: Persona) {
  return {
    tenantId: 'tenant-1',
    userId: 'user-1',
    isPlatformHost: false,
    surface,
    authMethod: surface === 'mcp' ? 'api_key' as const : 'jwt' as const,
    manager: {
      query: async (sql: string) => {
        if (/SELECT locale FROM users/.test(sql)) return [{ locale: persona.locale === undefined ? 'fr' : persona.locale }];
        if (/current_setting\('app\.da_mode'/.test(sql)) return [{ limited: false }];
        if (/data_access_mode = 'limited'/.test(sql)) return [{ limited: persona.limited === true }];
        if (/SELECT slug FROM tenants/.test(sql)) return [{ slug: 'acme' }];
        throw new Error(`unexpected query: ${sql}`);
      },
    } as any,
  };
}

async function find(persona: Persona, input: Record<string, unknown>, surface: 'chat' | 'mcp' = 'chat') {
  return registry(persona).execute(context(surface, persona) as any, 'find_setting', input) as Promise<any>;
}

async function withMode<T>(singleTenant: boolean, fn: () => Promise<T>): Promise<T> {
  const previous = { single: Features.SINGLE_TENANT, ai: Features.AI_SETTINGS_ENABLED, sso: Features.ENTRA_SSO, billing: Features.STRIPE_BILLING };
  Object.assign(Features as any, {
    SINGLE_TENANT: singleTenant,
    AI_SETTINGS_ENABLED: true,
    ENTRA_SSO: true,
    STRIPE_BILLING: !singleTenant,
  });
  try {
    return await fn();
  } finally {
    Object.assign(Features as any, { SINGLE_TENANT: previous.single, AI_SETTINGS_ENABLED: previous.ai, ENTRA_SSO: previous.sso, STRIPE_BILLING: previous.billing });
  }
}

const ADMINISTRATOR: Persona = { isAdmin: true, aiSettingsAvailable: true };
const BUDGET_MEMBER: Persona = { permissions: { budget: 'member', budget_ops: 'reader' } };
const BUDGET_READER: Persona = { permissions: { budget: 'reader', contracts: 'reader', suppliers: 'reader' } };
const LIMITED: Persona = { permissions: { budget: 'admin', budget_ops: 'admin' }, limited: true };
const AI_ADMIN: Persona = { permissions: { ai_settings: 'admin' }, aiSettingsAvailable: true };

async function testTheReportingCurrencyInFourLanguages() {
  await withMode(false, async () => {
    const french = await find(ADMINISTRATOR, { query: 'devise de reporting' });
    assert.deepEqual(french, {
      query: 'devise de reporting',
      language: 'fr',
      items: [{
        id: 'budget.currency',
        name: 'Devises',
        menu_path: 'Gestion budgétaire › Paramètres › Devises',
        matched_settings: ['Devise de reporting'],
        you_can_open: true,
        you_can_change: true,
        right_needed: null,
        path: '/ops/operations/currency',
        doc_url: 'https://doc.kadratis.com/fr/currencies/',
      }],
      total: 1,
      returned: 1,
      truncated: false,
      complete: true,
    });
    const cases: Array<[string, string, string]> = [
      ['en', 'reporting currency', 'Budget management › Settings › Currencies'],
      ['de', 'Reporting-Währung', 'Budgetverwaltung › Einstellungen › Währungen'],
      ['es', 'moneda de reporting', 'Gestión presupuestaria › Configuración › Monedas'],
    ];
    for (const [language, query, menuPath] of cases) {
      const result = await find(ADMINISTRATOR, { query, language });
      assert.deepEqual(result.items.map((item: any) => [item.id, item.menu_path]), [['budget.currency', menuPath]], language);
      assert.equal(result.language, language);
    }
    // The four languages are searched at once, whatever the language of the result.
    assert.equal((await find(ADMINISTRATOR, { query: 'Reporting-Währung', language: 'fr' })).items[0].menu_path, 'Gestion budgétaire › Paramètres › Devises');
    // The words of a question that name no setting are left out.
    assert.deepEqual(findSettingWords('Où se règle la devise de reporting ?'), ['devise', 'reporting']);
    assert.deepEqual(findSettingWords('Where is the reporting currency set?'), ['reporting', 'currency']);
  });
}

async function testWhatThePersonMayDo() {
  await withMode(false, async () => {
    // A budget member who reads the budget settings opens the page read only.
    const [member] = (await find(BUDGET_MEMBER, { query: 'devise de reporting' })).items;
    assert.equal(member.you_can_open, true);
    assert.equal(member.you_can_change, false);
    assert.equal(member.path, '/ops/operations/currency');
    assert.equal(member.right_needed, 'the right "Paramètres et opérations du budget" at the "Administrateur" level');

    // A budget reader: the page and the right, no address.
    const [reader] = (await find(BUDGET_READER, { query: 'devise de reporting' })).items;
    assert.equal(reader.you_can_open, false);
    assert.equal(reader.you_can_change, false);
    assert.equal(reader.right_needed, 'the right "Paramètres et opérations du budget" at the "Lecteur" level');
    assert.equal('path' in reader, false);
    assert.equal('page_url' in reader, false);
    assert.equal(reader.menu_path, 'Gestion budgétaire › Paramètres › Devises');

    // A limited person: reserved to people with access to all data, nothing else to try.
    const [limited] = (await find(LIMITED, { query: 'devise de reporting' })).items;
    assert.equal(limited.you_can_open, false);
    assert.equal(limited.right_needed, 'reserved to people with access to all data');
    assert.equal('path' in limited, false);

    // A library is managed by a right given on each library: it depends on the library.
    const [library] = (await find({ permissions: { knowledge: 'reader' } }, { query: 'bibliothèque', language: 'fr' })).items;
    assert.equal(library.id, 'knowledge.library');
    assert.equal(library.you_can_open, true);
    assert.equal(library.you_can_change, null);
    assert.match(library.right_needed, /depends on the library/);
  });
}

async function testTheInstallationIsHeldByTheOperatorInTheCloud() {
  await withMode(false, async () => {
    for (const query of ['courriel', 'TLS implicite', 'clé de recherche web', 'longueur maximale réponse', 'appel découverte']) {
      const result = await find(ADMINISTRATOR, { query });
      assert.deepEqual(result.items, [{ held_by: 'platform_operator', matched_words: findSettingWords(query) }], query);
      assert.match(result.note, /operator of the platform/);
      const text = JSON.stringify(result);
      for (const screen of ['Courriel', 'Installation', '/admin/installation', '/admin/ai', 'ops.email', 'org.ai', 'platform.']) {
        assert.equal(text.includes(screen), false, `${query}: ${screen}`);
      }
    }
    // The page's own settings stay on the Kad page of the workspace.
    const chat = await find(ADMINISTRATOR, { query: 'activer le chat' });
    assert.deepEqual(chat.items.map((item: any) => [item.id, item.path]), [['org.ai', '/admin/ai']]);
  });
}

async function testTheInstallationOnSite() {
  await withMode(true, async () => {
    const email = (await find(ADMINISTRATOR, { query: 'courriel' })).items;
    assert.deepEqual(email.map((item: any) => [item.id, item.menu_path, item.you_can_open, item.path]), [
      ['ops.email', 'Administration › Installation › Courriel', true, '/admin/installation/email'],
    ]);
    const key = (await find(ADMINISTRATOR, { query: 'clé de recherche web' })).items;
    assert.deepEqual(key.map((item: any) => [item.id, item.you_can_open, item.matched_settings]), [['org.ai', true, ['Clé de recherche web']]]);
    // An AI settings administrator who does not run the installation: the page and the right it asks.
    const [aiAdmin] = (await find(AI_ADMIN, { query: 'clé de recherche web' })).items;
    assert.equal(aiAdmin.id, 'org.ai');
    assert.equal(aiAdmin.you_can_open, false);
    assert.equal(aiAdmin.right_needed, 'the Administrator role');
    assert.equal('path' in aiAdmin, false);
    const [aiEmail] = (await find(AI_ADMIN, { query: 'courriel' })).items;
    assert.deepEqual([aiEmail.id, aiEmail.you_can_open, aiEmail.right_needed], ['ops.email', false, 'the Administrator role']);
    // Pages this installation does not have: billing, sample data, the platform.
    for (const query of ['numéro de TVA', 'données d\'exemple', 'appel découverte']) {
      assert.deepEqual((await find(ADMINISTRATOR, { query })).items, [], query);
    }
  });
  // Authentication without the Microsoft connection: not offered.
  await withMode(false, async () => {
    (Features as any).ENTRA_SSO = false;
    assert.deepEqual((await find(ADMINISTRATOR, { query: 'Microsoft Entra' })).items, []);
  });
}

async function testNoMatchAndSeveralPages() {
  await withMode(false, async () => {
    const none = await find(ADMINISTRATOR, { query: 'fuseau horaire' });
    assert.deepEqual(none.items, []);
    assert.equal(none.total, 0);
    assert.equal(none.complete, true);
    assert.match(none.note, /No settings page holds these words/);
    assert.match(none.note, /list_help_topics/);

    const currencies = await find(ADMINISTRATOR, { query: 'devises' });
    assert.deepEqual(currencies.items.map((item: any) => item.id), ['budget.settings-home', 'budget.currency']);

    const portfolio = await find(ADMINISTRATOR, { query: 'portefeuille' });
    assert.equal(portfolio.returned, FIND_SETTING_MAX_RESULTS);
    assert.ok(portfolio.total > FIND_SETTING_MAX_RESULTS);
    assert.equal(portfolio.truncated, true);
    assert.equal(portfolio.complete, false);
  });
}

async function testMcpLinksAndLanguages() {
  const previous = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = 'https://app.example.test';
  try {
    await withMode(true, async () => {
      const [item] = (await find({ ...ADMINISTRATOR, locale: null }, { query: 'reporting currency' }, 'mcp')).items;
      assert.equal(item.page_url, 'https://app.example.test/ops/operations/currency');
      assert.equal(item.path, '/ops/operations/currency');
      // Without a known language, the four of them.
      assert.equal(item.menu_path, 'en: Budget management › Settings › Currencies; fr: Gestion budgétaire › Paramètres › Devises; de: Budgetverwaltung › Einstellungen › Währungen; es: Gestión presupuestaria › Configuración › Monedas');
      assert.equal(item.doc_url, 'https://doc.kadratis.com/currencies/');
      const [reader] = (await find({ ...BUDGET_READER, locale: null }, { query: 'reporting currency' }, 'mcp')).items;
      assert.equal(reader.you_can_open, false);
      assert.equal('page_url' in reader, false);
      assert.equal('path' in reader, false);
      // In the chat, the path alone.
      const [chat] = (await find(ADMINISTRATOR, { query: 'reporting currency' })).items;
      assert.equal('page_url' in chat, false);
    });
  } finally {
    if (previous === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = previous;
  }
}

async function testTheToolForEveryAssistantUser() {
  const tools = registry({});
  const listed = tools.listRegisteredTools().find((tool) => tool.name === 'find_setting')!;
  assert.deepEqual([listed.category, listed.readOnly, listed.surfaces], ['discovery', true, ['chat', 'mcp']]);
  for (const surface of ['chat', 'mcp'] as const) {
    const names = (await tools.listAvailableTools(context(surface, {}) as any)).map((tool) => tool.name);
    assert.ok(names.includes('find_setting'), `${surface}: offered to a person who reads nothing`);
  }
  await assert.rejects(find({}, { query: '' }), /query/);
  await assert.rejects(find({}, { query: 'x'.repeat(201) }), /query/);
  await assert.rejects(find({}, { query: 'devise', language: 'it' }), /language/);
  // A frozen workspace or an expired trial: the assistant and MCP are off, this tool too.
  for (const surface of ['chat', 'mcp'] as const) {
    await assert.rejects(find({ ...ADMINISTRATOR, frozen: true }, { query: 'devise de reporting' }, surface), ForbiddenException);
  }
}

async function run() {
  await testTheReportingCurrencyInFourLanguages();
  await testWhatThePersonMayDo();
  await testTheInstallationIsHeldByTheOperatorInTheCloud();
  await testTheInstallationOnSite();
  await testNoMatchAndSeveralPages();
  await testMcpLinksAndLanguages();
  await testTheToolForEveryAssistantUser();
  console.log('ai-find-setting: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
