import { budgetColumnName, BudgetColumnsSettings } from '../budget-columns/budget-columns.util';
import { AmountMeasure, MEASURE_FREEZE_COLUMN } from '../spend/amounts-write.util';

/**
 * How a refusal names a budget column. `column` is the name the workspace gave it, else its
 * English product name: the word of the English `message`, kept for API clients. `columnKey` and,
 * when the workspace named the column, `columnName` are what the interface reads to name the column
 * in the person's language (`frontend/src/utils/apiErrorMessage.ts`, `frozenColumnLabel`). Every
 * refusal that names a column goes through it: a frozen one, a copy, an amount over the limit.
 */
export function frozenColumnParams(
  settings: BudgetColumnsSettings,
  measure: AmountMeasure,
): { column: string; columnKey: string; columnName?: string } {
  const given = settings.labels[measure]?.trim();
  return {
    column: budgetColumnName(settings, measure),
    columnKey: MEASURE_FREEZE_COLUMN[measure],
    ...(given ? { columnName: given } : {}),
  };
}
