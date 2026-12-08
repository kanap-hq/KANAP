import { describe, expect, it } from 'vitest';
import { snakeToCamel } from './snakeToCamel';

// The choice lists store their codes in snake_case and key their translations in camelCase
// (`enums.environment.in_progress` reads `enums.environment.inProgress`). A code that already
// reads that way, or one whose letter after the underscore is a capital, keeps its text.

describe('snakeToCamel', () => {
  it('keys a code as the translations do', () => {
    expect(snakeToCamel('in_progress')).toBe('inProgress');
    expect(snakeToCamel('a_b_c')).toBe('aBC');
  });

  it('leaves a code with nothing to convert as it is', () => {
    expect(snakeToCamel('qa')).toBe('qa');
    expect(snakeToCamel('Dev_Test')).toBe('Dev_Test');
  });
});