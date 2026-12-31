/**
 * Documentation URL mapping
 *
 * Maps application routes to their corresponding documentation pages.
 * Published at: https://doc.kadratis.com/
 */

const DOC_BASE_URL = 'https://doc.kadratis.com';

/** Release notes of each version, on the public repository. */
export const RELEASES_URL = 'https://github.com/kanap-hq/KANAP/releases';

/**
 * Route pattern to documentation slug mapping.
 * Patterns are matched in order - more specific patterns should come first.
 */
const routeToDocSlug: [RegExp, string][] = [
  // Home
  [/^\/$/, 'my-dashboard'],

  // Portfolio Management
  [/^\/portfolio\/tasks\/[^/]+/, 'tasks'],
  [/^\/portfolio\/tasks/, 'tasks'],
  [/^\/portfolio\/requests\/[^/]+/, 'portfolio-requests'],
  [/^\/portfolio\/requests/, 'portfolio-requests'],
  [/^\/portfolio\/projects\/[^/]+/, 'portfolio-projects'],
  [/^\/portfolio\/projects/, 'portfolio-projects'],
  [/^\/portfolio\/contributors\/[^/]+/, 'portfolio-team-members'],
  [/^\/portfolio\/contributors/, 'portfolio-team-members'],
  [/^\/portfolio\/team-members\/[^/]+/, 'portfolio-team-members'],
  [/^\/portfolio\/team-members/, 'portfolio-team-members'],
  [/^\/portfolio\/planning/, 'portfolio-planning'],
  [/^\/portfolio\/reports/, 'portfolio-reporting'],
  [/^\/portfolio\/settings/, 'portfolio-settings'],

  // Knowledge
  [/^\/knowledge\/[^/]+/, 'knowledge'],
  [/^\/knowledge/, 'knowledge'],

  // IT Landscape
  [/^\/it\/applications\/\d+/, 'applications'],
  [/^\/it\/applications/, 'applications'],
  [/^\/it\/interfaces\/\d+/, 'interfaces'],
  [/^\/it\/interfaces/, 'interfaces'],
  [/^\/it\/interface-map/, 'interface-map'],
  [/^\/it\/connections\/\d+/, 'connections'],
  [/^\/it\/connections/, 'connections'],
  [/^\/it\/connection-map/, 'connection-map'],
  [/^\/it\/locations\/\d+/, 'locations'],
  [/^\/it\/locations/, 'locations'],
  [/^\/it\/assets\/[^/]+/, 'assets'],
  [/^\/it\/assets/, 'assets'],
  [/^\/it\/inventory(?:\/|$)/, 'inventory-import'],
  [/^\/it\/technologies\/end-of-support/, 'end-of-support'],
  [/^\/it\/vulnerabilities/, 'vulnerabilities'],
  [/^\/it\/administration-view/, 'administration-view'],
  [/^\/it\/incidents\/[^/]+/, 'incidents'],
  [/^\/it\/incidents/, 'incidents'],
  [/^\/it\/technologies\/[^/]+/, 'technologies'],
  [/^\/it\/technologies/, 'technologies'],
  [/^\/it\/utilities/, 'utilities'],
  // IT settings: the Netbox tab opens the Netbox manual, the lists tab this one.
  [/^\/it\/settings\/netbox(?:\/|$)/, 'netbox'],
  [/^\/it\/settings\/glpi(?:\/|$)/, 'inventory-import'],
  [/^\/it\/settings/, 'it-ops-settings'],
  [/^\/it\/netbox/, 'netbox'],

  // Budget Management
  // The History tab of a line opens the record history manual.
  [/^\/ops\/budget\/[^/]+\/history(?:\/|$)/, 'record-history'],
  [/^\/ops\/budget(?:\/|$)/, 'budget-lines'],
  [/^\/ops\/contracts\/\d+/, 'contracts'],
  [/^\/ops\/contracts/, 'contracts'],
  [/^\/ops\/tasks\/\d+/, 'tasks'],
  [/^\/ops\/tasks/, 'tasks'],
  [/^\/ops\/reports/, 'reports'],
  [/^\/ops\/operations\/currency/, 'currencies'],
  [/^\/ops\/operations\/master-data-freeze/, 'master-data-operations'],
  [/^\/ops\/operations\/metrics-copy/, 'master-data-operations'],
  [/^\/ops\/operations/, 'budget-operations'],
  [/^\/ops$/, 'my-dashboard'],

  // Master Data
  [/^\/master-data\/companies\/\d+/, 'companies'],
  [/^\/master-data\/companies/, 'companies'],
  [/^\/master-data\/departments\/\d+/, 'departments'],
  [/^\/master-data\/departments/, 'departments'],
  [/^\/master-data\/cost-centers/, 'cost-centers'],
  [/^\/master-data\/suppliers\/\d+/, 'suppliers'],
  [/^\/master-data\/suppliers/, 'suppliers'],
  [/^\/master-data\/contacts\/\d+/, 'contacts'],
  [/^\/master-data\/contacts/, 'contacts'],
  [/^\/master-data\/business-processes\/\d+/, 'business-processes'],
  [/^\/master-data\/business-processes/, 'business-processes'],
  [/^\/master-data\/accounts\/\d+/, 'chart-of-accounts'],
  [/^\/master-data\/accounts/, 'chart-of-accounts'],
  [/^\/master-data\/coa/, 'chart-of-accounts'],
  [/^\/master-data\/analytics/, 'analytics'],
  [/^\/master-data\/working-day-calendars/, 'working-day-calendars'],

  // Admin
  [/^\/admin\/data-access/, 'data-access'],
  [/^\/admin\/users/, 'users'],
  [/^\/admin\/roles/, 'roles'],
  [/^\/admin\/audit-logs/, 'audit-log'],
  [/^\/admin\/billing/, 'billing'],
  [/^\/admin\/auth/, 'authentication'],
  [/^\/admin\/branding/, 'branding'],
  [/^\/admin\/sample-data/, 'sample-data'],
  [/^\/admin\/ai-models/, 'ai-models'],
  [/^\/admin\/ai-usage/, 'ai-usage'],
  [/^\/admin\/ai/, 'ai-settings'],
  [/^\/admin\/integrations/, 'integrations'],
  [/^\/admin\/all-settings/, 'all-settings'],
  [/^\/admin\/installation\/email/, 'email'],
  [/^\/admin\/installation\/security/, 'security'],
  [/^\/admin\/installation\/feeds/, 'external-feeds'],
  [/^\/admin\/installation\/scheduled-tasks/, 'scheduled-tasks'],
  [/^\/admin\/installation\/configuration-file/, 'on-premise/configuration-file'],

  // AI Assistant
  [/^\/ai/, 'ai-assistant'],

  // AI Agents (specific sub-pages first, then the per-agent workspace, then the bare overview)
  [/^\/agents\/approvals/, 'agents-approvals'],
  [/^\/agents\/activity/, 'agents-activity'],
  [/^\/agents\/shared-context/, 'agents-shared-context'],
  [/^\/agents\/[^/]+/, 'agents-workspace'],
  [/^\/agents/, 'agents-overview'],

  [/^\/settings\/connected-apps/, 'connected-apps'],
  [/^\/settings/, 'my-account'],
];

/** The first steps guide of each trial step (`onboarding-paths.ts`), by its key. */
const STEP_GUIDES: Record<string, string> = Object.fromEntries(Object.entries({
  'first-steps/budget-example': ['budget_overview', 'budget_line', 'budget_report', 'budget_plaid', 'budget_import'],
  'first-steps/budget-own-data': ['own_company', 'own_budget_lines', 'own_contract', 'own_report'],
  'first-steps/landscape-example': ['map_applications', 'map_application', 'map_assets', 'map_technologies', 'map_import'],
  'first-steps/landscape-own-data': ['own_sites', 'own_applications', 'own_technologies', 'own_assets'],
  'first-steps/portfolio-example': ['portfolio_request', 'portfolio_project', 'portfolio_tasks', 'portfolio_time', 'portfolio_import'],
  'first-steps/portfolio-own-data': ['own_request', 'own_projects', 'own_tasks', 'own_project_budget'],
}).flatMap(([slug, keys]) => keys.map((key) => [key, slug])));

/**
 * The guide of the trial step a screen was opened from (`?step=<key>`, while its hint shows).
 * `own_invite` ends the three own-data paths. The contributor profile is the portfolio guide.
 * The users list ends the IT budget path and the IT landscape map path, and the link names the
 * path (`angle=budget` or `angle=cartography`). Without that name, the users page of the manual applies.
 */
function stepGuideSlug(pathname: string, search?: string): string | null {
  const params = new URLSearchParams(search ?? '');
  const step = params.get('step');
  if (!step) return null;
  if (step === 'own_invite') {
    if (/^\/portfolio\/contributors/.test(pathname)) return 'first-steps/portfolio-own-data';
    if (/^\/admin\/users(?:\/|$)/.test(pathname)) {
      const angle = params.get('angle');
      if (angle === 'budget') return 'first-steps/budget-own-data';
      if (angle === 'cartography') return 'first-steps/landscape-own-data';
    }
    return null;
  }
  return STEP_GUIDES[step] ?? null;
}

/**
 * Get the locale prefix for documentation URLs.
 * English uses root (no prefix), other supported languages get /fr/, /de/, /es/.
 */
function getLocalePrefix(locale?: string): string {
  if (locale && ['fr', 'de', 'es'].includes(locale)) {
    return `/${locale}`;
  }
  return '';
}

/**
 * Slug for a route. A screen opened by a trial step opens that step's guide. IT settings: the
 * Netbox tab (`/it/settings/netbox`, or the former `?tab=netbox` before the page replaces it) opens
 * the Netbox manual, the GLPI tab the one of the inventory import, the lists tab the IT settings manual. The inventory review of the Netbox objects
 * (`?source=netbox`) opens the Netbox manual too.
 */
export function getDocSlug(pathname: string, search?: string): string | null {
  const guide = stepGuideSlug(pathname, search);
  if (guide) return guide;
  if (/^\/it\/settings(?:\/|$)/.test(pathname) && new URLSearchParams(search ?? '').get('tab') === 'netbox') {
    return 'netbox';
  }
  if (pathname === '/it/inventory' && new URLSearchParams(search ?? '').get('source') === 'netbox') return 'netbox';
  for (const [pattern, slug] of routeToDocSlug) {
    if (pattern.test(pathname)) return slug;
  }
  return null;
}

/**
 * Get the documentation URL for a given route path.
 * Returns the specific page URL if a mapping exists, otherwise returns the docs home.
 * When a supported locale is provided, URLs are prefixed with the locale path.
 * `search` is the page query (`location.search`), used when one route has several manuals.
 */
export function getDocUrl(pathname: string, locale?: string, search?: string): string {
  const prefix = getLocalePrefix(locale);
  const slug = getDocSlug(pathname, search);
  if (slug === 'interfaces') {
    const section = pathname.match(/^\/it\/interfaces\/[^/]+\/(flow|data-mapping|mapping|environments)\/?$/)?.[1];
    if (section) return `${DOC_BASE_URL}${prefix}/interfaces/#${section === 'environments' ? 'instances' : section === 'flow' ? 'flow' : 'data-mapping'}`;
  }
  if (slug) return `${DOC_BASE_URL}${prefix}/${slug}/`;
  return `${DOC_BASE_URL}${prefix}/`;
}

/**
 * Get the documentation URL of a page by its slug (for example `on-premise/operations`).
 * When a supported locale is provided, the URL is prefixed with the locale path.
 */
export function getDocPageUrl(slug: string, locale?: string): string {
  return `${DOC_BASE_URL}${getLocalePrefix(locale)}/${slug}/`;
}

/** Home of the user manual, in the user's language. */
export function getDocHomeUrl(locale?: string): string {
  return `${DOC_BASE_URL}${getLocalePrefix(locale)}/`;
}


