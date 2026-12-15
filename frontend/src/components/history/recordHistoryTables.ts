/**
 * The record tables whose page has a history: the budget line's History tab, the account and cost
 * center History buttons, the Knowledge document's History tab, the master data records, the asset
 * and the technology, the application, the supplier and the contact, the site, the connection, the
 * interface and its shared legs, the task's History button, the portfolio project, the portfolio
 * request and the contributor, the person's History tab of the user dialog and the role's History
 * button. Each table is served by `GET /records/:table/:id/history` and declared in
 * `backend/src/audit/record-history.inventory.ts`; the backend inventory spec keeps both lists equal.
 */
export const RECORD_HISTORY_TABLES = [
  'spend_items',
  'accounts',
  'analytics_axes',
  'analytics_categories',
  'applications',
  'assets',
  'business_processes',
  'companies',
  'connections',
  'contacts',
  'contracts',
  'cost_centers',
  'departments',
  'documents',
  'incidents',
  'interface_shared_legs',
  'interfaces',
  'locations',
  'portfolio_projects',
  'portfolio_requests',
  'portfolio_team_member_configs',
  'roles',
  'suppliers',
  'tasks',
  'technologies',
  'users',
  'working_day_profiles',
] as const;

export type RecordHistoryTable = (typeof RECORD_HISTORY_TABLES)[number];
