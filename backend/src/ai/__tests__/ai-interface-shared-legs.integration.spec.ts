// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { listSharedLegs, readSharedLegConfigurations, readSharedLegUsages } from '../../interface-shared-legs/interface-shared-legs-read';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedFork, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';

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
  const reader = await seedPerson(runner, w.tenantId, { first: 'Rea', last: 'Der' }, { applications: 'reader', companies: 'reader' });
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
  assert.ok(all.shared_leg_note.includes('not read by this family for now'));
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
  assert.deepEqual(grouped.groups.map((g: any) => [g.key, g.count]), [['Pharmacy', 2], ['Patient records', 1]]);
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
  const byPath = Object.fromEntries(data.configurations.map((row: any) => [row.path, [row.unused, row.usage_count, row.source_companies,
    row.source_environment_name, row.environments]]));
  assert.deepEqual(byPath, {
    'Patient records (prod · North) → Hub (prod)': [false, 2, 'North', 'Prod', 'prod'],
    'Patient records (prod · South) → Hub (prod)': [true, 0, 'South', 'Prod', null],
  });
  const usages = data.usages.map((row: any) => [row.interface_reference, row.interface_instance, row.environment_name, row.shared_configuration]).sort();
  assert.deepEqual(usages, [['INT-12', 'Group', 'QA', false], ['INT-12', 'North', 'Prod', true], ['INT-13', 'North', 'Prod', true]]);
  assert.deepEqual(data.unbound_interfaces, [{ interface_reference: 'INT-14', interface: 'Archive movements' }]);
  assert.match(data.shared_leg_note, /never say a configuration has none/);
  assert.deepEqual(uuidsBesideOwnId(detail), []);

  // The configurations and usages of the routes' services.
  const reader = { tenantId: w.tenantId, userId: w.reader.id, isAdmin: false, permissions: { applications: 'reader' } } as any;
  const configurations = await readSharedLegConfigurations(runner.manager, reader, w.extract);
  assert.deepEqual(configurations.items.map((row) => row.usage_count).sort(), data.configurations.map((row: any) => row.usage_count).sort());
  const service = await readSharedLegUsages(runner.manager, reader, w.extract);
  assert.deepEqual([service.items.length, service.unbound_interfaces.length], [data.usages.length, data.unbound_interfaces.length]);

  // Without the right on companies: the companies withheld with the reason, never "shared" nor empty.
  const landscape: any = await h.tools.execute(ctx(runner, w.tenantId, w.landscape.id), 'get_entity_detail', { entity_type: FAMILY, entity_id: w.extract });
  assert.deepEqual(landscape.fields_withheld.map((entry: any) => entry.field), ['configurations.source_companies', 'configurations.target_companies']);
  assert.match(landscape.fields_withheld[0].reason, /right on companies/);
  assert.ok(landscape.data.configurations.every((row: any) => row.source_companies === null && !row.path.includes('North')));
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
 * and the planner estimates the reads from the small set. The list stays under 2 s; the detail is measured.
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
  const list = await timed(() => h.executor.execute(c, { entity_type: FAMILY, filters: { usage_count: { op: 'gt', value: 100 } } }));
  const detail = await timed(() => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract }));
  assert.deepEqual([names(list.value), detail.value.data.usages_total], [['Movements'], detail.value.data.usage_count]);
  assert.ok(detail.value.data.usage_count > 4000);
  console.log(`  ms with 4,000 more usages and 1,000 more half-interfaces, statistics of the small set: list ${list.ms}, detail ${detail.ms}`);
  // The list stays under 2 s. The detail reads the definition's line of `readMiddlewareLegInventory`, whose flows and usages
  // statements take seconds here (48 ms once analyzed): a defect of that service, outside this lot, measured and not asserted.
  assert.ok(list.ms < 2000, `${list.ms} ms`);
}

/** With the model off: every tool that takes a family refuses it; no family list holds it. */
async function testModelOff(h: Harness, runner: QueryRunner, w: World) {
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
      ['as many queries for 1 and 30 more', testVolume],
      ['4,000 more usages under the statistics of the small set', testStale],
    ] as const) {
      await scenario(h, runner, w);
      console.log(`ok - ${name}`);
    }
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, runner, w);
    console.log('ok - off: the family refused by every tool, in no list');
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
