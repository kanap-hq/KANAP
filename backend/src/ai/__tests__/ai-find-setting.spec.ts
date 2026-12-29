import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Features } from '../../config/features';
import { AiToolRegistry } from '../ai-tool.registry';
import { normalizeHelpText } from '../ai-help-manual.service';
import { FIND_SETTING_MAX_RESULTS, SETTINGS_PAGES_MIRROR, findSettingQueryWords, findSettingWords, findSettings, type SettingsPageMirror, type SettingsPagesMirror } from '../ai-settings-pages';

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
  /** false: the account has no password of its own (it signs in through its directory). */
  localPassword?: boolean;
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
        // The workspace was never connected to Microsoft (a connected one: settings-history.integration.spec).
        if (/FROM tenants WHERE id = \$1 AND sso_provider = 'entra'/.test(sql)) return [];
        if (/password_hash/.test(sql)) return [{ has_password: persona.localPassword !== false }];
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
        menu_path: 'Budget › Paramètres › Devises',
        matched_settings: ['Devise de reporting'],
        you_can_open: true,
        you_can_change: true,
        right_needed: null,
        page_url: '/ops/operations/currency',
        doc_url: 'https://doc.kadratis.com/fr/currencies/',
        words_found: ['devise', 'reporting'],
        words_not_found: [],
      }],
      total: 1,
      returned: 1,
      truncated: false,
      complete: true,
    });
    const cases: Array<[string, string, string]> = [
      ['en', 'reporting currency', 'Budget › Settings › Currencies'],
      ['de', 'Reporting-Währung', 'Budget › Einstellungen › Währungen'],
      ['es', 'moneda de reporting', 'Presupuesto › Configuración › Monedas'],
    ];
    for (const [language, query, menuPath] of cases) {
      const result = await find(ADMINISTRATOR, { query, language });
      // First: "Währung" also ends "Aufbewahrung" (the retention of the Kad page), a lead behind it.
      assert.deepEqual([result.items[0].id, result.items[0].menu_path], ['budget.currency', menuPath], language);
      assert.equal(result.language, language);
    }
    // The four languages are searched at once, whatever the language of the result.
    assert.equal((await find(ADMINISTRATOR, { query: 'Reporting-Währung', language: 'fr' })).items[0].menu_path, 'Budget › Paramètres › Devises');
    // The two toggles of the utilities, on the page of the vulnerabilities (hidden while their feed is off).
    if (Features.VULNERABILITY_FEED_ENABLED) for (const [language, query, label] of [
      ['fr', 'inclure les utilitaires dans les alertes', 'Inclure les utilitaires dans les alertes de vulnérabilité'],
      ['en', 'record the utilities read in the inventory', 'Record the utilities read in the inventory'],
    ] as const) {
      const [first] = (await find(ADMINISTRATOR, { query, language })).items;
      assert.ok(JSON.stringify(first).includes(label), `${query}: ${JSON.stringify(first)}`);
    }
    // The words of a question that name no setting are left out.
    assert.deepEqual(findSettingWords('Où se règle la devise de reporting ?'), ['devise', 'reporting']);
    assert.deepEqual(findSettingWords('Where is the reporting currency set?'), ['reporting', 'currency']);
    // A question typed with combining accents (NFD) reads as the same words, written composed.
    const decomposed = 'Où se règle la devise de réporting ?'.normalize('NFD');
    assert.deepEqual(findSettingQueryWords(decomposed), findSettingQueryWords('Où se règle la devise de réporting ?'));
    assert.deepEqual(findSettingQueryWords(decomposed).map((word) => word.said), ['devise', 'réporting']);
    assert.equal((await find(ADMINISTRATOR, { query: 'Währung'.normalize('NFD') })).items[0].id, 'budget.currency');
    // Each word as the person wrote it, and the form searched.
    assert.deepEqual(findSettingQueryWords('Wo ist der Dunkelmodus, Reporting-Währung?'), [
      { key: 'dunkel', said: 'Dunkelmodus' }, { key: 'reporting', said: 'Reporting' }, { key: 'wahrung', said: 'Währung' },
    ]);
  });
}

async function testWhatThePersonMayDo() {
  await withMode(false, async () => {
    // A budget member who reads the budget settings opens the page read only.
    const [member] = (await find(BUDGET_MEMBER, { query: 'devise de reporting' })).items;
    assert.equal(member.you_can_open, true);
    assert.equal(member.you_can_change, false);
    assert.equal(member.page_url, '/ops/operations/currency');
    assert.equal(member.right_needed, 'the right "Paramètres et opérations du budget" at the "Administrateur" level');
    // Who gives a right: an administrator of the workspace, never the platform.
    assert.equal(member.granted_by, 'an administrator of this workspace');

    // A budget reader: the page and the right, no address.
    const [reader] = (await find(BUDGET_READER, { query: 'devise de reporting' })).items;
    assert.equal(reader.you_can_open, false);
    assert.equal(reader.you_can_change, false);
    assert.equal(reader.right_needed, 'the right "Paramètres et opérations du budget" at the "Lecteur" level');
    assert.equal('page_url' in reader, false);
    assert.equal(reader.granted_by, 'an administrator of this workspace');
    assert.equal(reader.menu_path, 'Budget › Paramètres › Devises');

    // A limited person: reserved to people with access to all data, nothing else to try.
    const [limited] = (await find(LIMITED, { query: 'devise de reporting' })).items;
    assert.equal(limited.you_can_open, false);
    assert.equal(limited.right_needed, 'reserved to people with access to all data');
    assert.equal(limited.granted_by, 'an administrator of this workspace');
    assert.equal('page_url' in limited, false);

    // The Security tab of the account opens, as on the screen, only for an account with a password of its own.
    for (const persona of [ADMINISTRATOR, BUDGET_READER]) {
      const [own] = (await find(persona, { query: 'mot de passe' })).items;
      assert.deepEqual([own.id, own.you_can_open, own.you_can_change, own.page_url, own.right_needed], ['account.security', true, true, '/settings/security', null]);
      const [none] = (await find({ ...persona, localPassword: false }, { query: 'mot de passe' })).items;
      assert.deepEqual([none.id, none.you_can_open, 'page_url' in none, 'granted_by' in none], ['account.security', false, false, false]);
      assert.match(none.right_needed, /a password of their own/);
    }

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
      // The operator's setting holds every word; pages that hold part of them may follow.
      const said = findSettingQueryWords(query).map((word) => word.said);
      assert.deepEqual(result.items[0], { held_by: 'platform_operator', words_found: said, words_not_found: [] }, query);
      assert.ok(result.items.slice(1).every((item: any) => item.words_not_found.length > 0), query);
      assert.match(result.note, /operator of the platform/);
      const text = JSON.stringify([result.items[0], result.note]);
      for (const screen of ['Courriel', 'Installation', '/admin/installation', '/admin/ai', 'ops.email', 'org.ai', 'platform.']) {
        assert.equal(text.includes(screen), false, `${query}: ${screen}`);
      }
    }
    // The page's own settings stay on the Kad page of the workspace.
    const [chat] = (await find(ADMINISTRATOR, { query: 'activer le chat' })).items;
    assert.deepEqual([chat.id, chat.page_url, chat.words_not_found], ['org.ai', '/admin/ai', []]);
  });
}

async function testTheInstallationOnSite() {
  await withMode(true, async () => {
    // The Security page of the installation, by the words of its sections: on site, its screen.
    const security: string[] = [];
    for (const [query, language, check] of SESSION_QUESTIONS) {
      const items = (await find(ADMINISTRATOR, { query, language })).items.slice(0, check === 'top3' ? 3 : 1);
      if (!items.some((item: any) => item.id === 'ops.security' && item.you_can_open)) security.push(`${query}: ${items.map((item: any) => item.id)}`);
    }
    assert.deepEqual(security, []);
    const email = (await find(ADMINISTRATOR, { query: 'courriel' })).items;
    assert.deepEqual(email.map((item: any) => [item.id, item.menu_path, item.you_can_open, item.page_url]), [
      ['ops.email', 'Administration › Installation › Courriel', true, '/admin/installation/email'],
    ]);
    const [key] = (await find(ADMINISTRATOR, { query: 'clé de recherche web' })).items;
    assert.deepEqual([key.id, key.you_can_open, key.matched_settings, key.words_not_found], ['org.ai', true, ['Clé de recherche web'], []]);
    // An AI settings administrator who does not run the installation: the page and the right it asks.
    const [aiAdmin] = (await find(AI_ADMIN, { query: 'clé de recherche web' })).items;
    assert.equal(aiAdmin.id, 'org.ai');
    assert.equal(aiAdmin.you_can_open, false);
    assert.equal(aiAdmin.right_needed, 'the Administrator role');
    assert.equal('page_url' in aiAdmin, false);
    const [aiEmail] = (await find(AI_ADMIN, { query: 'courriel' })).items;
    assert.deepEqual([aiEmail.id, aiEmail.you_can_open, aiEmail.right_needed], ['ops.email', false, 'the Administrator role']);
    // Pages this installation does not have: billing, sample data, the platform. Other pages may
    // hold part of the words, none holds them all.
    for (const query of ['numéro de TVA', 'données d\'exemple', 'appel découverte']) {
      const { items } = await find(ADMINISTRATOR, { query });
      assert.ok(items.every((item: any) => !('held_by' in item) && !/^(?:org\.billing|org\.sample-data|platform\.)/.test(item.id) && item.words_not_found.length > 0), query);
    }
  });
  // Authentication without the Microsoft connection: offered for OpenID Connect.
  await withMode(false, async () => {
    (Features as any).ENTRA_SSO = false;
    const { items } = await find(ADMINISTRATOR, { query: 'OpenID Connect' });
    assert.deepEqual([items[0]?.id, items[0]?.you_can_open], ['org.auth', true]);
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

    // The landing page of the budget settings is named by its own words, not by the pages it opens.
    const currencies = await find(ADMINISTRATOR, { query: 'devises' });
    assert.deepEqual(currencies.items.map((item: any) => item.id), ['budget.currency']);

    // The page named by the words first, then the pages whose names hold them.
    const columns = await find(ADMINISTRATOR, { query: 'colonnes budgétaires' });
    const columnIds = columns.items.map((item: any) => item.id).slice(0, 3);
    assert.deepEqual([columnIds[0], [...columnIds.slice(1)].sort()], ['budget.columns', ['budget.column-reset', 'budget.copy-budget']]);

    const portfolio = await find(ADMINISTRATOR, { query: 'portefeuille' });
    assert.equal(portfolio.returned, FIND_SETTING_MAX_RESULTS);
    assert.ok(portfolio.total > FIND_SETTING_MAX_RESULTS);
    assert.equal(portfolio.truncated, true);
    assert.equal(portfolio.complete, false);
  });
}

async function testTheCardsOfTheIntegrationsPage() {
  await withMode(false, async () => {
    const INFRASTRUCTURE_ADMIN: Persona = { permissions: { infrastructure: 'admin' } };
    const integrations = async (persona: Persona, query: string) =>
      (await find(persona, { query, language: 'en' })).items.find((item: any) => item.id === 'org.integrations');
    // The infrastructure administrator opens the page for Netbox, not for GLPI or PRTG (shown with the AI settings).
    const netbox = await integrations(INFRASTRUCTURE_ADMIN, 'Netbox');
    assert.deepEqual([netbox.you_can_open, netbox.you_can_change, netbox.page_url], [true, true, '/admin/integrations']);
    for (const query of ['GLPI', 'PRTG']) {
      const item = await integrations(INFRASTRUCTURE_ADMIN, query);
      assert.equal(item.you_can_open, false, query);
      assert.equal('page_url' in item, false, query);
      assert.equal(item.right_needed, 'the right "AI settings" at the "Admin" level', query);
    }
    // The AI settings administrator: the other way round.
    const glpi = await integrations(AI_ADMIN, 'GLPI');
    assert.deepEqual([glpi.you_can_open, glpi.page_url], [true, '/admin/integrations']);
    const hidden = await integrations(AI_ADMIN, 'Netbox');
    assert.deepEqual([hidden.you_can_open, 'page_url' in hidden, hidden.right_needed], [false, false, 'the right "Infrastructure" at the "Admin" level']);
    // The page's name alone: the page's rule, which either right meets.
    assert.equal((await integrations(INFRASTRUCTURE_ADMIN, 'Integrations')).you_can_open, true);
    // A person without either right: each right said once.
    const none = await integrations({ permissions: { tasks: 'reader' }, aiSettingsAvailable: true }, 'Integrations');
    assert.equal(none.right_needed, 'one of: the right "AI settings" at the "Admin" level; or the right "Infrastructure" at the "Admin" level');
    const glpiNone = await integrations({ permissions: { tasks: 'reader' } }, 'GLPI');
    assert.equal(glpiNone.right_needed, 'the right "AI settings" at the "Admin" level');
    // Asked by name, the page lists only the cards the person sees.
    const byName = await integrations(INFRASTRUCTURE_ADMIN, 'integrations');
    assert.deepEqual([byName.you_can_open, byName.you_can_change], [true, true]);
    assert.ok(byName.matched_settings.every((name: string) => !/GLPI|PRTG/.test(name)), byName.matched_settings.join());
    // Two cards, one seen: the seen one listed, the other said by its right, without its name.
    const both = await integrations(INFRASTRUCTURE_ADMIN, 'GLPI Netbox');
    assert.deepEqual([both.you_can_open, both.you_can_change, both.matched_settings], [true, true, ['Netbox inventory']]);
    assert.equal(both.more_settings_need, 'the right "AI settings" at the "Admin" level');
    assert.equal((await integrations(INFRASTRUCTURE_ADMIN, 'Netbox')).more_settings_need, undefined);
  });
  // On site, the AI settings turned off in the configuration: no right opens the GLPI card, and the
  // answer says so instead of naming a right the Administrator already has.
  await withMode(true, async () => {
    (Features as any).AI_SETTINGS_ENABLED = false;
    const item = (await find(ADMINISTRATOR, { query: 'GLPI', language: 'en' })).items.find((found: any) => found.id === 'org.integrations');
    assert.deepEqual([item.you_can_open, item.right_needed], [false, 'not offered on this installation: its configuration turns the AI settings off']);
    // No right helps: no one is named to give it.
    assert.equal('granted_by' in item, false);
    const kad = (await find(ADMINISTRATOR, { query: 'Netbox', language: 'en' })).items.find((found: any) => found.id === 'org.integrations');
    assert.equal(kad.you_can_open, true);
  });
  // What the installation does not offer is said first, to everyone, limited access included.
  for (const singleTenant of [true, false]) {
    await withMode(singleTenant, async () => {
      (Features as any).AI_SETTINGS_ENABLED = false;
      for (const persona of [LIMITED, { ...LIMITED, permissions: { infrastructure: 'admin', ai_settings: 'admin' } }, { ...ADMINISTRATOR, limited: true }]) {
        for (const query of ['GLPI', 'GLPI Netbox']) {
          const found = (await find(persona, { query, language: 'en' })).items.find((item: any) => item.id === 'org.integrations');
          const said = [found.right_needed, found.more_settings_need].filter(Boolean);
          assert.ok(said.length > 0 && said.every((text: string) => !/Administrator role/.test(text)), `${query}: ${JSON.stringify(said)}`);
          if (query === 'GLPI') assert.deepEqual(said, ['not offered on this installation: its configuration turns the AI settings off'], query);
        }
      }
    });
  }
}

async function testTheAdministratorRoleForALimitedPerson() {
  await withMode(false, async () => {
    // A limited person is refused the AI settings right, the Administrator role still opens the page.
    const [kad] = (await find({ ...LIMITED, aiSettingsAvailable: true }, { query: 'activer le chat' })).items;
    assert.deepEqual([kad.id, kad.you_can_open, kad.right_needed], ['org.ai', false, 'the Administrator role']);
    const [sample] = (await find(LIMITED, { query: 'données d\'exemple' })).items;
    assert.deepEqual([sample.id, sample.you_can_open, sample.right_needed], ['org.sample-data', false, 'the Administrator role']);
    // Nothing opens the reporting currency to them: reserved, as before.
    assert.equal((await find(LIMITED, { query: 'devise de reporting' })).items[0].right_needed, 'reserved to people with access to all data');
  });
}

// Everyday questions, as a person types them, with the page an Administrator should get in the
// cloud (`held` for a setting the operator of the platform holds, null for no result): first, or among
// the first three. For a setting that no page holds (`*`), the words that name it are said not
// found by the first result.
type Check = 'first' | 'top3' | string[];
// The sessions, the links and the retention of sign-in events: the Security page of the installation.
// "expiration du lien": the notification of a contract's expiration holds "expiration", before it.
const SESSION_QUESTIONS: Array<[string, 'en' | 'fr' | 'de' | 'es', ('first' | 'top3')?]> = [
  ['session', 'fr'], ['durée de session', 'fr'], ['délai de session', 'fr'], ['déconnexion automatique', 'fr'],
  ['expiration du lien', 'fr', 'top3'], ['conservation des connexions', 'fr'],
  ['session', 'en'], ['session timeout', 'en'], ['automatic sign-out', 'en'], ['link expiry', 'en'], ['sign-in events retention', 'en'],
  ['Sitzung', 'de'], ['sesión', 'es'],
];

const EVERYDAY_QUESTIONS: Array<[string, 'en' | 'fr' | 'de' | 'es', string | null, Check?]> = [
  ['Où se règle la devise de reporting ?', 'fr', 'budget.currency', 'first'],
  ['Where is the reporting currency set?', 'en', 'budget.currency', 'first'],
  ['Wo stellt man die Reporting-Währung ein?', 'de', 'budget.currency', 'first'],
  ['¿Dónde se configura la moneda de reporting?', 'es', 'budget.currency', 'first'],
  ['Où règle-t-on le serveur SMTP ?', 'fr', 'held', 'first'],
  ['SMTP server', 'en', 'held', 'first'],
  ['SMTP-Server', 'de', 'held', 'first'],
  ['servidor SMTP', 'es', 'held', 'first'],
  ...SESSION_QUESTIONS.map(([query, language, check]): [string, 'en' | 'fr' | 'de' | 'es', string, Check] => [query, language, 'held', check ?? 'first']),
  ['mode sombre', 'fr', 'account.appearance', 'first'],
  ['dark mode', 'en', 'account.appearance', 'first'],
  ['Dunkelmodus', 'de', 'account.appearance', 'first'],
  ['modo oscuro', 'es', 'account.appearance', 'first'],
  ['colonnes budgétaires', 'fr', 'budget.columns', 'first'],
  ['Budget columns', 'en', 'budget.columns', 'first'],
  ['Budgetspalten', 'de', 'budget.columns', 'first'],
  ['Columnas presupuestarias', 'es', 'budget.columns', 'first'],
  ['geler les données', 'fr', 'budget.freeze', 'first'],
  ['freeze the data', 'en', 'budget.freeze', 'first'],
  ['Daten einfrieren', 'de', 'budget.freeze', 'first'],
  ['Où puis-je changer la langue ?', 'fr', 'account.profile', 'first'],
  ['Where should I set my language?', 'en', 'account.profile', 'first'],
  ['Wo kann ich die Sprache ändern?', 'de', 'account.profile', 'first'],
  ['¿Dónde puedo cambiar el idioma?', 'es', 'account.profile', 'first'],
  ['mot de passe', 'fr', 'account.security', 'first'],
  ['password', 'en', 'account.security', 'first'],
  ['config', 'en', null],
  // The tab named after it, as Netbox. The connection comes with it.
  ['GLPI', 'fr', 'it.settings-glpi', 'first'],
  ['GLPI', 'en', 'org.integrations', 'top3'],
  ['Netbox', 'en', 'it.settings-netbox', 'first'],
  ['devise', 'fr', 'budget.currency', 'first'],
  ['Währung', 'de', 'budget.currency', 'first'],
  ['rôles', 'fr', 'org.roles', 'first'],
  ['Rollen', 'de', 'org.roles', 'first'],
  ['roles', 'es', 'org.roles', 'first'],
  ['Where are the currency settings?', 'en', 'budget.currency', 'first'],
  ['Où sont les paramètres de devise ?', 'fr', 'budget.currency', 'first'],
  ['Où se trouvent les devises ?', 'fr', 'budget.currency', 'first'],
  ['Wo sind die Währungseinstellungen?', 'de', 'budget.currency', 'first'],
  ['¿Dónde está la moneda?', 'es', 'budget.currency', 'first'],
  ['How do I turn on email notifications?', 'en', 'account.notifications', 'first'],
  ['How do I enable dark mode?', 'en', 'account.appearance', 'first'],
  ['Où activer les notifications par e-mail ?', 'fr', 'account.notifications', 'first'],
  ['Wo finde ich die Benachrichtigungen per E-Mail?', 'de', 'account.notifications', 'first'],
  ['¿Dónde están los ajustes de moneda?', 'es', 'budget.currency', 'first'],
  ['account settings', 'en', 'account.profile', 'first'],
  ['Where are my account settings?', 'en', 'account.profile', 'first'],
  ['paramètres de mon compte', 'fr', 'account.profile', 'first'],
  ['Kontoeinstellungen', 'de', 'account.profile', 'first'],
  ['Mein Konto', 'de', 'account.profile', 'first'],
  ['configuración de mi cuenta', 'es', 'account.profile', 'first'],
  ['default currency', 'en', 'budget.currency', 'first'],
  ['allowed currencies', 'en', 'budget.currency', 'first'],
  ['exchange rates', 'en', 'budget.currency', 'first'],
  ['email notifications', 'en', 'account.notifications', 'first'],
  ['Where do I upload our logo?', 'en', 'org.branding', 'first'],
  ['invite a user', 'en', 'org.users', 'first'],
  ['lifecycle states', 'en', 'it.settings-lists', 'first'],
  ['scoring criteria', 'en', 'portfolio.settings-criteria', 'first'],
  ['AI model', 'en', 'org.ai-models', 'first'],
  ['conversation retention', 'en', 'org.ai', 'first'],
  ['taux de change', 'fr', 'budget.currency', 'first'],
  ['notifications e-mail', 'fr', 'account.notifications', 'first'],
  ['inviter un utilisateur', 'fr', 'org.users', 'first'],
  ['modèles de phases', 'fr', 'portfolio.settings-phase-templates', 'first'],
  ['compétences', 'fr', 'portfolio.settings-skills', 'first'],
  ['mon nom', 'fr', 'account.profile', 'first'],
  ['Benachrichtigungen per E-Mail', 'de', 'account.notifications', 'first'],
  ['Logo hochladen', 'de', 'org.branding', 'first'],
  ['Wechselkurse', 'de', 'budget.currency', 'first'],
  ['Darstellung', 'de', 'account.appearance', 'first'],
  ['Spracheinstellung', 'de', 'account.profile', 'first'],
  ['Benutzereinstellungen', 'de', 'org.users', 'first'],
  ['Startseite', 'de', 'home.personalize', 'first'],
  ['tipos de cambio', 'es', 'budget.currency', 'first'],
  ['notificaciones por correo', 'es', 'account.notifications', 'first'],
  ['subir el logo', 'es', 'org.branding', 'first'],
  ['activar el chat', 'es', 'org.ai', 'first'],
  ['mis notificaciones', 'es', 'account.notifications', 'first'],
  ['contract renewal', 'en', 'contracts.decision-window', ['renewal']],
  ['criticité métier', 'fr', 'it.settings-lists', ['métier']],
  ['roles and permissions', 'en', 'org.roles', ['permissions']],
  ['single sign on', 'en', 'org.auth', ['single']],
  ['theme sombre', 'fr', 'account.appearance', ['theme']],
  ['logo de l\'entreprise', 'fr', 'org.branding', 'first'],
  ['gel du budget', 'fr', 'budget.freeze', 'first'],
  ['gel du budget', 'en', 'budget.freeze', 'first'],
  ['budget freeze', 'fr', 'budget.freeze', 'first'],
  ['Budget freeze', 'de', 'budget.freeze', 'first'],
  ['budget freeze', 'es', 'budget.freeze', 'first'],
  ['congelar el presupuesto', 'es', 'budget.freeze', 'first'],
  ['freeze', 'en', 'budget.freeze', 'first'],
  ['Where do I freeze data?', 'en', 'budget.freeze', 'first'],
  ['Budgetspalten', 'fr', 'budget.columns', 'first'],
  ['colonnes', 'fr', 'budget.columns', 'first'],
  ['Où se règlent les colonnes ?', 'fr', 'budget.columns', 'first'],
  ['columnas', 'es', 'budget.columns', 'first'],
  ['columns', 'en', 'budget.columns', 'first'],
  ['sources', 'en', 'portfolio.settings-classification', 'first'],
  ['sources', 'fr', 'portfolio.settings-classification', 'first'],
  ['plan', 'en', 'org.billing', 'first'],
  ['plan', 'fr', 'org.billing', 'first'],
  ['plan', 'de', 'org.billing', 'first'],
  ['allocation mode', 'en', 'budget.allocation-default', 'first'],
  ['modo de asignación', 'es', 'budget.allocation-default', 'first'],
  ['méthode de ventilation', 'fr', 'budget.allocation-default', 'first'],
  ['profile', 'en', 'account.profile', 'first'],
  ['Where do I change my profile?', 'en', 'account.profile', 'first'],
  ['Où modifier mon profil ?', 'fr', 'account.profile', 'first'],
  ['Profil', 'de', 'account.profile', 'first'],
  ['perfil', 'es', 'account.profile', 'first'],
  ['How do I connect GLPI?', 'en', 'org.integrations', 'top3'],
  ['Où brancher GLPI ?', 'fr', 'org.integrations', 'top3'],
  ['GLPI URL', 'en', 'org.integrations', 'first'],
  ['lieux de GLPI', 'fr', 'it.settings-glpi', 'first'],
  ['logo', 'en', 'org.branding', 'first'],
  ['logo', 'fr', 'org.branding', 'first'],
  ['Logo', 'de', 'org.branding', 'first'],
  ['logo', 'es', 'org.branding', 'first'],
  ['Dark mode logo', 'en', 'org.branding', 'first'],
  ['Logo du mode clair', 'fr', 'org.branding', 'first'],
  ['Logo für den Dunkelmodus', 'de', 'org.branding', 'first'],
  ['Logo del modo oscuro', 'es', 'org.branding', 'first'],
  ['Where do I upload the company logo?', 'en', 'org.branding', 'first'],
  ['company logo', 'en', 'org.branding', 'first'],
  ['logo de notre société', 'fr', 'org.branding', 'first'],
  ['¿Dónde se configura el logo de la empresa?', 'es', 'org.branding', 'first'],
  ['mode de répartition', 'fr', 'budget.columns', 'first'],
  ['Verteilungsmodus', 'de', 'budget.columns', 'first'],
  ['lange', 'de', 'held', 'first'],
  ['limit', 'en', 'held', 'first'],
  ['Où se règle la devise de reporting dans Kadratis ?', 'fr', 'budget.currency', 'first'],
  ['Where do I set the reporting currency in Kadratis?', 'en', 'budget.currency', 'first'],
  ['Où se règle la devise de reporting pour 2026 ?', 'fr', 'budget.currency', 'first'],
  ['Comment changer la devise de reporting de notre société ?', 'fr', 'budget.currency', 'first'],
  ['Wo stelle ich die Reporting-Währung für unser Unternehmen ein?', 'de', 'budget.currency', 'first'],
  ['¿Dónde cambio la moneda de reporting de la empresa?', 'es', 'budget.currency', 'first'],
  ['Where can I change the language of the interface?', 'en', 'account.profile', 'first'],
  ['Où se règle la langue de l\'application ?', 'fr', 'account.profile', 'first'],
  ['Wo ändere ich meine Sprache in der App?', 'de', 'account.profile', 'first'],
  ['Where do I turn on email notifications for my tasks?', 'en', 'account.notifications', 'first'],
  ['Où activer les notifications par e-mail pour mes tâches ?', 'fr', 'account.notifications', 'first'],
  ['tâches', 'fr', 'account.notifications', 'top3'],
  ['tasks', 'en', 'account.notifications', 'top3'],
  ['tareas', 'es', 'account.notifications', 'top3'],
  ['currency', 'en', 'budget.currency', 'first'],
  ['my language', 'en', 'account.profile', 'first'],
  ['users', 'en', 'org.users', 'first'],
  ['audit log', 'en', 'org.audit-logs', 'first'],
  ['billing', 'en', 'org.billing', 'first'],
  ['freeze the budget', 'en', 'budget.freeze', 'first'],
  ['Budget einfrieren', 'de', 'budget.freeze', 'top3'],
  ['phase templates', 'en', 'portfolio.settings-phase-templates', 'first'],
  ['contract types', 'en', 'portfolio.settings-contract-types', 'first'],
  ['home page', 'en', 'home.personalize', 'first'],
  ['data access', 'en', 'org.data-access', 'first'],
  ['journal d\'audit', 'fr', 'org.audit-logs', 'first'],
  ['facturation', 'fr', 'org.billing', 'first'],
  ['geler le budget', 'fr', 'budget.freeze', 'first'],
  ['equipes', 'fr', 'portfolio.settings-teams', 'first'],
  ['la page d\'accueil', 'fr', 'home.personalize', 'first'],
  ['gel', 'fr', 'budget.freeze', 'first'],
  ['Phasenvorlagen', 'de', 'portfolio.settings-phase-templates', 'first'],
  ['Was sind Rollen', 'de', 'org.roles', 'first'],
  ['plantillas de fase', 'es', 'portfolio.settings-phase-templates', 'first'],
  ['esta pagina de inicio', 'es', 'home.personalize', 'first'],
  ['subscription plan', 'en', 'org.billing', 'first'],
  ['Where do I change our plan?', 'en', 'org.billing', 'first'],
  ['Abonnement Plan', 'de', 'org.billing', 'first'],
  ['statuts du cycle de vie', 'fr', 'it.settings-lists', 'first'],
  ['Où se règle le fuseau horaire de l\'organisation ?', 'fr', '*', ['fuseau', 'horaire']],
  // The Kad page holds "durée maximale" (of a conversation): before the sessions, in the first three.
  ['durée maximale de session', 'fr', 'held', 'top3'],
  ['délai de session des contrats', 'fr', '*', ['session']],
  ['zona horaria', 'es', '*', ['horaria']],
  ['time zone', 'en', '*', ['time']],
  ['AI spending limit', 'en', '*', ['spending']],
  ['monthly AI spending limit', 'en', '*', ['spending']],
  ['limite de dépenses IA', 'fr', '*', ['dépenses']],
  ['data backup', 'en', '*', ['backup']],
  ['sauvegarde des données', 'fr', '*', ['sauvegarde']],
  ['sauvegarde des données du budget', 'fr', '*', ['sauvegarde']],
  ['time zone for email notifications', 'en', '*', ['time', 'zone']],
  ['Zeitzone der Benachrichtigungen', 'de', '*', ['Zeitzone']],
  ['two factor sign in', 'en', '*', ['two', 'factor']],
  ['chart colors for budget columns', 'en', '*', ['chart', 'colors']],
  ['couleur des graphiques du budget', 'fr', '*', ['graphiques']],
  ['plan comptable', 'fr', '*', ['comptable']],
  ['exporter les données', 'fr', '*', ['exporter']],
];

async function testEverydayQuestions() {
  await withMode(false, async () => {
    const wrong: string[] = [];
    const idOf = (item: any) => (item === undefined ? null : 'held_by' in item ? 'held' : item.id);
    for (const [query, language, expected, check] of EVERYDAY_QUESTIONS) {
      const { items } = await find(ADMINISTRATOR, { query, language });
      const ids = items.map(idOf);
      if (expected === null) {
        if (items.length > 0) wrong.push(`${query}: ${ids}, expected nothing`);
      } else if (Array.isArray(check)) {
        if (items.length === 0 || (expected !== '*' && ids[0] !== expected)) wrong.push(`${query}: ${ids}, expected ${expected}`);
        else if (!check.every((word) => items[0].words_not_found.includes(word))) wrong.push(`${query}: ${items[0].words_not_found} not found by ${ids[0]}`);
      } else if (check === 'top3' ? !ids.slice(0, 3).includes(expected) : ids[0] !== expected) {
        wrong.push(`${query}: ${ids.slice(0, 3)}, expected ${expected} ${check}`);
      }
    }
    assert.deepEqual(wrong, []);
    assert.ok(EVERYDAY_QUESTIONS.length >= 180, `${EVERYDAY_QUESTIONS.length} questions`);
    // A word the screen never shows changes no result and no order: it is said not found by each.
    const unknown: string[] = [];
    for (const [query, language, expected] of EVERYDAY_QUESTIONS) {
      if (expected === null) continue;
      const plain = (await find(ADMINISTRATOR, { query, language })).items;
      const withWord = (await find(ADMINISTRATOR, { query: `${query} zorblax`, language })).items;
      if (JSON.stringify(withWord.map(idOf)) !== JSON.stringify(plain.map(idOf))) unknown.push(`${query} zorblax: ${withWord.map(idOf)}`);
      if (!withWord.every((item: any) => item.words_not_found.at(-1) === 'zorblax')) unknown.push(`${query} zorblax: not said`);
    }
    assert.deepEqual(unknown, []);
    // A result holds at least one word of the question, and says the others.
    for (const [query, language] of EVERYDAY_QUESTIONS) {
      const { items } = await find(ADMINISTRATOR, { query, language });
      assert.ok(items.every((item: any) => item.words_found.length > 0), query);
      for (const item of items) assert.equal(item.words_found.length + item.words_not_found.length, findSettingWords(query).length, query);
    }
    // The verbs of a question name nothing: "trouvent" is not said missing.
    const [devises] = (await find(ADMINISTRATOR, { query: 'Où trouvent les devises de reporting ?' })).items;
    assert.deepEqual([devises.id, devises.words_not_found], ['budget.currency', []]);
    // The two logos of the Branding page, by the words of its fields.
    for (const query of ['Logo du mode clair', 'Logo du mode sombre']) {
      const [logo] = (await find(ADMINISTRATOR, { query, language: 'fr' })).items;
      assert.deepEqual([logo.id, logo.words_not_found], ['org.branding', []], query);
    }
    // A person without any settings right: only the pages of their own account open, as on the
    // screen (the home page customisation is one of them).
    const nobody: Persona = { permissions: { tasks: 'reader' } };
    for (const query of ['Où se règle la devise de reporting ?', 'GLPI', 'Où puis-je changer la langue ?', 'paramètres de mon compte', 'Kontoeinstellungen']) {
      const { items } = await find(nobody, { query });
      assert.ok(items.length > 0, query);
      for (const item of items) {
        if ('held_by' in item) continue;
        assert.equal(item.you_can_open, item.id.startsWith('account.') || item.id === 'home.personalize', `${query}: ${item.id}`);
        if (!item.you_can_open) assert.deepEqual(['page_url' in item, 'page_url' in item, typeof item.right_needed], [false, false, 'string'], `${query}: ${item.id}`);
      }
    }
    // The quality of the match before what the person opens: "Sources" before a page that holds "source code".
    for (const persona of [nobody, BUDGET_READER]) {
      for (const language of ['en', 'fr'] as const) {
        const [first] = (await find(persona, { query: 'sources', language })).items;
        assert.deepEqual([first.id, first.you_can_open], ['portfolio.settings-classification', false], language);
      }
    }
    // Their own account first, before a page they do not open or a setting of the operator.
    for (const query of ['account settings', 'paramètres de mon compte', 'Kontoeinstellungen', 'Mein Konto', 'configuración de mi cuenta']) {
      assert.equal((await find(nobody, { query })).items[0].id, 'account.profile', query);
    }
    // Within a class of match, the pages the person opens come first and the operator's setting last.
    const order = (items: any[]) => items.map((item) => ('held_by' in item ? 2 : item.you_can_open ? 0 : 1));
    for (const query of ['account settings', 'clé API', 'utilisateurs']) {
      const ranks = order((await find(nobody, { query })).items);
      // Only within one class of match: compared on the items of the first class here.
      assert.ok(ranks.length > 0, query);
      assert.notEqual(ranks[0], 2, `${query}: the operator's setting is not first`);
    }
  });
}

// The end of a compound word typed alone finds the page whose word ends with it, among the first
// three; a page that holds the word itself stays before a page reached only by the end of a word.
async function testTheEndOfACompoundWord() {
  const ENDS: Array<[string, string]> = [
    ['spalten', 'budget.columns'], ['kennzahlen', 'budget.metrics-copy'], ['zonen', 'it.settings-lists'],
    ['kriterien', 'portfolio.settings-criteria'], ['werte', 'portfolio.settings-skills'], ['farben', 'org.branding'],
    ['farbe', 'org.branding'], ['konten', 'held'], ['bereich', 'budget.allocation-default'], ['zugriff', 'org.data-access'],
    ['daten', 'org.sample-data'], ['quellen', 'budget.metrics-copy'], ['kategorien', 'it.settings-lists'],
    ['rollen', 'it.settings-lists'], ['zeilen', 'agents.shared-context'], ['phasen', 'held'], ['laden', 'org.users'],
  ];
  const words = (page: SettingsPageMirror) => [page.label, ...page.settings.map((setting) => setting.label)]
    .flatMap((label) => Object.values(label).flat()).concat(Object.values(page.menu).flat())
    .flatMap((text) => normalizeHelpText(String(text)).split(/[^a-z0-9]+/).filter(Boolean));
  await withMode(false, async () => {
    const wrong: string[] = [];
    const idOf = (item: any) => ('held_by' in item ? 'held' : item.id);
    for (const [end, expected] of ENDS) {
      const ids = (await find(ADMINISTRATOR, { query: end, language: 'de' })).items.map(idOf);
      if (!ids.slice(0, 3).includes(expected)) wrong.push(`${end}: ${ids.slice(0, 3)}, expected ${expected}`);
    }
    for (const word of ['sprache', 'forme', 'porte', 'plano', 'wahrung', 'vider', 'table', 'poner', 'terminado']) {
      const own = SETTINGS_PAGES_MIRROR.pages.filter((page) => words(page).some((token) => token === word || token === `${word}s`)).map((page) => page.id);
      const byEnd = SETTINGS_PAGES_MIRROR.pages.filter((page) => !own.includes(page.id) && words(page).some((token) => token.endsWith(word) && token !== word)).map((page) => page.id);
      for (const language of ['en', 'fr', 'de', 'es'] as const) {
        const ids = (await find(ADMINISTRATOR, { query: word, language })).items.map(idOf);
        const lastOwn = Math.max(-1, ...own.map((id) => ids.indexOf(id)));
        const firstByEnd = Math.min(...byEnd.map((id) => ids.indexOf(id)).filter((index) => index >= 0));
        if (lastOwn > firstByEnd) wrong.push(`${word} (${language}): ${ids}`);
      }
    }
    assert.deepEqual(wrong, []);
  });
}

// Within one class of match, whatever the registry order: a page the person opens, then a page
// they do not open, then the setting held by the operator.
function testTheOrderWithinAClassOfMatch() {
  const words = { en: 'Widget colour', fr: 'Couleur du widget', de: 'Widget-Farbe', es: 'Color del widget' };
  const page = (id: string, scope: 'organization' | 'platform', open: any): SettingsPageMirror => ({
    id, scope: { cloud: scope, onprem: scope }, module: null, path: `/${id}`, tab: null, href: `/${id}`, open, change: open,
    availability: scope === 'platform' ? { cloud: ['platform'], onprem: false } : {}, doc: { page: null, reason: 'test' } as any,
    label: { en: id, fr: id, de: id, es: id }, menu: { en: [], fr: [], de: [], es: [] },
    settings: [{ key: 'k', installation: false, open: null, change: null, label: words }],
  });
  const mirror: SettingsPagesMirror = {
    installation_operator: { kind: 'platformAdmin' } as any,
    pages: [page('held', 'platform', { kind: 'platformAdmin' }), page('closed', 'organization', { kind: 'level', resource: 'budget', level: 'admin' }), page('opened', 'organization', { kind: 'signedIn' })],
  };
  const context = { mode: 'cloud' as const, hasLevel: () => false, isAdministrator: false, isPlatformAdmin: false, dataAccessLimited: false, custom: {} };
  const { items } = findSettings({ query: 'widget colour', language: 'en', context, features: {}, origin: null, mirror });
  assert.deepEqual(items.map((item: any) => ('held_by' in item ? 'held' : item.id)), ['opened', 'closed', 'held']);
}

async function testMcpLinksAndLanguages() {
  const previous = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = 'https://app.example.test';
  try {
    await withMode(true, async () => {
      const [item] = (await find({ ...ADMINISTRATOR, locale: null }, { query: 'reporting currency' }, 'mcp')).items;
      assert.equal(item.page_url, 'https://app.example.test/ops/operations/currency');
      assert.equal('path' in item, false);
      // Without a known language, the four of them.
      assert.equal(item.menu_path, 'en: Budget › Settings › Currencies; fr: Budget › Paramètres › Devises; de: Budget › Einstellungen › Währungen; es: Presupuesto › Configuración › Monedas');
      assert.equal(item.doc_url, 'https://doc.kadratis.com/currencies/');
      const [reader] = (await find({ ...BUDGET_READER, locale: null }, { query: 'reporting currency' }, 'mcp')).items;
      assert.equal(reader.you_can_open, false);
      assert.equal('page_url' in reader, false);
      // In the chat, the link in the app, placed right after the menu path.
      const [chat] = (await find(ADMINISTRATOR, { query: 'reporting currency' })).items;
      assert.equal(chat.page_url, '/ops/operations/currency');
      assert.deepEqual(Object.keys(chat).slice(0, 4), ['id', 'name', 'menu_path', 'page_url']);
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
  // The results are leads: the model chooses the page, and a missing accessory word does not matter.
  assert.match(listed.description, /leads ranked by likelihood\. Choose the page whose name and settings answer the question, not necessarily the first\./);
  assert.match(listed.description, /ignore a missing word that only qualifies the question/);
  assert.doesNotMatch(listed.description, /when no result holds every word/);
  // A lead only on the same subject: never the closest page whatever its subject.
  assert.match(listed.description, /give a page as a lead only if it deals with the same subject/);
  assert.doesNotMatch(listed.description, /closest page/);
  // The page's own link is the answer's link; the manual comes in addition.
  assert.match(listed.description, /`page_url` \(the link of the page, only when the person may open it: the answer gives it, `doc_url` comes in addition\)/);
  assert.doesNotMatch(listed.description, /`path`/);
  assert.match(listed.description, /`granted_by` \(who gives that right\)/);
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
  await testTheCardsOfTheIntegrationsPage();
  await testTheAdministratorRoleForALimitedPerson();
  await testEverydayQuestions();
  await testTheEndOfACompoundWord();
  testTheOrderWithinAClassOfMatch();
  await testMcpLinksAndLanguages();
  await testTheToolForEveryAssistantUser();
  console.log('ai-find-setting: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
