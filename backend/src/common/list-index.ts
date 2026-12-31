type Index = { rows: Map<string, unknown[]>; read: number };

const INDEXES = new WeakMap<object, Map<unknown, Index>>();

/**
 * The rows of `list` whose key is `key`, in the order of the list. The keys of a list are read once
 * and kept as long as the list, so that an import looks each row of its file up in one step instead
 * of reading the list again. `keyOf` is a function of a module, never one made at each call; the list
 * is not changed while it is looked up, except for rows added at its end.
 */
export function rowsWithKey<T>(list: readonly T[], keyOf: (row: T) => string, key: string): readonly T[] {
  let indexes = INDEXES.get(list);
  if (!indexes) INDEXES.set(list, indexes = new Map());
  let index = indexes.get(keyOf);
  if (!index) indexes.set(keyOf, index = { rows: new Map(), read: 0 });
  for (; index.read < list.length; index.read += 1) {
    const row = list[index.read];
    const of = keyOf(row);
    const same = index.rows.get(of);
    if (same) same.push(row);
    else index.rows.set(of, [row]);
  }
  return (index.rows.get(key) ?? []) as T[];
}
