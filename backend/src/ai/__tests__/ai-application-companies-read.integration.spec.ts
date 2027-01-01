import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad and the MCP server read the companies of applications (lot A of the companies in the IT
// landscape), through the registry both read: the companies by name and the departments as
// "Department · Company" in the list and the detail, the whole group, the derived users; a filter
// and a grouping by company, `[null]` being the whole group, an application of the whole group in each company.
// A person who does not read the companies (Master data) gets them null and told so
// (`fields_withheld`), never "none"; nor can they filter or group by them. The same for the
// companies of interfaces: the effective ones, the restriction and its I2 flag.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-application-companies-read-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any };
type Seed = { tenantId: string; users: Record<'landscape' | 'master' | 'limited' | 'both', string> };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-application-companies-read.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { AiAggregateExecutor } = require('../query/ai-aggregate.executor');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The surface checks (tenant AI settings, provider, subscription) are not what this spec tests.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), executor: app.get(AiQueryExecutor), aggregates: app.get(AiAggregateExecutor), tools: app.get(AiToolRegistry) };
}

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `ai-app-companies-${tag}`, `ai-app-companies-${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const role = async (name: string, resources: string[]) => {
    const id = await insertId(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, name]);
    for (const resource of resources) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, id, resource]);
    }
    return id;
  };
  const user = async (key: string, roleId: string) => insertId(runner,
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled')`,
    [tenantId, `${key}-${tag}@example.test`, key, roleId]);
  const limitedRole = await role('Business Contributor', ['applications']);
  const extraRole = await role('Additional application reader', ['applications']);
  const users = {
    limited: await user('Limited', limitedRole),
    both: await user('Both', limitedRole),
    landscape: await user('Landscape', await role('IT Landscape Reader', ['applications', 'infrastructure'])),
    master: await user('Master', await role('Applications and master data', ['applications', 'companies', 'departments'])),
  };
  await runner.query('INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [tenantId, users.both, extraRole]);
  const company = (name: string) => insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lorient')`, [tenantId, name]);
  const north = await company('North');
  const south = await company('South');
  const sales = await insertId(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Sales')`, [tenantId, north]);
  const app = (name: string, ref: string, all = false) => insertId(runner,
    `INSERT INTO applications (tenant_id, name, sequential_id, status, all_companies) VALUES ($1, $2, $3, 'enabled', $4)`, [tenantId, name, ref, all]);
  const billing = await app('Billing', 'APP-1');
  const group = await app('Group mail', 'APP-2', true);
  const broker = await app('Lonely', 'APP-3');
  const link = (appId: string, companyId: string) => runner.query(
    `INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, appId, companyId]);
  await link(billing, north);
  await link(billing, south);
  await link(broker, north);
  await link(broker, south);
  await runner.query(`INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3)`, [tenantId, billing, sales]);
  // Billing counts 120 users: the headcount of Sales, its department chosen in North, and South whole.
  const year = new Date().getFullYear();
  await runner.query(`UPDATE applications SET users_mode = 'headcount' WHERE id = $1`, [billing]);
  await runner.query(`INSERT INTO department_metrics (tenant_id, department_id, fiscal_year, headcount) VALUES ($1, $2, $3, 20)`, [tenantId, sales, year]);
  await runner.query(`INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, it_users) VALUES ($1, $2, $3, 100, 50)`, [tenantId, south, year]);
  // Interfaces: INT-1 Billing to Group mail, computed (North and South in common); INT-2 the same,
  // restricted to North.
  const intf = (name: string) => insertId(runner,
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active')`, [tenantId, name, billing, group]);
  const direct = await intf('Computed feed');
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, direct, broker]);
  const restricted = await intf('Restricted feed');
  await runner.query("UPDATE interfaces SET integration_route_type = 'via_middleware' WHERE tenant_id = $1 AND id = $2", [tenantId, restricted]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, restricted, broker]);
  await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, restricted, north]);
  await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
      trigger_type, integration_pattern, data_format, order_index) VALUES
      ($1, $2, 'extract', 'source', 'middleware', 'event_based', 'soap_webservice', 'xml', 0),
      ($1, $2, 'load', 'middleware', 'target', 'event_based', 'rest_api_sync', 'csv', 1)`, [tenantId, direct]);
  return { tenantId, users };
}

function ctx(runner: QueryRunner, s: Seed, user: 'landscape' | 'master' | 'limited' | 'both') {
  return { tenantId: s.tenantId, userId: s.users[user], isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const refs = (result: any) => (result.items ?? []).map((item: any) => item.ref).sort();

async function testReaderOfCompanies(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'master');
  const list = await h.executor.execute(c, { entity_type: 'applications', sort: { field: 'sequential_id', direction: 'asc' } });
  const byRef = new Map<string, any>(list.items.map((item: any) => [item.ref, item.metadata]));
  assert.deepEqual(
    ['APP-1', 'APP-2', 'APP-3'].map((ref) => [byRef.get(ref)?.companies, byRef.get(ref)?.departments, byRef.get(ref)?.all_companies]),
    [['North, South', 'Sales · North', false], ['North, South', null, true], ['North, South', null, false]],
    'the companies by name, the departments with their company, the whole group apart',
  );
  assert.equal(byRef.get('APP-1')?.derived_total_users, 120, 'the derived users');

  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { companies: ['South'] } })), ['APP-1', 'APP-2', 'APP-3'], 'one company, the whole group included');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { companies: [null] } })), ['APP-2'], 'the whole group');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { all_companies: ['true'] } })), ['APP-2'], 'the whole group');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { departments: ['Sales · North'] } })), ['APP-1'], 'a department with its company');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { derived_total_users: { op: 'gte', value: 100 } } })), ['APP-1'], 'the derived users filter');

  const grouped: any = await h.aggregates.execute(c, { entity_type: 'applications', group_by: 'companies' });
  const counts = Object.fromEntries(grouped.groups.map((group: any) => [String(group.key ?? group.label ?? null), Number(group.count)]));
  assert.equal(counts.North, 3, `North: Billing, Lonely and the whole group (${JSON.stringify(grouped.groups)})`);
  assert.equal(counts.South, 3, 'South: the same three');
  assert.equal(Object.keys(counts).length, 2, 'no application without a company');
  const users: any = await h.aggregates.execute(c, { entity_type: 'applications', group_by: 'all_companies', metric: 'derived_total_users', function: 'sum' });
  assert.ok(JSON.stringify(users).includes('170'), 'the derived users sum: Billing 120, Lonely 50');

  const values: any = await h.tools.execute(c, 'get_filter_values', { entity_type: 'applications', fields: ['companies'] });
  assert.ok(JSON.stringify(values).includes('North') && JSON.stringify(values).includes('South'), 'the values of the companies filter');

  const detail = await h.executor.executeDetail(c, { entity_type: 'applications', entity_id: 'APP-1' });
  assert.deepEqual(detail.data.companies, [{ reference: 'COMP-1', name: 'North' }, { reference: 'COMP-2', name: 'South' }], 'the detail names the companies');
  assert.deepEqual(detail.data.departments, [{ reference: 'DEPT-1', name: 'Sales', company: 'North' }], 'each department with its company');
  assert.equal(detail.fields_withheld, undefined);
  assert.ok(!JSON.stringify(detail.data.companies).match(/[0-9a-f]{8}-[0-9a-f]{4}/), 'no identifier');
}

async function testWithoutTheRight(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'landscape');
  const list = await h.executor.execute(c, { entity_type: 'applications' });
  for (const item of list.items) {
    assert.deepEqual([item.metadata.companies, item.metadata.departments, item.metadata.all_companies], [null, null, null], `${item.ref}: null, never "none"`);
  }
  const filtered = await h.executor.execute(c, { entity_type: 'applications', filters: { companies: [null] } });
  assert.equal(filtered.status, 'invalid_filter', 'no filter on what the person does not read');
  assert.ok(JSON.stringify(filtered).includes('with the right on companies'), 'and the reason is said');
  const detail = await h.executor.executeDetail(c, { entity_type: 'applications', entity_id: 'APP-1' });
  assert.deepEqual([detail.data.companies, detail.data.departments, detail.data.all_companies], [null, null, null]);
  assert.deepEqual((detail.fields_withheld ?? []).map((entry: any) => entry.field).sort(), ['all_companies', 'companies', 'departments'], 'the detail says why');
  const description = await h.tools.execute(c, 'describe_entity_filters', { entity_type: 'applications' });
  assert.ok(JSON.stringify(description).includes('not available to them'), 'the description says they are withheld');
  assert.equal(detail.data.derived_total_users, 120, 'the derived users stay: the application\'s own figure');
}

async function testInterfaces(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'master');
  const list = await h.executor.execute(c, { entity_type: 'interfaces' });
  const byName = new Map<string, any>(list.items.map((item: any) => [item.label.replace(/^INT-\d+ - /, ''), item.metadata]));
  assert.deepEqual(['Computed feed', 'Restricted feed'].map((name) => [byName.get(name)?.companies, byName.get(name)?.restricted_companies, byName.get(name)?.companies_out_of_rule]),
    [['North, South', null, false], ['North', 'North', false]], 'the effective companies and the restriction');
  const names = (result: any) => (result.items ?? []).map((item: any) => item.label.replace(/^INT-\d+ - /, '')).sort();
  assert.equal(byName.get('Restricted feed').middleware, 'Lonely (APP-3)');
  const limited = ctx(runner, s, 'limited');
  for (const [tool, params] of [
    ['get_filter_values', { fields: ['middleware', 'integration_pattern', 'data_format'] }],
    ['query_entities', {}],
    ['aggregate_entities', { group_by: 'middleware' }],
    ['get_entity_detail', { entity_id: 'INT-2' }],
  ] as const) {
    await assert.rejects(() => h.tools.execute(limited, tool, { entity_type: 'interfaces', ...params }),
      (e: any) => e.getStatus?.() === 403, tool);
  }
  const both = ctx(runner, s, 'both');
  const policy = h.app.get(require('../ai-policy.service').AiPolicyService);
  assert.equal(await policy.canReadEntityType(limited, 'interfaces', runner.manager), false);
  assert.deepEqual(await policy.listReadableEntityTypes(limited, ['applications', 'interfaces'], runner.manager), ['applications']);
  assert.deepEqual(await policy.listReadableEntityTypes(both, ['applications', 'interfaces'], runner.manager), ['applications', 'interfaces']);
  const unrestricted = await h.tools.execute(both, 'get_filter_values', { entity_type: 'interfaces', fields: ['middleware'] });
  assert.deepEqual(unrestricted.values.middleware, ['APP-3', null]);
  const options = await h.tools.execute(c, 'get_filter_values', { entity_type: 'interfaces', fields: ['middleware', 'integration_route_type', 'integration_pattern', 'data_format'] });
  assert.deepEqual(options.values.integration_pattern, ['rest_api_sync', 'soap_webservice', null]);
  assert.deepEqual(options.values.data_format, ['csv', 'xml', null]);
  assert.equal(byName.get('Computed feed').data_format, 'xml, csv');
  assert.equal(byName.get('Computed feed').integration_pattern, 'soap_webservice, rest_api_sync');
  assert.deepEqual(names(await h.tools.execute(c, 'query_entities', {
    entity_type: 'interfaces', filters: { integration_pattern: ['rest_api_sync'], data_format: ['xml'] },
  })), ['Computed feed']);
  assert.deepEqual(names(await h.executor.execute(c, { entity_type: 'interfaces', filters: { data_format: [null] } })), ['Restricted feed']);
  const groupedFormats = await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'data_format' });
  assert.equal(groupedFormats.groups.length, 3);
  assert.deepEqual(options.values.middleware, ['APP-3', null]);
  assert.deepEqual(options.value_names.middleware, { 'APP-3': 'Lonely' });
  assert.deepEqual(options.values.integration_route_type, ['direct', 'via_middleware']);
  assert.deepEqual(names(await h.tools.execute({ ...c, surface: 'chat', authMethod: 'jwt' }, 'query_entities', {
    entity_type: 'interfaces', filters: { middleware: ['APP-3'] },
  })), ['Restricted feed']);
  assert.deepEqual(names(await h.executor.execute(c, { entity_type: 'interfaces', filters: { middleware: [null] } })), ['Computed feed']);
  const groupedByMiddleware = await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'middleware' });
  assert.equal(groupedByMiddleware.groups.length, 2);
  assert.deepEqual(names(await h.executor.execute(c, { entity_type: 'interfaces', filters: { companies: ['South'] } })), ['Computed feed'], 'a filter on an effective company');
  assert.deepEqual(names(await h.executor.execute(c, { entity_type: 'interfaces', filters: { restricted_companies: [null] } })), ['Computed feed'], 'without a restriction');
  const grouped: any = await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'companies' });
  const counts = Object.fromEntries(grouped.groups.map((group: any) => [String(group.key ?? group.label ?? null), Number(group.count)]));
  assert.deepEqual([counts.North, counts.South], [2, 1], `grouped by company (${JSON.stringify(grouped.groups)})`);
  const detail = await h.executor.executeDetail(c, { entity_type: 'interfaces', entity_id: 'Restricted feed' });
  assert.equal(detail.data.environment_coverage, undefined);
  assert.deepEqual(detail.data.legs, []);
  assert.deepEqual(detail.data.interface_instances, []);
  assert.deepEqual(detail.data.interface_instance_bindings, []);
  assert.deepEqual(detail.data.middleware, [{ reference: 'APP-3', name: 'Lonely' }]);
  const direct = await h.executor.executeDetail(c, { entity_type: 'interfaces', entity_id: 'Computed feed' });
  assert.deepEqual(direct.data.middleware, []);
  assert.deepEqual(direct.data.middleware_application_ids, [], 'old associations are not part of a direct route');
  assert.deepEqual([detail.data.companies, detail.data.restricted_companies], [['North'], [{ name: 'North', out_of_rule: false }]], 'the detail');

  const without = ctx(runner, s, 'landscape');
  for (const item of (await h.executor.execute(without, { entity_type: 'interfaces' })).items) {
    assert.deepEqual([item.metadata.companies, item.metadata.restricted_companies, item.metadata.companies_out_of_rule], [null, null, null], 'null, never "none"');
  }
  const refused = await h.executor.execute(without, { entity_type: 'interfaces', filters: { companies: [null] } });
  assert.equal(refused.status, 'invalid_filter', 'no filter on what the person does not read');
  const hidden = await h.executor.executeDetail(without, { entity_type: 'interfaces', entity_id: 'Restricted feed' });
  assert.deepEqual([hidden.data.companies, hidden.data.restricted_companies], [null, null]);
  assert.deepEqual((hidden.fields_withheld ?? []).map((entry: any) => entry.field).sort(), ['companies', 'companies_out_of_rule', 'restricted_companies'], 'the detail says why');
}

async function run() {
  const h = await createHarness();
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const s = await seed(runner);
    await testReaderOfCompanies(h, runner, s);
    await testWithoutTheRight(h, runner, s);
    await testInterfaces(h, runner, s);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-application-companies-read.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
