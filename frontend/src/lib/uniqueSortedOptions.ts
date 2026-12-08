import type { CheckboxSetFilterOption } from '../components/CheckboxSetFilter';

/**
 * The values a checkbox filter offers, one option per distinct name, sorted by name. The rows of a
 * list repeat a company, a group or an owner once per row, and some of them carry no name.
 *
 * The sort ignores case and accents (`sensitivity: 'base'`): a list is read alphabetically, and a
 * plain comparison would place every capital letter after every lower-case one. Two spellings of
 * one name are equal to that comparison, so they stay two options, in the order the rows gave them.
 */
export function uniqueSorted(values: Array<string | null | undefined>): CheckboxSetFilterOption[] {
  const set = new Set<string>();
  for (const value of values) if (value) set.add(value);
  return [...set]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map((value) => ({ value, label: value }));
}