/**
 * The record tables whose page has a history: the budget line's History tab, the account and cost
 * center History buttons, the Knowledge document's History tab, the master data records, the asset
 * and the technology, the application, the supplier and the contact, the site, the connection and
 * the interface, the task's History button, the portfolio project and the portfolio request, the
 * person's History tab of the user dialog and the role's History button. Each table is served by `GET /records/:table/:id/history` and
 * declared in `backend/src/audit/record-history.inventory.ts`; the backend inventory spec keeps both
 * lists equal.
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
  'interfaces',
  'locations',
  'portfolio_projects',
  'portfolio_requests',
  'roles',
  'suppliers',
  'tasks',
  'technologies',
  'users',
  'working_day_profiles',
] as const;

export type RecordHistoryTable = (typeof RECORD_HISTORY_TABLES)[number];
