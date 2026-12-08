/** Reads a database value as a count: a numeric column, a `bigint` cast to text, a setting that may be absent. Anything that is not a finite number gives 0. */
export function toCount(value: unknown): number {
  if (value == null) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}