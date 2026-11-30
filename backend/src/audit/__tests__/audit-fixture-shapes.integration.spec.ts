// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { AllocationCalculatorService } from '../../spend/allocation-calculator.service';
import { SpendBudgetOperationsService } from '../../spend/spend-budget-operations.service';
import {
  amountsService,
  budgetOperations,
  captureAudit,
  FRANCE_218_2026,
  inRolledBackTransaction,
  period,
  realFreeze,
  runSpecs,
  seedCalendar,
  seedLine,
  seedTenant,
  type AuditEntry,
} from '../../spend/__tests__/round-inputs.fixtures';
import { seedTypeChangeLine, seedTypeChangeWorld, typeChangeService } from '../../spend/__tests__/budget-line-type-change.fixtures';
import { AUDIT_PAYLOADS_FIXTURE, caseForm, distinctCases, type FixtureCase, fixtureText, keptIds, readAuditFixture, storedCase } from './audit-fixture-forms';

/**
 * The web app's audit detail coverage test reads the payloads of `audit-object-payloads.json`
 * (`frontend/src/lib/audit/__fixtures__`). For the tables below, the fixture's cases are what the
 * real writers write: this spec runs them through the services the routes call (a column's costed
 * lines written and rewritten, the column copy, clearing and allocation copy of each nature's
 * routes, the "Copy budget columns" and "Reset a column" of Budget administration, which tag
 * their rows with the run, and a CAPEX line changed to OPEX in place) and compares the form of every entry they write
 * (each key, each type, the lists' elements, whether a rewritten list keeps its ids) with the form
 * of the fixture's cases. A form a writer writes and the fixture lacks, or a form of the fixture no
 * writer writes, fails here. `WRITE_AUDIT_FIXTURE_SHAPES=1` writes the writers' entries into the
 * fixture for these tables (one case per form).
 */

const YEAR = 2031;

/** Each audit call site, as the fixture names its writer (`<file>#<function that writes it>`, checked by audit-writer-anchors.spec.ts). A row of a "Copy budget columns" run carries its tag (`budget-copy.ts`). */
const tagged = (entry: AuditEntry) => !!entry.after?.budgetCopy;
const WRITERS: Array<{ table: string; writer: string; matches: (entry: AuditEntry) => boolean }> = [
  { table: 'spend_round_inputs', writer: 'spend/round-inputs.util.ts#saveRoundInput', matches: (entry) => entry.action !== 'delete' },
  { table: 'spend_round_inputs', writer: 'spend/round-inputs.util.ts#deleteRoundInput', matches: (entry) => entry.action === 'delete' },
  { table: 'spend_items', writer: 'spend/budget-column-operations.ts#writeColumnCopyRun', matches: (entry) => entry.after?.operation === 'budget_column_copy' && !tagged(entry) },
  { table: 'spend_items', writer: 'spend/budget-copy.ts#copyBudget', matches: (entry) => entry.after?.operation === 'budget_column_copy' && tagged(entry) },
  { table: 'spend_items', writer: 'spend/budget-column-operations.ts#clearBudgetColumn', matches: (entry) => entry.after?.operation === 'budget_column_clear' },
  { table: 'spend_items', writer: 'spend/budget-line-type-change.service.ts#BudgetLineTypeChangeService.changeInPlace', matches: (entry) => entry.after?.operation === 'change_type' && !entry.after?.successor_id },
  { table: 'spend_items', writer: 'spend/budget-line-type-change.service.ts#BudgetLineTypeChangeService.changeFromYear', matches: (entry) => entry.after?.operation === 'change_type' && !!entry.after?.successor_id },
  { table: 'capex_items', writer: 'spend/budget-line-type-change.service.ts#BudgetLineTypeChangeService.changeFromYear', matches: (entry) => entry.after?.operation === 'change_type' && !!entry.after?.predecessor_id },
  // A year's version that a copy creates (the column copy here; the allocation copy writes the same entry).
  { table: 'spend_versions', writer: 'spend/budget-column-operations.ts#createBudgetVersion', matches: (entry) => entry.action === 'create' },
  { table: 'spend_versions', writer: 'spend/budget-allocation-operations.ts#runAllocationCopy', matches: (entry) => entry.after?.operation === 'allocation_copy' && !tagged(entry) },
  { table: 'spend_versions', writer: 'spend/budget-copy.ts#copyBudget', matches: (entry) => entry.after?.operation === 'allocation_copy' && tagged(entry) },
  { table: 'spend_allocations', writer: 'spend/budget-allocation-operations.ts#runAllocationCopy', matches: (entry) => entry.after?.operation === 'allocation_copy' && !tagged(entry) },
  { table: 'spend_allocations', writer: 'spend/budget-copy.ts#copyBudget', matches: (entry) => entry.after?.operation === 'allocation_copy' && tagged(entry) },
];
const HELD_TABLES = [...new Set(WRITERS.map((writer) => writer.table))];

type Case = FixtureCase;

/** The entries the writers write, as the log stores them (through JSON), each named by its writer. */
async function writtenCases(): Promise<Map<string, Case[]>> {
  const audit = captureAudit();
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'audit-shapes');
    const calendarId = await seedCalendar(runner, tenantId, { code: 'FR', name: 'France', days_by_year: { [YEAR]: FRANCE_218_2026 } });
    const { versionId } = await seedLine(runner, 'opex', tenantId, YEAR);
    // A person of the workspace writes, as on the screens.
    const [role] = await runner.query(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
       VALUES ($1, 'Shapes role', 'Audit shapes role', false, false, now(), now()) RETURNING id`,
      [tenantId],
    );
    const [{ id: userId }] = await runner.query(
      `INSERT INTO users (tenant_id, role_id, email, first_name, last_name, status) VALUES ($1, $2, 'ava.shapes@audit-shapes.example', 'Ava', 'Shapes', 'enabled') RETURNING id`,
      [tenantId, role.id],
    );
    const write = (body: Record<string, unknown>) => amountsService('opex', audit).bulkUpsert(versionId, body, userId, { manager: runner.manager });
    const line = (label: string, quantity: string, overrides: Record<string, unknown> = {}) => ({
      label, quantity_unit: 'people', quantity, unit_price: '400', price_basis: 'per_day', frequency: 'per_month',
      days_per_month: null, period_start: `${YEAR}-01-01`, period_end: `${YEAR}-12-31`, working_day_profile_id: calendarId, ...overrides,
    });
    const ops = line('Ops', '1', { quantity_unit: 'pieces', unit_price: '200', price_basis: 'per_piece', working_day_profile_id: null });

    // A hand edit, a spread, the costed lines, then one line's quantity changed (the writer rewrites them all).
    await write({ kind: 'monthly', year: YEAR, months: [{ period: period(2, YEAR), planned: 1000 }] });
    await write({ kind: 'annual', year: YEAR, totals: { planned: '150000' } });
    await write({ kind: 'lines', year: YEAR, measure: 'planned', lines: [line('Dev', '2'), ops] });
    await write({ kind: 'lines', year: YEAR, measure: 'planned', lines: [line('Dev', '3'), ops] });

    // A column copy within the year (the lines recomputed), and to the next year, whose calendar has no days.
    const operations = budgetOperations('opex', audit);
    const copy = (op: Record<string, unknown>) => operations.copyBudgetColumn({ overwrite: true, dryRun: false, acceptCalendarChanges: true, ...op }, userId, { manager: runner.manager });
    await copy({ sourceYear: YEAR, sourceColumn: 'budget', destinationYear: YEAR, destinationColumn: 'landing', percentageIncrease: '20' });
    await copy({ sourceYear: YEAR, sourceColumn: 'budget', destinationYear: YEAR + 1, destinationColumn: 'budget', percentageIncrease: '0' });
    await operations.clearBudgetColumn({ year: YEAR, column: 'landing' }, userId, { manager: runner.manager });

    // An allocation copy to the next year: the destination takes the source's method and its allocations.
    const [{ id: companyId }] = await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Shapes company', 'FR', 'Lyon') RETURNING id`,
      [tenantId],
    );
    await runner.query(`UPDATE spend_versions SET allocation_method = 'manual_pct' WHERE id = $1`, [versionId]);
    await runner.query(
      `INSERT INTO spend_allocations (tenant_id, version_id, company_id, allocation_pct, is_system_generated) VALUES ($1, $2, $3, 100, false)`,
      [tenantId, versionId, companyId],
    );
    const calculator = new AllocationCalculatorService(undefined as any, undefined as any, undefined as any, undefined as any);
    const service = new SpendBudgetOperationsService(undefined as any, undefined as any, undefined as any, undefined as any, audit as any, realFreeze() as any, calculator);
    await service.copyAllocations({ sourceYear: YEAR, destinationYear: YEAR + 1, overwrite: true, dryRun: false }, userId, { manager: runner.manager });

    // "Copy budget columns" and "Reset a column" of Budget administration, on all lines: the
    // destination back on the default method without allocations, so the copy changes both again.
    await runner.query(`UPDATE spend_versions SET allocation_method = 'default' WHERE tenant_id = $1 AND budget_year = $2`, [tenantId, YEAR + 1]);
    await runner.query(
      `DELETE FROM spend_allocations WHERE tenant_id = $1 AND version_id IN (SELECT id FROM spend_versions WHERE tenant_id = $1 AND budget_year = $2)`,
      [tenantId, YEAR + 1],
    );
    const run = await service.copyBudget({
      scope: 'all', sourceYear: YEAR, destinationYear: YEAR + 1, allocations: true, overwrite: true,
      amounts: { sourceColumn: 'budget', destinationColumn: 'forecast', percentageIncrease: 5, acceptCalendarChanges: true },
    }, userId, { manager: runner.manager });
    assert.equal(run.success, true, `the copy ran: ${JSON.stringify(run).slice(0, 600)}`);
    await service.clearBudgetColumns({ scope: 'all', year: YEAR + 1, column: 'forecast' }, userId, { manager: runner.manager });

    // A CAPEX line changed to OPEX in place, through the service the "Change type" route calls.
    const world = await seedTypeChangeWorld(runner, tenantId);
    const capexLine = await seedTypeChangeLine(runner, world, { nature: 'capex', itemNumber: 9301, cpx: 9301, accountId: world.accounts.capex });
    const [{ row_version: rowVersion }] = await runner.query(`SELECT row_version FROM spend_items WHERE id = $1`, [capexLine.id]);
    await typeChangeService(runner, audit).change('capex', capexLine.id, { row_version: Number(rowVersion), reason: 'Rented, no longer bought' }, userId, { manager: runner.manager, tenantId });
    // An OPEX line changed to CAPEX from a year: the old line names its successor, the new line its
    // predecessor and what was copied to it.
    const opexLine = await seedTypeChangeLine(runner, world, { nature: 'opex', itemNumber: 9500 });
    // The new line takes the next number of the workspace: past the lines seeded by number.
    await runner.query(
      `INSERT INTO item_sequences (tenant_id, entity_type, next_val) VALUES ($1, 'spend', 9600)
       ON CONFLICT (tenant_id, entity_type) DO UPDATE SET next_val = 9600`,
      [tenantId],
    );
    const [{ row_version: opexVersion }] = await runner.query(`SELECT row_version FROM spend_items WHERE id = $1`, [opexLine.id]);
    await typeChangeService(runner, audit).change('opex', opexLine.id, {
      row_version: Number(opexVersion), from_year: 2026, account_id: world.accounts.capex,
      analytics_values: { [world.requiredAxis.id]: world.requiredAxis.first }, reason: 'Capitalised',
    }, userId, { manager: runner.manager, tenantId });
  });

  const out = new Map<string, Case[]>(HELD_TABLES.map((table) => [table, []]));
  for (const entry of audit.entries) {
    if (!out.has(entry.table)) continue;
    const writers = WRITERS.filter((writer) => writer.table === entry.table && writer.matches(entry));
    assert.equal(writers.length, 1, `${entry.table} ${entry.action}: one writer of this spec's list writes it`);
    out.get(entry.table)!.push(storedCase(writers[0].writer, entry));
  }
  return out;
}

async function testFixtureCasesHaveTheWritersForms() {
  const written = await writtenCases();
  for (const writer of WRITERS) {
    assert.ok(written.get(writer.table)!.some((item) => item.writer === writer.writer), `${writer.writer}: the spec makes it write`);
  }
  // The costed lines a writer rewrites come back with new ids: the detail matches them by place.
  const rewritten = written.get('spend_round_inputs')!.find((item) => (item.before as any)?.lines?.length && (item.after as any)?.lines?.length);
  assert.ok(rewritten, 'a rewrite of the lines');
  assert.deepEqual(keptIds(rewritten.before, rewritten.after), { lines: false }, 'the writer gives the rewritten lines new ids');

  const fixture = readAuditFixture();
  if (process.env.WRITE_AUDIT_FIXTURE_SHAPES === '1') {
    for (const table of HELD_TABLES) fixture[table] = distinctCases(written.get(table)!);
    fs.writeFileSync(AUDIT_PAYLOADS_FIXTURE, fixtureText(fixture));
  }
  for (const table of HELD_TABLES) {
    const writes = new Set(written.get(table)!.map(caseForm));
    const held = new Set((fixture[table] ?? []).map(caseForm));
    assert.deepEqual([...held].filter((item) => !writes.has(item)), [], `${table}: fixture cases of a form no writer writes`);
    assert.deepEqual([...writes].filter((item) => !held.has(item)), [], `${table}: forms the writers write that the fixture lacks`);
  }
}

async function testFormsSeeWhatTheyMustSee() {
  const base = { writer: 'x.ts:1', action: 'update' };
  const lines = (ids: string[]) => ({ lines: ids.map((id) => ({ id, quantity: '2' })) });
  // Kept ids and new ids are two forms; a missing key, a type and an element's key too.
  assert.notEqual(caseForm({ ...base, before: lines(['a']), after: lines(['a']) }), caseForm({ ...base, before: lines(['a']), after: lines(['b']) }));
  assert.notEqual(caseForm({ ...base, before: {}, after: lines(['a']) }), caseForm({ ...base, before: { lines: [] }, after: lines(['a']) }));
  assert.notEqual(caseForm({ ...base, before: { year: 2026 }, after: null }), caseForm({ ...base, before: { year: '2026' }, after: null }));
  assert.notEqual(caseForm({ ...base, before: lines(['a']), after: null }), caseForm({ ...base, before: { lines: [{ id: 'a', qty: '2' }] }, after: null }));
  // Two lists of the same elements, of different lengths, have one form.
  assert.equal(caseForm({ ...base, before: lines(['a']), after: null }), caseForm({ ...base, before: lines(['a', 'b']), after: null }));
  // An object keyed by ids has the form of its values, whatever its ids.
  const values = (id: string) => ({ analytics_values: { [id]: 'x' } });
  assert.equal(caseForm({ ...base, before: values('11111111-1111-4111-8111-111111111111'), after: null }), caseForm({ ...base, before: values('22222222-2222-4222-8222-222222222222'), after: null }));
  assert.equal(fixtureText({ t: [{ ...base, before: { name: 'Société' }, after: null }] }).includes('Soci\\u00e9t\\u00e9'), true);
}

void runSpecs('audit fixture shapes', [
  ['forms', testFormsSeeWhatTheyMustSee],
  ['the fixture holds the writers forms', testFixtureCasesHaveTheWritersForms],
]);
