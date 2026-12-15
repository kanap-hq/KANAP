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
import type { QueryRunner } from 'typeorm';
import { DataSource } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import dataSource from '../../data-source';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { Application } from '../../applications/application.entity';
import { ApplicationsController } from '../../applications/applications.controller';
import { ApplicationsDeleteService } from '../../applications/applications-delete.service';
import { ApplicationsCsvService } from '../../applications/applications-csv.service';
import { ApplicationsRelationsService, ApplicationsService } from '../../applications/services';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { Asset } from '../../assets/asset.entity';
import { seedPerson, type Person } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { buildAccessTokenPayload } from '../../auth/auth.service';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { createBodyParsers } from '../../common/body-parsers';
import { ListContextsService } from '../../common/list-context/list-contexts.service';
import { useRequestPipeline } from '../../common/request-pipeline';
import { StorageService } from '../../common/storage/storage.service';
import { Features } from '../../config/features';
import { ConnectionsController } from '../../connections/connections.controller';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsService } from '../../connections/services';
import { ConnectionsCrudService } from '../../connections/services/connections-crud.service';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { InterfaceChangesController } from '../../interface-changes/interface-changes.controller';
import { InterfaceChangesService } from '../../interface-changes/interface-changes.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsController } from '../../interface-bindings/interface-bindings.controller';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { IntegratedDocumentsService } from '../../knowledge/integrated-documents.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { Location } from '../../locations/location.entity';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { TasksUnifiedService } from '../../tasks/tasks-unified.service';
import { Tenant } from '../../tenants/tenant.entity';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { InterfacesListService } from '../services/interfaces-list.service';
import { seedRoute, services } from './interface-instance.fixtures';
import { seedConnection, seedConnectionLink } from './interface-seed-helpers';

// The eight reads IF07a wires to the usage projection, over HTTP with the real guards and pipeline:
// `/interfaces` and `/ids`, `/connections`, `/ids`, `/map`, `/:id`, `/:id/interface-link-options`, and
// `/applications/:id/map-summary`. Closed, or open without `view`: today's answer, byte for byte, whatever
// the new parameters. Open with `view=usages`: the usage projection on the shapes the commands write
// (two instances of one attachment, a shared leg, an instance restricted to a company), the same
// selection on the list and its ids, each profile's rights, another workspace, and a number of queries
// that does not grow with the interfaces.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-wired-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;
const connectionRepos = [m.getRepository(Connection), m.getRepository(ConnectionServer), m.getRepository(ConnectionProtocol),
  m.getRepository(ConnectionLeg), m.getRepository(Asset)] as const;
const deployments = new AppInstancesService(m.getRepository(AppInstance), m.getRepository(Application),
  m.getRepository(InterfaceBinding), m.getRepository(AppAssetAssignment), audit, settings);
const none = {} as any;

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfacesController, InterfaceBindingsController, InterfaceChangesController, ConnectionsController, ApplicationsController],
  providers: [
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, none) },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    {
      provide: ConnectionsService,
      useValue: new ConnectionsService(new ConnectionsListService(...connectionRepos, settings),
        new ConnectionsCrudService(...connectionRepos, settings, none), none, none),
    },
    {
      provide: ApplicationsService,
      useValue: new ApplicationsService(new ApplicationsListService(m.getRepository(Application)), none, none, none, none, none, none),
    },
    {
      provide: InterfaceChangesService,
      useValue: new InterfaceChangesService(new InterfaceInstanceCommandsService(settings), new InterfaceSharingCommandsService(settings),
        new InterfaceRouteChangeService(settings), deployments, none),
    },
    { provide: ApplicationsDeleteService, useValue: none },
    { provide: ApplicationsCsvService, useValue: none },
    { provide: ApplicationsRelationsService, useValue: none },
    { provide: TasksUnifiedService, useValue: none },
    { provide: StorageService, useValue: none },
    { provide: IntegratedDocumentsService, useValue: none },
    { provide: KnowledgeService, useValue: none },
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    { provide: PermissionsService, useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)) },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class WiredReadsProbeModule {}

type Answer = { status: number; body: any; text: string };
type Route = Awaited<ReturnType<typeof seedRoute>>;
type World = {
  tenantId: string; route: Route; second: Route; empty: Route; source: string; hub: string; secondSource: string;
  hubProd: string; hubQa: string; serverProd: string; serverQa: string; company: string; otherCompany: string;
  prodFlow: string; binding: string; connection: string; volume: string;
  member: Person; reader: Person; network: Person; restricted: Person; stranger: Person;
};

let base = '';
let w: World;
let queries = 0;

async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('a request left a connection out of the pool');
}

async function call(method: string, path: string, person: Person, body?: unknown): Promise<Answer> {
  const headers: Record<string, string> = { 'x-probe-tenant': person.tenant_id, 'content-type': 'application/json',
    authorization: `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}` };
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  await waitForIdlePool();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  return { status: res.status, body: parsed, text };
}
const answer = async (path: string, person: Person = w.member, status = 200) => {
  const res = await call('GET', path, person);
  assert.equal(res.status, status, `GET ${path}: ${res.text}`);
  return res;
};
const get = async (path: string, person: Person = w.member, status = 200) => (await answer(path, person, status)).body;
const refused = async (path: string, person: Person, status: number, code: string | null, field?: string) => {
  const body = await get(path, person, status);
  if (code) assert.equal(body.code, code, `GET ${path}`);
  if (field) assert.equal(body.params?.field, field, `GET ${path}`);
};

async function withTargetModel<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  const before = Features.INTERFACE_TARGET_MODEL;
  Features.INTERFACE_TARGET_MODEL = enabled;
  try { return await run(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
}

async function confirmed(body: Record<string, unknown>): Promise<any> {
  const preview = await call('POST', '/interfaces/changes/preview', w.member, { command: body });
  assert.equal(preview.status, 200, preview.text);
  const applied = await call('POST', '/interfaces/changes/apply', w.member, { command: body, fingerprint: preview.body.fingerprint });
  assert.equal(applied.status, 200, applied.text);
  return applied.body;
}

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

async function setup(tenantId: string, otherTenantId: string, volume: string): Promise<World> {
  const stranger = await seed(otherTenantId, (runner) => seedPerson(runner, otherTenantId, { first: 'Sam', last: 'Elsewhere' }, { applications: 'admin', infrastructure: 'admin' }));
  return seed(tenantId, async (runner) => {
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'member', infrastructure: 'reader' });
    const reader = await seedPerson(runner, tenantId, { first: 'Rex', last: 'Reader' }, { applications: 'reader' });
    const network = await seedPerson(runner, tenantId, { first: 'Nia', last: 'Network' }, { infrastructure: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
      { exactRoleName: 'Business Contributor' });
    const route = await seedRoute(runner, tenantId);
    const second = await seedRoute(runner, tenantId);
    // An interface without any instance: the list keeps it without an instance filter.
    const empty = await seedRoute(runner, tenantId);
    await runner.query("UPDATE interfaces SET lifecycle = 'active' WHERE tenant_id = $1", [tenantId]);
    const endsOf = async (id: string) => one(runner, `SELECT i.source_application_id AS source, i.target_application_id AS target, m.application_id AS hub
      FROM interfaces i JOIN interface_middleware_applications m ON m.tenant_id = i.tenant_id AND m.interface_id = i.id
      WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, id]);
    const [first, other] = [await endsOf(route.id), await endsOf(second.id)];
    // Two companies both applications of the second route hold: an instance restricted to one serves it alone.
    const companyOf = async (name: string) => {
      const { id } = await one(runner, "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id::text AS id", [tenantId, name]);
      for (const app of [other.source, other.target]) {
        await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, app, id]);
      }
      return id as string;
    };
    const company = await companyOf('Armor SA');
    const otherCompany = await companyOf('Bretagne SAS');
    // The hub's two deployments of the first route each run on a server of their environment.
    const hubProd = route.extract.target_instance_id;
    const hubQa = (await one(runner, "SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = $2 AND environment = 'qa'", [tenantId, first.hub])).id;
    const server = async (name: string, environment: string, deployment: string) => {
      const { id } = await one(runner, `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, is_cluster)
        VALUES ($1, $2, 'physical_server', 'on_premise', $3, 'active', false) RETURNING id`, [tenantId, name, environment]);
      await runner.query("INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')", [tenantId, deployment, id]);
      return id as string;
    };
    const serverProd = await server('hub-prod-01', 'prod', hubProd);
    const serverQa = await server('hub-qa-01', 'qa', hubQa);
    // Today's flow: one production instance, written by its command, linked to a production connection.
    const actor = { tenantId, userId: member.id, permissions: { applications: 'member' }, isAdmin: false };
    const flow = await new InterfaceInstanceCommandsService(settings).apply(
      { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract, route.load] }, actor, { manager: runner.manager });
    const binding = (await one(runner, `SELECT b.id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = $2
      AND b.interface_leg_id = $3`, [tenantId, flow!.id, route.extract.interface_leg_id])).id;
    const connection = await seedConnection(runner, tenantId, 'Orders link');
    await runner.query('UPDATE connections SET source_asset_id = $3, destination_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [tenantId, connection, serverProd]);
    await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: binding });
    return { tenantId, route, second, empty, source: first.source, hub: first.hub, secondSource: other.source, hubProd, hubQa, serverProd, serverQa,
      company, otherCompany, prodFlow: flow!.id, binding, connection, volume, member, reader, network, restricted, stranger };
  });
}

/** Each wired read, bare and with the new parameters; `?` or `&` joins them. */
function wiredReads(): Array<[string, string]> {
  const extra = `view=usages&used_environment=prod&exclude_environment=prod&companies=${w.company}&app_instance_id=${w.hubProd}&cross_environment=true`;
  return [
    '/interfaces', '/interfaces/ids', '/connections', '/connections/ids', '/connections/map', `/connections/${w.connection}`,
    `/connections/${w.connection}/interface-link-options`, `/applications/${w.hub}/map-summary`,
  ].map((path) => [path, extra]);
}

/** Closed: today's answer whatever the parameters; open without `view`, the same bytes. */
async function sameAsToday() {
  for (const [path, extra] of wiredReads()) {
    const today = (await answer(path)).text;
    assert.equal((await answer(`${path}?${extra}`)).text, today, `${path} closed, with the new parameters`);
    assert.equal((await answer(`${path}?view=anything&app_instance_id=hub`)).text, today, `${path} closed, another view`);
    const open = await withTargetModel(true, async () => [(await answer(path)).text, (await answer(`${path}?${extra.replace('view=usages&', '')}`)).text]);
    assert.deepEqual(open, [today, today], `${path} open without view`);
  }
}

async function closed() {
  assert.equal(Features.INTERFACE_TARGET_MODEL, false, 'off by default');
  await sameAsToday();
}

async function malformed() {
  for (const [path] of wiredReads()) {
    await refused(`${path}?view=rows`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'view');
    await refused(`${path}?view=usages&view=usages`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'view');
  }
  for (const path of ['/interfaces', '/interfaces/ids']) {
    await refused(`${path}?view=usages&environment=staging`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'environment');
    await refused(`${path}?view=usages&companies=acme`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'companies');
    await refused(`${path}?view=usages&environment=qa&exclude_environment=qa`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'exclude_environment');
  }
  const summary = `/applications/${w.hub}/map-summary`;
  await refused(`${summary}?view=usages&app_instance_id=hub`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'app_instance_id');
  await refused(`${summary}?view=usages&app_instance_id=${w.hubProd},x`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'app_instance_id');
  // Without the view, the bound is ignored as before.
  assert.equal((await answer(`${summary}?app_instance_id=hub`)).text, (await answer(summary)).text);
}

/** The ids of `/interfaces` (one page holding them all) and of `/interfaces/ids`, for one selection. */
async function bothLists(selection: string, person: Person = w.member) {
  const list = await get(`/interfaces?view=usages&limit=100&${selection}`, person);
  const ids = await get(`/interfaces/ids?view=usages&${selection}`, person);
  assert.deepEqual(ids.ids, list.items.map((row: any) => row.id), `same rows for ${selection}`);
  assert.equal(ids.total, list.total, `same total for ${selection}`);
  return list.items;
}

/** The usage projection on the shapes the commands write. */
async function shapes() {
  const { route, second } = w;
  const qa = await confirmed({ operation: 'create_instance', interface_id: route.id, environment: 'qa', name: 'QA on prod', bindings: [route.extract] });
  const north = await confirmed({ operation: 'create_instance', interface_id: second.id, environment: 'prod', name: 'North', bindings: [second.extract] });
  const south = await confirmed({ operation: 'create_instance', interface_id: second.id, environment: 'prod', name: 'South', bindings: [second.load],
    company_ids: [w.company] });
  const [northBinding] = (await get(`/interfaces/${second.id}/bindings?view=usages`)).items.filter((row: any) => row.interface_instance_id === north.id);
  const promoted = await confirmed({ operation: 'promote_leg', interface_leg_id: second.extract.interface_leg_id, name: 'Orders extract', binding_ids: [northBinding.id] });
  const config = promoted.creates.find((row: any) => row.table === 'interface_shared_configs').id;
  await seed(w.tenantId, (runner) => seedConnectionLink(runner, w.tenantId, w.connection, { shared_config_id: config }));

  // The list: the four counters; an interface without instance stays without an instance filter.
  const counters = (row: any) => [row.environment_count, row.interface_instance_count, row.usage_count, row.shared_leg_count];
  const all = await bothLists('');
  const byId = new Map(all.map((row: any) => [row.id, row]));
  assert.deepEqual(counters(byId.get(route.id)), [2, 2, 3, 0]);
  assert.deepEqual(counters(byId.get(second.id)), [1, 2, 2, 1]);
  assert.deepEqual(counters(byId.get(w.empty.id)), [0, 0, 0, 0]);
  const today = (await get('/interfaces?limit=100')).items.find((row: any) => row.id === second.id);
  for (const field of ['environment_count', 'interface_instance_count', 'usage_count', 'shared_leg_count']) assert.ok(!(field in today), field);
  // One selection, the same rows and order on the list and its ids.
  const kept = async (selection: string) => (await bothLists(selection)).map((row: any) => row.id).sort();
  assert.deepEqual(await kept('environment=prod'), [route.id, second.id].sort());
  assert.deepEqual(await kept('environment=qa&used_environment=prod'), [route.id]);
  assert.deepEqual(await kept('used_environment=prod&exclude_environment=prod'), [route.id]);
  assert.deepEqual(await kept(`companies=${w.company}`), [second.id]);
  assert.deepEqual(await kept(`environment=prod&companies=${w.otherCompany}`), [second.id]);
  assert.deepEqual(await kept(`environment=qa&companies=${w.company}`), []);
  assert.deepEqual(await kept('environment=all'), all.map((row: any) => row.id).sort());
  assert.deepEqual(await kept('environment=all&sort=usage_count:DESC'), all.map((row: any) => row.id).sort());
  // The counters follow the selection: two instances of one attachment, South restricted to one company.
  assert.deepEqual(counters((await bothLists(`companies=${w.company}`))[0]), [1, 2, 2, 1]);
  assert.deepEqual(counters((await bothLists(`companies=${w.otherCompany}`))[0]), [1, 1, 1, 1]);
  assert.deepEqual(counters((await bothLists('environment=qa')).find((row: any) => row.id === route.id)), [1, 1, 1, 0]);

  // A connection: a private link and a shared configuration's link, read by its usages.
  const links = await get(`/connections/${w.connection}/interface-links?view=usages`);
  assert.deepEqual([links.interface_count, links.interface_instance_count, links.usage_count, links.link_count], [2, 2, 2, 2]);
  const usages = links.items.flatMap((link: any) => link.usages);
  const names = await seed(w.tenantId, (runner) => runner.query('SELECT id::text AS id, name, sequential_id FROM applications WHERE tenant_id = $1', [w.tenantId]));
  const app = new Map<string, any>(names.map((row: any) => [row.id, row]));
  for (const usage of usages) {
    for (const end of [usage.source_deployment, usage.target_deployment]) {
      assert.deepEqual([end.application_name, end.application_reference], [app.get(end.application_id).name, app.get(end.application_id).sequential_id]);
      assert.match(end.application_reference, /^APP-\d+$/);
    }
  }
  assert.ok(!('application_name' in (await get(`/connections/${w.connection}/interface-links`)).items[0].source_deployment), 'today: no name');
  const derived = (row: any) => [row.derived_interface_count, row.derived_interface_instance_count, row.derived_usage_count, row.derived_link_count,
    row.derived_counts_withheld];
  const expected = [links.interface_count, links.interface_instance_count, links.usage_count, links.link_count, false];
  const record = await get(`/connections/${w.connection}?view=usages`);
  assert.deepEqual(derived(record), expected);
  const listed = (await get('/connections?view=usages')).items.find((row: any) => row.id === w.connection);
  assert.deepEqual([...derived(listed), listed.linked_interface_count], [...expected, links.interface_count]);
  const drawn = (await get('/connections/map?view=usages')).connections.find((row: any) => row.id === w.connection);
  assert.ok(drawn, 'the connection is on the production map');
  assert.deepEqual(derived(drawn), expected);
  assert.deepEqual(await get('/connections/ids?view=usages'), await get('/connections/ids'));
  // Link options: private bindings only, each naming its instance.
  const options = await get(`/connections/${w.connection}/interface-link-options?view=usages`);
  assert.equal(options.withheld, null);
  assert.ok(options.items.every((row: any) => row.owner === 'binding' && row.shared_config_id === null), 'private only');
  assert.ok(!options.items.some((row: any) => row.binding_id === northBinding.id), 'a shared binding is never offered');
  const named = options.items.filter((row: any) => row.interface_id === route.id && row.environment === 'qa');
  assert.deepEqual(named.map((row: any) => [row.interface_instance_id, row.interface_instance_name]), [[qa.id, 'QA on prod']]);
  assert.ok(options.items.some((row: any) => row.interface_instance_id === south.id && row.interface_instance_name === 'South'));

  // The application map summary: its servers, bounded to the deployments named.
  const summary = `/applications/${w.hub}/map-summary`;
  const servers = (body: any) => body.assigned_servers.map((row: any) => row.id).sort();
  const whole = await get(`${summary}?view=usages`);
  assert.deepEqual([whole.assigned_servers_withheld, servers(whole)], [false, [w.serverProd, w.serverQa].sort()]);
  assert.deepEqual(servers(await get(`${summary}?view=usages&app_instance_id=${w.hubProd}`)), [w.serverProd]);
  assert.deepEqual(servers(await get(`${summary}?view=usages&app_instance_id=${w.hubQa.toUpperCase()},${w.hubProd}`)), [w.serverProd, w.serverQa].sort());
  assert.deepEqual(servers(await get(`${summary}?view=usages&app_instance_id=${randomUUID()}`)), []);
  assert.deepEqual(servers(await get(`${summary}?view=usages&app_instance_id=`)), servers(whole));
  assert.ok(!('assigned_servers_withheld' in await get(summary)));
}

/** Each profile on each route. */
async function rights() {
  const connection = `/connections/${w.connection}`;
  const summary = `/applications/${w.hub}/map-summary`;
  // Applications without Infrastructure: interfaces read, connections refused, servers withheld.
  await bothLists('environment=prod', w.reader);
  for (const path of ['/connections', '/connections/ids', '/connections/map', connection, `${connection}/interface-link-options`]) {
    await refused(`${path}?view=usages`, w.reader, 403, null);
  }
  const blind = await get(`${summary}?view=usages&app_instance_id=${w.hubProd}`, w.reader);
  assert.deepEqual([blind.assigned_servers_withheld, blind.assigned_servers], [true, []]);
  // Infrastructure without Applications: the derived counts null and withheld, never 0.
  const withheld = [null, null, null, null, true];
  const derived = (row: any) => [row.derived_interface_count, row.derived_interface_instance_count, row.derived_usage_count, row.derived_link_count,
    row.derived_counts_withheld];
  assert.deepEqual(derived(await get(`${connection}?view=usages`, w.network)), withheld);
  const listed = (await get('/connections?view=usages', w.network)).items.find((row: any) => row.id === w.connection);
  assert.deepEqual([...derived(listed), listed.linked_interface_count], [...withheld, null]);
  assert.deepEqual(derived((await get('/connections/map?view=usages', w.network)).connections.find((row: any) => row.id === w.connection)), withheld);
  assert.deepEqual(await get(`${connection}/interface-link-options?view=usages`, w.network), { items: [], withheld: 'applications' });
  assert.equal((await get('/connections', w.network)).items.find((row: any) => row.id === w.connection).linked_interface_count, 2, 'today: counted');
  for (const path of ['/interfaces', '/interfaces/ids', summary]) await refused(`${path}?view=usages`, w.network, 403, null);
  // A restricted Business Contributor: the interface reads refused, as today; nothing of the other module read.
  for (const path of ['/interfaces', '/interfaces/ids']) {
    await refused(path, w.restricted, 403, null);
    await refused(`${path}?view=usages`, w.restricted, 403, null);
  }
  // The usage projection refuses a Business Contributor where today's read serves him (the services' rule since
  // IF05: `assertInterfaceUsageReader`, and `readCrossReadAccess` that reads Infrastructure as scoped for him).
  for (const path of ['/connections', connection, `${connection}/interface-link-options`, summary]) {
    const today = await call('GET', path, w.restricted);
    const usages = await call('GET', `${path}?view=usages`, w.restricted);
    assert.deepEqual([today.status, usages.status], [path === summary ? 404 : 200, 403], `${path}: ${usages.text}`);
  }
  // Another workspace finds nothing of the first.
  assert.deepEqual((await get('/interfaces?view=usages&environment=all', w.stranger)).items, []);
  assert.deepEqual((await get('/interfaces/ids?view=usages', w.stranger)).ids, []);
  assert.ok(!(await get('/connections?view=usages', w.stranger)).items.some((row: any) => row.id === w.connection));
  for (const path of [connection, `${connection}/interface-link-options`, summary]) {
    const real = await call('GET', `${path}?view=usages`, w.stranger);
    assert.equal(real.status, 404, `${path}: ${real.text}`);
  }
}

/** A tenant of production interfaces through one shared configuration linked to one connection: n more, written directly. */
async function addVolume(n: number) {
  return seed(w.volume, async (runner) => {
    let deployed = await runner.query("SELECT application_id, id FROM app_instances WHERE tenant_id = $1 AND environment = 'prod'", [w.volume]);
    if (!deployed.length) {
      const apps = await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source'), ($1, 'Hub'), ($1, 'Target') RETURNING id, name", [w.volume]);
      for (const app of apps) await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')", [w.volume, app.id]);
      deployed = await runner.query('SELECT application_id, id FROM app_instances WHERE tenant_id = $1', [w.volume]);
      const [source, hub] = [apps.find((a: any) => a.name === 'Source').id, apps.find((a: any) => a.name === 'Hub').id];
      const of = (app: string) => deployed.find((row: any) => row.application_id === app).id;
      const [asset] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, provider, environment, status, is_cluster)
        VALUES ($1, 'volume-01', 'physical_server', 'on_premise', 'prod', 'active', false) RETURNING id`, [w.volume]);
      await runner.query("INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')", [w.volume, of(hub), asset.id]);
      const [leg] = await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
        trigger_type, integration_pattern, data_format) VALUES ($1, 'Volume extract', 'extract', $2, $3, 'schedule', 'batch', 'csv') RETURNING id`, [w.volume, source, hub]);
      const [config] = await runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [w.volume, leg.id, of(source), of(hub)]);
      const connection = await seedConnection(runner, w.volume, 'Volume link');
      await runner.query('UPDATE connections SET source_asset_id = $3, destination_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [w.volume, connection, asset.id]);
      await seedConnectionLink(runner, w.volume, connection, { shared_config_id: config.id });
    }
    const { source, hub, target, leg, config, source_instance, hub_instance, target_instance } = await one(runner,
      `SELECT sl.business_application_id AS source, sl.middleware_application_id AS hub, sl.id AS leg, c.id AS config,
              c.source_instance_id AS source_instance, c.target_instance_id AS hub_instance,
              t.application_id AS target, t.id AS target_instance
         FROM interface_shared_legs sl JOIN interface_shared_configs c ON c.tenant_id = sl.tenant_id AND c.shared_leg_id = sl.id
         JOIN app_instances t ON t.tenant_id = sl.tenant_id AND t.application_id NOT IN (sl.business_application_id, sl.middleware_application_id)
        WHERE sl.tenant_id = $1`, [w.volume]);
    for (let i = 0; i < n; i++) {
      const [intf] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle) VALUES ($1, $2, 'Volume', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`,
        [w.volume, `Volume ${randomUUID().slice(0, 8)}`, source, target]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [w.volume, intf.id, hub]);
      const legs = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
        data_format, order_index, shared_leg_id) VALUES ($1, $2, 'extract', 'source', 'middleware', NULL, NULL, NULL, 1, $3),
        ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2, NULL) RETURNING id, leg_type`, [w.volume, intf.id, leg]);
      const [path] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        VALUES ($1, $2, 'prod', 'active') RETURNING id`, [w.volume, intf.id]);
      const legOf = (type: string) => legs.find((row: any) => row.leg_type === type).id;
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
        VALUES ($1, $2, $3, 'prod', $4, $5, $6, $7, $8, NULL), ($1, $2, $3, 'prod', $9, $6, $10, NULL, NULL, 'active')`,
        [w.volume, intf.id, path.id, legOf('extract'), source_instance, hub_instance, config, leg, legOf('load'), target_instance]);
    }
    const { id: connection } = await one(runner, 'SELECT id FROM connections WHERE tenant_id = $1', [w.volume]);
    return { hub, hubInstance: hub_instance as string, connection: connection as string };
  });
}

/**
 * Statistics on the rows just written, as a workspace in service has them. Without them, the list's instance
 * filter (`environment=prod&used_environment=prod`) took 4 to more than 15 seconds for 30 interfaces on a fresh
 * test database, 18 ms with them; the map's same selection 27 ms either way (IF-I07, measured in IF07a).
 */
const analyzed = () => dataSource.query('ANALYZE interfaces, interface_legs, interface_instances, interface_bindings, interface_shared_configs, app_instances');

async function volume() {
  const person = await seed(w.volume, (runner) => seedPerson(runner, w.volume, { first: 'Vic', last: 'Volume' }, { applications: 'reader', infrastructure: 'reader' }));
  const counted = async (path: string) => {
    const before = queries;
    await get(path, person);
    return queries - before;
  };
  const { hub, hubInstance, connection } = await addVolume(1);
  await analyzed();
  const paths = ['/interfaces?view=usages', '/interfaces/ids?view=usages', '/interfaces?view=usages&environment=prod&used_environment=prod',
    '/connections?view=usages', '/connections/ids?view=usages', '/connections/map?view=usages', `/connections/${connection}?view=usages`,
    `/connections/${connection}/interface-links?view=usages`, `/connections/${connection}/interface-link-options?view=usages`,
    `/applications/${hub}/map-summary?view=usages&app_instance_id=${hubInstance}`];
  const single: number[] = [];
  for (const path of paths) single.push(await counted(path));
  await addVolume(29);
  await analyzed();
  const thirty: number[] = [];
  for (const path of paths) thirty.push(await counted(path));
  assert.deepEqual(thirty, single, `queries for 1 and 30 interfaces: ${paths.join(', ')}`);
  assert.equal((await get(`/connections/${connection}?view=usages`, person)).derived_interface_count, 30);
  assert.equal((await get('/interfaces/ids?view=usages', person)).total, 30);
  console.log(`  queries per read, 1 and 30 interfaces: ${paths.map((path, i) => `${path.split('?')[0]} ${single[i]}`).join('; ')}`);
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-wired'), await createRaceTenant('interface-wired-other'), await createRaceTenant('interface-wired-volume')];
  try {
    w = await setup(tenants[0], tenants[1], tenants[2]);
    app = await NestFactory.create(WiredReadsProbeModule, { logger: false, bodyParser: false });
    app.use(...createBodyParsers());
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'interface-wired-probe', name: 'Interface wired probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const scenarios: Array<[string, () => Promise<void>]> = [
      ['closed: the eight reads answer as today whatever their parameters, open without view the same', closed],
      ['open: malformed views, selections and deployment bounds', () => withTargetModel(true, malformed)],
      ['open: the usage projection on two instances of one attachment, a shared leg, a restricted instance', () => withTargetModel(true, shapes)],
      ['closed again on the new shapes: the same bytes as today, open without view too', sameAsToday],
      ['open: the rights of each profile, another workspace', () => withTargetModel(true, rights)],
      ['open: as many queries for 1 and 30 interfaces', () => withTargetModel(true, volume)],
    ];
    for (const [name, scenario] of scenarios) {
      await scenario();
      console.log(`ok - ${name}`);
    }
  } finally {
    PostgresQueryRunner.prototype.query = original;
    if (app) await app.close();
    for (const tenantId of tenants) await dropRaceTenant(tenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
