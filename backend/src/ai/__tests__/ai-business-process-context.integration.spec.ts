import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// get_entity_context on a business process, for Kad and the MCP server alike, reads what the
// process's page shows:
// - its owners, its path, its parent and its sub-processes at every level;
// - its applications, requests and projects, its own and those of its sub-processes, the latter
//   with the sub-process they come from; a record linked twice comes out once, as its own;
// - each family only for a person who reads its module, and said as not read otherwise, whether
//   the process has some or not;
// - a Business Contributor: the records they take part in, and the group said partial;
// - nothing of another workspace.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-business-process-context-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const LINKED = ['linked_applications', 'linked_requests', 'linked_projects'];

async function insertId(runner: QueryRunner, table: string, values: Record<string, unknown>): Promise<string> {
  const columns = Object.keys(values);
  const [row] = await runner.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(values),
  );
  return row.id;
}

async function seedTenant(runner: QueryRunner, name: string) {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `${name}-${tenantId.slice(0, 8)}`, name],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return tenantId;
}

async function seed(runner: QueryRunner) {
  const other = await seedTenant(runner, 'other');
  const foreign = await insertId(runner, 'business_processes', { tenant_id: other, name: 'Foreign process' });

  const tenantId = await seedTenant(runner, 'processes');
  const insert = (table: string, values: Record<string, unknown>) => insertId(runner, table, { tenant_id: tenantId, ...values });
  const user = async (first: string, roleName: string, resources: string[]) => {
    const role = await insert('roles', { role_name: roleName, role_description: roleName });
    for (const resource of resources) await runner.query(
      `INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, role, resource]);
    return insert('users', { email: `${first}-${tenantId.slice(0, 8)}@example.test`, first_name: first, last_name: 'Tester', role_id: role, status: 'enabled' });
  };
  const all = ['business_processes', 'applications', 'portfolio_requests', 'portfolio_projects'];
  const users = {
    full: await user('Full', 'Everything', all),
    processOnly: await user('Process', 'Processes only', ['business_processes']),
    contributor: await user('Contributor', 'Business Contributor', all),
    noProcess: await user('Landscape', 'Applications only', ['applications']),
  };

  const sales = await insert('business_processes', { name: 'Sales' });
  const orders = await insert('business_processes', {
    name: 'Orders', parent_id: sales, process_type: 'core', description: 'From quote to cash', owner_user_id: users.full, it_owner_user_id: users.noProcess,
  });
  const billing = await insert('business_processes', { name: 'Billing', parent_id: orders });
  const dunning = await insert('business_processes', { name: 'Dunning', parent_id: billing });
  const alone = await insert('business_processes', { name: 'Alone' });

  const application = (name: string, n: number) => insert('applications', { name, sequential_id: `APP-${n}`, status: 'enabled', lifecycle: 'active' });
  const apps = { own: await application('Order desk', 1), sub: await application('Dunning tool', 2), both: await application('ERP', 3) };
  const requests = {
    own: await insert('portfolio_requests', { name: 'Own request', item_number: 1, status: 'approved' }),
    sub: await insert('portfolio_requests', { name: 'Sub request', item_number: 2, status: 'approved', requestor_id: users.contributor }),
  };
  const projects = {
    own: await insert('portfolio_projects', { name: 'Own project', item_number: 1, it_lead_id: users.contributor }),
    sub: await insert('portfolio_projects', { name: 'Sub project', item_number: 2 }),
  };
  await runner.query(
    `INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'business')`,
    [tenantId, apps.sub, users.contributor]);

  const link = (table: string, column: string, id: string, process: string) => runner.query(
    `INSERT INTO ${table} (tenant_id, ${column}, business_process_id) VALUES ($1, $2, $3)`, [tenantId, id, process]);
  await link('application_business_processes', 'application_id', apps.own, orders);
  await link('application_business_processes', 'application_id', apps.sub, dunning);
  await link('application_business_processes', 'application_id', apps.both, orders);
  await link('application_business_processes', 'application_id', apps.both, billing);
  await link('portfolio_request_business_processes', 'request_id', requests.own, orders);
  await link('portfolio_request_business_processes', 'request_id', requests.sub, billing);
  await link('portfolio_project_business_processes', 'project_id', projects.own, orders);
  await link('portfolio_project_business_processes', 'project_id', projects.sub, dunning);
  return { tenantId, users, foreign, processes: { sales, orders, billing, dunning, alone } };
}

type Seed = Awaited<ReturnType<typeof seed>>;

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-business-process-context.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiPolicyService } = require('../ai-policy.service');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The surface checks (tenant AI settings, provider, subscription) are not what this spec tests.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const tools = app.get(AiToolRegistry);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const s: Seed = await seed(runner);
    const read = (user: keyof Seed['users'], id: string, tool = 'get_entity_context', surface = 'mcp'): Promise<any> => tools.execute({
      tenantId: s.tenantId, userId: s.users[user], isPlatformHost: false, surface, authMethod: surface === 'mcp' ? 'api_key' : 'jwt', manager: runner.manager,
    }, tool, { entity_type: 'business_processes', entity_id: id });
    const group = (result: any, relation: string) => result.related.find((entry: any) => entry.relation === relation);
    const rows = (result: any, relation: string) => group(result, relation)?.items
      .map((item: any) => [item.ref, item.label, item.metadata?.via_sub_process ?? null]);
    const fields = (list: any[] | undefined) => (list ?? []).map((entry) => entry.field);

    for (const surface of ['mcp', 'chat']) {
      const full = await read('full', s.processes.orders, 'get_entity_context', surface);
      const { metadata, ...entity } = full.entity;
      assert.deepEqual([entity.type, entity.label, entity.summary], ['business_processes', 'Orders', 'From quote to cash'], surface);
      assert.deepEqual([metadata.path, metadata.process_type, metadata.owner, metadata.it_owner],
        ['Sales › Orders', 'core', 'Full Tester', 'Landscape Tester'], `${surface}: the path, the type and the owners`);
      assert.deepEqual(group(full, 'parent_process').items.map((item: any) => item.label), ['Sales']);
      assert.deepEqual(group(full, 'sub_processes').items.map((item: any) => item.metadata.path),
        ['Sales › Orders › Billing', 'Sales › Orders › Billing › Dunning'], `${surface}: the sub-processes at every level`);
      assert.deepEqual(rows(full, 'linked_applications'), [
        ['APP-3', 'ERP', null], ['APP-1', 'Order desk', null], ['APP-2', 'Dunning tool', 'Sales › Orders › Billing › Dunning'],
      ], `${surface}: the applications, each with the sub-process it comes from`);
      assert.deepEqual(rows(full, 'linked_requests'), [['REQ-1', 'Own request', null], ['REQ-2', 'Sub request', 'Sales › Orders › Billing']]);
      assert.deepEqual(rows(full, 'linked_projects'), [['PRJ-1', 'Own project', null], ['PRJ-2', 'Sub project', 'Sales › Orders › Billing › Dunning']]);
      assert.deepEqual([full.fields_withheld, full.fields_partial], [undefined, undefined], `${surface}: everything is read`);
    }

    const empty = await read('full', s.processes.alone);
    assert.deepEqual(LINKED.map((relation) => group(empty, relation)?.total), [0, 0, 0], 'a family read and empty says none');
    assert.equal(group(empty, 'parent_process').total, 0);

    // Without the modules: each family is said as not read, the same on a process that has none.
    for (const id of [s.processes.orders, s.processes.alone]) {
      const hidden = await read('processOnly', id);
      assert.deepEqual(hidden.related.map((entry: any) => entry.relation), ['parent_process', 'sub_processes']);
      assert.deepEqual(fields(hidden.fields_withheld), LINKED);
      assert.doesNotMatch(JSON.stringify(hidden), /Order desk|ERP|Dunning tool|(?:Own|Sub) (?:request|project)|(?:APP|REQ|PRJ)-\d/);
    }

    const part = await read('contributor', s.processes.orders);
    assert.deepEqual(LINKED.map((relation) => rows(part, relation).map((row: string[]) => row[0])), [['APP-2'], ['REQ-2'], ['PRJ-1']], 'a Business Contributor: their participation');
    assert.deepEqual(LINKED.map((relation) => group(part, relation).total), [1, 1, 1], 'the others are not counted');
    assert.deepEqual(fields(part.fields_partial), LINKED);

    await assert.rejects(() => read('noProcess', s.processes.orders), /right to read business processes/);
    await assert.rejects(() => read('full', s.foreign), /not found/i);

    const detail = await read('full', s.processes.orders, 'get_entity_detail');
    assert.deepEqual([detail.entity.metadata.owner, detail.data.it_owner_name], ['Full Tester', 'Landscape Tester'], 'get_entity_detail names the owners too');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
  console.log('ai-business-process-context.integration.spec: ok');
}

void run().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
