import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { AGENT_NAME, PRODUCT_NAME } from '../../config/product';
import {
  INSTALLATION_OPERATOR,
  SETTINGS_PAGES,
  settingsPageHref,
  settingsPageScope,
  type SettingsPageEntry,
} from '../../../../frontend/src/settings/pages';
import { AI_SCREEN_LANGUAGES, type AiScreenLanguage } from '../ai-unread-families';
import type { SettingsPageMirror, SettingsPagesMirror, SettingsWords } from '../ai-settings-pages';

/**
 * The mirror of the settings pages `find_setting` reads (`ai-settings-pages.mirror.json`): what the
 * server reads of each line of the screen's registry, and its words in the four languages, taken
 * from the locale files with the screen's default variables (`{{agent}}`, `{{product}}`) and the
 * other variables removed. The file is written here from the registry, never by hand. A change of
 * the registry or of one of its words fails here until the file is written again:
 * `WRITE_AI_SETTINGS_PAGES=1 npx ts-node src/ai/__tests__/ai-settings-pages.spec.ts`.
 */

const FILE = backendPath('src', 'ai', 'ai-settings-pages.mirror.json');
const COMMAND = 'WRITE_AI_SETTINGS_PAGES=1 npx ts-node src/ai/__tests__/ai-settings-pages.spec.ts';

const locales = new Map<string, unknown>();

function localeTree(language: AiScreenLanguage, namespace: string): unknown {
  const file = backendPath('..', 'frontend', 'src', 'locales', language, `${namespace}.json`);
  if (!locales.has(file)) locales.set(file, JSON.parse(fs.readFileSync(file, 'utf8')));
  return locales.get(file);
}

function lookup(tree: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
}

/** A text as the screen shows it: the default variables resolved, the others removed. */
function screenText(raw: string): string {
  return raw
    .replace(/\{\{\s*agent\s*\}\}/g, AGENT_NAME)
    .replace(/\{\{\s*product\s*\}\}/g, PRODUCT_NAME)
    .replace(/\(\s*\{\{[^}]*\}\}\s*\)/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\s+([,.:;!?)])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;]+|[\s,.:;]+$/g, '');
}

/** The word of a key (`namespace:key`) in one language: the key, else its plural forms, as the registry test looks them up. */
function word(language: AiScreenLanguage, fullKey: string): string {
  const [namespace, key] = fullKey.split(':');
  const tree = localeTree(language, namespace);
  const found = [key, `${key}_other`, `${key}_one`].map((candidate) => lookup(tree, candidate)).find((value) => typeof value === 'string');
  assert.equal(typeof found, 'string', `${fullKey} has no ${language} text`);
  return screenText(found as string);
}

function words(fullKey: string): SettingsWords {
  return Object.fromEntries(AI_SCREEN_LANGUAGES.map((language) => [language, word(language, fullKey)])) as SettingsWords;
}

function settingLine(entry: SettingsPageEntry, key: string): SettingsPageMirror['settings'][number] {
  const label = words(key);
  for (const language of AI_SCREEN_LANGUAGES) {
    assert.ok(label[language].length > 0, `${entry.id} ${key}: its ${language} text is only variables, it names no setting`);
  }
  const card = entry.cards?.find((item) => item.settingKeys.includes(key));
  return {
    key,
    installation: (entry.installationSettingKeys ?? []).includes(key),
    open: card?.open ?? null,
    change: card?.change ?? null,
    label,
  };
}

function mirrorLine(entry: SettingsPageEntry): SettingsPageMirror {
  return {
    id: entry.id,
    scope: { cloud: settingsPageScope(entry, 'cloud'), onprem: settingsPageScope(entry, 'onprem') },
    module: entry.module ?? null,
    path: entry.path,
    tab: entry.tab ?? null,
    href: settingsPageHref(entry),
    open: entry.open,
    change: entry.change,
    availability: entry.availability,
    doc: entry.doc,
    label: words(entry.labelKey),
    menu: Object.fromEntries(AI_SCREEN_LANGUAGES.map((language) => [language, entry.menuKeys.map((key) => word(language, key))])) as SettingsPageMirror['menu'],
    settings: entry.settingKeys.map((key) => settingLine(entry, key)),
  };
}

function buildSettingsPagesMirror(): SettingsPagesMirror {
  return { installation_operator: INSTALLATION_OPERATOR, pages: SETTINGS_PAGES.map(mirrorLine) };
}

function testTheMirrorIsTheRegistry(mirror: SettingsPagesMirror, written: string) {
  if (process.env.WRITE_AI_SETTINGS_PAGES === '1') fs.writeFileSync(FILE, written);
  assert.ok(fs.existsSync(FILE), `${FILE} is missing: run ${COMMAND}`);
  assert.equal(
    fs.readFileSync(FILE, 'utf8'),
    written,
    `ai-settings-pages.mirror.json is not what the settings page registry and its locale files say: run ${COMMAND}`,
  );
  assert.deepEqual(mirror.pages.map((page) => page.id), SETTINGS_PAGES.map((entry) => entry.id), 'one line per line of the registry, in its order');
}

function testTheWordsOfTheFourLanguages(mirror: SettingsPagesMirror) {
  for (const page of mirror.pages) {
    const texts = [page.label, ...page.settings.map((setting) => setting.label)];
    for (const language of AI_SCREEN_LANGUAGES) {
      for (const text of [...texts.map((item) => item[language]), ...page.menu[language]]) {
        assert.ok(text.length > 0, `${page.id} ${language}: an empty word`);
        assert.doesNotMatch(text, /\{\{|\}\}|\$t\(/, `${page.id} ${language}: a variable left in "${text}"`);
      }
    }
  }
  const currency = mirror.pages.find((page) => page.id === 'budget.currency')!;
  const reporting = currency.settings.find((setting) => setting.key === 'ops:operations.currency.reportingCurrency')!;
  assert.deepEqual(reporting.label, { en: 'Reporting currency', fr: 'Devise de reporting', de: 'Reporting-Währung', es: 'Moneda de reporting' });
  assert.deepEqual(currency.menu.fr, ['Budget', 'Paramètres']);
  // `{{agent}}` is the agent's name, as the screen's default variable.
  const ai = mirror.pages.find((page) => page.id === 'org.ai')!;
  assert.equal(ai.label.en, AGENT_NAME);
  assert.deepEqual(ai.settings.filter((setting) => setting.installation).map((setting) => setting.key), [
    'admin:aiAdmin.webSearchKey.title',
    'admin:aiAdmin.limits.chatMaxTokens',
  ]);
  assert.equal(screenText('{{count}} members'), 'members');
  assert.equal(screenText('Weight: {{value}}'), 'Weight');
  assert.equal(screenText('{{column}}, {{nature}}'), '');
  assert.equal(screenText('Copy ({{count}})'), 'Copy');
  // A setting whose text is only variables names nothing: the registry is refused, nothing is left out.
  const freeze = SETTINGS_PAGES.find((entry) => entry.id === 'budget.freeze')!;
  assert.throws(() => mirrorLine({ ...freeze, settingKeys: [...freeze.settingKeys, 'ops:operations.freeze.cell'] }), /only variables/);
  // A card's settings carry its rule; the others, the page's (null).
  const integrations = mirror.pages.find((page) => page.id === 'org.integrations')!;
  const rules = Object.fromEntries(integrations.settings.map((setting) => [setting.key, setting.open]));
  assert.deepEqual(rules['admin:integrations.netbox.title'], { kind: 'level', resource: 'infrastructure', level: 'admin' });
  assert.deepEqual(rules['admin:aiAdmin.glpi.title'], rules['admin:aiAdmin.prtg.fields.apiKey']);
  assert.notEqual(rules['admin:aiAdmin.glpi.title'], null);
  // The daily cost of the contract types: read from "Detailed reader" of the costs, set by their administrator.
  const contractTypes = mirror.pages.find((page) => page.id === 'portfolio.settings-contract-types')!;
  const dailyCost = contractTypes.settings.find((setting) => setting.key === 'portfolio:settings.employmentTypes.dailyCostColumn')!;
  assert.match(JSON.stringify(dailyCost.open), /"resource":"portfolio_costs","level":"contributor"/);
  assert.match(JSON.stringify(dailyCost.change), /"resource":"portfolio_costs","level":"admin"/);
  // Its list keeps the portfolio settings' rule, and never the costs'.
  assert.ok(contractTypes.settings.filter((setting) => setting !== dailyCost).every((setting) => setting.change !== null && !JSON.stringify(setting).includes('portfolio_costs')));
  const withCards = new Set(['org.integrations', 'portfolio.settings-contract-types']);
  assert.ok(mirror.pages.filter((page) => !withCards.has(page.id)).every((page) => page.settings.every((setting) => setting.open === null && setting.change === null)));
}

function run() {
  const mirror = buildSettingsPagesMirror();
  const written = `${JSON.stringify(mirror, null, 2)}\n`;
  testTheMirrorIsTheRegistry(mirror, written);
  testTheWordsOfTheFourLanguages(mirror);
  console.log('ai-settings-pages: ok');
}

run();
