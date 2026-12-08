import { describe, expect, it } from 'vitest';
import { HEX_COLOR_RE, normalizeHexColor } from './hexColor';

// A colour reaches the front end from the server or from a typed field: it can be missing, cut short,
// spelled in words or lower case. The theme, the workspace context and the branding page all read the
// same stored value, so what a colour is is written once here.

describe('normalizeHexColor', () => {
  it('reads a stored #RRGGBB colour, its edges cut and its letters in upper case', () => {
    expect(normalizeHexColor(' #aabbcc ')).toBe('#AABBCC');
    expect(normalizeHexColor('#1a6B7A')).toBe('#1A6B7A');
  });

  it('gives null for a value that is not a #RRGGBB colour', () => {
    for (const value of ['#abc', 'red', null, 12, undefined, '', '#1234567', '#12345', { hex: '#aabbcc' }]) {
      expect(normalizeHexColor(value)).toBeNull();
    }
  });
});

describe('HEX_COLOR_RE', () => {
  it('matches a whole #RRGGBB text and nothing else', () => {
    for (const text of ['#aabbcc', '#ABCDEF']) {
      expect(HEX_COLOR_RE.test(text)).toBe(true);
    }
    for (const text of ['#abc', 'red', '', '#1234567', ' #aabbcc ']) {
      expect(HEX_COLOR_RE.test(text)).toBe(false);
    }
  });
});