import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Features } from '../../config/features';
import { AiToolRegistry } from '../ai-tool.registry';
import { FIND_SETTING_MAX_RESULTS, findSettingQueryWords, findSettingWords, findSettings, type SettingsPageMirror, type SettingsPagesMirror } from '../ai-settings-pages';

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
        words_found: ['devise', 'reporting'],
        words_not_found: [],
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
    assert.deepEqual([chat.id, chat.path, chat.words_not_found], ['org.ai', '/admin/ai', []]);
  });
}

async function testTheInstallationOnSite() {
  await withMode(true, async () => {
    const email = (await find(ADMINISTRATOR, { query: 'courriel' })).items;
    assert.deepEqual(email.map((item: any) => [item.id, item.menu_path, item.you_can_open, item.path]), [
      ['ops.email', 'Administration › Installation › Courriel', true, '/admin/installation/email'],
    ]);
    const [key] = (await find(ADMINISTRATOR, { query: 'clé de recherche web' })).items;
    assert.deepEqual([key.id, key.you_can_open, key.matched_settings, key.words_not_found], ['org.ai', true, ['Clé de recherche web'], []]);
    // An AI settings administrator who does not run the installation: the page and the right it asks.
    const [aiAdmin] = (await find(AI_ADMIN, { query: 'clé de recherche web' })).items;
    assert.equal(aiAdmin.id, 'org.ai');
    assert.equal(aiAdmin.you_can_open, false);
    assert.equal(aiAdmin.right_needed, 'the Administrator role');
    assert.equal('path' in aiAdmin, false);
    const [aiEmail] = (await find(AI_ADMIN, { query: 'courriel' })).items;
    assert.deepEqual([aiEmail.id, aiEmail.you_can_open, aiEmail.right_needed], ['ops.email', false, 'the Administrator role']);
    // Pages this installation does not have: billing, sample data, the platform. Other pages may
    // hold part of the words, none holds them all.
    for (const query of ['numéro de TVA', 'données d\'exemple', 'appel découverte']) {
      const { items } = await find(ADMINISTRATOR, { query });
      assert.ok(items.every((item: any) => !('held_by' in item) && !/^(?:org\.billing|org\.sample-data|platform\.)/.test(item.id) && item.words_not_found.length > 0), query);
    }
  });
  // Authentication without the Microsoft connection: not offered.
  await withMode(false, async () => {
    (Features as any).ENTRA_SSO = false;
    const { items } = await find(ADMINISTRATOR, { query: 'Microsoft Entra' });
    assert.ok(items.every((item: any) => item.id !== 'org.auth' && item.words_not_found.length > 0), JSON.stringify(items));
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
    assert.deepEqual(columns.items.map((item: any) => item.id).slice(0, 3), ['budget.columns', 'budget.column-reset', 'budget.copy-budget']);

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
    assert.deepEqual([netbox.you_can_open, netbox.you_can_change, netbox.path], [true, true, '/admin/integrations']);
    for (const query of ['GLPI', 'PRTG']) {
      const item = await integrations(INFRASTRUCTURE_ADMIN, query);
      assert.equal(item.you_can_open, false, query);
      assert.equal('path' in item, false, query);
      assert.equal(item.right_needed, 'the right "AI settings" at the "Admin" level', query);
    }
    // The AI settings administrator: the other way round.
    const glpi = await integrations(AI_ADMIN, 'GLPI');
    assert.deepEqual([glpi.you_can_open, glpi.path], [true, '/admin/integrations']);
    const hidden = await integrations(AI_ADMIN, 'Netbox');
    assert.deepEqual([hidden.you_can_open, 'path' in hidden, hidden.right_needed], [false, false, 'the right "Infrastructure" at the "Admin" level']);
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

// Everyday questions, as a person types them, with the first page an Administrator gets in the
// cloud: `held` for a setting the operator of the platform holds, null for no page; and, when given,
// the words of the question that first result does not hold.
const EVERYDAY_QUESTIONS: Array<[string, 'en' | 'fr' | 'de' | 'es', string | null, string[]?]> = [
  ['Où se règle la devise de reporting ?', 'fr', 'budget.currency'],
  ['Where is the reporting currency set?', 'en', 'budget.currency'],
  ['Wo stellt man die Reporting-Währung ein?', 'de', 'budget.currency'],
  ['¿Dónde se configura la moneda de reporting?', 'es', 'budget.currency'],
  ['Où règle-t-on le serveur SMTP ?', 'fr', 'held'],
  ['SMTP server', 'en', 'held'],
  ['SMTP-Server', 'de', 'held'],
  ['servidor SMTP', 'es', 'held'],
  ['Où se règle le fuseau horaire de l\'organisation ?', 'fr', 'held', ['fuseau', 'horaire']],
  ['mode sombre', 'fr', 'account.appearance'],
  ['dark mode', 'en', 'account.appearance'],
  ['Dunkelmodus', 'de', 'account.appearance'],
  ['modo oscuro', 'es', 'account.appearance'],
  ['colonnes budgétaires', 'fr', 'budget.columns'],
  ['Budget columns', 'en', 'budget.columns'],
  ['Budgetspalten', 'de', 'budget.columns'],
  ['Columnas presupuestarias', 'es', 'budget.columns'],
  ['geler les données', 'fr', 'budget.freeze'],
  ['freeze the data', 'en', 'budget.freeze'],
  ['Daten einfrieren', 'de', 'budget.freeze'],
  ['Où puis-je changer la langue ?', 'fr', 'account.profile'],
  ['Where should I set my language?', 'en', 'account.profile'],
  ['Wo kann ich die Sprache ändern?', 'de', 'account.profile'],
  ['¿Dónde puedo cambiar el idioma?', 'es', 'account.profile'],
  ['mot de passe', 'fr', null],
  ['password', 'en', null],
  ['GLPI', 'fr', 'org.integrations'],
  ['Netbox', 'en', 'it.settings-netbox'],
  ['devise', 'fr', 'budget.currency'],
  ['Währung', 'de', 'budget.currency'],
  ['rôles', 'fr', 'org.roles'],
  ['Rollen', 'de', 'org.roles'],
  ['roles', 'es', 'org.roles'],
  ['Where are the currency settings?', 'en', 'budget.currency'],
  ['Où sont les paramètres de devise ?', 'fr', 'budget.currency'],
  ['Où se trouvent les devises ?', 'fr', 'budget.currency'],
  ['Wo sind die Währungseinstellungen?', 'de', 'budget.currency'],
  ['¿Dónde está la moneda?', 'es', 'budget.currency'],
  ['How do I turn on email notifications?', 'en', 'account.notifications'],
  ['How do I enable dark mode?', 'en', 'account.appearance'],
  ['Où activer les notifications par e-mail ?', 'fr', 'account.notifications'],
  ['Wo finde ich die Benachrichtigungen per E-Mail?', 'de', 'account.notifications'],
  ['¿Dónde están los ajustes de moneda?', 'es', 'budget.currency'],
  ['account settings', 'en', 'account.profile'],
  ['Where are my account settings?', 'en', 'account.profile'],
  ['paramètres de mon compte', 'fr', 'account.profile'],
  ['Kontoeinstellungen', 'de', 'account.profile'],
  ['Mein Konto', 'de', 'account.profile'],
  ['configuración de mi cuenta', 'es', 'account.profile'],
  ['config', 'en', null],
  ['default currency', 'en', 'budget.currency'],
  ['allowed currencies', 'en', 'budget.currency'],
  ['exchange rates', 'en', 'budget.currency'],
  ['email notifications', 'en', 'account.notifications'],
  ['Where do I upload our logo?', 'en', 'org.branding'],
  ['invite a user', 'en', 'org.users'],
  ['lifecycle states', 'en', 'it.settings-lists'],
  ['scoring criteria', 'en', 'portfolio.settings-criteria'],
  // "renewal" and "métier" are not on the screen: the closest page, which says so.
  ['contract renewal', 'en', 'contracts.decision-window', ['renewal']],
  ['AI model', 'en', 'org.ai-models'],
  ['conversation retention', 'en', 'org.ai'],
  ['taux de change', 'fr', 'budget.currency'],
  ['notifications e-mail', 'fr', 'account.notifications'],
  ['inviter un utilisateur', 'fr', 'org.users'],
  ['criticité métier', 'fr', 'it.settings-lists', ['métier']],
  ['modèles de phases', 'fr', 'portfolio.settings-phase-templates'],
  ['compétences', 'fr', 'portfolio.settings-skills'],
  ['mon nom', 'fr', 'account.profile'],
  ['Benachrichtigungen per E-Mail', 'de', 'account.notifications'],
  ['Logo hochladen', 'de', 'org.branding'],
  ['Wechselkurse', 'de', 'budget.currency'],
  ['Darstellung', 'de', 'account.appearance'],
  ['Spracheinstellung', 'de', 'account.profile'],
  ['Benutzereinstellungen', 'de', 'org.users'],
  ['Startseite', 'de', 'home.personalize'],
  ['tipos de cambio', 'es', 'budget.currency'],
  ['notificaciones por correo', 'es', 'account.notifications'],
  ['subir el logo', 'es', 'org.branding'],
  ['activar el chat', 'es', 'org.ai'],
  ['mis notificaciones', 'es', 'account.notifications'],
  // One word on the screen, one not: the page that holds the word, which says which word it lacks.
  ['délai de session', 'fr', 'contracts.decision-window', ['session']],
  ['durée de session', 'fr', 'org.ai', ['session']],
  ['durée maximale de session', 'fr', 'org.ai', ['session']],
  ['zona horaria', 'es', 'it.settings-lists', ['horaria']],
  ['time zone', 'en', 'it.settings-lists', ['time']],
  ['AI spending limit', 'en', 'contracts.decision-window', ['spending']],
  ['limite de dépenses IA', 'fr', 'contracts.decision-window', ['dépenses']],
  ['data backup', 'en', 'org.sample-data', ['backup']],
  ['sauvegarde des données', 'fr', 'org.sample-data', ['sauvegarde']],
  ['sauvegarde des données du budget', 'fr', 'budget.metrics-copy', ['sauvegarde']],
  ['roles and permissions', 'en', 'org.roles', ['permissions']],
  ['single sign on', 'en', 'org.auth', ['single']],
  ['theme sombre', 'fr', 'account.appearance', ['theme']],
  ['logo de l\'entreprise', 'fr', 'org.branding', ['entreprise']],
  // Found in the four languages whatever the person's, a name that is the words first.
  ['gel du budget', 'fr', 'budget.freeze', []],
  ['gel du budget', 'en', 'budget.freeze', []],
  ['budget freeze', 'fr', 'budget.freeze', []],
  ['Budget freeze', 'de', 'budget.freeze', []],
  ['budget freeze', 'es', 'budget.freeze', []],
  ['congelar el presupuesto', 'es', 'budget.freeze', []],
  ['Budgetspalten', 'fr', 'budget.columns', []],
  ['sources', 'en', 'portfolio.settings-classification', []],
  ['sources', 'fr', 'portfolio.settings-classification', []],
  // "Plan" is a setting of the billing page: before a page whose Spanish name starts with it.
  ['plan', 'en', 'org.billing', []],
  ['plan', 'fr', 'org.billing', []],
  ['plan', 'de', 'org.billing', []],
];

async function testEverydayQuestions() {
  await withMode(false, async () => {
    const wrong: string[] = [];
    const idOf = (item: any) => (item === undefined ? null : 'held_by' in item ? 'held' : item.id);
    for (const [query, language, expected, notFound] of EVERYDAY_QUESTIONS) {
      const [first] = (await find(ADMINISTRATOR, { query, language })).items;
      const got = idOf(first);
      if (got !== expected) wrong.push(`${query}: ${got}, expected ${expected}`);
      else if (notFound && JSON.stringify(first.words_not_found) !== JSON.stringify(notFound)) wrong.push(`${query}: not found ${first.words_not_found}`);
    }
    assert.deepEqual(wrong, []);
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
    // A result holds at least one word of the question; those that hold every word come first.
    for (const [query, language] of EVERYDAY_QUESTIONS) {
      const { items } = await find(ADMINISTRATOR, { query, language });
      const counts = items.map((item: any) => item.words_found.length);
      assert.ok(counts.every((count: number, index: number) => count > 0 && (index === 0 || count <= counts[index - 1])), `${query}: ${counts}`);
      for (const item of items) assert.equal(item.words_found.length + item.words_not_found.length, findSettingWords(query).length, query);
    }
    // The verbs of a question name nothing: "trouvent" is not said missing.
    const [devises] = (await find(ADMINISTRATOR, { query: 'Où trouvent les devises de reporting ?' })).items;
    assert.deepEqual([devises.id, devises.words_not_found], ['budget.currency', []]);
    // A person without any settings right: only their own account pages open, as on the screen.
    const nobody: Persona = { permissions: { tasks: 'reader' } };
    for (const query of ['Où se règle la devise de reporting ?', 'GLPI', 'Où puis-je changer la langue ?', 'paramètres de mon compte', 'Kontoeinstellungen']) {
      const { items } = await find(nobody, { query });
      assert.ok(items.length > 0, query);
      for (const item of items) {
        if ('held_by' in item) continue;
        assert.equal(item.you_can_open, item.id.startsWith('account.'), `${query}: ${item.id}`);
        if (!item.you_can_open) assert.deepEqual(['path' in item, 'page_url' in item, typeof item.right_needed], [false, false, 'string'], `${query}: ${item.id}`);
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
  await testTheCardsOfTheIntegrationsPage();
  await testTheAdministratorRoleForALimitedPerson();
  await testEverydayQuestions();
  testTheOrderWithinAClassOfMatch();
  await testMcpLinksAndLanguages();
  await testTheToolForEveryAssistantUser();
  console.log('ai-find-setting: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
