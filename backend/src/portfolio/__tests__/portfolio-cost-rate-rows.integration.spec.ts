// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { applyDataAccess } from '../../data-access/data-access';
import { RecordHistoryService } from '../../audit/record-history.service';
import { costLine, readLines, upsertRoundInput, type RoundInputFields } from '../../spend/round-inputs.util';
import type { CostLine as InputLine } from '../../spend/costing.util';
import { PortfolioCostWritesService } from '../portfolio-cost-writes.service';
import type { RecordCosts } from '../portfolio-costs.service';
import type { CostPerson } from '../portfolio-time-costs.service';
import { costsService } from './costs.fixtures';

// The time of a covered member valued at the row of the line chosen for them (lot "rate read on the
// line"), and the durable key of a quantity × price row, on a real database. One transaction per
// test, rolled back; today is 2026-10-01.
//
// Bob (External, 800 a day; his own cost 650) logs one day in 2026 and one in 2027 on the project.
// Line A (paid by the Spanish company) is linked and covers Bob. Its planned column, by year:
//   2026  1 "Senior consultant", people per day, 600   2 "Licences", pieces, 200
//         3 (no label), days per day, 450                4 "Manager", people per month, 9 000
//   2027  the same "Senior consultant" row (same key), 700
// Bob's row is "Senior consultant": his actual is 600 in 2026 and 700 in 2027, instead of 650.
// Lena is limited to the French company: she does not read line A.

const TODAY = '2026-10-01';

type World = {
  tenantId: string;
  project: string;
  lineA: string;
  lineB: string;
  versions: { a2026: string; a2027: string; b2026: string };
  calendar: string;
  people: { alice: string; bob: string; lena: string };
  keys: { senior: string; licences: string; unnamed: string; manager: string; senior2027: string; bRow: string };
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return String(row.id);
}

type Row = { label: string; unit: 'people' | 'days' | 'pieces'; basis: 'per_day' | 'per_month' | 'per_piece'; price: number; key?: string };

/** A planned column of `version` with its rows (raw, as stored), returning their keys in order. */
async function column(runner: QueryRunner, w: Pick<World, 'tenantId' | 'calendar'>, version: string, year: number, rows: Row[]): Promise<string[]> {
  await runner.query(`DELETE FROM spend_round_inputs WHERE tenant_id = $1 AND version_id = $2 AND measure = 'planned'`, [w.tenantId, version]);
  const round = await one(runner,
    `INSERT INTO spend_round_inputs (tenant_id, version_id, measure, period_start, period_end, method, fte)
     VALUES ($1, $2, 'planned', $3, $4, 'manual', 1) RETURNING id`, [w.tenantId, version, `${year}-01-01`, `${year}-12-31`]);
  const keys: string[] = [];
  for (const [index, row] of rows.entries()) {
    const frequency = row.unit === 'days' ? 'once' : 'per_month';
    keys.push(await one(runner,
      `INSERT INTO spend_round_input_lines (tenant_id, round_input_id, sort, label, quantity_unit, quantity, unit_price, price_basis, frequency,
         working_day_profile_id, period_start, period_end, row_key)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, $9, $10, $11, coalesce($12::uuid, gen_random_uuid())) RETURNING row_key AS id`,
      [w.tenantId, round, index + 1, row.label, row.unit, row.price, row.basis, frequency,
        row.basis === 'per_day' ? w.calendar : null, `${year}-01-01`, `${year}-12-31`, row.key ?? null]));
  }
  return keys;
}

async function seed(runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `rate-rows-${tag}`, `Rate rows ${tag}`]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, `${name} ${tag}`]);
  const fr = await company('France');
  const es = await company('Spain');
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Rate rows', 'spec') RETURNING id`, [tenantId]);
  const person = (first: string) => one(runner,
    `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', $4, 'Spec') RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, roleId, first]);
  const people = { alice: await person('Alice'), bob: await person('Bob'), lena: await person('Lena') };
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [people.lena]);
  await runner.query(`INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit')`, [tenantId, people.lena, fr]);
  const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id`, [tenantId]);
  const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 1, true) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate) VALUES ($1, $2, 500), ($1, $3, 800)`, [tenantId, internal, external]);
  await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, 1, $3), ($1, $4, 2, $5)`,
    [tenantId, people.alice, internal, people.bob, external]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, 650)`, [tenantId, people.bob]);
  const calendar = await one(runner, `INSERT INTO working_day_profiles (tenant_id, code, name) VALUES ($1, 'FR', 'France') RETURNING id`, [tenantId]);

  const project = await one(runner,
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, planned_start, planned_end, execution_progress)
     VALUES ($1, 1, 'Rated project', '2026-01-01', '2027-12-31', 100) RETURNING id`, [tenantId]);
  for (const user of [people.alice, people.bob]) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, project, user]);
  }
  for (const day of ['2026-03-02T10:00:00Z', '2027-02-01T10:00:00Z']) {
    await runner.query(`INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 8, $4)`,
      [tenantId, project, people.bob, day]);
  }
  let number = 1;
  const line = async (name: string, companyId: string, years: number[]) => {
    const id = await one(runner,
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
       VALUES ('opex', $1, $2, 'EUR', '2026-01-01', $3, $4) RETURNING id`, [tenantId, name, number++, companyId]);
    const versions: string[] = [];
    for (const year of years) {
      const version = await one(runner,
        `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget ' || $4::text, $3, $4::int) RETURNING id`,
        [tenantId, id, `${year}-01-01`, year]);
      await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, $3, 10000)`, [tenantId, version, `${year}-01-01`]);
      versions.push(version);
    }
    return { id, versions };
  };
  const a = await line('Line A', es, [2026, 2027]);
  const b = await line('Line B', fr, [2026]);
  const base = { tenantId, calendar };
  const [senior, licences, unnamed, manager] = await column(runner, base, a.versions[0], 2026, [
    { label: 'Senior consultant', unit: 'people', basis: 'per_day', price: 600 },
    { label: 'Licences', unit: 'pieces', basis: 'per_piece', price: 200 },
    { label: '', unit: 'days', basis: 'per_day', price: 450 },
    { label: 'Manager', unit: 'people', basis: 'per_month', price: 9000 },
  ]);
  const [senior2027] = await column(runner, base, a.versions[1], 2027, [{ label: 'Senior consultant', unit: 'people', basis: 'per_day', price: 700, key: senior }]);
  const [bRow] = await column(runner, base, b.versions[0], 2026, [{ label: 'Senior consultant', unit: 'people', basis: 'per_day', price: 999 }]);
  await runner.query(
    `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, covered_user_ids, covered_rate_rows) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb), ($1, $2, $6, '[]'::jsonb, '{}'::jsonb)`,
    [tenantId, project, a.id, JSON.stringify([people.bob]), JSON.stringify({ [people.bob]: { row_key: senior, label: 'Senior consultant' } }), b.id]);
  return {
    tenantId, project, lineA: a.id, lineB: b.id, calendar, people,
    versions: { a2026: a.versions[0], a2027: a.versions[1], b2026: b.versions[0] },
    keys: { senior, licences, unnamed, manager, senior2027, bRow },
  };
}

async function inTransaction(fn: (runner: QueryRunner, w: World) => Promise<void>): Promise<void> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner, await seed(runner));
  } finally {
    await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

/** The detailed view; `writesCosts`: as a member of the costs reads it, who may save the link's dialog. */
const costs = (runner: QueryRunner, w: World, writesCosts = false): Promise<RecordCosts> =>
  costsService(runner).projectCosts(w.tenantId, w.project, 'detailed', { manager: runner.manager, today: TODAY, writesCosts });

function personOf(answer: RecordCosts, userId: string): CostPerson {
  const found = answer.blocks.flatMap((block) => block.people ?? []).find((person) => person.user_id === userId);
  assert.ok(found, `person ${userId} in the answer`);
  return found!;
}
const actual = (person: CostPerson, year: number) => person.years.find((entry) => entry.year === year)?.actual;

/** A rewrite of A's 2026 planned column through the writer of the budget tab. */
async function rewrite(runner: QueryRunner, w: World, lines: InputLine[], audit: unknown[] = []) {
  const fields: RoundInputFields = { period_start: '2026-01-01', period_end: '2026-12-31', method: 'manual', spread_profile_name: null, last_calculation: null, fte: '1' };
  await upsertRoundInput({
    manager: runner.manager, scope: 'opex', version: { id: w.versions.a2026, tenant_id: w.tenantId, budget_year: 2026 }, userId: null,
    audit: { log: async (entry: unknown) => { audit.push(entry); } } as any,
  }, 'planned', fields, lines);
}

async function storedA2026(runner: QueryRunner, w: World) {
  const [round] = await runner.query(`SELECT id::text AS id FROM spend_round_inputs WHERE tenant_id = $1 AND version_id = $2 AND measure = 'planned'`, [w.tenantId, w.versions.a2026]);
  return (await readLines(runner.manager, 'opex', w.tenantId, [round.id])).get(round.id) ?? [];
}

async function testTheRowValuesTheTime() {
  await inTransaction(async (runner, w) => {
    const answer = await costs(runner, w, true);
    const bob = personOf(answer, w.people.bob);
    assert.equal(actual(bob, 2026), 600, 'the row of 2026');
    assert.equal(actual(bob, 2027), 700, 'the same row the next year, at its price');
    assert.equal(bob.daily_rate, 600, 'the rate shown is the current year\'s');
    assert.equal(bob.rate_origin, 'line');
    assert.equal(bob.rate_row_missing_years, undefined);
    assert.deepEqual(answer.totals.map((entry) => [entry.year, entry.actual]), [[2026, 600], [2027, 700]]);
    assert.deepEqual(answer.unvalued.map((entry) => entry.actual_days), [0, 0]);
    const a = answer.lines.find((line) => line.id === w.lineA)!;
    // Only the rows priced per day are offered: never the pieces nor the month.
    assert.deepEqual(a.day_rates, [
      { row_key: w.keys.senior, position: 1, label: 'Senior consultant', year: 2026, daily_rate: 600 },
      { row_key: w.keys.unnamed, position: 3, label: '', year: 2026, daily_rate: 450 },
    ]);
    assert.deepEqual(a.covered_rate_rows, { [w.people.bob]: { row_key: w.keys.senior, label: 'Senior consultant' } });
    // A reader of the costs, and a detailed reader who may not save the dialog, get neither the rows
    // nor the choices; the detailed reader keeps the person's daily amount.
    const reader = await costsService(runner).projectCosts(w.tenantId, w.project, 'reader', { manager: runner.manager, today: TODAY });
    assert.ok(!/day_rates|covered_rate_rows|Senior consultant/.test(JSON.stringify(reader)), 'nothing of the rows in the reader view');
    const detailed = await costs(runner, w);
    assert.ok(!/day_rates|covered_rate_rows|row_key/.test(JSON.stringify(detailed)), 'nothing of the rows for a detailed reader');
    assert.equal(personOf(detailed, w.people.bob).daily_rate, 600);
  });
  console.log('ok - the row chosen values the time of its year, the same row the next year at its price; rows per day only');
}

async function testTheKeyHolds() {
  await inTransaction(async (runner, w) => {
    // A corrected label: the key holds.
    await runner.query(`UPDATE spend_round_input_lines SET label = 'Senior consultant (lead)' WHERE tenant_id = $1 AND row_key = $2`, [w.tenantId, w.keys.senior]);
    assert.equal(actual(personOf(await costs(runner, w), w.people.bob), 2026), 600, 'label corrected');
    // The column written again, rows reordered, a label changed, as the table sends it (with the keys).
    const audit: any[] = [];
    const stored = await storedA2026(runner, w);
    await rewrite(runner, w, [...stored].reverse().map((line) => ({ ...costLine(line), label: line.label === 'Licences' ? 'Licenses' : line.label })), audit);
    const after = await storedA2026(runner, w);
    assert.deepEqual(after.map((line) => line.row_key), [...stored].reverse().map((line) => line.row_key), 'every row keeps its key');
    assert.equal(after[3].sort, 4);
    assert.equal(actual(personOf(await costs(runner, w), w.people.bob), 2026), 600, 'rows reordered');
    assert.ok(audit.length === 1 && !JSON.stringify(audit).includes('row_key'), 'no key in the audit row');
    // The same lines with keys only changed write nothing.
    const quiet: unknown[] = [];
    await rewrite(runner, w, after.map((line) => ({ ...costLine(line), row_key: randomUUID() })), quiet);
    assert.equal(quiet.length, 0, 'a key alone is no change');
    // The budget file: no key, the label finds it.
    await rewrite(runner, w, after.map(({ row_key: _key, ...line }) => ({ ...costLine({ ...line, row_key: '' }), quantity: '2' })));
    assert.deepEqual((await storedA2026(runner, w)).map((line) => line.row_key), after.map((line) => line.row_key), 'reloaded without keys');
    // A key of another line is ignored: the label gives the row its own key back.
    const again = await storedA2026(runner, w);
    await rewrite(runner, w, again.map((line) => ({ ...costLine(line), quantity: '3', ...(line.row_key === w.keys.senior ? { row_key: w.keys.bRow } : {}) })));
    const keys = (await storedA2026(runner, w)).map((line) => line.row_key);
    assert.ok(!keys.includes(w.keys.bRow), 'the key of line B is not taken');
    assert.ok(keys.includes(w.keys.senior), 'the row keeps its key by its label');
    // Two rows sent with one key: the second gets a new one.
    const twice = await storedA2026(runner, w);
    await rewrite(runner, w, [...twice, twice[0]].map((line) => ({ ...costLine(line), quantity: '4' })));
    const doubled = (await storedA2026(runner, w)).map((line) => line.row_key);
    assert.equal(new Set(doubled).size, 5, 'five rows, five keys');
  });
  console.log('ok - the key holds: label corrected, rows reordered, file reloaded; another line\'s key ignored; never twice in a record; never in the audit');
}

async function testTheFallbacks() {
  await inTransaction(async (runner, w) => {
    // 2027 entered by hand: another key, the same label.
    await column(runner, w, w.versions.a2027, 2027, [{ label: ' senior CONSULTANT ', unit: 'people', basis: 'per_day', price: 720 }]);
    assert.equal(actual(personOf(await costs(runner, w), w.people.bob), 2027), 720, 'found by its label');
    // The row deleted from 2026: Bob's own cost, and the signal.
    await column(runner, w, w.versions.a2026, 2026, [{ label: 'Licences', unit: 'pieces', basis: 'per_piece', price: 200 }]);
    const afterDelete = await costs(runner, w);
    let bob = personOf(afterDelete, w.people.bob);
    assert.equal(actual(bob, 2026), 650, 'his own cost');
    assert.deepEqual(bob.rate_row_missing_years, [2026]);
    // Valued on his row either way (R27): A gives up his cost at completion, at the rate of each year.
    assert.deepEqual(afterDelete.lines.find((line) => line.id === w.lineA)!.years.map((entry) => entry.counted),
      [{ estimate: 10000, at_completion: 10000 - 650 }, { estimate: 10000, at_completion: 10000 - 720 }]);
    assert.equal(bob.daily_rate, 720, 'the rate shown: the nearest year the row is found');
    // Without his own cost: his contract type's.
    await runner.query(`DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2`, [w.tenantId, w.people.bob]);
    bob = personOf(await costs(runner, w), w.people.bob);
    assert.equal(actual(bob, 2026), 800, 'his contract type\'s');
    // Out of the team: no longer covered, his choice no longer counts.
    await runner.query(`DELETE FROM portfolio_project_team WHERE tenant_id = $1 AND user_id = $2`, [w.tenantId, w.people.bob]);
    const answer = await costs(runner, w, true);
    bob = personOf(answer, w.people.bob);
    assert.equal(bob.covered, undefined);
    assert.equal(actual(bob, 2027), 800, 'the row of 2027 no longer counts');
    assert.deepEqual(answer.lines.find((line) => line.id === w.lineA)!.covered_rate_rows, {});
  });
  console.log('ok - a year entered by hand found by its label; a deleted row falls back to the own cost then the contract type, with the signal; out of the team, no row');
}

async function testTheLimitedReader() {
  await inTransaction(async (runner, w) => {
    // Line A's row deleted from 2027: the signal would say it to whoever reads the line.
    await column(runner, w, w.versions.a2027, 2027, [{ label: 'Other', unit: 'days', basis: 'per_day', price: 1 }]);
    const whole = await costs(runner, w, true);
    await runner.query('SAVEPOINT lena');
    assert.equal(await applyDataAccess(runner, w.people.lena), 'limited');
    const answer = await costs(runner, w, true);
    await runner.query('ROLLBACK TO SAVEPOINT lena');
    const bob = personOf(answer, w.people.bob);
    assert.equal(bob.covered_by_hidden, true);
    assert.equal(actual(bob, 2026), 600, 'valued at the row of the line she does not read');
    // C8: neither the row's price, nor where it comes from, nor its signal.
    assert.equal(bob.daily_rate, null);
    assert.notEqual(bob.rate_origin, 'line');
    assert.equal(bob.rate_row_missing_years, undefined);
    assert.deepEqual(personOf(whole, w.people.bob).rate_row_missing_years, [2027], 'the signal, for a reader of the line');
    // The totals are the same whoever reads.
    assert.deepEqual(answer.totals, whole.totals);
    assert.ok(!answer.lines.some((line) => line.id === w.lineA), 'line A is not named');
    const text = JSON.stringify(answer);
    assert.ok(!text.includes('Line A') && !text.includes(w.keys.senior) && !text.includes(w.keys.unnamed), 'neither its name nor its rows');
  });
  console.log('ok - a limited reader: the time valued at the row, the same totals; neither the line, its rows, the price nor the signal');
}

async function testTheWrite() {
  await inTransaction(async (runner, w) => {
    const writes = new PortfolioCostWritesService();
    const opts = { manager: runner.manager, userId: w.people.alice };
    const cover = (body: unknown) => writes.setCovered(w.tenantId, w.project, w.lineA, body, opts);
    const refusal = async (body: unknown, code: string) => {
      await runner.query('SAVEPOINT refusal');
      await assert.rejects(cover(body), (error: any) => error?.getResponse?.()?.code === code, code);
      await runner.query('ROLLBACK TO SAVEPOINT refusal');
    };
    const { alice, bob } = w.people;
    await refusal({ user_ids: [bob], rate_rows: { [alice]: { row_key: w.keys.unnamed } } }, 'COST_RATE_ROW_NOT_COVERED');
    await refusal({ user_ids: [bob], rate_rows: { [bob]: { row_key: w.keys.manager } } }, 'COST_RATE_ROW_NOT_FOUND');
    await refusal({ user_ids: [bob], rate_rows: { [bob]: { row_key: w.keys.licences } } }, 'COST_RATE_ROW_NOT_FOUND');
    await refusal({ user_ids: [bob], rate_rows: { [bob]: { row_key: w.keys.bRow } } }, 'COST_RATE_ROW_NOT_FOUND');
    await refusal({ user_ids: [bob], rate_rows: { [bob]: 'Senior consultant' } }, 'COST_RATE_ROW_INVALID');

    // One row per member and project: Bob, valued at a row of A, gets none on B, even for Lena who does not read A.
    const coverOnB = () => writes.setCovered(w.tenantId, w.project, w.lineB, { user_ids: [bob], rate_rows: { [bob]: { row_key: w.keys.bRow } } }, opts);
    for (const who of ['all', 'lena'] as const) {
      await runner.query('SAVEPOINT elsewhere');
      if (who === 'lena') assert.equal(await applyDataAccess(runner, w.people.lena), 'limited');
      await assert.rejects(coverOnB(), (error: any) => {
        const body = error?.getResponse?.();
        return body?.code === 'COST_RATE_ROW_ELSEWHERE' && !/Line A|BL-/.test(String(body?.message));
      }, `elsewhere (${who})`);
      await runner.query('ROLLBACK TO SAVEPOINT elsewhere');
    }
    // Covered by B without a row: allowed.
    assert.deepEqual((await writes.setCovered(w.tenantId, w.project, w.lineB, { user_ids: [bob], rate_rows: { [bob]: null } }, opts)).covered_rate_rows, {});

    // Alice ticked with the row without a label; Bob's choice kept when not sent.
    let result = await cover({ user_ids: [alice, bob], rate_rows: { [alice]: { row_key: w.keys.unnamed }, [bob]: { row_key: w.keys.senior } } });
    assert.deepEqual(result.covered_rate_rows, {
      [alice]: { row_key: w.keys.unnamed, label: '' },
      [bob]: { row_key: w.keys.senior, label: 'Senior consultant' },
    });
    // A choice sent again as stored stays, even once its row is gone.
    await column(runner, w, w.versions.a2026, 2026, [{ label: 'Other', unit: 'days', basis: 'per_day', price: 1 }]);
    await column(runner, w, w.versions.a2027, 2027, [{ label: 'Other', unit: 'days', basis: 'per_day', price: 1 }]);
    result = await cover({ user_ids: [alice, bob] });
    assert.equal(result.covered_rate_rows[bob].label, 'Senior consultant', 'kept without rate_rows');
    // Unticked: the choice goes.
    result = await cover({ user_ids: [alice] });
    assert.deepEqual(Object.keys(result.covered_rate_rows), [alice]);
    const [link] = await runner.query(`SELECT covered_rate_rows FROM portfolio_project_opex WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lineA]);
    assert.deepEqual(Object.keys(link.covered_rate_rows), [alice]);

    // The History says each change of a member's rate by its label, never by its key.
    const page = await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: alice, isAdmin: true, permissions: {}, manager: runner.manager } as any,
      'portfolio_projects', w.project, { limit: '100' },
    );
    const changes = page.items.flatMap((item: any) => item.changes).filter((change: any) => change.field === 'covered_rate');
    assert.ok(changes.some((change: any) => change.before === null && change.after?.label === ''), 'Alice: the row without a label');
    assert.ok(!JSON.stringify(changes).includes(w.keys.senior) && !JSON.stringify(changes).includes(w.keys.unnamed), 'no key in the History');
  });
  console.log('ok - the write: refusals, the label kept with the key, kept when not sent, gone when unticked; the History by label');
}

async function testAMissingExchangeRate() {
  await inTransaction(async (runner, w) => {
    // Line A in a currency without any rate: its row is found, but values nothing.
    await runner.query(`UPDATE spend_items SET currency = 'USD' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.lineA]);
    const answer = await costs(runner, w, true);
    const bob = personOf(answer, w.people.bob);
    const of2026 = bob.years.find((entry) => entry.year === 2026)!;
    assert.equal(of2026.actual, 0, 'no fall back on his own cost');
    assert.equal(of2026.fx_missing, true, 'the mark of a missing exchange rate');
    assert.equal(bob.rate_row_missing_years, undefined, 'the row is found: no signal');
    assert.equal(bob.daily_rate, null);
    assert.equal(answer.unvalued.find((entry) => entry.year === 2026)!.actual_days, 1, 'the day is not valued');
    assert.equal(answer.lines.find((line) => line.id === w.lineA)!.day_rates![0].daily_rate, null);
  });
  console.log('ok - a row found without an exchange rate: the days not valued, marked, no fall back and no signal');
}

async function testTwoRowsOfOneLabel() {
  await inTransaction(async (runner, w) => {
    await column(runner, w, w.versions.a2026, 2026, [
      { label: 'Consultant', unit: 'people', basis: 'per_day', price: 500 },
      { label: 'Consultant', unit: 'days', basis: 'per_day', price: 800 },
    ]);
    const before = await storedA2026(runner, w);
    // The file sends them back without keys, in the other order: each takes the key of its own unit and price.
    await rewrite(runner, w, [...before].reverse().map(({ row_key: _key, ...line }) => ({ ...costLine({ ...line, row_key: '' }), label: 'consultant' })));
    const after = await storedA2026(runner, w);
    assert.deepEqual(after.map((line) => [line.unit_price, line.row_key]), [...before].reverse().map((line) => [line.unit_price, line.row_key]));
  });
  console.log('ok - two stored rows of one label: each sent row takes the key of its unit and price');
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for portfolio-cost-rate-rows.integration.spec.ts.');
  await dataSource.initialize();
  try {
    await testTheRowValuesTheTime();
    await testTheKeyHolds();
    await testTheFallbacks();
    await testTheLimitedReader();
    await testAMissingExchangeRate();
    await testTwoRowsOfOneLabel();
    await testTheWrite();
  } finally {
    await dataSource.destroy();
  }
  console.log('portfolio-cost-rate-rows.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
