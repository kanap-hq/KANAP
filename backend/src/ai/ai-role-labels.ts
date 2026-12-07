import { RESOURCES, type PermissionLevel, type Resource } from '../permissions/permissions.service';
import { AI_SCREEN_LANGUAGES, type AiScreenLanguage } from './ai-unread-families';

/**
 * The words of Admin › Roles for the rights and their levels, copied from
 * `frontend/src/locales/<lang>/admin.json` (`roles.resources.*`, `roles.levels.*`; a spec compares
 * them). The results of `roles` and `role_permissions` carry them next to the codes, in the
 * person's language, so that an answer names a right as the screen does and never invents a name.
 */

/**
 * The rights the screen shows. `projects`, a right of before the portfolio rights, has no line on
 * the screen and no word: its label is null.
 */
export type AiScreenResource = Exclude<Resource, 'projects'>;

/**
 * The rights the Roles screen shows (`frontend/src/pages/admin/rolePermissionGroups.ts`, compared by
 * `ai-role-labels.spec.ts`), in `RESOURCES` order: the only ones `roles` and `role_permissions`
 * read, in their rows, details and groups.
 */
export const AI_SCREEN_RESOURCES: readonly AiScreenResource[] = RESOURCES.filter(
  (resource): resource is AiScreenResource => resource !== 'projects',
);

/** Each right as the Roles screen names it (`roles.resources.<code>`). */
export const AI_RESOURCE_LABELS: Record<AiScreenLanguage, Record<AiScreenResource, string>> = {
  en: {
    budget: 'Budget', contracts: 'Contracts', applications: 'Applications', infrastructure: 'Infrastructure',
    tasks: 'Tasks', suppliers: 'Suppliers', contacts: 'Contacts', companies: 'Companies',
    departments: 'Departments', cost_centers: 'Cost centers', working_day_profiles: 'Working-day calendars',
    accounts: 'Accounts', analytics: 'Analytics', business_processes: 'Business processes',
    knowledge: 'Knowledge', users: 'Users', organization: 'Organization', reporting: 'Reporting',
    settings: 'IT landscape settings', budget_ops: 'Budget settings and operations', billing: 'Billing', locations: 'Locations', incidents: 'Incidents',
    portfolio_requests: 'Portfolio requests', portfolio_projects: 'Portfolio projects',
    portfolio_planning: 'Portfolio planning', portfolio_reports: 'Portfolio reports',
    portfolio_settings: 'Portfolio settings', portfolio_costs: 'Portfolio costs', ai_chat: 'AI chat', ai_mcp: 'AI MCP', ai_agents: 'AI agents',
    ai_settings: 'AI settings',
  },
  fr: {
    budget: 'Budget', contracts: 'Contrats', applications: 'Applications', infrastructure: 'Infrastructure',
    tasks: 'Tâches', suppliers: 'Fournisseurs', contacts: 'Contacts', companies: 'Sociétés',
    departments: 'Départements', cost_centers: 'Centres de coûts',
    working_day_profiles: 'Calendriers de jours ouvrés', accounts: 'Comptes', analytics: 'Analytique',
    business_processes: 'Processus métier', knowledge: 'Connaissances', users: 'Utilisateurs',
    organization: 'Organisation', reporting: 'Reporting', settings: 'Paramètres de la cartographie',
    budget_ops: 'Paramètres et opérations du budget',
    billing: 'Facturation', locations: 'Sites', incidents: 'Incidents',
    portfolio_requests: 'Demandes du portefeuille', portfolio_projects: 'Projets du portefeuille',
    portfolio_planning: 'Planification du portefeuille', portfolio_reports: 'Rapports du portefeuille',
    portfolio_settings: 'Paramètres du portefeuille', ai_chat: 'Chat IA', ai_mcp: 'MCP IA',
    portfolio_costs: 'Portfolio costs', // E3a: locale
    ai_agents: 'Agents IA', ai_settings: 'Paramètres IA',
  },
  de: {
    budget: 'Budget', contracts: 'Verträge', applications: 'Anwendungen', infrastructure: 'Infrastruktur',
    tasks: 'Aufgaben', suppliers: 'Lieferanten', contacts: 'Kontakte', companies: 'Unternehmen',
    departments: 'Abteilungen', cost_centers: 'Kostenstellen', working_day_profiles: 'Arbeitstagekalender',
    accounts: 'Konten', analytics: 'Analytik', business_processes: 'Geschäftsprozesse',
    knowledge: 'Wissen', users: 'Benutzer', organization: 'Organisation', reporting: 'Berichtswesen',
    settings: 'Einstellungen der IT-Landschaft', budget_ops: 'Budgeteinstellungen und -operationen', billing: 'Abrechnung', locations: 'Standorte', incidents: 'Vorfälle',
    portfolio_requests: 'Portfolioanfragen', portfolio_projects: 'Portfolioprojekte',
    portfolio_planning: 'Portfolioplanung', portfolio_reports: 'Portfolioberichte',
    portfolio_settings: 'Portfolioeinstellungen', ai_chat: 'KI-Chat', ai_mcp: 'KI MCP',
    portfolio_costs: 'Portfolio costs', // E3a: locale
    ai_agents: 'KI-Agenten', ai_settings: 'KI-Einstellungen',
  },
  es: {
    budget: 'Presupuesto', contracts: 'Contratos', applications: 'Aplicaciones',
    infrastructure: 'Infraestructura', tasks: 'Tareas', suppliers: 'Proveedores', contacts: 'Contactos',
    companies: 'Empresas', departments: 'Departamentos', cost_centers: 'Centros de coste',
    working_day_profiles: 'Calendarios laborales', accounts: 'Cuentas', analytics: 'Analítica',
    business_processes: 'Procesos de negocio', knowledge: 'Conocimiento', users: 'Usuarios',
    organization: 'Organización', reporting: 'Informes', settings: 'Configuración del panorama IT',
    budget_ops: 'Configuración y operaciones del presupuesto',
    billing: 'Facturación', locations: 'Ubicaciones', incidents: 'Incidentes',
    portfolio_requests: 'Solicitudes de portafolio', portfolio_projects: 'Proyectos de portafolio',
    portfolio_planning: 'Planificación de portafolio', portfolio_reports: 'Informes de portafolio',
    portfolio_settings: 'Configuración de portafolio', ai_chat: 'Chat IA', ai_mcp: 'MCP IA',
    portfolio_costs: 'Portfolio costs', // E3a: locale
    ai_agents: 'Agentes IA', ai_settings: 'Configuración IA',
  },
};

/** Each level as the Roles screen names it (`roles.levels.<level>`). */
export const AI_PERMISSION_LEVEL_LABELS: Record<AiScreenLanguage, Record<PermissionLevel, string>> = {
  en: {
    reader: 'Reader', contributor: 'Contributor', member: 'Member', admin: 'Admin',
  },
  fr: {
    reader: 'Lecteur', contributor: 'Contributeur', member: 'Membre', admin: 'Administrateur',
  },
  de: {
    reader: 'Leser', contributor: 'Mitwirkender', member: 'Mitglied', admin: 'Administrator',
  },
  es: {
    reader: 'Lector', contributor: 'Colaborador', member: 'Miembro', admin: 'Administrador',
  },
};

/**
 * The levels a right names in its own words (`roles.levelsByResource.<code>.<level>`): the
 * contributor level of the portfolio costs reads person by person, "Detailed reader". Any other
 * level of any right keeps the word of `AI_PERMISSION_LEVEL_LABELS`.
 */
export const AI_RESOURCE_LEVEL_LABELS: Record<AiScreenLanguage, Partial<Record<Resource, Partial<Record<PermissionLevel, string>>>>> = {
  en: { portfolio_costs: { contributor: 'Detailed reader' } },
  fr: { portfolio_costs: { contributor: 'Detailed reader' } }, // E3a: locale
  de: { portfolio_costs: { contributor: 'Detailed reader' } }, // E3a: locale
  es: { portfolio_costs: { contributor: 'Detailed reader' } }, // E3a: locale
};

/** A word in the person's language, or in the four languages (`en: …; fr: …`) when it is not known. */
function inLanguages<K extends string>(
  labels: Record<AiScreenLanguage, Record<K, string>>,
  key: K,
  language: AiScreenLanguage | null,
): string {
  if (language) return labels[language][key];
  return AI_SCREEN_LANGUAGES.map((code) => `${code}: ${labels[code][key]}`).join('; ');
}

/** A right as the Roles screen names it ("Budget", "Projets du portefeuille"); null for a right it does not show. */
export function aiResourceLabel(resource: Resource, language: AiScreenLanguage | null): string | null {
  if (!Object.prototype.hasOwnProperty.call(AI_RESOURCE_LABELS.en, resource)) return null;
  return inLanguages(AI_RESOURCE_LABELS, resource as AiScreenResource, language);
}

/**
 * A level as the Roles screen names it: "Reader", "Lecteur"; for the right `resource`, in its own
 * words when it has some ("Detailed reader" for the contributor level of the portfolio costs).
 */
export function aiPermissionLevelLabel(level: PermissionLevel, language: AiScreenLanguage | null, resource?: Resource | string | null): string {
  const own = (code: AiScreenLanguage) => (resource ? AI_RESOURCE_LEVEL_LABELS[code][resource as Resource]?.[level] : undefined)
    ?? AI_PERMISSION_LEVEL_LABELS[code][level];
  if (language) return own(language);
  return AI_SCREEN_LANGUAGES.map((code) => `${code}: ${own(code)}`).join('; ');
}
