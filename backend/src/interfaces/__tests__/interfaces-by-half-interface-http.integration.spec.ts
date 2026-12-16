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
import { Features } from '../../config/features';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { InterfaceFileLoadService } from '../../interface-files/interface-file-load';
import { InterfaceFilesController } from '../../interface-files/interface-files.controller';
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
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { InterfacesListService } from '../services/interfaces-list.service';
import { services } from './interface-instance.fixtures';
import { assertNoScanPerRow, MODEL_TABLES, type Statement } from './plan-scans';

// The list of interfaces by half-interface, over HTTP with the real guards and pipeline: `shared_leg_id` on the list, its
// ids and its file (a half-interface, or none), and `GET /interfaces/half-interfaces`, the half-interfaces the kept
// interfaces use. Each group counts what the list filtered on it counts, under the same search, column filters and
// instance selection; an interface counts in each of its half-interfaces. The rights of the list, another workspace's
// ids read as unknown ones, a malformed id refused, the model closed as today. At 4,000 interfaces and 1,000
// half-interfaces on statistics taken before them, as many queries as for a few and no table scanned per row.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-half-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;
const none = {} as any;

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfacesController, InterfaceFilesController],
  providers: [
    InterfaceFileExportService,
    { provide: InterfaceFileLoadService, useValue: none },
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, none) },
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
class HalfInterfaceProbeModule {}

type Answer = { status: number; body: any; text: string };
type World = {
  tenantId: string; volume: string;
  /** Half-interfaces: two used, one nobody uses. */
  alpha: string; beta: string; unused: string;
  /** References of the interfaces: two half-interfaces, one, the other (deprecated), none with an instance, none without. */
  refs: { orders: string; invoices: string; archive: string; stock: string; payroll: string };
  /** The source application, and the QA deployment of the target (Invoices' load alone reaches it). */
  source: string; targetQa: string;
  member: Person; network: Person; restricted: Person; stranger: Person;
  other: { leg: string };
};

let base = '';
let w: World;
let queries = 0;
/** The statements run, with their parameters, while it is an array. */
let captured: Statement[] | null = null;
const VOLUME = 4000;
const DEFINITIONS = 1000;
/** The tables the proof reads: the model's and the half-interfaces the groups read by ids. */
const PROVED_TABLES = [...MODEL_TABLES, 'interface_shared_legs'];

async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('a request left a connection out of the pool');
}

async function call(path: string, person: Person): Promise<Answer> {
  const headers: Record<string, string> = { 'x-probe-tenant': person.tenant_id,
    authorization: `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}` };
  const res = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(120_000) });
  const text = await res.text();
  await waitForIdlePool();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, body, text };
}
const get = async (path: string, person: Person = w.member, status = 200) => {
  const res = await call(path, person);
  assert.equal(res.status, status, `GET ${path}: ${res.text.slice(0, 300)}`);
  return res.body;
};
const refused = async (path: string, person: Person, status: number, code: string, field?: string) => {
  const body = await get(path, person, status);
  assert.equal(body.code, code, `GET ${path}`);
  if (field) assert.equal(body.params?.field, field, `GET ${path}`);
};

async function withTargetModel<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  const before = Features.INTERFACE_TARGET_MODEL;
  Features.INTERFACE_TARGET_MODEL = enabled;
  try { return await run(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
}

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

/** A source, a target and a middleware application. */
async function applications(runner: QueryRunner, tenantId: string) {
  const apps = await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source'), ($1, 'Target'), ($1, 'Hub') RETURNING id, name", [tenantId]);
  const of = (name: string) => apps.find((app: any) => app.name === name).id as string;
  return { source: of('Source'), target: of('Target'), hub: of('Hub') };
}

async function definition(runner: QueryRunner, tenantId: string, name: string, legType: 'extract' | 'load', business: string, hub: string) {
  return (await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
    trigger_type, integration_pattern, data_format) VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'csv') RETURNING id`,
  [tenantId, name, legType, business, hub])).id as string;
}

/** An interface through `hub` with an extract and a load leg, each of a half-interface or private, and its instances. */
async function flow(runner: QueryRunner, tenantId: string, name: string, apps: { source: string; target: string; hub: string },
  legs: { extract: string | null; load: string | null }, environments: string[], lifecycle = 'active') {
  const intf = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
    data_category, integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', $5) RETURNING id, interface_reference`,
  [tenantId, name, apps.source, apps.target, lifecycle]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, intf.id, apps.hub]);
  for (const [type, shared, order, from, to] of [['extract', legs.extract, 1, 'source', 'middleware'], ['load', legs.load, 2, 'middleware', 'target']] as const) {
    // A leg of a half-interface takes its values from it; a private leg holds its own.
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
      order_index, shared_leg_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [tenantId, intf.id, type, from, to, shared ? null : 'schedule', shared ? null : 'batch', shared ? null : 'json', order, shared]);
  }
  for (const environment of environments) {
    await runner.query("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, $3, 'active')", [tenantId, intf.id, environment]);
  }
  return intf.interface_reference as string;
}

async function setup(tenantId: string, otherTenantId: string, volume: string): Promise<World> {
  const { stranger, leg } = await seed(otherTenantId, async (runner) => {
    const person = await seedPerson(runner, otherTenantId, { first: 'Sam', last: 'Elsewhere' }, { applications: 'admin' });
    const apps = await applications(runner, otherTenantId);
    const other = await definition(runner, otherTenantId, 'Alpha extract', 'extract', apps.source, apps.hub);
    await flow(runner, otherTenantId, 'Elsewhere', apps, { extract: other, load: null }, ['prod']);
    return { stranger: person, leg: other };
  });
  return seed(tenantId, async (runner) => {
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'reader' });
    const network = await seedPerson(runner, tenantId, { first: 'Nia', last: 'Network' }, { infrastructure: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    const apps = await applications(runner, tenantId);
    const alpha = await definition(runner, tenantId, 'Alpha extract', 'extract', apps.source, apps.hub);
    const beta = await definition(runner, tenantId, 'beta load', 'load', apps.target, apps.hub);
    const unused = await definition(runner, tenantId, 'Gamma extract', 'extract', apps.source, apps.hub);
    const refs = {
      orders: await flow(runner, tenantId, 'Orders', apps, { extract: alpha, load: beta }, ['prod', 'qa']),
      invoices: await flow(runner, tenantId, 'Invoices', apps, { extract: alpha, load: null }, ['qa']),
      archive: await flow(runner, tenantId, 'Archive', apps, { extract: null, load: beta }, ['prod'], 'deprecated'),
      stock: await flow(runner, tenantId, 'Stock', apps, { extract: null, load: null }, ['prod']),
      payroll: await flow(runner, tenantId, 'Payroll', apps, { extract: null, load: null }, []),
    };
    // Deployments in Prod and QA, a configuration of each half-interface between Prod deployments, and the usages: the QA
    // instances of Orders and Invoices go through the Prod configurations, Invoices' private load reaches the QA target.
    const deployed: Record<string, string> = {};
    for (const [app, name] of [[apps.source, 'source'], [apps.target, 'target'], [apps.hub, 'hub']]) {
      for (const environment of ['prod', 'qa']) {
        deployed[`${name}.${environment}`] = (await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
          [tenantId, app, environment])).id;
      }
    }
    const configuration = async (leg: string, source: string, target: string) => (await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id,
      source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, leg, deployed[source], deployed[target]])).id as string;
    const configs = { alpha: await configuration(alpha, 'source.prod', 'hub.prod'), beta: await configuration(beta, 'hub.prod', 'target.prod') };
    const bind = async (ref: string, environment: string, legType: string, source: string, target: string, config: string | null) => runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id,
         shared_config_id, shared_leg_id, status)
       SELECT $1, p.interface_id, p.id, $3, l.id, $5, $6, $7, l.shared_leg_id, CASE WHEN $7::uuid IS NULL THEN 'active' END
         FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id AND l.leg_type = $4
        WHERE p.tenant_id = $1 AND p.environment = $3 AND p.interface_id = (SELECT id FROM interfaces WHERE tenant_id = $1 AND interface_reference = $2)`,
      [tenantId, ref, environment, legType, deployed[source], deployed[target], config]);
    for (const environment of ['prod', 'qa']) {
      await bind(refs.orders, environment, 'extract', 'source.prod', 'hub.prod', configs.alpha);
      await bind(refs.orders, environment, 'load', 'hub.prod', 'target.prod', configs.beta);
    }
    await bind(refs.invoices, 'qa', 'extract', 'source.prod', 'hub.prod', configs.alpha);
    await bind(refs.invoices, 'qa', 'load', 'hub.qa', 'target.qa', null);
    await bind(refs.archive, 'prod', 'extract', 'source.prod', 'hub.prod', null);
    await bind(refs.archive, 'prod', 'load', 'hub.prod', 'target.prod', configs.beta);
    await bind(refs.stock, 'prod', 'extract', 'source.prod', 'hub.prod', null);
    await bind(refs.stock, 'prod', 'load', 'hub.prod', 'target.prod', null);
    return { tenantId, volume, alpha, beta, unused, refs, source: apps.source, targetQa: deployed['target.qa'], member, network, restricted, stranger,
      other: { leg } };
  });
}

const LIFECYCLE_ACTIVE = `filters=${encodeURIComponent(JSON.stringify({ lifecycle: { filterType: 'set', values: ['active'] } }))}`;
const join = (...parts: string[]) => parts.filter(Boolean).join('&');
const sorted = (values: string[]) => [...values].sort();

/**
 * The invariants of the groups under `params`, against the list filtered on each half-interface: each group's count is
 * that list's total, the interfaces without one that of `none`, the total that of the list, and the groups add up to the
 * half-interfaces the rows count. Returns the groups by name, with the refs of the interfaces each keeps.
 */
async function invariants(params: string, person: Person = w.member) {
  const groups = await get(`/interfaces/half-interfaces?${join(params, 'limit=500')}`, person);
  const list = await get(`/interfaces?${join('view=usages', params, 'limit=1000')}`, person);
  assert.equal(groups.interface_count, list.total, `${params}: the list's total`);
  assert.equal(groups.items.reduce((sum: number, g: any) => sum + g.interface_count, 0),
    list.items.reduce((sum: number, row: any) => sum + row.shared_leg_count, 0), `${params}: the half-interfaces the rows count`);
  const out: Record<string, string[]> = {};
  for (const group of [...groups.items, { id: 'none', name: '(none)', interface_count: groups.without_half_interface_count }]) {
    const filtered = await get(`/interfaces?${join('view=usages', params, `shared_leg_id=${group.id}`, 'limit=1000')}`, person);
    const ids = await get(`/interfaces/ids?${join('view=usages', params, `shared_leg_id=${group.id}`)}`, person);
    assert.equal(filtered.total, group.interface_count, `${params}: ${group.name}`);
    assert.deepEqual([ids.total, ids.ids], [filtered.total, filtered.items.map((row: any) => row.id)], `${params}: the ids of ${group.name}`);
    out[group.name] = sorted(filtered.items.map((row: any) => row.interface_reference));
  }
  return { groups, out };
}

async function shapes() {
  const { refs } = w;
  // Every interface: one in two groups, a half-interface nobody uses absent, sorted by name whatever its case.
  const all = await invariants('');
  assert.deepEqual(all.groups.items.map((g: any) => [g.name, g.leg_type, g.interface_count]), [['Alpha extract', 'extract', 2], ['beta load', 'load', 2]]);
  assert.deepEqual([all.groups.total, all.groups.without_half_interface_count, all.groups.interface_count], [2, 2, 5]);
  assert.deepEqual(all.out, { 'Alpha extract': sorted([refs.orders, refs.invoices]), 'beta load': sorted([refs.orders, refs.archive]),
    '(none)': sorted([refs.stock, refs.payroll]) });
  const [first] = all.groups.items;
  assert.deepEqual(Object.keys(first), ['id', 'name', 'leg_type', 'business_application', 'middleware_application', 'interface_count']);
  assert.deepEqual([Object.keys(first.business_application), first.business_application.name, first.middleware_application.name],
    [['id', 'reference', 'name'], 'Source', 'Hub']);
  assert.match(first.business_application.reference, /^APP-\d+$/);

  // The instance selection, the column filters and the search, alone and together.
  assert.deepEqual((await invariants('environment=prod')).out,
    { 'Alpha extract': [refs.orders], 'beta load': sorted([refs.orders, refs.archive]), '(none)': [refs.stock] });
  assert.deepEqual((await invariants(LIFECYCLE_ACTIVE)).out,
    { 'Alpha extract': sorted([refs.orders, refs.invoices]), 'beta load': [refs.orders], '(none)': sorted([refs.stock, refs.payroll]) });
  assert.deepEqual((await invariants(join('environment=prod', LIFECYCLE_ACTIVE))).out,
    { 'Alpha extract': [refs.orders], 'beta load': [refs.orders], '(none)': [refs.stock] });
  assert.deepEqual((await invariants('q=orders')).out, { 'Alpha extract': [refs.orders], 'beta load': [refs.orders], '(none)': [] });
  // The environments the instances use, those they leave out, a deployment, an application, companies, and sorts on counters.
  const everyone = { 'Alpha extract': sorted([refs.orders, refs.invoices]), 'beta load': sorted([refs.orders, refs.archive]), '(none)': [refs.stock] };
  assert.deepEqual((await invariants('used_environment=prod')).out, everyone);
  assert.deepEqual((await invariants('used_environment=prod&exclude_environment=prod')).out,
    { 'Alpha extract': sorted([refs.orders, refs.invoices]), 'beta load': [refs.orders], '(none)': [] });
  assert.deepEqual((await invariants(`app_instance_id=${w.targetQa}`)).out, { 'Alpha extract': [refs.invoices], '(none)': [] });
  assert.deepEqual((await invariants(`application_id=${w.source}&application_role=source`)).out, everyone);
  assert.deepEqual((await invariants(`companies=${randomUUID()}`)).out, { '(none)': [] }, 'a company no instance runs for');
  for (const sort of ['shared_leg_count:DESC', 'usage_count:ASC', 'interface_instance_count:DESC']) {
    assert.deepEqual((await invariants(join(`sort=${sort}`, 'used_environment=prod'))).out, everyone, sort);
  }
  // A half-interface whose interfaces are all left out has no group.
  const stock = await invariants('q=stock');
  assert.deepEqual([stock.groups.items, stock.groups.total, stock.out], [[], 0, { '(none)': [refs.stock] }]);
  // A filter on a flow code keeps the same interfaces in the groups as in the list: csv through a half-interface, json
  // through a private leg.
  const format = (code: string) => `filters=${encodeURIComponent(JSON.stringify({ data_format: { filterType: 'set', values: [code] } }))}`;
  assert.deepEqual((await invariants(format('csv'))).out,
    { 'Alpha extract': sorted([refs.orders, refs.invoices]), 'beta load': sorted([refs.orders, refs.archive]), '(none)': [] });
  assert.deepEqual((await invariants(format('json'))).out,
    { 'Alpha extract': [refs.invoices], 'beta load': [refs.archive], '(none)': sorted([refs.stock, refs.payroll]) });
  // The groups take the half-interface filter too: the other half-interfaces of its interfaces.
  const ofBeta = await get(`/interfaces/half-interfaces?environment=qa&shared_leg_id=${w.beta}`);
  assert.deepEqual([ofBeta.items.map((g: any) => [g.name, g.interface_count]), ofBeta.without_half_interface_count, ofBeta.interface_count],
    [[['Alpha extract', 1], ['beta load', 1]], 0, 1]);

  // A page of groups.
  const page = await get('/interfaces/half-interfaces?limit=1&offset=1');
  assert.deepEqual([page.items.map((g: any) => g.name), page.total, page.limit, page.offset, page.interface_count], [['beta load'], 2, 1, 1, 5]);
  assert.deepEqual((await get('/interfaces/half-interfaces?offset=2')).items, []);

  // The file of a half-interface's interfaces, and of those without one.
  // The file of a half-interface's interfaces, and of those without one: their rows, and the definitions their legs use only
  // (a definition carries its id in `ref`; the one nobody uses is not written).
  const file = async (sharedLeg: string) => {
    const res = await call(`/interface-files/export?format=csv&language=en&shared_leg_id=${sharedLeg}`, w.member);
    assert.equal(res.status, 200, res.text.slice(0, 300));
    return { refs: sorted([...new Set(res.text.match(/INT-\d+/g) ?? [])]),
      definitions: [w.alpha, w.beta, w.unused].filter((id) => res.text.includes(id)) };
  };
  assert.deepEqual(await file(w.alpha), { refs: sorted([refs.orders, refs.invoices]), definitions: [w.alpha, w.beta] }, 'Orders loads through beta');
  assert.deepEqual(await file(w.beta), { refs: sorted([refs.orders, refs.archive]), definitions: [w.alpha, w.beta] });
  assert.deepEqual(await file('none'), { refs: sorted([refs.stock, refs.payroll]), definitions: [] });

  // Well formed, but no half-interface of the workspace: nothing kept, as a filter without match.
  for (const id of [randomUUID(), w.unused, w.other.leg]) {
    assert.equal((await get(`/interfaces?view=usages&shared_leg_id=${id}`)).total, 0);
    assert.equal((await get(`/interfaces/ids?view=usages&shared_leg_id=${id}`)).total, 0);
  }
}

async function malformed() {
  for (const value of ['abc', '42', `${w.alpha},${w.beta}`, 'NONE ']) {
    const encoded = encodeURIComponent(value);
    if (value === 'NONE ') {
      // `none` is read trimmed, whatever its case.
      assert.equal((await get(`/interfaces?view=usages&shared_leg_id=${encoded}`)).total, 2);
      continue;
    }
    for (const path of [`/interfaces?view=usages&shared_leg_id=${encoded}`, `/interfaces/ids?view=usages&shared_leg_id=${encoded}`,
      `/interfaces/half-interfaces?shared_leg_id=${encoded}`, `/interface-files/export?format=csv&language=en&shared_leg_id=${encoded}`]) {
      await refused(path, w.member, 400, 'INTERFACE_QUERY_INVALID', 'shared_leg_id');
    }
  }
  await refused(`/interfaces?view=usages&shared_leg_id=${w.alpha}&shared_leg_id=${w.beta}`, w.member, 400, 'INTERFACE_QUERY_INVALID', 'shared_leg_id');
  // Blank, of spaces or not, is absent.
  for (const blank of ['', '%20%20']) {
    assert.equal((await get(`/interfaces?view=usages&shared_leg_id=${blank}`)).total, 5);
    assert.equal((await get(`/interfaces/half-interfaces?shared_leg_id=${blank}`)).interface_count, 5);
  }
  for (const [param, field] of [['limit=0', 'limit'], ['limit=501', 'limit'], ['offset=-1', 'offset'], ['environment=nowhere', 'environment']]) {
    await refused(`/interfaces/half-interfaces?${param}`, w.member, 400, 'INTERFACE_QUERY_INVALID', field);
  }
}

async function rights() {
  for (const person of [w.network, w.restricted]) {
    await get('/interfaces/half-interfaces', person, 403);
    await get(`/interfaces?view=usages&shared_leg_id=${w.alpha}`, person, 403);
  }
  // Another workspace: its own groups only; ours are unknown ids there.
  const elsewhere = await get('/interfaces/half-interfaces', w.stranger);
  assert.deepEqual([elsewhere.items.map((g: any) => [g.id, g.interface_count]), elsewhere.interface_count], [[[w.other.leg, 1]], 1]);
  assert.equal((await get(`/interfaces?view=usages&shared_leg_id=${w.alpha}`, w.stranger)).total, 0);
}

/**
 * Closed: no groups, and the list and its ids answer with the parameter as without it, even malformed (the same bytes in
 * this tree; it does not compare with the code before the parameter).
 */
async function closed() {
  await refused('/interfaces/half-interfaces', w.member, 403, 'FEATURE_DISABLED');
  const today = (await call('/interfaces', w.member)).text;
  const todayIds = (await call('/interfaces/ids', w.member)).text;
  for (const value of [w.alpha, 'none', 'abc']) {
    assert.equal((await call(`/interfaces?view=usages&shared_leg_id=${value}`, w.member)).text, today);
    assert.equal((await call(`/interfaces/ids?view=usages&shared_leg_id=${value}`, w.member)).text, todayIds);
  }
}

/** Open without `view`: the parameter is ignored by the list and its ids. */
async function withoutView() {
  const today = (await call('/interfaces', w.member)).text;
  for (const value of [w.alpha, 'abc']) assert.equal((await call(`/interfaces?shared_leg_id=${value}`, w.member)).text, today);
}

/** `n` more interfaces of the volume workspace, the first `shared` of whose extracts use its half-interfaces in turn; the loads are private. */
async function bulkVolume(n: number, shared: number, tag: string) {
  await seed(w.volume, async (runner) => {
    const { source, target, hub } = await one(runner, `SELECT max(id::text) FILTER (WHERE name = 'Source') AS source,
      max(id::text) FILTER (WHERE name = 'Target') AS target, max(id::text) FILTER (WHERE name = 'Hub') AS hub FROM applications WHERE tenant_id = $1`, [w.volume]);
    const ids = `(SELECT id, row_number() OVER (ORDER BY id) AS n FROM interfaces WHERE tenant_id = $1 AND name LIKE 'Bulk ' || $2 || '-%')`;
    await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) SELECT $1, 'Bulk ' || $2 || '-' || g, 'Volume', $3, $4, 'operational', 'via_middleware', 'active'
      FROM generate_series(1, $5::int) g`, [w.volume, tag, source, target, n]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, id, $3 FROM ${ids} x`, [w.volume, tag, hub]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
      SELECT $1, x.id, 'extract', 'source', 'middleware', 1, d.id FROM ${ids} x
        JOIN (SELECT id, row_number() OVER (ORDER BY id) AS n, count(*) OVER () AS total FROM interface_shared_legs WHERE tenant_id = $1) d
          ON d.n = ((x.n - 1) % d.total) + 1
       WHERE x.n <= $3`, [w.volume, tag, shared]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      SELECT $1, x.id, 'extract', 'source', 'middleware', 'schedule', 'batch', 'json', 1 FROM ${ids} x WHERE x.n > $3`, [w.volume, tag, shared]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      SELECT $1, x.id, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2 FROM ${ids} x`, [w.volume, tag]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, x.id, 'prod', 'active' FROM ${ids} x`, [w.volume, tag]);
  });
}

/** Statistics taken now, before the volume is written: they are stale for every row added after. */
const analyzed = () => dataSource.query(`ANALYZE interfaces, interface_legs, interface_instances, interface_bindings, interface_shared_legs,
  interface_companies, interface_middleware_applications, applications`);

async function volume() {
  const person = await seed(w.volume, async (runner) => {
    const apps = await applications(runner, w.volume);
    // A few half-interfaces first, then the volume's: the reads below run on statistics of none of them.
    await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
      integration_pattern, data_format) SELECT $1, 'Volume ' || lpad(g::text, 4, '0'), 'extract', $2, $3, 'schedule', 'batch', 'csv'
      FROM generate_series(1, 10) g`, [w.volume, apps.source, apps.hub]);
    return seedPerson(runner, w.volume, { first: 'Vic', last: 'Volume' }, { applications: 'reader' });
  });
  const leg = async () => (await seed(w.volume, (runner) => one(runner,
    "SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Volume 0001'", [w.volume]))).id as string;
  const paths = async () => ['/interfaces/half-interfaces', '/interfaces/half-interfaces?environment=prod&limit=500',
    `/interfaces?view=usages&shared_leg_id=${await leg()}`, '/interfaces?view=usages&environment=prod&shared_leg_id=none',
    `/interfaces/ids?view=usages&environment=prod&shared_leg_id=${await leg()}`];
  const counted = async (path: string) => {
    const before = queries;
    await get(path, person);
    return queries - before;
  };
  await bulkVolume(30, 25, 'a');
  const few: number[] = [];
  for (const path of await paths()) few.push(await counted(path));

  await seed(w.volume, async (runner) => {
    const apps = await one(runner, `SELECT business_application_id AS source, middleware_application_id AS hub FROM interface_shared_legs
      WHERE tenant_id = $1 LIMIT 1`, [w.volume]);
    await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
      integration_pattern, data_format) SELECT $1, 'Volume ' || lpad(g::text, 4, '0'), 'extract', $2, $3, 'schedule', 'batch', 'csv'
      FROM generate_series(11, $4::int) g`, [w.volume, apps.source, apps.hub, DEFINITIONS]);
  });
  await bulkVolume(VOLUME - 30, VOLUME - 530, 'b');
  const many: number[] = [];
  for (const path of await paths()) many.push(await counted(path));
  assert.deepEqual(many, few, 'as many queries for 30 and 4,000 interfaces');
  console.log(`  queries per read: ${(await paths()).map((path, i) => `${path.split('?')[0]} ${few[i]}`).join('; ')}`);

  const groups = await get('/interfaces/half-interfaces?limit=500', person);
  assert.deepEqual([groups.total, groups.interface_count, groups.without_half_interface_count, groups.items.length], [DEFINITIONS, VOLUME, 505, 500]);

  const probed = async (stage: string) => {
    const out: Record<string, string> = {};
    const failures: string[] = [];
    for (const path of await paths()) {
      captured = [];
      const started = Date.now();
      const res = await call(path, person);
      const ms = Date.now() - started;
      const statements = captured;
      captured = null;
      assert.equal(res.status, 200, `${stage} ${path}: ${res.text.slice(0, 200)}`);
      try {
        out[path.split('?')[0] + (path.includes('?') ? `?${path.split('?')[1].replace(/[0-9a-f-]{36}/g, 'ID')}` : '')] =
          `${ms} ms; ${await assertNoScanPerRow(w.volume, statements, `${stage} ${path}`, { tables: PROVED_TABLES })}`;
      } catch (error) {
        failures.push((error as Error).message);
      }
    }
    console.log(`  ${stage}: ${JSON.stringify(out, null, 1)}`);
    assert.deepEqual(failures, [], stage);
  };
  await probed(`${VOLUME} interfaces and ${DEFINITIONS} half-interfaces, statistics taken before them`);
  await analyzed();
  await probed(`${VOLUME} interfaces and ${DEFINITIONS} half-interfaces, fresh statistics`);
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    if (captured && typeof args[0] === 'string') captured.push([args[0], args[1]]);
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-half'), await createRaceTenant('interface-half-other'), await createRaceTenant('interface-half-volume')];
  try {
    // Statistics taken before the sets are written, as for a new workspace before the autoanalyze.
    await analyzed();
    w = await setup(tenants[0], tenants[1], tenants[2]);
    app = await NestFactory.create(HalfInterfaceProbeModule, { logger: false, bodyParser: false, abortOnError: false });
    app.use(...createBodyParsers());
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'interface-half-probe', name: 'Interface half probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const scenarios: Array<[string, () => Promise<void>]> = [
      ['closed: no groups; the list and its ids answer the same bytes with the parameter as without it', () => withTargetModel(false, closed)],
      ['open without view: the parameter ignored', () => withTargetModel(true, withoutView)],
      ['open: groups and filtered lists agree under search, column filters and instance selection; pages; the file', () => withTargetModel(true, shapes)],
      ['open: malformed parameters refused with their field', () => withTargetModel(true, malformed)],
      ['open: the rights of the list, another workspace', () => withTargetModel(true, rights)],
      ['open: as many queries for 30 and 4,000 interfaces; at 4,000 and 1,000 half-interfaces on stale then fresh statistics, no scan per row',
        () => withTargetModel(true, volume)],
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
