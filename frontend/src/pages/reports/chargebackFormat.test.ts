import { describe, expect, it } from 'vitest';
import { baseFormatCount, baseFormatCurrency, baseFormatNumber, formatPercent } from './chargebackFormat';

// Expected values read from the bodies the two chargeback reports shared, on the
// ICU of the test runtime: the French thousands separator is U+202F (narrow
// no-break space) and the French percent sign is preceded by U+00A0 (no-break
// space); the dash is the U+2014 symbol the reports return for a missing value.

describe('baseFormatNumber', () => {
  it('shows an absent value as zero and a non-finite one as empty', () => {
    expect(baseFormatNumber(null, 'fr')).toBe('0');
    expect(baseFormatNumber(undefined, 'fr')).toBe('0');
    expect(baseFormatNumber(NaN, 'fr')).toBe('');
  });

  it('rounds to whole numbers with the locale grouping', () => {
    expect(baseFormatNumber(0, 'fr')).toBe('0');
    expect(baseFormatNumber(1234.6, 'fr')).toBe('1 235');
    expect(baseFormatNumber(0, 'en')).toBe('0');
    expect(baseFormatNumber(1234.6, 'en')).toBe('1,235');
  });
});

describe('baseFormatCurrency', () => {
  it('shows an absent value as zero and a non-finite one as the dash', () => {
    expect(baseFormatCurrency(null, 'fr')).toBe('0');
    expect(baseFormatCurrency(undefined, 'fr')).toBe('0');
    expect(baseFormatCurrency(NaN, 'fr')).toBe('—');
  });

  it('formats without decimals with the locale grouping', () => {
    expect(baseFormatCurrency(0, 'fr')).toBe('0');
    expect(baseFormatCurrency(1234.6, 'fr')).toBe('1 235');
    expect(baseFormatCurrency(0, 'en')).toBe('0');
    expect(baseFormatCurrency(1234.6, 'en')).toBe('1,235');
  });
});

describe('formatPercent', () => {
  it('shows null, undefined and NaN as the dash', () => {
    expect(formatPercent(null, 'fr')).toBe('—');
    expect(formatPercent(undefined, 'fr')).toBe('—');
    expect(formatPercent(NaN, 'fr')).toBe('—');
  });

  it('keeps two decimals of the percent points', () => {
    expect(formatPercent(0, 'fr')).toBe('0,00 %');
    expect(formatPercent(1234.6, 'fr')).toBe('1 234,60 %');
    expect(formatPercent(0, 'en')).toBe('0.00%');
    expect(formatPercent(1234.6, 'en')).toBe('1,234.60%');
  });
});

describe('baseFormatCount', () => {
  it('shows null, undefined and NaN as the dash', () => {
    expect(baseFormatCount(null, 'fr')).toBe('—');
    expect(baseFormatCount(undefined, 'fr')).toBe('—');
    expect(baseFormatCount(NaN, 'fr')).toBe('—');
  });

  it('rounds to whole numbers with the locale grouping', () => {
    expect(baseFormatCount(0, 'fr')).toBe('0');
    expect(baseFormatCount(1234.6, 'fr')).toBe('1 235');
    expect(baseFormatCount(0, 'en')).toBe('0');
    expect(baseFormatCount(1234.6, 'en')).toBe('1,235');
  });
});