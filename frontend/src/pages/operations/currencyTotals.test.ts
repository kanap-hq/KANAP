import { describe, expect, it } from 'vitest';
import { currencyFooter } from './currencyTotals';

describe('currencyFooter', () => {
  it('sums every amount column per currency of the lines, in the order of the codes, never adding two currencies', () => {
    const rows = [{ id: 'a', s: 100, d: 0 }, { id: 'b', s: 50, d: 5 }, { id: 'c', s: 7, d: 0 }];
    const currencyOf = new Map([['a', 'USD'], ['b', 'EUR'], ['c', 'USD']]);
    expect(currencyFooter(rows, currencyOf, { s: (row) => row.s, d: (row) => row.d })).toEqual([
      { currency: 'EUR', values: { s: 50, d: 5 } },
      { currency: 'USD', values: { s: 107, d: 0 } },
    ]);
    expect(currencyFooter([], currencyOf, { s: () => 1 })).toEqual([]);
  });
});
