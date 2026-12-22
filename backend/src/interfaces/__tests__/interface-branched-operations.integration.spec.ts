// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, type QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { editorFixture } from './interface-editor.fixtures';

// The everyday operations on an interface with several inputs, several outputs and a direct transfer,
// one leg deployed twice in one instance, legs left out of another, a chosen upstream, a shared
// configuration another interface uses, a private network link, an instance restricted to a company, a
// message and its rules. Each one runs in its own rolled back
// transaction, on the services of the application, and is checked on what it writes AND on the rows of
// the whole interface model it must leave alone (`changes`).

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

const GRAPH = ['interfaces', 'interface_legs', 'interface_leg_contributions', 'interface_delivery_steps', 'interface_middleware_applications',
  'interface_companies', 'interface_instances', 'interface_instance_companies', 'interface_instance_exclusions', 'interface_bindings',
  'interface_binding_sources', 'interface_shared_legs', 'interface_shared_configs', 'interface_mapping_sets', 'interface_mapping_groups',
  'interface_mapping_rules', 'interface_mapping_fields', 'interface_message_links', 'app_instances', 'app_instance_companies',
  'applications', 'application_companies', 'interface_connection_links', 'connections', 'interface_dependencies'] as const;
type Graph = Record<string, string[]>;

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
  return { h, runner, manager, q, tenantId, actor, ctx, id, other, otherInstance, instance, qaInstance, people, accounts, badge, course, direct, set: base.mapping_set_id,
    hr, training, directory, access, time, hub, prod, secondHr, north, south, east, qa, company, serve, insert, bind, connection, definition, config, courseBinding, secondPeople, badgeBinding, qaPeople, qaBadge,
    read, changes, apply, approve, sources };
}
type World = Awaited<ReturnType<typeof build>>;

const codeOf = (error: any) => error?.getResponse?.()?.code ?? error?.code;
async function refused(w: World, fn: () => Promise<unknown>): Promise<any> {
  await w.runner.query('SAVEPOINT refused');
  try {
    await fn();
  } catch (error) {
    await w.runner.query('ROLLBACK TO SAVEPOINT refused');
    return error;
  }
  throw new Error('expected a refusal');
}

/** The interface is gone with its rows; every other row of the model stays as it was. */
async function assertGone(w: World, before: Graph) {
  const after = await w.read();
  // A restriction names its instance, and a network link its usage.
  const own = [w.id, w.qaInstance, w.secondPeople];
  for (const table of GRAPH) {
    if (table === 'connections') continue;
    assert.deepEqual(after[table], before[table].filter((row) => !own.some((id) => row.includes(id))), `${table}: only the rows of the interface go`);
  }
  assert.deepEqual(await w.q('SELECT id, risk_mode FROM connections WHERE tenant_id = $1'), [{ id: w.connection, risk_mode: 'manual' }], 'the network flow stays, no longer derived from an interface');
  assert.equal(after.interface_shared_configs.length, 1, 'the shared configuration stays');
  assert.equal(after.interface_bindings.filter((row) => row.includes(w.config)).length, 1, 'the other interface still runs it');
}

const deleteOptions = (w: World) => ({ manager: w.manager, usageReader: w.actor, deleteRelatedBindings: true });

async function deleteOne(w: World) {
  const before = await w.read();
  const guarded = await refused(w, () => w.h.interfaces.delete(w.id, w.actor.userId, { manager: w.manager, usageReader: w.actor }));
  assert.equal(codeOf(guarded), 'INTERFACE_HAS_BINDINGS', 'its bindings are said first');
  assert.deepEqual(await w.h.interfaces.delete(w.id, w.actor.userId, deleteOptions(w)), { deleted: true, bindingsDeleted: 9 });
  await assertGone(w, before);
}

async function deleteSeveral(w: World) {
  const before = await w.read();
  assert.deepEqual(await w.h.interfaces.bulkDelete([w.id], w.actor.userId, deleteOptions(w)), { deleted: [w.id], failed: [] });
  await assertGone(w, before);
}

async function cancelCreationOf(w: World) {
  const { cancelCreation, withCreationToken } = require('../../common/creation/creation-routes');
  const context = { tenantId: w.tenantId, userId: w.actor.userId, manager: w.manager };
  await w.q(`INSERT INTO audit_log (tenant_id, table_name, record_id, action, user_id, after_json) VALUES ($1, 'interfaces', $2, 'create', $3, '{}'::jsonb)`, w.id, w.actor.userId);
  // Everything written on it so far is its creator's.
  await w.q('UPDATE audit_log SET user_id = $2 WHERE tenant_id = $1', w.actor.userId);
  const { creation_token } = withCreationToken('interfaces', { id: w.id }, context);
  const cancel = () => cancelCreation('interfaces', w.id, creation_token, context,
    (manager: unknown) => w.h.interfaces.delete(w.id, w.actor.userId, { ...deleteOptions(w), manager, creatorCancellation: true }));
  assert.equal(codeOf(await refused(w, cancel)), 'CREATION_CANCEL_EXPIRED', 'a network flow names it, as for any interface');
  await w.q('DELETE FROM interface_connection_links WHERE tenant_id = $1');
  await w.q("UPDATE connections SET risk_mode = 'manual' WHERE tenant_id = $1");
  const before = await w.read();
  await cancel();
  await assertGone(w, before);
}

async function restrict(w: World) {
  const before = await w.read();
  const written = await w.h.interfaces.bulkReplaceCompanies(w.id, [w.north, w.south], w.actor.userId, { manager: w.manager });
  assert.deepEqual(written.map((link: any) => [link.name, link.out_of_rule]), [['North', false], ['South', false]], 'South is a company of the second source');
  assert.deepEqual(await w.changes(before), { interface_companies: [0, 2] });
  await w.h.interfaces.bulkReplaceCompanies(w.id, [], w.actor.userId, { manager: w.manager });
  assert.deepEqual(await w.changes(before), {}, 'freed, it is as it was');
}

/** South leaves HR, the only end that holds it: the restriction and the deployment that name it lose it. */
async function applicationLosesCompany(w: World, only: boolean) {
  for (const company of only ? [w.south] : [w.north, w.south]) {
    await w.q('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', w.id, company);
  }
  const before = await w.read();
  const body = { company_ids: [w.north] };
  const { removal } = await w.h.owners.previewCompaniesAndDepartments(w.hr, body, w.actor.userId, { manager: w.manager });
  assert.deepEqual(removal.items.map((item: any) => [item.type, item.action, item.id, item.companies.map((c: any) => c.name)]), [
    ['deployment', 'remove_companies', w.secondHr, ['South']],
    ['interface', only ? 'delete' : 'remove_companies', w.id, ['South']],
  ]);
  await w.h.owners.replaceCompaniesAndDepartments(w.hr, { ...body, removal_fingerprint: removal.fingerprint }, w.actor.userId, { manager: w.manager });
  if (only) {
    const after = await w.read();
    assert.deepEqual(after.interfaces, before.interfaces.filter((row) => !row.includes(w.id)));
    assert.equal(after.interface_shared_configs.length, 1);
    assert.equal(after.interface_bindings.length, 2, 'the other interface keeps its bindings');
  } else {
    assert.deepEqual(await w.changes(before), { interface_companies: [1, 0], app_instances: [1, 1], app_instance_companies: [1, 0], application_companies: [1, 0] });
  }
}

/** Another end still holds the company: nothing leaves the interface. */
async function companyHeldElsewhere(w: World) {
  await w.q('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', w.id, w.north);
  await w.q('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', w.directory, w.east);
  const before = await w.read();
  await w.h.owners.replaceCompaniesAndDepartments(w.directory, { company_ids: [w.east] }, w.actor.userId, { manager: w.manager });
  assert.deepEqual(await w.changes(before), { application_companies: [1, 0] });
}

async function changeDeployment(w: World, deployment: string, company_ids: string[]) {
  const { removal } = await w.h.deployments.previewUpdate(deployment, { company_ids }, w.actor.userId, { manager: w.manager });
  await w.h.deployments.update(deployment, { company_ids, removal_fingerprint: removal.fingerprint }, w.actor.userId, { manager: w.manager });
  return removal;
}

/** The second site of HR serves South alone: its usage goes, and what the outputs said of it stays open. */
async function deploymentOfAnInput(w: World) {
  const before = await w.read();
  const removal = await changeDeployment(w, w.secondHr, [w.south]);
  assert.deepEqual(removal.items.map((item: any) => [item.type, item.action, item.id]), [['binding', 'delete', w.secondPeople]]);
  assert.deepEqual(removal.effects.unbound_steps, [], 'the leg still runs in the same instance');
  assert.deepEqual(removal.effects.unlinked_connections.map((row: any) => row.id), [w.connection]);
  assert.deepEqual((await w.sources()).sort((a, b) => a.output.localeCompare(b.output)),
    [w.badge, w.course].sort().map((output) => ({ output, upstream: null })), 'the choice made is empty, the question never answered is not answered by the removal');
  assert.deepEqual(await w.changes(before), { interface_bindings: [1, 0], interface_binding_sources: [1, 2], app_instances: [1, 1], app_instance_companies: [1, 0],
    interface_connection_links: [1, 0], connections: [1, 1] });
  const history = await w.q(`SELECT after_json->'upstream_sources' AS after FROM audit_log
    WHERE tenant_id = $1 AND table_name = 'interface_bindings' AND record_id = $2 AND action = 'update'`, w.badgeBinding);
  assert.deepEqual(history.map((row: any) => row.after), [[{ leg: w.people, binding: null }]], 'the history of the output says it');
}

/** Access serves East alone: the badges stop in production, with the message list that belonged to them. */
async function deploymentOfAnOutput(w: World) {
  const before = await w.read();
  const removal = await changeDeployment(w, w.prod.access, [w.east]);
  assert.deepEqual(removal.items.map((item: any) => [item.type, item.id]), [['binding', w.badgeBinding]]);
  assert.deepEqual(removal.effects.unbound_steps.map((step: any) => [step.interface_id, step.environment, step.leg_type]), [[w.id, 'prod', 'load']]);
  assert.deepEqual(await w.changes(before), { interface_bindings: [1, 0], interface_binding_sources: [1, 0], interface_message_links: [1, 0], app_instances: [1, 1], app_instance_companies: [1, 1] });
}

const companyRemoval = async (w: World, application: string, company_ids: string[]) =>
  (await w.h.owners.previewCompaniesAndDepartments(application, { company_ids }, w.actor.userId, { manager: w.manager })).removal;
const removeCompany = (w: World, application: string, company_ids: string[], removal: any) =>
  w.h.owners.replaceCompaniesAndDepartments(application, { company_ids, removal_fingerprint: removal.fingerprint }, w.actor.userId, { manager: w.manager });
const itemsOf = (removal: any) => removal.items.map((item: any) => [item.type, item.action, item.id]);

/** An application that only a leg names as a source or a target, none of its deployments being used. */
async function endWithoutDeployment(w: World) {
  const west = await w.company('West');
  await w.q('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)', w.id, w.north, west);
  for (const [application, leg] of [[w.directory, w.accounts], [w.time, w.direct]]) {
    await w.runner.query('SAVEPOINT one_end');
    await w.q('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', leg);
    await w.insert('application_companies', { application_id: application, company_id: west });
    const before = await w.read();
    const removal = await companyRemoval(w, application, [w.north]);
    assert.deepEqual(itemsOf(removal), [['interface', 'remove_companies', w.id]]);
    await removeCompany(w, application, [w.north], removal);
    assert.deepEqual(await w.changes(before), { interface_companies: [1, 0], application_companies: [1, 0] });
    await w.runner.query('ROLLBACK TO SAVEPOINT one_end');
  }
}

/** QA loses its last binding, and stays for the legs it leaves out: its restriction follows, or blocks the removal. */
async function emptiedInstanceStays(w: World) {
  await w.q('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)', w.id, w.north, w.south);
  await w.q('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)', w.qaInstance, w.south);
  await w.q('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', w.qaBadge);
  await w.serve(w.hr, w.qa.hr, w.south);
  await w.runner.query('SAVEPOINT emptied');
  await w.q('DELETE FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2 AND company_id = $3', w.qaInstance, w.north);
  const blocked = await companyRemoval(w, w.hr, [w.north]);
  assert.deepEqual(blocked.blockers, [{ code: 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED', resource: null, level: null, item_ids: [w.qaInstance] }]);
  assert.equal(codeOf(await refused(w, () => removeCompany(w, w.hr, [w.north], blocked))), 'APPLICATION_COMPANY_REMOVAL_BLOCKED');
  await w.runner.query('ROLLBACK TO SAVEPOINT emptied');

  const removal = await companyRemoval(w, w.hr, [w.north]);
  assert.deepEqual(itemsOf(removal).filter(([type]: string[]) => type === 'interface_instance'), [['interface_instance', 'remove_companies', w.qaInstance]]);
  assert.deepEqual(removal.effects.unbound_steps.map((step: any) => [step.interface_instance_id, step.leg_type]), [[w.qaInstance, 'extract']]);
  await removeCompany(w, w.hr, [w.north], removal);
  assert.deepEqual(await w.q('SELECT company_id FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2', w.qaInstance), [{ company_id: w.north }]);
  assert.deepEqual(await w.q('SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2', w.qaInstance), [{ n: 0 }]);
}

/** The deployment that goes with its last company only runs the job of a usage that stays, or of a shared one. */
async function jobRunnerInUse(w: World) {
  await w.q('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', w.secondPeople);
  await w.q('DELETE FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2 AND company_id = $3', w.secondHr, w.north);
  for (const [table, id] of [['interface_bindings', w.badgeBinding], ['interface_shared_configs', w.config]]) {
    await w.q(`UPDATE ${table} SET job_runner_instance_id = $3 WHERE tenant_id = $1 AND id = $2`, id, w.secondHr);
    assert.equal(codeOf(await refused(w, () => companyRemoval(w, w.hr, [w.north]))), 'DEPLOYMENT_IN_USE', `${table}: said before anything is removed`);
    await w.q(`UPDATE ${table} SET job_runner_instance_id = NULL WHERE tenant_id = $1 AND id = $2`, id);
  }
  const removal = await companyRemoval(w, w.hr, [w.north]);
  assert.deepEqual(itemsOf(removal), [['deployment', 'delete', w.secondHr]]);
  await removeCompany(w, w.hr, [w.north], removal);
}

/** A leg runs again in an instance from the editor alone, which says which usage each output takes. */
async function oneBindingPerCell(w: World) {
  const before = await w.read();
  const badge = { interface_leg_id: w.badge, source_instance_id: w.prod.hub, target_instance_id: w.prod.access };
  const people = { interface_leg_id: w.people, source_instance_id: w.prod.hr, target_instance_id: w.prod.hub };
  const preview = (command: object) => w.h.changes.preview({ command }, w.actor, { manager: w.manager });
  const refusedOn = (change: any) => change.blockers.map((row: any) => [row.code, row.params.binding]);
  for (const binding of [badge, people]) {
    const command = { operation: 'create_binding', interface_instance_id: w.instance, ...binding };
    assert.deepEqual(refusedOn(await preview(command)), [['INTERFACE_PATH_DUPLICATE_CELL', 'new:0']]);
    assert.equal(codeOf(await refused(w, () => w.h.changes.apply({ command }, w.actor, { manager: w.manager }))), 'INTERFACE_PATH_DUPLICATE_CELL');
  }
  const create = { operation: 'create_instance', interface_id: w.id, environment: 'test' };
  assert.deepEqual(refusedOn(await preview({ ...create, bindings: [people, { ...people, source_instance_id: w.secondHr }, badge] })),
    [['INTERFACE_PATH_DUPLICATE_CELL', 'new:0'], ['INTERFACE_PATH_DUPLICATE_CELL', 'new:1']]);
  assert.deepEqual((await preview({ ...create, bindings: [people, badge] })).blockers, []);
  const again = await preview({ operation: 'edit_instance', change: { operation: 'create_binding', interface_instance_id: w.instance, ...badge } });
  assert.deepEqual(again.blockers, [], 'the editor');
  assert.deepEqual(await w.changes(before), {});
}

/** Without its second input the instance would be the one next to it: the preview says it, before anything is confirmed. */
async function twinsAfterRemoval(w: World) {
  const twin = await w.insert('interface_instances', { interface_id: w.id, environment: 'prod', name: 'Twin', lifecycle: 'active' });
  await w.q(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status, shared_config_id, shared_leg_id)
    SELECT tenant_id, interface_id, $2, environment, interface_leg_id, source_instance_id, target_instance_id, status, shared_config_id, shared_leg_id
      FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $3 AND id <> $4`, twin, w.instance, w.secondPeople);
  const before = await w.read();
  const { removal } = await w.h.deployments.previewUpdate(w.secondHr, { company_ids: [w.south] }, w.actor.userId, { manager: w.manager });
  assert.deepEqual(itemsOf(removal), [['binding', 'delete', w.secondPeople]]);
  assert.deepEqual(removal.blockers, [{ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH', resource: null, level: null, item_ids: [w.secondPeople] }]);
  const stopped = await refused(w, () => changeDeployment(w, w.secondHr, [w.south]));
  assert.equal(codeOf(stopped), 'DEPLOYMENT_COMPANY_REMOVAL_BLOCKED');
  assert.match(stopped.message, /same path/);
  assert.deepEqual(await w.changes(before), {});
  // Another job for each: they stay apart, and the removal runs.
  await w.q(`UPDATE interface_bindings SET env_job_name = CASE WHEN interface_instance_id = $2 THEN 'B' ELSE 'A' END
    WHERE tenant_id = $1 AND interface_leg_id = $3 AND environment = 'prod'`, twin, w.badge);
  assert.deepEqual((await changeDeployment(w, w.secondHr, [w.south])).blockers, []);
}

/** A plain command that writes the choice of an output it does not name says so. */
async function announcedChoices(w: World) {
  const command = { operation: 'update_instance', interface_instance_id: w.instance, name: 'Main' };
  const before = await w.read();
  const preview = await w.h.changes.preview({ command }, w.actor, { manager: w.manager });
  assert.deepEqual(preview.updates, [{ table: 'interface_bindings', id: w.courseBinding }], 'the jobs never said which second input they take');
  await w.apply(command);
  assert.deepEqual(await w.changes(before), { interface_instances: [1, 1], interface_binding_sources: [0, 1] });
  const next = await w.h.changes.preview({ command: { ...command, name: 'Other' } }, w.actor, { manager: w.manager });
  assert.equal(next.updates, undefined, 'said once, it is not written again');
}

/** An interface older than the described routes: two inputs that name no source, which its header alone gives. */
async function headerSource(w: World) {
  const west = await w.company('West');
  await w.insert('application_companies', { application_id: w.training, company_id: west });
  const old = await w.insert('interfaces', { interface_reference: 'INT-51', name: 'Old feed', source_application_id: w.hr, target_application_id: w.training,
    integration_route_type: 'via_middleware', business_purpose: 'Old', data_category: 'master_data', lifecycle: 'active' });
  await w.q('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', old, w.hub);
  for (const [order_index, leg_type] of ['extract', 'extract', 'load'].entries()) {
    await w.insert('interface_legs', { interface_id: old, leg_type, order_index, from_role: leg_type === 'extract' ? 'source' : 'middleware',
      to_role: leg_type === 'extract' ? 'middleware' : 'target', trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json' });
  }
  const written = await w.h.interfaces.bulkReplaceCompanies(old, [w.south, west], w.actor.userId, { manager: w.manager });
  assert.deepEqual(written.map((link: any) => [link.name, link.out_of_rule]), [['South', false], ['West', false]], 'a company of the source alone, one of the target alone');
  const removal = await companyRemoval(w, w.hr, [w.north]);
  assert.deepEqual(itemsOf(removal).filter(([type]: string[]) => type === 'interface'), [['interface', 'remove_companies', old]], 'West stays: the interface too');
  await removeCompany(w, w.hr, [w.north], removal);
  assert.deepEqual(await w.q('SELECT company_id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2', old), [{ company_id: west }]);
}

/** The routes that name a binding by its id. Its values and its removal need nothing of the other cells. */
async function bindingById(w: World) {
  let before = await w.read();
  await w.h.bindings.update(w.badgeBinding, { env_notes: 'Checked' }, w.tenantId, w.actor.userId, { manager: w.manager, usageReader: w.actor });
  assert.deepEqual(await w.changes(before), { interface_bindings: [1, 1] });
  before = await w.read();
  await w.h.bindings.delete(w.secondPeople, w.actor.userId, { manager: w.manager, usageReader: w.actor });
  assert.deepEqual(await w.changes(before), { interface_bindings: [1, 0], interface_binding_sources: [1, 2], interface_connection_links: [1, 0], connections: [1, 1] },
    'the outputs do not take the usage left without a choice');
  before = await w.read();
  await w.h.bindings.delete(w.qaBadge, w.actor.userId, { manager: w.manager, usageReader: w.actor });
  assert.deepEqual(await w.changes(before), { interface_bindings: [1, 0], interface_message_links: [1, 0] });
}

async function deploymentEnvironment(w: World) {
  const before = await w.read();
  await w.apply({ operation: 'change_deployment_environment', app_instance_id: w.prod.time, environment: 'pre_prod' });
  assert.deepEqual(await w.changes(before), { app_instances: [1, 1] });
  // One of the two usages of a leg: the other one, the choice of the badges and the attachment stay.
  await w.apply({ operation: 'change_deployment_environment', app_instance_id: w.secondHr, environment: 'pre_prod' });
  assert.deepEqual(await w.changes(before), { app_instances: [2, 2] });
}

/** Refused by the product, for the reason it says: the record is in use. */
async function inUse(w: World) {
  const before = await w.read();
  const deployment = await refused(w, () => w.h.deployments.delete(w.prod.directory, w.actor.userId, { manager: w.manager }));
  assert.equal(codeOf(deployment), 'DEPLOYMENT_IN_USE');
  const application = await refused(w, () => w.h.applicationDelete.delete(w.directory, { manager: w.manager, userId: w.actor.userId }));
  assert.equal(codeOf(application), 'APPLICATION_HAS_INTERFACES');
  assert.deepEqual(application.getResponse().usages.find((row: any) => row.type === 'interfaces'), { type: 'interfaces', total: 1 });
  assert.deepEqual(await w.changes(before), {});
}

async function rename(w: World) {
  const before = await w.read();
  await w.h.interfaces.update(w.id, { name: 'People feed' }, w.tenantId, w.actor.userId, { manager: w.manager });
  await w.h.interfaces.update(w.id, { lifecycle: 'deprecated' }, w.tenantId, w.actor.userId, { manager: w.manager });
  assert.deepEqual(await w.changes(before), { interfaces: [1, 1] });
  assert.deepEqual(await w.q('SELECT name, lifecycle FROM interfaces WHERE tenant_id = $1 AND id = $2', w.id), [{ name: 'People feed', lifecycle: 'deprecated' }]);
}

async function groups(w: World) {
  const before = await w.read();
  const created = await w.h.mappings.createGroup(w.set, { title: 'Contract' }, w.actor.userId, { manager: w.manager });
  await w.h.mappings.updateGroup(created.id, { title: 'Contracts' }, w.actor.userId, { manager: w.manager });
  assert.deepEqual(await w.changes(before), { interface_mapping_sets: [1, 1], interface_mapping_groups: [0, 1] });
  await w.h.mappings.deleteGroup(created.id, w.actor.userId, { manager: w.manager });
  assert.deepEqual(await w.changes(before), { interface_mapping_sets: [1, 1] }, 'the rules and the messages stay');
}

async function assistantDelete(w: World) {
  const before = await w.read();
  const card = await w.approve('delete_record', { entity_type: 'interfaces', ref: 'INT-49', delete_related_bindings: true });
  assert.match(JSON.stringify(card), /pplications?[^"]*: 6/, 'each application of the interface is counted: ' + JSON.stringify(card.changes));
  await assertGone(w, before);
}

const instanceTool = 'change_interface_instances';
async function assistantInstances(w: World) {
  const prod = { interface: 'INT-49', environment: 'prod' }, qa = { interface: 'INT-49', environment: 'qa' };
  let before = await w.read();
  const step = async (label: string, input: object, expected: object) => {
    await w.approve(instanceTool, input);
    assert.deepEqual(await w.changes(before), expected, label);
    before = await w.read();
  };
  // As from the editor, the first write keeps the question the jobs never answered (which second input they take).
  await step('rename', { action: 'update_instance', ...prod, name: 'Main' }, { interface_instances: [1, 1], interface_binding_sources: [0, 1] });
  await step('status of one usage of a repeated leg', { action: 'update_binding', ...prod, leg: 'extract', usage_number: 3, status: 'proposed' }, { interface_bindings: [1, 1] });
  await step('move', { action: 'update_instance', ...qa, new_environment: 'test' }, { interface_instances: [1, 1], interface_bindings: [2, 2] });
  const test = { ...qa, environment: 'test' };
  // The message list of the instance goes with the last usage of its output. What it leaves out stays.
  await step('delete a binding', { action: 'delete_binding', ...test, leg: 'load' }, { interface_bindings: [1, 0], interface_message_links: [1, 0] });
  const several = await refused(w, () => w.h.tools.execute(w.ctx, instanceTool, { action: 'delete_binding', ...prod, leg: 'extract' }));
  assert.match(several.message, /This instance has 3 extract bindings: change them on the Environments tab/);
  await step('delete an instance', { action: 'delete_instance', ...test }, { interface_instances: [1, 0], interface_bindings: [1, 0], interface_instance_exclusions: [3, 0], interface_instance_companies: [1, 0] });
  await step('delete the other instance', { action: 'delete_instance', ...prod, instance: 'Main' },
    { interface_instances: [1, 0], interface_bindings: [7, 0], interface_binding_sources: [2, 0], interface_message_links: [1, 0],
      interface_connection_links: [1, 0], connections: [1, 1] });
}

async function assistantRestriction(w: World) {
  const before = await w.read();
  await w.approve('update_entity_relations', { entity_type: 'interfaces', ref: 'INT-49', relation: 'companies', add: ['North', 'South'] });
  assert.deepEqual(await w.changes(before), { interface_companies: [0, 2] });
}

/** The shared resources both interfaces use, changed from the simple one or on their own. */
async function shared(w: World) {
  let before = await w.read();
  await w.apply({ operation: 'update_shared_leg', shared_leg_id: w.definition, job_name: 'Nightly' });
  assert.deepEqual(await w.changes(before), { interface_shared_legs: [1, 1] });
  for (const [operation, key, id, code] of [['delete_shared_config', 'shared_config_id', w.config, 'INTERFACE_SHARED_CONFIG_IN_USE'],
    ['delete_shared_leg', 'shared_leg_id', w.definition, 'INTERFACE_SHARED_LEG_IN_USE']]) {
    const preview = await w.h.changes.preview({ command: { operation, [key]: id } }, w.actor, { manager: w.manager });
    assert.deepEqual(preview.blockers.map((row: any) => [row.code, row.params.interfaces]), [[code, 2]], 'refused for the reason it is');
  }
  // Another deployment for both: each usage follows, the choices of the branched interface stay.
  const second = (await w.q("INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Second') RETURNING id", w.training))[0].id;
  before = await w.read();
  await w.apply({ operation: 'update_shared_config', shared_config_id: w.config, target_instance_id: second });
  assert.deepEqual(await w.changes(before), { interface_shared_configs: [1, 1], interface_bindings: [2, 2] });
  before = await w.read();
  await w.apply({ operation: 'detach_leg', interface_leg_id: w.course });
  assert.deepEqual(await w.changes(before), { interface_legs: [1, 1], interface_bindings: [1, 1] }, 'the leg alone is independent again');
}

/** A simple interface is not held back by the branched one it shares a leg with. */
async function neighbour(w: World) {
  const before = await w.read();
  const series = await w.h.changes.preview({ command: { operation: 'create_interface_series', interface_id: w.other, side: 'sources', share_leg: true,
    rows: [{ name: 'Accounts to training', source_application_id: w.directory, target_application_id: w.training, instances: [] }] } }, w.actor, { manager: w.manager });
  assert.deepEqual(series.blockers, []);
  assert.deepEqual(await w.changes(before), {});
  await w.apply({ operation: 'change_interface_route', interface_id: w.other, integration_route_type: 'direct' });
  const after = await w.read();
  for (const table of GRAPH) {
    const mine = (graph: Graph) => graph[table].filter((row) => !row.includes(w.other));
    assert.deepEqual(mine(after), mine(before), `${table}: the branched interface does not move`);
  }
}

/** What stays refused: a command written for one source, one target and one route, or for one cell. */
async function refusals(w: World) {
  const before = await w.read();
  const route = await refused(w, () => w.h.changes.preview({ command: { operation: 'change_interface_route', interface_id: w.id, integration_route_type: 'direct' } }, w.actor, { manager: w.manager }));
  const header = await refused(w, () => w.h.interfaces.update(w.id, { source_application_id: w.hr }, w.tenantId, w.actor.userId, { manager: w.manager }));
  const legs = await refused(w, () => w.h.interfaces.updateLegs(w.id, { items: [{ id: w.people, job_name: 'Nightly' }] }, w.tenantId, w.actor.userId, { manager: w.manager }));
  const share = await refused(w, () => w.h.changes.preview({ command: { operation: 'promote_leg', interface_leg_id: w.people } }, w.actor, { manager: w.manager }));
  const attachLeg = await refused(w, () => w.h.changes.preview({ command: { operation: 'attach_leg', interface_leg_id: w.badge, shared_leg_id: w.definition } }, w.actor, { manager: w.manager }));
  const attachBinding = await refused(w, () => w.h.changes.preview({ command: { operation: 'attach_binding', shared_config_id: w.config, interface_binding_id: w.badgeBinding } }, w.actor, { manager: w.manager }));
  const cell = await refused(w, () => w.h.bindings.create(w.id, { interface_leg_id: w.accounts, source_instance_id: w.prod.directory, target_instance_id: w.prod.hub },
    w.tenantId, w.actor.userId, { manager: w.manager, usageReader: w.actor }));
  const ends = await refused(w, () => w.h.bindings.update(w.secondPeople, { source_instance_id: w.prod.hr }, w.tenantId, w.actor.userId, { manager: w.manager, usageReader: w.actor }));
  const [{ id: rule }] = await w.q('SELECT id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 LIMIT 1', w.id);
  const mapping = await refused(w, () => w.h.mappings.updateRule(rule, { title: 'Renamed' }, w.actor.userId, { manager: w.manager }));
  assert.deepEqual([route, header, legs, share, attachLeg, attachBinding, cell, ends, mapping].map(codeOf), Array(9).fill('edit_conflict'));
  // A file written when the interface had one source and one target: the file's own refusal, which says to export it again.
  const file = await refused(w, () => w.h.fileLoad.importFile(w.manager, w.actor, { buffer: Buffer.from('row_type,ref,name\ninterface,INT-49,Renamed\n') }, 'en',
    { dryRun: true, version: 'auto', fingerprint: null }));
  assert.equal(codeOf(file), 'INTERFACE_FILE_INCOMPATIBLE');
  assert.deepEqual(await w.changes(before), {});
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for interface-branched-operations.integration.spec.ts.');
  const h = await createHarness();
  const cases: Array<[string, (w: World) => Promise<void>]> = [
    ['delete it', deleteOne], ['delete it in bulk', deleteSeveral], ['cancel its creation', cancelCreationOf],
    ['restrict it to a company of its second source, then free it', restrict],
    ['an application loses a company its restriction names', (w) => applicationLosesCompany(w, false)],
    ['an application loses the only company of its restriction', (w) => applicationLosesCompany(w, true)],
    ['an application loses a company another end holds', companyHeldElsewhere],
    ['the deployment of an input changes companies', deploymentOfAnInput],
    ['the deployment of an output changes companies', deploymentOfAnOutput],
    ['an application only a leg names loses a company', endWithoutDeployment],
    ['an instance that leaves legs out loses its last binding', emptiedInstanceStays],
    ['a deployment that runs the job of a usage kept is not removed', jobRunnerInUse],
    ['a removal that would leave two instances on one path', twinsAfterRemoval],
    ['an old interface whose header alone names the source', headerSource],
    ['a plain command keeps one binding per leg', oneBindingPerCell], ['a plain command says the choices it writes', announcedChoices],
    ['a deployment changes environment', deploymentEnvironment], ['a binding named by its id', bindingById],
    ['a deployment or an application in use is not deleted', inUse],
    ['rename it and change its lifecycle', rename], ['create, rename and delete a mapping group', groups],
    ['the assistant deletes it', assistantDelete], ['the assistant changes its instances', assistantInstances],
    ['the assistant restricts it', assistantRestriction],
    ['a shared leg and a shared configuration it uses change', shared],
    ['a simple interface that shares a leg with it', neighbour],
    ['what stays refused', refusals],
  ];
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
  console.log('Operations of an interface with several inputs and outputs: ok');
}

main().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
