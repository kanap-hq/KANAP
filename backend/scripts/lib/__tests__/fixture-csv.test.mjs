// Unit tests of the fixture CSV reader and its year shift (node --test).
//
//   node --test backend/scripts/lib/__tests__/fixture-csv.test.mjs
//
// Runs on the real Fromage & Co files: a shift of zero sends them byte for
// byte; a shift of one year moves every date, every `year` value and the
// year columns of 01-companies.csv, except the portfolio's, and nothing else;
// the portfolio's dates move by whole weeks, from the week of the load.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATASET_YEAR,
  INCIDENTS_LAST_DAY,
  PORTFOLIO_ANCHOR_DAY,
  actualsToDate,
  datasetYears,
  parseCsv,
  portfolioWeekShift,
  shiftCsvText,
  shiftFixtureText,
  shiftIsoDate,
  shiftIsoDateByWeeks,
  withPreviousYearActuals,
} from '../fixture-csv.mjs';

const FIXTURE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/fromage-co');
const CSV_FILES = readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.csv')).sort();
const read = (name) => readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
const rowsOf = (name, years, weeks = 0) => parseCsv(shiftFixtureText(name, read(name), { years, weeks }));
/** The files dated from the day of the load: projects, requests and tasks. */
const PORTFOLIO_FILES = ['16-portfolio-projects.csv', '16b-portfolio-projects-next.csv', '17-portfolio-requests.csv', '19-tasks.csv'];

const FULL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_IN_TEXT = /\d{4}-\d{2}-\d{2}/;

test('the dataset is the one the loader expects', () => {
  assert.equal(DATASET_YEAR, 2026);
  assert.equal(CSV_FILES.length, 35, `fixture files found in ${FIXTURE_DIR}`);
});

test('a shift of zero gives every fixture file byte for byte', () => {
  for (const name of CSV_FILES) {
    const bytes = readFileSync(path.join(FIXTURE_DIR, name));
    const loaded = Buffer.from(shiftFixtureText(name, bytes.toString('utf8'), { years: 0, weeks: 0 }), 'utf8');
    assert.ok(loaded.equals(bytes), `${name} is sent unchanged`);
  }
});

test('shiftIsoDate moves the year and keeps the day', () => {
  assert.equal(shiftIsoDate('2026-03-31', 1), '2027-03-31');
  assert.equal(shiftIsoDate('2026-12-31', -1), '2025-12-31');
  assert.equal(shiftIsoDate('2028-02-29', 1), '2029-02-28', 'a 29 February in a common year becomes the 28th');
  assert.equal(shiftIsoDate('2027-02-28', 1), '2028-02-28');
  assert.equal(shiftIsoDate('2026-02-30', 1), null, 'not a date');
  assert.equal(shiftIsoDate('26-01-01', 1), null);
});

test('without a shift the dataset loads in the year of the load', () => {
  const on = (loadDay, more) => datasetYears({ loadDay, ...more });
  assert.deepEqual(on('2026-12-31'), { years: 0, budgetYear: 2026, incidentYears: 0 });
  assert.deepEqual(on('2027-01-01'), { years: 1, budgetYear: 2027, incidentYears: 0 }, 'the incidents of October 2026');
  assert.deepEqual(on('2030-10-19'), { years: 4, budgetYear: 2030, incidentYears: 3 }, 'their last day is not past yet');
  assert.deepEqual(on('2030-10-20'), { years: 4, budgetYear: 2030, incidentYears: 4 });
  assert.deepEqual(on('2030-06-10', { shift: 0 }), { years: 0, budgetYear: 2026, incidentYears: 0 }, 'the dates as written');
  assert.deepEqual(on('2027-01-01', { shift: 3 }), { years: 3, budgetYear: 2029, incidentYears: 0 }, 'no incident in the future');
  assert.deepEqual(on('2028-03-01', { today: '2027-01-01' }), { years: 2, budgetYear: 2028, incidentYears: 0 }, 'a load day given ahead');
});

test('the costed lines are in the year of the budget, and no incident is after its last day', () => {
  for (const day of ['2026-12-31', '2027-01-01', '2030-06-10']) {
    const { years, budgetYear, incidentYears } = datasetYears({ loadDay: day });
    const costed = new Set(rowsOf('30-costed-lines.csv', years).map((row) => Number(row.year)));
    assert.deepEqual([...costed].sort(), [budgetYear - 1, budgetYear], day);
    assert.deepEqual([...new Set(rowsOf('29-budget-rows.csv', years).map((row) => Number(row.year)))], [budgetYear], day);
    for (const name of ['31-incidents.csv', '32-incident-journal.csv']) {
      const dates = JSON.stringify(rowsOf(name, incidentYears)).match(/\d{4}-\d{2}-\d{2}/g).sort();
      assert.ok(dates.at(-1) < day, `${name}: ${dates.at(-1)} is before ${day}`);
      assert.ok(dates.at(-1) <= shiftIsoDate(INCIDENTS_LAST_DAY, incidentYears), name);
    }
  }
});

test('the actuals stop at the last month that is over, and the year before is complete', () => {
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const spent = (day, shift = null) => {
    const { years, budgetYear } = datasetYears({ loadDay: day, shift });
    const source = rowsOf('29-budget-rows.csv', years);
    const rows = actualsToDate(source, day);
    assert.deepEqual(rows.filter((row) => row.measure !== 'actual'), source.filter((row) => row.measure !== 'actual'), 'the forecast is whole');
    const actuals = rows.filter((row) => row.measure === 'actual');
    return { months: MONTHS.filter((month) => actuals.some((row) => Number(row[month]) > 0)).length, years, budgetYear };
  };
  const months = { '2027-01-02': 0, '2027-03-15': 2, '2027-09-01': 8, '2026-12-31': 11, '2030-12-07': 11 };
  for (const [day, count] of Object.entries(months)) assert.equal(spent(day).months, count, day);
  assert.equal(spent('2027-01-02', 0).months, 12, 'the dates as written, a year later');

  for (const name of ['14-spend-items.csv', '15-capex-items.csv']) {
    const lines = rowsOf(name, 1);
    for (const row of withPreviousYearActuals(lines, 2027, '2027-01-02')) assert.equal(row.y_minus1_actual, row.y_minus1_landing, name);
    assert.equal(withPreviousYearActuals(lines, 2028, '2027-01-02'), lines, 'a year that is not over has no total');
  }
});

test('no text holds a year that does not move with the dates', () => {
  // Product versions, and the end of support of PostgreSQL 13, a date of the real world.
  const real = /Windows Server 2022|Amazon Linux 2023|SQL Server 2017|2025R1|since November 2025/g;
  for (const name of CSV_FILES) {
    parseCsv(read(name)).forEach((row, index) => {
      for (const [column, value] of Object.entries(row)) {
        if (column === 'year' || /^[\d.]+$/.test(value)) continue;
        const text = value.replace(real, '').replace(/\d{4}-\d{2}-\d{2}/g, '');
        assert.ok(!/(?<![\d-])20[2-3]\d(?!\d)/.test(text), `${name} line ${index + 2} ${column}: ${/.{0,30}20[2-3]\d.{0,20}/.exec(text)?.[0]}`);
      }
    });
  }
});

test('shiftCsvText keeps quotes, line ends and other cells', () => {
  const text = 'name;year;start;note\r\n"A ""quoted""; name";2026;2026-01-31;"ends 2026-06-30, code 2026"\r\nB;;;x\r\n';
  assert.equal(
    shiftCsvText(text, 2),
    'name;year;start;note\r\n"A ""quoted""; name";2028;2028-01-31;"ends 2028-06-30, code 2026"\r\nB;;;x\r\n',
  );
  assert.equal(shiftCsvText('a;headcount_2026;code_0042\n1;2;3\n', 1), 'a;headcount_2027;code_0042\n1;2;3\n');
  assert.throws(() => shiftCsvText(text, 0.5), /integer/);
});

test('the portfolio moves by whole weeks, from the week of the anchor to the week of the load', () => {
  assert.equal(PORTFOLIO_ANCHOR_DAY, '2026-12-07');
  assert.equal(portfolioWeekShift('2026-12-07'), 0);
  assert.equal(portfolioWeekShift('2026-12-13'), 0, 'a Sunday is in the week of its Monday');
  assert.equal(portfolioWeekShift('2026-12-14'), 1);
  assert.equal(portfolioWeekShift('2026-11-30'), -1);
  assert.equal(portfolioWeekShift('2027-01-15'), 5, 'a Friday');
  assert.equal(portfolioWeekShift('2027-07-15'), 31, 'a Thursday');
  assert.throws(() => portfolioWeekShift('2027-02-30'), /YYYY-MM-DD/);
  assert.equal(shiftIsoDateByWeeks('2026-12-31', 5), '2027-02-04', 'the same day of the week');
  assert.equal(shiftIsoDateByWeeks('2027-03-01', -1), '2027-02-22');
  assert.equal(shiftIsoDateByWeeks('2026-02-30', 1), null, 'not a date');
});

/** Every cell of every file, compared one by one with a shift of one year. */
test('a shift of one year moves the dates, the year values and the metric columns, nothing else', () => {
  const datedFiles = [];
  for (const name of CSV_FILES) {
    const before = parseCsv(read(name));
    const after = rowsOf(name, 1);
    assert.equal(after.length, before.length, `${name}: same rows`);
    let moved = 0;
    before.forEach((row, index) => {
      const shiftedRow = after[index];
      for (const [column, value] of Object.entries(row)) {
        if (PORTFOLIO_FILES.includes(name)) {
          assert.equal(shiftedRow[column], value, `${name} line ${index + 2} ${column}: the portfolio moves by weeks only`);
          continue;
        }
        const yearColumn = /^(.*_)(\d{4})$/.exec(column);
        const target = yearColumn ? `${yearColumn[1]}${Number(yearColumn[2]) + 1}` : column;
        assert.ok(target in shiftedRow, `${name}: column ${target}`);
        if (yearColumn) moved += 1;
        const got = shiftedRow[target];
        if (FULL_DATE.test(value)) {
          assert.equal(got, shiftIsoDate(value, 1), `${name} line ${index + 2} ${column}`);
          moved += 1;
        } else if (column === 'year' && /^\d{4}$/.test(value)) {
          assert.equal(got, String(Number(value) + 1), `${name} line ${index + 2} year`);
          moved += 1;
        } else if (DATE_IN_TEXT.test(value)) {
          assert.equal(got, value.replace(/\d{4}-\d{2}-\d{2}/g, (date) => shiftIsoDate(date, 1) ?? date), `${name} line ${index + 2} ${column}`);
          moved += 1;
        } else {
          assert.equal(got, value, `${name} line ${index + 2} ${column} unchanged`);
        }
      }
    });
    if (moved > 0) datedFiles.push(name);
  }
  assert.deepEqual(datedFiles, [
    '01-companies.csv', '08b-department-headcounts.csv', '12-applications.csv', '13-contracts.csv', '14-spend-items.csv', '15-capex-items.csv',
    '18-assets.csv', '19b-incident-tasks.csv',
    '28-working-day-calendars.csv', '29-budget-rows.csv', '30-costed-lines.csv', '31-incidents.csv', '32-incident-journal.csv',
  ], 'the files that carry dates');
});

/** A sample per dated file, written out, so the expected values can be read. */
test('a shift of one year, file by file', () => {
  const find = (name, predicate) => {
    const row = rowsOf(name, 1).find(predicate);
    assert.ok(row, `${name}: sample row`);
    return row;
  };
  const companies = find('01-companies.csv', (row) => row.name === 'Fromage & Co SA');
  assert.equal(companies.headcount_2026, '1150', 'the 2025 metrics are now the 2026 ones');
  assert.equal(companies.headcount_2028, '1250');
  assert.ok(!('headcount_2025' in companies));

  const microsoft365 = find('12-applications.csv', (row) => row.name === 'Microsoft 365');
  assert.equal(microsoft365.go_live_date, '2020-01-15');

  const ea = find('13-contracts.csv', (row) => row.name === 'Microsoft Enterprise Agreement');
  assert.equal(ea.start_date, '2025-01-01');

  const notes = find('14-spend-items.csv', (row) => row.product_name.startsWith('Lotus Notes'));
  assert.equal(notes.disabled_at, '2027-12-31');
  assert.equal(notes.notes, 'End of validity 2027-12-31', 'a date inside a text moves too');

  const sap = find('15-capex-items.csv', (row) => row.product_name.startsWith('SAP Cheddar Migration'));
  assert.deepEqual([sap.effective_start, sap.disabled_at], ['2026-07-01', '2028-12-31']);

  const esx = find('18-assets.csv', (row) => row.name === 'PAR-ESX-01');
  assert.equal(esx.go_live_date, '2024-06-01');

  const calendars = rowsOf('28-working-day-calendars.csv', 1).filter((row) => row.year);
  assert.ok(calendars.length > 0 && calendars.every((row) => Number(row.year) >= 2026), 'calendar years moved');

  const actual = find('29-budget-rows.csv', (row) => row.item_name.startsWith('Microsoft Enterprise') && row.measure === 'actual');
  assert.deepEqual([actual.year, actual.period_start, actual.period_end], ['2027', '2027-01-01', '2027-12-31']);

  const staffing = find('30-costed-lines.csv', (row) => row.label === 'EDI project manager');
  assert.deepEqual([staffing.year, staffing.period_start, staffing.period_end], ['2027', '2027-01-01', '2027-12-31']);
});

/** The portfolio of a load five weeks after the anchor, a year later for the rest. */
test('a load five weeks later moves the portfolio by five weeks, and the rest by its years', () => {
  for (const name of PORTFOLIO_FILES) {
    const before = parseCsv(read(name));
    const after = rowsOf(name, 1, 5);
    before.forEach((row, index) => {
      for (const [column, value] of Object.entries(row)) {
        const expected = value.replace(/\d{4}-\d{2}-\d{2}/g, (date) => shiftIsoDateByWeeks(date, 5) ?? date);
        assert.equal(after[index][column], expected, `${name} line ${index + 2} ${column}`);
      }
    });
  }
  const trueUp = rowsOf('19-tasks.csv', 1, 5).find((row) => row.title === 'Microsoft EA true-up review');
  assert.deepEqual([trueUp.start_date, trueUp.due_date], ['2027-01-11', '2027-03-05'], 'the task of a contract moves with the portfolio');
  const microsoft365 = rowsOf('12-applications.csv', 1, 5).find((row) => row.name === 'Microsoft 365');
  assert.equal(microsoft365.go_live_date, '2020-01-15', 'an application follows the years');
});
