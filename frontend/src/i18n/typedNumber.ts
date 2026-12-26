import { decimalMark, groupMark } from './formatters';

export type TypedNumber =
  /** Nothing, or only a minus: no value yet. */
  | { kind: 'empty' }
  /** `value` is a decimal string: a point as the mark, no group, the zeros as typed ("400.10", "1."). */
  | { kind: 'number'; value: string; /** Written with a mark other than the field's decimal one. */ foreign: boolean }
  /** Not a number: never guessed, never cut to the part that reads. */
  | { kind: 'unreadable' };

type Marks = { decimal: '.' | ','; group: '.' | ',' | null };

/** The marks of a language: `1,250.50` in English, `1.250,50` in German and Spanish, `1 250,50` in French. */
export function marksOf(locale: string): Marks {
  return { decimal: decimalMark(locale), group: groupMark(locale) };
}

// Spaces of any width and the Swiss apostrophe only ever group digits.
const NEUTRAL_GROUPS = /[\s\u00a0\u202f\u2009'\u2019]/g;
// What an amount copied from a document carries around it: a currency sign, its code, a percent sign.
const AROUND = /^(?:\p{Sc}|[A-Z]{3})?(-?)(?:\p{Sc}|[A-Z]{3})?([\d.,]*)(?:\p{Sc}|[A-Z]{3}|%)?$/u;
const GROUPED = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/;

/**
 * A number as a person types or pastes it, read with the marks of their language.
 *
 * With both marks, the last one is the decimal mark. A mark written twice groups thousands. A mark
 * written once is the decimal one, except `12,500` in English or `12.500` in German: the language
 * groups with it and three digits follow. The numeric keypad gives a point in every language, so
 * `12.5` stays a decimal everywhere; where the point does not group (French), `12.500` is twelve
 * thousand five hundred only for a value that holds fewer than three decimals.
 */
export function readTypedNumber(text: string, marks: Marks, decimals = 2): TypedNumber {
  const parts = AROUND.exec(text.replace(NEUTRAL_GROUPS, ''));
  if (!parts) return { kind: 'unreadable' };
  const [, sign, digits] = parts;
  if (digits === '') return { kind: 'empty' };
  const points = digits.split('.').length - 1;
  const commas = digits.split(',').length - 1;
  const number = (whole: string, fraction: string | null, foreign: boolean): TypedNumber => ({
    kind: 'number',
    value: `${sign}${whole || '0'}${fraction == null ? '' : `.${fraction}`}`,
    foreign,
  });

  if (points === 0 && commas === 0) return number(digits, null, false);
  if (points > 0 && commas > 0) {
    const at = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
    const whole = digits.slice(0, at);
    // The decimal mark comes once, after the groups.
    if (whole.includes(digits[at]) || !GROUPED.test(whole)) return { kind: 'unreadable' };
    return number(whole.replace(/[.,]/g, ''), digits.slice(at + 1), true);
  }
  if (points + commas > 1) {
    return GROUPED.test(digits) ? number(digits.replace(/[.,]/g, ''), null, true) : { kind: 'unreadable' };
  }
  const mark = points ? '.' : ',';
  const foreign = mark !== marks.decimal;
  if (foreign && GROUPED.test(digits) && (mark === marks.group || decimals < 3)) {
    return number(digits.replace(mark, ''), null, true);
  }
  const [whole, fraction] = digits.split(mark);
  return number(whole, fraction, foreign);
}
