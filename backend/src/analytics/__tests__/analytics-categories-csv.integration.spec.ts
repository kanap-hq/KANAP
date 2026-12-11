import 'dotenv/config';
import * as assert from 'node:assert/strict';
import dataSource from '../../data-source';
import { loadAnalyticsAxes } from '../analytics-axes.util';
import {
  context,
  csvFile,
  runSpecs,
  seedTenant,
  services,
  withRollback,
} from './analytics-test-helpers';

/** The row and English message of each report entry: these cases check the wording; the codes have their own specs. */
function plainErrors(errors: Array<{ row: number; message: string }>): Array<{ row: number; message: string }> {
  return errors.map(({ row, message }) => ({ row, message }));
}

// The values CSV (`axis_code;name;description;status;disabled_at;applies_to`):
// every row names its dimension (a blank code is a row error, a file without
// the column is refused), an unknown code or a disabled dimension is a row error, a dry run writes nothing, the whole file
// is checked before any write, and an export imported back is all unchanged.
// The optional `applies_to` column: absent keeps what is stored, blank clears
// it, another word or the type the dimension excludes is a row error.

const HEADER = 'axis_code;name;description;status;disabled_at';
/** The input files below stay `;` (a `;` file still loads); an English export is `,`-separated now. */
const EXPORT_HEADER = [...HEADER.split(';'), 'applies_to'].join(',');

async function count(tenantId: string, runner: { query: (sql: string, params: unknown[]) => Promise<any> }) {
  const [row] = await runner.query(
    `SELECT (SELECT count(*)::int FROM analytics_categories WHERE tenant_id = $1) AS values,
            (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1) AS audit`,
    [tenantId],
  );
  return { values: row.values as number, audit: row.audit as number };
}

async function testImportRules() {
  await withRollback(async (runner) => {
    const tenantId = await seedTenant(runner, 'csv');
    const { axes, values, csv } = services(runner.manager);
    const ctx = context(runner.manager, tenantId);
    const pool = await axes.create({ code: 'cost_pool', name: 'Cost pool' }, ctx);
    const nature = await axes.create({ code: 'nature', name: 'Nature' }, ctx);
    await axes.create({ code: 'retired', name: 'Retired', status: 'disabled' }, ctx);

    // Row errors: the whole file is refused and nothing is written, even without dry run.
    const before = await count(tenantId, runner);
    const refused = await csv.importCsv({
      file: csvFile([
        HEADER,
        ';Licences;Software;enabled;',
        'unknown;Lost;;enabled;',
        'retired;Late;;enabled;',
        'nature;Hardware;;maybe;',
        'NATURE;Services;;enabled;',
        'nature;services;;enabled;',
        ';;No name;enabled;',
      ].join('\n')),
      dryRun: false,
    }, ctx);
    assert.equal(refused.ok, false);
    assert.deepEqual(plainErrors(refused.errors), [
      { row: 2, message: 'Name the dimension of the value in axis_code.' },
      { row: 3, message: "Unknown dimension 'unknown'." },
      { row: 4, message: 'The Retired dimension is disabled. Enable it or leave it out.' },
      { row: 5, message: "Invalid status 'maybe'. Use 'enabled' or 'disabled'." },
      { row: 7, message: 'services is already on row 6.' },
      { row: 8, message: 'Name the dimension of the value in axis_code.' },
      { row: 8, message: 'Name is required.' },
    ]);
    assert.deepEqual(refused.errors.map(({ code, params }) => [code, params]), [
      ['CSV_VALUE_REQUIRED', undefined],
      ['CSV_REFERENCE_NOT_FOUND', { value: 'unknown' }],
      ['CSV_DIMENSION_DISABLED', { name: 'Retired' }],
      ['CSV_ENUM_INVALID', { value: 'maybe', allowed: 'enabled, disabled' }],
      ['CSV_DUPLICATE_KEY', { columns: 'axis_code, name', firstRow: 6 }],
      ['CSV_VALUE_REQUIRED', undefined],
      ['CSV_VALUE_REQUIRED', undefined],
    ]);
    assert.equal(refused.errors[0].column, 'axis_code', 'the blank code is an error of its column');
    assert.deepEqual(await count(tenantId, runner), before, 'a refused file writes nothing');

    // Dry run of a clean file: counts, no write.
    const file = [
      HEADER,
      'cost_pool;Licences;Software;enabled;',
      'nature;Hardware;;enabled;',
      'nature;Other;;disabled;',
      'COST_POOL;Other;In the cost pool;enabled;',
    ].join('\n');
    const dry = await csv.importCsv({ file: csvFile(file), dryRun: true }, ctx);
    assert.deepEqual(
      { ok: dry.ok, dryRun: dry.dryRun, total: dry.total, inserted: dry.inserted, updated: dry.updated, unchanged: dry.unchanged },
      { ok: true, dryRun: true, total: 4, inserted: 4, updated: 0, unchanged: 0 },
    );
    assert.deepEqual(await count(tenantId, runner), before, 'a dry run writes nothing');

    const loaded = await csv.importCsv({ file: csvFile(file), dryRun: false }, ctx);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.inserted, 4);
    const stored = await runner.query(
      `SELECT c.name, c.description, c.status::text AS status, a.code
         FROM analytics_categories c JOIN analytics_axes a ON a.id = c.axis_id AND a.tenant_id = c.tenant_id
        WHERE c.tenant_id = $1 ORDER BY a.code, c.name`,
      [tenantId],
    );
    assert.deepEqual(stored.map((row: any) => [row.code, row.name, row.description, row.status]), [
      ['cost_pool', 'Licences', 'Software', 'enabled'],
      ['cost_pool', 'Other', 'In the cost pool', 'enabled'],
      ['nature', 'Hardware', null, 'enabled'],
      ['nature', 'Other', null, 'disabled'],
    ]);
    const licences = (await values.list({ axis_id: pool.id }, ctx)).items.find((item) => item.name === 'Licences');
    assert.ok(licences, 'the code names the dimension');

    // Matches on (dimension, name) case-insensitively; an absent column keeps what is stored.
    const update = await csv.importCsv({
      file: csvFile(['axis_code;name;status', 'nature;HARDWARE;disabled', 'cost_pool;licences;enabled'].join('\n')),
      dryRun: false,
    }, ctx);
    assert.deepEqual([update.ok, update.inserted, update.updated, update.unchanged], [true, 0, 1, 1]);
    // The report says which stored value each row matched when the case differs.
    assert.deepEqual((update as any).warnings?.map((w: any) => [w.row, w.code, w.params]), [
      [2, 'CSV_NAME_MATCHED_CASE', { name: 'HARDWARE', stored: 'Hardware' }],
      [3, 'CSV_NAME_MATCHED_CASE', { name: 'licences', stored: 'Licences' }],
    ]);
    const [hardware] = await runner.query(
      `SELECT name, status::text AS status FROM analytics_categories WHERE tenant_id = $1 AND axis_id = $2 AND lower(name) = 'hardware'`,
      [tenantId, nature.id],
    );
    assert.deepEqual([hardware.name, hardware.status], ['Hardware', 'disabled'], 'the stored name is kept, the status follows the file');
    const [licencesRow] = await runner.query(
      `SELECT description FROM analytics_categories WHERE tenant_id = $1 AND name = 'Licences'`,
      [tenantId],
    );
    assert.equal(licencesRow.description, 'Software', 'an absent description column keeps the stored one');

    // Header rules.
    const badHeader = await csv.importCsv({ file: csvFile('axis_code;label\nnature;x\n'), dryRun: true }, ctx);
    assert.deepEqual(badHeader.errors, [{
      row: 0,
      message: 'Header mismatch. Missing: name, Extra: label',
      code: 'CSV_HEADER_MISMATCH',
      params: { missing: 'name', extra: 'label' },
    }]);
    // The dimension column is required: a file without it is refused, whatever its rows.
    const noCode = await csv.importCsv({ file: csvFile('name;description\nLicences;Software\n'), dryRun: false }, ctx);
    assert.equal(noCode.ok, false);
    assert.deepEqual(noCode.errors.map(({ row, code, params }) => [row, code, params]), [
      [0, 'CSV_HEADER_MISSING_COLUMNS', { missing: 'axis_code', extra: '' }],
    ]);
  });
}

async function testExportImportRoundTrip() {
  await withRollback(async (runner) => {
    const tenantId = await seedTenant(runner, 'csv-roundtrip');
    const { axes, values, csv } = services(runner.manager);
    const ctx = context(runner.manager, tenantId);
    const pool = await axes.create({ code: 'cost_pool', name: 'Cost pool' }, ctx);
    const nature = await axes.create({ code: 'nature', name: 'Nature' }, ctx);
    await values.create({ axis_id: pool.id, name: 'Licences', description: 'Software; with a semicolon' }, null, ctx);
    await values.create({ axis_id: pool.id, name: 'Other' }, null, ctx);
    await values.create({ axis_id: nature.id, name: 'Other', status: 'disabled' }, null, ctx);
    await values.create({ axis_id: nature.id, name: '=Formula', disabled_at: '2031-06-30', applies_to: 'capex' }, null, ctx);
    // A disabled dimension's values are exported too and must come back unchanged.
    const retired = await axes.create({ code: 'retired', name: 'Retired' }, ctx);
    await values.create({ axis_id: retired.id, name: 'Legacy', description: 'Kept as it is' }, null, ctx);
    await axes.update(retired.id, { status: 'disabled' }, ctx);

    const template = await csv.exportCsv('template', ctx);
    assert.equal(template.filename, 'analytics_values_template.csv');
    assert.equal(template.content.replace('﻿', '').trim(), EXPORT_HEADER);

    const exported = await csv.exportCsv('data', ctx);
    assert.equal(exported.filename, 'analytics_values.csv');
    const lines = exported.content.replace('﻿', '').trim().split('\n');
    assert.equal(lines[0], EXPORT_HEADER);
    assert.equal(lines.length, 6, 'every value, disabled ones and disabled dimensions included');
    assert.ok(lines[1].startsWith('cost_pool,'), 'the dimensions in their order');
    assert.ok(lines.some((line) => line.includes('Formula') && line.endsWith(',capex')), `applies_to is exported last (${lines.join(' / ')})`);

    const before = await count(tenantId, runner);
    const result = await csv.importCsv({ file: csvFile(exported.content), dryRun: false }, ctx);
    assert.deepEqual(
      [result.ok, result.total, result.inserted, result.updated, result.unchanged, result.errors],
      [true, 5, 0, 0, 5, []],
    );
    assert.deepEqual(await count(tenantId, runner), before, 'unchanged rows write no audit row');

    // In the disabled dimension an edit or a new value is still refused, and the file writes nothing.
    const edited = await csv.importCsv({
      file: csvFile([HEADER, 'retired;Legacy;Changed;enabled;', 'retired;Newcomer;;enabled;', 'cost_pool;Other;Changed too;enabled;'].join('\n')),
      dryRun: false,
    }, ctx);
    assert.equal(edited.ok, false);
    assert.deepEqual(plainErrors(edited.errors), [
      { row: 2, message: 'The Retired dimension is disabled. Enable it or leave it out.' },
      { row: 3, message: 'The Retired dimension is disabled. Enable it or leave it out.' },
    ]);
    assert.deepEqual(await count(tenantId, runner), before);
  });
}

async function testNoDimensionYet() {
  await withRollback(async (runner) => {
    // A tenant inserted raw has no dimension: a row names one it lacks or none, and the file creates nothing.
    const tenantId = await seedTenant(runner, 'csv-empty');
    const { csv } = services(runner.manager);
    const ctx = context(runner.manager, tenantId);
    const file = csvFile(`${HEADER}\n;Licences;;;\ncost_pool;Services;;;\n`);
    for (const dryRun of [true, false]) {
      const result = await csv.importCsv({ file, dryRun }, ctx);
      assert.equal(result.ok, false);
      assert.deepEqual(result.errors.map(({ row, column, code }) => [row, column, code]), [
        [2, 'axis_code', 'CSV_VALUE_REQUIRED'],
        [3, 'axis_code', 'CSV_REFERENCE_NOT_FOUND'],
      ], `dry run ${dryRun}`);
    }
    assert.deepEqual(await loadAnalyticsAxes(runner.manager, tenantId), [], 'no dimension created');
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM analytics_categories WHERE tenant_id = $1`, [tenantId]);
    assert.equal(n, 0);
  });
}

async function testEndOfValidityFormat() {
  await withRollback(async (runner) => {
    const tenantId = await seedTenant(runner, 'csv-date');
    const { axes, csv } = services(runner.manager);
    const ctx = context(runner.manager, tenantId);
    await axes.create({ code: 'nature', name: 'Nature' }, ctx);
    const message = (value: string) => `Invalid disabled_at '${value}'. Use a date such as 2027-12-31 or 31/12/2027.`;
    // C4 replaced the interim ISO-only rule: a local day is read under the file's
    // order, and only a file that shows no evidence asks the screen's language.
    const local = await csv.importCsv({
      file: csvFile([
        HEADER,
        'nature;Day first;;;31/12/2027',
        'nature;Settled by the file;;;01/03/2027',
      ].join('\n') + '\n'),
      dryRun: false,
    }, ctx);
    assert.equal(local.ok, true, JSON.stringify(local.errors));
    assert.equal(local.notices.dates, null, '31/12/2027 settles the order, so no notice');
    const localRows = await runner.query(
      `SELECT name, disabled_at FROM analytics_categories WHERE tenant_id = $1 ORDER BY name`,
      [tenantId],
    );
    assert.deepEqual(
      localRows.map((row: { name: string; disabled_at: Date }) => [row.name, new Date(row.disabled_at).toISOString()]),
      [['Day first', '2027-12-31T12:00:00.000Z'], ['Settled by the file', '2027-03-01T12:00:00.000Z']],
    );

    const ambiguous = await csv.importCsv({
      file: csvFile([HEADER, 'nature;Ambiguous;;;01/03/2027'].join('\n') + '\n'),
      dryRun: false,
    }, ctx);
    assert.equal(ambiguous.ok, true, JSON.stringify(ambiguous.errors));
    assert.equal(ambiguous.notices.dates, 'Dates read month first: 01/03/2027 is January 3.');
    const [ambiguousRow] = await runner.query(
      `SELECT disabled_at FROM analytics_categories WHERE tenant_id = $1 AND name = 'Ambiguous'`,
      [tenantId],
    );
    assert.equal(new Date(ambiguousRow.disabled_at).toISOString(), '2027-01-03T12:00:00.000Z', 'English reads 01/03/2027 as January 3');

    // `-` clears a detail that allows it, never an end of validity; an unreadable cell stays a row error.
    const refused = await csv.importCsv({
      file: csvFile([
        HEADER,
        'nature;Dash;;;-',
        'nature;Junk;;;not-a-date',
      ].join('\n') + '\n'),
      dryRun: false,
    }, ctx);
    assert.equal(refused.ok, false);
    assert.deepEqual(plainErrors(refused.errors), [
      { row: 2, message: message('-') },
      { row: 3, message: message('not-a-date') },
    ]);
    const [refusedCount] = await runner.query(
      `SELECT count(*)::int AS n FROM analytics_categories WHERE tenant_id = $1 AND name = ANY($2::text[])`,
      [tenantId, ['Dash', 'Junk']],
    );
    assert.equal(refusedCount.n, 0);

    // A blank status skips the "enabled, but the date has passed" check, so the case still passes after 2027-03-01.
    const accepted = await csv.importCsv({
      file: csvFile([
        HEADER,
        'nature;Bare day;;;2027-03-01',
        'nature;Timestamp;;;2027-03-01T15:04:05.000Z',
      ].join('\n') + '\n'),
      dryRun: false,
    }, ctx);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.errors));
    const rows = await runner.query(
      `SELECT name, disabled_at FROM analytics_categories WHERE tenant_id = $1 AND name = ANY($2::text[]) ORDER BY name`,
      [tenantId, ['Bare day', 'Timestamp']],
    );
    assert.deepEqual(
      rows.map((row: { name: string; disabled_at: Date }) => [row.name, new Date(row.disabled_at).toISOString()]),
      [['Bare day', '2027-03-01T12:00:00.000Z'], ['Timestamp', '2027-03-01T15:04:05.000Z']],
    );
  });
}

async function testAppliesToColumn() {
  await withRollback(async (runner) => {
    const tenantId = await seedTenant(runner, 'csv-applies');
    const { axes, values, csv } = services(runner.manager);
    const ctx = context(runner.manager, tenantId);
    const nature = await axes.create({ code: 'nature', name: 'Nature', applies_to: 'opex' }, ctx);
    const both = await axes.create({ code: 'both', name: 'Both' }, ctx);
    const saas = await values.create({ axis_id: both.id, name: 'Abonnements SaaS', applies_to: 'opex' }, null, ctx);
    const hardware = await values.create({ axis_id: both.id, name: 'Matériel', applies_to: 'capex' }, null, ctx);
    const licences = await values.create({ axis_id: both.id, name: 'Licences' }, null, ctx);
    const stored = async () => new Map(
      (await runner.query(`SELECT id, applies_to FROM analytics_categories WHERE tenant_id = $1`, [tenantId]))
        .map((row: { id: string; applies_to: string | null }) => [row.id, row.applies_to]),
    );

    // An absent column keeps what is stored, on an update and on a row that changes nothing else.
    const absent = await csv.importCsv({
      file: csvFile([HEADER, 'both;Abonnements SaaS;Edited;enabled;', 'both;Matériel;;enabled;'].join('\n')),
      dryRun: false,
    }, ctx);
    assert.deepEqual([absent.ok, absent.updated, absent.unchanged], [true, 1, 1], JSON.stringify(absent.errors));
    let byId = await stored();
    assert.equal(byId.get(saas.id), 'opex', 'an absent column keeps the stored value');
    assert.equal(byId.get(hardware.id), 'capex');

    // Row errors: an invalid word, and the type the dimension excludes (on a new value and an update).
    const refused = await csv.importCsv({
      file: csvFile([
        `${HEADER};applies_to`,
        'both;Licences;;;;both',
        'nature;Serveurs;;;;capex',
        'nature;Run;;;;opex',
      ].join('\n')),
      dryRun: false,
    }, ctx);
    assert.equal(refused.ok, false);
    assert.deepEqual(plainErrors(refused.errors), [
      { row: 2, message: "Invalid applies_to 'both'. Use 'opex', 'capex' or leave it empty." },
      { row: 3, message: 'The Nature dimension is for OPEX lines only.' },
    ]);
    assert.deepEqual(refused.errors[1].code, 'CSV_DIMENSION_APPLIES_TO');
    assert.deepEqual(refused.errors[1].params, { nature: 'OPEX', name: 'Nature' });
    assert.equal((await stored()).get(licences.id), null, 'a refused file writes nothing');

    // A blank cell clears it; a value is read in any case; a redundant restriction is accepted.
    const loaded = await csv.importCsv({
      file: csvFile([
        `${HEADER};applies_to`,
        'both;Abonnements SaaS;Edited;enabled;;',
        'both;Licences;;enabled;;CAPEX',
        'both;Matériel;;enabled;;capex',
        'nature;Run;;enabled;;opex',
      ].join('\n')),
      dryRun: false,
    }, ctx);
    assert.deepEqual([loaded.ok, loaded.inserted, loaded.updated, loaded.unchanged], [true, 1, 2, 1], JSON.stringify(loaded.errors));
    byId = await stored();
    assert.equal(byId.get(saas.id), null, 'a blank cell clears it');
    assert.equal(byId.get(licences.id), 'capex');
    assert.equal(byId.get(hardware.id), 'capex');
    const [run] = await runner.query(
      `SELECT applies_to FROM analytics_categories WHERE tenant_id = $1 AND axis_id = $2 AND name = 'Run'`,
      [tenantId, nature.id],
    );
    assert.equal(run.applies_to, 'opex');
    const [audit] = await runner.query(
      `SELECT before_json, after_json FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'analytics_categories' AND record_id = $2 AND action = 'update'
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [tenantId, licences.id],
    );
    assert.deepEqual([audit.before_json.applies_to, audit.after_json.applies_to], [null, 'capex'], 'the import is audited');

    // Export, then import back: all unchanged, the column round-trips.
    const exported = await csv.exportCsv('data', ctx);
    const result = await csv.importCsv({ file: csvFile(exported.content), dryRun: false }, ctx);
    assert.deepEqual([result.ok, result.updated, result.unchanged], [true, 0, 4], JSON.stringify(result.errors));
    assert.deepEqual(await stored(), byId);
  });
}

void dataSource;

runSpecs('analytics-categories-csv.integration.spec', [
  testImportRules,
  testExportImportRoundTrip,
  testNoDimensionYet,
  testEndOfValidityFormat,
  testAppliesToColumn,
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
