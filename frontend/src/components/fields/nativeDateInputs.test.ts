import { describe, expect, it } from 'vitest';

// Dates are typed and picked with the app's fields (DateEUField, IncidentDateTimeField), which
// follow the app's language. The browser's date inputs follow the browser's language: none is left.
const sources = import.meta.glob<string>(['../../**/*.tsx', '!../../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true });

// A `type` attribute or property set to a browser date input (not a CSS selector `input[type="date"]`).
const NATIVE_DATE_INPUT = /(?<!\[)\btype(?:=\{?|:\s*)["'](?:date|datetime-local|month|week)["']/;

describe('date inputs', () => {
  it('no browser date input in the app', () => {
    const offenders = Object.entries(sources)
      .filter(([, source]) => NATIVE_DATE_INPUT.test(source))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('numeric dates (ymdToEu, isoToEuDate) only inside the date fields; read-only dates use formatShortDate', () => {
    const offenders = Object.entries(sources)
      .filter(([file, source]) => !file.startsWith('./') && /\b(ymdToEu|isoToEuDate)\b/.test(source))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
