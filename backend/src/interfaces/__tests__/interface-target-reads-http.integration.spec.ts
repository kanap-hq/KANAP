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
import { IsolatedInterfaceEditor } from '../isolated-interface-editor';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsController } from '../../interface-bindings/interface-bindings.controller';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { seedRoute, services } from './interface-instance.fixtures';
import { seedConnection, seedConnectionLink } from './interface-seed-helpers';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { InterfacesListService } from '../services/interfaces-list.service';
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

// The reads of the interface model over HTTP, with the real guards, services and request pipeline.
// The default reads remain available. Include adds to the response and view=usages selects the
// usage projection on the shapes the commands write. Check the rights of each profile, the
// other workspace, and a number of queries that does not grow with the instances or the usages.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-reads-${randomUUID()}`;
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

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfacesController, InterfaceBindingsController, InterfaceChangesController, ConnectionsController],
  providers: [
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, {} as any) },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    {
      provide: ConnectionsService,
      useValue: new ConnectionsService(new ConnectionsListService(...connectionRepos, settings),
        new ConnectionsCrudService(...connectionRepos, settings, {} as any), {} as any, {} as any),
    },
    {
      provide: InterfaceChangesService,
      useValue: new InterfaceChangesService(new InterfaceInstanceCommandsService(settings),
        new InterfaceRouteChangeService(), deployments, new IsolatedInterfaceEditor(settings)),
    },
    { provide: StorageService, useValue: {} },
    { provide: IntegratedDocumentsService, useValue: {} },
    { provide: KnowledgeService, useValue: {} },
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    { provide: PermissionsService, useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)) },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class InterfaceReadsProbeModule {}

type Answer = { status: number; body: any; text: string };
type Route = Awaited<ReturnType<typeof seedRoute>>;
type World = {
  tenantId: string; route: Route; second: Route; source: string;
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
const get = async (path: string, person: Person = w.member, status = 200) => {
  const res = await call('GET', path, person);
  assert.equal(res.status, status, `GET ${path}: ${res.text}`);
  return res.body;
};
const refused = async (path: string, person: Person, status: number, code: string | null, field?: string) => {
  const body = await get(path, person, status);
  if (code) assert.equal(body.code, code, `GET ${path}`);
  if (field) assert.equal(body.params?.field, field, `GET ${path}`);
};
/** Queries the database runs for one request. */
async function queriesOf(path: string) {
  const before = queries;
  await get(path);
  return queries - before;
}

async function confirmed(body: Record<string, unknown>): Promise<any> {
  const preview = await call('POST', '/interfaces/changes/preview', w.member, { command: body });
  assert.equal(preview.status, 200, preview.text);
  const applied = await call('POST', '/interfaces/changes/apply', w.member, { command: body, fingerprint: preview.body.fingerprint });
  assert.equal(applied.status, 200, applied.text);
  return applied.body;
}

/** Every key of `before` is in `after` with the same value; arrays keep their length. */
function adds(after: unknown, before: unknown, at = 'body'): void {
  if (before === null || typeof before !== 'object') return assert.deepEqual(after, before, at);
  assert.ok(after !== null && typeof after === 'object', at);
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(after) && after.length === before.length, `${at}: length`);
    before.forEach((item, i) => adds((after as unknown[])[i], item, `${at}[${i}]`));
    return;
  }
  for (const [key, value] of Object.entries(before)) adds((after as Record<string, unknown>)[key], value, `${at}.${key}`);
}

const ids = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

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
    await runner.query("UPDATE interfaces SET lifecycle = 'active' WHERE tenant_id = $1", [tenantId]);
    const source = await ids(runner, 'SELECT source_application_id AS id FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, route.id]);
    // The flow of today: one production instance, written by its command.
    const actor = { tenantId, userId: member.id, permissions: { applications: 'member' }, isAdmin: false };
    const flow = await new InterfaceInstanceCommandsService(settings).apply(
      { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract, route.load] }, actor, { manager: runner.manager });
    const binding = await ids(runner, `SELECT b.id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = $2
      AND b.interface_leg_id = $3`, [tenantId, flow!.id, route.extract.interface_leg_id]);
    const connection = await seedConnection(runner, tenantId, 'Orders link');
    await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: binding.id });
    return { tenantId, route, second, source: source.id, prodFlow: flow!.id,
      binding: binding.id, connection, volume, member, reader, network, restricted, stranger };
  });
}

async function defaultReads() {
  for (const path of [
    `/interfaces/${w.route.id}/bindings`, `/interfaces/${w.route.id}/legs`, `/interfaces/${w.route.id}/connection-links`,
    '/interfaces/map', `/interfaces/by-application/${w.source}`, `/interface-bindings/${w.binding}/connection-links`,
    `/connections/${w.connection}/interface-links`,
  ]) {
    assert.deepEqual(await get(`${path}?used_environment=prod`), await get(path), path);
  }
  await get(`/interfaces/${w.route.id}/binding-deployments`);
  for (const include of ['relations,legs', 'environment_coverage', 'legs,environment_coverage,companies']) {
    const base = include.split(',').filter((value) => ['relations', 'companies'].includes(value)).join(',');
    const before = await get(`/interfaces/${w.route.id}?include=${base}`);
    adds(await get(`/interfaces/${w.route.id}?include=${include}`), before, include);
  }
}

async function malformed() {
  const intf = `/interfaces/${w.route.id}`;
  // An unknown `include` value stays ignored: the usage values beside it are served.
  assert.deepEqual(await get(`${intf}?include=instances,colour`), await get(`${intf}?include=instances`));
  for (const path of [`${intf}/bindings`, `${intf}/legs`, `${intf}/connection-links`, '/interfaces/map', `/interfaces/by-application/${w.source}`,
    `/interface-bindings/${w.binding}/connection-links`, `/connections/${w.connection}/interface-links`]) {
    await refused(`${path}?view=rows`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'view');
    await refused(`${path}?view=usages&view=usages`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'view');
  }
  // The refusals of the instance selection carry the code, and the field their message names.
  await refused('/interfaces/map?view=usages&environment=qa&exclude_environment=qa', w.member, 400, 'INTERFACE_QUERY_INVALID', 'exclude_environment');
  await refused('/interfaces/map?view=usages&exclude_environment=prod', w.member, 400, 'INTERFACE_QUERY_INVALID', 'exclude_environment');
  await refused('/interfaces/map?view=usages&environment=staging', w.member, 400, 'INTERFACE_QUERY_INVALID', 'environment');
  await refused('/interfaces/map?view=usages&companies=acme', w.member, 400, 'INTERFACE_QUERY_INVALID', 'companies');
  await refused(`/interfaces/by-application/${w.source}?view=usages&used_environment=mars`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'used_environment');
  await refused(`${intf}/connection-links?view=usages&cross_source_environment=qa&cross_target_environment=qa`, w.member, 400, 'INTERFACE_QUERY_INVALID');
  const deploymentsOf = `${intf}/binding-deployments`;
  const cell = `${deploymentsOf}?interface_leg_id=${w.route.load.interface_leg_id}`;
  await refused(`${cell}&environment=staging`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'environment');
  await refused(`${cell}&environment=qa&source_environment=mars`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'source_environment');
  await refused(`${cell}&environment=qa&company_id=${randomUUID()}`, w.member, 404, null);
  await refused(`${deploymentsOf}?environment=qa`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_leg_id');
  await refused(`${deploymentsOf}?interface_leg_id=${w.second.load.interface_leg_id}&environment=qa`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_leg_id');
  await refused(`${deploymentsOf}?interface_leg_id=${w.route.load.interface_leg_id}&environment=prod&interface_instance_id=flow`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_instance_id');
}

/** The usage projection on the shapes the commands write. */
async function shapes() {
  const { route, second } = w;
  const qa = await confirmed({ operation: 'create_instance', interface_id: route.id, environment: 'qa', name: 'QA on prod', bindings: [route.extract] });
  const north = await confirmed({ operation: 'create_instance', interface_id: second.id, environment: 'prod', name: 'North', bindings: [second.extract] });
  const south = await confirmed({ operation: 'create_instance', interface_id: second.id, environment: 'prod', name: 'South', bindings: [second.load] });

  // A QA instance reading a production source: the four environment flags.
  const usages = (await get(`/interfaces/${route.id}/bindings?view=usages`)).items;
  const crossing = usages.find((row: any) => row.interface_instance_id === qa.id);
  assert.deepEqual([crossing.environment, crossing.source_environment, crossing.target_environment, crossing.cross_environment,
    crossing.outside_interface_instance_environment], ['qa', 'prod', 'prod', false, true]);
  // Two instances of one attachment.
  const detail = await get(`/interfaces/${second.id}?include=instances,environment_coverage`);
  assert.deepEqual(detail.instances.map((row: any) => [row.name, row.environment]).sort(), [['North', 'prod'], ['South', 'prod']]);
  assert.equal(detail.environment_coverage.instances.length, 2);
  assert.ok(detail.instances.every((row: any) => Array.isArray(row.effective_companies) && row.usages.every((u: any) => u.source_deployment?.environment)));
  const choices = await get(`/interfaces/${route.id}/binding-deployments?interface_leg_id=${route.load.interface_leg_id}&environment=qa&interface_instance_id=${qa.id}`);
  assert.ok(Array.isArray(choices.source) && Array.isArray(choices.target), JSON.stringify(choices));

  // The map: Prod when absent, every attachment, used and excluded environments, companies.
  const instancesOf = (map: any) => map.interfaces.flatMap((row: any) => row.instances.map((i: any) => i.interface_instance_id)).sort();
  const prod = await get('/interfaces/map?view=usages');
  assert.equal(prod.environment, 'prod');
  assert.deepEqual(instancesOf(prod), [w.prodFlow, north.id, south.id].sort());
  assert.ok(prod.technical && !('bindings' in prod));
  assert.deepEqual(instancesOf(await get('/interfaces/map?view=usages&environment=all')), [w.prodFlow, qa.id, north.id, south.id].sort());
  assert.deepEqual(instancesOf(await get('/interfaces/map?view=usages&environment=all&used_environment=prod')), [w.prodFlow, qa.id, north.id, south.id].sort());
  assert.deepEqual(instancesOf(await get('/interfaces/map?view=usages&environment=all&used_environment=prod&exclude_environment=prod')), [qa.id]);
  assert.deepEqual(instancesOf(await get('/interfaces/map?view=usages&environment=qa&used_environment=prod')), [qa.id]);
  const blank = await get('/interfaces/map?view=usages&environment=%20');
  assert.deepEqual([blank.environment, instancesOf(blank)], ['prod', instancesOf(prod)]);
  const company = randomUUID();
  const byCompany = await get(`/interfaces/map?view=usages&companies=${company}`);
  assert.deepEqual([byCompany.companies, byCompany.interfaces], [[company], []]);
  const byApplication = (await get(`/interfaces/by-application/${w.source}?view=usages`)).items;
  assert.deepEqual(byApplication.filter((row: any) => row.id === route.id).map((row: any) => row.environment), ['prod', 'qa']);
}

/** Each profile on each route; the network links withhold what the other module's right does not give. */
async function rights() {
  const intf = `/interfaces/${w.route.id}`;
  const applicationReads = [intf, `${intf}?include=instances`, `${intf}/bindings?view=usages`, `${intf}/legs?view=usages`,
    `${intf}/connection-links?view=usages`, `${intf}/binding-deployments`, '/interfaces/map?view=usages', `/interfaces/by-application/${w.source}?view=usages`,
    `/interface-bindings/${w.binding}/connection-links?view=usages`];
  for (const path of applicationReads) {
    await get(path, w.reader);
    await refused(path, w.network, 403, null);
    await refused(path, w.restricted, 403, null);
  }
  // The other module's links are withheld in both projections.
  const links = `/connections/${w.connection}/interface-links`;
  for (const suffix of ['', '?view=usages']) {
    assert.deepEqual(await get(`/interface-bindings/${w.binding}/connection-links${suffix}`, w.reader), { items: [], withheld: 'infrastructure' });
    assert.deepEqual(await get(`${intf}/connection-links${suffix}`, w.reader), { items: [], withheld: 'infrastructure' });
    assert.deepEqual(await get(`${links}${suffix}`, w.network), { items: [], withheld: 'applications' });
  }
  assert.equal((await get(`${links}?view=usages`)).items.length, 1);
  await refused(links, w.reader, 403, null);
  // Another workspace finds nothing.
  assert.deepEqual((await get('/interfaces/map?view=usages&environment=all', w.stranger)).interfaces, []);
  await refused(`${intf}?include=instances`, w.stranger, 404, null);
  await refused(`${intf}/bindings?view=usages`, w.stranger, 404, null);
}

/** A tenant of production routes between the same three applications, their extracts linked to one connection: n of them, written directly. */
async function addVolume(n: number) {
  return seed(w.volume, async (runner) => {
    let base = await runner.query("SELECT application_id, id, environment FROM app_instances WHERE tenant_id = $1 AND environment = 'prod'", [w.volume]);
    if (!base.length) {
      const apps = await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source'), ($1, 'Hub'), ($1, 'Target') RETURNING id, name", [w.volume]);
      for (const app of apps) await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')", [w.volume, app.id]);
      base = await runner.query("SELECT application_id, id, environment FROM app_instances WHERE tenant_id = $1", [w.volume]);
      await seedConnection(runner, w.volume, 'Volume link');
    }
    const [{ source, hub, target, connection, source_instance, hub_instance, target_instance }] = await runner.query(
      `SELECT s.id AS source, h.id AS hub, t.id AS target, c.id AS connection, sd.id AS source_instance, hd.id AS hub_instance, td.id AS target_instance
         FROM applications s
         JOIN applications h ON h.tenant_id = s.tenant_id AND h.name = 'Hub' JOIN applications t ON t.tenant_id = s.tenant_id AND t.name = 'Target'
         JOIN app_instances sd ON sd.tenant_id = s.tenant_id AND sd.application_id = s.id
         JOIN app_instances hd ON hd.tenant_id = s.tenant_id AND hd.application_id = h.id
         JOIN app_instances td ON td.tenant_id = s.tenant_id AND td.application_id = t.id
         JOIN connections c ON c.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1 AND s.name = 'Source'`, [w.volume]);
    for (let i = 0; i < n; i++) {
      const [intf] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle) VALUES ($1, $2, 'Volume', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`,
        [w.volume, `Volume ${randomUUID().slice(0, 8)}`, source, target]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [w.volume, intf.id, hub]);
      const legs = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
        data_format, order_index) VALUES ($1, $2, 'extract', 'source', 'middleware', 'schedule', 'batch', 'csv', 1),
        ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2) RETURNING id, leg_type`, [w.volume, intf.id]);
      const [path] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        VALUES ($1, $2, 'prod', 'active') RETURNING id`, [w.volume, intf.id]);
      const legOf = (type: string) => legs.find((row: any) => row.leg_type === type).id;
      const [extract] = await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
        source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, 'prod', $4, $5, $6, 'active'), ($1, $2, $3, 'prod', $7, $6, $8, 'active') RETURNING id`,
        [w.volume, intf.id, path.id, legOf('extract'), source_instance, hub_instance, legOf('load'), target_instance]);
      await seedConnectionLink(runner, w.volume, connection, { interface_binding_id: extract.id });
    }
    const [ends] = await runner.query(`SELECT a.id AS source, c.id AS connection FROM applications a JOIN connections c ON c.tenant_id = a.tenant_id
      WHERE a.tenant_id = $1 AND a.name = 'Source'`, [w.volume]);
    return ends as { source: string; connection: string };
  });
}

async function volume() {
  const person = await seed(w.volume, (runner) => seedPerson(runner, w.volume, { first: 'Vic', last: 'Volume' }, { applications: 'reader', infrastructure: 'reader' }));
  const counted = async (path: string) => {
    const before = queries;
    await get(path, person);
    return queries - before;
  };
  const { source, connection } = await addVolume(1);
  const paths = ['/interfaces/map?view=usages', `/interfaces/by-application/${source}?view=usages`,
    `/connections/${connection}/interface-links?view=usages`];
  const one = [];
  for (const path of paths) one.push(await counted(path));
  await addVolume(29);
  const thirty = [];
  for (const path of paths) thirty.push(await counted(path));
  assert.deepEqual(thirty, one, `queries for 1 and 30 instances and usages: ${paths.join(', ')}`);
  assert.equal((await get(`/connections/${connection}/interface-links?view=usages`, person)).usage_count, 30);
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-reads'), await createRaceTenant('interface-reads-other'), await createRaceTenant('interface-reads-volume')];
  try {
    w = await setup(tenants[0], tenants[1], tenants[2]);
    app = await NestFactory.create(InterfaceReadsProbeModule, { logger: false, bodyParser: false });
    app.use(...createBodyParsers());
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'interface-reads-probe', name: 'Interface reads probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const scenarios: Array<[string, () => Promise<void>]> = [
      ['default reads and additive includes', defaultReads],
      ['malformed views, includes and contexts', malformed],
      ['the usage projection on the new shapes', shapes],
      ['the rights of each profile, another workspace', rights],
      ['as many queries for 1 and 30 instances and usages', volume],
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
