import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad and the MCP server read the companies of applications (lot A of the companies in the IT
// landscape), through the registry both read: the companies by name and the departments as
// "Department · Company" in the list and the detail, the whole group, the derived users; a filter
// and a grouping by company, none included, an application of the whole group in each company.
// A person who does not read the companies (Master data) gets them null and told so
// (`fields_withheld`), never "none"; nor can they filter or group by them.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-application-companies-read-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any };
type Seed = { tenantId: string; users: Record<'landscape' | 'master', string> };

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
  const users = {
    landscape: await user('Landscape', await role('IT Landscape Reader', ['applications', 'infrastructure'])),
    master: await user('Master', await role('Applications and master data', ['applications', 'companies', 'departments'])),
  };
  const company = (name: string) => insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lorient')`, [tenantId, name]);
  const north = await company('North');
  const south = await company('South');
  const sales = await insertId(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Sales')`, [tenantId, north]);
  const app = (name: string, ref: string, all = false) => insertId(runner,
    `INSERT INTO applications (tenant_id, name, sequential_id, status, all_companies) VALUES ($1, $2, $3, 'enabled', $4)`, [tenantId, name, ref, all]);
  const billing = await app('Billing', 'APP-1');
  const group = await app('Group mail', 'APP-2', true);
  await app('Lonely', 'APP-3');
  const link = (appId: string, companyId: string) => runner.query(
    `INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, appId, companyId]);
  await link(billing, north);
  await link(billing, south);
  await link(group, north);
  await link(group, south);
  await runner.query(`INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3)`, [tenantId, billing, sales]);
  // Billing counts 120 users: the headcount of Sales, its department chosen in North, and South whole.
  const year = new Date().getFullYear();
  await runner.query(`UPDATE applications SET users_mode = 'headcount' WHERE id = $1`, [billing]);
  await runner.query(`INSERT INTO department_metrics (tenant_id, department_id, fiscal_year, headcount) VALUES ($1, $2, $3, 20)`, [tenantId, sales, year]);
  await runner.query(`INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, it_users) VALUES ($1, $2, $3, 100, 50)`, [tenantId, south, year]);
  return { tenantId, users };
}

function ctx(runner: QueryRunner, s: Seed, user: 'landscape' | 'master') {
  return { tenantId: s.tenantId, userId: s.users[user], isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const refs = (result: any) => (result.items ?? []).map((item: any) => item.ref).sort();

async function testReaderOfCompanies(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'master');
  const list = await h.executor.execute(c, { entity_type: 'applications', sort: { field: 'sequential_id', direction: 'asc' } });
  const byRef = new Map<string, any>(list.items.map((item: any) => [item.ref, item.metadata]));
  assert.deepEqual(
    ['APP-1', 'APP-2', 'APP-3'].map((ref) => [byRef.get(ref)?.companies, byRef.get(ref)?.departments, byRef.get(ref)?.all_companies]),
    [['North, South', 'Sales · North', false], ['North, South', null, true], [null, null, false]],
    'the companies by name, the departments with their company, the whole group apart',
  );
  assert.equal(byRef.get('APP-1')?.derived_total_users, 120, 'the derived users');

  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { companies: ['South'] } })), ['APP-1', 'APP-2'], 'one company, the whole group included');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { companies: [null] } })), ['APP-3'], 'none');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { all_companies: ['true'] } })), ['APP-2'], 'the whole group');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { departments: ['Sales · North'] } })), ['APP-1'], 'a department with its company');
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'applications', filters: { derived_total_users: { op: 'gte', value: 100 } } })), ['APP-1'], 'the derived users filter');

  const grouped: any = await h.aggregates.execute(c, { entity_type: 'applications', group_by: 'companies' });
  const counts = Object.fromEntries(grouped.groups.map((group: any) => [String(group.key ?? group.label ?? null), Number(group.count)]));
  assert.equal(counts.North, 2, `North: Billing and the whole group (${JSON.stringify(grouped.groups)})`);
  assert.equal(counts.South, 2, 'South: the same two');
  assert.equal(Object.entries(counts).filter(([key]) => !['North', 'South'].includes(key)).map(([, n]) => n).join(), '1', 'none: Lonely');
  const users: any = await h.aggregates.execute(c, { entity_type: 'applications', group_by: 'all_companies', metric: 'derived_total_users', function: 'sum' });
  assert.ok(JSON.stringify(users).includes('120'), 'the derived users sum');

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
  assert.ok(JSON.stringify(filtered).includes('Master data'), 'and the reason is said');
  const detail = await h.executor.executeDetail(c, { entity_type: 'applications', entity_id: 'APP-1' });
  assert.deepEqual([detail.data.companies, detail.data.departments, detail.data.all_companies], [null, null, null]);
  assert.deepEqual((detail.fields_withheld ?? []).map((entry: any) => entry.field).sort(), ['all_companies', 'companies', 'departments'], 'the detail says why');
  const description = await h.tools.execute(c, 'describe_entity_filters', { entity_type: 'applications' });
  assert.ok(JSON.stringify(description).includes('not available to them'), 'the description says they are withheld');
  assert.equal(detail.data.derived_total_users, 120, 'the derived users stay: the application\'s own figure');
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
