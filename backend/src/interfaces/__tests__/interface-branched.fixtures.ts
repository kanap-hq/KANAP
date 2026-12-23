import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, type QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { editorFixture } from './interface-editor.fixtures';

// An interface with several inputs, several outputs and a direct transfer, one leg deployed twice in
// one instance, legs left out of another, a chosen upstream, a shared configuration another interface
// uses, a private network link, an instance restricted to a company, a message and its rules, with the
// services of the application and a reading of every row of the interface model.

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.JWT_SECRET ||= 'interface-branched-operations-spec-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9000';
process.env.S3_BUCKET ||= 'test-bucket';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource } & Record<
  'interfaces' | 'mappings' | 'bindings' | 'fileLoad' | 'owners' | 'deployments' | 'applicationDelete' | 'changes' | 'tools' | 'previews', any>;

async function createHarness(): Promise<Harness> {
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const get = (path: string, name: string) => app.get(require(path)[name], { strict: false }) as any;
  get('../../ai/ai-policy.service', 'AiPolicyService').assertSurfaceAccess = async () => undefined;
  // The documents of an interface have their own specs, and need the settings of a whole workspace.
  get('../../knowledge/integrated-documents.service', 'IntegratedDocumentsService').provisionForInterface = async () => undefined;
  return {
    app, dataSource: app.get(DataSource),
    interfaces: get('../services/interfaces.service', 'InterfacesService'),
    mappings: get('../services/interface-mappings.service', 'InterfaceMappingsService'),
    bindings: get('../../interface-bindings/interface-bindings.service', 'InterfaceBindingsService'),
    fileLoad: get('../../interface-files/interface-file-load', 'InterfaceFileLoadService'),
    owners: get('../../applications/services/applications-owners.service', 'ApplicationsOwnersService'),
    deployments: get('../../app-instances/app-instances.service', 'AppInstancesService'),
    applicationDelete: get('../../applications/applications-delete.service', 'ApplicationsDeleteService'),
    changes: get('../../interface-changes/interface-changes.service', 'InterfaceChangesService'),
    tools: get('../../ai/ai-tool.registry', 'AiToolRegistry'),
    previews: get('../../ai/ai-mutation-preview.service', 'AiMutationPreviewService'),
  };
}

export const GRAPH = ['interfaces', 'interface_legs', 'interface_leg_contributions', 'interface_delivery_steps', 'interface_middleware_applications',
  'interface_companies', 'interface_instances', 'interface_instance_companies', 'interface_instance_exclusions', 'interface_bindings',
  'interface_binding_sources', 'interface_shared_legs', 'interface_shared_configs', 'interface_mapping_sets', 'interface_mapping_groups',
  'interface_mapping_rules', 'interface_mapping_fields', 'interface_message_links', 'app_instances', 'app_instance_companies',
  'applications', 'application_companies', 'interface_connection_links', 'connections', 'interface_dependencies'] as const;
export type Graph = Record<string, string[]>;

async function build(h: Harness, runner: QueryRunner) {
  const base = await editorFixture(runner);
  const { interface_id: id, people, accounts, badge, course, direct, hr, training, hub } = base;
  const { tenantId } = base.actor;
  const manager = runner.manager;
  const q = (sql: string, ...values: unknown[]) => runner.query(sql, [tenantId, ...values]);
  const insert = async (table: string, values: Record<string, unknown>) => {
    const names = Object.keys(values);
    const [row] = await runner.query(`INSERT INTO ${table} (tenant_id, ${names.join(', ')}) VALUES ($1, ${names.map((_, i) => '$' + (i + 2)).join(', ')})
      RETURNING *`, [tenantId, ...Object.values(values)]);
    return row.id as string;
  };
  const model = await insert('ai_model_configs', { name: 'm', provider: 'custom', model: 'm', endpoint_url: 'https://llm.example.test/v1',
    api_key_encrypted: 'test-secret', supports_vision: true, is_default: true });
  await insert('ai_settings', { chat_enabled: true, mcp_enabled: true, web_search_enabled: false, glpi_enabled: false, chat_model_config_id: model });
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Admin' }, { ai_chat: 'member', applications: 'admin', infrastructure: 'member', companies: 'reader' });
  const actor = { tenantId, userId: person.id, isAdmin: false,
    permissions: { applications: 'admin' as const, infrastructure: 'member' as const, companies: 'reader' as const } };
  const appOf = async (name: string) => (await q('SELECT id FROM applications WHERE tenant_id = $1 AND name = $2', name))[0].id as string;
  const [directory, access, time] = [await appOf('Directory'), await appOf('Access'), await appOf('Time')];
  const prodOf = async (app: string) => (await q("SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = $2 AND environment = 'prod'", app))[0].id as string;
  const prod = { directory: await prodOf(directory), hr: await prodOf(hr), access: await prodOf(access), training: await prodOf(training), time: await prodOf(time), hub: await prodOf(hub) };
  // As the editor writes it: a header names no representative among several sources, targets or routes.
  await q('UPDATE interfaces SET source_application_id = NULL, target_application_id = NULL, integration_route_type = NULL WHERE tenant_id = $1 AND id = $2', id);

  // South is a company of the second source alone; East of the first target alone.
  const company = (name: string) => insert('companies', { name, country_iso: 'FR', city: 'Lille' });
  const north = await company('North'), south = await company('South'), east = await company('East');
  for (const [app, companies] of [[directory, [north]], [hr, [north, south]], [access, [north, east]], [training, [north]], [time, [north]], [hub, [north]]] as const) {
    for (const company_id of companies) await insert('application_companies', { application_id: app, company_id });
  }
  const serve = (application_id: string, app_instance_id: string, company_id: string) =>
    q('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', application_id, app_instance_id, company_id);
  await serve(access, prod.access, north);
  const secondHr = await insert('app_instances', { application_id: hr, environment: 'prod', name: 'Second site' });
  await serve(hr, secondHr, north);
  await serve(hr, secondHr, south);

  const [{ id: instance }] = await q("SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'prod'", id);
  const bindingOf = async (leg: string, parent = instance) => (await q(
    'SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2 AND interface_instance_id = $3 ORDER BY created_at, id', leg, parent))[0].id as string;
  const bind = (interface_id: string, parent: string, environment: string, leg: string, source: string, target: string, config: string | null = null, definition: string | null = null) =>
    insert('interface_bindings', { interface_id, interface_instance_id: parent, environment, interface_leg_id: leg, source_instance_id: source, target_instance_id: target,
      status: 'active', shared_config_id: config, shared_leg_id: definition });

  // The second load runs a shared configuration, which another, simple, interface runs too.
  await q('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', course);
  const definition = await insert('interface_shared_legs', { name: 'Training load', leg_type: 'load', business_application_id: training, middleware_application_id: hub,
    trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json' });
  const config = await insert('interface_shared_configs', { shared_leg_id: definition, leg_type: 'load', produced_format: 'json', source_instance_id: prod.hub,
    target_instance_id: prod.training, status: 'active' });
  await q('UPDATE interface_legs SET shared_leg_id = $2, trigger_type = NULL, integration_pattern = NULL, data_format = NULL, job_name = NULL WHERE tenant_id = $1 AND id = $3', definition, course);
  const courseBinding = await bind(id, instance, 'prod', course, prod.hub, prod.training, config, definition);
  const other = await insert('interfaces', { interface_reference: 'INT-50', name: 'Skills', source_application_id: hr, target_application_id: training,
    integration_route_type: 'via_middleware', business_purpose: 'Skills', data_category: 'master_data', lifecycle: 'active' });
  await q('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', other, hub);
  const otherLeg = (leg_type: string, order_index: number, shared_leg_id: string | null) => insert('interface_legs', { interface_id: other, leg_type, order_index, shared_leg_id,
    from_role: leg_type === 'extract' ? 'source' : 'middleware', to_role: leg_type === 'load' ? 'target' : 'middleware',
    trigger_type: shared_leg_id ? null : 'scheduled', integration_pattern: shared_leg_id ? null : 'file_transfer_batch', data_format: shared_leg_id ? null : 'json' });
  const otherExtract = await otherLeg('extract', 0, null), otherLoad = await otherLeg('load', 1, definition);
  const otherInstance = await insert('interface_instances', { interface_id: other, environment: 'prod', lifecycle: 'active' });
  await bind(other, otherInstance, 'prod', otherExtract, prod.hr, prod.hub);
  await bind(other, otherInstance, 'prod', otherLoad, prod.hub, prod.training, config, definition);

  // The second input is deployed twice. The badges name the one they take; the jobs do not say.
  const secondPeople = await bind(id, instance, 'prod', people, secondHr, prod.hub);
  const badgeBinding = await bindingOf(badge);
  await q(`INSERT INTO interface_binding_sources (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id, upstream_binding_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7)`, id, instance, badge, badgeBinding, people, secondPeople);
  const link = (parent: string) => q(`INSERT INTO interface_message_links (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id)
    VALUES ($1, $2, $3, 'load', $4, $5)`, id, badge, parent, base.mapping_set_id);
  await link(instance);
  // A network flow only this usage names, and an interface this one depends on.
  const connection = await insert('connections', { connection_reference: 'CON-1', name: 'Site link', topology: 'server_to_server', risk_mode: 'derived' });
  await insert('interface_connection_links', { interface_binding_id: secondPeople, connection_id: connection });
  await insert('interface_dependencies', { interface_id: id, related_interface_id: other, direction: 'upstream' });

  // QA runs one input and one output, and leaves the rest out.
  const qaOf = (application_id: string) => insert('app_instances', { application_id, environment: 'qa' });
  const qa = { hr: await qaOf(hr), hub: await qaOf(hub), access: await qaOf(access) };
  const qaInstance = await insert('interface_instances', { interface_id: id, environment: 'qa', lifecycle: 'active' });
  const qaPeople = await bind(id, qaInstance, 'qa', people, qa.hr, qa.hub), qaBadge = await bind(id, qaInstance, 'qa', badge, qa.hub, qa.access);
  for (const leg of [accounts, course, direct]) {
    await q('INSERT INTO interface_instance_exclusions (tenant_id, interface_id, interface_instance_id, interface_leg_id) VALUES ($1, $2, $3, $4)', id, qaInstance, leg);
  }
  await link(qaInstance);
  await q('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)', qaInstance, north);
  await q("UPDATE interface_legs SET sources_confirmed = true WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'load'", id);
  // The parents deferred to the commit are checked now, on the whole graph.
  await runner.query('SET CONSTRAINTS ALL IMMEDIATE');
  await runner.query('SET CONSTRAINTS ALL DEFERRED');

  /** Every row of the model as stored, without its dates. */
  const read = async (): Promise<Graph> => {
    const graph: Graph = {};
    for (const table of GRAPH) {
      graph[table] = (await q(`SELECT (to_jsonb(x) - 'updated_at' - 'created_at')::text AS row FROM ${table} x WHERE tenant_id = $1 ORDER BY 1`)).map((r: { row: string }) => r.row);
    }
    return graph;
  };
  /** What changed since `before`, by table: rows gone, rows new (a changed row counts in both). */
  const changes = async (before: Graph) => {
    const after = await read();
    return Object.fromEntries(GRAPH.flatMap((table) => {
      const [was, now] = [new Set(before[table]), new Set(after[table])];
      const moved = [before[table].filter((row) => !now.has(row)).length, after[table].filter((row) => !was.has(row)).length];
      return moved[0] || moved[1] ? [[table, moved]] : [];
    }));
  };
  const apply = async (command: object) => {
    const { fingerprint } = await h.changes.preview({ command }, actor, { manager });
    return h.changes.apply({ command, fingerprint }, actor, { manager });
  };
  const ctx = { tenantId, userId: person.id, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager };
  await runner.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
    VALUES ($1, $2, $3, 'Interfaces', 'custom', 'm', 'custom', now(), now())`, [ctx.conversationId, tenantId, person.id]);
  /** The assistant's card, approved. */
  const approve = async (tool: string, input: object) => {
    const card = await h.tools.execute(ctx, tool, input);
    const done = await h.previews.executePreview(ctx, card.preview_id);
    assert.equal(done.status, 'executed', done.error_message);
    return card;
  };
  const sources = async () => (await q(`SELECT output_leg_id AS output, upstream_binding_id AS upstream FROM interface_binding_sources
    WHERE tenant_id = $1 AND interface_id = $2 AND interface_instance_id = $3 ORDER BY output_leg_id`, id, instance)) as Array<{ output: string; upstream: string | null }>;
  return { h, runner, manager, q, tenantId, actor, ctx, id, other, otherInstance, instance, qaInstance, people, accounts, badge, course, direct, step: base.step, card: base.card, job: base.job, set: base.mapping_set_id,
    hr, training, directory, access, time, hub, prod, secondHr, north, south, east, qa, company, serve, insert, bind, connection, definition, config, courseBinding, secondPeople, badgeBinding, qaPeople, qaBadge,
    read, changes, apply, approve, sources };
}
export type World = Awaited<ReturnType<typeof build>>;

export const codeOf = (error: any) => error?.getResponse?.()?.code ?? error?.code;
export async function refused(w: World, fn: () => Promise<unknown>): Promise<any> {
  await w.runner.query('SAVEPOINT refused');
  try {
    await fn();
  } catch (error) {
    await w.runner.query('ROLLBACK TO SAVEPOINT refused');
    return error;
  }
  throw new Error('expected a refusal');
}

/** Each case on a new graph, in its own rolled back transaction. */
export async function runBranched(name: string, cases: Array<[string, (w: World) => Promise<void>]>) {
  if (!process.env.DATABASE_URL) throw new Error(`DATABASE_URL is required for ${name}.`);
  const h = await createHarness();
  const failures: string[] = [];
  try {
    for (const [label, test] of cases) {
      const runner = h.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await test(await build(h, runner));
        console.log(`  ok   ${label}`);
      } catch (error: any) {
        failures.push(label);
        console.error(`  FAIL ${label}: ${codeOf(error) ?? ''} ${error?.message}\n${String(error?.stack).split('\n').filter((l) => l.includes('/src/')).slice(0, 4).join('\n')}`);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    }
  } finally {
    await h.app.close();
  }
  if (failures.length) throw new Error(`${failures.length} failing: ${failures.join('; ')}`);
  console.log(`${name}: ok`);
}
