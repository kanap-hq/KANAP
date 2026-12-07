/**
 * The context of a task in the tasks list: the type of the record it belongs to, a budget line by
 * its nature. A task names a line of either nature `spend_item`; the server gives the line's nature
 * (`related_object_nature`), and its context column and filter take `opex` and `capex`.
 */
export type TaskContextRow = {
  related_object_type?: string | null;
  related_object_nature?: 'opex' | 'capex' | null;
} | null | undefined;

export function taskContextOf(row: TaskContextRow): string | null | undefined {
  if (!row) return undefined;
  if (row.related_object_type === 'spend_item') return row.related_object_nature ?? 'opex';
  return row.related_object_type ?? null;
}

// The values the context filter took before a line of either nature was `spend_item`: a filter kept
// by a link or a saved list context still selects the nature it meant.
const FORMER_CONTEXT_VALUES: Record<string, string> = { spend_item: 'opex', capex_item: 'capex' };

function contextValue(value: unknown): unknown {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FORMER_CONTEXT_VALUES, value)
    ? FORMER_CONTEXT_VALUES[value]
    : value;
}

/** The filters a list opens with, a context filter of before read as the natures it meant. */
export function withTaskContextValues<M extends Record<string, unknown> | null | undefined>(model: M): M {
  const context = model?.related_object_type as { values?: unknown; filter?: unknown } | undefined;
  if (!model || !context || typeof context !== 'object') return model;
  const next: Record<string, unknown> = { ...context };
  if (Array.isArray(context.values)) next.values = [...new Set(context.values.map(contextValue))];
  if (Object.prototype.hasOwnProperty.call(context, 'filter')) next.filter = contextValue(context.filter);
  const changed = Object.keys(next).some((key) => JSON.stringify(next[key]) !== JSON.stringify((context as Record<string, unknown>)[key]));
  return changed ? ({ ...model, related_object_type: next } as M) : model;
}
