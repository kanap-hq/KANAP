// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import * as jwt from 'jsonwebtoken';
import { DataSource } from 'typeorm';
import dataSource from '../../data-source';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { AppInstancesController } from '../../app-instances/app-instances.controller';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { Application } from '../../applications/application.entity';
import { seedPerson, type Person } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { buildAccessTokenPayload } from '../../auth/auth.service';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { createBodyParsers } from '../../common/body-parsers';
import { ListContextsService } from '../../common/list-context/list-contexts.service';
import { useRequestPipeline } from '../../common/request-pipeline';
import { StorageService } from '../../common/storage/storage.service';
import { ConfigController } from '../../config/config.controller';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsController } from '../../interface-bindings/interface-bindings.controller';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { InterfaceRouteChangeService } from '../../interfaces/interface-route-change';
import { InterfaceMappingsController } from '../../interfaces/interface-mappings.controller';
import { InterfaceMappingsService } from '../../interfaces/services/interface-mappings.service';
import { InterfacesController } from '../../interfaces/interfaces.controller';
import { InterfacesService } from '../../interfaces/services';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { IntegratedDocumentsService } from '../../knowledge/integrated-documents.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { Location } from '../../locations/location.entity';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { InterfaceChangesController } from '../interface-changes.controller';
import { InterfaceChangesService } from '../interface-changes.service';
import { IsolatedInterfaceEditor } from '../../interfaces/isolated-interface-editor';
import { InterfaceSeriesService } from '../../interface-series/interface-series.service';

// The interface change routes over HTTP, beside the interfaces and bindings controllers (same
// prefix, same order as the application module), with the real guards (signed token, stored
// roles), the real command services and the request pipeline of main.ts (tenant transaction,
// commit, rollback on a refusal). Test one operation of each family by preview then apply,
// the refusals passed through, nothing written on a refusal, one history reference per apply,
// long, misread and non-object bodies, the rights of each profile (shared deletions: administrators),
// another workspace, and the instance routes.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-changes-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(dataSource.manager);
// A series creates interfaces: their specification document is left out here.
(fixtures.crud as any).integratedDocuments.provisionForInterface = async () => undefined;
const instanceCommands = new InterfaceInstanceCommandsService(settings);
const sharingCommands = new InterfaceSharingCommandsService(settings);
const deployments = new AppInstancesService(dataSource.getRepository(AppInstance), dataSource.getRepository(Application),
  dataSource.getRepository(InterfaceBinding), dataSource.getRepository(AppAssetAssignment), audit, settings);

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
  // The order of the application module: interfaces, bindings, then the changes.
  controllers: [InterfacesController, InterfaceMappingsController, InterfaceBindingsController, InterfaceChangesController, ConfigController, AppInstancesController],
  providers: [
    { provide: InterfacesService, useValue: new InterfacesService({} as any, fixtures.crud, fixtures.management, {} as any) },
    { provide: InterfaceMappingsService, useValue: fixtures.mappings },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    { provide: AppInstancesService, useValue: deployments },
    {
      provide: InterfaceChangesService,
      useValue: new InterfaceChangesService(instanceCommands, sharingCommands, new InterfaceRouteChangeService(settings), deployments,
        new InterfaceSeriesService(new InterfacesService({} as any, fixtures.crud, fixtures.management, {} as any), instanceCommands, sharingCommands, settings),
        new IsolatedInterfaceEditor(settings)),
    },
    { provide: StorageService, useValue: {} },
    { provide: IntegratedDocumentsService, useValue: {} },
    { provide: KnowledgeService, useValue: {} },
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    {
      provide: PermissionsService,
      useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)),
    },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class InterfaceChangesProbeModule {}

type Answer = { status: number; body: any; text: string };
type World = {
  tenantId: string; otherTenantId: string; intf: string; invoices: string; source: string; hub: string;
  route: Awaited<ReturnType<typeof seedRoute>>; prodFlow: string; binding: string; devDeployment: string;
  admin: Person; member: Person; reader: Person; restricted: Person; stranger: Person;
};

let base = '';
let w: World;

async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`a request left a connection out of the pool (total ${pool.totalCount}, idle ${pool.idleCount})`);
}

/** A JSON body, or with another `type` the body as it is. */
async function call(method: string, path: string, person: Person | null, body?: unknown, type = 'application/json'): Promise<Answer> {
  const headers: Record<string, string> = { 'x-probe-tenant': person?.tenant_id ?? w.tenantId, 'content-type': type };
  if (person) headers.authorization = `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}`;
  const sent = body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : String(body);
  const res = await fetch(`${base}${path}`, { method, headers, body: sent, signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  await waitForIdlePool();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed, text };
}

function expectAnswer(res: Answer, status: number, code: string | null, what: string) {
  assert.equal(res.status, status, `${what}: ${res.text}`);
  if (code) assert.equal(res.body?.code, code, `${what}: ${res.text}`);
}

const read = (tenantId: string, sql: string, params: unknown[] = []) => seed(tenantId, (runner) => runner.query(sql, params));
const TABLES = ['interface_instances', 'interface_bindings', 'interface_legs', 'interface_shared_legs', 'app_instances', 'audit_log'];
async function counts(tenantId: string) {
  const [row] = await read(tenantId, `SELECT ${TABLES.map((table) => `(SELECT count(*)::int FROM ${table} WHERE tenant_id = $1) AS ${table}`).join(', ')}`, [tenantId]);
  return row;
}
const auditIds = async (tenantId: string): Promise<Set<string>> =>
  new Set((await read(tenantId, 'SELECT id FROM audit_log WHERE tenant_id = $1', [tenantId])).map((row: { id: string }) => row.id));

const command = (body: Record<string, unknown>) => ({ command: body });
/** A preview, then its apply with the preview's fingerprint. */
async function confirmed(person: Person, body: Record<string, unknown>): Promise<Answer> {
  const preview = await call('POST', '/interfaces/changes/preview', person, command(body));
  expectAnswer(preview, 200, null, `${body.operation} preview`);
  return call('POST', '/interfaces/changes/apply', person, { ...command(body), fingerprint: preview.body.fingerprint });
}
const createFlow = (environment: string, bindings: object[], name: string | null = null) =>
  ({ operation: 'create_instance', interface_id: w.intf, environment, name, bindings });

async function setup(tenantId: string, otherTenantId: string): Promise<World> {
  const stranger = await seed(otherTenantId, (runner) => seedPerson(runner, otherTenantId, { first: 'Sam', last: 'Elsewhere' }, { applications: 'member' }));
  return seed(tenantId, async (runner) => {
    const admin = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Admin' }, {}, { exactRoleName: 'Administrator' });
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'member' });
    const reader = await seedPerson(runner, tenantId, { first: 'Rex', last: 'Reader' }, { applications: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
      { exactRoleName: 'Business Contributor' });
    const route = await seedRoute(runner, tenantId);
    const [{ source_application_id: source, target_application_id: target }] = await runner.query(
      'SELECT source_application_id, target_application_id FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, route.id]);
    const [{ application_id: hub }] = await runner.query(
      'SELECT application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', [tenantId, route.id]);
    const [invoices] = await runner.query(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Invoices', 'Invoices', $2, $3, 'operational', 'direct', 'active') RETURNING id`, [tenantId, source, target]);
    await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 1)`, [tenantId, invoices.id]);
    const [dev] = await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'dev') RETURNING id", [tenantId, source]);
    // The flow of today: one production flow, written by its command.
    const actor = { tenantId, userId: member.id, permissions: { applications: 'member' }, isAdmin: false };
    const flow = await new InterfaceInstanceCommandsService(settings).apply(
      { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract] }, actor, { manager: runner.manager });
    const [binding] = await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2', [tenantId, flow!.id]);
    return {
      tenantId, otherTenantId, intf: route.id, invoices: invoices.id, source, hub, route, prodFlow: flow!.id, binding: binding.id, devDeployment: dev.id,
      admin, member, reader, restricted, stranger,
    };
  });
}

/** The five new routes, each with a body a member is served on (past the rights: 200 or a refusal of the command). */
function newRoutes(): Array<{ method: string; path: string; body?: unknown; served: number }> {
  const missing = randomUUID();
  return [
    { method: 'POST', path: '/interfaces/changes/preview', body: command({ operation: 'delete_instance', interface_instance_id: w.prodFlow }), served: 200 },
    { method: 'POST', path: '/interfaces/changes/apply', body: command({ operation: 'delete_instance', interface_instance_id: missing }), served: 404 },
    { method: 'POST', path: `/interfaces/${w.intf}/instances`, body: { environment: 'dev' }, served: 400 },
    { method: 'PATCH', path: `/interfaces/${w.intf}/instances/${missing}`, body: { name: 'Nobody' }, served: 404 },
    { method: 'DELETE', path: `/interfaces/${w.intf}/instances/${missing}`, served: 404 },
  ];
}

/** The public reads of today: an interface, its bindings. */
async function publicReads() {
  const flow = await call('GET', `/interfaces/${w.intf}/flow`, w.reader);
  expectAnswer(flow, 200, null, 'read flow');
  assert.ok(flow.body.deliveries.length);
  for (const [person, status] of [[w.restricted, 403], [w.stranger, 404]] as const) {
    expectAnswer(await call('GET', `/interfaces/${w.intf}/flow`, person), status, null, 'restricted flow');
  }
  const editor = await call('GET', `/interfaces/${w.intf}/instance-editor`, w.reader);
  expectAnswer(editor, 200, null, 'instance diagram');
  assert.ok(editor.body.instances.some((p: any) => p.id === w.prodFlow && p.branches.length));
  assert.ok(editor.body.treatments.every((t: any) => t.connections === null));
  for (const [person, status] of [[w.restricted, 403], [w.stranger, 404]] as const) {
    expectAnswer(await call('GET', `/interfaces/${w.intf}/instance-editor`, person), status, null, 'restricted diagram');
  }
  const detail = await call('GET', `/interfaces/${w.intf}`, w.member);
  expectAnswer(detail, 200, null, 'GET /interfaces/:id');
  assert.equal(detail.body.id, w.intf);
  const list = await call('GET', `/interfaces/${w.intf}/bindings`, w.member);
  expectAnswer(list, 200, null, 'GET /interfaces/:id/bindings');
}

/** Routes of the interfaces controller beside the new ones: a copy's preview, an empty bulk delete, a read. */
async function neighbourRoutes() {
  const answers = [
    await call('POST', `/interfaces/${w.invoices}/duplicate/preview`, w.member, {}),
    await call('DELETE', '/interfaces/bulk', w.admin, { ids: [] }),
    await call('GET', `/interfaces/${w.invoices}`, w.member),
  ];
  // The copy's preview asks for a company: its refusal is the interfaces controller's own.
  assert.deepEqual(answers.map((res) => [res.status, res.body?.code ?? null]), [[400, 'INTERFACE_COMPANY_INVALID'], [200, null], [200, null]]);
}

/** The PATCH of a binding of today: its value changed, nothing else. */
async function publicPatch(notes: string) {
  const patch = await call('PATCH', `/interface-bindings/${w.binding}`, w.member, { env_notes: notes });
  expectAnswer(patch, 200, null, 'PATCH /interface-bindings/:id');
  assert.deepEqual([patch.body.id, patch.body.env_notes], [w.binding, notes]);
}

async function promoteBinding() {
  const promote = { operation: 'promote_binding', interface_binding_id: w.binding };
  const path = '/interfaces/changes/';
  const before = await counts(w.tenantId);
  for (const action of ['preview', 'apply']) {
    for (const who of [w.reader, w.restricted]) {
      expectAnswer(await call('POST', path + action, who, command(promote)), 403, null, 'a reader or a restricted contributor');
    }
    expectAnswer(await call('POST', path + action, w.stranger, command(promote)), 404, 'INTERFACE_BINDING_NOT_FOUND', 'another workspace');
    expectAnswer(await call('POST', path + action, w.member, command({ ...promote, status: 'active' })), 400, 'INTERFACE_COMMAND_INVALID', 'only a binding id');
  }
  assert.deepEqual(await counts(w.tenantId), before);
  const shared = await confirmed(w.member, { operation: 'promote_leg', interface_leg_id: w.route.extract.interface_leg_id });
  expectAnswer(shared, 200, null, 'share the extraction');
  expectAnswer(await call('POST', path + 'apply', w.member, command(promote)), 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', 'confirmation needed');
  const done = await confirmed(w.member, promote);
  expectAnswer(done, 200, null, 'share a configuration without Infrastructure access');
  assert.equal(done.body.creates[0].table, 'interface_shared_configs');
  assert.deepEqual(done.body.updates, [{ table: 'interface_bindings', id: w.binding }]);
}

async function publicWrites() {
  const { route, member, tenantId } = w;
  const intf = `/interfaces/${route.id}`;
  const post = (body: object, who = member) => call('POST', intf + '/bindings', who, body);
  const patch = (body: object) => call('PATCH', `/interface-bindings/${w.binding}`, member, body);
  for (const root of ['/app-deployments/', '/app-instances/']) {
    const url = root + w.devDeployment;
    const before = await counts(tenantId);
    expectAnswer(await call('PATCH', url, member, { environment: 'qa', name: 'Refused' }), 409,
      'deployment_environment_preview_required', root);
    assert.deepEqual(await counts(tenantId), before);
    expectAnswer(await call('PATCH', url, member, { environment: 'dev', notes: root }), 200, null, root);
  }
  const before = await counts(tenantId);
  const current = (await call('GET', intf, member)).body;
  for (const payload of [
    { target_application_id: null }, { source_application_id: null }, { source_application_id: 'invalid' },
    { middleware_application_ids: ['invalid'] }, { middleware_application_ids: null },
  ]) {
    expectAnswer(await call('PATCH', intf, member, payload), 400, 'INTERFACE_COMMAND_INVALID', 'malformed route');
  }
  assert.deepEqual((await call('GET', intf, member)).body, current);
  expectAnswer(await call('PATCH', intf, member, { integration_route_type: 'direct' }),
    409, 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED', 'one private binding');
  expectAnswer(await patch({ environment: 'qa' }), 400, 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', 'PATCH attachment');
  expectAnswer(await patch(route.qaExtract), 409, 'INTERFACE_BINDING_PREVIEW_REQUIRED', 'both endpoints changed environment');
  expectAnswer(await post(route.extract), 400, 'INTERFACE_BINDING_TAKEN', 'no free cell');
  expectAnswer(await post({ ...route.load, environment: 'qa' }), 400, 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', 'POST attachment');
  const mixed = { ...route.load, target_instance_id: route.qaLoad.target_instance_id };
  expectAnswer(await post({ ...mixed, source_instance_id: route.extract.source_instance_id }), 400, null, 'check roles before choices');
  for (const who of [member, w.restricted]) {
    const result = await post(mixed, who);
    expectAnswer(result, 409, 'INTERFACE_INSTANCE_CHOICE_REQUIRED', 'mixed endpoints');
    assert.deepEqual(result.body.interface_instances, who === member ? [{ id: w.prodFlow, environment: 'prod' }] : []);
  }
  assert.deepEqual(await counts(tenantId), before, 'none of the refusals writes an audit entry or a cell');
  expectAnswer(await patch({ environment: 'prod', env_notes: 'Kept' }), 200, null, 'same attachment');
}

/** A leg now gets its values from a shared definition. Both an empty PATCH and a write return those values. */
async function sharedResponseAndChoice() {
  const path = `/interfaces/${w.intf}`;
  const leg = w.route.extract.interface_leg_id;
  const held = await call('GET', path + '/legs', w.member);
  expectAnswer(held, 200, null, 'shared legs');
  const restricted = await call('PATCH', path + '/legs', w.restricted, { items: [] });
  expectAnswer(restricted, 200, null, 'unchanged permission to write');
  assert.deepEqual(restricted.body, { items: [], withheld: 'applications' });
  const effective = held.body.items.find((row: { id: string }) => row.id === leg);
  assert.ok(effective.trigger_type && effective.data_format && effective.integration_pattern);
  for (const items of [[], [{ id: leg }]]) {
    const patch = await call('PATCH', path + '/legs', w.member, { items });
    expectAnswer(patch, 200, null, 'leg values');
    const current = await call('GET', path + '/legs', w.member);
    expectAnswer(current, 200, null, 'effective legs after the write');
    assert.deepEqual(patch.body, current.body);
  }
  const newFlow = await confirmed(w.member, createFlow('prod', [w.route.load], 'South'));
  expectAnswer(newFlow, 200, null, 'a second flow on the other leg');
  const before = await counts(w.tenantId);
  for (const who of [w.member, w.restricted]) {
    const result = await call('POST', path + '/bindings', who, w.route.load);
    expectAnswer(result, 409, 'INTERFACE_INSTANCE_CHOICE_REQUIRED', 'the one free cell requires a choice');
    assert.deepEqual(result.body.interface_instances, who === w.member ? [{ id: w.prodFlow, environment: 'prod' }] : []);
  }
  assert.deepEqual(await counts(w.tenantId), before);
}

async function publicRoutes() {
  await publicReads();
  await neighbourRoutes();
  await publicPatch('Updated notes');
  const res = await call('GET', '/config/public', null);
  expectAnswer(res, 200, null, 'GET /config/public without a token');
  assert.ok(res.body.features);
}

async function families() {
  const { route } = w;
  // Instance: a homogeneous QA flow, by preview then apply with its fingerprint; one history reference.
  const qa = command(createFlow('qa', [route.qaExtract], 'QA'));
  const preview = await call('POST', '/interfaces/changes/preview', w.member, qa);
  expectAnswer(preview, 200, null, 'instance preview');
  assert.equal(preview.body.requires_confirmation, false);
  const history = await auditIds(w.tenantId);
  const created = await call('POST', '/interfaces/changes/apply', w.member, { ...qa, fingerprint: preview.body.fingerprint });
  expectAnswer(created, 200, null, 'instance apply');
  assert.deepEqual([created.body.environment, created.body.name, created.body.interface_id], ['qa', 'QA', w.intf]);
  const refs = await read(w.tenantId, 'SELECT id, source_ref FROM audit_log WHERE tenant_id = $1', [w.tenantId]);
  const written = refs.filter((row: { id: string }) => !history.has(row.id));
  assert.ok(written.length >= 2, 'the flow and its binding have their entries');
  assert.equal(new Set(written.map((row: { source_ref: string }) => row.source_ref)).size, 1, 'one history reference per apply');
  assert.ok(written[0].source_ref);

  // A confirmation due, then a stale fingerprint: 409 with the preview, nothing written.
  const outside = command(createFlow('test', [route.extract]));
  const due = await call('POST', '/interfaces/changes/preview', w.member, outside);
  assert.equal(due.body.requires_confirmation, true, due.text);
  const before = await counts(w.tenantId);
  const unconfirmed = await call('POST', '/interfaces/changes/apply', w.member, outside);
  expectAnswer(unconfirmed, 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', 'apply without fingerprint');
  assert.equal(unconfirmed.body.preview.fingerprint, due.body.fingerprint);
  const stale = await call('POST', '/interfaces/changes/apply', w.member, { ...outside, fingerprint: 'stale' });
  expectAnswer(stale, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'apply with a stale fingerprint');
  assert.equal(stale.body.preview.fingerprint, due.body.fingerprint);
  // A blocker: 400 with its code and every blocker.
  const blocked = await call('POST', '/interfaces/changes/apply', w.member, command(createFlow('dev', [route.qaExtract, route.qaExtract])));
  expectAnswer(blocked, 400, 'INTERFACE_PATH_DUPLICATE_CELL', 'a blocker');
  assert.equal(blocked.body.blockers?.[0]?.code, 'INTERFACE_PATH_DUPLICATE_CELL', blocked.text);
  assert.deepEqual(await counts(w.tenantId), before, 'a refused apply writes nothing');

  // Sharing: a shared leg.
  const leg = command({ operation: 'create_shared_leg', name: 'Orders extract', leg_type: 'extract', business_application_id: w.source,
    middleware_application_id: w.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' });
  expectAnswer(await call('POST', '/interfaces/changes/preview', w.member, command({
    ...leg.command, business_application_id: w.hub, middleware_application_id: w.source,
  })), 400, 'INTERFACE_MIDDLEWARE_ETL_REQUIRED', 'a half-interface needs an ETL application');
  const legPreview = await call('POST', '/interfaces/changes/preview', w.member, leg);
  expectAnswer(legPreview, 200, null, 'sharing preview');
  const legApply = await call('POST', '/interfaces/changes/apply', w.member, { ...leg, fingerprint: legPreview.body.fingerprint });
  expectAnswer(legApply, 200, null, 'sharing apply');
  assert.equal(legApply.body.creates[0].table, 'interface_shared_legs');

  // Route: the direct Invoices through the hub (the envelope names the operation; the service gets the command without it).
  const via = command({ operation: 'change_interface_route', interface_id: w.invoices, integration_route_type: 'via_middleware', middleware_application_ids: [w.hub] });
  const invalid = { integration_route_type: 'via_middleware', middleware_application_ids: [w.hub, w.source] };
  expectAnswer(await call('PATCH', '/interfaces/' + w.invoices, w.member, invalid),
    400, 'INTERFACE_MIDDLEWARE_ETL_REQUIRED', 'every newly assigned middleware needs ETL');
  expectAnswer(await call('POST', '/interfaces/changes/preview', w.member, command({ ...via.command, ...invalid })),
    400, 'INTERFACE_MIDDLEWARE_ETL_REQUIRED', 'the preview checks ETL too');
  const routePreview = await call('POST', '/interfaces/changes/preview', w.member, via);
  expectAnswer(routePreview, 200, null, 'route preview');
  assert.equal(routePreview.body.route_changed, true);
  const routeApply = await call('POST', '/interfaces/changes/apply', w.member, { ...via, fingerprint: routePreview.body.fingerprint });
  expectAnswer(routeApply, 200, null, 'route apply');
  assert.deepEqual(routeApply.body.creates.map((item: { leg_type: string }) => item.leg_type).sort(), ['extract', 'load', 'transform']);

  // Deployment: an unused Dev deployment moves to Test.
  const move = command({ operation: 'change_deployment_environment', app_instance_id: w.devDeployment, environment: 'test' });
  const movePreview = await call('POST', '/interfaces/changes/preview', w.member, move);
  expectAnswer(movePreview, 200, null, 'deployment preview');
  const moved = await call('POST', '/interfaces/changes/apply', w.member, { ...move, fingerprint: movePreview.body.fingerprint });
  expectAnswer(moved, 200, null, 'deployment apply');
  assert.deepEqual([moved.body.id, moved.body.environment], [w.devDeployment, 'test']);
}

async function malformed() {
  const before = await counts(w.tenantId);
  const cases: Array<[unknown, string]> = [
    [command({ operation: 'rename_everything' }), 'operation'],
    [command({ operation: 'update_binding', interface_binding_id: w.binding, source_binding_id: randomUUID() }), 'source_binding_id'],
    [command({ operation: 'update_binding', interface_binding_id: w.binding, treatments: true }), 'treatments'],
    [command({ operation: 'update_shared_config', shared_config_id: randomUUID(), job_runner_asset_id: randomUUID() }), 'job_runner_asset_id'],
    [command({ operation: 'update_shared_config', shared_config_id: randomUUID(), job_runner_label: 'Worker' }), 'job_runner_label'],
    [{ ...command({ operation: 'detach_binding', interface_binding_id: w.binding }), treatments: true }, 'treatments'],
    [command({ operation: 'constructor' }), 'operation'],
    [command({ operation: '__proto__' }), 'operation'],
    [command({ operation: 'toString' }), 'operation'],
    [{ command: [{ operation: 'delete_instance', interface_instance_id: w.prodFlow }] }, 'command'],
    [command({ interface_id: w.intf }), 'operation'],
    [{ command: 'create_instance' }, 'command'],
    [{}, 'command'],
    [{ ...command({ operation: 'delete_instance', interface_instance_id: w.prodFlow }), extra: true }, 'extra'],
    [{ ...command({ operation: 'delete_instance', interface_instance_id: w.prodFlow }), fingerprint: 12 }, 'fingerprint'],
    [command({ operation: 'delete_instance', interface_instance_id: 'flow' }), 'interface_instance_id'],
    [command({ operation: 'change_interface_route', interface_id: w.intf, colour: 'red' }), 'colour'],
  ];
  for (const path of ['/interfaces/changes/preview', '/interfaces/changes/apply']) {
    for (const [body, field] of cases) {
      const res = await call('POST', path, w.member, body);
      expectAnswer(res, 400, 'INTERFACE_COMMAND_INVALID', `${path} ${JSON.stringify(body)}`);
      assert.equal(res.body.params?.field, field, res.text);
    }
  }
  assert.deepEqual(await counts(w.tenantId), before, 'nothing written');
}

/** Bodies of every size and shape: a long list checked in linear time, an environment read first, a body that is not an object. */
async function bodies() {
  const before = await counts(w.tenantId);
  const edits = Array.from({ length: 50_000 }, () => ({ interface_binding_id: randomUUID() }));
  const started = Date.now();
  const long = await call('POST', '/interfaces/changes/apply', w.member, command({ operation: 'update_bindings', interface_instance_id: w.prodFlow, bindings: edits }));
  expectAnswer(long, 404, 'INTERFACE_BINDING_NOT_FOUND', 'update_bindings with 50,000 bindings');
  assert.ok(Date.now() - started < 2000, `50,000 bindings took ${Date.now() - started} ms`);
  const twice = await call('POST', '/interfaces/changes/apply', w.member,
    command({ operation: 'update_bindings', interface_instance_id: w.prodFlow, bindings: [edits[0], edits[1], edits[0]] }));
  expectAnswer(twice, 400, 'INTERFACE_COMMAND_INVALID', 'a binding named twice');
  assert.equal(twice.body.params.field, 'bindings.2.interface_binding_id');

  // PATCH of a flow: the environment is checked first, as the commands read it.
  const flow = `/interfaces/${w.intf}/instances/${w.prodFlow}`;
  for (const body of [{ environment: 'PROD', name: 'Renamed' }, { environment: null, name: 'Renamed' }, { environment: 'Prod' }]) {
    const res = await call('PATCH', flow, w.member, body);
    expectAnswer(res, 400, 'INTERFACE_COMMAND_INVALID', `PATCH ${JSON.stringify(body)}`);
    assert.equal(res.body.params.field, 'environment', res.text);
  }
  // A body that is not an object, on the flow routes.
  for (const [method, path, body, type] of [
    ['POST', `/interfaces/${w.intf}/instances`, [], undefined],
    ['PATCH', flow, [{ name: 'Renamed' }], undefined],
    ['PATCH', flow, 'name=Renamed', 'text/plain'],
  ] as Array<[string, string, unknown, string | undefined]>) {
    const res = await call(method, path, w.member, body, type);
    expectAnswer(res, 400, 'INTERFACE_COMMAND_INVALID', `${method} ${path} with ${JSON.stringify(body)}`);
    assert.equal(res.body.params.field, 'command', res.text);
  }
  const fingerprints = await call('DELETE', `${flow}?fingerprint=a&fingerprint=b`, w.member);
  expectAnswer(fingerprints, 400, 'INTERFACE_COMMAND_INVALID', 'DELETE with two fingerprints');
  assert.equal(fingerprints.body.params.field, 'fingerprint');
  assert.deepEqual(await counts(w.tenantId), before, 'nothing written');
}

/** A shared configuration and a shared leg are deleted by an Applications administrator only. */
async function sharedDeletes() {
  const leg = await confirmed(w.member, { operation: 'create_shared_leg', name: 'Spare extract', leg_type: 'extract', business_application_id: w.source,
    middleware_application_id: w.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' });
  expectAnswer(leg, 200, null, 'create_shared_leg');
  const legId = leg.body.creates.find((item: { table: string }) => item.table === 'interface_shared_legs').id;
  const config = await confirmed(w.member, { operation: 'create_shared_config', shared_leg_id: legId,
    source_instance_id: w.route.qaExtract.source_instance_id, target_instance_id: w.route.qaExtract.target_instance_id });
  expectAnswer(config, 200, null, 'create_shared_config');
  const configId = config.body.creates.find((item: { table: string }) => item.table === 'interface_shared_configs').id;
  for (const [deletion, table, id] of [
    [{ operation: 'delete_shared_config', shared_config_id: configId }, 'interface_shared_configs', configId],
    [{ operation: 'delete_shared_leg', shared_leg_id: legId }, 'interface_shared_legs', legId],
  ] as Array<[Record<string, unknown>, string, string]>) {
    const before = await counts(w.tenantId);
    for (const path of ['/interfaces/changes/preview', '/interfaces/changes/apply']) {
      expectAnswer(await call('POST', path, w.member, command(deletion)), 403, 'MODULE_RIGHT_REQUIRED', `${deletion.operation} by a member`);
    }
    assert.deepEqual(await counts(w.tenantId), before, 'nothing written');
    expectAnswer(await confirmed(w.admin, deletion), 200, null, `${deletion.operation} by an administrator`);
    assert.deepEqual(await read(w.tenantId, `SELECT id FROM ${table} WHERE tenant_id = $1 AND id = $2`, [w.tenantId, id]), []);
  }
}

async function rights() {
  const before = await counts(w.tenantId);
  for (const route of newRoutes()) {
    const what = `${route.method} ${route.path}`;
    expectAnswer(await call(route.method, route.path, w.reader, route.body), 403, 'MODULE_RIGHT_REQUIRED', `${what}: an Applications reader`);
    expectAnswer(await call(route.method, route.path, w.restricted, route.body), 403, 'MODULE_RIGHT_REQUIRED', `${what}: a restricted Business Contributor`);
    expectAnswer(await call(route.method, route.path, w.member, route.body), route.served, null, `${what}: a member`);
  }
  assert.deepEqual(await counts(w.tenantId), before, 'nothing written');
}

async function otherWorkspace() {
  const [mine, theirs] = [await counts(w.tenantId), await counts(w.otherTenantId)];
  const flow = { operation: 'update_instance', interface_instance_id: w.prodFlow, name: 'Taken' };
  for (const path of ['/interfaces/changes/preview', '/interfaces/changes/apply']) {
    expectAnswer(await call('POST', path, w.stranger, command(flow)), 404, 'INTERFACE_INSTANCE_NOT_FOUND', `${path} from another workspace`);
  }
  expectAnswer(await call('POST', `/interfaces/${w.intf}/instances`, w.stranger, { environment: 'dev', bindings: [w.route.qaExtract] }),
    404, 'INTERFACE_NOT_FOUND', 'POST instances from another workspace');
  expectAnswer(await call('PATCH', `/interfaces/${w.intf}/instances/${w.prodFlow}`, w.stranger, { name: 'Taken' }), 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'PATCH');
  expectAnswer(await call('DELETE', `/interfaces/${w.intf}/instances/${w.prodFlow}`, w.stranger), 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'DELETE');
  assert.deepEqual([await counts(w.tenantId), await counts(w.otherTenantId)], [mine, theirs], 'nothing written in either workspace');
}

async function instanceRoutes() {
  const flows = `/interfaces/${w.intf}/instances`;
  // Creation: the confirmation due, then the same body with the preview's fingerprint.
  const body = { environment: 'dev', name: 'Dev', bindings: [w.route.qaExtract] };
  const due = await call('POST', flows, w.member, body);
  expectAnswer(due, 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', 'POST instances without fingerprint');
  const created = await call('POST', flows, w.member, { ...body, fingerprint: due.body.preview.fingerprint });
  expectAnswer(created, 201, null, 'POST instances');
  const id = created.body.id;
  for (const field of ['produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id', 'job_runner_withheld']) {
    assert.equal(field in created.body.usages[0], false, field);
  }
  assert.deepEqual([created.body.environment, created.body.name, created.body.interface_id], ['dev', 'Dev', w.intf]);
  expectAnswer(await call('POST', flows, w.member, { ...body, interface_id: w.invoices }), 400, 'INTERFACE_COMMAND_INVALID', 'interface_id in the body');

  // Modification, then the reclassification it composes when the environment changes.
  const renamed = await call('PATCH', `${flows}/${id}`, w.member, { name: 'Dev flow', environment: 'dev' });
  expectAnswer(renamed, 200, null, 'PATCH name');
  assert.deepEqual([renamed.body.name, renamed.body.environment], ['Dev flow', 'dev']);
  const both = await call('PATCH', `${flows}/${id}`, w.member, { name: 'Test flow', environment: 'test' });
  expectAnswer(both, 400, 'INTERFACE_COMMAND_INVALID', 'reclassification with another change');
  assert.equal(both.body.params.field, 'name');
  const preview = await call('POST', '/interfaces/changes/preview', w.member, command({ operation: 'reclassify_instance', interface_instance_id: id, environment: 'test' }));
  const reclassified = await call('PATCH', `${flows}/${id}`, w.member, { environment: 'test', fingerprint: preview.body.fingerprint });
  expectAnswer(reclassified, 200, null, 'PATCH environment');
  assert.deepEqual([reclassified.body.name, reclassified.body.environment], ['Dev flow', 'test']);

  // The INT of the path must be the instance's.
  const before = await counts(w.tenantId);
  expectAnswer(await call('PATCH', `/interfaces/${w.invoices}/instances/${id}`, w.member, { name: 'Elsewhere' }), 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'PATCH under another INT');
  expectAnswer(await call('DELETE', `/interfaces/${w.invoices}/instances/${id}`, w.member), 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'DELETE under another INT');
  expectAnswer(await call('DELETE', `/interfaces/not-an-id/instances/${id}`, w.member), 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'DELETE under a malformed INT');
  assert.deepEqual(await counts(w.tenantId), before, 'nothing written');

  // Removal, with the fingerprint in the query.
  const removal = await call('POST', '/interfaces/changes/preview', w.member, command({ operation: 'delete_instance', interface_instance_id: id }));
  const removed = await call('DELETE', `${flows}/${id}?fingerprint=${encodeURIComponent(removal.body.fingerprint)}`, w.member);
  expectAnswer(removed, 200, null, 'DELETE instance');
  assert.equal(removed.text, '');
  assert.deepEqual(await read(w.tenantId, 'SELECT id FROM interface_instances WHERE tenant_id = $1 AND id = $2', [w.tenantId, id]), []);
}

/** A series over HTTP: preview, apply with its fingerprint and key, a replay, a key reused, the key elsewhere. */
/** Where a job may run, and where it runs, over HTTP: `job-runners` is a route of its own, never an interface's id. */
async function jobRunners() {
  const [server] = await read(w.tenantId, `INSERT INTO assets (tenant_id, name, asset_reference, kind, environment)
    VALUES ($1, 'Night_batch', 'AST-9', 'vm', 'prod') RETURNING id`, [w.tenantId]);
  await read(w.otherTenantId, `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'Night_theirs', 'vm', 'prod')`, [w.otherTenantId]);
  const path = '/interfaces/job-runners';
  const served = await call('GET', `${path}?q=night_&environment=prod`, w.admin);
  expectAnswer(served, 200, null, 'servers offered');
  assert.deepEqual(served.body, { deployments: [], servers: [{ id: server.id, name: 'Night_batch', asset_reference: 'AST-9', environment: 'prod' }] });
  const withheld = await call('GET', path, w.reader);
  expectAnswer(withheld, 200, null, 'without infrastructure');
  assert.deepEqual([withheld.body.servers, withheld.body.withheld], [[], 'infrastructure']);
  assert.ok(withheld.body.deployments.length);
  expectAnswer(await call('GET', path, w.restricted), 403, null, 'a restricted Business Contributor');
  expectAnswer(await call('GET', `${path}?environment=moon`, w.admin), 400, 'INTERFACE_QUERY_INVALID', 'an unknown environment');

  const update = (job_runner_asset_id: string | null) => ({ operation: 'edit_instance', sources: [],
    change: { operation: 'update_binding', interface_binding_id: w.binding, job_runner_asset_id } });
  expectAnswer(await call('POST', '/interfaces/changes/preview', w.member, command(update(server.id))), 403, 'MODULE_RIGHT_REQUIRED', 'a server without infrastructure');
  expectAnswer(await confirmed(w.admin, update(server.id)), 200, null, 'a server');
  const usage = async (person: Person) => {
    const detail = await call('GET', `/interfaces/${w.intf}?include=instances`, person);
    return detail.body.instances.flatMap((instance: any) => instance.usages).find((one: any) => one.id === w.binding);
  };
  assert.equal((await usage(w.admin)).job_runner_asset_id, server.id);
  const hidden = await usage(w.reader);
  assert.deepEqual(['job_runner_asset_id' in hidden, hidden.job_runner_withheld], [false, true]);
  expectAnswer(await confirmed(w.admin, update(null)), 200, null, 'the server cleared');
}

async function series() {
  const [target] = await read(w.tenantId, "INSERT INTO applications (tenant_id, name) VALUES ($1, 'Series target') RETURNING id", [w.tenantId]);
  // A new interface takes the model's category and its step's values (a private copy): the catalog must offer them.
  await read(w.tenantId, "UPDATE interfaces SET data_category = 'master_data' WHERE tenant_id = $1 AND id = $2", [w.tenantId, w.intf]);
  await read(w.tenantId, "UPDATE interface_legs SET trigger_type = 'scheduled', integration_pattern = 'etl_batch' WHERE tenant_id = $1 AND interface_id = $2", [w.tenantId, w.intf]);
  const body = { operation: 'create_interface_series', interface_id: w.intf, side: 'targets',
    rows: [{ source_application_id: w.source, target_application_id: target.id, name: 'Orders to the series target' }] };
  const preview = await call('POST', '/interfaces/changes/preview', w.member, command(body));
  expectAnswer(preview, 200, null, 'series preview');
  assert.deepEqual([preview.body.blockers, preview.body.rows[0].interface.created], [[], true]);
  const key = randomUUID();
  const history = await auditIds(w.tenantId);
  const sent = { ...command(body), fingerprint: preview.body.fingerprint, idempotency_key: key };
  const created = await call('POST', '/interfaces/changes/apply', w.member, sent);
  expectAnswer(created, 200, null, 'series apply');
  assert.match(created.body.rows[0].interface.interface_reference, /^INT-\d+$/);
  const refs = await read(w.tenantId, 'SELECT id, table_name, source_ref FROM audit_log WHERE tenant_id = $1', [w.tenantId]);
  const written = refs.filter((row: { id: string }) => !history.has(row.id));
  assert.ok(written.some((row: { table_name: string }) => row.table_name === 'interface_series'), 'the series entry');
  assert.equal(new Set(written.map((row: { source_ref: string }) => row.source_ref)).size, 1, 'one history reference for the series');
  const after = await counts(w.tenantId);
  const replay = await call('POST', '/interfaces/changes/apply', w.member, sent);
  expectAnswer(replay, 200, null, 'series replay');
  assert.deepEqual(replay.body, created.body, 'the first answer');
  assert.deepEqual(await counts(w.tenantId), after, 'a replay writes nothing');
  const reused = { ...sent, command: { ...body, rows: [{ ...body.rows[0], name: 'Another name' }] } };
  expectAnswer(await call('POST', '/interfaces/changes/apply', w.member, reused), 409, 'INTERFACE_SERIES_KEY_REUSED', 'a key reused');
  const { idempotency_key: _key, ...keyless } = sent;
  const missing = await call('POST', '/interfaces/changes/apply', w.member, keyless);
  expectAnswer(missing, 400, 'INTERFACE_COMMAND_INVALID', 'a series without its key');
  assert.equal(missing.body.params.field, 'idempotency_key');
  const elsewhere = await call('POST', '/interfaces/changes/apply', w.member,
    { ...command({ operation: 'delete_instance', interface_instance_id: w.prodFlow }), idempotency_key: key });
  expectAnswer(elsewhere, 400, 'INTERFACE_COMMAND_INVALID', 'a key on another operation');
  assert.equal(elsewhere.body.params.field, 'idempotency_key');
  assert.deepEqual(await counts(w.tenantId), after, 'the refusals write nothing');
}

async function mappingRoutes() {
  const sets = await call('GET', `/interfaces/${w.intf}/mapping-sets`, w.member);
  assert.equal(sets.status, 200);
  const path = `/interfaces/mapping-sets/${sets.body.items[0].id}/rules`;
  const body = { title: 'Currency', source_bindings: [{ path: 'header.devise', leg_id: 'vendor' }],
    target_bindings: [{ path: 'items[].currency' }] };
  for (const who of [w.reader, w.restricted]) assert.equal((await call('POST', path, who, body)).status, 403);
  assert.equal((await call('GET', path, w.restricted)).status, 403);
  assert.equal((await call('GET', path, w.stranger)).status, 404);
  assert.equal((await call('POST', path, w.member, { ...body, field_legs: { source: [w.route.extract.interface_leg_id] } })).status, 400);
  const created = await call('POST', path, w.member, body);
  assert.equal(created.status, 201);
  const item = '/interfaces/mapping-rules/' + created.body.id;
  const search = await call('GET', path + '?q=devise&limit=1&page=2', w.reader);
  assert.equal(search.status, 200);
  assert.deepEqual([search.body.total, search.body.rule_count, search.body.items.length], [1, 1, 0]);
  assert.equal((await call('GET', path + '?limit=0', w.reader)).status, 400);
  const rule = await call('GET', item, w.reader);
  assert.equal(rule.body.origin, 'suggested');
  assert.deepEqual(rule.body.source_bindings, body.source_bindings);
  assert.equal((await call('PATCH', item, w.member, { remarks: 'Keep extension' })).status, 200);
  assert.equal((await call('DELETE', item, w.member)).status, 200);
}

async function run() {
  await dataSource.initialize();
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-changes'), await createRaceTenant('interface-changes-other')];
  try {
    w = await setup(tenants[0], tenants[1]);
    app = await NestFactory.create(InterfaceChangesProbeModule, { logger: false, bodyParser: false });
    // The body parsers of main.ts (a JSON body up to 20 MB).
    app.use(...createBodyParsers());
    // The tenant middleware's job, from a header: the token must name the same tenant.
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'interface-changes-probe', name: 'Interface changes probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    const scenarios: Array<[string, () => Promise<void>]> = [
      ['mapping reads, permissions and legacy writes', mappingRoutes],
      ['existing routes beside the change commands', publicRoutes],
      ['field writes, collisions and mixed endpoints', publicWrites],
      ['one operation of each family, the refusals passed through', families],
      ['an unknown operation and malformed commands', malformed],
      ['long, misread and non-object bodies', bodies],
      ['the rights of each profile', rights],
      ['shared deletions by an administrator only', sharedDeletes],
      ['another workspace finds nothing', otherWorkspace],
      ['the instance routes', instanceRoutes],
      ['where a job may run', jobRunners],
      ['a series, replayed by its key', series],
      ['share a private binding, rights and confirmation', promoteBinding],
      ['shared leg response and free cells', sharedResponseAndChoice],
    ];
    for (const [name, scenario] of scenarios) {
      await scenario();
      console.log(`ok - ${name}`);
    }
  } finally {
    if (app) await app.close();
    for (const tenantId of tenants) await dropRaceTenant(tenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
