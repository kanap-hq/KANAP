import type { EntityManager } from 'typeorm';
import { Features } from '../config/features';
import { dataAccessModeOf } from '../data-access/reserved-operations';
import { LEVEL_RANK, type PermissionLevel, type Resource } from '../permissions/permissions.service';
import { normalizeHelpText, helpPageUrl, HELP_STOP_WORDS } from './ai-help-manual.service';
import { aiPermissionLevelLabel, aiResourceLabel } from './ai-role-labels';
import { AI_SCREEN_LANGUAGES, type AiScreenLanguage } from './ai-unread-families';
// The JSON file has its own name: under ts-node, Node resolves `./x` to `x.json` before `x.ts`.
import * as mirror from './ai-settings-pages.mirror.json';

/**
 * The settings pages of the application, as `find_setting` reads them: a mirror of the screen's
 * registry (`frontend/src/settings/pages`) with the words of its four languages, written by
 * `__tests__/ai-settings-pages.spec.ts` (`WRITE_AI_SETTINGS_PAGES=1`), which fails when the file
 * differs from the registry and the locale files. The server never reads `frontend/` when it runs.
 *
 * Who may open or change a page is computed as the screen computes it: `evaluateSettingsAccess`
 * is the screen's `evaluateAccess` (`frontend/src/settings/accessRule.ts`), and the context is read
 * as the screen reads it (`readSettingsAccessContext`). `ai-settings-access.spec.ts` runs both
 * evaluators on every rule of the registry.
 */

export type SettingsAccessLevel = 'reader' | 'contributor' | 'member' | 'admin';
export type SettingsDeploymentMode = 'cloud' | 'onprem';
export type SettingsHost = 'organization' | 'platform';
export type SettingsScope = 'person' | 'module' | 'organization' | 'installation' | 'platform';

/** The rule forms the server reads; any other form is "no" (and fails the access spec). */
export const SETTINGS_RULE_KINDS = ['signedIn', 'level', 'anyOf', 'allOf', 'administrator', 'platformAdmin', 'fullDataAccess', 'custom', 'byMode'] as const;
/** The conditions kept in code the server reads (`readSettingsAccessContext`). */
export const SETTINGS_CUSTOM_RULES = ['aiSettingsSurface', 'aiAgentsInstance', 'libraryManage', 'billingAdmin'] as const;
/** The flags of `GET /config/public` a page may need, read here from `Features` (`settingsFeatureFlags`). */
export const SETTINGS_FEATURE_FLAGS = ['billing', 'sso', 'aiSettings', 'aiMcp', 'sampleData'] as const;

export type SettingsCustomRuleName = typeof SETTINGS_CUSTOM_RULES[number];
export type SettingsFeatureFlag = typeof SETTINGS_FEATURE_FLAGS[number];

export type SettingsAccessRule =
  | { kind: 'signedIn' }
  | { kind: 'level'; resource: string; level: SettingsAccessLevel }
  | { kind: 'anyOf'; rules: SettingsAccessRule[] }
  | { kind: 'allOf'; rules: SettingsAccessRule[] }
  | { kind: 'administrator' }
  | { kind: 'platformAdmin' }
  | { kind: 'fullDataAccess' }
  | { kind: 'custom'; name: string }
  | { kind: 'byMode'; cloud: SettingsAccessRule; onprem: SettingsAccessRule };

/** The screen's `AccessContext`. A custom condition left undefined is not known here. */
export type SettingsAccessContext = {
  mode: SettingsDeploymentMode;
  hasLevel: (resource: string, level: SettingsAccessLevel) => boolean;
  isAdministrator: boolean;
  isPlatformAdmin: boolean;
  dataAccessLimited: boolean;
  custom: Partial<Record<string, boolean>>;
};

export type SettingsWords = Record<AiScreenLanguage, string>;

/** One line of the mirror. */
export type SettingsPageMirror = {
  id: string;
  scope: Record<SettingsDeploymentMode, SettingsScope>;
  module: string | null;
  path: string;
  tab: { value: string; in: 'path' | 'query' } | null;
  /** The address a link opens: the page and its tab (`settingsPageHref`). */
  href: string;
  open: SettingsAccessRule;
  change: SettingsAccessRule;
  availability: {
    cloud?: SettingsHost[] | false;
    onprem?: SettingsHost[] | false;
    features?: string[];
  };
  doc: { page: string; section?: string } | { page: null; reason: string };
  label: SettingsWords;
  /** The menu path before the name. */
  menu: Record<AiScreenLanguage, string[]>;
  /** `installation`: a setting of the installation held on this organisation page (`installationSettingKeys`). */
  settings: Array<{ key: string; installation: boolean; label: SettingsWords }>;
};

export type SettingsPagesMirror = {
  /** Who runs the installation (`INSTALLATION_OPERATOR`): the only person who sees an installation setting on an organisation page. */
  installation_operator: SettingsAccessRule;
  pages: SettingsPageMirror[];
};

export const SETTINGS_PAGES_MIRROR = mirror as unknown as SettingsPagesMirror;

/** Whether the person meets the rule: the screen's `evaluateAccess`, line for line. */
export function evaluateSettingsAccess(rule: SettingsAccessRule, context: SettingsAccessContext): boolean {
  switch (rule.kind) {
    case 'signedIn':
      return true;
    case 'level':
      return context.hasLevel(rule.resource, rule.level);
    case 'anyOf':
      return rule.rules.some((item) => evaluateSettingsAccess(item, context));
    case 'allOf':
      return rule.rules.every((item) => evaluateSettingsAccess(item, context));
    case 'administrator':
      return context.isAdministrator;
    case 'platformAdmin':
      return context.isPlatformAdmin;
    case 'fullDataAccess':
      return !context.dataAccessLimited;
    case 'custom':
      return context.custom[rule.name] === true;
    case 'byMode':
      return evaluateSettingsAccess(context.mode === 'onprem' ? rule.onprem : rule.cloud, context);
    default:
      return false;
  }
}

/** The forms and conditions of a rule the server does not read: none, or the spec fails. */
export function unknownSettingsRuleParts(rule: SettingsAccessRule): string[] {
  const kind = (rule as { kind?: unknown }).kind;
  if (!(SETTINGS_RULE_KINDS as readonly unknown[]).includes(kind)) return [`kind ${String(kind)}`];
  switch (rule.kind) {
    case 'anyOf':
    case 'allOf':
      return rule.rules.flatMap(unknownSettingsRuleParts);
    case 'byMode':
      return [...unknownSettingsRuleParts(rule.cloud), ...unknownSettingsRuleParts(rule.onprem)];
    case 'custom':
      return (SETTINGS_CUSTOM_RULES as readonly string[]).includes(rule.name) ? [] : [`custom ${rule.name}`];
    case 'level':
      return LEVEL_RANK[rule.level as PermissionLevel] ? [] : [`level ${rule.level}`];
    default:
      return [];
  }
}

function customRuleNamesOf(rule: SettingsAccessRule): string[] {
  switch (rule.kind) {
    case 'custom':
      return [rule.name];
    case 'anyOf':
    case 'allOf':
      return rule.rules.flatMap(customRuleNamesOf);
    case 'byMode':
      return [...customRuleNamesOf(rule.cloud), ...customRuleNamesOf(rule.onprem)];
    default:
      return [];
  }
}

/**
 * The rule's answer, or null when it depends on a condition not known here (a library's own
 * right): the rules hold no negation, so the answer with the unknown conditions false and true
 * says whether they matter.
 */
export function settingsAccessAnswer(rule: SettingsAccessRule, context: SettingsAccessContext): boolean | null {
  const unknown = customRuleNamesOf(rule).filter((name) => context.custom[name] === undefined);
  if (unknown.length === 0) return evaluateSettingsAccess(rule, context);
  const withUnknown = (value: boolean) => ({ ...context, custom: { ...context.custom, ...Object.fromEntries(unknown.map((name) => [name, value])) } });
  const without = evaluateSettingsAccess(rule, withUnknown(false));
  return without === evaluateSettingsAccess(rule, withUnknown(true)) ? without : null;
}

/** The flags of `GET /config/public` (`config.controller.ts`), read when the tool runs. */
export function settingsFeatureFlags(): Record<SettingsFeatureFlag, boolean> {
  return {
    billing: Features.STRIPE_BILLING,
    sso: Features.ENTRA_SSO,
    aiSettings: Features.AI_SETTINGS_ENABLED,
    aiMcp: Features.AI_MCP_ENABLED,
    sampleData: !Features.SINGLE_TENANT,
  };
}

export type SettingsEnvironment = {
  mode: SettingsDeploymentMode;
  host: SettingsHost;
  features: Partial<Record<string, boolean>>;
};

/** Whether the page exists in this mode, on this host, with these flags: the screen's `isSettingsPageAvailable`. */
export function isSettingsPageAvailable(page: Pick<SettingsPageMirror, 'availability'>, environment: SettingsEnvironment): boolean {
  const hosts = page.availability[environment.mode] ?? ['organization'];
  if (hosts === false || !hosts.includes(environment.host)) return false;
  return (page.availability.features ?? []).every((flag) => environment.features[flag] === true);
}

/**
 * The levels a person whose data access is limited does not get, whatever their roles, as the
 * screen's `hasLevel` refuses them (`frontend/src/auth/dataAccess.ts`, compared by the access spec).
 */
export const LIMITED_ACCESS_RESERVED_WRITES: readonly string[] = [
  'companies', 'departments', 'cost_centers', 'accounts', 'business_processes', 'analytics',
  'budget_ops', 'users', 'organization', 'ai_settings',
];
export const LIMITED_ACCESS_RESERVED_MODULES: readonly string[] = ['ai_agents'];

export function isReservedInLimitedAccess(resource: string, level: string): boolean {
  return LIMITED_ACCESS_RESERVED_MODULES.includes(resource) || (LIMITED_ACCESS_RESERVED_WRITES.includes(resource) && level !== 'reader');
}

/** What the context reads of the person, in the call's transaction. */
export type SettingsAccessSources = {
  /** `AiPolicyService.effectiveAccess`: the Administrator role and the levels of the person's roles. */
  access: { isAdmin: boolean; permissions: Record<string, PermissionLevel> };
  /** `dataAccessModeOf`: the transaction's `app.da_mode`, else the person. */
  dataAccessLimited: boolean;
  /** `getCapabilities().surfaces.settings.available`. */
  aiSettingsAvailable: boolean;
};

/**
 * The screen's context (`AllSettingsPage`), read on the server: the levels and the Administrator
 * role (`hasLevel`, which a limited person's reserved levels fail), the data access, the mode, and
 * the conditions kept in code. Kad is never served on the platform host: no platform administrator.
 * A library's own right is not known here (`libraryManage`).
 */
export function settingsAccessContext(sources: SettingsAccessSources): SettingsAccessContext {
  const { access, dataAccessLimited } = sources;
  const hasLevel = (resource: string, level: SettingsAccessLevel) => {
    if (access.isAdmin) return true;
    if (dataAccessLimited && isReservedInLimitedAccess(resource, level)) return false;
    const current = access.permissions[resource];
    if (!current) return false;
    return (LEVEL_RANK[current] ?? 0) >= (LEVEL_RANK[level] ?? 0);
  };
  const aiSettings = Features.AI_SETTINGS_ENABLED;
  return {
    mode: Features.SINGLE_TENANT ? 'onprem' : 'cloud',
    hasLevel,
    isAdministrator: access.isAdmin,
    isPlatformAdmin: false,
    dataAccessLimited,
    custom: {
      aiSettingsSurface: aiSettings && sources.aiSettingsAvailable,
      aiAgentsInstance: aiSettings,
      billingAdmin: access.isAdmin || access.permissions.billing === 'admin',
    },
  };
}

/** The sources of the context, read with the policy in the call's transaction. */
export async function readSettingsAccessSources(
  policy: {
    effectiveAccess: (context: { userId: string }, manager: EntityManager) => Promise<SettingsAccessSources['access']>;
    getCapabilities: (context: { tenantId: string; userId: string; isPlatformHost: boolean }, manager: EntityManager) => Promise<{ surfaces: { settings: { available: boolean } } }>;
  },
  context: { tenantId: string; userId: string; isPlatformHost: boolean; manager: EntityManager },
): Promise<SettingsAccessSources> {
  const access = await policy.effectiveAccess(context, context.manager);
  const dataAccessLimited = (await dataAccessModeOf({ manager: context.manager, userId: context.userId })) === 'limited';
  const capabilities = await policy.getCapabilities(context, context.manager);
  return { access, dataAccessLimited, aiSettingsAvailable: capabilities.surfaces.settings.available === true };
}

// ---------------------------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------------------------

/** The results a search returns at most. */
export const FIND_SETTING_MAX_RESULTS = 5;

/**
 * The words of a question about a setting that name no setting: the manual's little words, and
 * "where", "set", "settings" and their kin in the four languages.
 */
export const FIND_SETTING_STOP_WORDS: ReadonlySet<string> = new Set([
  ...HELP_STOP_WORDS,
  'where', 'which', 'set', 'sets', 'setting', 'settings', 'configure', 'configured', 'configuration', 'change', 'changed',
  'modify', 'define', 'defined', 'find', 'page', 'menu', 'screen', 'option', 'options', 'value', 'can', 'you', 'your',
  'regle', 'regler', 'reglee', 'reglage', 'reglages', 'parametre', 'parametres', 'parametrer', 'parametrage', 'configurer',
  'modifier', 'changer', 'definir', 'trouve', 'trouver', 'quel', 'quelle', 'quels', 'quelles', 'ecran', 'valeur',
  'einstellen', 'einstellung', 'einstellungen', 'eingestellt', 'stellt', 'stelle', 'konfigurieren', 'andern', 'finde', 'finden',
  'welche', 'welcher', 'welches', 'seite', 'wert', 'man', 'ich',
  'configurar', 'configura', 'configuracion', 'ajuste', 'ajustes', 'ajustar', 'cambiar', 'modificar', 'definir', 'donde',
  'encontrar', 'cual', 'pagina', 'valor',
]);

function tokens(text: string): string[] {
  return normalizeHelpText(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** The words of a query: three letters or more, without the words that name no setting. */
export function findSettingWords(query: string): string[] {
  return Array.from(new Set(tokens(query).filter((word) => word.length >= 3 && !FIND_SETTING_STOP_WORDS.has(word))));
}

/** A word matches a word of a text that starts with it, a plural or singular ending aside ("currency", "currencies"). */
function stem(word: string): string {
  return word.length >= 5 ? word.replace(/(?:ies|es|s|y)$/, '') : word;
}

type Field = { kind: 'setting' | 'name' | 'menu'; weight: number; tokens: Set<string>; settingIndex?: number };

const WEIGHTS = { setting: 3, name: 2, menu: 1 } as const;

function field(kind: Field['kind'], words: SettingsWords | Record<AiScreenLanguage, string[]>, settingIndex?: number): Field {
  const all = AI_SCREEN_LANGUAGES.flatMap((language) => [words[language]].flat().flatMap(tokens));
  return { kind, weight: WEIGHTS[kind], tokens: new Set(all), settingIndex };
}

function fieldMatches(target: Field, word: string): boolean {
  const start = stem(word);
  for (const token of target.tokens) if (token.startsWith(start)) return true;
  return false;
}

type Match = {
  /** The most query words one field holds: a setting named by every word ranks first. */
  coverage: number;
  /** Each word counted at the weight of the best field that holds it: setting, then name, then menu. */
  score: number;
  /** The settings that hold the most query words. */
  settings: number[];
};

/** Every word in one of the fields, or no match. */
function matchFields(fields: Field[], words: string[]): Match | null {
  let score = 0;
  for (const word of words) {
    const best = Math.max(0, ...fields.filter((item) => fieldMatches(item, word)).map((item) => item.weight));
    if (best === 0) return null;
    score += best;
  }
  const held = (item: Field) => words.filter((word) => fieldMatches(item, word)).length;
  const coverage = Math.max(0, ...fields.map(held));
  // The settings that hold the most words: "Devise de reporting" for "devise reporting", not every currency setting.
  const settingFields = fields.filter((item) => item.kind === 'setting' && held(item) > 0);
  const most = Math.max(0, ...settingFields.map(held));
  const settings = settingFields.filter((item) => held(item) === most).map((item) => item.settingIndex!);
  return { coverage, score, settings };
}

function better(left: Match | null, right: Match | null): boolean {
  if (!left) return false;
  if (!right) return true;
  return left.coverage !== right.coverage ? left.coverage > right.coverage : left.score > right.score;
}

/** Words in the result's language, or in the four languages (`en: …; fr: …`) when it is not known. */
function inLanguage(words: SettingsWords, language: AiScreenLanguage | null): string {
  if (language) return words[language];
  return AI_SCREEN_LANGUAGES.map((code) => `${code}: ${words[code]}`).join('; ');
}

function menuPath(page: SettingsPageMirror, language: AiScreenLanguage | null): string {
  const path = (code: AiScreenLanguage) => [...page.menu[code], page.label[code]].join(' › ');
  if (language) return path(language);
  return AI_SCREEN_LANGUAGES.map((code) => `${code}: ${path(code)}`).join('; ');
}

const quoted = (text: string) => `"${text}"`;

function rightWords(resource: string, level: SettingsAccessLevel, language: AiScreenLanguage | null): string {
  const right = aiResourceLabel(resource as Resource, language) ?? resource;
  return `the right ${quoted(right)} at the ${quoted(aiPermissionLevelLabel(level, language))} level`;
}

/** The conditions kept in code, in words. */
function customWords(name: string, language: AiScreenLanguage | null): string {
  switch (name) {
    case 'aiSettingsSurface':
      return `${rightWords('ai_settings', 'admin', language)}, with the AI settings available in this workspace`;
    case 'aiAgentsInstance':
      return 'the AI agents offered by this installation';
    case 'libraryManage':
      return 'the right to manage the library, given on each library (it depends on the library)';
    case 'billingAdmin':
      return `the Administrator role, or ${rightWords('billing', 'admin', language)}`;
    default:
      return 'a condition this assistant cannot read';
  }
}

/** A person whose data access is limited fails the rule whatever their roles: it is reserved to people with access to all data. */
function reservedToFullDataAccess(rule: SettingsAccessRule, context: SettingsAccessContext): boolean {
  if (!context.dataAccessLimited) return false;
  const everyRole: SettingsAccessContext = {
    ...context,
    hasLevel: (resource, level) => !isReservedInLimitedAccess(resource, level),
    isAdministrator: false,
    custom: Object.fromEntries(SETTINGS_CUSTOM_RULES.map((name) => [name, true])),
  };
  return !evaluateSettingsAccess(rule, everyRole);
}

/** The right a rule asks, in the words of Admin › Roles, without the parts the person already meets. */
export function describeSettingsRule(rule: SettingsAccessRule, context: SettingsAccessContext, language: AiScreenLanguage | null): string {
  if (reservedToFullDataAccess(rule, context)) return 'reserved to people with access to all data';
  const describe = (item: SettingsAccessRule): string => {
    switch (item.kind) {
      case 'signedIn':
        return 'any signed-in person';
      case 'level':
        return rightWords(item.resource, item.level, language);
      case 'anyOf':
        return item.rules.length === 1 ? describe(item.rules[0]) : `one of: ${item.rules.map(describe).join('; or ')}`;
      case 'allOf': {
        const missing = item.rules.filter((part) => settingsAccessAnswer(part, context) !== true);
        const parts = missing.length > 0 ? missing : item.rules;
        return parts.map(describe).join(', and ');
      }
      case 'administrator':
        return 'the Administrator role';
      case 'platformAdmin':
        return 'a platform administrator';
      case 'fullDataAccess':
        return 'access to all data';
      case 'custom':
        return customWords(item.name, language);
      case 'byMode':
        return describe(context.mode === 'onprem' ? item.onprem : item.cloud);
      default:
        return 'a condition this assistant cannot read';
    }
  };
  return describe(rule);
}

export type FindSettingItem =
  | {
    id: string;
    name: string;
    menu_path: string;
    matched_settings: string[];
    you_can_open: boolean;
    /** null: it depends on the record (a library's own right). */
    you_can_change: boolean | null;
    right_needed: string | null;
    path?: string;
    page_url?: string;
    doc_url: string | null;
  }
  | { held_by: 'platform_operator'; matched_words: string[] };

export type FindSettingResult = {
  query: string;
  language: AiScreenLanguage | null;
  items: FindSettingItem[];
  note?: string;
  total: number;
  returned: number;
  truncated: boolean;
  complete: boolean;
};

export const FIND_SETTING_NO_MATCH_NOTE = 'No settings page holds these words. Try the words the screen would use, fewer of them, or the name of the page; '
  + 'for the steps of a task, read the user manual (list_help_topics). Do not conclude that the setting does not exist.';
export const FIND_SETTING_OPERATOR_NOTE = 'held_by platform_operator: these words name settings of the installation, set by the operator of the platform '
  + 'outside this workspace. Say so without naming a screen.';

type Candidate = { order: number; match: Match; item: FindSettingItem };

/**
 * The settings pages that hold every word of the query, best first: a setting named by every
 * word, then the words found in setting names, then in the page name, then in the menu; on a tie,
 * the registry order. A page this installation does not have is left out. A page the workspace
 * does not hold (installation and platform pages in the cloud, and the installation settings of a
 * workspace page) is a single `held_by` result, without its name. The address only for a page the
 * person may open.
 */
export function findSettings(input: {
  query: string;
  language: AiScreenLanguage | null;
  context: SettingsAccessContext;
  features: Partial<Record<string, boolean>>;
  /** The workspace address for absolute links (MCP), or null for paths only. */
  origin: string | null;
  mirror?: SettingsPagesMirror;
}): FindSettingResult {
  const { language, context, origin } = input;
  const source = input.mirror ?? SETTINGS_PAGES_MIRROR;
  const words = findSettingWords(input.query);
  const environment: SettingsEnvironment = { mode: context.mode, host: 'organization', features: input.features };
  const operator = source.installation_operator;
  const seesInstallation = context.mode === 'onprem' && evaluateSettingsAccess(operator, context);

  const candidates: Candidate[] = [];
  const held: Array<{ order: number; match: Match }> = [];
  if (words.length > 0) {
    source.pages.forEach((page, order) => {
      const hosts = page.availability[context.mode] ?? ['organization'];
      if (hosts === false || !(page.availability.features ?? []).every((flag) => input.features[flag] === true)) return;
      const settingFields = page.settings.map((setting, index) => field('setting', setting.label, index));
      const hidden = (index: number) => page.settings[index].installation && !seesInstallation;
      const visible = matchFields([
        ...settingFields.filter((item) => !hidden(item.settingIndex!)),
        field('name', page.label),
        field('menu', page.menu),
      ], words);
      const hiddenFields = settingFields.filter((item) => hidden(item.settingIndex!));
      const installation = hiddenFields.length > 0 ? matchFields(hiddenFields, words) : null;
      const inInstallation = better(installation, visible);
      const match = inInstallation ? installation : visible;
      if (!match) return;
      // The workspace does not hold it: the page lives on the platform host, or the setting is the
      // installation's, set in the cloud on the platform host.
      if (!isSettingsPageAvailable(page, environment) || (inInstallation && context.mode === 'cloud')) {
        held.push({ order, match });
        return;
      }
      // On site, an installation setting of a workspace page is for the installation operator.
      const open: SettingsAccessRule = inInstallation ? { kind: 'allOf', rules: [page.open, operator] } : page.open;
      const change: SettingsAccessRule = inInstallation ? { kind: 'allOf', rules: [page.change, operator] } : page.change;
      candidates.push({ order, match, item: pageItem(page, match, { open, change, context, language, origin }) });
    });
  }

  const sortKey = (left: { order: number; match: Match }, right: { order: number; match: Match }) =>
    (right.match.coverage - left.match.coverage) || (right.match.score - left.match.score) || (left.order - right.order);
  if (held.length > 0) {
    const best = [...held].sort(sortKey)[0];
    candidates.push({ ...best, item: { held_by: 'platform_operator', matched_words: words } });
  }
  const ranked = candidates.sort(sortKey);
  const items = ranked.slice(0, FIND_SETTING_MAX_RESULTS).map((candidate) => candidate.item);
  const notes = [
    ...(items.length === 0 ? [FIND_SETTING_NO_MATCH_NOTE] : []),
    ...(items.some((item) => 'held_by' in item) ? [FIND_SETTING_OPERATOR_NOTE] : []),
  ];
  return {
    query: input.query,
    language,
    items,
    ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
    total: ranked.length,
    returned: items.length,
    truncated: ranked.length > items.length,
    complete: ranked.length <= items.length,
  };
}

function pageItem(
  page: SettingsPageMirror,
  match: Match,
  options: { open: SettingsAccessRule; change: SettingsAccessRule; context: SettingsAccessContext; language: AiScreenLanguage | null; origin: string | null },
): FindSettingItem {
  const { context, language, origin } = options;
  const youCanOpen = settingsAccessAnswer(options.open, context) === true;
  const youCanChange = youCanOpen ? settingsAccessAnswer(options.change, context) : false;
  const rightNeeded = !youCanOpen
    ? describeSettingsRule(options.open, context, language)
    : youCanChange !== true ? describeSettingsRule(options.change, context, language) : null;
  return {
    id: page.id,
    name: inLanguage(page.label, language),
    menu_path: menuPath(page, language),
    matched_settings: match.settings.map((index) => inLanguage(page.settings[index].label, language)),
    you_can_open: youCanOpen,
    you_can_change: youCanChange,
    right_needed: rightNeeded,
    ...(youCanOpen ? { path: page.href } : {}),
    ...(youCanOpen && origin ? { page_url: `${origin.replace(/\/$/, '')}${page.href}` } : {}),
    doc_url: page.doc.page === null ? null : helpPageUrl(language ?? 'en', page.doc.page),
  };
}
