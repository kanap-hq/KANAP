// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedFork, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';
import { readMiddlewareLegInventory, type MiddlewareLegFilters } from '../../interfaces/interface-application-read';
import { cutText } from '../query/ai-interface-shared-legs.query';

// Kad and the MCP server read the inventory of a middleware (IF08c-2): `interface_shared_legs` given `inventory_of` lists
// the Legs tab of the application, its half-interfaces and the private legs through it, through `readMiddlewareLegInventory`:
// the same rows, total and filters as the service for the same person, a page at a time, within a character budget. The
// detail of a half-interface names the network links of its configurations (withheld without Infrastructure), and
// search_all finds a half-interface by its name. Rights of the routes, another tenant, no id, queries constant with the
// volume; with the target model off nothing of it is read.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-middleware-leg-inventory-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const FAMILY = 'interface_shared_legs';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-middleware-leg-inventory.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { AiAggregateExecutor } = require('../query/ai-aggregate.executor');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), executor: app.get(AiQueryExecutor), aggregates: app.get(AiAggregateExecutor),
    tools: app.get(AiToolRegistry) };
}

function ctx(runner: QueryRunner, tenantId: string, userId: string) {
  return { tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const forbidden = (error: any) => error?.getStatus?.() === 403;
const disabled = (error: any) => forbidden(error) && error.getResponse?.().code === 'FEATURE_DISABLED';

/** Queries sent while `run` runs. */
async function counted(runner: QueryRunner, run: () => Promise<unknown>): Promise<number> {
  const original = runner.query.bind(runner);
  let count = 0;
  (runner as any).query = (...args: any[]) => { count += 1; return (original as any)(...args); };
  try { await run(); } finally { (runner as any).query = original; }
  return count;
}

/** Inside a savepoint: what `run` writes is undone. */
async function undone(runner: QueryRunner, run: () => Promise<void>) {
  await runner.query('SAVEPOINT inventory_case');
  try { await run(); } finally { await runner.query('ROLLBACK TO SAVEPOINT inventory_case'); }
}

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;

/** An interface with one private extract leg whose usage runs from a deployment of `source` to the Hub deployment. */
async function privateExtract(runner: QueryRunner, w: { tenantId: string; lab: string; central: string }, source: { app: string; deployment: string },
  reference: string, name: string) {
  const intf = await one(runner, `INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id,
    target_application_id, data_category, integration_route_type, lifecycle) VALUES ($1, $2, $3, 'Archive', $4, $5, 'operational', 'via_middleware',
    'active') RETURNING id`, [w.tenantId, reference, name, source.app, w.lab]);
  const leg = await one(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, trigger_type,
    integration_pattern, data_format) VALUES ($1, $2, 'extract', 'source', 'middleware', 0, 'schedule', 'batch', 'json') RETURNING id`, [w.tenantId, intf]);
  const path = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active')
    RETURNING id`, [w.tenantId, intf]);
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
    target_instance_id, status) VALUES ($1, $2, $3, 'prod', $4, $5, $6, 'active')`, [w.tenantId, intf, path, leg, source.deployment, w.central]);
  return intf;
}

async function seed(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
    trigger_type, integration_pattern, data_format) VALUES ($1, 'Unused orders', 'load', $2, $3, 'schedule', 'batch', 'csv')`, [w.tenantId, w.pharmacy, w.hub]);
  const [{ source_instance_id: northSource }] = await runner.query('SELECT source_instance_id FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2',
    [w.tenantId, w.northExtract]);
  const records = { app: w.records, deployment: northSource as string };
  // The second private leg through Hub (the first: the load leg of INT-12, Lab movements).
  await privateExtract(runner, w, records, 'INT-15', 'Archive feed');
  const refs = Object.fromEntries((await runner.query('SELECT id::text AS id, sequential_id FROM applications WHERE tenant_id = $1', [w.tenantId]))
    .map((row: any) => [row.id, row.sequential_id]));
  const connection = (n: number, name = `Link ${n}`) => one(runner, `INSERT INTO connections (tenant_id, name, topology, connection_reference)
    VALUES ($1, $2, 'server_to_server', $3) RETURNING id`, [w.tenantId, name, `CONN-${n}`]);
  const link = async (config: string, connectionId: string) => runner.query(
    'INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1, $2, $3)', [w.tenantId, config, connectionId]);
  // Two network links on the northern configuration of Movements; none on the southern one.
  await link(w.northExtract, await connection(1, 'Lille VPN'));
  await link(w.northExtract, await connection(2, 'Backbone'));
  const reader = await seedPerson(runner, w.tenantId, { first: 'Rea', last: 'Der' }, { applications: 'reader', companies: 'reader', infrastructure: 'reader' });
  const landscape = await seedPerson(runner, w.tenantId, { first: 'Lan', last: 'Dscape' }, { applications: 'reader' });
  const restricted = await seedPerson(runner, w.tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'reader' },
    { exactRoleName: 'Business Contributor' });
  const budget = await seedPerson(runner, w.tenantId, { first: 'Bud', last: 'Get' }, { budget: 'reader' });
  return { ...w, recordsEnd: records, refs, connection, link, reader, landscape, restricted, budget };
}
type World = Awaited<ReturnType<typeof seed>>;

const serviceReader = (w: World, userId: string) => ({ tenantId: w.tenantId, userId, isAdmin: false, permissions: { applications: 'reader' } } as any);
/** The rows of the service for the same person and filters, as the family names them. */
async function service(runner: QueryRunner, w: World, page: { limit: number; offset: number }, filters: MiddlewareLegFilters = {}) {
  const { items, total } = await readMiddlewareLegInventory(runner.manager, w.tenantId, serviceReader(w, w.reader.id), w.hub, page, filters);
  return { total, rows: items.map((line) => [line.kind, cutText(line.kind === 'definition' ? line.shared_leg_name : line.interface?.name ?? null).text,
    line.usage_count, line.interface_count, line.interface_instance_count, line.flow_count]) };
}
const rows = (result: any) => result.items.map((item: any) => [item.metadata.kind, item.label, item.metadata.usage_count,
  item.metadata.interface_count, item.metadata.interface_instance_count, item.metadata.flow_count]);

async function testInventory(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const hub = w.refs[w.hub];
  const list = (filters: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { inventory_of: hub, ...filters }, ...extra });
  const all: any = await list();
  assert.deepEqual(all.items.map((item: any) => [item.label, item.metadata.kind_name, item.metadata.leg_type, item.metadata.business_application]), [
    ['Lab movements', 'Private leg', 'load', 'Laboratory'],
    ['Archive feed', 'Private leg', 'extract', 'Patient records'],
    ['Movements', 'Half-interface', 'extract', 'Patient records'],
    ['Prescriptions', 'Half-interface', 'load', 'Pharmacy'],
    ['Unused orders', 'Half-interface', 'load', 'Pharmacy'],
  ], 'the tab\'s rows, in its order, the kind named');
  assert.deepEqual([all.total, all.truncated, all.inventory, all.sort], [5, false, { middleware: 'Hub', middleware_reference: hub },
    { field: 'business_application', direction: 'asc' }]);
  const archive = all.items[1];
  assert.deepEqual([archive.ref, archive.metadata.interface_reference, archive.metadata.business_application_reference, archive.id],
    ['INT-15', 'INT-15', w.refs[w.records], 'INT-15 → middleware']);
  assert.equal(all.items[0].id, 'middleware → INT-12', 'a load reaches its interface from the middleware');
  assert.match(all.inventory_note, /Legs tab/);
  // A private leg has no detail of its own: its interface's detail is named, never "search for it".
  for (const id of [archive.id, 'INT-15']) {
    for (const tool of ['get_entity_detail', 'get_record_history']) {
      await assert.rejects(() => h.tools.execute(c, tool, { entity_type: FAMILY, entity_id: id }),
        (error: any) => /^INT-15 is an interface, not a half-interface: .* get_record_history on interfaces its history\.$/.test(error?.message), `${tool} ${id}`);
    }
  }
  const described: any = await h.tools.execute(c, 'describe_entity_filters', { entity_type: FAMILY });
  const field = described.fields.find((entry: any) => entry.field === 'inventory_of');
  assert.deepEqual([field.examples, field.accepted_value_kind], [['APP-4', 'SAP PI'], 'application_reference_or_exact_name']);
  assert.deepEqual(JSON.stringify(all.items.filter((item: any) => item.metadata.kind === 'private_leg')).match(new RegExp(UUID.source, 'gi')), null,
    'a private leg carries no id');
  // Movements: INT-12 and INT-13, three usages; the private load of INT-12 its prod and QA usages.
  assert.deepEqual(rows(all)[2], ['definition', 'Movements', 3, 2, 3, 2]);

  // Each filter and a page: the rows and the total of the service, for the same person.
  const pharmacy = w.refs[w.pharmacy];
  for (const [filters, extra, expected] of [
    [{}, {}, {}],
    [{ leg_type: ['extract'] }, {}, { side: 'source' }],
    [{ leg_type: ['Load'] }, {}, { side: 'target' }],
    [{ leg_type: ['extract', 'load'] }, {}, {}],
    [{ leg_type: ['extract', 'extract'] }, {}, { side: 'source' }],
    [{ business_application: pharmacy }, {}, { businessApplicationId: w.pharmacy }],
    [{ business_application: 'patient RECORDS' }, {}, { businessApplicationId: w.records }],
    [{}, { q: 'archive' }, { q: 'archive' }],
    [{}, { q: 'INT-12' }, { q: 'INT-12' }],
    [{ leg_type: ['extract'], business_application: w.refs[w.records] }, { q: 'mov' }, { side: 'source', businessApplicationId: w.records, q: 'mov' }],
  ] as const) {
    const tool: any = await list(filters, extra);
    const expectedRows = await service(runner, w, { limit: 25, offset: 0 }, expected as MiddlewareLegFilters);
    assert.deepEqual([rows(tool), tool.total], [expectedRows.rows, expectedRows.total], JSON.stringify([filters, extra]));
  }
  const second: any = await list({}, { limit: 2, page: 2 });
  const expected = await service(runner, w, { limit: 2, offset: 2 });
  assert.deepEqual([rows(second), second.total, second.returned, second.truncated], [expected.rows, 5, 2, true]);
  assert.deepEqual(rows(await list({}, { limit: 2, page: 3 })), (await service(runner, w, { limit: 2, offset: 4 })).rows);

  // The middleware by its exact name; an unknown one, or an application of another workspace, is said.
  assert.deepEqual(rows(await h.executor.execute(c, { entity_type: FAMILY, filters: { inventory_of: 'hub' } })), rows(all));
  const unknown: any = await list({ inventory_of: 'APP-99999' });
  assert.deepEqual([unknown.total, unknown.items, unknown.inventory], [0, [], undefined]);
  assert.match(unknown.unmatched_note, /^No application has the reference or the exact name given in inventory_of \(APP-99999\)/);
  assert.match((await list({ business_application: 'Pharm' })).unmatched_note, /business_application \(Pharm\)/);
  // An application no leg runs through, or filters that keep no row: said in words, the inventory's note kept.
  const lab: any = await list({ inventory_of: 'Laboratory' });
  assert.deepEqual([lab.total, lab.empty_note, /Legs tab/.test(lab.inventory_note)],
    [0, `No leg runs through ${w.refs[w.lab]} as a middleware: no half-interface of it, no private leg through it.`, true]);
  assert.equal((await list({}, { q: 'nothing like it' })).empty_note, `No row of the inventory of ${hub} matches these filters.`);
  assert.equal(all.empty_note, undefined);
  const fork = await seedFork(runner, 'load');
  const [{ sequential_id: remote }] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Remote hub') RETURNING sequential_id`,
    [fork.tenantId]);
  await setCurrentTenant(runner, w.tenantId);
  const theirs: any = await list({ inventory_of: 'Remote hub' });
  assert.deepEqual([theirs.total, /inventory_of \(Remote hub\)/.test(theirs.unmatched_note)], [0, true], `another workspace's ${remote}`);

  // The tab's filters only, in its order; not grouped.
  await assert.rejects(() => list({ name: 'Movements' }), /only leg_type, business_application and q narrow them\. Drop name;/);
  await assert.rejects(() => list({}, { sort: { field: 'usage_count', direction: 'desc' } }), /Drop sort;/);
  await assert.rejects(() => h.tools.execute(c, 'aggregate_entities', { entity_type: FAMILY, group_by: 'leg_type', filters: { inventory_of: hub } }),
    /is not grouped: query_entities lists it/);
  // Without inventory_of, the list of the half-interfaces is today's.
  const definitions: any = await h.executor.execute(c, { entity_type: FAMILY, filters: { middleware: hub } });
  assert.deepEqual(definitions.items.map((item: any) => item.label), ['Movements', 'Prescriptions', 'Unused orders']);
}

async function testLinks(h: Harness, runner: QueryRunner, w: World) {
  const detail = async (userId: string) => h.tools.execute(ctx(runner, w.tenantId, userId), 'get_entity_detail', { entity_type: FAMILY, entity_id: w.extract });
  const read: any = await detail(w.reader.id);
  const bySource = Object.fromEntries(read.data.configurations.map((row: any) => [row.source.split(' · ').pop(), [row.network_link_count, row.network_links]]));
  assert.deepEqual(bySource, {
    North: [2, [{ connection_reference: 'CONN-2', connection: 'Backbone' }, { connection_reference: 'CONN-1', connection: 'Lille VPN' }]],
    South: [0, []],
  }, 'each configuration its links, by connection; none read as none');
  assert.equal(read.fields_withheld, undefined);
  assert.ok(!read.data.shared_leg_note.includes('not read by this family'));
  assert.deepEqual(JSON.stringify(read).replace(/"id":"[^"]+"/g, '').match(new RegExp(UUID.source, 'gi')), null);

  // Without Infrastructure: withheld with the reason, never an empty list nor a count.
  const landscape: any = await detail(w.landscape.id);
  assert.deepEqual(landscape.fields_withheld.map((entry: any) => entry.field).sort(), ['configurations.network_links', 'deployments.companies']);
  assert.match(landscape.fields_withheld.find((entry: any) => entry.field === 'configurations.network_links').reason, /never say a configuration has none/);
  assert.ok(landscape.data.configurations.every((row: any) => !('network_links' in row) && !('network_link_count' in row)));

  // Past five links a configuration lists five and counts them all.
  await undone(runner, async () => {
    for (let n = 3; n <= 8; n++) await w.link(w.northExtract, await w.connection(n));
    const many: any = await detail(w.reader.id);
    const north = many.data.configurations.find((row: any) => row.source.endsWith('North'));
    assert.deepEqual([north.network_link_count, north.network_links.length], [8, 5]);
  });
}

async function testSearch(h: Harness, runner: QueryRunner, w: World) {
  const search = (userId: string, query: string, extra: Record<string, unknown> = {}) =>
    h.tools.execute(ctx(runner, w.tenantId, userId), 'search_all', { query, ...extra });
  const found: any = await search(w.reader.id, 'Prescriptions');
  const legs = found.items.filter((item: any) => item.type === FAMILY);
  assert.deepEqual(legs.map((item: any) => [item.label, item.metadata.leg_type_name, item.metadata.middleware]), [['Prescriptions', 'Load', 'Hub']]);
  assert.ok(found.entity_types.includes(FAMILY));
  assert.deepEqual((await search(w.reader.id, 'orders')).items.filter((item: any) => item.type === FAMILY).map((item: any) => item.label), ['Unused orders']);
  // Named families do not take it; without the family's right, nothing of it.
  assert.ok(!JSON.stringify(await search(w.reader.id, 'Prescriptions', { entity_types: ['interfaces'] })).includes(FAMILY));
  for (const person of [w.budget, w.restricted]) assert.ok(!JSON.stringify(await search(person.id, 'Prescriptions')).includes(FAMILY));

  // Ligatures and accents: the words and the names normalized alike. Every name the other families' rule keeps is found.
  const { referenceSearchMatches, referenceSearchWords } = require('../ai-unread-families');
  const c = ctx(runner, w.tenantId, w.reader.id);
  await undone(runner, async () => {
    const names = ['Cœur feed', 'Æro load', 'Straße sync', 'Crème data'];
    for (const name of names) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
        trigger_type, integration_pattern, data_format) VALUES ($1, $2, 'load', $3, $4, 'schedule', 'batch', 'csv')`, [w.tenantId, name, w.pharmacy, w.hub]);
    }
    const seen: string[] = [];
    for (const query of ['cœur', 'CŒUR feed', 'æro', 'straße', 'crème', 'creme', 'coeur', 'aero', 'strasse']) {
      const { words } = referenceSearchWords(FAMILY, query);
      const rule = names.filter((name) => referenceSearchMatches(words, '', name));
      const found = (await h.executor.searchReferenceData(c, FAMILY, query, 5)).items.map((entry: any) => entry.item.label);
      assert.ok(rule.every((name) => found.includes(name)), `${query}: the rule keeps ${rule}, the search finds ${found}`);
      seen.push(`${query}: ${found.join(', ') || '-'} (rule: ${rule.join(', ') || '-'})`);
    }
    for (const [query, name] of [['cœur', 'Cœur feed'], ['æro', 'Æro load'], ['straße', 'Straße sync'], ['crème', 'Crème data'], ['creme', 'Crème data']]) {
      assert.deepEqual((await h.executor.searchReferenceData(c, FAMILY, query, 5)).items.map((entry: any) => entry.item.label), [name], query);
    }
    console.log(`  accents and ligatures: ${seen.join('; ')}`);
  });
}

async function testRights(h: Harness, runner: QueryRunner, w: World) {
  for (const person of [w.restricted, w.budget]) {
    const c = ctx(runner, w.tenantId, person.id);
    await assert.rejects(() => h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { inventory_of: 'Hub' } }), forbidden);
    await assert.rejects(() => h.executor.execute(c, { entity_type: FAMILY, filters: { inventory_of: 'Hub' } }), forbidden, 'the executor checks it again');
  }
  // Applications reader without Infrastructure nor companies: the same rows (they carry no company nor server).
  const landscape: any = await h.executor.execute(ctx(runner, w.tenantId, w.landscape.id), { entity_type: FAMILY, filters: { inventory_of: 'Hub' } });
  assert.deepEqual(rows(landscape), (await service(runner, w, { limit: 25, offset: 0 })).rows);
}

/**
 * As many queries for the inventory, the detail and the search with 1 and 30 more private legs, shared configurations (each with
 * a network link) and half-interfaces: no read per row nor per configuration.
 */
async function testVolume(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  await undone(runner, async () => {
    let n = 0;
    const add = async (count: number) => {
      for (let i = 0; i < count; i++, n++) {
        await privateExtract(runner, w, w.recordsEnd, `INT-${3000 + n}`, `Volume ${n}`);
        const site = await one(runner, "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id",
          [w.tenantId, w.records]);
        const config = await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
          VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [w.tenantId, w.extract, site, w.central]);
        await w.link(config, await w.connection(100 + n));
        await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
          trigger_type, integration_pattern, data_format) VALUES ($1, $2, 'load', $3, $4, 'schedule', 'batch', 'csv')`,
        [w.tenantId, `Volume feed ${n}`, w.pharmacy, w.hub]);
      }
    };
    const measure = async () => [
      await counted(runner, () => h.executor.execute(c, { entity_type: FAMILY, filters: { inventory_of: 'Hub' }, limit: 50 })),
      await counted(runner, () => h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract })),
      await counted(runner, () => h.executor.searchReferenceData(c, FAMILY, 'volume feed', 5)),
    ];
    await add(1);
    const single = await measure();
    await add(29);
    assert.deepEqual(await measure(), single, 'queries for 1 and 30 more private legs, configurations, links and half-interfaces');
    console.log(`  queries (inventory, detail, search): ${JSON.stringify(single)}`);
    const found = await h.executor.searchReferenceData(c, FAMILY, 'volume feed', 5);
    assert.deepEqual([found.items.length, found.total], [5, 30], 'the search returns its limit and counts every match');
    const detail = await h.executor.executeDetail(c, { entity_type: FAMILY, entity_id: w.extract });
    const listed = detail.data.configurations;
    assert.ok(listed.length > 2 && listed.every((row: any) => typeof row.network_link_count === 'number'), 'the links of every configuration shown');
  });
}

/**
 * The page ceiling: 62 private legs whose every text is past its cut (names of 5,000 characters, INT-n of the largest number), the
 * largest rows there are. A limit of 50 is brought to 30 and said; a page of 30 such rows, as the MCP server writes it,
 * stays under 40,000 characters; the pages followed to the end are the service's rows.
 */
async function testPageCeiling(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  const page = (extra: Record<string, unknown>) => h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { inventory_of: 'Hub' }, ...extra });
  await undone(runner, async () => {
    const huge = (prefix: string) => `${prefix} ${'x'.repeat(5_000)}`;
    const business = await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [w.tenantId, huge('Business')]);
    const deployment = await one(runner, "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id",
      [w.tenantId, business]);
    for (let n = 0; n < 62; n++) await privateExtract(runner, w, { app: business, deployment }, `INT-${2_147_483_580 + n}`, huge(`Flow ${n}`));
    const first: any = await page({ limit: 50 });
    const text = JSON.stringify(first);
    console.log(`  a page of 30 of the largest rows: ${text.length} characters`);
    assert.ok(text.length < 40_000, String(text.length));
    assert.deepEqual([first.page, first.limit, first.returned, first.total, first.limit_capped], [1, 30, 30, 67, { requested: 50, applied: 30 }]);
    assert.equal(first.limit_note, 'An inventory page holds at most 30 rows: this is page 1 of 30 rows, and the next pages are read with limit 30.');
    assert.ok(first.items.every((item: any) => item.label.length === 200 && item.ref.length === 14
      && item.metadata.business_application.length === 200), 'every name at its cut, the references at their largest (generated from a number)');
    const followed: unknown[] = [];
    for (let at = 1; ; at++) {
      const next: any = await page({ limit: 30, page: at });
      followed.push(...rows(next));
      if (!next.truncated) break;
      assert.ok(at < 10, 'the pages end');
    }
    assert.deepEqual(followed, (await service(runner, w, { limit: 500, offset: 0 })).rows, 'the pages, followed to the end, are the service\'s rows');
  });
}

/**
 * Names nothing bounds: a private leg of 70,000 characters stays within the page; a half-interface whose name and job are
 * of 20,000 characters, with five links of 1,500 characters on each of 50 configurations, stays within the MCP limit.
 */
async function testHugeNames(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  await undone(runner, async () => {
    await privateExtract(runner, w, w.recordsEnd, 'INT-9000', `Huge ${'y'.repeat(70_000)}`);
    const page: any = await h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { inventory_of: 'Hub' } });
    const huge = page.items.find((item: any) => item.ref === 'INT-9000');
    assert.deepEqual([huge.label.length, /^label cut to their first 200/.test(huge.metadata.names_cut)], [200, true]);
    console.log(`  a private leg of 70,000 characters: page of ${JSON.stringify(page).length} characters`);
    assert.ok(JSON.stringify(page).length < 48_000);

    await runner.query('UPDATE interface_shared_legs SET name = $3, job_name = $4 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.extract, `Movements ${'n'.repeat(20_000)}`, 'j'.repeat(20_000)]);
    for (let n = 0; n < 50; n++) {
      const site = await one(runner, "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id",
        [w.tenantId, w.records]);
      const config = await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [w.tenantId, w.extract, site, w.central]);
      for (let k = 0; k < 5; k++) await w.link(config, await w.connection(500 + n * 5 + k, `${'c'.repeat(1_500)} ${n}-${k}`));
    }
    const detail: any = await h.tools.execute(c, 'get_entity_detail', { entity_type: FAMILY, entity_id: w.extract });
    const text = JSON.stringify(detail);
    console.log(`  a detail with a name and a job of 20,000 characters, 52 configurations of five links of 1,500: ${text.length} characters, `
      + `${detail.data.configurations.length} configurations listed`);
    assert.ok(text.length < 48_000, String(text.length));
    assert.deepEqual([detail.entity.label.length, detail.data.name.length, detail.data.job_name.length], [200, 200, 200]);
    assert.match(detail.data.names_cut, /^name, job_name cut to their first 200 characters/);
    const linked = detail.data.configurations.find((row: any) => row.network_link_count === 5);
    assert.ok(linked.network_links.every((link: any) => link.connection.length <= 80));
    assert.ok(detail.data.configurations.length >= 10, 'the links leave room for the configurations');
  });
}

/** With the model off, the inventory is refused as the family, and search_all names no half-interface. */
async function testModelOff(h: Harness, runner: QueryRunner, w: World) {
  const c = ctx(runner, w.tenantId, w.reader.id);
  await assert.rejects(() => h.tools.execute(c, 'query_entities', { entity_type: FAMILY, filters: { inventory_of: 'Hub' } }), disabled);
  await assert.rejects(() => h.executor.execute(c, { entity_type: FAMILY, filters: { inventory_of: 'Hub' } }), disabled);
  assert.ok(!JSON.stringify(await h.tools.execute(c, 'search_all', { query: 'Prescriptions' })).includes(FAMILY));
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
      ['the inventory: rows, total, filters and pages of the service, unknown and other middlewares', testInventory],
      ['the network links of the configurations, withheld without Infrastructure', testLinks],
      ['search_all finds a half-interface by its name, with the family\'s right', testSearch],
      ['the rights of the routes', testRights],
      ['as many queries for 1 and 30 more', testVolume],
      ['the page ceiling: the largest rows within the budget, the pages followed to the end', testPageCeiling],
      ['names nothing bounds, cut and said', testHugeNames],
    ] as const) {
      await scenario(h, runner, w);
      console.log(`ok - ${name}`);
    }
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, runner, w);
    console.log('ok - off: nothing of it is read');
  } finally {
    Features.INTERFACE_TARGET_MODEL = targetModel;
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-middleware-leg-inventory.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
