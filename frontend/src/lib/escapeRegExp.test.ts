import { describe, expect, it } from 'vitest';
import { escapeRegExp } from './escapeRegExp';

// A reference, a column name or a month abbreviation goes into a `RegExp` built from a template.
// Left as it is, `.`, `(` and `+` read as syntax: the pattern matches more than the text (`a.b`
// finds `axb`) or stops compiling (`a[b`). Escaped, it finds the text and nothing else.

const SPECIAL_CHARACTERS = ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\'];

/** Candidate texts over a small alphabet: what an unescaped pattern is free to match by mistake. */
function candidates(): string[] {
  const alphabet = ['a', 'b', 'x', ...SPECIAL_CHARACTERS];
  const two: string[] = [];
  for (const head of alphabet) for (const tail of alphabet) two.push(head + tail);
  return ['', ...alphabet, ...two];
}

describe('escapeRegExp', () => {
  it.each(SPECIAL_CHARACTERS)('escapes %j, set in a text, so its pattern finds that text alone', (character) => {
    const pool = candidates();
    for (const text of [character, `a${character}b`, `x${character}`]) {
      expect(escapeRegExp(text)).not.toBe(text);
      const pattern = new RegExp(escapeRegExp(text));
      for (const candidate of pool) {
        expect(pattern.test(candidate)).toBe(candidate.includes(text));
      }
    }
  });

  it('leaves a text an unescaped pattern would widen to more alone', () => {
    for (const [text, widened] of [['a.b', 'axb'], ['a*b', 'ab'], ['a+b', 'ab'], ['a?b', 'b']] as const) {
      expect(new RegExp(text).test(widened)).toBe(true);
      expect(new RegExp(escapeRegExp(text)).test(widened)).toBe(false);
    }
  });

  it('finds (1+1)? itself and nothing the optional group would give', () => {
    // Unescaped, the group is optional: the pattern also matches the empty string.
    expect(new RegExp('(1+1)?').test('')).toBe(true);
    const pattern = new RegExp(escapeRegExp('(1+1)?'));
    expect(pattern.test('(1+1)?')).toBe(true);
    expect(pattern.test('')).toBe(false);
  });

  it('compiles texts an unescaped pattern refuses', () => {
    for (const text of ['a(b', 'a)b', 'a[b']) {
      expect(() => new RegExp(text)).toThrow();
      expect(new RegExp(escapeRegExp(text)).test(text)).toBe(true);
    }
  });

  it('finds a^b and a$b themselves, which anchors do not', () => {
    for (const text of ['a^b', 'a$b']) {
      expect(new RegExp(text).test(text)).toBe(false);
      expect(new RegExp(escapeRegExp(text)).test(text)).toBe(true);
    }
  });

  it('leaves a text without a special character unchanged', () => {
    for (const text of ['', 'Fromage', 'formaggio-supremo', 'T-4', 'CL-2', 'BL-23', 'café', 'oct', 'a_b']) {
      expect(escapeRegExp(text)).toBe(text);
    }
  });
});