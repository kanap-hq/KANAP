import { decimalMark, formatAmount } from '../../i18n/formatters';

/**
 * Amounts on the column operation grids: whole values as the rest of the app
 * shows them, two decimals otherwise, since a copy without a percentage keeps
 * cents. In the application language: its thousands separator and its decimal
 * mark (`12 912 312,78` in French, `243,646.50` in English).
 */
export function formatOperationAmount(value: number | null | undefined, locale: string): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '';
  const cents = Math.round(n * 100);
  if (cents % 100 === 0) return formatAmount(cents / 100, locale);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const mark = decimalMark(locale);
  return `${sign}${formatAmount(Math.floor(abs / 100), locale)}${mark}${String(abs % 100).padStart(2, '0')}`;
}
