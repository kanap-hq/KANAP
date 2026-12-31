import { rowsWithKey } from '../list-index';

export type CodeMatch =
  | { kind: 'blank' }
  | { kind: 'exact'; code: string }
  | { kind: 'stripped'; code: string }
  | { kind: 'none' }
  | { kind: 'ambiguous' };

/**
 * Match a code cell to a stored code. Exact text wins. A digits-only cell
 * with no exact match then matches the one stored digits-only code that is
 * the same once leading zeros are stripped. `0` and `000` are the same code.
 * Two stored codes that strip to the same value are ambiguous, not a guess.
 * `stored` is one list for all the cells of a file: its codes are read once (`rowsWithKey`).
 */
export function matchCode(cell: string, stored: readonly string[]): CodeMatch {
  const text = cell.trim();
  if (text === '') return { kind: 'blank' };
  if (rowsWithKey(stored, asWritten, text).length > 0) return { kind: 'exact', code: text };
  if (!/^\d+$/.test(text)) return { kind: 'none' };
  const matches = [...new Set(rowsWithKey(stored, digitsKey, stripZeros(text)))];
  if (matches.length === 1) return { kind: 'stripped', code: matches[0] };
  if (matches.length > 1) return { kind: 'ambiguous' };
  return { kind: 'none' };
}

const asWritten = (code: string): string => code;
/** A digits-only code without its leading zeros; the empty key, which no cell has, for any other. */
const digitsKey = (code: string): string => (/^\d+$/.test(code) ? stripZeros(code) : '');

function stripZeros(digits: string): string {
  const stripped = digits.replace(/^0+/, '');
  return stripped === '' ? '0' : stripped;
}
