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
 */
export const RIGHT_CLOSED_AUDIT_LABELS: Readonly<Record<string, { resource: string; level: PermissionLevel }>> = Object.freeze({
  portfolio_cost_rates: { resource: 'portfolio_costs', level: 'contributor' },
});

/** The person reading, as the guard leaves them on the request. */
export type ClosedLabelsReader = Pick<TenantRequest, 'isAdmin' | 'permissions'>;

/** The labels this person may not read; every one of them without a reader. */
export function closedAuditLabels(reader: ClosedLabelsReader | null | undefined): string[] {
  return Object.entries(RIGHT_CLOSED_AUDIT_LABELS)
    .filter(([, right]) => !reader || !hasLevel(reader, right.resource, right.level))
    .map(([label]) => label)
    .sort();
}
