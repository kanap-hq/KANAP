import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { seed as seedProductions, type World } from '../../app-instances/__tests__/two-productions.fixtures';

// Kad and the MCP server read the deployments of the "two productions" case
// (`two-productions.fixtures.ts`): each deployment with its name, the whole list of its companies,
// "shared" said in plain words, and its label; a server with the deployments it runs, named so. A
// person who does not read the companies gets them null and told so (`fields_withheld`), never
// "shared" nor "none".

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-two-productions-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; executor: any; entities: any; aggregates: any; relations: any };
type Seed = World & { users: Record<'master' | 'landscape' | 'operator', string> };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-two-productions.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { AiAggregateExecutor } = require('../query/ai-aggregate.executor');
  const { AiEntityService } = require('../ai-entity.service');
  const { AiPolicyService } = require('../ai-policy.service');
  const { AiRelationMutationSupportService } = require('../mutation/ai-relation-mutation-support.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The surface checks (tenant AI settings, provider, subscription) are not what this spec tests.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), executor: app.get(AiQueryExecutor), entities: app.get(AiEntityService), aggregates: app.get(AiAggregateExecutor), relations: app.get(AiRelationMutationSupportService) };
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const w = await seedProductions(runner, 'ai-two-prod');
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const role = async (name: string, resources: string[], level = 'reader') => {
    const id = await one(`INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2) RETURNING id`, [w.tenantId, name]);
    for (const resource of resources) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [w.tenantId, id, resource, level]);
    }
    return id;
  };
  const user = async (key: string, roleId: string) => one(
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled') RETURNING id`,
    [w.tenantId, `${key}-${w.tenantId.slice(0, 8)}@example.test`, key, roleId]);
  return {
    ...w,
    users: {
      master: await user('Master', await role('Landscape and master data', ['applications', 'infrastructure', 'companies'])),
      landscape: await user('Landscape', await role('IT Landscape Reader', ['applications', 'infrastructure'])),
      operator: await user('Operator', await role('Landscape and master data members', ['applications', 'infrastructure', 'companies'], 'member')),
    },
  };
}

function ctx(runner: QueryRunner, s: Seed, user: 'master' | 'landscape' | 'operator') {
  return { tenantId: s.tenantId, userId: s.users[user], isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const PRODUCTIONS = [
  { name: null, companies: ['Armor SA'], shared: false, label: 'prod · Armor SA' },
  { name: null, companies: ['Bretagne SAS'], shared: false, label: 'prod · Bretagne SAS' },
  { name: 'Group', companies: [], shared: true, label: 'prod · Group · all companies of the application' },
  { name: null, companies: [], shared: true, label: 'qa' },
];

/** Point 4: the application's detail and context, and a server's context, name each deployment. */
async function testReader(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'master');
  const detail = await h.executor.executeDetail(c, { entity_type: 'applications', entity_id: 'APP-1' });
  const byId = new Map<string, any>(detail.data.deployments.map((d: any) => [d.id, d]));
  assert.deepEqual([s.prodA, s.prodB, s.prodGroup, s.qa].map((id) => {
    const d = byId.get(id);
    return d && { name: d.name, companies: d.companies, shared: d.shared, label: d.label };
  }), PRODUCTIONS, 'the detail names every deployment, its companies whole');
  assert.ok(!(detail.fields_withheld ?? []).some((entry: any) => entry.field === 'deployments.companies'), 'nothing withheld on the deployments');

  const context = await h.entities.getEntityContext(c, { entity_type: 'applications', entity_id: 'APP-1' });
  const deployments = context.entity.metadata.deployments as any[];
  assert.deepEqual(deployments.map((d) => [d.deployment_id, d.label, d.companies, d.shared]), [
    [s.prodA, 'prod · Armor SA', 'Armor SA', false],
    [s.prodB, 'prod · Bretagne SAS', 'Bretagne SAS', false],
    [s.prodGroup, 'prod · Group · all companies of the application', 'all companies of the application', true],
    [s.qa, 'qa', 'all companies of the application', true],
  ], 'the context lists them, production first; a shared one said in plain words');
  assert.equal(context.entity.metadata.environments, 'prod, qa', 'each environment once');

  const server = await h.entities.getEntityContext(c, { entity_type: 'assets', entity_id: s.srvCommon });
  assert.deepEqual((server.entity.metadata.deployments as any[]).map((d) => [d.application, d.deployment_id, d.label]), [
    ['APP-1', s.prodA, 'prod · Armor SA'],
    ['APP-1', s.prodB, 'prod · Bretagne SAS'],
  ], 'the common server runs both productions, each named');
}

/** Without the right on companies: null, and the reason, never "shared". */
async function testWithoutCompanies(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'landscape');
  const detail = await h.executor.executeDetail(c, { entity_type: 'applications', entity_id: 'APP-1' });
  for (const d of detail.data.deployments) assert.deepEqual([d.companies, d.shared], [null, null], 'withheld, never "none"');
  assert.deepEqual(detail.data.deployments.map((d: any) => d.label).sort(), ['prod', 'prod', 'prod · Group', 'qa'], 'the label keeps the environment and the name');
  assert.ok((detail.fields_withheld ?? []).some((entry: any) => entry.field === 'deployments.companies'), 'the detail says why');
  const context = await h.entities.getEntityContext(c, { entity_type: 'applications', entity_id: 'APP-1' });
  assert.ok((context.entity.metadata.deployments as any[]).every((d) => d.companies === null && d.shared === null));
  assert.ok((context.fields_withheld ?? []).some((entry: any) => entry.field === 'deployments.companies'), 'the context says why');
}

/** Point 6: a server's assignment reads by its deployment's label; an environment of several deployments is refused, listing their labels. */
async function testAssignmentWrites(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'operator');
  const ambiguous = await h.relations.prepareUpdatePreview(c, {
    entity_type: 'applications', ref: 'APP-1', relation: 'asset_assignments', add: [{ environment: 'prod', asset_ref: 'AST-2', role: 'app' }],
  }).then(() => null, (error: any) => error);
  assert.ok(ambiguous, 'prod holds three deployments: refused');
  for (const label of ['prod · Armor SA', 'prod · Bretagne SAS', 'prod · Group · all companies of the application']) {
    assert.ok(String(ambiguous.message).includes(label), `the refusal lists ${label}: ${ambiguous.message}`);
  }
  assert.match(String(ambiguous.message), /Ask the person which one/);

  const preview = await h.relations.prepareUpdatePreview(c, {
    entity_type: 'applications', ref: 'APP-1', relation: 'asset_assignments', add: [{ deployment_id: s.prodA, asset_ref: 'AST-2', role: 'app' }],
  });
  const labels = (items: any[]) => items.map((item) => item.label).sort();
  assert.deepEqual(labels(preview.currentValues.items), [
    'prod · Armor SA: AST-1 - srv-a (app)',
    'prod · Armor SA: AST-3 - srv-common (db)',
    'prod · Bretagne SAS: AST-2 - srv-b (app)',
    'prod · Bretagne SAS: AST-3 - srv-common (db)',
    'prod · Group · all companies of the application: AST-4 - srv-group (app)',
    'qa: AST-5 - srv-qa (app)',
  ], 'each server read with its deployment');
  assert.ok(labels(preview.mutationInput.next_items).includes('prod · Armor SA: AST-2 - srv-b (app)'), 'the new one named the same way');
}

/** Point 7: the companies a server serves, in the assistant's list, filter, grouping and detail; withheld without the right. */
async function testServedCompanies(h: Harness, runner: QueryRunner, s: Seed) {
  const c = ctx(runner, s, 'master');
  const list = await h.executor.execute(c, { entity_type: 'assets', sort: { field: 'label', direction: 'asc' } });
  const byName = new Map<string, any>(list.items.map((item: any) => [item.label.replace(/^AST-\d+ - /, ''), item.metadata]));
  assert.equal(byName.get('srv-common')?.served_companies, 'Armor SA, Bretagne SAS', `the list (${JSON.stringify([...byName.keys()])})`);
  assert.equal(byName.get('srv-a')?.served_companies, 'Armor SA');
  const refs = (result: any) => (result.items ?? []).map((item: any) => item.ref).sort();
  assert.deepEqual(refs(await h.executor.execute(c, { entity_type: 'assets', filters: { served_companies: ['Armor SA'] } })), ['AST-1', 'AST-3', 'AST-4', 'AST-5'], 'a filter on a company served');
  const grouped: any = await h.aggregates.execute(c, { entity_type: 'assets', group_by: 'served_companies' });
  const counts = Object.fromEntries(grouped.groups.map((group: any) => [String(group.key ?? group.label ?? null), Number(group.count)]));
  assert.deepEqual([counts['Armor SA'], counts['Bretagne SAS']], [4, 4], `grouped (${JSON.stringify(grouped.groups)})`);
  const detail = await h.executor.executeDetail(c, { entity_type: 'assets', entity_id: 'AST-3' });
  assert.deepEqual(detail.data.served_companies, ['Armor SA', 'Bretagne SAS'], 'the detail');

  const without = ctx(runner, s, 'landscape');
  for (const item of (await h.executor.execute(without, { entity_type: 'assets' })).items) {
    assert.equal(item.metadata.served_companies, null, 'null, never "none"');
  }
  const refused = await h.executor.execute(without, { entity_type: 'assets', filters: { served_companies: [null] } });
  assert.equal(refused.status, 'invalid_filter', 'no filter on what the person does not read');
  const hidden = await h.executor.executeDetail(without, { entity_type: 'assets', entity_id: 'AST-3' });
  assert.equal(hidden.data.served_companies, null);
  assert.ok((hidden.fields_withheld ?? []).some((entry: any) => entry.field === 'served_companies'), 'the detail says why');
}

async function run() {
  const h = await createHarness();
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  const failures: string[] = [];
  try {
    const s = await seed(runner);
    for (const [label, test] of [['reader', testReader], ['without companies', testWithoutCompanies], ['assignment writes', testAssignmentWrites], ['served companies', testServedCompanies]] as const) {
      try {
        await test(h, runner, s);
      } catch (error) {
        failures.push(`${label}: ${(error as Error).message}`);
      }
    }
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  if (failures.length) {
    console.error(`ai-two-productions.integration.spec: ${failures.length} failing\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log('ai-two-productions.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
