import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { evaluateLinkedValuesOfLines } from '../../analytics/linked-values';

// The two checks of the linked values (`run_build`, `linked_values` of `to_check`), against the
// database, on one seeded tenant in a rolled-back transaction:
// - parity: a written truth table, the evaluator (`evaluateLinkedValuesOfLines`), the rows the list
//   draws (`spend-summary.builder.ts`) and the list's SQL (the field on each line, each check's
//   filter, the tile's count, the filter values) agree on: a line that conforms, an empty and a
//   different Run or build, an empty and a different dimension, both; a linked value disabled; a
//   target dimension disabled; a target dimension or a linked value of the other type; a carrying
//   value disabled; no carrying value; a carrying value without a linked value; two dimensions that
//   each fill a field;
// - changes of the settings (a target dimension, a carrying dimension or a linked value disabled, a
//   linked value removed): the four agree again, and no line was written;
// - the route `GET /budget-lines/:id/linked-values`: each field a value of the line fills, with the
//   value that fills it, the value expected, the line's own and the state;
// - Kad and the MCP server: through the tool (`get_entity_detail`), a person without the right on
//   the budget is refused and a reader of budget only reads the line's linked values; then, on the
//   executors under the tool, the two codes filter, count as the tile, list the same lines with their
//   names, and a line's detail names each field, the value that proposes it (the unnamed default
//   dimension too), the value expected and the line's own; neither the route nor Kad writes a line;
// - each way a dimension or a value stops being active (status and date, status alone, a past end of
//   validity alone) and a scheduled one, which is still active;
// - a person limited to one company reads, counts and lists the lines of that company only, and the
//   route answers 404 on a line of another company.
// @database-spec: boots the application context, so run-ci-tests.js runs this file in a database lane.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'budget-line-linked-checks-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; aggregates: any; queries: any; budgetLines: any; controller: any; tools: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for budget-line-linked-checks.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../../ai/query/ai-query.executor');
  const { AiAggregateExecutor } = require('../../ai/query/ai-aggregate.executor');
  const { BudgetLinesService } = require('../budget-lines.service');
  const { BudgetLinesController } = require('../budget-lines.controller');
  const { AiToolRegistry } = require('../../ai/ai-tool.registry');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app,
    dataSource: app.get(DataSource),
    aggregates: app.get(AiAggregateExecutor),
    queries: app.get(AiQueryExecutor),
    budgetLines: app.get(BudgetLinesService),
    controller: app.get(BudgetLinesController),
    tools: app.get(AiToolRegistry),
  };
}

// ----- the seeded tenant -----

type Check = 'run_build' | 'linked_values';
type Axis = 'oi' | 'act' | 'off' | 'cx' | 'dom' | 'pri' | 'def' | 'pool';
type LineDef = {
  label: string;
  nature: 'opex' | 'capex';
  company: 'a' | 'b';
  runBuild: 'run' | 'build' | null;
  values: Partial<Record<Axis, string>>;
  expect: Check[];
};

/**
 * The dimensions: the internal order (`oi`) fills Run or build, the activity (`act`), a disabled
 * dimension (`off`) and a CAPEX-only one (`cx`); the domain (`dom`) fills the priority (`pri`).
 * Values by key; `disabled` and `capex` say a value's state and type.
 */
const AXES: Record<Axis, { name: string | null; isDefault?: boolean; disabled?: boolean; capex?: boolean; values: Record<string, { disabled?: boolean; capex?: boolean }> }> = {
  oi: { name: 'Internal order', values: { oi1: {}, oi2: {}, oi3: { disabled: true }, oi4: {}, oi5: {} } },
  act: { name: 'Activity', values: { ops: {}, dev: {}, gone: { disabled: true }, invest: { capex: true } } },
  off: { name: 'Old activity', disabled: true, values: { off1: {}, off2: {} } },
  cx: { name: 'Asset class', capex: true, values: { cx1: {}, cx2: {} } },
  dom: { name: 'Domain', values: { dom1: {} } },
  pri: { name: 'Priority', values: { pri1: {}, pri2: {} } },
  // The default dimension, unnamed, carries linked values too.
  def: { name: null, isDefault: true, values: { def1: {} } },
  pool: { name: 'Cost pool', values: { pool1: {}, pool2: {} } },
};

/** Each carrying value's linked values: Run or build, and the value proposed on each dimension it fills. */
const LINKED: Record<string, { runBuild?: 'run' | 'build'; values?: Partial<Record<Axis, string>> }> = {
  oi1: { runBuild: 'build', values: { act: 'ops', off: 'off1', cx: 'cx1' } },
  oi2: { values: { act: 'gone' } },
  oi3: { runBuild: 'run', values: { act: 'ops' } },
  oi5: { values: { act: 'invest' } },
  dom1: { values: { pri: 'pri1' } },
  def1: { values: { pool: 'pool1' } },
};

const LINES: LineDef[] = [
  { label: 'conforms', nature: 'opex', company: 'a', runBuild: 'build', values: { oi: 'oi1', act: 'ops', off: 'off1' }, expect: [] },
  { label: 'runEmpty', nature: 'opex', company: 'b', runBuild: null, values: { oi: 'oi1', act: 'ops' }, expect: ['run_build'] },
  { label: 'runDifferent', nature: 'opex', company: 'a', runBuild: 'run', values: { oi: 'oi1', act: 'ops' }, expect: ['run_build'] },
  { label: 'dimEmpty', nature: 'opex', company: 'b', runBuild: 'build', values: { oi: 'oi1' }, expect: ['linked_values'] },
  { label: 'dimDifferent', nature: 'opex', company: 'a', runBuild: 'build', values: { oi: 'oi1', act: 'dev' }, expect: ['linked_values'] },
  { label: 'both', nature: 'opex', company: 'b', runBuild: 'run', values: { oi: 'oi1', act: 'dev' }, expect: ['run_build', 'linked_values'] },
  // The linked value `gone` is disabled: nothing expected on the activity.
  { label: 'linkedDisabled', nature: 'opex', company: 'a', runBuild: null, values: { oi: 'oi2', act: 'dev' }, expect: [] },
  // The old activity is a disabled dimension: off2 differs from off1, unchecked.
  { label: 'targetDisabled', nature: 'opex', company: 'b', runBuild: 'build', values: { oi: 'oi1', act: 'ops', off: 'off2' }, expect: [] },
  // The asset class applies to CAPEX: checked on a CAPEX line, never on an OPEX one.
  { label: 'capexTarget', nature: 'capex', company: 'a', runBuild: 'build', values: { oi: 'oi1', act: 'ops', cx: 'cx2' }, expect: ['linked_values'] },
  { label: 'capexConforms', nature: 'capex', company: 'b', runBuild: 'build', values: { oi: 'oi1', act: 'ops', cx: 'cx1' }, expect: [] },
  // The linked value `invest` applies to CAPEX: an OPEX line expects nothing on the activity.
  { label: 'valueOtherType', nature: 'opex', company: 'a', runBuild: null, values: { oi: 'oi5', act: 'dev' }, expect: [] },
  { label: 'valueOtherTypeCapex', nature: 'capex', company: 'b', runBuild: null, values: { oi: 'oi5', act: 'dev' }, expect: ['linked_values'] },
  // A disabled value still held keeps its linked values.
  { label: 'carrierDisabled', nature: 'opex', company: 'a', runBuild: null, values: { oi: 'oi3', act: 'dev' }, expect: ['run_build', 'linked_values'] },
  { label: 'noCarrier', nature: 'opex', company: 'b', runBuild: null, values: { act: 'dev' }, expect: [] },
  { label: 'noLinked', nature: 'opex', company: 'a', runBuild: null, values: { oi: 'oi4' }, expect: [] },
  // Two dimensions, each filling a field.
  { label: 'twoConform', nature: 'opex', company: 'b', runBuild: 'build', values: { oi: 'oi1', act: 'ops', dom: 'dom1', pri: 'pri1' }, expect: [] },
  { label: 'twoSecond', nature: 'opex', company: 'a', runBuild: 'build', values: { oi: 'oi1', act: 'ops', dom: 'dom1', pri: 'pri2' }, expect: ['linked_values'] },
  { label: 'twoFirst', nature: 'opex', company: 'b', runBuild: 'build', values: { oi: 'oi1', act: 'dev', dom: 'dom1', pri: 'pri1' }, expect: ['linked_values'] },
  { label: 'twoEmpty', nature: 'opex', company: 'a', runBuild: 'build', values: { oi: 'oi1', act: 'ops', dom: 'dom1' }, expect: ['linked_values'] },
  // The default dimension as the carrier.
  { label: 'defaultConforms', nature: 'opex', company: 'b', runBuild: null, values: { def: 'def1', pool: 'pool1' }, expect: [] },
  { label: 'defaultDifferent', nature: 'capex', company: 'a', runBuild: null, values: { def: 'def1', pool: 'pool2' }, expect: ['linked_values'] },
];

type Seed = {
  tenantId: string;
  users: { admin: string; budgetOnly: string; limited: string; noBudget: string };
  axes: Record<Axis, string>;
  values: Record<string, string>;
  fields: Record<string, string>;
  lines: Record<string, { id: string; ref: string; company: 'a' | 'b' }>;
};

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function seedRole(runner: QueryRunner, tenantId: string, name: string, rights: string[]): Promise<string> {
  const roleId = await insertId(runner,
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, $2, 'linked checks spec', false, false)`,
    [tenantId, name]);
  for (const resource of rights) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, roleId, resource]);
  }
  return roleId;
}

async function seedUser(runner: QueryRunner, tenantId: string, roleId: string, mode: 'all' | 'limited' = 'all'): Promise<string> {
  const id = randomUUID();
  await runner.query(
    `INSERT INTO users (id, tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, data_access_mode)
     VALUES ($1, $2, 'Linked', 'Checks', $3, $4, false, 'enabled', $5)`,
    [id, tenantId, `linked-checks-${id.slice(0, 8)}@example.test`, roleId, mode],
  );
  return id;
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `linked-checks-${tag}`, `Linked checks ${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const budgetRole = await seedRole(runner, tenantId, 'Budget only', ['budget']);
  const companies = {
    a: await insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Brest', 'enabled')`, [tenantId, `Company A ${tag}`]),
    b: await insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Quimper', 'enabled')`, [tenantId, `Company B ${tag}`]),
  };
  const users = {
    admin: await seedUser(runner, tenantId, await seedRole(runner, tenantId, 'Administrator', [])),
    budgetOnly: await seedUser(runner, tenantId, budgetRole),
    limited: await seedUser(runner, tenantId, budgetRole, 'limited'),
    noBudget: await seedUser(runner, tenantId, await seedRole(runner, tenantId, 'Applications only', ['applications'])),
  };
  await runner.query(
    `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'read')`,
    [tenantId, users.limited, companies.a],
  );

  const axes = {} as Record<Axis, string>;
  const values: Record<string, string> = {};
  for (const [order, [key, axis]] of Object.entries(AXES).entries()) {
    axes[key as Axis] = await insertId(runner,
      `INSERT INTO analytics_axes (tenant_id, code, name, sort_order, status, disabled_at, applies_to, is_default) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [tenantId, key, axis.name, order, axis.disabled ? 'disabled' : 'enabled', axis.disabled ? new Date(Date.now() - 86_400_000) : null, axis.capex ? 'capex' : null, !!axis.isDefault]);
    for (const [name, value] of Object.entries(axis.values)) {
      values[name] = await insertId(runner,
        `INSERT INTO analytics_categories (tenant_id, axis_id, name, status, disabled_at, applies_to) VALUES ($1, $2, $3, $4, $5, $6)`,
        [tenantId, axes[key as Axis], name, value.disabled ? 'disabled' : 'enabled', value.disabled ? new Date(Date.now() - 86_400_000) : null, value.capex ? 'capex' : null]);
    }
  }
  const fields: Record<string, string> = {};
  const field = (axis: Axis, target: Axis | null) => insertId(runner,
    `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, $3, $4)`,
    [tenantId, axes[axis], target ? 'dimension' : 'run_build', target ? axes[target] : null]);
  fields['oi:run_build'] = await field('oi', null);
  for (const target of ['act', 'off', 'cx'] as const) fields[`oi:${target}`] = await field('oi', target);
  fields['dom:pri'] = await field('dom', 'pri');
  fields['def:pool'] = await field('def', 'pool');
  const carrierAxis = (value: string): Axis => (Object.entries(AXES).find(([, axis]) => value in axis.values)![0] as Axis);
  for (const [carrier, linked] of Object.entries(LINKED)) {
    const axis = carrierAxis(carrier);
    if (linked.runBuild) {
      await runner.query(
        `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'run_build', $4, $5)`,
        [tenantId, fields[`${axis}:run_build`], axes[axis], values[carrier], linked.runBuild]);
    }
    for (const [target, value] of Object.entries(linked.values ?? {})) {
      await runner.query(
        `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, target_axis_id, target_category_id)
         VALUES ($1, $2, $3, 'dimension', $4, $5, $6)`,
        [tenantId, fields[`${axis}:${target}`], axes[axis], values[carrier], axes[target as Axis], values[value!]]);
    }
  }

  const lines: Seed['lines'] = {};
  for (const [index, line] of LINES.entries()) {
    const itemNumber = index + 1;
    const id = await insertId(runner,
      `INSERT INTO spend_items (tenant_id, nature, item_number, product_name, currency, effective_start, status, paying_company_id, run_build)
       VALUES ($1, $2, $3, $4, 'EUR', '2026-01-01', 'enabled', $5, $6)`,
      [tenantId, line.nature, itemNumber, `Line ${line.label}`, companies[line.company], line.runBuild]);
    lines[line.label] = { id, ref: `BL-${itemNumber}`, company: line.company };
    for (const [axis, value] of Object.entries(line.values)) {
      await runner.query(
        `INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`,
        [tenantId, id, axes[axis as Axis], values[value!]]);
    }
  }
  return { tenantId, users, axes, values, fields, lines };
}

// ----- reads -----

const ACCESS = { accounts: true };
const ALL_LINES = { includeDisabled: true };
const labelOf = (s: Seed) => new Map(Object.entries(s.lines).map(([label, line]) => [line.id, label]));
const sorted = (labels: Iterable<string>) => [...labels].sort();

/** The truth table: label → the checks failed, the seed's `expect` with `edits` over it. */
function truth(edits: Partial<Record<string, Check[]>> = {}): Record<string, Check[]> {
  return Object.fromEntries(LINES.map((line) => [line.label, edits[line.label] ?? line.expect]));
}

/** The evaluator, in the truth table's shape. */
async function evaluatorTable(runner: QueryRunner, s: Seed): Promise<Record<string, Check[]>> {
  const evaluated = await evaluateLinkedValuesOfLines(runner.manager, s.tenantId, Object.values(s.lines).map((line) => line.id));
  const labels = labelOf(s);
  return Object.fromEntries([...evaluated].map(([id, entries]) => {
    const failed = (field: string) => entries.some((entry) => entry.field === field && entry.state !== 'match');
    return [labels.get(id)!, [...(failed('run_build') ? ['run_build' as const] : []), ...(failed('dimension') ? ['linked_values' as const] : [])]];
  }));
}

/** The rows the list draws: each line's `to_check`. */
async function rowsTable(h: Harness, runner: QueryRunner, s: Seed): Promise<Record<string, Check[]>> {
  const rows = await h.budgetLines.summaryRowsByIds(Object.values(s.lines).map((line) => line.id), { years: [2026] }, { manager: runner.manager });
  const labels = labelOf(s);
  return Object.fromEntries(rows.map((row: any) => [labels.get(row.id)!, row.to_check ?? []]));
}

/** The list's SQL: the field on every line (one aggregate grouped by line), the names split. */
async function listTable(h: Harness, runner: QueryRunner, s: Seed): Promise<Record<string, Check[]>> {
  const result = await h.budgetLines.summaryAggregate(ALL_LINES, { groupBy: ['id', 'to_check'], measures: [] }, { manager: runner.manager, access: ACCESS });
  const labels = labelOf(s);
  return Object.fromEntries(result.groups.map((group: any) => [labels.get(group.keys[0])!, group.keys[1] ? String(group.keys[1]).split(', ') : []]));
}

/** The lines the list keeps with a filter on one check. */
async function filtered(h: Harness, runner: QueryRunner, s: Seed, check: Check): Promise<string[]> {
  const page = await h.budgetLines.summary({ ...ALL_LINES, shape: 'grid', limit: 100, filters: JSON.stringify({ to_check: { filterType: 'set', values: [check] } }) },
    { manager: runner.manager, access: ACCESS });
  const labels = labelOf(s);
  return sorted(page.items.map((item: any) => labels.get(item.id)!));
}

/** The tile's count of one check: the list's aggregate with the filter, Enabled lines. */
async function tileCount(h: Harness, runner: QueryRunner, check: Check): Promise<number> {
  const result = await h.budgetLines.summaryAggregate(
    { filters: { to_check: { filterType: 'set', values: [check] } }, status: 'enabled' },
    { groupBy: [], measures: [] },
    { manager: runner.manager, access: ACCESS },
  );
  return result.total.count;
}

const failing = (table: Record<string, Check[]>, check: Check) => sorted(Object.entries(table).filter(([, checks]) => checks.includes(check)).map(([label]) => label));

async function assertAgree(h: Harness, runner: QueryRunner, s: Seed, expected: Record<string, Check[]>, what: string) {
  assert.deepEqual(await evaluatorTable(runner, s), expected, `${what}: the evaluator follows the truth table`);
  assert.deepEqual(await rowsTable(h, runner, s), expected, `${what}: the rows the list draws agree with the evaluator`);
  assert.deepEqual(await listTable(h, runner, s), expected, `${what}: the list's SQL agrees with the evaluator`);
  for (const check of ['run_build', 'linked_values'] as const) {
    assert.deepEqual(await filtered(h, runner, s, check), failing(expected, check), `${what}: the filter on ${check}`);
    assert.equal(await tileCount(h, runner, check), failing(expected, check).length, `${what}: the tile's count of ${check}`);
  }
  const values = await h.budgetLines.summaryFilterValues({ ...ALL_LINES, fields: 'to_check' }, { manager: runner.manager, access: ACCESS });
  // In the order of their names, as the field's values sort.
  const present = (['linked_values', 'run_build'] as const).filter((check) => failing(expected, check).length > 0);
  assert.deepEqual(values.to_check, [...present, null], `${what}: the filter values`);
}

async function savepoint(runner: QueryRunner, fn: () => Promise<void>) {
  await runner.query('SAVEPOINT linked_checks');
  try {
    await fn();
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT linked_checks');
  }
}

/** The stored lines and their values, to prove a change of the settings writes none. */
async function linesState(runner: QueryRunner, s: Seed): Promise<unknown> {
  return runner.query(
    `SELECT si.id, si.run_build, si.updated_at, coalesce(jsonb_object_agg(v.axis_id, v.category_id) FILTER (WHERE v.axis_id IS NOT NULL), '{}'::jsonb) AS held
       FROM spend_items si LEFT JOIN spend_item_analytics_values v ON v.tenant_id = si.tenant_id AND v.item_id = si.id
      WHERE si.tenant_id = $1 GROUP BY si.id ORDER BY si.id`,
    [s.tenantId],
  );
}

// ----- tests -----

async function testParity(h: Harness, runner: QueryRunner, s: Seed) {
  await assertAgree(h, runner, s, truth(), 'as seeded');
  console.log('ok - parity: the truth table, the evaluator, the rows and the list\'s SQL agree on every case');
}

async function testChanges(h: Harness, runner: QueryRunner, s: Seed) {
  // Disabled by its status and a past date (what the screens write), by its status alone, by a past
  // end of validity alone; scheduled (a future end of validity): still active.
  type Mode = 'both' | 'status' | 'date' | 'scheduled';
  const SET: Record<Mode, string> = {
    both: `status = 'disabled', disabled_at = now() - interval '1 day'`,
    status: `status = 'disabled', disabled_at = NULL`,
    date: `status = 'enabled', disabled_at = now() - interval '1 day'`,
    scheduled: `status = 'enabled', disabled_at = now() + interval '30 days'`,
  };
  const disable = (table: string, id: string, mode: Mode = 'both') => runner.query(
    `UPDATE ${table} SET ${SET[mode]} WHERE tenant_id = $1 AND id = $2`, [s.tenantId, id]);
  const activityOff = { dimDifferent: [], dimEmpty: [], both: ['run_build'], valueOtherTypeCapex: [], carrierDisabled: ['run_build'], twoFirst: [] } as Partial<Record<string, Check[]>>;
  const opsOff = { dimEmpty: [], dimDifferent: [], both: ['run_build'], carrierDisabled: ['run_build'], twoFirst: [] } as Partial<Record<string, Check[]>>;
  const before = await linesState(runner, s);
  const changes: Array<[string, () => Promise<unknown>, Partial<Record<string, Check[]>>]> = [
    // The activity disabled: no line is checked on it; the priority and Run or build still are.
    ['the activity disabled', () => disable('analytics_axes', s.axes.act), activityOff],
    ['the activity disabled by its status alone', () => disable('analytics_axes', s.axes.act, 'status'), activityOff],
    ['the activity past its end of validity alone', () => disable('analytics_axes', s.axes.act, 'date'), activityOff],
    ['the activity disabled in 30 days: still checked', () => disable('analytics_axes', s.axes.act, 'scheduled'), {}],
    // The domain disabled: its value, still held, keeps its linked value.
    ['the domain disabled', () => disable('analytics_axes', s.axes.dom), {}],
    // The linked value `ops` disabled: oi1 and oi3 expect nothing on the activity any more.
    ['the linked value ops disabled', () => disable('analytics_categories', s.values.ops), opsOff],
    ['the linked value ops disabled by its status alone', () => disable('analytics_categories', s.values.ops, 'status'), opsOff],
    ['the linked value ops past its end of validity alone', () => disable('analytics_categories', s.values.ops, 'date'), opsOff],
    ['the linked value ops disabled in 30 days: still proposed', () => disable('analytics_categories', s.values.ops, 'scheduled'), {}],
    // The carrying value disabled by its status alone, or past its date alone: it still proposes.
    ['the carrying value oi1 disabled by its status alone', () => disable('analytics_categories', s.values.oi1, 'status'), {}],
    // The default dimension is never disabled (`analytics_axes_default_enabled_check`): its value is.
    ['the default dimension\'s value def1 past its end of validity alone', () => disable('analytics_categories', s.values.def1, 'date'), {}],
    // oi1's Run or build removed.
    ['a Run or build removed', () => runner.query(
      `DELETE FROM analytics_linked_values WHERE tenant_id = $1 AND field_id = $2 AND category_id = $3`, [s.tenantId, s.fields['oi:run_build'], s.values.oi1]), {
      runEmpty: [], runDifferent: [], both: ['linked_values'],
    }],
  ];
  for (const [what, change, edits] of changes) {
    await savepoint(runner, async () => {
      await change();
      await assertAgree(h, runner, s, truth(edits), what);
      assert.deepEqual(await linesState(runner, s), before, `${what}: no line was written`);
    });
  }
  console.log('ok - a change of the settings: the four agree again, and no line is written');
}

async function testRoute(h: Harness, runner: QueryRunner, s: Seed) {
  const reader = { manager: runner.manager, isAdmin: false, permissions: { budget: 'reader' } };
  const both = await h.controller.linkedValues(s.lines.both.ref, reader);
  assert.deepEqual([both.id, both.reference], [s.lines.both.id, s.lines.both.ref], 'the line, by its reference');
  assert.deepEqual(both.linked_values.map((entry: any) => [entry.field, entry.target_axis_id, entry.source_category_name, entry.expected_name ?? entry.expected, entry.state]), [
    ['run_build', null, 'oi1', 'build', 'different'],
    ['dimension', s.axes.act, 'oi1', 'ops', 'different'],
  ], 'Run or build first, then the dimensions filled; the disabled dimension and the CAPEX-only one left out on an OPEX line');
  assert.equal(both.linked_values[1].actual, s.values.dev, 'what the line holds');
  const empty = await h.controller.linkedValues(s.lines.twoEmpty.ref, reader);
  assert.deepEqual(empty.linked_values.filter((entry: any) => entry.state !== 'match').map((entry: any) => [entry.target_axis_id, entry.expected_name, entry.actual, entry.state]),
    [[s.axes.pri, 'pri1', null, 'empty']], 'a second dimension, empty');
  assert.deepEqual((await h.controller.linkedValues(s.lines.noCarrier.ref, reader)).linked_values, [], 'no value that carries one: nothing');
  console.log('ok - the route: each field filled, the value that fills it, the value expected, the line\'s own and the state');
}

function aiContext(runner: QueryRunner, s: Seed, userId: string) {
  return { tenantId: s.tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

async function testKad(h: Harness, runner: QueryRunner, s: Seed) {
  // The real tool (`ai-tool.registry.ts`, `get_entity_detail`): the family's read right
  // (`assertEntityTypeReadRight`), then the executor. Only the surface check (AI settings,
  // subscription, the MCP right), which this tenant does not set up, is stubbed here.
  const policy = (h.tools as any).policy;
  const surface = policy.assertSurfaceAccess;
  policy.assertSurfaceAccess = async () => undefined;
  try {
    const detailTool = h.tools.definitions.get('get_entity_detail');
    const input = { entity_type: 'budget_lines', entity_id: s.lines.both.ref };
    await assert.rejects(savepoint(runner, async () => { await detailTool.execute(aiContext(runner, s, s.users.noBudget), input); }),
      (error: any) => error?.status === 403 && /budget/i.test(String(error?.message)), 'a person without the right on the budget is refused by the tool');
    const throughTool = await detailTool.execute(aiContext(runner, s, s.users.budgetOnly), input);
    assert.deepEqual([throughTool.data.linked_values.status, throughTool.data.linked_values.fields.map((field: any) => field.check)],
      ['to_check', ['run_build', 'linked_values']], 'a reader of budget only reads the linked values through the tool');
  } finally {
    policy.assertSurfaceAccess = surface;
  }
  const expected = truth();
  for (const [who, userId] of [['an administrator', s.users.admin], ['a reader of budget only', s.users.budgetOnly]] as const) {
    const ctx = aiContext(runner, s, userId);
    for (const check of ['run_build', 'linked_values'] as const) {
      const counted = await h.aggregates.execute(ctx, { entity_type: 'budget_lines', group_by: 'nature', filters: { to_check: [check] } });
      assert.equal(counted.total, await tileCount(h, runner, check), `${who}: aggregate_entities counts ${check} as the tile`);
      const listed = await h.queries.execute(ctx, { entity_type: 'budget_lines', filters: { to_check: [check] }, limit: 50 });
      assert.deepEqual(sorted(listed.items.map((item: any) => item.label.replace(/^Line /, ''))), failing(expected, check), `${who}: query_entities lists the lines of ${check}`);
    }
    const named = await h.queries.execute(ctx, { entity_type: 'budget_lines', filters: { to_check: ['linked_values'] }, limit: 50 });
    const both = named.items.find((item: any) => item.label === 'Line both') as any;
    assert.deepEqual([both.metadata.to_check, both.metadata.to_check_names], [['run_build', 'linked_values'], ['en: Run or build; fr: Run ou build; de: Run oder Build; es: Run o build',
      'en: Linked values; fr: Valeurs liées; de: Verknüpfte Werte; es: Valores vinculados']], `${who}: a row, the codes and their names`);
  }
  await runner.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.users.budgetOnly]);
  const ctx = aiContext(runner, s, s.users.budgetOnly);
  const detail = await h.queries.executeDetail(ctx, { entity_type: 'budget_lines', entity_id: s.lines.both.ref });
  const linked = detail.data.linked_values;
  if (process.env.SHOW_KAD) console.log(JSON.stringify(linked, null, 2));
  assert.deepEqual(detail.data.to_check, ['run_build', 'linked_values'], 'the detail\'s row');
  assert.equal(linked.status, 'to_check');
  assert.deepEqual(linked.fields, [
    { check: 'run_build', field: 'Run or build', proposed_by: { dimension: 'Internal order', value: 'oi1' }, expected: 'build', line_value: 'run', state: 'different' },
    { check: 'linked_values', field: 'Activity', proposed_by: { dimension: 'Internal order', value: 'oi1' }, expected: 'ops', line_value: 'dev', state: 'different' },
  ], 'each field by name, what proposes it, what is expected and what the line holds');
  assert.match(linked.explanation, /Activity: Internal order oi1 proposes ops, the line holds dev/);
  assert.doesNotMatch(JSON.stringify(linked), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no id');
  const empty = (await h.queries.executeDetail(ctx, { entity_type: 'budget_lines', entity_id: s.lines.twoEmpty.ref })).data.linked_values;
  assert.deepEqual(empty.fields.filter((field: any) => field.state !== 'match').map((field: any) => [field.field, field.proposed_by.dimension, field.expected, field.line_value, field.state]),
    [['Priority', 'Domain', 'pri1', null, 'empty']], 'an empty field of a second dimension');
  assert.equal((await h.queries.executeDetail(ctx, { entity_type: 'budget_lines', entity_id: s.lines.conforms.ref })).data.linked_values.status, 'conforms');
  const byDefault = (await h.queries.executeDetail(ctx, { entity_type: 'budget_lines', entity_id: s.lines.defaultDifferent.ref })).data.linked_values;
  assert.deepEqual(byDefault.fields.map((field: any) => [field.field, field.proposed_by, field.expected, field.line_value, field.state]),
    [['Cost pool', { dimension: 'the analytics dimension', value: 'def1' }, 'pool1', 'pool2', 'different']], 'the unnamed default dimension as the carrier');
  assert.equal((await h.queries.executeDetail(ctx, { entity_type: 'budget_lines', entity_id: s.lines.noCarrier.ref })).data.linked_values.status, 'not_expected');
  console.log('ok - Kad and the MCP server: the codes filter and count as the tile, a line\'s detail says what is proposed and what the line holds');
}

async function testLimitedPerson(h: Harness, runner: QueryRunner, s: Seed) {
  if (!(await runner.query(`SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present`))[0].present) {
    if (process.env.CI) assert.fail('CI installs kanap_data_limited before the migrations');
    console.log('skip - kanap_data_limited not installed');
    return;
  }
  const expected = truth();
  const ofA = Object.fromEntries(Object.entries(expected).filter(([label]) => s.lines[label].company === 'a'));
  for (const check of ['run_build', 'linked_values'] as const) {
    assert.ok(failing(ofA, check).length > 0 && failing(ofA, check).length < failing(expected, check).length, `company A has some of the lines failing ${check}`);
  }
  assert.equal((await runner.query(`SELECT data_access_apply($1) AS mode`, [s.users.limited]))[0].mode, 'limited');
  assert.deepEqual(await listTable(h, runner, s), ofA, 'the list\'s SQL on the lines of company A only');
  assert.deepEqual(await rowsTable(h, runner, s), ofA, 'the rows of company A only');
  assert.deepEqual(await evaluatorTable(runner, s), ofA, 'the evaluator reads the lines of company A only');
  for (const check of ['run_build', 'linked_values'] as const) {
    assert.deepEqual(await filtered(h, runner, s, check), failing(ofA, check), `the filter on ${check}`);
    assert.equal(await tileCount(h, runner, check), failing(ofA, check).length, `the tile's count of ${check}`);
  }
  const reader = { manager: runner.manager, isAdmin: false, permissions: { budget: 'reader' } };
  assert.equal((await h.controller.linkedValues(s.lines.dimDifferent.ref, reader)).linked_values.length, 2, 'the route on a line of company A');
  await assert.rejects(h.controller.linkedValues(s.lines.dimEmpty.ref, reader), (error: any) => error?.status === 404, 'a line of company B is 404, as a missing one');
  const counted = await h.aggregates.execute(aiContext(runner, s, s.users.limited), { entity_type: 'budget_lines', group_by: 'nature', filters: { to_check: ['linked_values'] } });
  assert.equal(counted.total, failing(ofA, 'linked_values').length, 'Kad counts their lines only');
  console.log('ok - a person limited to one company reads, counts and lists the lines of that company only');
}

async function inTransaction(h: Harness, fn: (runner: QueryRunner, s: Seed) => Promise<void>) {
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner, await seed(runner));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function run() {
  const h = await createHarness();
  try {
    await inTransaction(h, async (runner, s) => {
      await testParity(h, runner, s);
      await testChanges(h, runner, s);
      const before = await linesState(runner, s);
      await testRoute(h, runner, s);
      assert.deepEqual(await linesState(runner, s), before, 'the route writes no line');
      await testKad(h, runner, s);
      assert.deepEqual(await linesState(runner, s), before, 'Kad writes no line');
    });
    // `data_access_apply` limits the rest of its transaction: a transaction of its own.
    await inTransaction(h, (runner, s) => testLimitedPerson(h, runner, s));
  } finally {
    await h.app.close();
  }
  console.log('budget-line-linked-checks.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
