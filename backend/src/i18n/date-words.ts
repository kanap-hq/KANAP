/**
 * French writes the first day of a month as "1er" when the month is in words ("1er sept.",
 * "1er septembre"), as the application does (`frontend/src/lib/dateFormat.ts`). Numeric dates and
 * the other languages keep what Intl writes.
 */
export function dateParts(formatter: Intl.DateTimeFormat, date: Date | number, locale: string): Intl.DateTimeFormatPart[] {
  const parts = formatter.formatToParts(date);
  const monthInWords = parts.some((part) => part.type === 'month' && !/^\d+$/.test(part.value));
  if (!monthInWords || !locale.toLowerCase().startsWith('fr')) return parts;
  return parts.map((part) => (part.type === 'day' && Number(part.value) === 1 ? { ...part, value: '1er' } : part));
}

/** `formatter.format(date)` under the same rule. */
export function formatDateInWords(formatter: Intl.DateTimeFormat, date: Date | number, locale: string): string {
  return dateParts(formatter, date, locale).map((part) => part.value).join('');
}
