import React from 'react';
import { Box } from '@mui/material';
import type { AggregateRequest, AggregateResult } from '../reports/reportAggregates';
import { joinNames } from '../working-day-calendars/workingDayCalendarFields';
import { formatOperationAmount } from './operationAmount';

/**
 * Totals of the column operation pages. Their lines carry amounts in their own currency
 * (`local_…`): a total adds the lines of one currency only, and says which.
 */

/** A total of the lines of one currency, in that currency. */
export type CurrencyTotal = { currency: string; value: number };

/** The operation's request with each line's currency as its last key (`linesCurrency` reads it). */
export function withLineCurrency(request: AggregateRequest): AggregateRequest {
  return { ...request, spec: { ...request.spec, groupBy: [...request.spec.groupBy, 'currency'] } };
}

/** Each line's currency, by line id, from an answer to `withLineCurrency`. */
export function linesCurrency(result: AggregateResult | undefined): Map<string, string> {
  return new Map((result?.groups ?? []).map((group) => [String(group.keys[0] ?? ''), String(group.keys[group.keys.length - 1] ?? '')]));
}

/** The sum of `value` per line currency, in the order of the codes; currencies whose lines add up to zero are left out. */
export function totalsByCurrency<R extends { id: string }>(
  rows: readonly R[],
  currencyOf: ReadonlyMap<string, string>,
  value: (row: R) => number,
): CurrencyTotal[] {
  const sums = new Map<string, number>();
  for (const row of rows) {
    const currency = currencyOf.get(row.id) ?? '';
    sums.set(currency, (sums.get(currency) ?? 0) + value(row));
  }
  return Array.from(sums, ([currency, total]) => ({ currency, value: total }))
    .filter((total) => Math.round(total.value * 100) !== 0)
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/**
 * The totals at the foot of an operation's grid: one per currency of the lines, in the order of the
 * codes, with the sum of each amount column. Two currencies are never added together.
 */
export function currencyFooter<R extends { id: string }>(
  rows: readonly R[],
  currencyOf: ReadonlyMap<string, string>,
  columns: Record<string, (row: R) => number>,
): { currency: string; values: Record<string, number> }[] {
  const byCurrency = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const currency = currencyOf.get(row.id) ?? '';
    const values = byCurrency.get(currency) ?? Object.fromEntries(Object.keys(columns).map((key) => [key, 0]));
    for (const [key, value] of Object.entries(columns)) values[key] += value(row);
    byCurrency.set(currency, values);
  }
  return Array.from(byCurrency, ([currency, values]) => ({ currency, values })).sort((a, b) => a.currency.localeCompare(b.currency));
}

/** One total: `1 204,80 EUR`, the code after the amount. */
function totalText({ currency, value }: CurrencyTotal, locale: string): string {
  const amount = formatOperationAmount(value, locale);
  return currency ? `${amount} ${currency}` : amount;
}

/** The totals in a sentence, as a list of the language: `1 204,80 EUR and 9 000 USD`. A total never breaks across two lines. */
export function currencyTotalsSentence(totals: readonly CurrencyTotal[], locale: string): string {
  if (totals.length === 0) return formatOperationAmount(0, locale);
  return joinNames(totals.map((total) => totalText(total, locale).replace(/ /g, '\u00a0')), locale);
}

/** The totals as a number of the panel: one currency under the other. */
export function CurrencyTotals({ totals, locale }: { totals: readonly CurrencyTotal[]; locale: string }) {
  if (totals.length === 0) return <>{formatOperationAmount(0, locale)}</>;
  return (
    <Box component="span" sx={{ display: 'flex', flexDirection: 'column' }}>
      {totals.map((total) => <span key={total.currency}>{totalText(total, locale)}</span>)}
    </Box>
  );
}
