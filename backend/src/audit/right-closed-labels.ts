import type { PermissionLevel } from '../auth/require-level.decorator';
import { hasLevel } from '../common/relations/relations-access';
import type { TenantRequest } from '../common/decorators/tenant.decorator';

/**
 * Audit labels closed by a right: their rows hold data that only the holders of that right may
 * read, whoever reads the log, the record or the page where they would show. A person without the
 * right never receives such a row, nor learns that one exists: Admin › Audit log leaves them out of
 * its list, its filter values, its exports and its detail (`audit-logs.service.ts`), a record's
 * History tab out of its children (`childRights` of the record history inventory, which repeats
 * the right of each label it names) and a settings page out of its history (a `card` with the
 * same right).
 *
 * - `portfolio_cost_rates`: the daily rates of the portfolio costs, payroll data, read from
 *   `portfolio_costs:contributor` (the level the Roles screen names "Detailed reader").
 * - `portfolio_cost_shares` and `portfolio_cost_items`: the shares of a project's or a request's
 *   budget lines and its costs entered by hand, read from `portfolio_costs:reader`.
 * - `portfolio_cost_coverage`: the team members a line covers, persons, read from
 *   `portfolio_costs:contributor` as the persons of the costs are.
 * - `portfolio_project_cost_baselines`: the budget of a project, a photo of its costs (its kind and
 *   its total, never its detail), read from `portfolio_costs:reader`.
 */
export const RIGHT_CLOSED_AUDIT_LABELS: Readonly<Record<string, { resource: string; level: PermissionLevel }>> = Object.freeze({
  interface_connection_links: { resource: 'infrastructure', level: 'reader' },
  portfolio_cost_rates: { resource: 'portfolio_costs', level: 'contributor' },
  portfolio_cost_shares: { resource: 'portfolio_costs', level: 'reader' },
  portfolio_cost_items: { resource: 'portfolio_costs', level: 'reader' },
  portfolio_cost_coverage: { resource: 'portfolio_costs', level: 'contributor' },
  portfolio_project_cost_baselines: { resource: 'portfolio_costs', level: 'reader' },
});

/** The person reading, as the guard leaves them on the request. */
export type ClosedLabelsReader = Pick<TenantRequest, 'isAdmin' | 'permissions'> & { userId?: string };

/** The labels this person may not read; every one of them without a reader. */
export function closedAuditLabels(reader: ClosedLabelsReader | null | undefined): string[] {
  return Object.entries(RIGHT_CLOSED_AUDIT_LABELS)
    .filter(([, right]) => !reader || !hasLevel(reader, right.resource, right.level))
    .map(([label]) => label)
    .sort();
}
