import { projectReader, taskReader, type BudgetReader, type ProjectReader, type ProjectVisibility } from './budget-projects';
import type { EntityManager } from 'typeorm';
import type { SummaryDeps, SummaryReadScopeConfig } from '../spend-summary.builder';
import { loadCostCenterTree } from '../../cost-centers/cost-center-tree.util';
import { BUDGET_NATURES } from '../budget-nature';
import { buildDefaultByYear, STANDARD_DEFAULT } from '../allocation-rule-resolver';
import { formatAllocationMethodLabel } from '../allocation-utils';
import { buildFxTable, FxTable } from './budget-fx-table';
import { EntryCheckSettings, loadEntryCheckSettings } from '../budget-line-entry-check';
import { BUDGET_LINE_CHECKS, type BudgetLineCheck } from '../budget-line-checks';

/**
 * What a budget list statement reads besides the request: small, per-request
 * pre-reads, each loaded only when a field of the request needs it.
 */
export interface BudgetListRuntime {
  scope: SummaryReadScopeConfig;
  tenantId: string;
  currentYear: number;
  fx?: FxTable;
  /**
   * The tenant's analytics dimensions that apply to the scope's lines (a value held on a
   * dimension of the other type reads as no value).
   */
  axes?: { ids: string[]; appliesTo: Array<'opex' | 'capex' | null> };
  /** Every cost centre of the tenant with the builder's code, name, path and budget holder. */
  costCenters?: Array<{ id: string; code: string; name: string; path: string; holder_id: string | null; holder_name: string | null }>;
  /** Per year, the label a version on the default method shows (the year's allocation rule). */
  ruleLabels?: Map<number, string>;
  /**
   * The caller reads the accounts page (`accounts` reader or more, or an administrator): the
   * consolidation fields hold values. Without it they read as null, as for a caller who could
   * not load `/accounts` before the reports moved to the server.
   */
  canReadAccounts: boolean;
  /** False for a caller who does not read the contracts: the contract fields hold no value. */
  canReadContracts: boolean;
  projects?: ProjectVisibility;
  tasks?: ProjectVisibility;
  /** The shown and frozen columns the `quantity_price` check reads (`budget-line-entry-check.ts`). */
  entryCheck?: EntryCheckSettings;
  /** The checks the statement's `to_check` field evaluates (`budget-line-checks.ts`); none without the field. */
  checks?: readonly BudgetLineCheck[];
}

/**
 * What the caller may read besides the list itself, from the request's permissions
 * (`budgetListAccess`). Absent rights grant no additional fields.
 */
export interface BudgetListAccess {
  /** Reader of the accounts page or more: the consolidation fields hold values. */
  accounts: boolean;
  /**
   * Reader of the contracts: the contract of a line, its filter, its sort, its values and its search
   * hold values. `false` withholds them (the row says `contract_hidden`); absent, a read made
   * without the rights of a person keeps them.
   */
  contracts?: boolean;
  projects?: ProjectReader;
  /** Reader of the tasks: the latest task of a line, its filter and its sort hold values. */
  tasks?: ProjectReader;
}

const LEVEL_RANK: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

/** The access of a request, from what `PermissionGuard` set on it. */
export function budgetListAccess(ctx: BudgetReader | null | undefined): BudgetListAccess {
  const projects = projectReader(ctx);
  const tasks = taskReader(ctx);
  const reads = (resource: string) => ctx?.isAdmin === true || (LEVEL_RANK[ctx?.permissions?.[resource] ?? ''] ?? 0) >= LEVEL_RANK.reader;
  return { ...(projects ? { projects } : {}), ...(tasks ? { tasks } : {}), accounts: reads('accounts'), contracts: reads('contracts') };
}

export interface RuntimeNeeds {
  /** Years whose amounts a statement converts. */
  fxYears?: number[];
  axes?: boolean;
  costCenters?: boolean;
  /** Years whose allocation label a statement reads. */
  ruleYears?: number[];
  /**
   * The checks a field of the statement reads through `to_check`: every check, or only those its
   * filter names when that filter is its only use (`checksNamedByFilter`).
   */
  checks?: readonly BudgetLineCheck[];
}

export function mergeNeeds(...all: RuntimeNeeds[]): RuntimeNeeds {
  const fxYears = new Set<number>();
  const ruleYears = new Set<number>();
  let axes = false;
  let costCenters = false;
  const checks = new Set<BudgetLineCheck>();
  let readsChecks = false;
  for (const needs of all) {
    needs.fxYears?.forEach((year) => fxYears.add(year));
    needs.ruleYears?.forEach((year) => ruleYears.add(year));
    axes = axes || !!needs.axes;
    costCenters = costCenters || !!needs.costCenters;
    if (needs.checks) {
      readsChecks = true;
      needs.checks.forEach((check) => checks.add(check));
    }
  }
  return {
    ...(fxYears.size ? { fxYears: Array.from(fxYears) } : {}),
    ...(ruleYears.size ? { ruleYears: Array.from(ruleYears) } : {}),
    axes,
    costCenters,
    ...(readsChecks ? { checks: BUDGET_LINE_CHECKS.filter((check) => checks.has(check)) } : {}),
  };
}

/** The label the allocation calculator resolves for a version on the default method of `year`. */
function ruleLabel(resolution: { kind: string; method: string } | undefined): string {
  const resolved = resolution ?? STANDARD_DEFAULT;
  return formatAllocationMethodLabel(resolved.kind === 'manual_company' ? 'manual_company' : resolved.method);
}

export async function loadBudgetRuntime(
  scope: SummaryReadScopeConfig,
  deps: Pick<SummaryDeps, 'fxRates'>,
  manager: EntityManager,
  tenantId: string,
  currentYear: number,
  needs: RuntimeNeeds,
  access?: BudgetListAccess,
): Promise<BudgetListRuntime> {
  const runtime: BudgetListRuntime = { scope, tenantId, currentYear, canReadAccounts: access?.accounts === true, canReadContracts: access?.contracts !== false };
  if (access?.projects) runtime.projects = await access.projects(manager, tenantId);
  if (access?.tasks) runtime.tasks = await access.tasks(manager, tenantId);
  // The request transaction has one connection: a client runs one statement at a time, so these
  // reads wait for each other instead of making `pg` queue them and warn about it.
  if (needs.fxYears?.length) {
    runtime.fx = await buildFxTable(scope, deps.fxRates, manager, tenantId, needs.fxYears);
  }
  if (needs.axes) {
    const rows: Array<{ id: string; applies_to: 'opex' | 'capex' | null }> = await manager.query(
      `SELECT ax.id, ax.applies_to FROM analytics_axes ax
        WHERE ax.tenant_id = $1 AND (ax.applies_to IS NULL OR ax.applies_to = ANY($2::text[]))`,
      [tenantId, scope.allNatures ? BUDGET_NATURES : [scope.scope]],
    );
    runtime.axes = {
      ids: rows.map((row) => row.id),
      appliesTo: rows.map((row) => row.applies_to ?? null),
    };
  }
  if (needs.costCenters) {
    const nodes = await loadCostCenterTree(manager, tenantId);
    runtime.costCenters = nodes.map((node) => ({
      id: node.id,
      code: node.code,
      name: node.name,
      path: node.path,
      holder_id: node.owner_user_id ?? null,
      holder_name: node.owner_user_id ? node.owner_name || null : null,
    }));
  }
  if (needs.ruleYears?.length) {
    const years = Array.from(new Set(needs.ruleYears));
    const rows: any[] = await manager.query(
      `SELECT r.tenant_id, r.fiscal_year, r.method, r.mode, r.company_ids
       FROM allocation_rules r
       WHERE r.fiscal_year = ANY($2::int[]) AND (r.tenant_id IS NULL OR r.tenant_id = $1)`,
      [tenantId, years],
    );
    const byYear = buildDefaultByYear(rows, tenantId);
    runtime.ruleLabels = new Map(years.map((year) => [year, ruleLabel(byYear.get(year))]));
  }
  if (needs.checks) runtime.checks = needs.checks;
  if (needs.checks?.includes('quantity_price')) runtime.entryCheck = await loadEntryCheckSettings(manager, tenantId);
  return runtime;
}
