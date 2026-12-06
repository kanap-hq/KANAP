import type { LineType } from '../constants/lineTypeUsage';
import type { ModuleItemNavParams, ModuleItemNavResult } from './useModuleItemNav';
import { useBudgetItemNav } from './useBudgetItemNav';
import { budgetLineDetailQuery } from './budgetItemDetailQuery';

/** Previous and next lines of the budget list, both natures, by their BL neighbours. */
export function useBudgetLineNav(params: ModuleItemNavParams, nature: LineType): ModuleItemNavResult {
  return useBudgetItemNav(params, {
    nature,
    kind: 'budget',
    endpoint: '/budget-lines/summary/neighbors',
    queryKey: 'budget-lines-summary-neighbors',
    detailQuery: budgetLineDetailQuery,
  });
}
