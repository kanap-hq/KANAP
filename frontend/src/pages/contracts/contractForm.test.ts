import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount, parseMonths } from './contractForm';

describe('contract form values', () => {
  it('reads an amount with the marks of the language', () => {
    expect(parseAmount('350000', 'en')).toBe(350000);
    expect(parseAmount('350,000.25', 'en')).toBe(350000.25);
    expect(parseAmount('1,000', 'en')).toBe(1000);
    expect(parseAmount('350 000,50', 'fr')).toBe(350000.5);
    expect(parseAmount('1.250.000', 'fr')).toBe(1250000);
    expect(parseAmount('350.000,25', 'de')).toBe(350000.25);
    expect(parseAmount('12.5', 'fr')).toBe(12.5);
  });

  it('refuses what is not an amount, or holds more than two decimals', () => {
    for (const text of ['12.345,678', '12k', 'abc', '-300', '']) expect(parseAmount(text, 'fr')).toBeNull();
    expect(parseAmount('12,500', 'fr')).toBeNull();
  });

  it('reads whole months only', () => {
    expect(parseMonths('12')).toBe(12);
    expect(parseMonths(' 6 ')).toBe(6);
    expect(parseMonths('1.5')).toBeNull();
    expect(parseMonths('-1')).toBeNull();
    // A number past the limit is a number: the API refuses it and says why.
    expect(parseMonths('99999')).toBe(99999);
    expect(parseMonths('999999999')).toBe(999999999);
    expect(parseMonths('9999999999')).toBeNull();
  });

  it('shows whole amounts without decimals and the others with two', () => {
    expect(formatAmount('350000.00', 'en')).toBe('350,000');
    expect(formatAmount(12500.5, 'en')).toBe('12,500.50');
  });
});
