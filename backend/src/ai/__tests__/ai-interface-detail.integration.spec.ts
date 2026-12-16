import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments, seedTwoSites, withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';

// Kad and the MCP server read the detail of an interface by instance with the target model on (IF08b): its instances
// as the Environments tab titles them, their bindings with both deployments, the gaps between environments, the
// half-interface and the shared configuration a binding uses, its network links. The companies are named to a
// reader of companies and the network links to a reader of infrastructure, otherwise withheld with the reason, never
// "none"; no id is given; the instances and bindings are capped and the rest counted. The history names a binding's
// environment and status. With the model off, the detail and the history are today's.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-interface-detail-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; tools: any; interfaces: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-detail.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), interfaces: app.get(require('../../interfaces/services').InterfacesService) };
}

/** A person of `tenantId` whose role (`roleName`) reads `resources`. */
async function person(runner: QueryRunner, tenantId: string, roleName: string, resources: string[]): Promise<string> {
  const [role] = await runner.query('INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleName]);
  for (const resource of resources) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, role.id, resource]);
  }
  const [user] = await runner.query(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
    VALUES ($1, $2, 'Reader', 'Tester', $3, 'enabled') RETURNING id`, [tenantId, `reader-${randomUUID().slice(0, 8)}@example.test`, role.id]);
  return user.id;
}

function ctx(runner: QueryRunner, tenantId: string, userId: string) {
  return { tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NEW_KEYS = ['interface_instances', 'interface_instance_bindings', 'interface_instances_not_shown',
  'interface_instance_bindings_not_shown', 'bindings_without_instance', 'interface_instances_note'];
const detail = (h: Harness, c: any, ref: string) => h.tools.execute(c, 'get_entity_detail', { entity_type: 'interfaces', entity_id: ref });
const withheldFields = (result: any) => (result.fields_withheld ?? []).map((entry: any) => entry.field).sort();
const binding = (b: any) => [b.instance, b.leg_type, b.source_deployment, b.target_deployment, b.outside_interface_instance_environment,
  b.cross_environment, b.half_interface, b.shared_configuration, b.status, b.network_links];

/** The instances and bindings of the projection are those of the screen (`GET /interfaces/:id?include=instances`). */
async function sameAsScreen(h: Harness, c: any, id: string, result: any) {
  const screen = await h.interfaces.get(id, { include: 'instances' }, {
    manager: c.manager, usageReader: { tenantId: c.tenantId, userId: c.userId, isAdmin: false, permissions: { applications: 'reader' } },
  });
  assert.deepEqual(result.data.interface_instances.map((i: any) => [i.environment, i.name, i.lifecycle, i.binding_count]),
    screen.instances.map((i: any) => [i.environment, i.name, i.lifecycle, i.usages.length]));
  assert.deepEqual(result.data.interface_instance_bindings.map((b: any) => [b.leg_type, b.source_application, b.source_environment,
    b.target_application, b.target_environment, b.half_interface, b.shared_configuration]),
  screen.instances.flatMap((i: any) => i.usages.map((u: any) => [u.leg_type, u.source_application_name, u.source_environment,
    u.target_application_name, u.target_environment, u.shared_leg_name, !!u.shared_config_id])));
}

/** A QA instance on Prod deployments, a shared configuration with two network links, the rights, the cap. */
async function testMixed(h: Harness, runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, w.tenantId);
  const full = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Full', ['applications', 'infrastructure', 'companies']));
  const result = await detail(h, full, 'INT-31');
  const [backup, primary] = await runner.query(`SELECT connection_reference || ' ' || name AS label FROM connections
    WHERE tenant_id = $1 ORDER BY name`, [w.tenantId]).then((rows: any[]) => rows.map((row) => row.label));
  const { interface_instances: instances, interface_instance_bindings: bindings } = result.data;
  assert.deepEqual(instances.map((i: any) => [i.label, i.environment, i.environment_name, i.used_environments, i.binding_count]),
    [['prod', 'prod', 'Prod', 'prod', 2], ['qa', 'qa', 'QA', 'prod, qa', 2]], 'one instance each, alone in its attachment');
  assert.deepEqual(bindings.map(binding), [
    ['prod', 'extract', 'prod', 'prod', false, false, 'Movements', true, 'active', [backup, primary]],
    ['prod', 'load', 'prod', 'prod', false, false, null, false, 'active', []],
    ['qa', 'extract', 'prod', 'prod', true, false, 'Movements', true, 'active', [backup, primary]],
    ['qa', 'load', 'prod', 'qa', true, true, null, false, 'active', []],
  ], 'the QA instance runs on Prod deployments, then crosses to QA; the extraction uses the shared configuration');
  assert.deepEqual([bindings[3].leg_type_name, bindings[3].source_environment_name, bindings[3].target_environment_name], ['Load', 'Prod', 'QA']);
  assert.equal(typeof bindings[0].status_name, 'string');
  assert.equal(typeof instances[0].lifecycle_name, 'string');
  assert.ok(!UUID.test(JSON.stringify([instances, bindings])), 'no id in the projection');
  assert.ok(!/endpoint|monitoring/.test(JSON.stringify([instances, bindings])), 'no technical address');
  assert.equal(result.fields_withheld, undefined, 'a reader of everything');
  assert.match(result.data.interface_instances_note, /Environments tab/);
  await sameAsScreen(h, full, (await runner.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND interface_reference = 'INT-31'`, [w.tenantId]))[0].id, result);

  // Without infrastructure: the network links are withheld, never "none".
  const landscape = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Landscape', ['applications', 'companies']));
  const noNetwork = await detail(h, landscape, 'INT-31');
  assert.deepEqual(noNetwork.data.interface_instance_bindings.map((b: any) => b.network_links), [null, null, null, null]);
  assert.deepEqual(withheldFields(noNetwork), ['interface_instance_bindings.network_links']);
  assert.match(noNetwork.fields_withheld[0].reason, /never say the interface has no network link/);

  // Refused: without the right on applications, a restricted Business Contributor, another tenant's interface.
  const forbidden = (error: any) => error?.getStatus?.() === 403;
  const budget = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Budget', ['budget']));
  const contributor = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Business Contributor', ['applications']));
  await assert.rejects(() => detail(h, budget, 'INT-31'), forbidden);
  await assert.rejects(() => detail(h, contributor, 'INT-31'), forbidden);

  // The cap: 31 instances of INT-33 (30 more in Prod, unnamed), 25 given, the rest counted, under the MCP's 64,000 characters.
  await withMultipleProductions(runner, async () => {
    const [{ id, leg, source, target }] = await runner.query(`SELECT b.interface_id AS id, b.interface_leg_id AS leg,
        b.source_instance_id AS source, b.target_instance_id AS target FROM interface_bindings b WHERE b.tenant_id = $1 AND b.id = $2`, [w.tenantId, w.inventory]);
    await runner.query(`WITH p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, $2, 'prod', 'active' FROM generate_series(1, 30) RETURNING id)
      INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
      SELECT $1, $2, p.id, 'prod', $3, $4, $5, 'active' FROM p`, [w.tenantId, id, leg, source, target]);
    const capped = await detail(h, full, 'INT-33');
    assert.deepEqual([capped.data.interface_instances.length, capped.data.interface_instances_not_shown,
      capped.data.interface_instance_bindings.length, capped.data.interface_instance_bindings_not_shown], [25, 6, 25, 6]);
    assert.deepEqual(capped.data.interface_instances.slice(0, 2).map((i: any) => i.label), ['prod · No name 1', 'prod · No name 2'], 'the tab\'s titles');
    assert.ok(JSON.stringify(capped).length < 64000, `${JSON.stringify(capped).length} characters`);
  });
  return { tenantId: w.tenantId, full };
}

/** Two Prod instances restricted to North and South and a QA one for the group: the companies, with and without the right. */
async function testTwoSites(h: Harness, runner: QueryRunner, mixed: { tenantId: string; full: any }) {
  const w = await seedTwoSites(runner);
  await setCurrentTenant(runner, w.tenantId);
  const sites = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Sites', ['applications', 'infrastructure', 'companies']));
  const blind = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Blind', ['applications', 'infrastructure']));
  await withMultipleProductions(runner, async () => {
    await w.addSouth();
    const result = await detail(h, sites, 'INT-12');
    assert.deepEqual(result.data.interface_instances.map((i: any) => [i.label, i.companies, i.restricted_to_companies]), [
      ['prod · North', ['North'], true], ['prod · South', ['South'], true], ['qa · Group', ['North', 'South'], false]]);
    assert.deepEqual(result.data.interface_instance_bindings.map((b: any) => [b.instance, b.source_deployment, b.target_deployment]), [
      ['prod · North', 'prod · North', 'prod'], ['prod · North', 'prod', 'prod · North'],
      ['prod · South', 'prod · South', 'prod'], ['prod · South', 'prod', 'prod · South'],
      ['qa · Group', 'qa', 'qa'], ['qa · Group', 'qa', 'qa']]);
    await sameAsScreen(h, sites, w.labRoute.id, result);

    // Without the right on companies: the companies of the instances and of the deployments are withheld.
    const withheld = await detail(h, blind, 'INT-12');
    assert.deepEqual(withheld.data.interface_instances.map((i: any) => [i.label, i.companies, i.restricted_to_companies]), [
      ['prod · North', null, null], ['prod · South', null, null], ['qa · Group', null, null]]);
    assert.deepEqual(withheld.data.interface_instance_bindings.slice(0, 2).map((b: any) => [b.source_deployment, b.target_deployment]),
      [['prod', 'prod'], ['prod', 'prod']], 'the deployments without their companies');
    assert.deepEqual(withheldFields(withheld), ['companies', 'companies_out_of_rule', 'deployments.companies', 'interface_instances.companies',
      'restricted_companies']);

    // Each tenant reads its own interfaces.
    await assert.rejects(() => detail(h, sites, 'INT-31'), (error: any) => error?.getStatus?.() === 404);
  });
  await setCurrentTenant(runner, mixed.tenantId);
}

/** The history names a binding's environment and status with the model on; off, the entries are today's. */
function testHistory(Features: any) {
  const { aiHistoryEntry } = require('../ai-record-history.service');
  const { AiCodeNamer } = require('../ai-code-names');
  const namer = new AiCodeNamer('fr', { lifecycleStates: [{ code: 'active', label: 'Active', translations: { fr: { label: 'Actif' } } }] } as any);
  const entry = () => aiHistoryEntry({ id: 'x', at: '2026-12-16T10:00:00.000Z', action: 'update', actor: { kind: 'user', name: 'Ada' },
    subject: { kind: 'binding', label: 'Extract' }, changes: [{ field: 'environment', before: 'qa', after: 'prod' }, { field: 'status', before: null, after: 'active' }],
  } as any, 'interfaces', namer).changes;
  Features.INTERFACE_TARGET_MODEL = true;
  assert.deepEqual(entry(), [{ field: 'environment', before: 'qa', after: 'prod', before_label: 'QA', after_label: 'Prod' },
    { field: 'status', before: null, after: 'active', after_label: 'Actif' }]);
  Features.INTERFACE_TARGET_MODEL = false;
  assert.deepEqual(entry(), [{ field: 'environment', before: 'qa', after: 'prod' }, { field: 'status', before: null, after: 'active' }]);
}

/** With the model off: today's detail, without the instances and their notes. */
async function testModelOff(h: Harness, mixed: { tenantId: string; full: any }) {
  const result = await detail(h, mixed.full, 'INT-31');
  for (const key of NEW_KEYS) assert.ok(!(key in result.data), key);
  assert.equal(result.fields_withheld, undefined);
  assert.ok(Array.isArray(result.data.legs) && result.data.environment_coverage, 'today\'s legs and coverage');
}

async function run() {
  const h = await createHarness();
  const { Features } = require('../../config/features');
  const targetModel = Features.INTERFACE_TARGET_MODEL;
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    Features.INTERFACE_TARGET_MODEL = true;
    const mixed = await testMixed(h, runner);
    await testTwoSites(h, runner, mixed);
    testHistory(Features);
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, mixed);
  } finally {
    Features.INTERFACE_TARGET_MODEL = targetModel;
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-interface-detail.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
