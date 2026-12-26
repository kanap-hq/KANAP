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
export const SETTINGS_CUSTOM_RULES = ['aiSettingsSurface', 'aiAgentsInstance', 'libraryManage', 'billingAdmin', 'localPassword'] as const;
/** The flags of `GET /config/public` a page may need, read here from `Features` (`settingsFeatureFlags`). */
export const SETTINGS_FEATURE_FLAGS = ['billing', 'sso', 'aiSettings', 'aiMcp', 'sampleData', 'vulnerabilityFeed'] as const;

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
  /**
   * Server side only, for the words of an answer: false for a condition kept in code that no right
   * meets on this installation (the AI settings turned off in its configuration).
   */
  offered?: Partial<Record<string, boolean>>;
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
  /** `open` and `change`: the rule of the card that holds the setting, or null for the page's. */
  settings: Array<{ key: string; installation: boolean; open: SettingsAccessRule | null; change: SettingsAccessRule | null; label: SettingsWords }>;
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
    vulnerabilityFeed: Features.VULNERABILITY_FEED_ENABLED,
  };
}

/**
 * The flags for a workspace, as its screen reads them (`useSettingsPageFeatures`): those of the
 * installation, with `sso` also on on site, where the Authentication page holds the installation's
 * Microsoft application, and in a workspace connected to Microsoft whose installation has no
 * Microsoft application any more. Its Authentication page shows that state and keeps Disconnect.
 */
export async function workspaceSettingsFeatureFlags(
  manager: Pick<EntityManager, 'query'>,
  tenantId: string | null | undefined,
): Promise<Record<SettingsFeatureFlag, boolean>> {
  const flags = settingsFeatureFlags();
  if (Features.SINGLE_TENANT) return { ...flags, sso: true };
  if (flags.sso || !tenantId) return flags;
  const rows: unknown[] = await manager.query(`SELECT 1 FROM tenants WHERE id = $1 AND sso_provider = 'entra'`, [tenantId]);
  return rows.length > 0 ? { ...flags, sso: true } : flags;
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
  /** The account has a password of its own, as `has_password` of the profile the screen reads. */
  localPassword: boolean;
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
      localPassword: sources.localPassword,
    },
    offered: { aiSettingsSurface: aiSettings, aiAgentsInstance: aiSettings },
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
  // As `UsersService.hasPassword`, which gives the profile its `has_password`.
  const [account]: Array<{ has_password: boolean }> = await context.manager.query(
    `SELECT (password_hash IS NOT NULL AND password_hash <> '') AS has_password
       FROM users WHERE tenant_id = app_current_tenant() AND id = $1`,
    [context.userId],
  );
  return { access, dataAccessLimited, aiSettingsAvailable: capabilities.surfaces.settings.available === true, localPassword: account?.has_password === true };
}

// ---------------------------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------------------------

/** The results a search returns at most. */
export const FIND_SETTING_MAX_RESULTS = 5;

/**
 * The generic words of a question about a setting, which the screen also shows and which name no
 * setting: the manual's little words, "where", "set", "settings" and their kin, the verbs "can" and
 * "should", the possessives, the verbs of turning on and off, and "mode" ("dark mode" names the dark
 * appearance), in the four languages, and the verbs "to be" and "to be found" of a question ("Où se
 * trouvent les devises ?"), which would otherwise be said not found.
 */
export const FIND_SETTING_STOP_WORDS: ReadonlySet<string> = new Set([
  ...HELP_STOP_WORDS,
  'where', 'which', 'set', 'sets', 'setting', 'settings', 'configure', 'configured', 'configuration', 'change', 'changed',
  'modify', 'define', 'defined', 'find', 'page', 'menu', 'screen', 'option', 'options', 'value', 'can', 'you', 'your',
  'should', 'could', 'would', 'may', 'might', 'shall', 'must', 'our', 'his', 'her', 'their', 'its', 'mode', 'modes',
  'enable', 'enabled', 'disable', 'disabled', 'activate', 'deactivate', 'turn', 'per', 'are', 'sont', 'sind', 'ist', 'esta', 'estan',
  'activer', 'desactiver', 'einschalten', 'ausschalten', 'aktivieren', 'deaktivieren', 'activar', 'desactivar', 'habilitar', 'deshabilitar',
  'regle', 'regler', 'reglee', 'reglage', 'reglages', 'parametre', 'parametres', 'parametrer', 'parametrage', 'configurer',
  'modifier', 'changer', 'definir', 'trouve', 'trouvent', 'trouver', 'quel', 'quelle', 'quels', 'quelles', 'ecran', 'valeur',
  'puis', 'peux', 'peut', 'pouvons', 'pouvez', 'peuvent', 'dois', 'doit', 'faut', 'mon', 'mes', 'ton', 'tes', 'son', 'ses',
  'notre', 'nos', 'votre', 'vos', 'leur', 'leurs',
  'einstellen', 'einstellung', 'einstellungen', 'eingestellt', 'stellt', 'stelle', 'konfigurieren', 'andern', 'finde', 'finden',
  'welche', 'welcher', 'welches', 'seite', 'wert', 'man', 'ich', 'kann', 'kannst', 'konnen', 'konnte', 'soll', 'sollte',
  'muss', 'mein', 'meine', 'meinen', 'meiner', 'unser', 'unsere', 'unseren', 'ihr', 'ihre', 'ihren', 'sein', 'seine', 'modus',
  'configurar', 'configura', 'configuracion', 'ajuste', 'ajustes', 'ajustar', 'cambiar', 'modificar', 'definir', 'donde',
  'encontrar', 'cual', 'pagina', 'valor', 'puedo', 'puede', 'puedes', 'podemos', 'pueden', 'debo', 'debe', 'mis', 'tus',
  'sus', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'modo',
]);

function tokens(text: string): string[] {
  return normalizeHelpText(text).split(/[^a-z0-9]+/).filter(Boolean);
}

/** The long words that name no setting, which also end German compounds (Dunkelmodus, Spracheinstellung). */
const COMPOUND_TAILS = [...FIND_SETTING_STOP_WORDS].filter((word) => word.length >= 5).sort((left, right) => right.length - left.length);

/** A compound that ends with a word naming no setting is searched by its head: "dunkelmodus", "dunkel". */
function compoundHead(word: string): string {
  const tail = COMPOUND_TAILS.find((item) => word.endsWith(item) && word.length - item.length >= 4);
  return tail ? word.slice(0, word.length - tail.length) : word;
}

/** A word of the query: the form the search looks for, and the word as the person wrote it. */
export type FindSettingWord = { key: string; said: string };

/**
 * The words of a query: three letters or more, without the words that name no setting, each with
 * the word as written ("Dunkelmodus" is searched as "dunkel"). The query is read composed (NFC),
 * so that an accent typed as a combining mark stays in its word.
 */
export function findSettingQueryWords(query: string): FindSettingWord[] {
  const words = new Map<string, string>();
  for (const said of query.normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u)) {
    for (const token of tokens(said)) {
      if (token.length < 3 || FIND_SETTING_STOP_WORDS.has(token)) continue;
      const key = compoundHead(token);
      if (!words.has(key)) words.set(key, said);
    }
  }
  return [...words].map(([key, said]) => ({ key, said }));
}

export function findSettingWords(query: string): string[] {
  return findSettingQueryWords(query).map((word) => word.key);
}

/**
 * A word matches a word of a text that starts with it, a plural or singular ending or a final vowel
 * aside ("currency", "currencies"; "presupuesto", "presupuestaria").
 */
function stem(word: string): string {
  return word.length >= 5 ? word.replace(/(?:ies|es|s|y|a|e|o)$/, '') : word;
}

/** The word itself, or its plural or singular: "devise", "devises"; "currency", "currencies". */
function sameWord(token: string, word: string): boolean {
  const plural = (one: string, other: string) => other === `${one}s` || other === `${one}es` || (one.endsWith('y') && other === `${one.slice(0, -1)}ies`);
  return token === word || plural(token, word) || plural(word, token);
}

/**
 * How close a word of the screen is to a word of the query: 1 the same word (or the whole word of a
 * compound searched by its head: "startseite"), 0.75 the word followed by a letter or two ("gel",
 * "geler"; "limit", "limite"), 0.5 a word that only shares its stem ("lange", "language";
 * "presupuesto", "presupuestaria") or ends with the word ("spalten", "budgetspalten").
 */
function closeness(token: string, word: string, whole?: string): number {
  if (sameWord(token, word) || (whole !== undefined && sameWord(token, whole))) return 1;
  return token.startsWith(word) && token.length - word.length <= 2 ? 0.75 : 0.5;
}

/** A text of a page in the four languages: its words, and its words in each language. */
type Field = {
  kind: 'setting' | 'name' | 'menu';
  tokens: Set<string>;
  languages: string[][];
  /** Words of the field that count only when the query holds them: the menu in the name of an account page. */
  optional: string[][];
  settingIndex?: number;
};

/** A word in the page's own name weighs more than in the name of a setting, which weighs more than in the menu. */
const WEIGHTS = { name: 4, setting: 2, menu: 1 } as const;

function field(kind: Field['kind'], words: SettingsWords | Record<AiScreenLanguage, string[]>, settingIndex?: number, optional?: Record<AiScreenLanguage, string[]>): Field {
  // The words that name nothing name nothing on the screen either: "Settings" is never matched.
  const split = (source: SettingsWords | Record<AiScreenLanguage, string[]> | undefined) => AI_SCREEN_LANGUAGES.map((language) =>
    (source ? [source[language]].flat() : []).flatMap(tokens).filter((token) => !FIND_SETTING_STOP_WORDS.has(token)));
  const languages = split(words);
  const extra = split(optional);
  return { kind, tokens: new Set([...languages.flat(), ...extra.flat()]), languages, optional: extra, settingIndex };
}

/**
 * The one predicate of the search: a word of the screen starts with the word's stem, or, for a word
 * of five letters or more, ends with the word: the end of a compound word ("spalten",
 * "Budgetspalten"; "farbe", "Primärfarbe").
 */
function tokenMatches(token: string, word: string): boolean {
  return token.startsWith(stem(word)) || (word.length >= 5 && token.endsWith(word));
}

/** A word is in a field when one of its words matches it (`tokenMatches`). */
function fieldMatches(target: Field, word: string): boolean {
  for (const token of target.tokens) if (tokenMatches(token, word)) return true;
  return false;
}

/** The fields of one page, as the search reads them. */
function pageFields(page: SettingsPageMirror, mode: SettingsDeploymentMode): { settings: Field[]; name: Field; menu: Field } {
  return {
    settings: page.settings.map((setting, index) => field('setting', setting.label, index)),
    // The page of a person's account is named with its menu ("My account › Profile") when the question says it.
    name: page.scope[mode] === 'person' ? field('name', page.label, undefined, page.menu) : field('name', page.label),
    menu: field('menu', page.menu),
  };
}

const pageCounts = new WeakMap<SettingsPagesMirror, { pages: Field[][]; counts: Map<string, number> }>();

/**
 * How rare a word is on the settings pages: the square of ln(1 + pages / pages that hold it), so
 * that a word on one page ("GLPI") outweighs a word on many ("connect", "company", "empresa").
 */
function rarity(mirror: SettingsPagesMirror, word: string): number {
  if (!pageCounts.has(mirror)) {
    pageCounts.set(mirror, { pages: mirror.pages.map((page) => { const { settings, name, menu } = pageFields(page, 'cloud'); return [...settings, name, menu]; }), counts: new Map() });
  }
  const entry = pageCounts.get(mirror)!;
  if (!entry.counts.has(word)) entry.counts.set(word, entry.pages.filter((fields) => fields.some((item) => fieldMatches(item, word))).length);
  return Math.log(1 + entry.pages.length / Math.max(1, entry.counts.get(word)!)) ** 2;
}

type Match = {
  /** The words of the query the page holds, in the query's order. */
  found: string[];
  /** The page's note: see `matchFields`. */
  note: number;
  /** How many words found are found in the person's language. */
  ownLanguage: number;
  /** The settings that hold the most query words. */
  settings: number[];
  /** The page's name holds every word found: the page is asked for by its name. */
  named: boolean;
};

/**
 * The words of the query the fields hold, and the page's note: for each word found, its rarity
 * times the value of its best field. A field is worth its weight (name 4, setting 2, menu 1), times
 * (1 + share) / 2, the share being the part of the field's words that the query holds, times
 * (1 + together) / 2, the part of the words found that the field holds with it, times the
 * closeness of its word to the query's (`closeness`). Null when the fields hold no word.
 */
function matchFields(fields: Field[], words: string[], language: AiScreenLanguage | null, mirror: SettingsPagesMirror, wholes: Map<string, string>): Match | null {
  const found = words.filter((word) => fields.some((item) => fieldMatches(item, word)));
  if (found.length === 0) return null;
  const asked = (token: string) => words.some((word) => tokenMatches(token, word));
  // The value of a word in one language of a field: 0 when that language does not hold it.
  const value = (item: Field, code: number, word: string) => {
    const own = item.languages[code];
    const extra = item.optional[code].filter(asked);
    const all = [...own, ...extra];
    if (!all.some((token) => tokenMatches(token, word))) return 0;
    const share = all.filter(asked).length / all.length;
    const together = found.filter((other) => fieldMatches(item, other)).length / found.length;
    return WEIGHTS[item.kind] * ((1 + share) / 2) * ((1 + together) / 2) * Math.max(...all.filter((token) => tokenMatches(token, word)).map((token) => closeness(token, word, wholes.get(word))));
  };
  const best = (word: string, codes: number[]) => Math.max(0, ...fields.flatMap((item) => codes.map((code) => value(item, code, word))));
  const every = AI_SCREEN_LANGUAGES.map((_, code) => code);
  const note = found.reduce((total, word) => total + rarity(mirror, word) * best(word, every), 0);
  const ownCode = language === null ? -1 : AI_SCREEN_LANGUAGES.indexOf(language);
  const ownLanguage = ownCode < 0 ? 0 : found.filter((word) => best(word, [ownCode]) > 0).length;
  const held = (item: Field) => found.filter((word) => fieldMatches(item, word)).length;
  // The settings that hold the most words: "Devise de reporting" for "devise reporting", not every currency setting.
  const settingFields = fields.filter((item) => item.kind === 'setting' && held(item) > 0);
  const most = Math.max(0, ...settingFields.map(held));
  const settings = settingFields.filter((item) => held(item) === most).map((item) => item.settingIndex!);
  const name = fields.find((item) => item.kind === 'name');
  return { found, note, ownLanguage, settings, named: name !== undefined && held(name) === found.length };
}

/**
 * Best first: the higher note; at an equal note, `rank` (a page the person opens, then one they do
 * not open, then the setting held by the operator), then the words found in the person's language.
 */
function compareMatches(left: Match, right: Match, rank = 0): number {
  const note = right.note - left.note;
  return (Math.abs(note) > 1e-9 ? note : 0) || rank || (right.ownLanguage - left.ownLanguage);
}

function better(left: Match | null, right: Match | null): boolean {
  if (!left) return false;
  if (!right) return true;
  return compareMatches(left, right) < 0;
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
  return `the right ${quoted(right)} at the ${quoted(aiPermissionLevelLabel(level, language, resource))} level`;
}

/** The Security tab of the account: no right gives it, the account signs in without a password of its own. */
const LOCAL_PASSWORD_WORDS = 'an account with a password of their own: this one signs in through its organization\'s directory';

/** The conditions kept in code, in words. */
function customWords(name: string, language: AiScreenLanguage | null): string {
  switch (name) {
    // The AI settings capability is that right, in a workspace where the AI settings are on.
    case 'aiSettingsSurface':
      return rightWords('ai_settings', 'admin', language);
    case 'aiAgentsInstance':
      return 'the AI agents offered by this installation';
    case 'libraryManage':
      return 'the right to manage the library, given on each library (it depends on the library)';
    case 'billingAdmin':
      return `the Administrator role, or ${rightWords('billing', 'admin', language)}`;
    case 'localPassword':
      return LOCAL_PASSWORD_WORDS;
    default:
      return 'a condition this assistant cannot read';
  }
}

/**
 * What a person whose data access is limited can be given for the rule. The rights they may hold
 * (a limited person is refused the reserved levels): the rule as it is. Otherwise the Administrator
 * role, which passes every right on the screen, when it meets the rule; else nothing: the rule is
 * reserved to people with access to all data.
 */
/** The conditions kept in code as every right would meet them: true, except those this installation does not offer. */
function offeredConditions(context: SettingsAccessContext): Record<string, boolean> {
  return Object.fromEntries(SETTINGS_CUSTOM_RULES.map((name) => [name, context.offered?.[name] !== false]));
}

/** No right, role or data access meets the rule here: it needs a condition this installation does not offer. */
function notOfferedHere(rule: SettingsAccessRule, context: SettingsAccessContext): boolean {
  const everything: SettingsAccessContext = {
    ...context, hasLevel: () => true, isAdministrator: true, isPlatformAdmin: true, dataAccessLimited: false, custom: offeredConditions(context),
  };
  return !evaluateSettingsAccess(rule, everything);
}

function limitedAccessAnswer(rule: SettingsAccessRule, context: SettingsAccessContext): 'rule' | 'administrator' | 'reserved' {
  if (!context.dataAccessLimited) return 'rule';
  const custom = offeredConditions(context);
  const everyRight: SettingsAccessContext = {
    ...context,
    hasLevel: (resource, level) => !isReservedInLimitedAccess(resource, level),
    isAdministrator: false,
    custom,
  };
  if (evaluateSettingsAccess(rule, everyRight)) return 'rule';
  const administrator: SettingsAccessContext = { ...context, hasLevel: () => true, isAdministrator: true, custom };
  return evaluateSettingsAccess(rule, administrator) ? 'administrator' : 'reserved';
}

const unique = (parts: string[]) => Array.from(new Set(parts));

/**
 * Who gives a right, a role or the access to all data: an administrator of the workspace. A
 * platform administrator gives nothing here, and no one gives what the installation does not offer.
 */
export const SETTINGS_GRANTED_BY = 'an administrator of this workspace';

function grantable(rightNeeded: string | null): boolean {
  return rightNeeded !== null && rightNeeded !== NOT_OFFERED_HERE && rightNeeded !== LOCAL_PASSWORD_WORDS && !rightNeeded.includes('platform administrator');
}

/** A condition no right meets here: the AI settings, turned off in the installation's configuration. */
const NOT_OFFERED_HERE = 'not offered on this installation: its configuration turns the AI settings off';

/** The right a rule asks, in the words of Admin › Roles, without the parts the person already meets. */
export function describeSettingsRule(rule: SettingsAccessRule, context: SettingsAccessContext, language: AiScreenLanguage | null): string {
  // What this installation does not offer is said first, to everyone: no right would help.
  if (notOfferedHere(rule, context)) return NOT_OFFERED_HERE;
  const limited = limitedAccessAnswer(rule, context);
  if (limited === 'reserved') return 'reserved to people with access to all data';
  if (limited === 'administrator') return 'the Administrator role';
  const describe = (item: SettingsAccessRule): string => {
    switch (item.kind) {
      case 'signedIn':
        return 'any signed-in person';
      case 'level':
        return rightWords(item.resource, item.level, language);
      case 'anyOf': {
        // The ways this installation offers; the others are left unsaid.
        const offered = item.rules.filter((part) => !notOfferedHere(part, context));
        const parts = unique((offered.length > 0 ? offered : item.rules).map(describe));
        return parts.length === 1 ? parts[0] : `one of: ${parts.join('; or ')}`;
      }
      case 'allOf': {
        const missing = item.rules.filter((part) => settingsAccessAnswer(part, context) !== true);
        // A condition this installation does not offer: no right helps, it alone is said.
        const off = missing.filter((part) => part.kind === 'custom' && context.offered?.[part.name] === false);
        return unique((off.length > 0 ? off : missing.length > 0 ? missing : item.rules).map(describe)).join(', and ');
      }
      case 'administrator':
        return 'the Administrator role';
      case 'platformAdmin':
        return 'a platform administrator';
      case 'fullDataAccess':
        return 'access to all data';
      case 'custom':
        return context.offered?.[item.name] === false ? NOT_OFFERED_HERE : customWords(item.name, language);
      case 'byMode':
        return describe(context.mode === 'onprem' ? item.onprem : item.cloud);
      default:
        return 'a condition this assistant cannot read';
    }
  };
  return describe(rule);
}

/** The words of the question a result holds, and those it does not, as the person wrote them. */
export type FoundWords = { words_found: string[]; words_not_found: string[] };

export type FindSettingItem =
  | ({
    id: string;
    name: string;
    menu_path: string;
    /** The page's link, only when the person may open it: in the app in the chat, absolute on MCP. */
    page_url?: string;
    matched_settings: string[];
    you_can_open: boolean;
    /** null: it depends on the record (a library's own right). */
    you_can_change: boolean | null;
    right_needed: string | null;
    /** Who gives the right the person lacks, when someone in the workspace can. */
    granted_by?: typeof SETTINGS_GRANTED_BY;
    /** Settings found on a part of the page this person does not see, not named: the right they ask. */
    more_settings_need?: string;
    doc_url: string | null;
  } & FoundWords)
  | ({ held_by: 'platform_operator' } & FoundWords);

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

/** `rank`: 0 a page the person opens, 1 a page they do not open, 2 the setting held by the operator. */
type Candidate = { order: number; rank: number; match: Match; item: FindSettingItem };

/**
 * The settings pages that hold at least one word of the query, best first (see `compareMatches`),
 * then in the registry order; each says which words of the question it holds and which it does not,
 * so that a page without the word the question is about reads as a lead. The pages of a person's
 * account are named with their menu ("My account"). A page this installation does not have is left
 * out. A page the workspace does not hold (installation and platform pages in the cloud, and the installation settings of a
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
  const asked = findSettingQueryWords(input.query);
  const words = asked.map((word) => word.key);
  // The whole word of a compound searched by its head ("startseite" for "start").
  const wholes = new Map(asked.map((word) => [word.key, tokens(word.said).join('')]));
  const foundWords = (match: Match): FoundWords => ({
    words_found: asked.filter((word) => match.found.includes(word.key)).map((word) => word.said),
    words_not_found: asked.filter((word) => !match.found.includes(word.key)).map((word) => word.said),
  });
  const environment: SettingsEnvironment = { mode: context.mode, host: 'organization', features: input.features };
  const operator = source.installation_operator;
  const seesInstallation = context.mode === 'onprem' && evaluateSettingsAccess(operator, context);

  const candidates: Candidate[] = [];
  const held: Array<{ order: number; match: Match }> = [];
  if (words.length > 0) {
    source.pages.forEach((page, order) => {
      const hosts = page.availability[context.mode] ?? ['organization'];
      if (hosts === false || !(page.availability.features ?? []).every((flag) => input.features[flag] === true)) return;
      const { settings: settingFields, name, menu } = pageFields(page, context.mode);
      const hidden = (index: number) => page.settings[index].installation && !seesInstallation;
      const visible = matchFields([...settingFields.filter((item) => !hidden(item.settingIndex!)), name, menu], words, language, source, wholes);
      const hiddenFields = settingFields.filter((item) => hidden(item.settingIndex!));
      const installation = hiddenFields.length > 0 ? matchFields(hiddenFields, words, language, source, wholes) : null;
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
      const item = { ...pageItem(page, match, { open, change, context, language, origin }), ...foundWords(match) };
      candidates.push({ order, rank: 'id' in item && item.you_can_open ? 0 : 1, match, item });
    });
  }

  const sortKey = (left: { order: number; rank: number; match: Match }, right: { order: number; rank: number; match: Match }) =>
    compareMatches(left.match, right.match, left.rank - right.rank) || (left.order - right.order);
  if (held.length > 0) {
    const best = [...held].map((entry) => ({ ...entry, rank: 2 })).sort(sortKey)[0];
    candidates.push({ ...best, item: { held_by: 'platform_operator', ...foundWords(best.match) } });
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

/** One rule for several: the rule itself, or one of them. */
function oneOf(rules: SettingsAccessRule[]): SettingsAccessRule {
  const distinct = [...new Map(rules.map((rule) => [JSON.stringify(rule), rule])).values()];
  return distinct.length === 1 ? distinct[0] : { kind: 'anyOf', rules: distinct };
}

/** True when every answer is yes, false when one is no, null when one depends on the record. */
function every(answers: Array<boolean | null>): boolean | null {
  if (answers.some((answer) => answer === false)) return false;
  return answers.every((answer) => answer === true) ? true : null;
}

/**
 * A page and what the person may do there. A card whose settings ask another right than the page
 * (`open` on the setting) is seen by the people its rule lets in: its settings are listed only for
 * them, and the page opens for the question when the person sees one of the settings found, or one
 * of its cards when the page is asked for by name. `you_can_change` is true only when the person may
 * change every setting listed. The settings found on a card the person does not see are not named:
 * `more_settings_need` gives the right they ask.
 */
function pageItem(
  page: SettingsPageMirror,
  match: Match,
  options: { open: SettingsAccessRule; change: SettingsAccessRule; context: SettingsAccessContext; language: AiScreenLanguage | null; origin: string | null },
): Omit<Extract<FindSettingItem, { id: string }>, keyof FoundWords> {
  const { context, language, origin } = options;
  const answer = (rule: SettingsAccessRule) => settingsAccessAnswer(rule, context);
  const cardOpen = (index: number) => page.settings[index].open;
  const sees = (index: number) => cardOpen(index) === null || answer(cardOpen(index)!) === true;
  const listed = match.settings.filter(sees);
  const hidden = match.settings.filter((index) => !sees(index));
  const indexes = page.settings.map((_, index) => index);
  const seesAnything = indexes.some((index) => cardOpen(index) === null) || indexes.some(sees);
  const pageOpens = answer(options.open) === true;
  const youCanOpen = pageOpens && seesAnything && (match.named || match.settings.length === 0 || listed.length > 0);
  const changeRules = [options.change, ...listed.map((index) => page.settings[index].change ?? options.change)];
  const youCanChange = youCanOpen ? every(changeRules.map(answer)) : false;
  const hiddenRule = hidden.length > 0 ? oneOf(hidden.map((index) => cardOpen(index)!)) : null;
  let rightNeeded: string | null = null;
  if (!youCanOpen) {
    // The settings found are all on cards the person does not see: their rule (a card's rule asks
    // more than the page's); otherwise the page's, else one of its cards.
    const onHiddenCards = hiddenRule !== null && listed.length === 0 && !match.named;
    const missing = onHiddenCards ? hiddenRule : !pageOpens ? options.open
      : oneOf(indexes.filter((index) => cardOpen(index) !== null).map((index) => cardOpen(index)!));
    rightNeeded = describeSettingsRule(missing, context, language);
  } else if (youCanChange !== true) {
    rightNeeded = describeSettingsRule(oneOf(changeRules.filter((rule) => answer(rule) !== true)), context, language);
  }
  return {
    id: page.id,
    name: inLanguage(page.label, language),
    menu_path: menuPath(page, language),
    ...(youCanOpen ? { page_url: `${origin ? origin.replace(/\/$/, '') : ''}${page.href}` } : {}),
    matched_settings: listed.map((index) => inLanguage(page.settings[index].label, language)),
    you_can_open: youCanOpen,
    you_can_change: youCanChange,
    right_needed: rightNeeded,
    ...(grantable(rightNeeded) ? { granted_by: SETTINGS_GRANTED_BY } : {}),
    ...(youCanOpen && hiddenRule ? { more_settings_need: describeSettingsRule(hiddenRule, context, language) } : {}),
    doc_url: page.doc.page === null ? null : helpPageUrl(language ?? 'en', page.doc.page),
  };
}
