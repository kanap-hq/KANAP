/** Renders a stored date as ISO text, or `null` when there is none and when the value is not a date. */
export function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}