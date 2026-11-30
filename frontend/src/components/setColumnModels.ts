/**
 * The filters a list applies when it opens (its address, a saved context), without the models of
 * `setColumns` that are not set models: a column that offered a text filter before it offered its
 * values opens without a filter. The saved filters keep that text model until they are next saved,
 * and the server still reads it (an export, the assistant). Returns `model` itself when nothing goes.
 */
export function withoutTextModelsOn<M extends Record<string, unknown> | null | undefined>(
  model: M,
  setColumns: readonly string[],
): M {
  if (!model || typeof model !== 'object') return model;
  const dropped = setColumns.filter((column) => {
    if (!Object.prototype.hasOwnProperty.call(model, column)) return false;
    const entry = model[column] as { filterType?: unknown } | null | undefined;
    return !entry || typeof entry !== 'object' || entry.filterType !== 'set';
  });
  if (dropped.length === 0) return model;
  const kept: Record<string, unknown> = { ...model };
  for (const column of dropped) delete kept[column];
  return kept as M;
}
