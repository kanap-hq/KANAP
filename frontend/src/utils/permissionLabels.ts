import type { TFunction } from 'i18next';

type Translate = TFunction;

// Friendly display names for resources, the English fallback of the roles screen.
export const RESOURCE_LABELS: Record<string, string> = {
  ai_chat: 'AI Chat',
  ai_mcp: 'AI MCP',
  ai_agents: 'AI Agents',
  ai_settings: 'AI Settings',
  budget: 'Budget',
  budget_ops: 'Budget settings and operations',
  contracts: 'Contracts',
  analytics: 'Analytics Dimensions',
  billing: 'Billing',
  portfolio_requests: 'Requests',
  portfolio_projects: 'Projects',
  portfolio_planning: 'Planning',
  portfolio_reports: 'Reports',
  portfolio_settings: 'Settings',
  portfolio_costs: 'Costs',
  applications: 'Applications',
  infrastructure: 'Infrastructure',
  settings: 'IT landscape settings',
  companies: 'Companies',
  departments: 'Departments',
  cost_centers: 'Cost Centers',
  working_day_profiles: 'Working-day calendars',
  suppliers: 'Suppliers',
  contacts: 'Contacts',
  accounts: 'Accounts',
  business_processes: 'Business Processes',
  locations: 'Locations',
  incidents: 'Incidents',
  tasks: 'Tasks',
  knowledge: 'Knowledge',
  reporting: 'Reporting',
  users: 'Users',
  organization: 'Organization',
};

/** The name of a module right as the roles screen shows it (`admin:roles.resources.*`). */
export function moduleRightLabel(t: Translate, resource: string): string {
  return t(`admin:roles.resources.${resource}`, { defaultValue: RESOURCE_LABELS[resource] || resource });
}

/**
 * The levels a right names in its own words, under `admin:roles.levelsByResource.<right>.<level>`:
 * the contributor level of the portfolio costs reads person by person, "Detailed reader". Every
 * other level of every right keeps the common word (`admin:roles.levels.<level>`).
 */
const OWN_LEVEL_WORDS: Readonly<Record<string, readonly string[]>> = {
  portfolio_costs: ['contributor'],
};

/** The key, in the `admin` namespace, of the word of a level of a right. */
export function rightLevelKey(level: string, resource?: string | null): string {
  return resource && OWN_LEVEL_WORDS[resource]?.includes(level)
    ? `roles.levelsByResource.${resource}.${level}`
    : `roles.levels.${level}`;
}

/** The name of a right level as the roles screen shows it, in the words of the right when given. */
export function rightLevelLabel(t: Translate, level: string, resource?: string | null): string {
  return t(`admin:${rightLevelKey(level, resource)}`, { defaultValue: level });
}
