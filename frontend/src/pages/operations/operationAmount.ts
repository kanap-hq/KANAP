import { decimalMark, formatAmount } from '../../i18n/formatters';

/**
 * Amounts on the column operation grids: whole values as the rest of the app
 * shows them (`18 750`), two decimals otherwise (`1 204.80`), since a copy
 * without a percentage keeps cents. With the application language, the cents
 * take its decimal mark (`1 204,80` in French); the thousands stay as the
 * whole values beside them.
 */
export function formatOperationAmount(value: number | null | undefined, locale?: string): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '';
  const cents = Math.round(n * 100);
  if (cents % 100 === 0) return formatAmount(cents / 100);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const mark = locale ? decimalMark(locale) : '.';
  return `${sign}${formatAmount(Math.floor(abs / 100))}${mark}${String(abs % 100).padStart(2, '0')}`;
}
