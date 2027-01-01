import { dateInputSeparator } from './date-eu';
import { escapeRegExp } from './escapeRegExp';

/**
 * Shared display formatters for dates (Refined Density charter).
 *
 * Every date on screen shows its day, short month and two-digit year, in that order in every
 * language, the current year included: "13 Oct 26", "13 oct. 26", "13. Okt. 26", "1er sept. 26".
 * - A calendar date (`due_date`): `formatShortDate`.
 * - An instant (`created_at`): `formatShortInstantDate`, the reader's local day. Lists show it without
 *   its time.
 * - An instant whose time matters (audit log, History, an incident's page, activity and comments,
 *   technical states): `formatShortDateTime`, "13 oct. 26, 14:32".
 * - An image or a document that leaves the screen: `formatDocumentDate`, with the full year.
 * Numeric dates are reserved for date inputs while they are being edited (dd/mm/yyyy, see DateEUField)
 * and for the two ends of a period under a column header, which is too narrow for more
 * (`formatNumericDate`, "13/10/26").
 */

export type FormatShortDateOptions = {
  /** Returned for null/undefined/empty/unparsable values. Defaults to ''. */
  empty?: string;
};

// One formatter per locale, shared by every call: list cells format a date each, and building a
// formatter is far slower than formatting.
const dayMonthYearFormatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function cachedFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  let formatter = cache.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    cache.set(locale, formatter);
  }
  return formatter;
}

function getDatePart(value: string): string {
  return value.includes('T') ? value.split('T')[0] : value;
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const datePart = getDatePart(value);
  const [yearText, monthText, dayText] = datePart.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (!year || !month || !day) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  // Construct in local time so date-only strings never shift a day across timezones.
  return new Date(year, month - 1, day);
}

/**
 * The parts of a formatted date, with the French ordinal on the first day of a month written in words
 * ("1er sept.", "1er septembre"). Numeric dates and the other languages keep what Intl writes.
 */
function dateParts(formatter: Intl.DateTimeFormat, date: Date | number, locale: string): Intl.DateTimeFormatPart[] {
  const parts = formatter.formatToParts(date);
  const monthInWords = parts.some((part) => part.type === 'month' && !/^\d+$/.test(part.value));
  if (!monthInWords || !locale.toLowerCase().startsWith('fr')) return parts;
  return parts.map((part) => (part.type === 'day' && Number(part.value) === 1 ? { ...part, value: '1er' } : part));
}

/** `formatter.format(date)` under the same rule, for a date written with its own options. */
export function formatDateInWords(formatter: Intl.DateTimeFormat, date: Date | number, locale: string): string {
  return dateParts(formatter, date, locale).map((part) => part.value).join('');
}

/** Day, short month and year, day first: the 'en' locale does not fall back to the US order. */
function dayMonthYear(date: Date, locale: string, yearDigits: 2 | 4): string {
  const parts = dateParts(cachedFormatter(dayMonthYearFormatters, locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }), date, locale);
  const dayIndex = parts.findIndex((part) => part.type === 'day');
  // German writes the day as an ordinal ("19. Okt."): keep the period Intl puts after it.
  const dayPart = dayIndex >= 0
    ? `${parts[dayIndex].value}${parts[dayIndex + 1]?.type === 'literal' && parts[dayIndex + 1].value.startsWith('.') ? '.' : ''}`
    : undefined;
  const monthPart = parts.find((part) => part.type === 'month')?.value;
  const yearPart = parts.find((part) => part.type === 'year')?.value.slice(-yearDigits);

  return [dayPart, monthPart, yearPart].filter(Boolean).join(' ');
}

export function formatShortDate(
  value: string | Date | null | undefined,
  locale = 'en',
  options: FormatShortDateOptions = {},
): string {
  const { empty = '' } = options;
  const date = toDate(value);
  return (date && dayMonthYear(date, locale, 2)) || empty;
}

/** The narrowest day, month and year: "13/10/26", "13.10.26" in German. */
export function formatNumericDate(value: string | Date | null | undefined, locale = 'en'): string {
  const date = toDate(value);
  if (!date) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return [pad(date.getDate()), pad(date.getMonth() + 1), pad(date.getFullYear() % 100)].join(dateInputSeparator(locale));
}

/** The date written on an image or a document that leaves the screen, with its full year: "13 Oct 2026". */
export function formatDocumentDate(date: Date, locale: string): string {
  return dayMonthYear(date, locale, 4);
}

/**
 * The calendar day, in the reader's time zone, of an instant (`created_at`, `updated_at`, `closed_at`,
 * any timestamptz). `formatShortDate` keeps the date part of an ISO string on purpose, which is right
 * for a calendar date and one day off for an instant near midnight UTC: the History tab shows the
 * local time, so the day shown next to it must be the local day too.
 */
export function formatShortInstantDate(
  value: string | Date | null | undefined,
  locale = 'en',
  options: FormatShortDateOptions = {},
): string {
  const { empty = '' } = options;
  if (!value) return empty;
  const instant = value instanceof Date ? value : new Date(value);
  return formatShortDate(instant, locale, options);
}

export function formatShortDateTime(
  value: string | Date | null | undefined,
  locale = 'en',
  options: { empty?: string } = {},
): string {
  const { empty = '' } = options;
  if (!value) return empty;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return empty;

  const datePart = formatShortDate(date, locale);
  const timePart = cachedFormatter(timeFormatters, locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `${datePart}, ${timePart}`;
}

const abbreviatedMonths = new Map<string, RegExp | null>();

/** The months a locale abbreviates with a period ("oct.", "Okt."), as a pattern, or null when none. */
function abbreviatedMonthPattern(locale: string): RegExp | null {
  const language = (locale || 'en').split('-')[0];
  if (abbreviatedMonths.has(language)) return abbreviatedMonths.get(language)!;
  const formatter = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' });
  const months = Array.from({ length: 12 }, (_, month) => formatter
    .formatToParts(new Date(2001, month, 15))
    .find((part) => part.type === 'month')?.value ?? '')
    .filter((month) => month.endsWith('.'));
  const pattern = months.length > 0
    ? new RegExp(`(^|[\\s\\u00a0])(${months.map(escapeRegExp).join('|')})\\.(?=$|[\\s\\u00a0)»”"])`, 'g')
    : null;
  abbreviatedMonths.set(language, pattern);
  return pattern;
}

/**
 * A sentence that ends on an abbreviated month keeps a single period: "la semaine du 19 oct." and not
 * "19 oct..". Applied to every translated text (i18n post-processor).
 */
export function mergeAbbreviationPeriods(text: string, locale: string): string {
  if (!text.includes('..')) return text;
  const pattern = abbreviatedMonthPattern(locale);
  return pattern ? text.replace(pattern, '$1$2') : text;
}

