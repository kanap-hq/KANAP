import { describe, expect, it } from 'vitest';
import { uniqueSorted } from './uniqueSortedOptions';

// The checkbox filters of a list get their values from the rows on screen: the same company or the
// same group comes back once per row, some names arrive empty, and a plain sort would put every
// name starting with a capital after every name starting with a lower-case one.

describe('uniqueSorted', () => {
  it('returns no option for an empty list', () => {
    expect(uniqueSorted([])).toEqual([]);
  });

  it('drops the values that are absent or empty, and gives each option the name as its label', () => {
    expect(uniqueSorted(['Brique', '', null, 'Fromage', undefined])).toEqual([
      { value: 'Brique', label: 'Brique' },
      { value: 'Fromage', label: 'Fromage' },
    ]);
  });

  it('merges the names that repeat into one option each', () => {
    expect(uniqueSorted(['Brique', 'Fromage', 'Brique', 'Fromage', 'Brique']).map((o) => o.value)).toEqual([
      'Brique',
      'Fromage',
    ]);
  });

  it('sorts on the name, not on its characters, so a lower-case name is not pushed to the end', () => {
    expect(uniqueSorted(['zebra', 'apple', 'Mango']).map((o) => o.value)).toEqual(['apple', 'Mango', 'zebra']);
  });

  it('sorts an accented name on its base letter, not after every plain one', () => {
    expect(uniqueSorted(['zoologie', 'École', 'brin']).map((o) => o.value)).toEqual(['brin', 'École', 'zoologie']);
  });

  it('keeps two spellings of one name as two options, in the order the rows gave them', () => {
    expect(uniqueSorted(['café', 'CAFE']).map((o) => o.value)).toEqual(['café', 'CAFE']);
    expect(uniqueSorted(['CAFE', 'café']).map((o) => o.value)).toEqual(['CAFE', 'café']);
  });
});