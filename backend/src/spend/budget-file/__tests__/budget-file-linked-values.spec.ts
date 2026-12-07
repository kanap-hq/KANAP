import * as assert from 'node:assert/strict';
import { readBudgetCsv } from '../interpret';
import { buildPreflight } from '../preflight';
import { emptyCatalog, type BudgetCatalog, type StoredLine } from '../types';
import type { LinkedValuesCatalog } from '../../../analytics/linked-values';

// The check of a budget file predicts the linked fields the load fills (lot B3 of 26.12.2), with the
// write gate's rule (`spend/item-linked-fill.ts`): a filled field is one of an updated line's
// changes; a field that keeps another value than its value expects is a warning, one per row, that
// never blocks the row. No database.

const LINKED: LinkedValuesCatalog = {
  fields: [
    {
      id: 'f-rb', field: 'run_build', axis_id: 'ax-orders', axis_name: 'Orders',
      target_axis_id: null, target_axis_name: null, target_axis_applies_to: null, target_axis_active: true,
    },
    {
      id: 'f-act', field: 'dimension', axis_id: 'ax-orders', axis_name: 'Orders',
      target_axis_id: 'ax-act', target_axis_name: 'Activity', target_axis_applies_to: null, target_axis_active: true,
    },
    // A second dimension carrying a value for the same field (Activity), with another value it expects.
    {
      id: 'f-act-region', field: 'dimension', axis_id: 'ax-region', axis_name: 'Region',
      target_axis_id: 'ax-act', target_axis_name: 'Activity', target_axis_applies_to: null, target_axis_active: true,
    },
  ],
  values: [
    {
      field_id: 'f-rb', category_id: 'o1', category_name: 'OI-100', run_build: 'run',
      target_category_id: null, target_category_name: null, target_category_applies_to: null, target_category_active: true,
    },
    {
      field_id: 'f-act', category_id: 'o1', category_name: 'OI-100', run_build: null,
      target_category_id: 'act-b', target_category_name: 'Projects', target_category_applies_to: null, target_category_active: true,
    },
    {
      field_id: 'f-act-region', category_id: 're1', category_name: 'Europe', run_build: null,
      target_category_id: 'act-r', target_category_name: 'Operations', target_category_applies_to: null, target_category_active: true,
    },
  ],
};

function catalog(): BudgetCatalog {
  return emptyCatalog({
    companies: [{ id: 'c1', name: 'Acme', coaId: 'chart', disabledAt: null }],
    accounts: [
      { id: 'a1', number: '6100', coaId: 'chart', disabledAt: null, nature: 'opex' },
      { id: 'a2', number: '2100', coaId: 'chart', disabledAt: null, nature: 'capex' },
    ],
    dimensions: [
      {
        code: 'orders', axisId: 'ax-orders', name: 'Orders', required: false, axisName: 'Orders',
        values: [{ id: 'o1', name: 'OI-100', disabledAt: null }, { id: 'o2', name: 'OI-200', disabledAt: null }],
      },
      {
        code: 'activity', axisId: 'ax-act', name: 'Activity', required: false, axisName: 'Activity',
        values: [
          { id: 'act-b', name: 'Projects', disabledAt: null }, { id: 'act-r', name: 'Operations', disabledAt: null },
          { id: 'act-d', name: 'Design', disabledAt: null },
        ],
      },
      {
        code: 'region', axisId: 'ax-region', name: 'Region', required: false, axisName: 'Region',
        values: [{ id: 're1', name: 'Europe', disabledAt: null }],
      },
    ],
    linkedValues: LINKED,
  });
}

/** BL-3, on OI-200 and Operations, without run or build. `held` replaces the value it holds on Activity. */
function stored(held?: { activity?: string; activityId?: string }): StoredLine {
  return {
    id: 'line-1', nature: 'opex', itemNumber: 3, legacyNumber: null, rowVersion: 1, name: 'Widget', description: null,
    companyId: 'c1', companyName: 'Acme', supplierId: null, supplierName: null, supplierErpId: null,
    accountId: 'a1', accountNumber: '6100', costCenterId: null, costCenterCode: null, costCenterPath: null,
    runBuild: null,
    analytics: { orders: 'OI-200', activity: held?.activity ?? 'Operations' },
    analyticsIds: { 'ax-orders': 'o2', 'ax-act': held?.activityId ?? 'act-r' },
    ownerItEmail: null, ownerBusinessEmail: null, projectNumber: null, currency: 'EUR', effectiveStart: '2026-01-01',
    endOfValidity: null, notes: null, versions: [],
  } as StoredLine;
}

const HEADER = 'nature,item_number,name,company_name,account_number,currency,run_build,analytics:orders,analytics:activity,analytics:region';

async function check(rows: string[], lines: StoredLine[] = []) {
  const read = await readBudgetCsv([HEADER, ...rows].join('\n'), { language: 'en', dimensionCodes: ['orders', 'activity', 'region'] });
  return buildPreflight({
    scope: 'opex', read, catalog: catalog(), stored: lines,
    names: lines.map((line) => ({ nature: line.nature, itemNumber: line.itemNumber, name: line.name, supplierId: line.supplierId, companyId: line.companyId })),
    createSuppliers: false, canCreateSuppliers: false, currentYear: 2026, labels: { run_build: 'Run or build' },
  }) as any;
}

// The warning names its fields as the file names them (`run_build`, `analytics:<code>`): the screen
// labels those keys with its own words, as it does for a changed column.
const linkedWarnings = (report: any) => (report.warnings.consistency as Array<{ line: number; code?: string; params?: Record<string, unknown> }>)
  .filter((warning) => warning.code === 'BUDGET_FILE_LINKED_VALUES_DIFFERENT')
  .map((warning) => [warning.line, warning.params?.fields]);

/** A new line takes the linked fields its row leaves blank; a field the row gives otherwise is a warning, not an error. */
async function testNewLines() {
  const filled = await check(['opex,,Fills,Acme,6100,EUR,,OI-100,,']);
  assert.equal(filled.ok, true, JSON.stringify(filled.errors));
  assert.deepEqual(linkedWarnings(filled), [], 'blank linked fields are filled, nothing to say');

  const given = await check(['opex,,Gives,Acme,6100,EUR,build,OI-100,Operations,']);
  assert.equal(given.ok, true, 'a linked field given otherwise never blocks the row');
  assert.deepEqual(linkedWarnings(given), [[2, ['run_build', 'analytics:activity']]], 'one warning per row, naming its fields by their file columns');
}

/** An updated line: the empty field filled is one of its changes; a held field that differs stays and is a warning. */
async function testUpdatedLine() {
  const report = await check(['opex,BL-3,Widget,Acme,6100,EUR,,OI-100,,'], [stored()]);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  const [updated] = report.changes.updatedLines;
  assert.deepEqual([...updated.fields].sort(), ['analytics:orders', 'run_build'], 'run or build is filled, the activity is not');
  assert.deepEqual(linkedWarnings(report), [[2, ['analytics:activity']]], 'the activity keeps Operations where OI-100 expects Projects');

  // The value the line already holds fills nothing: no change, no warning.
  const same = await check(['opex,BL-3,Widget,Acme,6100,EUR,,OI-200,,'], [stored()]);
  assert.deepEqual(same.changes.updatedLines, []);
  assert.deepEqual(linkedWarnings(same), []);
}

/** The same warning on a line of the other type: its row names the CAPEX account and its own nature. */
async function testCapexLine() {
  const report = await check(['capex,,Gives,Acme,2100,EUR,build,OI-100,Operations,']);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(report.changes.byNature?.created.capex, 1);
  assert.deepEqual(linkedWarnings(report), [[2, ['run_build', 'analytics:activity']]], 'a CAPEX line warns the same way');
}

/** Two values of the row that expect two different values in the same field: the check names the field once. */
async function testTwoValuesOneField() {
  const held = stored({ activity: 'Design', activityId: 'act-d' });
  const report = await check(['opex,BL-3,Widget,Acme,6100,EUR,,OI-100,,Europe'], [held]);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(linkedWarnings(report), [[2, ['analytics:activity']]], 'one name for the field, not one per value that expects it');
}

async function main() {
  await testNewLines();
  await testUpdatedLine();
  await testCapexLine();
  await testTwoValuesOneField();
  console.log('budget-file-linked-values.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
