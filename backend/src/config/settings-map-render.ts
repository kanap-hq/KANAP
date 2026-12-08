/**
 * Renders the "Where each setting lives" page of the manual (`doc/help/docs/<language>/settings-map.md`)
 * from the server's mirror of the settings pages registry (`ai/ai-settings-pages.mirror.json`, kept
 * in step with `frontend/src/settings/pages` by `ai-settings-pages.spec.ts`). Pure: the manual pages
 * it links to are read through `read`, and `npm run env:generate` writes the result
 * (`env-registry-render.ts`).
 */
import type { SettingsAccessRule, SettingsDeploymentMode, SettingsPageMirror, SettingsPagesMirror } from '../ai/ai-settings-pages';
import * as mirrorJson from '../ai/ai-settings-pages.mirror.json';
import { parseHelpPage, type HelpManualPage } from '../ai/ai-help-manual.service';
import { aiPermissionLevelLabel, aiResourceLabel } from '../ai/ai-role-labels';
import type { PermissionLevel, Resource } from '../permissions/permissions.service';
import { ENV_LABELS, type EnvLanguage, type EnvText, envText } from './env-registry';
import { markdownTable } from './markdown-table';

export const SETTINGS_PAGES = mirrorJson as unknown as SettingsPagesMirror;

export const manualSettingsMapFile = (language: EnvLanguage): string => `doc/help/docs/${language}/settings-map.md`;
const manualPageFile = (language: EnvLanguage, page: string): string => `doc/help/docs/${language}/${page}.md`;

/** The scopes of the page, in their order. The platform pages are left out. */
export const SETTINGS_MAP_SCOPES = ['person', 'module', 'organization', 'installation'] as const;
export type SettingsMapScope = (typeof SETTINGS_MAP_SCOPES)[number];

const TEXTS = ENV_LABELS.pages.settingsMap;

/** The mode a page is described in: on-premise, unless only the cloud has it. */
export function pageMode(page: SettingsPageMirror): SettingsDeploymentMode {
  return page.availability.onprem === false ? 'cloud' : 'onprem';
}

/** The scope a page is listed under, or null for a platform page. */
export function pageScope(page: SettingsPageMirror): SettingsMapScope | null {
  const scope = page.scope[pageMode(page)];
  return (SETTINGS_MAP_SCOPES as readonly string[]).includes(scope) ? (scope as SettingsMapScope) : null;
}

/** The menu path and the name of the page with this id; throws for an id the registry does not have. */
export function settingsPagePath(id: string, language: EnvLanguage, mirror: SettingsPagesMirror = SETTINGS_PAGES): string {
  const page = mirror.pages.find((entry) => entry.id === id);
  if (!page) throw new Error(`the settings pages registry has no page ${id}`);
  return [...page.menu[language], page.label[language]].join(' > ');
}

const unique = (parts: string[]) => Array.from(new Set(parts));
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function levelWords(resource: string, level: string, language: EnvLanguage): string {
  const right = aiResourceLabel(resource as Resource, language);
  if (!right) throw new Error(`the right ${resource} has no label on the Roles page`);
  return envText(TEXTS.rules.level, language).replace('{resource}', right).replace('{level}', aiPermissionLevelLabel(level as PermissionLevel, language, resource));
}

/**
 * The right a rule asks, in the words of the Roles page, for a person who holds none of it: the
 * parts `describeSettingsRule` gives, in each language of the manual. A group inside another one
 * is put in parentheses; access to all data comes last.
 */
export function describeRuleForManual(rule: SettingsAccessRule, mode: SettingsDeploymentMode, language: EnvLanguage, nested = false): string {
  const words = (text: EnvText) => envText(text, language);
  const group = (parts: SettingsAccessRule[], joiner: EnvText) => {
    const described = unique(parts.map((part) => describeRuleForManual(part, mode, language, true)));
    if (described.length === 1) return described[0];
    const text = described.join(` ${words(joiner)} `);
    return nested ? `(${text})` : text;
  };
  switch (rule.kind) {
    case 'signedIn':
      return words(TEXTS.rules.signedIn);
    case 'level':
      return levelWords(rule.resource, rule.level, language);
    case 'anyOf':
      return group(rule.rules, TEXTS.rules.or);
    case 'allOf':
      return group([...rule.rules].sort((left, right) => Number(left.kind === 'fullDataAccess') - Number(right.kind === 'fullDataAccess')), TEXTS.rules.and);
    case 'administrator':
      return words(TEXTS.rules.administrator);
    case 'platformAdmin':
      return words(TEXTS.rules.platformAdmin);
    case 'fullDataAccess':
      return words(TEXTS.rules.fullDataAccess);
    case 'byMode':
      return describeRuleForManual(mode === 'onprem' ? rule.onprem : rule.cloud, mode, language, nested);
    case 'custom':
      switch (rule.name) {
        // The conditions kept in code, as `describeSettingsRule` words them.
        case 'aiSettingsSurface':
          return levelWords('ai_settings', 'admin', language);
        case 'billingAdmin':
          return describeRuleForManual({ kind: 'anyOf', rules: [{ kind: 'administrator' }, { kind: 'level', resource: 'billing', level: 'admin' }] }, mode, language, nested);
        case 'aiAgentsInstance':
        case 'libraryManage':
        case 'localPassword':
          return words(TEXTS.rules[rule.name]);
        default:
          throw new Error(`the condition ${rule.name} has no words in the manual`);
      }
    default:
      throw new Error(`the rule ${JSON.stringify(rule)} has no words in the manual`);
  }
}

/**
 * The link to the manual page of a settings page, in a language. A section is named in English by
 * the registry: the link goes to the heading at the same place in the page of the language, whose
 * headings follow the English page one for one.
 */
export function manualLink(doc: SettingsPageMirror['doc'], language: EnvLanguage, read: (file: string) => string): string {
  if (doc.page === null) throw new Error('a page without a manual page is not listed');
  const parse = (code: EnvLanguage): HelpManualPage => parseHelpPage(code, doc.page as string, read(manualPageFile(code, doc.page as string)));
  const english = parse('en');
  const page = language === 'en' ? english : parse(language);
  const target = `${doc.page}.md`;
  if (!doc.section) return `[${page.title}](${target})`;
  const index = english.sections.findIndex((section) => section.title === doc.section);
  if (index < 0) throw new Error(`${manualPageFile('en', doc.page)} has no section "${doc.section}"`);
  const section = page.sections[index];
  if (page.sections.length !== english.sections.length || section.level !== english.sections[index].level) {
    throw new Error(`${manualPageFile(language, doc.page)}: its headings do not follow the English page`);
  }
  return `[${page.title} > ${section.title}](${target}#${section.id})`;
}

/** The pages of one scope, in the order of the registry. */
export function scopePages(scope: SettingsMapScope, mirror: SettingsPagesMirror = SETTINGS_PAGES): SettingsPageMirror[] {
  return mirror.pages.filter((page) => pageScope(page) === scope);
}

/** The page in one cell: its menu path, its name in bold, and the mode it is reserved to. */
export function pageCell(page: SettingsPageMirror, language: EnvLanguage): string {
  const only = page.availability.onprem === false ? TEXTS.cloudOnly : page.availability.cloud === false ? TEXTS.onpremOnly : null;
  const path = [...page.menu[language], `**${page.label[language]}**`].join(' > ');
  return `${path}${only ? ` (${envText(only, language)})` : ''}`;
}

function pageRow(page: SettingsPageMirror, language: EnvLanguage, read: (file: string) => string): string[] {
  const words = (text: EnvText) => envText(text, language);
  // A label of the registry is a word of the screen: it may start in lower case (`phases`), or repeat
  // the name of a card (`Settings`). The list reads as one sentence: capitalized, each label once.
  const settings = unique(page.settings.map((setting) => {
    const label = capitalize(setting.label[language]);
    return setting.installation ? `${label} (${words(TEXTS.installationSetting)})` : label;
  }));
  return [
    pageCell(page, language),
    settings.join(' · '),
    capitalize(describeRuleForManual(page.change, pageMode(page), language)),
    manualLink(page.doc, language, read),
  ];
}

/** The page in one language. `read` takes a repository path. */
export function renderSettingsMap(language: EnvLanguage, read: (file: string) => string, mirror: SettingsPagesMirror = SETTINGS_PAGES): string {
  const words = (text: EnvText) => envText(text, language);
  const header = (['page', 'settings', 'right', 'manual'] as const).map((column) => words(TEXTS.columns[column]));
  // No comment naming the source: the pages at the root of the manual hold no HTML (markdown-size.spec).
  const lines = [`# ${words(TEXTS.title)}`, '', words(TEXTS.intro)];
  for (const scope of SETTINGS_MAP_SCOPES) {
    const pages = scopePages(scope, mirror);
    if (pages.length === 0) continue;
    lines.push('', `## ${words(TEXTS.scopes[scope])}`, '', ...markdownTable(header, pages.map((page) => pageRow(page, language, read))));
  }
  lines.push('', words(TEXTS.platformNote));
  return `${lines.join('\n')}\n`;
}
