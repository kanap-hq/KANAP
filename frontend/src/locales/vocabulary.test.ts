import { describe, expect, it } from 'vitest';

// The three words of the settings vocabulary: Administration (the organisation), Settings (a
// module), My account (the person). Menus and titles name them the same way in every language.
const bundles = import.meta.glob<Record<string, unknown>>('./{en,fr,de,es}/*.json', { import: 'default', eager: true });
const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
type Language = (typeof LANGUAGES)[number];

function value(language: Language, namespace: string, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], bundles[`./${language}/${namespace}.json`]);
}

function strings(tree: unknown, path: string[] = []): Array<[string, string]> {
  if (typeof tree === 'string') return [[path.join('.'), tree]];
  if (!tree || typeof tree !== 'object') return [];
  return Object.entries(tree as Record<string, unknown>).flatMap(([key, child]) => strings(child, [...path, key]));
}

function valuesOf(language: Language): Array<[string, string]> {
  return Object.entries(bundles)
    .filter(([file]) => file.startsWith(`./${language}/`))
    .flatMap(([file, bundle]) => strings(bundle).map(([key, text]): [string, string] => [`${file.slice(5, -5)}:${key}`, text]));
}

const ADMINISTRATION: Record<Language, string> = { en: 'Administration', fr: 'Administration', de: 'Administration', es: 'Administración' };
const SETTINGS: Record<Language, string> = { en: 'Settings', fr: 'Paramètres', de: 'Einstellungen', es: 'Configuración' };
const MY_ACCOUNT: Record<Language, string> = { en: 'My account', fr: 'Mon compte', de: 'Mein Konto', es: 'Mi cuenta' };
const CLEAR_COLUMN: Record<Language, string> = {
  en: 'Clear a budget column',
  fr: 'Vider une colonne budgétaire',
  de: 'Budgetspalte leeren',
  es: 'Vaciar una columna presupuestaria',
};

const EXPECTED: Array<{ namespace: string; key: string; words: Record<Language, string> }> = [
  { namespace: 'nav', key: 'workspaces.admin', words: ADMINISTRATION },
  { namespace: 'nav', key: 'userMenu.myProfile', words: MY_ACCOUNT },
  { namespace: 'settings', key: 'pageTitle', words: MY_ACCOUNT },
  { namespace: 'nav', key: 'breadcrumbs.settings', words: MY_ACCOUNT },
  { namespace: 'nav', key: 'sidebar.ops.administration', words: SETTINGS },
  { namespace: 'ops', key: 'operations.title', words: SETTINGS },
  { namespace: 'ops', key: 'operations.cards.resetColumnTitle', words: CLEAR_COLUMN },
];

// The right `budget_ops` is named as the role editor names it (`admin:roles.resources.budget_ops`).
// Its former name, and the "budget administrator rights" that stood for it, must not come back.
const FORMER_BUDGET_OPS_NAME: Record<Language, RegExp> = {
  en: /\bbudget administration\b|\bbudget administrator rights\b/i,
  fr: /\badministration (budgétaire|du budget)\b|\bdroits d'administrateur budgétaire\b/i,
  de: /\bbudget-?administration\b|\bbudgetadministrator-rechte\b/i,
  es: /\badministración (presupuestaria|del presupuesto)\b|\bderechos de administrador de presupuesto\b/i,
};

// The manual, read at run time from the repository root as `noDashes.test.ts` does. A checkout
// without the manual skips that check.
type NodeFs = {
  existsSync(path: URL): boolean;
  readdirSync(path: URL, options: { recursive: true }): string[];
  readFileSync(path: URL, encoding: 'utf8'): string;
};
const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): NodeFs } }).process.getBuiltinModule('node:fs');
// Through a variable: Vite rewrites `new URL('…', import.meta.url)` into an asset URL.
const TEST_FILE = import.meta.url;
const MANUAL = new URL('../../../doc/help/docs/', TEST_FILE);
const manualFound = fs.existsSync(MANUAL);

/** Every line of the manual's pages, with its language and its place. */
function manualLines(): Array<{ language: Language; where: string; text: string }> {
  return LANGUAGES.flatMap((language) => {
    const root = new URL(`${language}/`, MANUAL);
    return fs.readdirSync(root, { recursive: true })
      .filter((name) => name.endsWith('.md'))
      .flatMap((page) => fs.readFileSync(new URL(page, root), 'utf8').split('\n')
        .map((text, index) => ({ language, where: `${language}/${page}:${index + 1}`, text })));
  });
}

// Spanish "ajustes" also means adjustments: the overrides of a planning scenario keep it.
const SPANISH_ADJUSTMENTS = /^portfolio:planning\.roadmap\./;

// What the locale checks below forbid, in the manual: no "Admin >" path, no plural "réglages", no
// "ajustes" (the manual names no planning adjustment). Whole words: the presets ("préréglages") stay.
const MANUAL_FORBIDDEN: Partial<Record<Language, RegExp>> = {
  en: /\bAdmin ?(>|›|→)/,
  fr: /(?<!\p{L})réglages(?!\p{L})/iu,
  es: /(?<!\p{L})ajustes(?!\p{L})/iu,
};

describe('settings vocabulary', () => {
  for (const { namespace, key, words } of EXPECTED) {
    it(`names ${namespace}:${key} with the vocabulary in the four languages`, () => {
      expect(Object.fromEntries(LANGUAGES.map((language) => [language, value(language, namespace, key)]))).toEqual(words);
    });
  }

  it('writes no "Admin >" path in English', () => {
    expect(valuesOf('en').filter(([, text]) => /\bAdmin ?(>|›|→)/.test(text))).toEqual([]);
  });

  it('writes no plural "réglages" in French', () => {
    expect(valuesOf('fr').filter(([, text]) => /\bréglages\b/i.test(text))).toEqual([]);
  });

  it('writes no "ajustes" for settings in Spanish', () => {
    expect(valuesOf('es').filter(([key, text]) => /\bajustes\b/i.test(text) && !SPANISH_ADJUSTMENTS.test(key))).toEqual([]);
  });

  it('names the right budget_ops by its role editor name in the locale texts', () => {
    for (const language of LANGUAGES) {
      expect(valuesOf(language).filter(([, text]) => FORMER_BUDGET_OPS_NAME[language].test(text))).toEqual([]);
      const message = value(language, 'ops', 'operations.budgetAdminOnly') as string;
      expect(message).toContain(value(language, 'admin', 'roles.resources.budget_ops') as string);
      expect(message).toContain(value(language, 'admin', 'roles.levels.admin') as string);
    }
  });

  it.skipIf(!manualFound)('names the right budget_ops by its role editor name in the user manual', () => {
    const lines = manualLines();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter(({ language, text }) => FORMER_BUDGET_OPS_NAME[language].test(text)).map(({ where }) => where)).toEqual([]);
  });

  // The same words as the screens: the generated pages included (`settings-map`, from `env-registry.labels.json`).
  it.skipIf(!manualFound)('writes the settings vocabulary of the screens in the user manual', () => {
    const lines = manualLines();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter(({ language, text }) => MANUAL_FORBIDDEN[language]?.test(text)).map(({ where }) => where)).toEqual([]);
  });

  it('keeps the words that name something else', () => {
    // A data class of the interface catalog, and the knowledge base named in a sentence.
    expect(value('fr', 'it', 'catalogDefaults.interfaceDataCategories.master_data')).toBe('Données de référence');
    expect(value('fr', 'agents', 'settings.knowledgeEnabled')).toBe('Rechercher dans la base de connaissances');
    expect(value('de', 'agents', 'settings.knowledgeEnabled')).toBe('Wissensdatenbank durchsuchen');
    expect(value('es', 'agents', 'settings.knowledgeEnabled')).toBe('Buscar en la base de conocimiento');
    // A level of a right, a shipped role, the administration zones of the IT landscape.
    expect(value('en', 'admin', 'roles.levels.admin')).toBe('Admin');
    expect(value('en', 'admin', 'roles.builtIn.agentAdmin.name')).toBe('Agent Admin');
    expect(value('en', 'nav', 'sidebar.it.administrationView')).toBe('Administration zones');
  });
});

// A module has one short name: the top menu, the menu paths written in a text, the shipped roles
// and the rights name it the same way.
type Module = 'itOperations' | 'knowledge' | 'budgetManagement' | 'masterData';
const MODULE_NAMES: Record<Language, Record<Module, string>> = {
  en: { itOperations: 'IT landscape', knowledge: 'Knowledge', budgetManagement: 'Budget', masterData: 'Master data' },
  fr: { itOperations: 'Cartographie', knowledge: 'Connaissances', budgetManagement: 'Budget', masterData: 'Référentiel' },
  de: { itOperations: 'IT-Landschaft', knowledge: 'Wissen', budgetManagement: 'Budget', masterData: 'Stammdaten' },
  es: { itOperations: 'Panorama IT', knowledge: 'Conocimiento', budgetManagement: 'Presupuesto', masterData: 'Datos maestros' },
};

// Former module names that have no other use. The English description of the Budget
// Administrator role keeps "budget management" in lower case: it is the text stored with the role
// (`backend/src/tenants/tenants.service.ts`), which `roleDescription` compares.
const FORMER_MODULE_NAMES: Record<Language, RegExp> = {
  en: /Budget management/,
  fr: /cartographie SI|gestion budgétaire/i,
  de: /Budgetverwaltung/i,
  es: /gestión presupuestaria/i,
};

// The shipped roles of each module, and the group of rights that holds them in the role editor.
const MODULE_ROLES: Array<{ module: Module; group: string; roles: string[] }> = [
  { module: 'itOperations', group: 'IT Landscape', roles: ['itLandscapeAdministrator', 'itLandscapeMember', 'itLandscapeReader'] },
  { module: 'knowledge', group: 'Knowledge', roles: ['knowledgeAdministrator', 'knowledgeMember', 'knowledgeReader'] },
  { module: 'masterData', group: 'Master Data', roles: ['masterDataAdministrator', 'masterDataMember', 'masterDataReader'] },
];

describe('module names', () => {
  it('names the modules of the top menu by their short names', () => {
    for (const language of LANGUAGES) {
      for (const [module, name] of Object.entries(MODULE_NAMES[language])) {
        expect(value(language, 'nav', `workspaces.${module}`), `${language} ${module}`).toBe(name);
      }
    }
  });

  it('writes none of the former names in the locale texts', () => {
    for (const language of LANGUAGES) {
      expect(valuesOf(language).filter(([, text]) => FORMER_MODULE_NAMES[language].test(text))).toEqual([]);
    }
  });

  it('names the shipped roles, their group and the knowledge right after the module', () => {
    for (const language of LANGUAGES) {
      for (const { module, group, roles } of MODULE_ROLES) {
        const name = MODULE_NAMES[language][module];
        expect(value(language, 'admin', `roles.groups.${group}`), `${language} ${group}`).toBe(name);
        for (const role of roles) {
          const roleName = value(language, 'admin', `roles.builtIn.${role}.name`) as string;
          expect(roleName.toLowerCase(), `${language} ${role}`).toContain(name.toLowerCase());
        }
      }
      expect(value(language, 'admin', 'roles.resources.knowledge')).toBe(MODULE_NAMES[language].knowledge);
    }
  });

  it('names the section of the IT landscape menu after the two entries it holds', () => {
    const sections = Object.fromEntries(LANGUAGES.map((language) => [language, value(language, 'nav', 'sidebar.it.sections.referenceData')]));
    expect(sections).toEqual({
      en: 'Locations and technologies',
      fr: 'Sites et technologies',
      de: 'Standorte und Technologien',
      es: 'Ubicaciones y tecnologías',
    });
  });
});
