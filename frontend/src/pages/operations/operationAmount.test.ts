import { describe, expect, it } from 'vitest';
import { formatOperationAmount } from './operationAmount';

const FR = '\u202f';

describe('formatOperationAmount', () => {
  it('shows whole values and cents otherwise, in the language given', () => {
    expect(formatOperationAmount(18750, 'en')).toBe('18,750');
    expect(formatOperationAmount(1204.8, 'en')).toBe('1,204.80');
    expect(formatOperationAmount(1333.33, 'en')).toBe('1,333.33');
    expect(formatOperationAmount(-1204.05, 'en')).toBe('-1,204.05');
    expect(formatOperationAmount(-0.5, 'en')).toBe('-0.50');
    expect(formatOperationAmount(0, 'en')).toBe('0');
    expect(formatOperationAmount(null, 'en')).toBe('0');
  });

  it('writes the thousands and the cents with the marks of the language', () => {
    expect(formatOperationAmount(12912312.78, 'fr')).toBe(`12${FR}912${FR}312,78`);
    expect(formatOperationAmount(243646.5, 'de')).toBe('243.646,50');
    expect(formatOperationAmount(-1204.05, 'es')).toBe('-1.204,05');
    expect(formatOperationAmount(243646.5, 'en')).toBe('243,646.50');
    expect(formatOperationAmount(14542902, 'fr')).toBe(`14${FR}542${FR}902`);
  });
});
