import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments, withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';

// Kad and the MCP server read the interfaces by instance with the target model on (IF08a): the instance selection
// under the server's names (attachment, environment used, crossings), the counters of the kept instances and their
// attachments in each row, the sorts on those counters, and the groups by attachment and by environment used,
// which count interfaces and instances. query_entities and aggregate_entities keep the same interfaces. A person
// without the right on applications is refused, a tenant reads its own interfaces only. With the model off, the
// registry, the answers and the groups are today's.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-interface-instances-read-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any; registries: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-instances-read.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { AiAggregateExecutor } = require('../query/ai-aggregate.executor');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return {
    app, dataSource: app.get(DataSource), executor: app.get(AiQueryExecutor), aggregates: app.get(AiAggregateExecutor),
    tools: app.get(AiToolRegistry), registries: require('../query/registries'),
  };
}

/** A person of `tenantId` whose role reads `resources`. */
async function person(runner: QueryRunner, tenantId: string, name: string, resources: string[]): Promise<string> {
  const [role] = await runner.query('INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2) RETURNING id',
    [tenantId, `${name} role`]);
  for (const resource of resources) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, role.id, resource]);
  }
  const [user] = await runner.query(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
    VALUES ($1, $2, $3, 'Tester', $4, 'enabled') RETURNING id`, [tenantId, `${name}-${randomUUID().slice(0, 8)}@example.test`, name, role.id]);
  return user.id;
}

function ctx(runner: QueryRunner, tenantId: string, userId: string) {
  return { tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const refs = (result: any): string[] => result.items.map((item: any) => item.metadata.interface_reference).sort();
const groups = (result: any) => Object.fromEntries(result.groups.map((group: any) => [String(group.key), [group.count, group.interface_instance_count]]));

/** Today's row of a list of interfaces, its counters those of the bindings. */
const HISTORICAL_KEYS = ['interface_reference', 'interface_id', 'source_application', 'target_application', 'business_process', 'data_category',
  'data_class', 'criticality', 'integration_route_type', 'integration_pattern', 'data_format', 'middleware', 'contains_pii', 'bindings_count',
  'environment_coverage', 'binding_environments', 'companies', 'restricted_companies', 'companies_out_of_rule'];
const TARGET_KEYS = ['interface_reference', 'interface_id', 'source_application', 'target_application', 'business_process', 'data_category',
  'data_class', 'criticality', 'integration_route_type', 'integration_pattern', 'data_format', 'middleware', 'contains_pii',
  'interface_instance_count', 'environment_count', 'interface_instance_environments', 'usage_count', 'shared_leg_count',
  'companies', 'restricted_companies', 'companies_out_of_rule'];

/** § 2.4 of the contract: a QA instance on Prod deployments, a QA instance through the Prod hub, a Dev one on a Prod ERP. */
async function testSelection(h: Harness, runner: QueryRunner, w: Awaited<ReturnType<typeof seedMixedEnvironments>>) {
  await setCurrentTenant(runner, w.tenantId);
  await runner.manager.insert('interfaces', { tenant_id: w.tenantId, interface_reference: 'INT-34', name: 'Unused', business_purpose: 'Unused',
    source_application_id: w.records, target_application_id: w.lab, integration_route_type: 'direct', data_category: 'operational', lifecycle: 'active' });
  const c = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Reader', ['applications']));
  const list = (filters: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    h.executor.execute(c, { entity_type: 'interfaces', filters, ...extra });

  // Attached to Prod is not using Prod: the QA instances on Prod deployments are found by the second only.
  assert.deepEqual(refs(await list({ environment: ['prod'] })), ['INT-31']);
  assert.deepEqual(refs(await list({ used_environment: ['prod'] })), ['INT-31', 'INT-32', 'INT-33']);
  assert.deepEqual(refs(await list({ environment: ['qa'], used_environment: ['prod'] })), ['INT-31', 'INT-32']);
  assert.deepEqual(refs(await list({ used_environment: ['prod'], exclude_environment: ['prod'] })), ['INT-31', 'INT-32', 'INT-33']);
  assert.deepEqual(refs(await list({ outside_interface_instance_environment: ['true'] })), ['INT-31', 'INT-32', 'INT-33']);
  assert.deepEqual(refs(await list({ cross_environment: ['true'], cross_target_environment: ['dev'] })), ['INT-33']);
  assert.deepEqual(refs(await list({ cross_source_environment: ['qa'] })), ['INT-32']);

  // The counters of the kept instances, their attachments; an interface without instance stays without a selection.
  const all = await list({}, { sort: { field: 'interface_instance_count', direction: 'desc' } });
  assert.equal(all.items[0].metadata.interface_reference, 'INT-31', 'sorted on the instances');
  assert.equal(all.interface_instance_note.length > 0, true);
  const row = (result: any, ref: string) => result.items.find((item: any) => item.metadata.interface_reference === ref).metadata;
  for (const item of all.items) assert.deepEqual(Object.keys(item.metadata), TARGET_KEYS, 'the binding counts are gone');
  const counters = (m: any) => [m.interface_instance_count, m.environment_count, m.interface_instance_environments, m.usage_count, m.shared_leg_count];
  assert.deepEqual(counters(row(all, 'INT-31')), [2, 2, 'prod, qa', 4, 1]);
  assert.deepEqual(counters(row(all, 'INT-32')), [1, 1, 'qa', 2, 0]);
  assert.deepEqual(counters(row(all, 'INT-34')), [0, 0, null, 0, 0], 'an interface without instance');
  assert.deepEqual(counters(row(await list({ used_environment: ['prod'], environment: ['qa'] }), 'INT-31')), [1, 1, 'qa', 2, 1], 'the kept instance only');
  assert.equal(all.total, 4);

  // The groups count interfaces and instances; list and groups keep the same interfaces.
  const aggregate = (group_by: string, filters: Record<string, unknown> = {}) =>
    h.aggregates.execute(c, { entity_type: 'interfaces', group_by, filters });
  const byAttachment = await aggregate('environment');
  assert.deepEqual(groups(byAttachment), { prod: [1, 1], qa: [2, 2], dev: [1, 1], null: [1, 0] });
  assert.equal(byAttachment.total, 4);
  assert.ok(byAttachment.interface_instance_note);
  const usingProd = await aggregate('used_environment', { used_environment: ['prod'] });
  assert.deepEqual(groups(usingProd), { prod: [3, 4], qa: [2, 2], dev: [1, 1] });
  assert.equal(usingProd.total, (await list({ used_environment: ['prod'] })).total);
  const lifecycle = await aggregate('lifecycle', { environment: ['qa'], used_environment: ['prod'] });
  assert.deepEqual([lifecycle.total, lifecycle.groups.map((g: any) => g.count)], [2, [2]], 'a group of the interface row');
  assert.equal(lifecycle.interface_instance_note, undefined);
  await assert.rejects(() => list({ environment: ['prod', 'qa'] }), /environment takes one value/);

  // Through the tools: the names of the environments, in the filters, the rows and the groups.
  const named: any = await h.tools.execute(c, 'query_entities', { entity_type: 'interfaces', filters: { used_environment: ['Prod'], environment: ['QA'] } });
  assert.deepEqual(named.items.map((item: any) => [item.metadata.interface_instance_environments, item.metadata.interface_instance_environments_name]),
    [['qa', 'QA'], ['qa', 'QA']]);
  const namedGroups: any = await h.tools.execute(c, 'aggregate_entities', { entity_type: 'interfaces', group_by: 'environment' });
  assert.deepEqual(namedGroups.groups.map((g: any) => [g.key, g.key_name]),
    [['qa', 'QA'], ['dev', 'Dev'], ['prod', 'Prod'], [null, undefined]], 'the group without instance has no name');
  const values: any = await h.tools.execute(c, 'get_filter_values', { entity_type: 'interfaces', fields: ['used_environment'] });
  assert.deepEqual(values.values.used_environment, ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox']);

  // Without the right on applications: refused, in the list and the groups.
  const without = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Budget', ['budget']));
  const forbidden = (error: any) => error?.getStatus?.() === 403;
  await assert.rejects(() => h.executor.execute(without, { entity_type: 'interfaces' }), forbidden, 'the service checks the reader');
  await assert.rejects(() => h.aggregates.execute(without, { entity_type: 'interfaces', group_by: 'environment' }), forbidden);
  await assert.rejects(() => h.tools.execute(without, 'query_entities', { entity_type: 'interfaces', filters: { used_environment: ['prod'] } }), forbidden,
    'the policy refuses the family first');
  return { tenantId: w.tenantId, c };
}

/** Two Prod instances of one interface count once as an interface, twice as instances; another tenant sees none of it. */
async function testTwoProductions(h: Harness, runner: QueryRunner, w: Awaited<ReturnType<typeof seedMixedEnvironments>>, mixed: { c: any }) {
  const other = await seedTenant(runner, 'ai-other');
  const [app] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Elsewhere app') RETURNING id`, [other]);
  await runner.manager.insert('interfaces', { tenant_id: other, interface_reference: 'INT-1', name: 'Elsewhere', business_purpose: 'Elsewhere',
    source_application_id: app.id, target_application_id: app.id, integration_route_type: 'direct', data_category: 'operational', lifecycle: 'active' });
  const elsewhere = ctx(runner, other, await person(runner, other, 'Other reader', ['applications']));
  await setCurrentTenant(runner, w.tenantId);
  await withMultipleProductions(runner, async () => {
    // A second Prod instance of INT-31, to another Lab deployment, its extract through the shared configuration.
    const [labSouth] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`,
      [w.tenantId, w.lab]);
    const [south] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
      VALUES ($1, $2, 'prod', 'South', 'active') RETURNING id`, [w.tenantId, w.labRoute.id]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6, $7, $8, NULL), ($1, $2, $3, $9, 'prod', $6, $10, NULL, NULL, 'active')`,
    [w.tenantId, w.labRoute.id, south.id, w.labRoute.extract, w.sourceProd, w.hubProd, w.common, w.extract, w.labRoute.load, labSouth.id]);

    const listed = await h.executor.execute(mixed.c, { entity_type: 'interfaces', filters: { environment: ['prod'] } });
    assert.deepEqual(listed.items.map((item: any) => [item.metadata.interface_reference, item.metadata.interface_instance_count,
      item.metadata.environment_count, item.metadata.interface_instance_environments, item.metadata.usage_count]), [['INT-31', 2, 1, 'prod', 4]]);
    const grouped = await h.aggregates.execute(mixed.c, { entity_type: 'interfaces', group_by: 'environment', filters: { environment: ['prod'] } });
    assert.deepEqual(groups(grouped), { prod: [1, 2] }, 'one interface, two instances');
    assert.equal(grouped.total, listed.total);
    const all = await h.aggregates.execute(mixed.c, { entity_type: 'interfaces', group_by: 'environment' });
    assert.deepEqual(groups(all), { prod: [1, 2], qa: [2, 2], dev: [1, 1], null: [1, 0] });

    // Another tenant: its own interfaces only; a reader of one tenant in a session of another is refused.
    await setCurrentTenant(runner, other);
    assert.deepEqual(refs(await h.executor.execute(elsewhere, { entity_type: 'interfaces' })), ['INT-1']);
    assert.deepEqual(groups(await h.aggregates.execute(elsewhere, { entity_type: 'interfaces', group_by: 'environment' })), { null: [1, 0] });
    await assert.rejects(() => h.executor.execute(mixed.c, { entity_type: 'interfaces' }), (error: any) => error?.getStatus?.() === 403);
    await setCurrentTenant(runner, w.tenantId);
  });
}

/** With the model off: today's registry, rows and groups. */
async function testModelOff(h: Harness, runner: QueryRunner, other: { tenantId: string; c: any }) {
  await setCurrentTenant(runner, other.tenantId);
  assert.equal(h.registries.getAiEntityRegistry('interfaces'), h.registries.aiEntityRegistries.interfaces);
  const registry = await h.registries.resolveAiEntityRegistry({ manager: runner.manager, tenantId: other.tenantId }, 'interfaces');
  assert.deepEqual(Object.keys(registry.fields), ['lifecycle', 'criticality', 'data_category', 'data_class', 'integration_route_type',
    'integration_pattern', 'data_format', 'middleware', 'source_application', 'target_application', 'business_process', 'companies',
    'restricted_companies', 'companies_out_of_rule']);
  assert.deepEqual(Object.keys(registry.sortFields), ['label', 'interface_reference', 'integration_route_type', 'interface_id', 'name',
    'lifecycle', 'criticality', 'created_at', 'updated_at']);
  const description: any = await h.tools.execute(other.c, 'describe_entity_filters', { entity_type: 'interfaces' });
  assert.ok(!JSON.stringify(description).includes('used_environment'), 'no instance field described');

  const result = await h.executor.execute(other.c, { entity_type: 'interfaces', sort: { field: 'interface_reference', direction: 'asc' } });
  assert.deepEqual(Object.keys(result), ['items', 'total', 'page', 'limit', 'returned', 'truncated', 'complete', 'filters_applied',
    'filters_ignored', 'scope', 'sort', 'sort_ignored']);
  for (const item of result.items) assert.deepEqual(Object.keys(item.metadata), HISTORICAL_KEYS);
  const counts = result.items.map((item: any) => [item.metadata.interface_reference, item.metadata.bindings_count,
    item.metadata.environment_coverage, item.metadata.binding_environments]);
  assert.deepEqual(counts, [['INT-31', 4, 2, 'prod, qa'], ['INT-32', 2, 1, 'qa'], ['INT-33', 1, 1, 'dev'], ['INT-34', 0, 0, null]]);
  const refused = await h.executor.execute(other.c, { entity_type: 'interfaces', filters: { used_environment: ['prod'] } });
  assert.deepEqual([refused.status, refused.filters_ignored], ['invalid_filter', ['used_environment']]);
  await assert.rejects(() => h.aggregates.execute(other.c, { entity_type: 'interfaces', group_by: 'environment' }), /Unsupported group_by field/);
  const sorted = await h.executor.execute(other.c, { entity_type: 'interfaces', sort: { field: 'usage_count', direction: 'desc' } });
  assert.deepEqual(sorted.sort_ignored, ['usage_count']);
}

async function run() {
  const h = await createHarness();
  const { Features } = require('../../config/features');
  const targetModel = Features.INTERFACE_TARGET_MODEL;
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const seeded = await seedMixedEnvironments(runner);
    Features.INTERFACE_TARGET_MODEL = true;
    const mixed = await testSelection(h, runner, seeded);
    await testTwoProductions(h, runner, seeded, mixed);
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, runner, mixed);
  } finally {
    Features.INTERFACE_TARGET_MODEL = targetModel;
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-interface-instances-read.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
