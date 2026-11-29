// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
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

/**
 * The web app's audit detail coverage test reads the payloads of `audit-object-payloads.json`
 * (`frontend/src/lib/audit/__fixtures__`). For the tables below, the fixture's cases are what the
 * real writers write: this spec runs them through the services the routes call (a column's costed
 * lines written and rewritten, the column copy, clearing and allocation copy of each nature's
 * routes, and the "Copy budget columns" and "Reset a column" of Budget administration, which tag
 * their rows with the run) and compares the form of every entry they write
 * (each key, each type, the lists' elements, whether a rewritten list keeps its ids) with the form
 * of the fixture's cases. A form a writer writes and the fixture lacks, or a form of the fixture no
 * writer writes, fails here. `WRITE_AUDIT_FIXTURE_SHAPES=1` writes the writers' entries into the
 * fixture for these tables (one case per form).
 */

const FIXTURE = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__', 'audit-object-payloads.json');
const YEAR = 2031;

/** Each audit call site, as the fixture names its writer (`<file>:<line of the call>`). A row of a "Copy budget columns" run carries its tag (`budget-copy.ts`). */
const tagged = (entry: AuditEntry) => !!entry.after?.budgetCopy;
const WRITERS: Array<{ table: string; writer: string; matches: (entry: AuditEntry) => boolean }> = [
  { table: 'spend_round_inputs', writer: 'spend/round-inputs.util.ts:484', matches: (entry) => entry.action !== 'delete' },
  { table: 'spend_round_inputs', writer: 'spend/round-inputs.util.ts:536', matches: (entry) => entry.action === 'delete' },
  { table: 'spend_items', writer: 'spend/budget-column-operations.ts:935', matches: (entry) => entry.after?.operation === 'budget_column_copy' && !tagged(entry) },
  { table: 'spend_items', writer: 'spend/budget-copy.ts:147', matches: (entry) => entry.after?.operation === 'budget_column_copy' && tagged(entry) },
  { table: 'spend_items', writer: 'spend/budget-column-operations.ts:1145', matches: (entry) => entry.after?.operation === 'budget_column_clear' },
  // A year's version that a copy creates (the column copy here; the allocation copy writes the same entry).
  { table: 'spend_versions', writer: 'spend/budget-column-operations.ts:322', matches: (entry) => entry.action === 'create' },
  { table: 'spend_versions', writer: 'spend/budget-allocation-operations.ts:350', matches: (entry) => entry.after?.operation === 'allocation_copy' && !tagged(entry) },
  { table: 'spend_versions', writer: 'spend/budget-copy.ts:147', matches: (entry) => entry.after?.operation === 'allocation_copy' && tagged(entry) },
  { table: 'spend_allocations', writer: 'spend/budget-allocation-operations.ts:386', matches: (entry) => entry.after?.operation === 'allocation_copy' && !tagged(entry) },
  { table: 'spend_allocations', writer: 'spend/budget-copy.ts:147', matches: (entry) => entry.after?.operation === 'allocation_copy' && tagged(entry) },
];
const HELD_TABLES = [...new Set(WRITERS.map((writer) => writer.table))];

type Case = { writer: string; action: string; before: unknown; after: unknown };

/** The form of a value: its type, an object's keys and their forms, a list's distinct element forms. */
function form(value: unknown): unknown {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return { list: [...new Set(value.map((item) => JSON.stringify(form(item))))].sort() };
  if (typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as object).sort().map((key) => [key, form((value as Record<string, unknown>)[key])]));
  }
  return typeof value;
}

/** Whether each list of elements with an id that both sides hold keeps any of its ids. */
function keptIds(before: unknown, after: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return out;
  for (const [key, list] of Object.entries(before as Record<string, unknown>)) {
    const next = (after as Record<string, unknown>)[key];
    if (!Array.isArray(list) || !Array.isArray(next) || list.length === 0 || next.length === 0) continue;
    const ids = new Set(list.map((item) => (item as { id?: unknown })?.id).filter(Boolean));
    if (ids.size === 0) continue;
    out[key] = next.some((item) => ids.has((item as { id?: unknown })?.id));
  }
  return out;
}

function caseForm(item: Case): string {
  return JSON.stringify({ writer: item.writer, action: item.action, before: form(item.before), after: form(item.after), keptIds: keptIds(item.before, item.after) });
}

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
  });

  const out = new Map<string, Case[]>(HELD_TABLES.map((table) => [table, []]));
  for (const entry of audit.entries) {
    if (!out.has(entry.table)) continue;
    const writers = WRITERS.filter((writer) => writer.table === entry.table && writer.matches(entry));
    assert.equal(writers.length, 1, `${entry.table} ${entry.action}: one writer of this spec's list writes it`);
    const [before, after] = [entry.before ?? null, entry.after ?? null].map((side) => JSON.parse(JSON.stringify(side)));
    out.get(entry.table)!.push({ writer: writers[0].writer, action: entry.action, before, after });
  }
  return out;
}

/** One case per form, in the order written. */
function distinct(cases: Case[]): Case[] {
  const seen = new Set<string>();
  return cases.filter((item) => {
    const key = caseForm(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The fixture's text, as it is kept: two spaces, non-ASCII characters escaped. */
function fixtureText(fixture: Record<string, Case[]>): string {
  const text = JSON.stringify(fixture, null, 2).replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `${text}\n`;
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

  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as Record<string, Case[]>;
  if (process.env.WRITE_AUDIT_FIXTURE_SHAPES === '1') {
    for (const table of HELD_TABLES) fixture[table] = distinct(written.get(table)!);
    fs.writeFileSync(FIXTURE, fixtureText(fixture));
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
  assert.equal(fixtureText({ t: [{ ...base, before: { name: 'Société' }, after: null }] }).includes('Soci\\u00e9t\\u00e9'), true);
}

void runSpecs('audit fixture shapes', [
  ['forms', testFormsSeeWhatTheyMustSee],
  ['the fixture holds the writers forms', testFixtureCasesHaveTheWritersForms],
]);
