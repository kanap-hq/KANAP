import { describe, expect, it } from 'vitest';
import { formatDateInWords, formatShortDate, formatShortDateTime } from './dateFormat';

describe('formatShortDate', () => {
  const thisYear = new Date().getFullYear();

  it('omits the current year and shows another one by default', () => {
    expect(formatShortDate(`${thisYear}-03-15`, 'en')).toBe('15 Mar');
    expect(formatShortDate('2001-11-30', 'en')).toBe('30 Nov 2001');
  });

  it('always shows the year when asked', () => {
    expect(formatShortDate(`${thisYear}-03-15`, 'en', { year: 'always' })).toBe(`15 Mar ${thisYear}`);
  });

  it('never shows the year when the screen already does', () => {
    expect(formatShortDate('2001-04-06', 'en', { year: 'never' })).toBe('6 Apr');
    expect(formatShortDate('2001-12-25', 'de', { year: 'never' })).toMatch(/^25\.? Dez/);
  });

  it('gives the empty text for a missing or unreadable date', () => {
    expect(formatShortDate(null, 'en', { empty: 'Not set' })).toBe('Not set');
    expect(formatShortDate('not a date', 'en', { year: 'never', empty: 'not a date' })).toBe('not a date');
  });

  it('writes the short date of each language', () => {
    expect(formatShortDate('2001-10-19', 'en')).toBe('19 Oct 2001');
    expect(formatShortDate('2001-10-19', 'fr')).toBe('19 oct. 2001');
    expect(formatShortDate('2001-10-19', 'de')).toBe('19. Okt. 2001');
    expect(formatShortDate('2001-10-19', 'es')).toBe('19 oct 2001');
  });
});

describe('the first day of a month in French', () => {
  const thisYear = new Date().getFullYear();
  const long = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric' });

  it('is an ordinal when the month is in words', () => {
    expect(formatShortDate(`${thisYear}-09-01`, 'fr')).toBe('1er sept.');
    expect(formatShortDate('2001-09-01', 'fr')).toBe('1er sept. 2001');
    expect(formatShortDateTime(new Date(2001, 8, 1, 10, 5), 'fr')).toBe('1er sept. 2001, 10:05');
    expect(formatDateInWords(long, new Date(2001, 8, 1), 'fr')).toBe('1er septembre 2001');
    expect(formatDateInWords(new Intl.DateTimeFormat('fr', { day: '2-digit', month: 'short' }), new Date(2001, 8, 1), 'fr-FR')).toBe('1er sept.');
  });

  it('leaves the other days, the numeric dates and the other languages as they are', () => {
    expect(formatShortDate('2001-09-02', 'fr')).toBe('2 sept. 2001');
    expect(formatDateInWords(long, new Date(2001, 8, 21), 'fr')).toBe('21 septembre 2001');
    expect(formatDateInWords(new Intl.DateTimeFormat('fr'), new Date(2001, 8, 1), 'fr')).toBe('01/09/2001');
    expect(formatShortDate('2001-09-01', 'en')).toBe('1 Sep 2001');
    expect(formatShortDate('2001-09-01', 'de')).toBe('1. Sept. 2001');
    expect(formatShortDate('2001-09-01', 'es')).toBe('1 sept 2001');
  });
});
