// @database-spec: reads the context of seeded persons in their own transaction.
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import type { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { backendPath } from '../../common/__tests__/backend-root';
import { Features } from '../../config/features';
import { PermissionsService } from '../../permissions/permissions.service';
import { User } from '../../users/user.entity';
import { seedPerson, type Person } from '../../audit/__tests__/record-history.fixtures';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { evaluateAccess, type AccessContext, type AccessRule, type CustomRuleName } from '../../../../frontend/src/settings/accessRule';
import {
  INSTALLATION_OPERATOR,
  SETTINGS_PAGES,
  isSettingsPageAvailable as screenPageAvailable,
  searchableSettingKeys,
} from '../../../../frontend/src/settings/pages';
import { AiPolicyService } from '../ai-policy.service';
import {
  LIMITED_ACCESS_RESERVED_MODULES,
  LIMITED_ACCESS_RESERVED_WRITES,
  SETTINGS_CUSTOM_RULES,
  SETTINGS_FEATURE_FLAGS,
  SETTINGS_PAGES_MIRROR,
  evaluateSettingsAccess,
  findSettings,
  isReservedInLimitedAccess,
  isSettingsPageAvailable,
  readSettingsAccessSources,
  settingsAccessAnswer,
  settingsAccessContext,
  settingsFeatureFlags,
  unknownSettingsRuleParts,
  type FindSettingItem,
  type SettingsAccessContext,
  type SettingsAccessRule,
} from '../ai-settings-pages';

/**
 * Who may open or change a settings page, as `find_setting` says it: the server's evaluator
 * against the screen's (`frontend/src/settings/accessRule.ts`) on every rule of the registry and
 * a table of contexts, then the context the server reads for seeded persons.
 */

const LEVELS = ['reader', 'contributor', 'member', 'admin'] as const;
const RANK: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

function subRules(rule: AccessRule): AccessRule[] {
  switch (rule.kind) {
    case 'anyOf':
    case 'allOf':
      return [rule, ...rule.rules.flatMap(subRules)];
    case 'byMode':
      return [rule, ...subRules(rule.cloud), ...subRules(rule.onprem)];
    default:
      return [rule];
  }
}

function resourcesOf(rule: AccessRule): string[] {
  return subRules(rule).flatMap((item) => (item.kind === 'level' ? [item.resource] : []));
}

const RULES: AccessRule[] = [
  ...SETTINGS_PAGES.flatMap((entry) => [entry.open, entry.change, ...(entry.cards ?? []).flatMap((card) => [card.open, card.change])]),
  INSTALLATION_OPERATOR,
];
const EVERY_RULE: AccessRule[] = RULES.flatMap(subRules);
const RESOURCES = [...new Set(RULES.flatMap(resourcesOf))].sort();

/**
 * The table of contexts: each mode; with and without the Administrator role, the platform
 * administrator and a limited data access; each condition kept in code on and off; and the levels
 * of each resource the registry names, one resource at each level, then every resource at one level.
 */
function contexts(): AccessContext[] {
  const levelProfiles: Array<Record<string, string>> = [{}];
  for (const resource of RESOURCES) for (const level of LEVELS) levelProfiles.push({ [resource]: level });
  for (const level of LEVELS) levelProfiles.push(Object.fromEntries(RESOURCES.map((resource) => [resource, level])));
  const customs: Array<Partial<Record<CustomRuleName, boolean>>> = [];
  for (let mask = 0; mask < 2 ** SETTINGS_CUSTOM_RULES.length; mask += 1) {
    customs.push(Object.fromEntries(SETTINGS_CUSTOM_RULES.map((name, index) => [name, (mask & (1 << index)) !== 0])));
  }
  const result: AccessContext[] = [];
  for (const mode of ['cloud', 'onprem'] as const) {
    for (const isAdministrator of [false, true]) {
      for (const isPlatformAdmin of [false, true]) {
        for (const dataAccessLimited of [false, true]) {
          for (const custom of customs) {
            for (const levels of levelProfiles) {
              result.push({
                mode,
                isAdministrator,
                isPlatformAdmin,
                dataAccessLimited,
                custom,
                hasLevel: (resource, level) => isAdministrator || (RANK[levels[resource]] ?? 0) >= RANK[level],
              });
            }
          }
        }
      }
    }
  }
  return result;
}

function testTheTwoEvaluatorsAgree() {
  const table = contexts();
  let compared = 0;
  for (const context of table) {
    for (const rule of EVERY_RULE) {
      const server = evaluateSettingsAccess(rule as SettingsAccessRule, context);
      if (server !== evaluateAccess(rule, context)) {
        assert.fail(`${JSON.stringify(rule)} in ${JSON.stringify({ ...context, hasLevel: undefined })}: the server says ${server}`);
      }
      compared += 1;
    }
  }
  assert.ok(table.length > 1000 && compared > 100_000, `${table.length} contexts, ${compared} answers`);
}

/**
 * The pages with cards, for every person of a table (each mode, Administrator or not, limited or
 * not, each condition kept in code, the levels of the resources the cards name), asked by the page's
 * name, by one card, by two cards and by all of them, in English and French: (i) no setting listed
 * belongs to a card the person does not see, and the screen's search finds each one listed; (ii)
 * `you_can_change` true means the person may change the page and each setting listed; (iii) asked
 * by its name, the page opens when the person sees one of its cards; and an address only for a
 * page the person opens.
 */
function testTheCardsSayWhatThePersonSees() {
  const pages = SETTINGS_PAGES_MIRROR.pages.filter((page) => page.settings.some((setting) => setting.open !== null));
  assert.deepEqual(pages.map((page) => page.id), ['portfolio.settings-contract-types', 'org.integrations']);
  const features = { billing: true, sso: true, aiSettings: true, aiMcp: true, sampleData: true };
  const rules = pages.flatMap((page) => [page.open, page.change, ...page.settings.flatMap((setting) => [setting.open, setting.change])])
    .filter((rule): rule is SettingsAccessRule => rule !== null) as AccessRule[];
  const resources = [...new Set(rules.flatMap(resourcesOf))];
  // The conditions kept in code these rules name, on and off; the others do not change the answer.
  const customNames = [...new Set(rules.flatMap(subRules).flatMap((rule) => (rule.kind === 'custom' ? [rule.name] : [])))];
  const levelProfiles: Array<Record<string, string>> = [{}];
  for (const resource of resources) for (const level of LEVELS) levelProfiles.push({ [resource]: level });
  for (const level of LEVELS) levelProfiles.push(Object.fromEntries(resources.map((resource) => [resource, level])));
  let checked = 0;
  for (const mode of ['cloud', 'onprem'] as const) {
    for (const isAdministrator of [false, true]) {
      for (const dataAccessLimited of [false, true]) {
       for (const aiOffered of [true, false]) {
        for (let mask = 0; mask < 2 ** customNames.length; mask += 1) {
          // The AI settings off in the configuration: their conditions cannot be met.
          const custom = Object.fromEntries(customNames.map((name, index) => [name, (mask & (1 << index)) !== 0 && (aiOffered || !name.startsWith('ai'))]));
          const offered = { aiSettingsSurface: aiOffered, aiAgentsInstance: aiOffered };
          for (const levels of levelProfiles) {
            const context: SettingsAccessContext = {
              mode, isAdministrator, isPlatformAdmin: false, dataAccessLimited, custom, offered,
              // As the screen: the Administrator passes every level, a limited person is refused the reserved ones.
              hasLevel: (resource, level) => isAdministrator
                || (!(dataAccessLimited && isReservedInLimitedAccess(resource, level)) && (RANK[levels[resource]] ?? 0) >= RANK[level]),
            };
            const answer = (rule: SettingsAccessRule) => settingsAccessAnswer(rule, context);
            for (const page of pages) {
              const entry = SETTINGS_PAGES.find((item) => item.id === page.id)!;
              const searchable = new Set(searchableSettingKeys(entry, context as AccessContext));
              const cards = [...new Map(page.settings.filter((setting) => setting.open !== null)
                .map((setting) => [JSON.stringify(setting.open), setting])).values()];
              for (const language of ['en', 'fr'] as const) {
                const queries: Array<[string, boolean, SettingsAccessRule | null]> = [
                  [page.label[language], true, null],
                  ...cards.map((setting): [string, boolean, SettingsAccessRule | null] => [setting.label[language], false, setting.open]),
                  [cards.slice(0, 2).map((setting) => setting.label[language]).join(' '), false, null],
                  [cards.map((setting) => setting.label[language]).join(' '), false, null],
                ];
                for (const [query, byName, cardOpen] of queries) {
                  const item = findSettings({ query, language, context, features, origin: null }).items
                    .find((found) => 'id' in found && found.id === page.id) as Extract<FindSettingItem, { id: string }> | undefined;
                  const where = `${page.id} "${query}" ${JSON.stringify({ mode, isAdministrator, dataAccessLimited, custom, levels })}`;
                  if (!item) continue;
                  const listed = item.matched_settings.map((name) => page.settings.find((setting) => setting.label[language] === name)!);
                  for (const setting of listed) {
                    assert.ok(setting.open === null || answer(setting.open) === true, `(i) ${where}: ${setting.key}`);
                    assert.ok(searchable.has(setting.key), `(i) the screen's search: ${where}: ${setting.key}`);
                  }
                  if (item.you_can_change === true) {
                    assert.equal(answer(page.change), true, `(ii) ${where}`);
                    for (const setting of listed) assert.equal(answer(setting.change ?? page.change), true, `(ii) ${where}: ${setting.key}`);
                  }
                  if (byName) {
                    const seesCard = page.settings.some((setting) => setting.open !== null && answer(setting.open) === true);
                    assert.equal(item.you_can_open, answer(page.open) === true && seesCard, `(iii) ${where}`);
                  }
                  // (iv) What the installation does not offer is said only then, to everyone, limited
                  // access included: a card the AI settings hold, asked alone, is "not offered".
                  const said = [item.right_needed, item.more_settings_need].filter((text): text is string => !!text);
                  for (const text of said) {
                    if (/^not offered/.test(text)) assert.equal(aiOffered, false, `(iv) ${where}: ${text}`);
                    // Never one choice among others: an offered way is named alone.
                    assert.doesNotMatch(text, /.not offered/, `(iv) ${where}: ${text}`);
                  }
                  if (!aiOffered && cardOpen && JSON.stringify(cardOpen).includes('aiSettingsSurface')) {
                    assert.deepEqual(said, ['not offered on this installation: its configuration turns the AI settings off'], `(iv) ${where}`);
                  }
                  if (item.you_can_open) assert.equal(answer(page.open), true, where);
                  assert.equal('page_url' in item, item.you_can_open, where);
                  checked += 1;
                }
              }
            }
          }
        }
       }
      }
    }
  }
  assert.ok(checked > 1000, `${checked} answers`);
}

function testTheServerReadsEveryFormOfTheRegistry() {
  const mirrorRules = [
    ...SETTINGS_PAGES_MIRROR.pages.flatMap((page) => [page.open, page.change]),
    ...SETTINGS_PAGES_MIRROR.pages.flatMap((page) => page.settings.flatMap((setting) => [setting.open, setting.change]))
      .filter((rule): rule is SettingsAccessRule => rule !== null),
    SETTINGS_PAGES_MIRROR.installation_operator,
  ];
  for (const rule of mirrorRules) assert.deepEqual(unknownSettingsRuleParts(rule), [], JSON.stringify(rule));
  // Every condition kept in code the registry names, and no other.
  const named = new Set(EVERY_RULE.flatMap((rule) => (rule.kind === 'custom' ? [rule.name] : [])));
  assert.deepEqual([...named].sort(), [...SETTINGS_CUSTOM_RULES].sort());
  // Every flag a page needs is read from the server's features.
  for (const page of SETTINGS_PAGES_MIRROR.pages) {
    for (const flag of page.availability.features ?? []) {
      assert.ok((SETTINGS_FEATURE_FLAGS as readonly string[]).includes(flag), `${page.id}: flag ${flag}`);
    }
  }
  // A form or a condition the server does not know is "no", and named here.
  const unknownForm = { kind: 'weekday', day: 'monday' } as unknown as SettingsAccessRule;
  const somebody: SettingsAccessContext = {
    mode: 'cloud', hasLevel: () => true, isAdministrator: true, isPlatformAdmin: true, dataAccessLimited: false,
    custom: Object.fromEntries(SETTINGS_CUSTOM_RULES.map((name) => [name, true])),
  };
  assert.equal(evaluateSettingsAccess(unknownForm, somebody), false);
  assert.deepEqual(unknownSettingsRuleParts(unknownForm), ['kind weekday']);
  assert.equal(evaluateSettingsAccess({ kind: 'custom', name: 'moonPhase' }, somebody), false);
  assert.deepEqual(unknownSettingsRuleParts({ kind: 'allOf', rules: [{ kind: 'custom', name: 'moonPhase' }] }), ['custom moonPhase']);
}

function testThePagesExistWhereTheScreenShowsThem() {
  const flagSets = Array.from({ length: 2 ** SETTINGS_FEATURE_FLAGS.length }, (_, mask) =>
    Object.fromEntries(SETTINGS_FEATURE_FLAGS.map((flag, index) => [flag, (mask & (1 << index)) !== 0])));
  for (const [index, entry] of SETTINGS_PAGES.entries()) {
    for (const mode of ['cloud', 'onprem'] as const) {
      for (const host of ['organization', 'platform'] as const) {
        for (const features of flagSets) {
          assert.equal(
            isSettingsPageAvailable(SETTINGS_PAGES_MIRROR.pages[index], { mode, host, features }),
            screenPageAvailable(entry, { mode, host, features }),
            `${entry.id} ${mode} ${host} ${JSON.stringify(features)}`,
          );
        }
      }
    }
  }
}

/** The levels a limited person does not get are the screen's (`frontend/src/auth/dataAccess.ts`). */
function testTheLimitedLevelsAreTheScreens() {
  const source = fs.readFileSync(backendPath('..', 'frontend', 'src', 'auth', 'dataAccess.ts'), 'utf8');
  const listed = (name: string) => {
    const body = new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`).exec(source)?.[1];
    assert.ok(body, `${name} in dataAccess.ts`);
    return [...body.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).sort();
  };
  assert.deepEqual(listed('DATA_ACCESS_RESERVED_WRITES'), [...LIMITED_ACCESS_RESERVED_WRITES].sort());
  assert.deepEqual(listed('DATA_ACCESS_RESERVED_MODULES'), [...LIMITED_ACCESS_RESERVED_MODULES].sort());
}

// ---------------------------------------------------------------------------------------------
// The context of seeded persons
// ---------------------------------------------------------------------------------------------

function policy(): AiPolicyService {
  const users = {
    findById: (id: string, opts: { manager: EntityManager }) =>
      opts.manager.getRepository(User).findOne({ where: { id }, relations: ['role'] }),
  };
  // The settings capability reads the tenant, the person and their AI settings right; the model
  // readiness of the chat and MCP surfaces does not change it.
  const aiSettings = {
    find: async () => null,
    getProviderReadiness: async () => ({ errors: [] }),
    getProviderErrorsWithoutConfirmation: async () => [],
    isBuiltinConfirmationNeeded: async () => false,
  };
  return new AiPolicyService(users as any, new PermissionsService({} as any, {} as any), aiSettings as any, {} as any, {} as any, {} as any);
}

type Persons = Record<'administrator' | 'budgetReader' | 'budgetMember' | 'limited' | 'aiAdmin' | 'infrastructureAdmin' | 'nobody', Person>;

async function contextOf(tenantId: string, person: Person, options: { daMode?: 'limited' } = {}): Promise<SettingsAccessContext> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (options.daMode) await runner.query(`SELECT set_config('app.da_mode', $1, true)`, [options.daMode]);
    const sources = await readSettingsAccessSources(policy(), { tenantId, userId: person.id, isPlatformHost: false, manager: runner.manager });
    return settingsAccessContext(sources);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function setPassword(tenantId: string, userId: string, hash: string | null) {
  await dataSource.transaction(async (manager) => {
    await manager.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    await manager.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, hash]);
  });
}

const page = (id: string) => SETTINGS_PAGES_MIRROR.pages.find((item) => item.id === id)!;
const opens = (id: string, context: SettingsAccessContext) => settingsAccessAnswer(page(id).open, context);
const changes = (id: string, context: SettingsAccessContext) => settingsAccessAnswer(page(id).change, context);

async function testTheContextOfSeededPersons(tenantId: string, persons: Persons) {
  const administrator = await contextOf(tenantId, persons.administrator);
  assert.equal(administrator.isAdministrator, true);
  assert.equal(administrator.isPlatformAdmin, false, 'never on the platform host');
  assert.equal(administrator.dataAccessLimited, false);
  assert.equal(administrator.mode, Features.SINGLE_TENANT ? 'onprem' : 'cloud');
  assert.deepEqual([opens('budget.currency', administrator), changes('budget.currency', administrator)], [true, true]);
  assert.equal(opens('org.ai', administrator), true);
  assert.equal(administrator.custom.billingAdmin, true);

  // Budget reader, without the budget settings right: neither opens nor changes the currencies.
  const reader = await contextOf(tenantId, persons.budgetReader);
  assert.deepEqual([opens('budget.currency', reader), changes('budget.currency', reader)], [false, false]);
  assert.equal(opens('org.ai', reader), false);

  // A budget member who reads the budget settings opens them read only.
  const member = await contextOf(tenantId, persons.budgetMember);
  assert.deepEqual([opens('budget.currency', member), changes('budget.currency', member)], [true, false]);

  // A limited person: budget settings and operations admin, yet the settings are reserved.
  const limited = await contextOf(tenantId, persons.limited);
  assert.equal(limited.dataAccessLimited, true);
  assert.equal(limited.hasLevel('budget_ops', 'admin'), false, 'a reserved level, as the screen');
  assert.equal(limited.hasLevel('budget_ops', 'reader'), true);
  assert.deepEqual([opens('budget.currency', limited), changes('budget.currency', limited)], [false, false]);

  // A person with all data in a transaction that runs a limited access (`app.da_mode`).
  const applied = await contextOf(tenantId, persons.budgetMember, { daMode: 'limited' });
  assert.equal(applied.dataAccessLimited, true);
  assert.equal(opens('budget.currency', applied), false);

  // An AI settings administrator: the AI settings surface, when the installation offers it.
  const aiAdmin = await contextOf(tenantId, persons.aiAdmin);
  assert.equal(aiAdmin.custom.aiSettingsSurface, true);
  assert.equal(aiAdmin.custom.aiAgentsInstance, true);
  assert.equal(aiAdmin.custom.billingAdmin, false);
  assert.equal(opens('org.ai', aiAdmin), true);
  assert.equal(opens('budget.currency', aiAdmin), false);
  const nobody = await contextOf(tenantId, persons.nobody);
  assert.equal(nobody.custom.aiSettingsSurface, false);
  assert.equal(opens('org.ai', nobody), false);
  // The Security tab of the account opens only for an account with a password of its own, as the
  // screen reads `has_password`: the seeded persons have none.
  assert.deepEqual([nobody.custom.localPassword, opens('account.security', nobody), changes('account.security', nobody)], [false, false, false]);
  await setPassword(tenantId, persons.nobody.id, 'seeded-hash');
  const withPassword = await contextOf(tenantId, persons.nobody);
  await setPassword(tenantId, persons.nobody.id, null);
  assert.deepEqual([withPassword.custom.localPassword, opens('account.security', withPassword), changes('account.security', withPassword)], [true, true, true]);
  // A library's own right is not known here: changing a library depends on it.
  assert.equal(changes('knowledge.library', { ...reader, hasLevel: (resource) => resource === 'knowledge' }), null);
  assert.equal(changes('knowledge.library', nobody), false);

  // The integrations page: each card asks its own right, read on the database for both directions.
  const integrations = (context: SettingsAccessContext, query: string) => findSettings({
    query, language: 'en', context, features: settingsFeatureFlags(), origin: null,
  }).items.find((item) => 'id' in item && item.id === 'org.integrations') as { you_can_open: boolean; page_url?: string } | undefined;
  const infrastructure = await contextOf(tenantId, persons.infrastructureAdmin);
  assert.equal(infrastructure.custom.aiSettingsSurface, false);
  assert.deepEqual([integrations(infrastructure, 'Netbox')?.you_can_open, integrations(infrastructure, 'Netbox')?.page_url], [true, '/admin/integrations']);
  for (const query of ['GLPI', 'PRTG']) {
    assert.deepEqual([integrations(infrastructure, query)?.you_can_open, integrations(infrastructure, query)?.page_url], [false, undefined], query);
    assert.equal(integrations(aiAdmin, query)?.you_can_open, true, query);
  }
  assert.deepEqual([integrations(aiAdmin, 'Netbox')?.you_can_open, integrations(aiAdmin, 'Netbox')?.page_url], [false, undefined]);
  assert.equal(integrations(administrator, 'GLPI')?.you_can_open, true);
  assert.equal(integrations(administrator, 'Netbox')?.you_can_open, true);

  const previous = Features.AI_SETTINGS_ENABLED;
  (Features as any).AI_SETTINGS_ENABLED = false;
  try {
    const off = await contextOf(tenantId, persons.aiAdmin);
    assert.equal(off.custom.aiSettingsSurface, false, 'AI settings off in this installation');
    assert.equal(off.custom.aiAgentsInstance, false);
  } finally {
    (Features as any).AI_SETTINGS_ENABLED = previous;
  }
}

async function run() {
  testTheTwoEvaluatorsAgree();
  testTheServerReadsEveryFormOfTheRegistry();
  testTheCardsSayWhatThePersonSees();
  testThePagesExistWhereTheScreenShowsThem();
  testTheLimitedLevelsAreTheScreens();

  const previous = Features.AI_SETTINGS_ENABLED;
  (Features as any).AI_SETTINGS_ENABLED = true;
  await dataSource.initialize();
  const tenantId = await createRaceTenant('ai-settings-access');
  try {
    const persons = await seed(tenantId, async (runner) => ({
      administrator: await seedPerson(runner, tenantId, { first: 'Ada', last: 'Admin' }, {}, { exactRoleName: 'Administrator' }),
      budgetReader: await seedPerson(runner, tenantId, { first: 'Bea', last: 'Reader' }, { budget: 'reader', contracts: 'reader' }),
      budgetMember: await seedPerson(runner, tenantId, { first: 'Bo', last: 'Member' }, { budget: 'member', budget_ops: 'reader' }),
      limited: await seedPerson(runner, tenantId, { first: 'Lim', last: 'Ited' }, { budget: 'admin', budget_ops: 'admin' }, { mode: 'limited' }),
      aiAdmin: await seedPerson(runner, tenantId, { first: 'Ai', last: 'Admin' }, { ai_settings: 'admin' }),
      infrastructureAdmin: await seedPerson(runner, tenantId, { first: 'In', last: 'Fra' }, { infrastructure: 'admin' }),
      nobody: await seedPerson(runner, tenantId, { first: 'No', last: 'Body' }, { tasks: 'reader' }),
    }));
    await testTheContextOfSeededPersons(tenantId, persons);
  } finally {
    await dropRaceTenant(tenantId);
    await dataSource.destroy();
    (Features as any).AI_SETTINGS_ENABLED = previous;
  }
  console.log('ai-settings-access: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
