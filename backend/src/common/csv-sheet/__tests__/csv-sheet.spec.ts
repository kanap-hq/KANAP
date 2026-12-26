import * as assert from 'node:assert/strict';
import { Decimal } from '../../decimal';
import { parseEndOfValidityInput } from '../../status';
import {
  BUDGET_AMOUNT_COLUMNS,
  CsvLanguage,
  CsvParsedAmount,
  CsvReadResult,
  CsvReadSchema,
  amountConventionNotice,
  csvLanguage,
  csvProfile,
  dateOrderNotice,
  formatCsvAmount,
  formatCsvDate,
  formatCsvDateTime,
  headerMismatchError,
  instantInTimeZone,
  knownTimeZone,
  readTimeZoneHeader,
  timeZoneHeader,
  matchCode,
  parseCsvAmount,
  parseCsvDateCell,
  readCsv,
  readMasterDataFile,
  resolveAmountConvention,
  resolveDateOrder,
  writeCsv,
  writeCsvHeader,
  writeCsvRows,
} from '../index';
import { CSV_DECODE_MESSAGES, decodeCsv } from '../decode';
import { minimalDocx, minimalOds, minimalXls, minimalXlsx } from './office-files';
import { withImportXlsx } from '../../__tests__/import-xlsx-flag';

// The shared reader and writer. Importers are not involved: this file never
// opens a database and never calls a service that writes one.

const FIELDS = ['item_number', 'name', 'end_of_validity', 'notes'] as const;

function schema(language: CsvLanguage, dateOrder?: CsvReadSchema['dateOrder']): CsvReadSchema {
  return {
    fields: FIELDS,
    amounts: BUDGET_AMOUNT_COLUMNS,
    dimensions: ['cost_nature'],
    dateFields: ['end_of_validity'],
    language,
    dateOrder,
  };
}

function valueOf(parsed: CsvParsedAmount): Decimal {
  assert.equal(parsed.kind, 'value');
  if (parsed.kind !== 'value') throw new Error('unreachable');
  return parsed.decimal;
}

function column(result: CsvReadResult, id: string) {
  const found = result.columns.find((item) => item.id === id);
  assert.ok(found, `missing column ${id}`);
  return found!;
}

function testLanguageProfiles() {
  assert.equal(csvLanguage(null), 'en');
  assert.equal(csvLanguage(''), 'en');
  assert.equal(csvLanguage('it'), 'en');
  assert.equal(csvLanguage('fr'), 'fr');
  assert.deepEqual(
    [csvProfile('en').separator, csvProfile('en').decimal, csvProfile('en').dateOrder],
    [',', '.', 'month-first'],
  );
  for (const language of ['fr', 'es', 'de'] as const) {
    assert.equal(csvProfile(language).separator, ';');
    assert.equal(csvProfile(language).decimal, ',');
    assert.equal(csvProfile(language).dateOrder, 'day-first');
  }
  assert.equal(dateOrderNotice('day-first'), 'Dates read day first: 01/03/2027 is March 1.');
  assert.equal(dateOrderNotice('month-first'), 'Dates read month first: 01/03/2027 is January 3.');
}

function testAmounts() {
  assertAmount('12280.50', '12280.50');
  assertAmount('12280,50', '12280.50');
  assertAmount('12 280,50', '12280.50');
  assertAmount('12  280.50', '12280.50');
  assertAmount('12\u00a0280,50', '12280.50');
  assertAmount('12\u202f280,50', '12280.50');
  assertAmount('12.280,50', '12280.50');
  assertAmount('12,280.50', '12280.50');
  assertAmount('12, 280.50', '12280.50');
  assertAmount('1.234.567,89', '1234567.89');
  // One or two digits after the mark settle it as the decimal mark.
  assertAmount('12,5', '12.5');
  assertAmount('0', '0');
  assertAmount('0,00', '0');
  assertAmount('-12280,50', '-12280.50');
  assertAmount('+12280.50', '12280.50');
  assert.equal(parseCsvAmount('').kind, 'blank');
  assert.equal(parseCsvAmount('   ').kind, 'blank');
  assert.equal(parseCsvAmount('-').kind, 'clear');
  assert.equal(parseCsvAmount(' - ').kind, 'clear');
  for (const bad of ['1,22,80.50', '12.280.50', '12,280,50', '12,,280', '€12280', '1.5e2', "12'280.50", '12_280', '(12280)', '−12280']) {
    assert.equal(parseCsvAmount(bad).kind, 'invalid', bad);
  }
  assert.equal(formatCsvAmount('12280.50', 'en'), '12280.50');
  assert.equal(formatCsvAmount('12280.50', 'fr'), '12280,50');
  assert.equal(formatCsvAmount('12280.50', 'es'), '12280,50');
  assert.equal(formatCsvAmount('12280.50', 'de'), '12280,50');
  assert.equal(formatCsvAmount(Decimal.from('12280.50'), 'en'), '12280.5');
  assert.equal(formatCsvAmount('-12280.50', 'fr'), '-12280,50');
  // Three digits after one mark is not a value until the convention is known.
  assert.equal(parseCsvAmount('12,280').kind, 'invalid');
  assertAmount('12,280', '12.280', ',');
  assertAmount('12,280', '12280', '.');
  assertAmount('12.280', '12.280', '.');
  assertAmount('12.280', '12280', ',');
  assertAmount('-12,280', '-12280', '.');
}

function assertAmount(text: string, expected: string, convention?: ',' | '.') {
  const parsed = parseCsvAmount(text, convention);
  assert.equal(parsed.kind, 'value', text);
  if (parsed.kind === 'value') assert.equal(parsed.decimal.cmp(expected), 0, `${text} -> ${parsed.decimal.toString()}`);
}

function testDates() {
  const march = parseCsvDateCell('2027-03-01', null);
  assert.equal(march.ok && march.value.kind === 'date' && march.value.isoDate, '2027-03-01');

  const french = parseCsvDateCell('01/03/2027', 'day-first');
  assert.equal(french.ok && french.value.kind === 'date' && french.value.isoDate, '2027-03-01');
  const english = parseCsvDateCell('01/03/2027', 'month-first');
  assert.equal(english.ok && english.value.kind === 'date' && english.value.isoDate, '2027-01-03');

  assert.equal(parseCsvDateCell('31/12/2027', 'day-first').ok, true);
  assert.equal(parseCsvDateCell('31/12/2027', 'month-first').ok, false);
  assert.equal(parseCsvDateCell('03.01.2027', 'day-first').ok && (parseCsvDateCell('03.01.2027', 'day-first') as { value: { isoDate: string } }).value.isoDate, '2027-01-03');
  const dashed = parseCsvDateCell('01-03-2027', 'day-first');
  assert.equal(dashed.ok && dashed.value.kind === 'date' && dashed.value.isoDate, '2027-03-01');
  const short = parseCsvDateCell('1/3/2027', 'day-first');
  assert.equal(short.ok && short.value.kind === 'date' && short.value.isoDate, '2027-03-01');

  const withTime = parseCsvDateCell('01/03/2027 00:00', 'day-first');
  assert.ok(withTime.ok && withTime.value.kind === 'date');
  if (withTime.ok && withTime.value.kind === 'date') {
    assert.equal(withTime.value.isoDate, '2027-03-01');
    assert.equal(withTime.value.time, '00:00:00');
  }
  const clock = parseCsvDateCell('2027-03-01 15:04:05', null);
  assert.ok(clock.ok && clock.value.kind === 'date' && clock.value.time === '15:04:05');

  const instant = parseCsvDateCell('2027-03-01T15:04:05.000Z', null);
  assert.ok(instant.ok && instant.value.kind === 'instant' && instant.value.iso === '2027-03-01T15:04:05.000Z');
  const offset = parseCsvDateCell('2027-03-01T15:04:05+02:00', null);
  assert.ok(offset.ok && offset.value.kind === 'instant' && offset.value.iso === '2027-03-01T13:04:05.000Z');

  for (const bad of ['31/04/2027', '29/02/2027', '2027-02-30', '2027-02-30T00:00:00.000Z', '01/03/27', '0000-01-01', '2027-03-01T24:00:00Z', 'not a date']) {
    const parsed = parseCsvDateCell(bad, 'day-first');
    assert.equal(parsed.ok, false, bad);
    if (!parsed.ok) assert.equal(parsed.blank, false, bad);
  }
  assert.equal(parseCsvDateCell('29/02/2028', 'day-first').ok, true);
  assert.equal(parseCsvDateCell('   ', 'day-first').blank, true);
  const cleared = parseCsvDateCell('-', 'day-first');
  assert.equal(cleared.ok, false);
  if (!cleared.ok) assert.equal('clear' in cleared && cleared.clear, true);

  assert.equal(formatCsvDate('2027-03-01', 'en'), '2027-03-01');
  assert.equal(formatCsvDate('2027-03-01', 'fr'), '01/03/2027');
  assert.equal(formatCsvDate('2027-03-01', 'es'), '01/03/2027');
  assert.equal(formatCsvDate('2027-03-01', 'de'), '01.03.2027');
  assert.equal(formatCsvDate('2027-03-01T15:04:05.000Z', 'fr'), '2027-03-01T15:04:05.000Z');
  assert.equal(formatCsvDate('2027-03-01T15:04:05+02:00', 'de'), '2027-03-01T13:04:05.000Z');
}

function testDateTimes() {
  const instant = '2026-10-16T08:38:59Z';
  assert.equal(formatCsvDateTime(instant, 'fr'), '16/10/2026 08:38:59');
  assert.equal(formatCsvDateTime(new Date('2026-10-16T08:38:00Z'), 'de'), '16.10.2026 08:38');
  assert.equal(formatCsvDateTime('2026-10-16T22:05:00+02:00', 'en'), '2026-10-16 20:05');
  assert.equal(formatCsvDateTime('not a date', 'fr'), 'not a date');
  // The shared reader takes the written form back, time included.
  const read = parseCsvDateCell(formatCsvDateTime(instant, 'fr'), 'day-first');
  assert.deepEqual(read, { ok: true, blank: false, value: { kind: 'date', isoDate: '2026-10-16', time: '08:38:59' } });

  // The local time of the zone the user exports from: what the screen shows.
  assert.equal(formatCsvDateTime('2026-10-16T08:38:00Z', 'fr', 'Europe/Paris'), '16/10/2026 10:38');
  assert.equal(formatCsvDateTime('2026-10-16T08:38:00Z', 'en', 'America/New_York'), '2026-10-16 04:38');
  assert.equal(formatCsvDateTime('2026-10-16T23:30:00Z', 'de', 'Europe/Paris'), '17.10.2026 01:30', 'the local day, not the UTC one');
  assert.equal(formatCsvDateTime('2026-10-16T08:38:00Z', 'fr', 'UTC'), '16/10/2026 08:38');
  // Read back in the same zone, the instant is unchanged, on both sides of a change of time.
  const instants = [
    '2026-10-16T08:38:00Z', '2026-01-15T07:00:00Z',
    '2026-03-29T00:30:00Z', '2026-03-29T10:00:00Z', // the March change day in Paris (02:00 -> 03:00)
    '2026-10-25T02:30:00Z', '2026-10-25T10:00:00Z', // the October change day (03:00 -> 02:00)
  ];
  for (const zone of ['Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'UTC']) {
    for (const value of instants) {
      const written = formatCsvDateTime(value, 'fr', zone);
      const cell = parseCsvDateCell(written, 'day-first');
      assert.ok(cell.ok && cell.value.kind === 'date', `${zone} ${written}`);
      const date = cell.value;
      assert.equal(instantInTimeZone(date.isoDate, date.time, zone).toISOString(), new Date(value).toISOString(), `${zone} ${written}`);
    }
  }
  assert.equal(formatCsvDateTime('2026-03-29T10:00:00Z', 'fr', 'Europe/Paris'), '29/03/2026 12:00');
  assert.equal(formatCsvDateTime('2026-10-25T10:00:00Z', 'fr', 'Europe/Paris'), '25/10/2026 11:00');
  // A day alone is the zone's midnight.
  assert.equal(instantInTimeZone('2026-10-16', null, 'Europe/Paris').toISOString(), '2026-10-15T22:00:00.000Z');
  // A time the clocks skip (02:30 on the March change day) still reads as an instant.
  assert.ok(!Number.isNaN(instantInTimeZone('2026-03-29', '02:30', 'Europe/Paris').getTime()));
  // One rule on both sides of UTC (lot I6c of 26.12.1): a time the clocks skip moves forward with
  // them, a time they repeat reads as its first pass.
  for (const [date, time, zone, instant] of [
    ['2026-03-29', '02:30', 'Europe/Paris', '2026-03-29T01:30:00.000Z'],
    ['2026-03-08', '02:30', 'America/New_York', '2026-03-08T07:30:00.000Z'],
    ['2026-10-25', '02:30', 'Europe/Paris', '2026-10-25T00:30:00.000Z'],
    ['2026-11-01', '01:30', 'America/New_York', '2026-11-01T05:30:00.000Z'],
    ['2026-10-04', '02:30', 'Australia/Sydney', '2026-10-03T16:30:00.000Z'],
    ['2026-04-05', '02:30', 'Australia/Sydney', '2026-04-04T15:30:00.000Z'],
    ['2026-07-14', '12:00', 'Asia/Kolkata', '2026-07-14T06:30:00.000Z'],
  ] as const) {
    assert.equal(instantInTimeZone(date, time, zone).toISOString(), instant, `${zone} ${date} ${time}`);
  }

  // The zone travels in the header, after the stable column name.
  assert.equal(timeZoneHeader('detected_at', 'Europe/Paris'), 'detected_at (Europe/Paris)');
  assert.deepEqual(readTimeZoneHeader('detected_at (Europe/Paris)'), { column: 'detected_at', zone: 'Europe/Paris' });
  assert.deepEqual(readTimeZoneHeader(' detected_at  ( UTC ) '), { column: 'detected_at', zone: 'UTC' });
  assert.equal(readTimeZoneHeader('detected_at'), null);
  assert.equal(knownTimeZone('Europe/Paris'), 'Europe/Paris');
  assert.equal(knownTimeZone('europe/paris'), 'Europe/Paris');
  assert.equal(knownTimeZone('UTC'), 'UTC');
  assert.equal(knownTimeZone('Mars/Olympus'), null);
  assert.equal(knownTimeZone(''), null);
}

function testCodes() {
  assert.deepEqual(matchCode('007', ['7']), { kind: 'stripped', code: '7' });
  assert.deepEqual(matchCode('007', ['007']), { kind: 'exact', code: '007' });
  assert.deepEqual(matchCode('12', ['012', '12']), { kind: 'exact', code: '12' });
  assert.deepEqual(matchCode('0012', ['012', '12']), { kind: 'ambiguous' });
  assert.deepEqual(matchCode('AB', ['00AB']), { kind: 'none' });
  assert.deepEqual(matchCode('007', ['007A']), { kind: 'none' });
  assert.deepEqual(matchCode('0', ['000']), { kind: 'stripped', code: '000' });
  assert.deepEqual(matchCode('', ['1']), { kind: 'blank' });
  assert.deepEqual(matchCode('12', ['99']), { kind: 'none' });
}

function testApiParserIsUntouched() {
  // C0's strict helper is not on this branch. The API parser still misreads a
  // local date, and this module does not change that function.
  assert.throws(() => parseEndOfValidityInput('31/12/2027'));
  const parsed = parseEndOfValidityInput('01/03/2027');
  assert.ok(parsed);
  assert.notEqual(parsed!.toISOString().slice(0, 10), '2027-03-01');
}

async function testHeaders() {
  const text = [
    'Item Number;Name;end-of-validity;Budget 2027;planned_2027;budget_27;budjet_2028;actual_2026_13;analytics:Cost Nature;analytics:nope;My column',
    '1;Ada;2027-03-01;10;1;1;1;1;Run;x;extra',
  ].join('\n');
  const result = await readCsv(text, schema('fr'));
  assert.deepEqual(result.headerErrors.slice(0, 4), [
    "Column 'planned_2027' repeats 'Budget 2027'.",
    "Column 'budget_27' is not a valid amount column. A year has four digits, for example budget_2027.",
    "Column 'budjet_2028' is not a valid amount column.",
    "Column 'actual_2026_13' is not a valid amount column. A month is 01 to 12.",
  ]);
  assert.ok(result.headerErrors.includes("Unknown dimension 'nope'."));
  assert.equal(column(result, 'item_number').header, 'Item Number');
  assert.equal(column(result, 'end_of_validity').header, 'end-of-validity');
  const budget = column(result, 'budget_2027');
  assert.equal(budget.kind, 'amount');
  if (budget.kind === 'amount') {
    assert.equal(budget.measure, 'planned');
    assert.equal(budget.column, 'budget');
    assert.equal(budget.year, 2027);
    assert.equal(budget.month, null);
  }
  assert.equal(column(result, 'analytics:cost_nature').kind, 'analytics');
  assert.deepEqual(result.ignoredColumns, ['My column']);
  assert.equal(result.rows[0].cells.item_number, '1');
  assert.equal(result.rows[0].cells['budget_2027'] && valueOf(result.rows[0].amounts.budget_2027).cmp('10'), 0);

  const follow = await readCsv('follow_up_2027_03\n1.50\n', schema('fr'));
  const month = column(follow, 'actual_2027_03');
  assert.equal(month.kind, 'amount');
  if (month.kind === 'amount') assert.equal(month.month, 3);

  const both = await readCsv('budget_2027;budget_2027_01\n1;2\n', schema('fr'));
  assert.deepEqual(both.headerErrors, ['A yearly total and months are both present for budget 2027.']);

  const master = await readCsv('name;budget_2027;analytics:foo\nAda;10;x\n', {
    fields: ['name'],
    language: 'en',
  });
  assert.deepEqual(master.headerErrors, []);
  assert.deepEqual(master.ignoredColumns, ['budget_2027', 'analytics:foo']);
  assert.equal(master.rows[0].cells.name, 'Ada');
}

function amountFile(language: CsvLanguage, cells: readonly string[]) {
  // A semicolon keeps a comma inside an amount from being read as the separator.
  const body = cells.map((cell) => `${cell};x`).join('\n');
  return readCsv(`budget_2027;notes\n${body}\n`, schema(language));
}

async function testAmountConvention() {
  const dotNotice = amountConventionNotice('.');
  const commaNotice = amountConventionNotice(',');
  assert.equal(dotNotice, 'Amounts read with a decimal dot: 12,280 is twelve thousand two hundred eighty.');
  assert.equal(commaNotice, 'Amounts read with a decimal comma: 12.280 is twelve thousand two hundred eighty.');

  const englishComma = await amountFile('en', ['12,280']);
  assert.equal(valueOf(englishComma.rows[0].amounts.budget_2027).cmp('12280'), 0);
  assert.equal(englishComma.amounts?.settledByFile, false);
  assert.equal(englishComma.amounts?.notice, dotNotice);
  const englishDot = await amountFile('en', ['12.280']);
  assert.equal(valueOf(englishDot.rows[0].amounts.budget_2027).cmp('12.280'), 0);
  assert.equal(englishDot.amounts?.notice, dotNotice);

  for (const language of ['fr', 'de', 'es'] as const) {
    const withComma = await amountFile(language, ['12,280']);
    assert.equal(valueOf(withComma.rows[0].amounts.budget_2027).cmp('12.280'), 0, language);
    assert.equal(withComma.amounts?.notice, commaNotice, language);
    assert.equal(withComma.amounts?.settledByFile, false);
    const withDot = await amountFile(language, ['12.280']);
    assert.equal(valueOf(withDot.rows[0].amounts.budget_2027).cmp('12280'), 0, language);
    assert.equal(withDot.amounts?.notice, commaNotice, language);
  }

  // Another cell shows the comma is the decimal mark, so 12.280 is thousands. The language does not override that.
  const settled = await amountFile('en', ['12,50', '12.280']);
  assert.deepEqual(settled.fileErrors, []);
  assert.deepEqual(settled.amounts, { decimal: ',', settledByFile: true, notice: null });
  assert.equal(valueOf(settled.rows[0].amounts.budget_2027).cmp('12.50'), 0);
  assert.equal(valueOf(settled.rows[1].amounts.budget_2027).cmp('12280'), 0);

  const settledDot = await amountFile('fr', ['12.50', '12,280']);
  assert.deepEqual(settledDot.amounts, { decimal: '.', settledByFile: true, notice: null });
  assert.equal(valueOf(settledDot.rows[1].amounts.budget_2027).cmp('12280'), 0);

  const clash = await amountFile('de', ['12,5', '1,234.56']);
  assert.deepEqual(clash.fileErrors, ['This file uses both amount conventions (12,5 and 1,234.56).']);
  assert.equal(clash.amounts, null);
  assert.equal(clash.rows[0].errors.length, 0);

  // A mark followed by one digit is not the ambiguous form, and it does not ask.
  const plain = await amountFile('en', ['12,5']);
  assert.equal(plain.amounts, null);
  assert.deepEqual(plain.fileErrors, []);
  assert.equal(valueOf(plain.rows[0].amounts.budget_2027).cmp('12.5'), 0);
}

async function testDateOrderInAFile() {
  const settled = await readCsv('end_of_validity\n31/12/2027\n01/03/2027\n', schema('en'));
  assert.deepEqual(settled.fileErrors, []);
  assert.deepEqual(settled.dates, { order: 'day-first', settledByFile: true, notice: null });
  assert.equal(settled.rows[0].dates.end_of_validity.kind === 'date' && settled.rows[0].dates.end_of_validity.isoDate, '2027-12-31');
  assert.equal(settled.rows[1].dates.end_of_validity.kind === 'date' && settled.rows[1].dates.end_of_validity.isoDate, '2027-03-01');
  assert.equal(settled.rows[0].errors.length, 0);

  const english = await readCsv('end_of_validity\n01/03/2027\n', schema('en'));
  assert.equal(english.dates?.notice, dateOrderNotice('month-first'));
  assert.equal(english.dates?.settledByFile, false);
  assert.equal(english.rows[0].dates.end_of_validity.kind === 'date' && english.rows[0].dates.end_of_validity.isoDate, '2027-01-03');

  const switched = await readCsv('end_of_validity\n01/03/2027\n', schema('en', 'day-first'));
  assert.equal(switched.dates?.notice, dateOrderNotice('day-first'));
  assert.equal(switched.rows[0].dates.end_of_validity.kind === 'date' && switched.rows[0].dates.end_of_validity.isoDate, '2027-03-01');

  const blocked = await readCsv('end_of_validity\n15/01/2027\n', schema('en', 'month-first'));
  assert.deepEqual(blocked.fileErrors, ['This file shows dates day first (15/01/2027). The date order cannot be switched.']);
  assert.equal(blocked.dates, null);
  assert.equal(blocked.rows[0].dates.end_of_validity, undefined);
  assert.equal(blocked.rows[0].errors.length, 0);

  const both = await readCsv('end_of_validity\n13/01/2027\n01/13/2027\n', schema('fr'));
  assert.deepEqual(both.fileErrors, ['This file uses both date orders (13/01/2027 and 01/13/2027).']);

  const german = await readCsv('end_of_validity\n03.01.2027\n', schema('de'));
  assert.equal(german.dates?.order, 'day-first');
  assert.equal(german.rows[0].dates.end_of_validity.kind === 'date' && german.rows[0].dates.end_of_validity.isoDate, '2027-01-03');

  const bad = await readCsv('end_of_validity\n31/04/2027\n', schema('fr'));
  assert.deepEqual(bad.rows[0].errors, [{ column: 'end_of_validity', message: "Invalid date '31/04/2027'.", code: 'CSV_DATE_INVALID', params: { value: '31/04/2027' } }]);

  const iso = await readCsv('end_of_validity\n2027-03-01\n2027-03-01T15:04:05.000Z\n', schema('fr'));
  assert.equal(iso.dates, null);
  assert.equal(iso.rows[0].dates.end_of_validity.kind === 'date' && iso.rows[0].dates.end_of_validity.isoDate, '2027-03-01');
  assert.equal(iso.rows[1].dates.end_of_validity.kind === 'instant' && iso.rows[1].dates.end_of_validity.iso, '2027-03-01T15:04:05.000Z');
}

/** The hint field belongs to the caller, so csv-sheet does not parse a budget token. */
function hintSchema(language: CsvLanguage, dateOrder?: CsvReadSchema['dateOrder']): CsvReadSchema {
  return {
    ...schema(language, dateOrder),
    fields: [...FIELDS, 'export_language'],
    conventionHint: {
      field: 'export_language',
      languageOf: (cell) => ['en', 'fr', 'de', 'es'].includes(cell) ? cell as CsvLanguage : null,
    },
  };
}

async function testDateConventionHint() {
  const text = 'end_of_validity;export_language\n01/03/2027;fr\n05/11/2027;fr\n';
  const hinted = await readCsv(text, hintSchema('en'));
  assert.deepEqual(hinted.fileErrors, []);
  assert.deepEqual(hinted.dates, { order: 'day-first', settledByFile: false, notice: dateOrderNotice('day-first') });
  assert.deepEqual(hinted.rows.map((row) => row.dates.end_of_validity), [
    { kind: 'date', isoDate: '2027-03-01', time: null },
    { kind: 'date', isoDate: '2027-11-05', time: null },
  ]);
  assert.equal(resolveDateOrder(['01/03/2027', '05/11/2027'], 'en', undefined, 'fr').source, 'export');

  for (const hint of ['fr', 'en'] as const) {
    const evidence = await readCsv(`${text}13/01/2027;${hint}\n`.split(';fr').join(`;${hint}`), hintSchema('en'));
    assert.deepEqual(evidence.fileErrors, []);
    assert.ok(evidence.rows.every((row) => row.errors.length === 0));
    assert.deepEqual(evidence.dates, { order: 'day-first', settledByFile: true, notice: null });
    assert.deepEqual(evidence.rows[2].dates.end_of_validity, { kind: 'date', isoDate: '2027-01-13', time: null });
    assert.equal(resolveDateOrder(['01/03/2027', '13/01/2027'], 'en', undefined, hint).source, 'file');
  }

  const switched = await readCsv(text, hintSchema('en', 'month-first'));
  assert.deepEqual(switched.fileErrors, []);
  assert.equal(switched.dates?.order, 'month-first');
  assert.deepEqual(switched.rows[0].dates.end_of_validity, { kind: 'date', isoDate: '2027-01-03', time: null });
  assert.equal(resolveDateOrder(['01/03/2027'], 'en', 'month-first', 'fr').source, 'switch');
  assert.ok(resolveDateOrder(['13/01/2027'], 'en', 'month-first', 'fr').error);
  assert.equal(resolveDateOrder(['2027-03-01'], 'en', undefined, 'fr').source, null);
  assert.equal(resolveDateOrder(['01/03/2027'], 'en').source, 'language');
}

async function testAmountConventionHint() {
  for (const [language, hint, cell, decimal] of [
    ['en', 'de', '12.280', ','],
    ['fr', 'en', '12,280', '.'],
  ] as const) {
    const hinted = await readCsv(`budget_2027;export_language\n${cell};${hint}\n`, hintSchema(language));
    assert.deepEqual(hinted.fileErrors, []);
    assert.equal(valueOf(hinted.rows[0].amounts.budget_2027).cmp('12280'), 0);
    assert.deepEqual(hinted.amounts, { decimal, settledByFile: false, notice: amountConventionNotice(decimal) });
    assert.equal(resolveAmountConvention([cell], language, undefined, hint).source, 'export');
  }

  for (const hint of ['en', 'fr', 'de', 'es'] as const) {
    const evidence = await readCsv(`budget_2027;export_language\n12.280;${hint}\n12,50;${hint}\n`, hintSchema('en'));
    assert.deepEqual(evidence.fileErrors, []);
    assert.deepEqual(evidence.amounts, { decimal: ',', settledByFile: true, notice: null });
    assert.equal(valueOf(evidence.rows[0].amounts.budget_2027).cmp('12280'), 0);
    assert.equal(valueOf(evidence.rows[1].amounts.budget_2027).cmp('12.50'), 0);
    assert.equal(resolveAmountConvention(['12.280', '12,50'], 'en', undefined, hint).source, 'file');
  }
  assert.equal(resolveAmountConvention(['100'], 'en', undefined, 'de').source, null);
  assert.equal(resolveAmountConvention(['12.280'], 'en').source, 'language');
}

async function testAmountConventionSwitch() {
  const text = 'budget_2027;export_language\n12,280;de\n';
  const switched = await readCsv(text, { ...hintSchema('de'), decimalMark: '.' });
  assert.deepEqual(switched.fileErrors, []);
  assert.equal(valueOf(switched.rows[0].amounts.budget_2027).cmp('12280'), 0);
  assert.deepEqual(switched.amounts, { decimal: '.', settledByFile: false, notice: amountConventionNotice('.') });
  assert.equal(resolveAmountConvention(['12,280'], 'de', '.', 'de').source, 'switch');

  const unchangedHint = await readCsv(text, hintSchema('de'));
  assert.equal(valueOf(unchangedHint.rows[0].amounts.budget_2027).cmp('12.280'), 0);
  assert.equal(resolveAmountConvention(['12,280'], 'de', undefined, 'de').source, 'export');

  for (const [evidence, override, which] of [
    ['1,234.56', ',', 'dot'],
    ['12,5', '.', 'comma'],
  ] as const) {
    const blocked = await readCsv(`budget_2027;export_language\n12,280;de\n${evidence};de\n`, {
      ...hintSchema('de'), decimalMark: override,
    });
    assert.deepEqual(blocked.fileErrors, [
      `This file shows amounts with a decimal ${which} (${evidence}). The decimal mark cannot be switched.`,
    ]);
    assert.equal(blocked.amounts, null);
    assert.ok(blocked.rows.every((row) => row.errors.length === 0));
  }
  const agreeing = resolveAmountConvention(['12,5', '12,280'], 'en', ',', 'en');
  assert.equal(agreeing.source, 'file');
  assert.equal(agreeing.error, null);
}

async function testMixedAndMissingHints() {
  for (const language of ['en', 'fr'] as const) {
    const mixed = await readCsv('end_of_validity;budget_2027;export_language\n01/03/2027;12.280;fr\n01/03/2027;12.280;en\n', hintSchema(language));
    assert.deepEqual(mixed.fileErrors, []);
    assert.equal(mixed.dates?.order, csvProfile(language).dateOrder);
    assert.equal(mixed.dates?.notice, dateOrderNotice(csvProfile(language).dateOrder));
    assert.equal(mixed.amounts?.decimal, csvProfile(language).decimal);
    assert.equal(valueOf(mixed.rows[0].amounts.budget_2027).cmp(language === 'en' ? '12.280' : '12280'), 0);
  }

  for (const text of [
    'end_of_validity;export_language\n01/03/2027;\n01/03/2027;unknown\n',
    'end_of_validity\n01/03/2027\n',
  ]) {
    const missing = await readCsv(text, hintSchema('en'));
    assert.deepEqual(missing.fileErrors, []);
    assert.equal(missing.dates?.order, 'month-first');
  }
  const oneHint = await readCsv('end_of_validity;export_language\n01/03/2027;\n01/03/2027;fr\n01/03/2027;unknown\n', hintSchema('en'));
  assert.equal(oneHint.dates?.order, 'day-first', 'null hints do not cancel the one distinct language');
}

async function testReadingShape() {
  const text = 'name;note\r\n\r\n"hello\r\nthere";x\r\nplain;y\r\n';
  const result = await readCsv(text, { fields: ['name', 'note'], language: 'fr' });
  assert.equal(result.separator, ';');
  assert.equal(result.headerLine, 1);
  assert.equal(result.rows[0].line, 3);
  assert.equal(result.rows[0].cells.name, 'hello\nthere');
  assert.equal(result.rows[1].line, 5);
  assert.equal(result.rows[1].cells.name, 'plain');

  const trailing = await readCsv('name;note\nAda;hi;\n', { fields: ['name', 'note'], language: 'fr' });
  assert.equal(trailing.rows[0].errors.length, 0);
  const extra = await readCsv('name;note\nAda;hi;more\n', { fields: ['name', 'note'], language: 'fr' });
  assert.deepEqual(extra.rows[0].errors, [{ column: null, message: 'This row has more cells than the header.', code: 'CSV_ROW_TOO_MANY_CELLS' }]);

  const quoted = await readCsv('"name;still",notes\n"a;b",c\n', { fields: ['name;still', 'notes'], language: 'en' });
  assert.equal(quoted.separator, ',');
  assert.equal(quoted.rows[0].cells['name;still'], 'a;b');

  const tie = await readCsv('a,b;c\n1,2\n', { fields: ['a'], language: 'en' });
  assert.deepEqual(tie.fileErrors, ['The separator could not be read from the header.']);
  assert.equal(tie.rows.length, 0);

  const empty = await readCsv('   \n', { fields: ['name'], language: 'en' });
  assert.deepEqual(empty.fileErrors, ['The file is empty.']);
  const headerOnly = await readCsv('name;notes\n', { fields: ['name', 'notes'], language: 'fr' });
  assert.deepEqual(headerOnly.fileErrors, []);
  assert.equal(headerOnly.rows.length, 0);
  assert.equal(headerOnly.columns.length, 2);

  const tab = await readCsv('name\tnotes\nAda\thi\n', { fields: ['name', 'notes'], language: 'en' });
  assert.equal(tab.separator, '\t');
  assert.equal(tab.rows[0].cells.notes, 'hi');

  const quote = await readCsv('name\n"unterminated\n', { fields: ['name'], language: 'en' });
  assert.deepEqual(quote.fileErrors, ['This file could not be read as CSV. A quoted cell is not closed.']);

  const blankHeader = await readCsv('name;;notes\nA;B;C\n', { fields: ['name', 'notes'], language: 'en' });
  assert.ok(blankHeader.headerErrors.includes('A column header is empty.'));

  const leadingBlank = await readCsv('\nname\nAda\n', { fields: ['name'], language: 'en' });
  assert.equal(leadingBlank.headerLine, 2);
  assert.equal(leadingBlank.rows[0].line, 3);

  const spaced = await readCsv(' \u00a0 \nname;notes\nAda;hi\n', { fields: ['name', 'notes'], language: 'fr' });
  assert.deepEqual(spaced.fileErrors, []);
  assert.equal(spaced.rows[0].cells.name, 'Ada');
  assert.equal(spaced.rows[0].cells.notes, 'hi');

  const trailingHeader = await readCsv('name;notes;\nAda;hi;\n', { fields: ['name', 'notes'], language: 'fr' });
  assert.deepEqual(trailingHeader.headerErrors, []);
  assert.deepEqual(trailingHeader.rawHeaders, ['name', 'notes']);
  assert.equal(trailingHeader.rows[0].errors.length, 0);
  assert.equal(trailingHeader.rows[0].cells.notes, 'hi');

  const oldYear = await readCsv('budget_1899\n1\n', schema('en'));
  assert.deepEqual(oldYear.headerErrors, ["Column 'budget_1899' is not a valid amount column. A year is 1900 to 2199."]);

  const swapped = await readCsv('bugdet_2027\n10\n', schema('en'));
  assert.deepEqual(swapped.headerErrors, ["Column 'bugdet_2027' is not a valid amount column."]);
  assert.deepEqual(swapped.ignoredColumns, []);

  const clearedDate = await readCsv('end_of_validity\n-\n', schema('fr'));
  assert.deepEqual(clearedDate.rows[0].errors, []);
  assert.equal(clearedDate.rows[0].dates.end_of_validity.kind, 'clear');
  assert.equal(clearedDate.rows[0].cells.end_of_validity, '-');
}

async function testEncodingAndDamage() {
  const utf8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('name,notes\nCafé,ok\n', 'utf8')]);
  const utf8Read = await readCsv(utf8, { fields: ['name', 'notes'], language: 'en' });
  assert.equal(utf8Read.encoding, 'utf-8');
  assert.equal(utf8Read.rows[0].cells.name, 'Café');

  const win = Buffer.concat([
    Buffer.from('name;end_of_validity;budget_2027;Commentaire\nCaf', 'ascii'),
    Buffer.from([0xe9]),
    Buffer.from(';01/03/2027;12.280,50;note\n', 'ascii'),
  ]);
  const winRead = await readCsv(win, schema('fr'));
  assert.equal(winRead.encoding, 'windows-1252');
  assert.equal(winRead.rows[0].cells.name, 'Café');
  assert.equal(winRead.rows[0].dates.end_of_validity.kind === 'date' && winRead.rows[0].dates.end_of_validity.isoDate, '2027-03-01');
  assert.equal(valueOf(winRead.rows[0].amounts.budget_2027).cmp('12280.50'), 0);
  assert.deepEqual(winRead.ignoredColumns, ['Commentaire']);
  assert.equal(winRead.rows[0].cells.item_number, undefined);

  const utf16 = Buffer.from([0xff, 0xfe, 0x41, 0x00]);
  const refused = await readCsv(utf16, schema('en'));
  assert.deepEqual(refused.fileErrors, ['This file is not UTF-8 or Windows-1252.']);

  // LibreOffice in French: semicolon, nbsp thousands, decimal comma, day-first date, extra column.
  const nbsp = '\u00a0';
  const french = `item_number;name;end_of_validity;budget_2027;Commentaire\n007;Café;31/12/2027;12${nbsp}280,50;note\n`;
  const frenchRead = await readCsv(french, schema('en'));
  assert.equal(frenchRead.dates?.settledByFile, true);
  assert.equal(frenchRead.rows[0].cells.item_number, '007');
  assert.equal(frenchRead.rows[0].dates.end_of_validity.kind === 'date' && frenchRead.rows[0].dates.end_of_validity.isoDate, '2027-12-31');
  assert.equal(valueOf(frenchRead.rows[0].amounts.budget_2027).cmp('12280.50'), 0);

  // LibreOffice in English keeps an ISO date. A damaged English save uses a month-first date and a comma thousands separator.
  const english = await readCsv('item_number,name,end_of_validity,budget_2027,Comment\n7,Cafe,2027-03-01,12280.50,note\n', schema('en'));
  assert.equal(english.dates, null);
  assert.equal(english.rows[0].dates.end_of_validity.kind === 'date' && english.rows[0].dates.end_of_validity.isoDate, '2027-03-01');
  const damaged = await readCsv('end_of_validity,budget_2027\n3/1/2027,"12,280.50"\n', schema('en'));
  assert.equal(damaged.dates?.notice, dateOrderNotice('month-first'));
  assert.equal(damaged.rows[0].dates.end_of_validity.kind === 'date' && damaged.rows[0].dates.end_of_validity.isoDate, '2027-03-01');
  assert.equal(valueOf(damaged.rows[0].amounts.budget_2027).cmp('12280.50'), 0);
}

/** A workbook or another binary file is refused before any of it is read as a header. */
async function testNotACsvFile() {
  const refusal = (buf: Buffer) => {
    try {
      decodeCsv(buf);
      return null;
    } catch (err: any) {
      return err.code as string;
    }
  };
  assert.equal(refusal(minimalXlsx()), 'CSV_FILE_EXCEL');
  assert.equal(refusal(minimalXls()), 'CSV_FILE_EXCEL');
  assert.equal(refusal(minimalOds()), 'CSV_FILE_OPENDOCUMENT');
  assert.equal(refusal(minimalDocx()), 'CSV_FILE_NOT_TEXT');
  assert.equal(refusal(minimalXls('WordDocument')), 'CSV_FILE_NOT_TEXT');
  assert.equal(refusal(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])), 'CSV_FILE_NOT_TEXT');
  assert.equal(refusal(Buffer.from('name;notes\nAlpha;one\u0001two\n', 'utf8')), 'CSV_FILE_NOT_TEXT');

  // Tabs, CRLF, a form feed and a DOS end-of-file mark are text. So are the
  // Windows-1252 letters in 0x80-0x9F: the euro sign, the curly apostrophe, oe.
  const win = Buffer.concat([
    Buffer.from('name\tnotes\r\nR', 'ascii'),
    Buffer.from([0xe9]),
    Buffer.from('seau\tc', 'ascii'),
    Buffer.from([0x9c, 0x75, 0x72, 0x20, 0x92, 0x80, 0x0c]),
    Buffer.from('\r\n\x1a', 'latin1'),
  ]);
  assert.equal(refusal(win), null);
  assert.equal(decodeCsv(win).text.split('\r\n')[1], 'R\u00e9seau\tc\u0153ur \u2019\u20ac\f');

  const read = await readCsv(minimalXlsx(), schema('fr'));
  assert.deepEqual(read.fileErrors, [CSV_DECODE_MESSAGES.CSV_FILE_EXCEL]);
  assert.deepEqual(read.rawHeaders, []);
  assert.deepEqual(read.ignoredColumns, []);

  // The master-data importers answer 400 with the code the interface translates: with the imports
  // in CSV only, the "save as CSV" sentence; while they read workbooks, the sentence of the old format.
  await withImportXlsx(false, () => assert.rejects(
    readMasterDataFile({ file: minimalXls(), fields: ['name'], language: 'fr' }),
    (err: any) => err?.getStatus?.() === 400 && err.getResponse().code === 'CSV_FILE_EXCEL',
  ));
  await withImportXlsx(true, () => assert.rejects(
    readMasterDataFile({ file: minimalXls(), fields: ['name'], language: 'fr' }),
    (err: any) => err?.getStatus?.() === 400 && err.getResponse().code === 'XLSX_OLD_FORMAT',
  ));
  // An empty file too: the English sentence stays for API clients, the code is for the interface.
  for (const bytes of [Buffer.alloc(0), Buffer.from('  \n', 'utf8'), Buffer.from(';;\n', 'utf8')]) {
    await assert.rejects(
      readMasterDataFile({ file: bytes, fields: ['name'], language: 'fr' }),
      (err: any) => err?.getStatus?.() === 400
        && err.getResponse().code === 'CSV_FILE_EMPTY'
        && err.getResponse().message === 'The file is empty.',
    );
  }
}

async function testRoundTrip() {
  const headers = ['item_number', 'name', 'end_of_validity', 'notes', 'budget_2027'];
  for (const language of ['en', 'fr', 'de', 'es'] as const) {
    const row = ['007', 'Café, "nord"', formatCsvDate('2027-03-01', language), '=SUM(A1)', formatCsvAmount('12280.50', language)];
    const csv = writeCsv({ language, headers, rows: [row] });
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.ok(csv.includes("'-") === false);
    assert.ok(csv.includes("'=SUM(A1)"));
    if (language === 'en') assert.ok(csv.includes('2027-03-01') && csv.includes('12280.50') && csv.includes(','));
    if (language === 'fr' || language === 'es') assert.ok(csv.includes('01/03/2027') && csv.includes('12280,50') && csv.includes(';'));
    if (language === 'de') assert.ok(csv.includes('01.03.2027') && csv.includes('12280,50'));
    const negative = formatCsvAmount('-12280.50', language);
    assert.equal(negative.startsWith('-'), true);
    assert.ok(!writeCsv({ language, headers: ['budget_2027'], rows: [[negative]] }).includes("'-"));

    const read = await readCsv(csv, schema(language));
    assert.deepEqual(read.fileErrors, []);
    assert.deepEqual(read.headerErrors, []);
    assert.equal(read.rows[0].cells.item_number, '007');
    assert.equal(read.rows[0].cells.name, 'Café, "nord"');
    assert.equal(read.rows[0].cells.notes, '=SUM(A1)');
    assert.equal(valueOf(read.rows[0].amounts.budget_2027).cmp('12280.50'), 0);
    const date = read.rows[0].dates.end_of_validity;
    assert.equal(date.kind === 'date' && date.isoDate, '2027-03-01');
    if (language === 'en') assert.equal(read.dates, null);
    else {
      assert.equal(read.dates?.order, 'day-first');
      assert.equal(read.dates?.notice, dateOrderNotice('day-first'));
      assert.equal(read.fileErrors.length, 0);
    }
  }

  const template = writeCsv({ language: 'en', headers: ['name'], rows: [] });
  const readTemplate = await readCsv(template, { fields: ['name'], language: 'en' });
  assert.equal(readTemplate.rows.length, 0);
  assert.equal(readTemplate.columns[0].id, 'name');
  assert.deepEqual(readTemplate.fileErrors, []);
}

function testHeaderWithoutBom() {
  const headers = ['name', 'notes'];
  // By default the header line starts with a BOM, like writeCsv.
  assert.equal(writeCsvHeader('en', headers), '\uFEFFname,notes\n');
  assert.equal(writeCsvHeader('fr', headers, {}), '\uFEFFname;notes\n');
  assert.equal(writeCsvHeader('en', headers, { bom: true }), '\uFEFFname,notes\n');
  // `bom: false` writes the same line without it; quoting and the formula guard are unchanged.
  assert.equal(writeCsvHeader('en', headers, { bom: false }), 'name,notes\n');
  assert.equal(writeCsvHeader('en', ['=name', 'a,b'], { bom: false }), `'=name,"a,b"\n`);
  const rows = writeCsvRows({ language: 'en', headers, rows: [['Café', '=SUM(A1)']] });
  assert.equal(writeCsvHeader('en', headers, { bom: false }) + rows, "name,notes\nCafé,'=SUM(A1)\n");
  assert.equal(writeCsvHeader('en', headers) + rows, writeCsv({ language: 'en', headers, rows: [['Café', '=SUM(A1)']] }));
}

async function testRowCap() {
  const ok = ['name', ...Array.from({ length: 20_000 }, (_, index) => `n${index}`)].join('\n');
  const accepted = await readCsv(ok, { fields: ['name'], language: 'en' });
  assert.equal(accepted.rows.length, 20_000);
  assert.deepEqual(accepted.fileErrors, []);

  const over = ['name', ...Array.from({ length: 20_001 }, (_, index) => `n${index}`)].join('\n');
  const refused = await readCsv(over, { fields: ['name'], language: 'en' });
  assert.equal(refused.rows.length, 0);
  assert.deepEqual(refused.fileErrors, ['This file has more than 20,000 rows.']);
}

async function main() {
  testLanguageProfiles();
  testAmounts();
  testDates();
  testDateTimes();
  testCodes();
  testApiParserIsUntouched();
  await testHeaders();
  await testAmountConvention();
  await testDateOrderInAFile();
  await testDateConventionHint();
  await testAmountConventionHint();
  await testAmountConventionSwitch();
  await testMixedAndMissingHints();
  await testReadingShape();
  await testEncodingAndDamage();
  await testNotACsvFile();
  await testRoundTrip();
  testHeaderWithoutBom();
  await testRowCap();
  testHeaderMismatch();
  await testNoticeUnknown();
  await testCodedHeaderRefusals();
  await testCodedAmountHeaderRefusals();
  console.log('csv-sheet.spec: ok');
}

/** An unknown header the caller notices stays in the report and does not refuse the file. */
/**
 * A doubled column and an empty header are refusals the interface words (lot I6c of 26.12.1): the
 * doubled columns by their keys, which the screen names by their labels, however the file titles them.
 * A dimension column refused by its header is coded the same way (lot B4), by its code as the file
 * writes it, the interface having no entry for a dimension's key.
 */
async function testCodedHeaderRefusals() {
  const request = { fields: ['name', 'city'], fieldLabels: { name: { fr: 'Nom', en: 'Name' }, city: { fr: 'Ville', en: 'City' } }, language: 'fr' as const };
  const doubled = await readMasterDataFile({ ...request, file: Buffer.from('Nom;name;Ville;City\nAda;Ada;Paris;Paris\n') });
  assert.deepEqual(doubled.headerError, {
    row: 0, message: "Column 'name' appears twice. Column 'City' appears twice.", code: 'CSV_HEADER_DUPLICATE_COLUMN', params: { columns: 'name, city' },
  });
  const empty = await readMasterDataFile({ ...request, file: Buffer.from('Nom;;Ville\nAda;x;Paris\n') });
  assert.deepEqual(empty.headerError, { row: 0, message: 'A column header is empty.', code: 'CSV_HEADER_EMPTY' });
  // Two kinds at once: the reader's sentences, uncoded.
  const both = await readMasterDataFile({ ...request, file: Buffer.from('Nom;;Nom\nAda;x;Ada\n') });
  assert.equal(both.headerError?.code, undefined);

  const withDimensions = { ...request, dimensions: ['city'] };
  const unknown = await readMasterDataFile({ ...withDimensions, file: Buffer.from('name;analytics:nope\nAda;x\n') });
  assert.deepEqual(unknown.headerError, {
    row: 0, message: "Unknown dimension 'nope'.", code: 'CSV_HEADER_UNKNOWN_DIMENSION', params: { code: 'nope' },
  });
  const withoutCode = await readMasterDataFile({ ...withDimensions, file: Buffer.from('name;analytics:\nAda;x\n') });
  assert.deepEqual(withoutCode.headerError, { row: 0, message: 'A dimension column has no code.', code: 'CSV_HEADER_DIMENSION_NO_CODE' });
  const doubledDimension = await readMasterDataFile({ ...withDimensions, file: Buffer.from('name;analytics:city;analytics:city\nAda;x;y\n') });
  assert.deepEqual(doubledDimension.headerError, {
    row: 0, message: "Column 'analytics:city' appears twice.", code: 'CSV_HEADER_DUPLICATE_COLUMN', params: { columns: 'city' },
  });
}

/**
 * The refusals of an amount column are coded the same way (lot S2-2 of 26.12.2): each rule has its
 * code and the values its sentence names, the header as the file writes it, so that the screen words
 * them in its own language.
 */
async function testCodedAmountHeaderRefusals() {
  const request = { fields: ['name'], language: 'fr' as const, amounts: BUDGET_AMOUNT_COLUMNS };
  const read = (headers: string) => readMasterDataFile({ ...request, file: Buffer.from(`${headers}\nAda;1;2;3\n`) });

  const shortYear = await read('name;budget_27');
  assert.deepEqual(shortYear.headerError, {
    row: 0,
    message: "Column 'budget_27' is not a valid amount column. A year has four digits, for example budget_2027.",
    code: 'CSV_HEADER_AMOUNT_YEAR_DIGITS',
    params: { column: 'budget_27', example: 'budget_2027' },
  });

  const outOfRange = await read('name;budget_1899');
  assert.deepEqual(outOfRange.headerError, {
    row: 0,
    message: "Column 'budget_1899' is not a valid amount column. A year is 1900 to 2199.",
    code: 'CSV_HEADER_AMOUNT_YEAR_RANGE',
    params: { column: 'budget_1899', min: '1900', max: '2199' },
  });

  const badMonth = await read('name;budget_2027_13');
  assert.deepEqual(badMonth.headerError, {
    row: 0,
    message: "Column 'budget_2027_13' is not a valid amount column. A month is 01 to 12.",
    code: 'CSV_HEADER_AMOUNT_MONTH',
    params: { column: 'budget_2027_13' },
  });

  const typo = await read('name;bugdet_2027');
  assert.deepEqual(typo.headerError, {
    row: 0,
    message: "Column 'bugdet_2027' is not a valid amount column.",
    code: 'CSV_HEADER_AMOUNT_INVALID',
    params: { column: 'bugdet_2027' },
  });

  const doubled = await read('name;budget_2027;budget_2027');
  assert.deepEqual(doubled.headerError, {
    row: 0, message: "Column 'budget_2027' appears twice.", code: 'CSV_HEADER_DUPLICATE_COLUMN', params: { columns: 'budget_2027' },
  });

  const repeats = await read('name;budget_2027;planned_2027');
  assert.deepEqual(repeats.headerError, {
    row: 0, message: "Column 'planned_2027' repeats 'budget_2027'.", code: 'CSV_HEADER_AMOUNT_REPEATS', params: { column: 'planned_2027', previous: 'budget_2027' },
  });

  const both = await read('name;budget_2027;budget_2027_01');
  assert.deepEqual(both.headerError, {
    row: 0, message: 'A yearly total and months are both present for budget 2027.', code: 'CSV_HEADER_YEARLY_AND_MONTHS', params: { name: 'budget', year: '2027' },
  });
}

async function testNoticeUnknown() {
  const noticed = await readMasterDataFile({
    file: Buffer.from('name,headcount_2031\nAda,4\n'),
    fields: ['name'],
    language: 'en',
    noticeUnknown: (header) => /^headcount_\d{4}$/i.test(header),
  });
  assert.equal(noticed.headerError, null);
  assert.deepEqual(noticed.ignoredColumns, ['headcount_2031']);
  assert.equal(noticed.rows[0]?.cells.name, 'Ada');

  const refused = await readMasterDataFile({
    file: Buffer.from('name,headcount_2031,mystery\nAda,4,x\n'),
    fields: ['name'],
    language: 'en',
    noticeUnknown: (header) => /^headcount_\d{4}$/i.test(header),
  });
  assert.equal(refused.headerError?.code, 'CSV_HEADER_UNKNOWN_COLUMNS');
  assert.match(refused.headerError?.message ?? '', /mystery/);
  assert.doesNotMatch(refused.headerError?.message ?? '', /headcount_2031/);
  assert.equal(refused.rows.length, 0);

  // A file another tool wrote: what is not read is left out and named, and only a missing column refuses it.
  const request = { file: Buffer.from('Libelle,mystery,,Name\nAda,x,y,z\n'), fields: ['name', 'code'], fieldLabels: { name: { fr: 'Libellé' } }, keys: [['name']], language: 'en' as const };
  const lenient = await readMasterDataFile({ ...request, lenientHeaders: true });
  assert.deepEqual([lenient.headerError, lenient.ignoredColumns, lenient.rows[0]?.cells.name], [null, ['mystery', '#3', 'Name'], 'Ada']);
  assert.equal((await readMasterDataFile({ ...request, file: Buffer.from('code,mystery\nA,x\n'), lenientHeaders: true })).headerError?.code, 'CSV_HEADER_MISSING_COLUMNS');
  assert.ok((await readMasterDataFile(request)).headerError, 'any other file keeps its rules');
}

/** The header refusal names only the parts that apply, with a code per case for the interface. */
function testHeaderMismatch() {
  assert.equal(headerMismatchError([], []), null);
  assert.deepEqual(headerMismatchError(['name'], []), {
    row: 0, message: 'Header mismatch. Missing: name', code: 'CSV_HEADER_MISSING_COLUMNS', params: { missing: 'name', extra: '' },
  });
  assert.deepEqual(headerMismatchError([], ['label', 'notes']), {
    row: 0, message: 'Header mismatch. Extra: label, notes', code: 'CSV_HEADER_UNKNOWN_COLUMNS', params: { missing: '', extra: 'label, notes' },
  });
  assert.deepEqual(headerMismatchError(['name'], ['label']), {
    row: 0, message: 'Header mismatch. Missing: name, Extra: label', code: 'CSV_HEADER_MISMATCH', params: { missing: 'name', extra: 'label' },
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
