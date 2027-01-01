import { describe, expect, it } from 'vitest';
import { formatDateInWords, formatDocumentDate, formatNumericDate, formatShortDate, formatShortDateTime } from './dateFormat';

describe('formatShortDate', () => {
  const thisYear = new Date().getFullYear();

  it('writes day, short month and two-digit year, day first, in each language', () => {
    expect(formatShortDate('2026-10-13', 'en')).toBe('13 Oct 26');
    expect(formatShortDate('2026-10-13', 'fr')).toBe('13 oct. 26');
    expect(formatShortDate('2026-10-13', 'de')).toBe('13. Okt. 26');
    expect(formatShortDate('2026-10-13', 'es')).toBe('13 oct 26');
  });

  it('writes the current year and any other the same way', () => {
    expect(formatShortDate(`${thisYear}-03-15`, 'en')).toBe(`15 Mar ${String(thisYear).slice(-2)}`);
    expect(formatShortDate('2001-11-30', 'en')).toBe('30 Nov 01');
  });

  it('gives the empty text for a missing or unreadable date', () => {
    expect(formatShortDate(null, 'en', { empty: 'Not set' })).toBe('Not set');
    expect(formatShortDate('not a date', 'en', { empty: 'not a date' })).toBe('not a date');
    expect(formatShortDate(undefined)).toBe('');
  });
});

describe('formatShortDateTime', () => {
  it('writes the time after the same date', () => {
    expect(formatShortDateTime(new Date(2026, 9, 13, 14, 32), 'fr')).toBe('13 oct. 26, 14:32');
    expect(formatShortDateTime(new Date(2026, 9, 13, 14, 32), 'de')).toBe('13. Okt. 26, 14:32');
  });
});

describe('formatDocumentDate', () => {
  it('keeps the full year on an image or a document', () => {
    expect(formatDocumentDate(new Date(2026, 9, 13), 'en')).toBe('13 Oct 2026');
    expect(formatDocumentDate(new Date(2026, 8, 1), 'fr')).toBe('1er sept. 2026');
  });
});

describe('the first day of a month in French', () => {
  const long = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric' });

  it('is an ordinal when the month is in words', () => {
    expect(formatShortDate('2026-09-01', 'fr')).toBe('1er sept. 26');
    expect(formatShortDateTime(new Date(2001, 8, 1, 10, 5), 'fr')).toBe('1er sept. 01, 10:05');
    expect(formatDateInWords(long, new Date(2001, 8, 1), 'fr')).toBe('1er septembre 2001');
    expect(formatDateInWords(new Intl.DateTimeFormat('fr', { day: '2-digit', month: 'short' }), new Date(2001, 8, 1), 'fr-FR')).toBe('1er sept.');
  });

  it('leaves the other days, the numeric dates and the other languages as they are', () => {
    expect(formatShortDate('2001-09-02', 'fr')).toBe('2 sept. 01');
    expect(formatDateInWords(long, new Date(2001, 8, 21), 'fr')).toBe('21 septembre 2001');
    expect(formatDateInWords(new Intl.DateTimeFormat('fr'), new Date(2001, 8, 1), 'fr')).toBe('01/09/2001');
    expect(formatShortDate('2001-09-01', 'en')).toBe('1 Sep 01');
    expect(formatShortDate('2001-09-01', 'de')).toBe('1. Sept. 01');
    expect(formatShortDate('2001-09-01', 'es')).toBe('1 sept 01');
  });
});

describe('formatNumericDate', () => {
  it('writes day, month and two-digit year, with periods in German', () => {
    expect(formatNumericDate('2026-01-05', 'fr')).toBe('05/01/26');
    expect(formatNumericDate('2026-01-05T23:30:00.000Z', 'en')).toBe('05/01/26');
    expect(formatNumericDate('2026-12-31', 'de')).toBe('31.12.26');
    expect(formatNumericDate(null, 'en')).toBe('');
  });
});
