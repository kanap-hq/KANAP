import { dimensionFieldPredicate, type ListFieldPredicate } from '../../components/finance/amountColumns';

/**
 * Fields the budget list no longer has: the PP&E type, investment type and priority are dimension
 * columns since lot C1; the account check (`account_warning`) and the quantity and price check
 * (`entry_check`) are values of the one "To check" column since D12; the former default dimension
 * has its `analytics_<id>` column like any other since DD. A saved or linked sort or
 * filter on one falls back like one on a hidden column, in the list and on a line's page (its
 * prev/next walks the list); a saved layout drops their columns.
 */
export const RETIRED_LIST_FIELDS: ReadonlySet<string> = new Set([
  'ppe_type', 'investment_type', 'priority', 'account_warning', 'entry_check', 'analytics_category_name', 'analytics_category_id',
]);

/** The contract of a line: neither sorted nor filtered for a person who does not read the contracts. */
const CONTRACT_LIST_FIELDS: ReadonlySet<string> = new Set(['contract_name', 'contract_id', 'latest_contract_name', 'latest_contract_id']);

/**
 * The fields the budget list builds: no retired field, a dimension field only for the given
 * dimensions (the enabled ones), and the contract's for the readers of the contracts.
 */
export function budgetListFieldPredicate(columnDimensionIds: Iterable<string>, canReadContracts: boolean): ListFieldPredicate {
  const isDimensionField = dimensionFieldPredicate(columnDimensionIds);
  return (colId) => !RETIRED_LIST_FIELDS.has(colId) && isDimensionField(colId) && (canReadContracts || !CONTRACT_LIST_FIELDS.has(colId));
}
