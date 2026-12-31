import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { deriveStatusFromDisabledAt, isActiveAt, StatusState } from '../common/status';
import { assertEffectiveStart } from './dto/effective-start';
import { ItemAnalyticsChange, resolveItemAnalyticsChanges } from './item-analytics.util';
import { proposeLinkedFields, type LinkedFillOptions } from './item-linked-fill';
import {
  assertLineContractReadable,
  DATA_ACCESS_LEAVES_ACCESS_MESSAGE,
  DATA_ACCESS_PLACEMENT_MESSAGE,
  DATA_ACCESS_READ_ONLY_LINE_MESSAGE,
  DataAccessLimitedException,
  isLimitedTransaction,
} from '../data-access/line-write-checks';

/**
 * The one gate of every OPEX and CAPEX line write (API create and update, the
 * AI mutations and the budget file, all through the item services).
 *
 * Item bodies reach the services without the full zod schema, and foreign key checks bypass
 * row level security: without this gate any column could be sent and another
 * tenant's supplier, category or user could be attached to a line. So:
 * - only the writable fields of the nature are kept, anything else is dropped;
 *   each is returned under its column (a CAPEX `description` is `product_name`);
 * - every id supplied is resolved in the current tenant with an explicit
 *   `tenant_id` predicate (unknown or other tenant: "<Field> not found.");
 * - a new cost center is read `FOR SHARE` (a concurrent conversion into a
 *   group waits, or makes this read see the group) and must be an enabled
 *   cost center; keeping the stored one is always allowed;
 * - a line with a cost center and no paying company takes the cost center's;
 * - the resulting account must belong to the resulting company's chart,
 *   checked on create and when the company or the account changes (an older
 *   mismatched line still takes unrelated edits);
 * - an account for the other type of line only (`accounts.nature`) is refused,
 *   checked on create and when the account changes (a line that already has
 *   one keeps it and takes other edits);
 * - analytics values (`analytics_values`) are resolved into link
 *   changes, which the caller writes after the line (`item-analytics.util.ts`);
 * - for a person whose data access is limited (`assertLineDataAccess`): the
 *   line modifiable, a new place allowed, the line still modifiable after the
 *   write, a new contract readable; a clear 403 (or the 404 of a missing
 *   contract) before the database refuses.
 * - a line needs a paying company: a create without one is refused, and an update may never clear
 *   the company a line holds. A line stored without one (created at its title by earlier versions
 *   of the screen) keeps taking edits that leave it empty.
 * - a line needs a title and a currency: a create without one, or an update that empties one, is
 *   refused (`assertRequiredText`); an update that omits them keeps the stored ones.
 * - a new line needs an account (`ACCOUNT_REQUIRED`), whatever the door. Updates are not checked: a
 *   line stored without one (created before this rule) keeps taking edits.
 * - last, the linked fields the write leaves empty are filled from the values it sets
 *   (`item-linked-fill.ts`), into `values.run_build` and `analytics`, so the line's audit row shows
 *   them like any other change; `linked` says how (a change of type fills nothing, a batch passes
 *   the catalog it read once).
 */

export type ItemWriteScope = 'opex' | 'capex';

export const RUN_BUILD_VALUES = ['run', 'build'] as const;
export type RunBuild = (typeof RUN_BUILD_VALUES)[number];

/** The fields a body of each nature writes, by their API names. */
const WRITABLE_COLUMNS: Record<ItemWriteScope, readonly string[]> = {
  opex: [
    'product_name', 'description', 'supplier_id', 'paying_company_id', 'account_id', 'currency', 'effective_start',
    'owner_it_id', 'owner_business_id', 'project_id', 'contract_id', 'cost_center_id', 'run_build', 'notes',
  ],
  // The PP&E type, investment type and priority of a CAPEX line are dimension values since lot C1
  // (`analytics_values`): a body that still names them is not written.
  capex: [
    'description', 'supplier_id', 'paying_company_id', 'account_id', 'currency',
    'effective_start', 'owner_it_id', 'owner_business_id', 'project_id', 'cost_center_id', 'run_build', 'notes',
  ],
};

/**
 * The column of `spend_items` an API field writes, when it is not the field's own name: a CAPEX
 * line's title, `description` in the CAPEX API, is the line's `product_name` (lot Z1, G.1); a
 * CAPEX line has no OPEX description there.
 */
const FIELD_COLUMNS: Record<ItemWriteScope, Readonly<Record<string, string>>> = {
  opex: {},
  capex: { description: 'product_name' },
};

/**
 * How a body names its fields: `api`, the names of the nature's shape (the CAPEX shape's
 * `description` is the title); `columns`, the columns of `spend_items` (`product_name` the title,
 * `description` the description), what the budget file writes since lot C1b: those of an OPEX
 * line. CAPEX keeps the contract column read-only.
 */
export type ItemWriteFields = 'api' | 'columns';

const COLUMN_WRITABLE: Record<ItemWriteScope, readonly string[]> = {
  opex: WRITABLE_COLUMNS.opex,
  capex: WRITABLE_COLUMNS.opex.filter((column) => column !== 'contract_id'),
};

/** The fields a line update writes as given (after the id checks below), by their API names. */
export function itemWritableColumns(scope: ItemWriteScope, fields: ItemWriteFields = 'api'): readonly string[] {
  return fields === 'columns' ? COLUMN_WRITABLE[scope] : WRITABLE_COLUMNS[scope];
}

/** The column of `spend_items` that a field of the nature writes. */
export function itemFieldColumn(scope: ItemWriteScope, field: string, fields: ItemWriteFields = 'api'): string {
  return fields === 'columns' ? field : FIELD_COLUMNS[scope][field] ?? field;
}

/** Lifecycle inputs, resolved by the caller (`resolveLifecycleState`), never written as given. */
const LIFECYCLE_INPUTS = ['status', 'disabled_at', 'effective_end'] as const;

/** Id columns resolved here, with the table they name. `cost_center_id` has its own path. */
const REFERENCES: Record<string, { table: string; label: string }> = {
  paying_company_id: { table: 'companies', label: 'Paying company' },
  account_id: { table: 'accounts', label: 'Account' },
  supplier_id: { table: 'suppliers', label: 'Supplier' },
  owner_it_id: { table: 'users', label: 'IT owner' },
  owner_business_id: { table: 'users', label: 'Business owner' },
  project_id: { table: 'portfolio_projects', label: 'Project' },
  contract_id: { table: 'contracts', label: 'Contract' },
};

const COST_CENTER_LABEL = 'Cost center';

export interface ItemWrite {
  /** The columns to set, only those the body supplied (plus a filled paying company). */
  values: Record<string, unknown>;
  lifecycle: { status?: unknown; disabled_at?: any; effective_end?: unknown };
  /** Analytics values to set or clear per dimension, written after the line is saved (`writeItemAnalyticsValues`). */
  analytics: ItemAnalyticsChange[];
}

type ExistingItem = { tenant_id?: string | null } & Record<string, any>;

type CostCenterRow = { id: string; kind: string; company_id: string | null; disabled_at: Date | string | null };

async function currentTenantId(manager: EntityManager): Promise<string> {
  const [row] = await manager.query(`SELECT current_setting('app.current_tenant', true) AS tenant_id`);
  const tenantId = row?.tenant_id as string | null | undefined;
  if (!tenantId) throw new BadRequestException('Tenant context is required');
  return tenantId;
}

/** An id cell: null for null or blank, the uuid otherwise; anything else names nothing. */
function idValue(value: unknown, label: string): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !isUuid(value)) throw new BadRequestException(`${label} not found.`);
  return value.toLowerCase();
}

export function parseRunBuild(value: unknown): RunBuild | null | undefined {
  if (value == null) return null;
  const text = String(value).trim().toLowerCase();
  if (text === '') return null;
  return (RUN_BUILD_VALUES as readonly string[]).includes(text) ? (text as RunBuild) : undefined;
}

/** The refusal of a new line without an account. */
export const ACCOUNT_REQUIRED = 'Account is required.';

/** A text column a line may not lose (NOT NULL): the 400 names the field. The value is written as given. */
function assertRequiredText(value: unknown, field: string, label: string): void {
  if (String(value ?? '').trim() === '') throw new BadRequestException({ message: `${label} is required.`, field });
}

/** The refusal of an account outside the chart of accounts of the line's paying company. */
export const ACCOUNT_CHART_REFUSAL = 'Selected account does not belong to the paying company\'s Chart of Accounts';

/** The refusal of an account kept for the other type of line. */
export function accountNatureRefusal(scope: ItemWriteScope): string {
  return scope === 'opex'
    ? 'This account is for CAPEX lines only. Choose an account for OPEX lines.'
    : 'This account is for OPEX lines only. Choose an account for CAPEX lines.';
}

/** The node of a cost center id in this tenant, locked against a concurrent change of its kind. */
async function readCostCenter(manager: EntityManager, tenantId: string, id: string): Promise<CostCenterRow | null> {
  const [row] = await manager.query(
    `SELECT id, kind, company_id, disabled_at FROM cost_centers WHERE tenant_id = $1 AND id = $2 FOR SHARE`,
    [tenantId, id],
  );
  return (row as CostCenterRow | undefined) ?? null;
}

/**
 * Data-scoped access (spec §2.3, §4.1, §6.7, §6.8), in a limited transaction only (an unscoped
 * person costs no query), with the SQL functions of the database, in one statement:
 * - an update needs the line modifiable (`data_access_line_editable` on the stored values: an edit
 *   node on its paying company or on its cost center, whatever the company that pays, or a person
 *   responsible for it; the update path already locked it, which refuses a read-only line the same
 *   way);
 * - a create, or a change of company or cost center, needs the new place allowed
 *   (`data_access_placable_line`, narrower than modifying: a cost center of the access takes only
 *   its own company); a participation never places (the placement trigger);
 * - the line must stay modifiable after the write: an owner who hands the line over without an edit
 *   node on its company or its cost center would make the row fail the policy (42501, spec §6.8);
 * - a contract named anew must be readable (`data_access_contract_visible`), with the answer of a
 *   missing contract (spec §5.4).
 */
async function assertLineDataAccess(
  manager: EntityManager,
  existing: ExistingItem | null,
  next: { companyId: string | null; costCenterId: string | null; ownerItId: string | null; ownerBusinessId: string | null; contractId?: string | null },
): Promise<void> {
  if (!(await isLimitedTransaction(manager))) return;
  const stored = (column: string) => ((existing?.[column] as string | null | undefined) ?? null);
  const moved = !existing || next.companyId !== stored('paying_company_id') || next.costCenterId !== stored('cost_center_id');
  const [row] = await manager.query(
    `SELECT data_access_line_editable($1::uuid, $2::uuid, $3::uuid, $4::uuid) AS editable_before,
            data_access_placable_line($5::uuid, $6::uuid) AS placable,
            data_access_line_editable($5::uuid, $6::uuid, $7::uuid, $8::uuid) AS editable_after`,
    [
      stored('paying_company_id'), stored('cost_center_id'), stored('owner_it_id'), stored('owner_business_id'),
      next.companyId, next.costCenterId, next.ownerItId, next.ownerBusinessId,
    ],
  );
  if (existing && row?.editable_before !== true) throw new DataAccessLimitedException(DATA_ACCESS_READ_ONLY_LINE_MESSAGE);
  if (moved && row?.placable !== true) throw new DataAccessLimitedException(DATA_ACCESS_PLACEMENT_MESSAGE);
  if (existing && row?.editable_after !== true) throw new DataAccessLimitedException(DATA_ACCESS_LEAVES_ACCESS_MESSAGE);
  if (next.contractId && next.contractId !== stored('contract_id')) await assertLineContractReadable(manager, next.contractId);
}

/**
 * The columns a create (`existing` null) or an update of one line writes,
 * checked as described above. Throws a 400 on the first problem.
 */
export async function resolveItemWrite(
  manager: EntityManager,
  scope: ItemWriteScope,
  body: unknown,
  existing: ExistingItem | null,
  fields: ItemWriteFields = 'api',
  linked: LinkedFillOptions = {},
): Promise<ItemWrite> {
  const tenantId = await currentTenantId(manager);
  // The line was read under RLS; a mismatch would mean a caller passed a row of another tenant.
  if (existing && existing.tenant_id && existing.tenant_id !== tenantId) throw new BadRequestException('Item not found.');
  const input: Record<string, unknown> = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const supplied = (key: string) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

  // Keyed by column (`itemFieldColumn`): a CAPEX title of the API lands in `product_name`.
  const values: Record<string, unknown> = {};
  for (const field of itemWritableColumns(scope, fields)) {
    if (supplied(field)) values[itemFieldColumn(scope, field, fields)] = input[field];
  }
  // CAPEX legacy alias of the paying company (the CAPEX API's names only).
  if (fields === 'api' && scope === 'capex' && input.company_id != null && input.paying_company_id == null) {
    values.paying_company_id = input.company_id;
  }
  // Required on a create; an update that omits the date keeps the stored one, one that names it
  // gives a real date (an empty one used to reach PostgreSQL and answer 500). Checked before the
  // company lookup so a missing date is a 400 on every path (API, budget lines, file, AI).
  if (!existing || 'effective_start' in values) assertEffectiveStart(values.effective_start);
  // The title and the currency follow the same rule (the CAPEX title is already in `product_name`).
  if (!existing || 'product_name' in values) assertRequiredText(values.product_name, 'product_name', 'Title');
  if (!existing || 'currency' in values) assertRequiredText(values.currency, 'currency', 'Currency');
  const lifecycle: ItemWrite['lifecycle'] = {};
  for (const key of LIFECYCLE_INPUTS) {
    if (supplied(key)) (lifecycle as any)[key] = input[key];
  }

  for (const [column, ref] of Object.entries(REFERENCES)) {
    if (column in values) values[column] = idValue(values[column], ref.label);
  }
  if ('cost_center_id' in values) values.cost_center_id = idValue(values.cost_center_id, COST_CENTER_LABEL);
  if ('run_build' in values) {
    const runBuild = parseRunBuild(values.run_build);
    if (runBuild === undefined) throw new BadRequestException('Run or build must be run, build or empty.');
    values.run_build = runBuild;
  }

  const next = (column: string): string | null => (column in values ? (values[column] as string | null) : ((existing?.[column] as string | null | undefined) ?? null));

  const costCenterId = next('cost_center_id');
  const isNewAssignment = !!costCenterId && costCenterId !== ((existing?.cost_center_id as string | null | undefined) ?? null);
  // The node is read only to assign it or to fill the company from it.
  if (costCenterId && (isNewAssignment || !next('paying_company_id'))) {
    const node = await readCostCenter(manager, tenantId, costCenterId);
    if (isNewAssignment) {
      if (!node) throw new BadRequestException(`${COST_CENTER_LABEL} not found.`);
      if (node.kind !== 'cost_center') throw new BadRequestException('Choose a cost center, not a group.');
      if (!isActiveAt(node.disabled_at)) throw new BadRequestException('This cost center is disabled.');
    }
    if (!next('paying_company_id') && node?.company_id) values.paying_company_id = node.company_id;
  }
  const companyId = next('paying_company_id');
  // An update may leave a line stored without a company as it is, never clear the company a line
  // holds; a create needs one.
  const storedCompanyId = (existing?.paying_company_id as string | null | undefined) ?? null;
  if (!companyId && (!existing || !!storedCompanyId)) throw new BadRequestException('Paying company is required.');
  if ('contract_id' in values) values.contract_id = idValue(values.contract_id, REFERENCES.contract_id.label);
  await assertLineDataAccess(manager, existing, {
    companyId,
    costCenterId,
    ownerItId: next('owner_it_id'),
    ownerBusinessId: next('owner_business_id'),
    contractId: 'contract_id' in values ? (values.contract_id as string | null) : undefined,
  });
  const accountId = next('account_id');
  const storedOf = (column: string) => ((existing?.[column] as string | null | undefined) ?? null);
  const checkChart = !!accountId && (!existing || companyId !== storedOf('paying_company_id') || accountId !== storedOf('account_id'));
  const checkNature = !!accountId && (!existing || accountId !== storedOf('account_id'));

  // Every supplied id, plus the resulting company and account for the chart check, in one query.
  const idsByTable = new Map<string, Set<string>>();
  const want = (table: string, id: string | null) => {
    if (!id) return;
    const ids = idsByTable.get(table) ?? new Set<string>();
    ids.add(id);
    idsByTable.set(table, ids);
  };
  for (const [column, ref] of Object.entries(REFERENCES)) {
    if (column in values) want(ref.table, values[column] as string | null);
  }
  if (checkChart) {
    want('companies', companyId);
    want('accounts', accountId);
  }
  if (checkNature) want('accounts', accountId);

  const found = new Map<string, { coa_id: string | null; nature: string | null }>();
  if (idsByTable.size > 0) {
    const params: unknown[] = [tenantId];
    const selects = Array.from(idsByTable.entries()).map(([table, ids]) => {
      params.push(Array.from(ids));
      const coa = table === 'companies' || table === 'accounts' ? 'coa_id::text' : 'NULL::text';
      const nature = table === 'accounts' ? 'nature' : 'NULL::text';
      // Table names come from REFERENCES only.
      return `SELECT '${table}' AS tbl, id::text AS id, ${coa} AS coa_id, ${nature} AS nature FROM ${table} WHERE tenant_id = $1 AND id = ANY($${params.length}::uuid[])`;
    });
    const rows: Array<{ tbl: string; id: string; coa_id: string | null; nature: string | null }> = await manager.query(selects.join(' UNION ALL '), params);
    for (const row of rows) found.set(`${row.tbl}:${row.id}`, { coa_id: row.coa_id, nature: row.nature });
  }
  for (const [column, ref] of Object.entries(REFERENCES)) {
    const id = column in values ? (values[column] as string | null) : null;
    if (id && !found.has(`${ref.table}:${id}`)) throw new BadRequestException(`${ref.label} not found.`);
  }
  // A new line has an account, whatever the door (API, Kad, the budget file, a dated change
  // of type); an update leaves a line stored without one as it is. Checked after the data-access
  // placement and the ids, so a limited person out of place, or an id naming nothing, is told first.
  if (!existing && !accountId) throw new BadRequestException(ACCOUNT_REQUIRED);

  if (checkChart) {
    const account = found.get(`accounts:${accountId}`);
    const company = found.get(`companies:${companyId}`);
    if (account?.coa_id && company?.coa_id && account.coa_id !== company.coa_id) {
      throw new BadRequestException(ACCOUNT_CHART_REFUSAL);
    }
  }
  if (checkNature) {
    const nature = found.get(`accounts:${accountId}`)?.nature ?? null;
    if (nature && nature !== scope) throw new BadRequestException(accountNatureRefusal(scope));
  }

  // The linked fields the write fills are proposed before the dimensions' checks, which then take
  // them as values written by hand (required dimensions, values locked); in the write's transaction,
  // on the values it writes and, for an update, the line's values read under its lock.
  const analytics = await resolveItemAnalyticsChanges(
    manager, scope, tenantId, input, (existing?.id as string | undefined) ?? null,
    (written) => proposeLinkedFields(manager, scope, tenantId, existing, values, written, linked),
  );

  return { values, lifecycle, analytics };
}

/* ---- CSV helpers (master-data files and the budget file) ---- */

/**
 * The status and end of validity an item CSV row writes (`status` null when
 * the cell is blank); a blank date cell is left out. A new line is enabled
 * unless the row says disabled. On an update a blank cell keeps the stored
 * value: both blank keep both; enabled with a blank date clears the date.
 * Disabled with a blank date keeps a date already passed, otherwise the end
 * of validity is now, on a new line too. A date given always wins
 * (`resolveLifecycleState`).
 */
export function csvItemLifecycle<D>(
  status: StatusState | null,
  disabledAt: D | null,
  isUpdate: boolean,
): { status?: StatusState; disabled_at?: D } {
  const date = disabledAt != null ? { disabled_at: disabledAt } : {};
  if (!isUpdate) return { status: status ?? StatusState.ENABLED, ...date };
  return { ...(status ? { status } : {}), ...date };
}

/**
 * The row error of an item CSV row whose status cell contradicts its end of
 * validity, or null. The exports write the status read from the date, so a
 * fresh export never contradicts itself. A disabled line dated today is not a
 * contradiction: the CAPEX export writes the day only, read back at noon.
 */
export function csvLifecycleConflict(status: StatusState | null, disabledAt: Date | string | null, now = new Date()): string | null {
  if (!status || disabledAt == null) return null;
  if (deriveStatusFromDisabledAt(disabledAt, now) === status) return null;
  const day = (date: Date) => date.toISOString().slice(0, 10);
  if (status === StatusState.DISABLED && day(new Date(disabledAt)) === day(now)) return null;
  return status === StatusState.ENABLED
    // An older export may carry a status written before the date passed: say how to get a fresh one.
    // The status as the screen names it; the values to write as the file takes them (`-` clears the date).
    ? 'The status is "Enabled", but the end of validity has passed. Write "-" in the end of validity, or "disabled" in the status. If the file comes from an older export, export the data again.'
    : 'The status is "Disabled", but the end of validity is still to come. Write "enabled" in the status, or a date that has passed in the end of validity.';
}

/**
 * Locks every cost center a file newly assigns, once and in id order, before
 * the write loop: the per-row `FOR SHARE` of the gate then never waits on a
 * node in file order, so an import cannot deadlock with a tree write that
 * locks nodes in id order.
 */
export async function lockCsvCostCenters(manager: EntityManager, tenantId: string, ids: Array<string | null | undefined>): Promise<void> {
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return;
  await manager.query(
    `SELECT id FROM cost_centers WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR SHARE`,
    [tenantId, wanted],
  );
}
