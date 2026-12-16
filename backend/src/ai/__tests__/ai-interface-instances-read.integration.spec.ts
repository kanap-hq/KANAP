import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { parseInterfaceInstanceSelection } from '../../interfaces/interface-instance-selection';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments, seedTwoSites, withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';

// Kad and the MCP server read the interfaces by instance with the target model on (IF08a): the instance selection
// under the server's names (attachment, environment used, crossings, companies an instance runs for), the counters of the kept instances and their
// attachments in each row, the sorts on those counters, and the groups by attachment and by environment used,
// which count interfaces and instances. query_entities and aggregate_entities keep the same interfaces, those of the
// service with the same reader and selection; what the selection refuses is a filter refusal with its repair. A person
// without the right on applications is refused, a tenant reads its own interfaces only. With the model off, the
// registry, the answers and the groups are today's.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-interface-instances-read-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; executor: any; aggregates: any; tools: any; registries: any; interfaces: any };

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
    interfaces: app.get(require('../../interfaces/services').InterfacesService),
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

  // What the server's selection refuses comes back as a filter refusal, with its repair, never as an error.
  for (const [filters, field, applied] of [
    [{ environment: ['prod', 'qa'] }, 'environment', []],
    [{ environment: ['prod'], exclude_environment: ['prod'] }, 'exclude_environment', ['environment']],
    [{ cross_source_environment: ['qa'], cross_target_environment: ['qa'] }, 'cross_target_environment', ['cross_source_environment']],
  ] as Array<[Record<string, unknown>, string, string[]]>) {
    const refused = await list(filters);
    assert.deepEqual([refused.status, refused.filters_applied, refused.filters_ignored, refused.suggested_repairs.map((r: any) => r.field), refused.total],
      ['invalid_filter_value', applied, [field], [field], 0], JSON.stringify(filters));
    assert.match(refused.suggested_repairs[0].reason, /Nothing was searched/);
    const grouped = await aggregate('environment', filters);
    assert.deepEqual([grouped.status, grouped.filters_ignored, grouped.groups], ['invalid_filter_value', [field], []]);
  }

  // The tool keeps the interfaces and the counters of the service, with the same reader and selection.
  for (const [filters, input] of [
    [{}, {}],
    [{ used_environment: ['prod'] }, { used_environment: 'prod' }],
    [{ environment: ['qa'], used_environment: ['prod'] }, { environment: 'qa', used_environment: 'prod' }],
    [{ outside_interface_instance_environment: ['true'] }, { outside_interface_instance_environment: true }],
    [{ cross_source_environment: ['qa'] }, { cross_source_environment: 'qa' }],
  ] as Array<[Record<string, unknown>, Record<string, unknown>]>) await sameAsService(h, runner, c, filters, input);

  // Through the tools: the names of the environments, in the filters, the rows and the groups.
  const named: any = await h.tools.execute(c, 'query_entities', { entity_type: 'interfaces', filters: { used_environment: ['Prod'], environment: ['QA'] } });
  assert.deepEqual(named.items.map((item: any) => [item.metadata.interface_instance_environments, item.metadata.interface_instance_environments_name]),
    [['qa', 'QA'], ['qa', 'QA']]);
  const namedGroups: any = await h.tools.execute(c, 'aggregate_entities', { entity_type: 'interfaces', group_by: 'environment' });
  assert.deepEqual(namedGroups.groups.map((g: any) => [g.key, g.key_name]),
    [['qa', 'QA'], ['dev', 'Dev'], ['prod', 'Prod'], [null, undefined]], 'the group without instance has no name');
  const values: any = await h.tools.execute(c, 'get_filter_values', { entity_type: 'interfaces', fields: ['used_environment'] });
  assert.deepEqual(values.values.used_environment, ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox']);

  // The half-interface its legs use, by exact name whatever its case, [null] for none, with the instance selection; its values.
  const [shared] = await runner.query('SELECT id, name FROM interface_shared_legs WHERE tenant_id = $1', [w.tenantId]);
  assert.deepEqual(refs(await list({ half_interface: [shared.name.toUpperCase()] })), ['INT-31']);
  assert.deepEqual(refs(await list({ half_interface: [null] })), ['INT-32', 'INT-33', 'INT-34']);
  assert.deepEqual(refs(await list({ half_interface: [null], environment: ['qa'] })), ['INT-32']);
  assert.equal((await aggregate('lifecycle', { half_interface: [null] })).total, 3, 'the groups keep the same interfaces');
  const nowhere = await list({ half_interface: ['Nowhere'] });
  assert.deepEqual([nowhere.total, nowhere.half_interface_note], [0, 'half_interface "Nowhere" names no half-interface: no interface is kept.']);
  const several = await list({ half_interface: [shared.name, 'Nowhere'] });
  assert.deepEqual([several.status, several.filters_ignored, several.total], ['invalid_filter_value', ['half_interface'], 0]);
  // A blank name is no value: refused with its repair, never read as "without a half-interface" (null says that).
  for (const blank of ['', '  ']) {
    const refusedBlank = await list({ half_interface: [blank] });
    assert.deepEqual([refusedBlank.status, refusedBlank.filters_ignored, refusedBlank.suggested_repairs.map((r: any) => r.field), refusedBlank.total],
      ['invalid_filter_value', ['half_interface'], ['half_interface'], 0], JSON.stringify(blank));
  }
  // aggregate_entities, through the tool, keeps the same interfaces and says what the name found.
  const groupedTool = (filters: Record<string, unknown>) => h.tools.execute(c, 'aggregate_entities', { entity_type: 'interfaces', group_by: 'lifecycle', filters });
  const nowhereGroups: any = await groupedTool({ half_interface: ['Nowhere'] });
  assert.deepEqual([nowhereGroups.total, nowhereGroups.half_interface_note], [0, nowhere.half_interface_note]);
  assert.equal(((await groupedTool({ half_interface: [shared.name] })) as any).half_interface_note, undefined, 'one half-interface: nothing to say');
  const halfValues: any = await h.tools.execute(c, 'get_filter_values', { entity_type: 'interfaces', fields: ['half_interface'] });
  assert.deepEqual(halfValues.values.half_interface, [shared.name, null]);
  // A name two half-interfaces carry keeps the interfaces of each, and says so without an id.
  await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
    integration_pattern, data_format) SELECT tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
    integration_pattern, data_format FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2`, [w.tenantId, shared.id]);
  const homonyms = await list({ half_interface: [shared.name] });
  assert.deepEqual(refs(homonyms), ['INT-31']);
  assert.match(homonyms.half_interface_note, /names 2 half-interfaces \(through .+ for .+; through .+ for .+\): the interfaces of each are kept\./);
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(homonyms.half_interface_note), 'no id');
  const homonymGroups: any = await groupedTool({ half_interface: [shared.name] });
  assert.deepEqual([homonymGroups.total, homonymGroups.half_interface_note], [1, homonyms.half_interface_note]);
  await runner.query('DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND name = $2 AND id <> $3', [w.tenantId, shared.name, shared.id]);

  // Without the right on applications: refused, in the list and the groups.
  const without = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Budget', ['budget']));
  const forbidden = (error: any) => error?.getStatus?.() === 403;
  await assert.rejects(() => h.executor.execute(without, { entity_type: 'interfaces' }), forbidden, 'the service checks the reader');
  await assert.rejects(() => h.aggregates.execute(without, { entity_type: 'interfaces', group_by: 'environment' }), forbidden);
  await assert.rejects(() => h.tools.execute(without, 'query_entities', { entity_type: 'interfaces', filters: { used_environment: ['prod'] } }), forbidden,
    'the policy refuses the family first');
  return { tenantId: w.tenantId, c };
}

/** The tool reads as `InterfacesListService.list` with the same reader and selection: interfaces, counters, total. */
async function sameAsService(h: Harness, runner: QueryRunner, c: any, filters: Record<string, unknown>, input: Record<string, unknown>) {
  const tool = await h.executor.execute(c, { entity_type: 'interfaces', filters, sort: { field: 'interface_reference', direction: 'asc' } });
  const service = await h.interfaces.list({ sort: 'interface_reference:ASC', limit: tool.limit }, {
    manager: runner.manager,
    usageReader: { tenantId: c.tenantId, userId: c.userId, isAdmin: false, permissions: { applications: 'reader' } },
    interfaceInstanceSelection: parseInterfaceInstanceSelection(input),
  });
  const counted = (ref: unknown, m: any) => [ref, m.interface_instance_count, m.environment_count, m.usage_count, m.shared_leg_count];
  assert.deepEqual(tool.items.map((item: any) => counted(item.metadata.interface_reference, item.metadata)),
    service.items.map((item: any) => counted(item.interface_reference, item)), JSON.stringify(filters));
  assert.equal(tool.total, service.total);
}

/**
 * § 2.1, two sites: the companies an instance runs for (a Prod instance restricted to North, a QA one without
 * restriction), two Prod instances of one interface (once an interface, twice instances), another tenant.
 */
async function testTwoSites(h: Harness, runner: QueryRunner, mixed: { tenantId: string; c: any }) {
  const w = await seedTwoSites(runner);
  const c = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Sites reader', ['applications', 'companies']));
  const list = (cx: any, filters: Record<string, unknown>) => h.executor.execute(cx, { entity_type: 'interfaces', filters });

  // The companies of the interface are not those of its instances.
  assert.deepEqual(refs(await list(c, { environment: ['prod'], companies: ['South'] })), ['INT-12', 'INT-13'], 'the interface');
  assert.deepEqual(refs(await list(c, { environment: ['prod'], interface_instance_companies: ['South'] })), [], 'its Prod instances run for North');
  assert.deepEqual(refs(await list(c, { environment: ['prod'], interface_instance_companies: ['North'] })), ['INT-12', 'INT-13']);
  assert.deepEqual(refs(await list(c, { environment: ['qa'], interface_instance_companies: ['South'] })), ['INT-12'], 'without restriction');
  const [{ item_number: north }] = await runner.query('SELECT item_number FROM companies WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.north]);
  assert.deepEqual(refs(await list(c, { environment: ['prod'], interface_instance_companies: [`COMP-${north}`] })), ['INT-12', 'INT-13'], 'by reference');
  assert.deepEqual([(await list(c, { interface_instance_companies: ['Nowhere'] })).total, (await list(c, { companies: ['Nowhere'] })).total], [0, 0],
    'an unknown name finds nothing, as on companies');
  assert.deepEqual(groups(await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'environment',
    filters: { interface_instance_companies: ['South'] } })), { qa: [1, 1] });
  await sameAsService(h, runner, c, { environment: ['prod'], interface_instance_companies: ['North'] }, { environment: 'prod', companies: w.north });
  const refused = await list(c, { interface_instance_companies: ['North', 'South'] });
  assert.deepEqual([refused.status, refused.filters_ignored], ['invalid_filter_value', ['interface_instance_companies']]);
  // Without the right on companies: refused with the reason, never "none".
  const landscape = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Landscape', ['applications']));
  const withheld = await list(landscape, { interface_instance_companies: ['North'] });
  assert.deepEqual([withheld.status, withheld.filters_ignored], ['invalid_filter', ['interface_instance_companies']]);
  assert.match(withheld.suggested_repairs[0].reason, /right on companies/);

  await withMultipleProductions(runner, async () => {
    await w.addSouth();
    const listed = await list(c, { environment: ['prod'] });
    assert.deepEqual(listed.items.map((item: any) => [item.metadata.interface_reference, item.metadata.interface_instance_count,
      item.metadata.environment_count, item.metadata.interface_instance_environments]).sort(), [['INT-12', 2, 1, 'prod'], ['INT-13', 2, 1, 'prod']]);
    const grouped = await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'environment', filters: { environment: ['prod'] } });
    assert.deepEqual(groups(grouped), { prod: [2, 4] }, 'two interfaces, four instances');
    assert.equal(grouped.total, listed.total);
    assert.deepEqual(groups(await h.aggregates.execute(c, { entity_type: 'interfaces', group_by: 'environment' })), { prod: [2, 4], qa: [1, 1] });
    assert.deepEqual(refs(await list(c, { environment: ['prod'], interface_instance_companies: ['South'] })), ['INT-12', 'INT-13'], 'the South instances');
    await sameAsService(h, runner, c, { environment: ['prod'] }, { environment: 'prod' });

    // Another tenant: each reads its own interfaces; a reader of one tenant in a session of another is refused.
    assert.deepEqual(refs(await list(c, {})), ['INT-12', 'INT-13']);
    await assert.rejects(() => list(mixed.c, {}), (error: any) => error?.getStatus?.() === 403);
    await setCurrentTenant(runner, mixed.tenantId);
    assert.deepEqual(refs(await list(mixed.c, {})), ['INT-31', 'INT-32', 'INT-33', 'INT-34']);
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
    await testTwoSites(h, runner, mixed);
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
