// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { listSharedLegs, readSharedLegConfigurations, readSharedLegUsages } from '../../interface-shared-legs/interface-shared-legs-read';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedFork, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';
import { assertNoScanPerRow, type Statement } from '../../interfaces/__tests__/plan-scans';

// Kad and the MCP server read the half-interfaces of the middlewares (IF08c-1): the family `interface_shared_legs`, in a
// list (filters by middleware, business application by name or APP-n, direction, search; sorts; groups) and in a detail
// (the definition, its configurations used and unused, its usages by interface and instance, the interfaces attached
// without usage), with the counts of the routes' services. The rights of the routes (Applications reader; a restricted
// Business Contributor and a person without the right refused), the companies of the deployments withheld without the
// right on companies, another tenant, no id but the record's own, as many queries for 1 and 30 more definitions or
// usages. With the target model off, every tool that takes a family refuses it, and no family list holds it.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-interface-shared-legs-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const FAMILY = 'interface_shared_legs';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any; policy: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-shared-legs.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { AiAggregateExecutor } = require('../query/ai-aggregate.executor');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const policy = app.get(AiPolicyService);
  policy.assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), executor: app.get(AiQueryExecutor), aggregates: app.get(AiAggregateExecutor),
    tools: app.get(AiToolRegistry), policy };
}

function ctx(runner: QueryRunner, tenantId: string, userId: string) {
  return { tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const names = (result: any) => result.items.map((item: any) => item.label);
const forbidden = (error: any) => error?.getStatus?.() === 403;
/** Every UUID of a value but the record's own `id` (a list item, a detail's entity). */
function uuidsBesideOwnId(value: unknown): string[] {
  const text = JSON.stringify(value, (key, entry) => (key === 'id' ? undefined : entry));
  return text.match(new RegExp(UUID.source, 'gi')) ?? [];
}

/** Queries sent while `run` runs. */
async function counted(runner: QueryRunner, run: () => Promise<unknown>): Promise<number> {
  const original = runner.query.bind(runner);
  let count = 0;
  (runner as any).query = (...args: any[]) => { count += 1; return (original as any)(...args); };
  try { await run(); } finally { (runner as any).query = original; }
  return count;
}

async function seed(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0];
  // A half-interface no interface uses, and an interface whose leg uses Movements without any usage.
  const unused = (await one(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
    trigger_type, integration_pattern, data_format) VALUES ($1, 'Unused orders', 'load', $2, $3, 'schedule', 'batch', 'csv') RETURNING id`,
  [w.tenantId, w.pharmacy, w.hub])).id as string;
  const attached = (await one(`INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id,
    target_application_id, data_category, integration_route_type, lifecycle) VALUES ($1, 'INT-14', 'Archive movements', 'Archive', $2, $3,
    'operational', 'via_middleware', 'active') RETURNING id`, [w.tenantId, w.records, w.lab])).id as string;
  await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
    VALUES ($1, $2, 'extract', 'source', 'middleware', 0, $3)`, [w.tenantId, attached, w.extract]);
  const refs = Object.fromEntries((await runner.query('SELECT id::text AS id, sequential_id FROM applications WHERE tenant_id = $1', [w.tenantId]))
    .map((row: any) => [row.id, row.sequential_id]));
  const reader = await seedPerson(runner, w.tenantId, { first: 'Rea', last: 'Der' }, { applications: 'reader', companies: 'reader', infrastructure: 'reader' });
  const landscape = await seedPerson(runner, w.tenantId, { first: 'Lan', last: 'Dscape' }, { applications: 'reader' });
  const restricted = await seedPerson(runner, w.tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', companies: 'reader' },
    { exactRoleName: 'Business Contributor' });
  const budget = await seedPerson(runner, w.tenantId, { first: 'Bud', last: 'Get' }, { budget: 'reader' });
  return { ...w, unused, attached, refs, reader, landscape, restricted, budget };
}
type World = Awaited<ReturnType<typeof seed>>;

async function testList(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const list = (filters: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => h.executor.execute(c, { entity_type: FAMILY, filters, ...extra });
  const all = await list();
  assert.deepEqual(names(all), ['Movements', 'Prescriptions', 'Unused orders'], 'every definition, those without interface included');
  assert.equal(all.total, 3);
  assert.ok(all.shared_leg_note.includes('names its network links by their connection'));
  const counts = (result: any) => Object.fromEntries(result.items.map((item: any) => [item.label, [item.metadata.interface_count,
    item.metadata.interface_instance_count, item.metadata.usage_count, item.metadata.configuration_count]]));
  // Movements: INT-12 and INT-13 through the northern configuration, INT-12 in QA on its own; the southern one is unused.
  assert.deepEqual(counts(all), { Movements: [2, 3, 3, 2], Prescriptions: [1, 1, 1, 1], 'Unused orders': [0, 0, 0, 0] });
  const movements = all.items[0].metadata;
  assert.deepEqual([movements.leg_type, movements.middleware, movements.middleware_reference, movements.business_application,
    movements.business_application_reference], ['extract', 'Hub', w.refs[w.hub], 'Patient records', w.refs[w.records]]);
  assert.match(w.refs[w.hub], /^APP-\d+$/);
  assert.deepEqual(uuidsBesideOwnId(all), [], 'no id but the record\'s own');

  // Each filter, the applications by name or APP-n, never an id; the search; a sort.
  assert.deepEqual(names(await list({ leg_type: ['load'] })), ['Prescriptions', 'Unused orders']);
  assert.deepEqual(names(await list({ business_application: 'pharm' })), ['Prescriptions', 'Unused orders']);
  assert.deepEqual(names(await list({ business_application: w.refs[w.records] })), ['Movements']);
  assert.deepEqual(names(await list({ middleware: w.refs[w.hub] })).length, 3);
  assert.deepEqual(names(await list({ middleware: 'Laboratory' })), []);
  assert.deepEqual(names(await list({ name: 'orders' })), ['Unused orders']);
  assert.deepEqual(names(await list({ usage_count: { op: 'gt', value: 1 } })), ['Movements']);
  assert.deepEqual(names(await list({}, { q: 'prescr' })), ['Prescriptions']);
  assert.deepEqual(names(await list({}, { q: w.refs[w.records] })), ['Movements']);
  const sorted = await list({}, { sort: { field: 'usage_count', direction: 'asc' } });
  assert.deepEqual([names(sorted), sorted.sort.field], [['Unused orders', 'Prescriptions', 'Movements'], 'usage_count']);
  const paged = await list({}, { limit: 2, page: 2 });
  assert.deepEqual([names(paged), paged.total, paged.truncated], [['Unused orders'], 3, false]);

  // The same definitions and counts as the route's service, for the same middleware, application and side.
  const reader = { tenantId: w.tenantId, userId: w.reader.id, isAdmin: false, permissions: { applications: 'reader' } };
  const service = await listSharedLegs(runner.manager, reader as any, { middleware_application_id: w.hub, application_id: w.pharmacy, side: 'target' });
  const tool = await list({ middleware: 'Hub', business_application: w.refs[w.pharmacy], leg_type: ['load'] });
  assert.deepEqual(tool.items.map((item: any) => [item.label, item.metadata.usage_count, item.metadata.configuration_count]),
    service.items.map((row) => [row.name, row.usage_count, row.configuration_count]));

  // Through the tools: the direction named, the groups, the values.
  const named: any = await h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { leg_type: ['Extract'] } });
  assert.deepEqual(named.items.map((item: any) => [item.label, item.metadata.leg_type_name]), [['Movements', 'Extract']]);
  const grouped: any = await h.tools.execute(c, 'aggregate_entities', { entity_type: FAMILY, group_by: 'business_application' });
  assert.deepEqual(grouped.groups.map((g: any) => [g.key, g.reference, g.count]),
    [['Pharmacy', w.refs[w.pharmacy], 2], ['Patient records', w.refs[w.records], 1]]);
  const values: any = await h.tools.execute(c, 'get_filter_values', { entity_type: FAMILY, fields: ['leg_type'] });
  assert.deepEqual(values.values.leg_type, ['extract', 'load']);
  const described: any = await h.tools.execute(c, 'describe_entity_filters', { entity_type: FAMILY });
  assert.ok(JSON.stringify(described).includes('business_application'));
}

async function testDetail(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const detail: any = await h.tools.execute(c, 'get_entity_detail', { entity_type: FAMILY, entity_id: 'Movements' });
  assert.equal(detail.entity.id, w.extract, 'found by its exact name');
  const data = detail.data;
  assert.deepEqual([data.name, data.leg_type_name, data.interface_count, data.usage_count, data.configuration_count], ['Movements', 'Extract', 2, 3, 2]);
  assert.equal(detail.fields_withheld, undefined);
  assert.deepEqual([detail.truncated, detail.complete], [false, true]);
  // Each end once: its application with its APP-n and the deployment's label; each configuration its mark.
  const [records, hub] = [`Patient records (${w.refs[w.records]})`, `Hub (${w.refs[w.hub]})`];
  const bySource = Object.fromEntries(data.configurations.map((row: any) => [row.source, [row.target, row.unused, row.usage_count,
    row.source_environment_name, row.environments]]));
  assert.deepEqual(bySource, {
    [`${records} · prod · North`]: [`${hub} · prod`, false, 2, 'Prod', 'prod'],
    [`${records} · prod · South`]: [`${hub} · prod`, true, 0, 'Prod', null],
  });
  const north = data.configurations.find((row: any) => row.source.endsWith('North')).configuration;
  assert.deepEqual(data.configurations.map((row: any) => row.configuration).sort(), ['C1', 'C2']);
  const usages = data.usages.map((row: any) => [row.interface_reference, row.interface_instance, row.environment_name, row.configuration,
    row.path ?? null]).sort();
  assert.deepEqual(usages, [
    ['INT-12', 'Group', 'QA', null, `${records} · qa → ${hub} · qa`],
    ['INT-12', 'North', 'Prod', north, null],
    ['INT-13', 'North', 'Prod', north, null],
  ], 'a usage names its configuration by its mark, its own path when it has no shared one');
  assert.deepEqual(data.unbound_interfaces, [{ interface_reference: 'INT-14', interface: 'Archive movements' }]);
  assert.match(data.shared_leg_note, /never say a configuration has none/);
  assert.deepEqual(uuidsBesideOwnId(detail), []);

  // The configurations and usages of the routes' services.
  const reader = { tenantId: w.tenantId, userId: w.reader.id, isAdmin: false, permissions: { applications: 'reader' } } as any;
  const configurations = await readSharedLegConfigurations(runner.manager, reader, w.extract);
  assert.deepEqual(configurations.items.map((row) => row.usage_count).sort(), data.configurations.map((row: any) => row.usage_count).sort());
  const service = await readSharedLegUsages(runner.manager, reader, w.extract);
  assert.deepEqual([service.items.length, service.unbound_interfaces.length], [data.usages.length, data.unbound_interfaces.length]);

  // Without the right on companies: withheld with the reason, never "shared" nor empty; the two configurations stay apart by their mark.
  const landscape: any = await h.tools.execute(ctx(runner, w.tenantId, w.landscape.id), 'get_entity_detail', { entity_type: FAMILY, entity_id: w.extract });
  assert.deepEqual(landscape.fields_withheld.map((entry: any) => entry.field), ['deployments.companies', 'configurations.network_links']);
  assert.match(landscape.fields_withheld[0].reason, /right on companies/);
  assert.deepEqual(landscape.data.configurations.map((row: any) => [row.configuration, row.source]).sort(),
    [['C1', `${records} · prod`], ['C2', `${records} · prod`]]);
  // A half-interface without interface, unknown names and ids.
  const lone: any = await h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.unused });
  assert.deepEqual([lone.data.configurations, lone.data.usages, lone.data.unbound_interfaces], [[], [], []]);
  await assert.rejects(() => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: 'Nothing like it' }), /No interface_shared_legs record matches/);

  // The history of a half-interface is read by the record history route.
  const history: any = await h.tools.execute(c, 'get_record_history', { entity_type: FAMILY, entity_id: w.extract });
  assert.deepEqual(history.entity, { type: FAMILY, id: w.extract });
}

async function testRights(h: Harness, runner: QueryRunner, w: World) {
  for (const person of [w.restricted, w.budget]) {
    const c = ctx(runner, w.tenantId, person.id);
    await assert.rejects(() => h.tools.execute(c, 'query_entities', { entity_type: FAMILY }), forbidden);
    await assert.rejects(() => h.executor.execute(c, { entity_type: FAMILY }), forbidden, 'the executor checks the right again');
    await assert.rejects(() => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract }), forbidden);
    await assert.rejects(() => h.aggregates.execute(c, { entity_type: FAMILY, group_by: 'leg_type' }), forbidden);
    const { readable } = await h.policy.listReadableFamilies(c, [FAMILY, 'interfaces'], runner.manager, []);
    assert.deepEqual(readable, []);
  }
}

/** Another tenant reads its own half-interfaces; this tenant's id is not found there. */
async function testOtherTenant(h: Harness, runner: QueryRunner, w: World) {
  const fork = await seedFork(runner, 'load');
  const admin = await seedPerson(runner, fork.tenantId, { first: 'Oth', last: 'Er' }, { applications: 'admin', companies: 'admin' });
  const c = ctx(runner, fork.tenantId, admin.id);
  assert.deepEqual(names(await h.executor.execute(c, { entity_type: FAMILY })), ['Movements']);
  await assert.rejects(() => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract }), /No interface_shared_legs record matches/);
  // A person of the first tenant in a session of the other is refused by the services' reader.
  await assert.rejects(() => h.executor.execute(ctx(runner, w.tenantId, w.reader.id), { entity_type: FAMILY }), forbidden);
  await setCurrentTenant(runner, w.tenantId);
}

/** As many queries for the list and the detail with 1 and 30 more definitions and usages. */
async function testVolume(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const [ends] = await runner.query('SELECT source_instance_id, target_instance_id FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2',
    [w.tenantId, w.northExtract]);
  const add = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
        trigger_type, integration_pattern, data_format) VALUES ($1, $2, 'extract', $3, $4, 'schedule', 'batch', 'csv')`,
      [w.tenantId, `Volume ${n}-${i}`, w.records, w.hub]);
      const intf = (await runner.query(`INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id,
        target_application_id, data_category, integration_route_type, lifecycle) VALUES ($1, $2, $3, 'Volume', $4, $5, 'operational', 'via_middleware',
        'active') RETURNING id`, [w.tenantId, `INT-${1000 + n * 100 + i}`, `Volume flow ${n}-${i}`, w.records, w.lab]))[0].id;
      const leg = (await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
        VALUES ($1, $2, 'extract', 'source', 'middleware', 0, $3) RETURNING id`, [w.tenantId, intf, w.extract]))[0].id;
      const path = (await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        VALUES ($1, $2, 'prod', 'active') RETURNING id`, [w.tenantId, intf]))[0].id;
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status) VALUES ($1, $2, $3, 'prod', $4, $5, $6, $7, $8, NULL)`,
      [w.tenantId, intf, path, leg, ends.source_instance_id, ends.target_instance_id, w.northExtract, w.extract]);
    }
  };
  const measure = async () => [
    await counted(runner, () => h.executor.execute(c, { entity_type: FAMILY, limit: 100 })),
    await counted(runner, () => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract })),
  ];
  await add(1);
  const single = await measure();
  await add(29);
  assert.deepEqual(await measure(), single, 'queries for 1 and 30 more definitions and usages');
  const detail = await h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract });
  assert.equal(detail.data.usage_count, 33);
  console.log(`  queries (list, detail): ${JSON.stringify(single)}`);
  // Past 50 rows a list of the detail is cut, with its total and a sentence; a page of the list and the detail fit the MCP's limit.
  await add(20);
  const long: any = await h.tools.execute(c, 'get_entity_detail', { entity_type: FAMILY, entity_id: w.extract });
  assert.deepEqual([long.data.usages.length, long.data.usages_total], [50, 53]);
  assert.match(long.data.usages_note, /The first 50 of 53/);
  const page: any = await h.tools.execute(c, 'query_entities', { entity_type: FAMILY, limit: 50 });
  assert.deepEqual([page.returned, page.total, page.truncated], [50, 53, true]);
  for (const answer of [long, page]) assert.ok(JSON.stringify(answer).length < 64_000, String(JSON.stringify(answer).length));
  console.log(`  characters (detail with 53 usages, a page of 50): ${JSON.stringify(long).length}, ${JSON.stringify(page).length}`);
}

/**
 * 4,000 more usages of Movements and 1,000 more half-interfaces, never analyzed: uncommitted, no statistics see them,
 * and the planner estimates the reads from the small set. No statement of the list scans a table of the model per row,
 * counted in rows whatever the load; the times are printed.
 */
async function testStale(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const [ends] = await runner.query('SELECT source_instance_id, target_instance_id FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2',
    [w.tenantId, w.northExtract]);
  const bulk = `(SELECT id FROM interfaces WHERE tenant_id = $1 AND name LIKE 'Bulk %')`;
  await runner.query(`INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id, target_application_id,
    data_category, integration_route_type, lifecycle) SELECT $1, 'INT-' || (5000 + g), 'Bulk ' || g, 'Volume', $2, $3, 'operational',
    'via_middleware', 'active' FROM generate_series(1, 4000) g`, [w.tenantId, w.records, w.lab]);
  await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
    SELECT $1, id, 'extract', 'source', 'middleware', 0, $2 FROM ${bulk} x`, [w.tenantId, w.extract]);
  await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, id, 'prod', 'active' FROM ${bulk} x`,
    [w.tenantId]);
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
      target_instance_id, shared_config_id, shared_leg_id, status)
    SELECT $1, p.interface_id, p.id, 'prod', l.id, $2, $3, $4, $5, NULL FROM interface_instances p
      JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
     WHERE p.tenant_id = $1 AND p.interface_id IN ${bulk}`, [w.tenantId, ends.source_instance_id, ends.target_instance_id, w.northExtract, w.extract]);
  await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
    integration_pattern, data_format) SELECT $1, 'Bulk leg ' || g, 'load', $2, $3, 'schedule', 'batch', 'csv' FROM generate_series(1, 1000) g`,
  [w.tenantId, w.pharmacy, w.hub]);
  const timed = async (run: () => Promise<any>) => { const t0 = Date.now(); const value = await run(); return { value, ms: Date.now() - t0 }; };
  // The statements `run` sends, for the proof of their plan.
  const captured = async (run: () => Promise<any>) => {
    const statements: Statement[] = [];
    const query = runner.query.bind(runner);
    (runner as any).query = (...args: any[]) => { if (typeof args[0] === 'string') statements.push([args[0], args[1]]); return (query as any)(...args); };
    try { return { ...await timed(run), statements }; } finally { (runner as any).query = query; }
  };
  const list = await captured(() => h.executor.execute(c, { entity_type: FAMILY, filters: { usage_count: { op: 'gt', value: 100 } } }));
  const detail = await captured(() => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract }));
  assert.deepEqual([names(list.value), detail.value.data.usages_total], [['Movements'], detail.value.data.usage_count]);
  assert.ok(detail.value.data.usage_count > 4000);
  console.log(`  ms with 4,000 more usages and 1,000 more half-interfaces, statistics of the small set: list ${list.ms}, detail ${detail.ms}`);
  // The list's counts and the detail's usages are read one table at a time by ids: no scan per row whatever the statistics.
  console.log(`  list plan: ${await assertNoScanPerRow(w.tenantId, list.statements, 'list', { runner })}`);
  console.log(`  detail plan: ${await assertNoScanPerRow(w.tenantId, detail.statements, 'detail', { runner })}`);
}

/** Inside a savepoint: what `run` writes is undone. */
async function undone(runner: QueryRunner, run: () => Promise<void>) {
  await runner.query('SAVEPOINT shared_legs_case');
  try { await run(); } finally { await runner.query('ROLLBACK TO SAVEPOINT shared_legs_case'); }
}

/**
 * Two half-interfaces of one name are refused with their middlewares, the list tells them apart; two applications of
 * one name group apart; an APP-n is compared exactly in q; an unknown APP-n in a filter is said.
 */
async function testHomonyms(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  await undone(runner, async () => {
    const app = async (name: string) => (await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id, sequential_id',
      [w.tenantId, name]))[0] as { id: string; sequential_id: string };
    const definition = async (name: string, business: string, middleware: string) => (await runner.query(`INSERT INTO interface_shared_legs
      (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
      VALUES ($1, $2, 'load', $3, $4, 'schedule', 'batch', 'csv') RETURNING id`, [w.tenantId, name, business, middleware]))[0].id as string;
    const relay = await app('Relay');
    const second = await definition('Movements', w.lab, relay.id);
    for (const [tool, input] of [['get_entity_detail', { entity_type: FAMILY, entity_id: 'movements' }],
      ['get_record_history', { entity_type: FAMILY, entity_id: 'Movements' }]] as const) {
      await assert.rejects(() => h.tools.execute(c, tool, input), (error: any) => /names 2 half-interfaces: through Hub \(APP-\d+\), extract of Patient records; through Relay/.test(error?.message)
        && error.message.includes(`through Relay (${relay.sequential_id})`) && /filtered on name and middleware/.test(error.message), tool);
    }
    const meant = await h.executor.execute(c, { entity_type: FAMILY, filters: { name: 'Movements', middleware: 'Relay' } });
    assert.deepEqual(meant.items.map((item: any) => item.id), [second]);
    assert.equal((await h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: meant.items[0].id })).entity.id, second);

    // A second application named Pharmacy: its group stays apart, by its APP-n.
    const pharmacy = await app('Pharmacy');
    await definition('Other orders', pharmacy.id, w.hub);
    const grouped: any = await h.tools.execute(c, 'aggregate_entities', { entity_type: FAMILY, group_by: 'business_application' });
    assert.deepEqual(grouped.groups.filter((g: any) => g.key === 'Pharmacy').map((g: any) => [g.reference, g.count]),
      [[w.refs[w.pharmacy], 2], [pharmacy.sequential_id, 1]]);

    // APP-n exact in q: an application whose reference starts with another's is not found by the shorter one.
    let longer = pharmacy;
    while (!longer.sequential_id.toUpperCase().startsWith(`${w.refs[w.records]}`.toUpperCase())
      || longer.sequential_id.length === w.refs[w.records].length) longer = await app('Numbered');
    await definition('Numbered feed', longer.id, w.hub);
    assert.deepEqual(names(await h.executor.execute(c, { entity_type: FAMILY, q: w.refs[w.records] })), ['Movements']);
    assert.deepEqual(names(await h.executor.execute(c, { entity_type: FAMILY, q: longer.sequential_id })), ['Numbered feed']);

    // An APP-n naming no application is said, never a silent empty list; one naming an application without half-interface is not.
    const unknown = await h.executor.execute(c, { entity_type: FAMILY, filters: { business_application: 'APP-99999' } });
    assert.deepEqual([unknown.total, unknown.unmatched_note], [0,
      'No application has the reference given in business_application (APP-99999): the filter keeps no half-interface.']);
    const none = await h.executor.execute(c, { entity_type: FAMILY, filters: { middleware: relay.sequential_id, leg_type: ['extract'] } });
    assert.deepEqual([none.total, none.unmatched_note], [0, undefined]);
  });
}

/**
 * The worst detail: 60 configurations, 60 usages, 60 interfaces attached without usage, names of 115 characters and three
 * companies of 55 per deployment. Serialized as the MCP server writes it, it stays under 48,000 characters, with its totals.
 */
async function testWorstCase(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  await undone(runner, async () => {
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
    const long = (prefix: string) => `${prefix} ${'x'.repeat(115)}`.slice(0, 115);
    const [business, middleware, target] = [await one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [w.tenantId, long('Business')]),
      await one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [w.tenantId, long('Middleware')]),
      await one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [w.tenantId, long('Target')])];
    const companies: string[] = [];
    for (let n = 0; n < 3; n++) {
      const company = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`,
        [w.tenantId, `${'Company'.padEnd(52, 'y')} ${n}`.slice(0, 55)]);
      companies.push(company);
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [w.tenantId, business, company]);
    }
    const hub = await one("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", [w.tenantId, middleware]);
    const definition = await one(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
      trigger_type, integration_pattern, data_format) VALUES ($1, $2, 'extract', $3, $4, 'schedule', 'batch', 'csv') RETURNING id`,
    [w.tenantId, long('Worst'), business, middleware]);
    const flow = async (n: number) => one(`INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id,
      target_application_id, data_category, integration_route_type, lifecycle) VALUES ($1, $2, $3, 'Worst', $4, $5, 'operational', 'via_middleware', 'active')
      RETURNING id`, [w.tenantId, `INT-${7000 + n}`, long(`Flow ${n}`), business, target]);
    for (let n = 0; n < 60; n++) {
      const site = await one("INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', $3) RETURNING id",
        [w.tenantId, business, long(`Site ${n}`).slice(0, 60)]);
      for (const company of companies) {
        await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)',
          [w.tenantId, business, site, company]);
      }
      const config = await one(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [w.tenantId, definition, site, hub]);
      for (const bound of [true, false]) {
        const intf = await flow(bound ? n : 100 + n);
        const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
          VALUES ($1, $2, 'extract', 'source', 'middleware', 0, $3) RETURNING id`, [w.tenantId, intf, definition]);
        if (!bound) continue;
        const path = await one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, 'prod', $3, 'active')
          RETURNING id`, [w.tenantId, intf, long(`Instance ${n}`).slice(0, 60)]);
        await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
          source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status) VALUES ($1, $2, $3, 'prod', $4, $5, $6, $7, $8, NULL)`,
        [w.tenantId, intf, path, leg, site, hub, config, definition]);
      }
    }
    const detail: any = await h.tools.execute(c, 'get_entity_detail', { entity_type: FAMILY, entity_id: definition });
    const text = JSON.stringify(detail);
    console.log(`  characters of the worst detail, as the MCP server writes it: ${text.length}`);
    assert.ok(text.length < 48_000, String(text.length));
    assert.deepEqual([detail.data.configurations_total, detail.data.usages_total, detail.data.unbound_interfaces_total, detail.truncated, detail.complete],
      [60, 60, 60, true, false]);
    assert.ok(detail.data.configurations[0].source.includes('Company'), 'the companies are in the label');
    assert.match(detail.data.usages_note, new RegExp(`^The first ${detail.data.usages.length} of 60`));
  });
}

/**
 * A person whose data access is limited to North, under the limited role, as a request: the detail shows the companies of
 * the deployments that the configurations route shows the same person.
 */
async function testLimitedAccess(h: Harness, runner: QueryRunner, w: World) {
  const limited = await seedPerson(runner, w.tenantId, { first: 'Lim', last: 'Ited' }, { applications: 'reader', companies: 'reader' },
    { mode: 'limited', nodeCompanyId: w.north });
  await undone(runner, async () => {
    const { applyDataAccess } = require('../../data-access/data-access');
    assert.equal(await applyDataAccess(runner.manager, limited.id), 'limited');
    const reader = { tenantId: w.tenantId, userId: limited.id, isAdmin: false, permissions: { applications: 'reader', companies: 'reader' } } as any;
    const route = await readSharedLegConfigurations(runner.manager, reader, w.extract);
    const shown = route.items.map((row: any) => row.source_deployment?.companies.map((company: any) => company.name).join(', ')).sort();
    const detail: any = await h.executor.executeDetail(ctx(runner, w.tenantId, limited.id), { entity_type: FAMILY, entity_id: w.extract });
    const read = detail.data.configurations.map((row: any) => row.source.split(' · ').slice(2).join(' · ')).sort();
    console.log(`  limited to North: the route shows ${JSON.stringify(shown)}, the family ${JSON.stringify(read)}`);
    assert.deepEqual(read, shown);
  });
}

/** With the model off: every tool that takes a family refuses it; no family list holds it. */
async function testModelOff(h: Harness, runner: QueryRunner, w: World) {
  const { Features } = require('../../config/features');
  const c = ctx(runner, w.tenantId, w.reader.id);
  const disabled = (error: any) => error?.getStatus?.() === 403 && error.getResponse?.().code === 'FEATURE_DISABLED';
  for (const [tool, input] of [
    ['describe_entity_filters', { entity_type: FAMILY }],
    ['query_entities', { entity_type: FAMILY }],
    ['aggregate_entities', { entity_type: FAMILY, group_by: 'leg_type' }],
    ['get_filter_values', { entity_type: FAMILY, fields: ['leg_type'] }],
    ['get_entity_detail', { entity_type: FAMILY, entity_id: w.extract }],
    ['get_record_history', { entity_type: FAMILY, entity_id: w.extract }],
  ] as const) await assert.rejects(() => h.tools.execute(c, tool, input), disabled, tool);
  await assert.rejects(() => h.tools.execute(c, 'search_all', { query: 'Movements', entity_types: [FAMILY] }), /search_all/);
  await assert.rejects(() => h.executor.execute(c, { entity_type: FAMILY }), disabled, 'the executor too');
  // The feature first, as the route: a person without the right on applications reads the same refusal, in words of a read.
  for (const person of [w.reader, w.budget]) {
    await assert.rejects(() => h.tools.execute(ctx(runner, w.tenantId, person.id), 'query_entities', { entity_type: FAMILY }),
      (error: any) => disabled(error) && error.getResponse().message === 'The half-interfaces of the middlewares are not available yet in this deployment.');
  }
  // The vulnerabilities keep today's order: the right first.
  const feed = Features.VULNERABILITY_FEED_ENABLED;
  Features.VULNERABILITY_FEED_ENABLED = false;
  try {
    await assert.rejects(() => h.tools.execute(ctx(runner, w.tenantId, w.budget.id), 'query_entities', { entity_type: 'vulnerabilities' }),
      (error: any) => error?.getStatus?.() === 403 && error.getResponse?.().code !== 'FEATURE_DISABLED');
  } finally { Features.VULNERABILITY_FEED_ENABLED = feed; }
  // The refusal of a family without history names the families of today.
  const accounts = await seedPerson(runner, w.tenantId, { first: 'Acc', last: 'Ounts' }, { accounts: 'reader', applications: 'reader' });
  const noHistory = () => h.tools.execute(ctx(runner, w.tenantId, accounts.id), 'get_record_history', { entity_type: 'chart_of_accounts', entity_id: w.extract });
  await assert.rejects(noHistory, (error: any) => /The records with a history are: /.test(error?.message) && !error.message.includes('interface shared legs'));
  Features.INTERFACE_TARGET_MODEL = true;
  await assert.rejects(noHistory, (error: any) => error?.message?.includes('interface shared legs'));
  Features.INTERFACE_TARGET_MODEL = false;
  const { readable } = await h.policy.listReadableFamilies(c, [FAMILY, 'interfaces'], runner.manager, []);
  assert.deepEqual(readable, ['interfaces']);
  assert.equal(await h.policy.canReadEntityType(c, FAMILY, runner.manager), false);
  const search: any = await h.tools.execute(c, 'search_all', { query: 'Movements' });
  assert.ok(!JSON.stringify(search).includes(FAMILY), 'search_all names no half-interface');
}

async function run() {
  const h = await createHarness();
  const { Features } = require('../../config/features');
  const targetModel = Features.INTERFACE_TARGET_MODEL;
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const w = await seed(runner);
    Features.INTERFACE_TARGET_MODEL = true;
    for (const [name, scenario] of [
      ['the list, its filters, sorts, groups and values, as the service', testList],
      ['the detail: configurations used and unused, usages, attached interfaces, companies withheld', testDetail],
      ['the rights of the routes', testRights],
      ['another tenant', testOtherTenant],
      ['two half-interfaces of one name, two applications of one name, APP-n exact and unknown', testHomonyms],
      ['the worst detail within the MCP limit', testWorstCase],
      ['as many queries for 1 and 30 more', testVolume],
      ['4,000 more usages under the statistics of the small set', testStale],
    ] as const) {
      await scenario(h, runner, w);
      console.log(`ok - ${name}`);
    }
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, runner, w);
    console.log('ok - off: the family refused by every tool, in no list');
    Features.INTERFACE_TARGET_MODEL = true;
    await testLimitedAccess(h, runner, w);
    console.log('ok - limited data access: the companies the route shows');
  } finally {
    Features.INTERFACE_TARGET_MODEL = targetModel;
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-interface-shared-legs.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
