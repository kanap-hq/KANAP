// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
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
import { Features } from '../../config/features';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceConnectionLinksController } from '../../interface-connection-links/interface-connection-links.controller';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { InterfaceFilesController } from '../../interface-files/interface-files.controller';
import { InterfaceFileLoadService } from '../../interface-files/interface-file-load';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfacesService } from '../../interfaces/services';
import { InterfacesListService } from '../../interfaces/services/interfaces-list.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { InterfaceSharedLegsController } from '../interface-shared-legs.controller';

// The "Legs" inventory of a middleware, the file of its interfaces and the network links of a line of the map, over
// HTTP with the real guards and request pipeline, on the set of the contract § 2.4 (one production extraction serving
// a production and a QA instance), a definition without flow, a configuration nobody uses with an interface attached
// without usage, two declared middlewares, a leg run through a middleware the interface does not declare, and a
// direct interface. Selection, filters, pages, rights, the other workspace, the switch off, and a number of queries
// that does not grow with the interfaces.

process.env.JWT_SECRET = process.env.JWT_SECRET || `leg-inventory-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfaceSharedLegsController, InterfaceConnectionLinksController, InterfaceFilesController],
  providers: [
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, {} as any) },
    InterfaceFileExportService,
    InterfaceFileLoadService,
    { provide: InterfaceInstanceCommandsService, useValue: new InterfaceInstanceCommandsService(settings) },
    { provide: InterfaceSharingCommandsService, useValue: new InterfaceSharingCommandsService(settings) },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    { provide: PermissionsService, useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)) },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
    { provide: ItOpsSettingsService, useValue: settings },
  ],
})
class LegInventoryProbeModule {}

type Answer = { status: number; body: any; text: string; raw: Buffer };
let base = '';
let queries = 0;
/** The text of the queries run while it is an array. */
let captured: string[] | null = null;

async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('a request left a connection out of the pool');
}

const token = (person: Person) => jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' });
async function call(path: string, person: Person | null, tenantId?: string): Promise<Answer> {
  const headers: Record<string, string> = { 'x-probe-tenant': person?.tenant_id ?? tenantId ?? '' };
  if (person) headers.authorization = `Bearer ${token(person)}`;
  const res = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
  const raw = Buffer.from(await res.arrayBuffer());
  const text = raw.toString('utf8').replace(/^﻿/, '');
  await waitForIdlePool();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, body, text, raw };
}
const get = async (path: string, person: Person, status = 200) => {
  const res = await call(path, person);
  assert.equal(res.status, status, `GET ${path}: ${res.text.slice(0, 400)}`);
  return res.body;
};
const refused = async (path: string, person: Person | null, status: number, code: string | null, field?: string) => {
  const res = await call(path, person, w.tenantId);
  assert.equal(res.status, status, `GET ${path}: ${res.text.slice(0, 400)}`);
  if (code) assert.equal(res.body?.code, code, `GET ${path}`);
  if (field) assert.equal(res.body?.params?.field, field, `GET ${path}`);
};
async function upload(path: string, person: Person, content: Buffer, filename = 'interfaces.csv') {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(content)]), filename);
  const res = await fetch(`${base}${path}`, { method: 'POST', body: form, headers: { 'x-probe-tenant': person.tenant_id, authorization: `Bearer ${token(person)}` },
    signal: AbortSignal.timeout(15_000) });
  return { status: res.status, body: await res.json() };
}

async function withTargetModel<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  const before = Features.INTERFACE_TARGET_MODEL;
  Features.INTERFACE_TARGET_MODEL = enabled;
  try { return await run(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
}

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

async function setup(tenantId: string, otherTenantId: string) {
  const stranger = await seed(otherTenantId, (runner) => seedPerson(runner, otherTenantId, { first: 'Sam', last: 'Elsewhere' },
    { applications: 'admin', infrastructure: 'admin' }));
  return seed(tenantId, async (runner) => {
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'member', infrastructure: 'reader' });
    const reader = await seedPerson(runner, tenantId, { first: 'Rex', last: 'Reader' }, { applications: 'reader' });
    const network = await seedPerson(runner, tenantId, { first: 'Nia', last: 'Network' }, { infrastructure: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
      { exactRoleName: 'Business Contributor' });
    const app: Record<string, string> = {};
    for (const name of ['DPI', 'EAI', 'Laboratoire', 'Pharmacie', 'ERP', 'Entrepot', 'Relais']) {
      app[name] = (await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name])).id;
    }
    const dep: Record<string, string> = {};
    for (const [name, environment] of [['DPI', 'prod'], ['DPI', 'qa'], ['EAI', 'prod'], ['Laboratoire', 'prod'], ['Laboratoire', 'qa'],
      ['Pharmacie', 'qa'], ['ERP', 'prod'], ['Entrepot', 'dev'], ['Relais', 'prod']]) {
      dep[`${name} ${environment}`] = (await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
        [tenantId, app[name], environment])).id;
    }
    const intf = async (name: string, source: string, target: string, middlewares: string[]) => {
      const row = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle) VALUES ($1, $2, 'Flux', $3, $4, 'operational', $5, 'active') RETURNING id, interface_reference`,
      [tenantId, name, app[source], app[target], middlewares.length ? 'via_middleware' : 'direct']);
      for (const mw of middlewares) {
        await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, app[mw]]);
      }
      return row as { id: string; interface_reference: string };
    };
    const leg = async (interfaceId: string, type: 'extract' | 'load' | 'direct', sharedLegId: string | null = null) => {
      const [from, to, order] = type === 'extract' ? ['source', 'middleware', 1] : type === 'load' ? ['middleware', 'target', 2] : ['source', 'target', 1];
      const values = sharedLegId ? [null, null, null] : ['schedule', 'batch', 'json'];
      return (await one(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
        data_format, order_index, shared_leg_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [tenantId, interfaceId, type, from, to, ...values, order, sharedLegId])).id as string;
    };
    const instance = async (interfaceId: string, environment: string, name: string | null = null) => (await one(runner,
      `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, interfaceId, environment, name])).id as string;
    const binding = async (interfaceId: string, instanceId: string, environment: string, legId: string, source: string, target: string,
      shared: { config: string; definition: string } | null = null) => (await one(runner,
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
        target_instance_id, shared_config_id, shared_leg_id, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [tenantId, interfaceId, instanceId, environment, legId, dep[source], dep[target], shared?.config ?? null, shared?.definition ?? null,
        shared ? null : 'active'])).id as string;
    const definition = async (name: string, type: 'extract' | 'load', business: string) => (await one(runner,
      `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
        integration_pattern, data_format) VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'csv') RETURNING id`,
      [tenantId, name, type, app[business], app.EAI])).id as string;
    const config = async (definitionId: string, source: string, target: string) => (await one(runner,
      `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, definitionId, dep[source], dep[target]])).id as string;

    // § 2.4: the production extraction of INT-31 serves its production and its QA instance.
    const movements = await definition('Mouvements DPI', 'extract', 'DPI');
    const common = await config(movements, 'DPI prod', 'EAI prod');
    const shared = { config: common, definition: movements };
    const int31 = await intf('DPI vers laboratoire', 'DPI', 'Laboratoire', ['EAI']);
    const [int31Extract, int31Load] = [await leg(int31.id, 'extract', movements), await leg(int31.id, 'load')];
    const p31 = await instance(int31.id, 'prod');
    const q31 = await instance(int31.id, 'qa', 'Recette');
    const p31Extract = await binding(int31.id, p31, 'prod', int31Extract, 'DPI prod', 'EAI prod', shared);
    const q31Extract = await binding(int31.id, q31, 'qa', int31Extract, 'DPI prod', 'EAI prod', shared);
    const p31Load = await binding(int31.id, p31, 'prod', int31Load, 'EAI prod', 'Laboratoire prod');
    const q31Load = await binding(int31.id, q31, 'qa', int31Load, 'EAI prod', 'Laboratoire qa');
    const int32 = await intf('DPI vers pharmacie', 'DPI', 'Pharmacie', ['EAI']);
    const [int32Extract, int32Load] = [await leg(int32.id, 'extract'), await leg(int32.id, 'load')];
    const q32 = await instance(int32.id, 'qa');
    await binding(int32.id, q32, 'qa', int32Extract, 'DPI qa', 'EAI prod');
    await binding(int32.id, q32, 'qa', int32Load, 'EAI prod', 'Pharmacie qa');
    const int33 = await intf('ERP vers entrepot', 'ERP', 'Entrepot', []);
    await binding(int33.id, await instance(int33.id, 'dev'), 'dev', await leg(int33.id, 'direct'), 'ERP prod', 'Entrepot dev');
    // A definition without flow; a configuration nobody uses, of a definition an interface's leg uses without usage.
    const orders = await definition('Commandes pharmacie', 'load', 'Pharmacie');
    const results = await definition('Resultats laboratoire', 'load', 'Laboratoire');
    const unused = await config(results, 'EAI prod', 'Laboratoire prod');
    const int34 = await intf('Examens laboratoire', 'DPI', 'Laboratoire', ['EAI']);
    const int34Extract = await leg(int34.id, 'extract');
    await leg(int34.id, 'load', results);
    // Two declared middlewares: the legs run through the relay only.
    const int35 = await intf('Images', 'DPI', 'Laboratoire', ['EAI', 'Relais']);
    const p35 = await instance(int35.id, 'prod');
    await binding(int35.id, p35, 'prod', await leg(int35.id, 'extract'), 'DPI prod', 'Relais prod');
    await binding(int35.id, p35, 'prod', await leg(int35.id, 'load'), 'Relais prod', 'Laboratoire prod');
    // A leg run through EAI by an interface that declares the relay only.
    const int36 = await intf('Facturation', 'DPI', 'Laboratoire', ['Relais']);
    const int36Extract = await leg(int36.id, 'extract');
    await leg(int36.id, 'load');
    const p36 = await instance(int36.id, 'prod');
    await binding(int36.id, p36, 'prod', int36Extract, 'DPI prod', 'EAI prod');

    // The classification a derived connection takes from the interface it serves.
    await runner.query("UPDATE interfaces SET criticality = 'low', data_class = 'public', contains_pii = true WHERE tenant_id = $1 AND id = $2",
      [tenantId, int31.id]);
    const commonLink = await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Lien commun'), { shared_config_id: common });
    const labLink = await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Lien laboratoire'), { interface_binding_id: p31Load });
    const refs = Object.fromEntries((await runner.query('SELECT id, sequential_id FROM applications WHERE tenant_id = $1', [tenantId]))
      .map((row: any) => [row.id, row.sequential_id]));
    return { tenantId, member, reader, network, restricted, stranger, app, dep, refs, movements, common, orders, results, unused,
      int31, int32, int33, int34, int35, int36, int31Load, int32Extract, int32Load, int34Extract, int36Extract,
      p31, q31, q32, p35, p36, p31Extract, q31Extract, p31Load, q31Load, commonLink, labLink };
  });
}

type World = Awaited<ReturnType<typeof setup>>;
let w: World;
/** The other workspace: a middleware with a definition and a configuration nobody uses, and a real network link. */
let other: { eai: string; definition: string; config: string; link: string };

async function seedOther(tenantId: string) {
  return seed(tenantId, async (runner) => {
    const [eai, source] = await Promise.all(['EAI B', 'Source B'].map(async (name) =>
      (await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name])).id as string));
    const dep = async (app: string) => (await one(runner, "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id",
      [tenantId, app])).id as string;
    const definition = (await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
      trigger_type, integration_pattern, data_format) VALUES ($1, 'Mouvements B', 'extract', $2, $3, 'schedule', 'batch', 'csv') RETURNING id`,
    [tenantId, source, eai])).id as string;
    const config = (await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
      VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, definition, await dep(source), await dep(eai)])).id as string;
    const link = await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Lien B'), { shared_config_id: config });
    return { eai, definition, config, link };
  });
}
const inventory = (query = '') => `/interface-shared-legs/inventory?middleware_application_id=${w.app.EAI}${query}`;
/** A line by its definition or its private leg. */
const lineKey = (line: any) => line.shared_leg_id ?? line.interface_leg_id;
const counts = (row: any) => [row.usage_count, row.interface_count, row.interface_instance_count];
const usagesOf = (row: any) => row.usages.map((usage: any) => [usage.interface_instance_id, usage.environment]);

async function closed() {
  assert.equal(Features.INTERFACE_TARGET_MODEL, false, 'off by default');
  const paths = [inventory(), `/interface-shared-legs/${w.movements}/configurations`, `/interface-shared-legs/${w.movements}/usages`,
    `/interface-connection-links?shared_config_ids=${w.common}`, `/interface-files/export?middleware_application_id=${w.app.EAI}`];
  for (const path of paths) {
    for (const person of [w.member, w.reader, w.network, w.restricted, null]) await refused(path, person, 403, 'FEATURE_DISABLED');
  }
}

/** § 2.4 and its neighbours: one line per definition or private leg, each usage once, ends and attachments. */
async function lines() {
  const all = await get(inventory('&limit=500'), w.member);
  assert.deepEqual([all.total, all.limit, all.offset], [8, 500, 0]);
  const keys = all.items.map(lineKey);
  // Business application by name, then extract before load, then the label. INT-36's load, without usage, is the relay's.
  assert.deepEqual(keys, [w.int32Extract, w.int34Extract, w.int36Extract, w.movements, w.int31Load, w.results, w.orders, w.int32Load]);
  const by = new Map(all.items.map((line: any) => [lineKey(line), line]));
  // The common extraction: once under its pair of production deployments, opening on its two usages.
  const extraction: any = by.get(w.movements);
  assert.deepEqual([extraction.kind, extraction.side, extraction.business_application.id, extraction.flow_count, counts(extraction)],
    ['definition', 'source', w.app.DPI, 1, [2, 1, 2]]);
  assert.equal(extraction.configurations.length, 1);
  const [pair] = extraction.configurations;
  assert.deepEqual([pair.id, pair.scope, counts(pair), usagesOf(pair)], [w.common, 'shared', [2, 1, 2], [[w.p31, 'prod'], [w.q31, 'qa']]]);
  assert.deepEqual([pair.source_deployment.id, pair.source_deployment.environment, pair.source_deployment.application_name,
    pair.source_deployment.application_reference], [w.dep['DPI prod'], 'prod', 'DPI', w.refs[w.app.DPI]]);
  assert.deepEqual([pair.target_deployment.application_name, pair.target_deployment.environment], ['EAI', 'prod']);
  assert.deepEqual(extraction.private_cells, []);
  // The private load of INT-31: two cells, prod and QA, with their real deployments.
  const load: any = by.get(w.int31Load);
  assert.deepEqual([load.kind, load.interface.id, counts(load)], ['private_leg', w.int31.id, [2, 1, 2]]);
  assert.deepEqual(load.private_cells.map((cell: any) => [cell.environment, cell.target_deployment.application_name, cell.target_deployment.environment]),
    [['prod', 'Laboratoire', 'prod'], ['qa', 'Laboratoire', 'qa']]);
  // A definition without flow: no configuration, unknown ends.
  const idle: any = by.get(w.orders);
  assert.deepEqual([idle.flow_count, idle.configurations, idle.private_cells, idle.unbound_interfaces, counts(idle)], [0, [], [], [], [0, 0, 0]]);
  // A configuration nobody uses: known ends, no attachment; the interface attached without usage told apart.
  const results: any = by.get(w.results);
  assert.deepEqual([results.flow_count, results.configurations.map((c: any) => [c.id, c.usages, c.target_deployment.application_name]),
    results.unbound_interfaces.map((i: any) => i.id), counts(results)], [1, [[w.unused, [], 'Laboratoire']], [w.int34.id], [0, 0, 0]]);
  // An interface that declares EAI alone, without usage: its leg is listed, not configured.
  assert.deepEqual([(by.get(w.int34Extract) as any).private_cells, counts(by.get(w.int34Extract))], [[], [0, 0, 0]]);
  // Two declared middlewares: the relay ran the legs, EAI lists none of them; EAI ran INT-36's extract, undeclared.
  assert.ok(!all.items.some((line: any) => line.interface?.id === w.int35.id));
  assert.deepEqual(counts(by.get(w.int36Extract)), [1, 1, 1]);
  assert.ok(!all.items.some((line: any) => line.interface?.id === w.int33.id), 'a direct interface is no leg of EAI');
  // The relay's inventory: the legs of INT-35 it really runs, and INT-36's load, not configured, the relay declared alone.
  const relay = await get(`/interface-shared-legs/inventory?middleware_application_id=${w.app.Relais}`, w.member);
  assert.deepEqual(relay.items.map((line: any) => [line.interface.id, line.side, line.usage_count]),
    [[w.int35.id, 'source', 1], [w.int36.id, 'target', 0], [w.int35.id, 'target', 1]]);
  // The configurations and the usages of a definition carry the application of each deployment too.
  const [configuration] = (await get(`/interface-shared-legs/${w.movements}/configurations`, w.member)).items;
  assert.deepEqual([configuration.source_deployment.application_name, configuration.environments], ['DPI', ['prod', 'qa']]);
  const served = await get(`/interface-shared-legs/${w.movements}/usages`, w.member);
  assert.deepEqual(served.items.map((row: any) => row.target_deployment.application_reference), [w.refs[w.app.EAI], w.refs[w.app.EAI]]);
}

/** Pages: the same lines in the same order, a page at a time, and the same total. */
async function pages() {
  const all = (await get(inventory('&limit=500'), w.member)).items.map(lineKey);
  const paged: string[] = [];
  for (let offset = 0; offset < all.length; offset += 2) {
    const page = await get(inventory(`&limit=2&offset=${offset}`), w.member);
    assert.deepEqual([page.total, page.limit, page.offset], [all.length, 2, offset]);
    paged.push(...page.items.map(lineKey));
  }
  assert.deepEqual(paged, all);
  assert.deepEqual((await get(inventory(), w.member)).limit, 50);
  assert.deepEqual((await get(inventory('&offset=40'), w.member)).items, []);
  await refused(inventory('&limit=0'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'limit');
  await refused(inventory('&limit=501'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'limit');
  await refused(inventory('&offset=-1'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'offset');
  await refused('/interface-shared-legs/inventory', w.member, 400, 'INTERFACE_QUERY_INVALID', 'middleware_application_id');
  await refused('/interface-shared-legs/inventory?middleware_application_id=eai', w.member, 400, 'INTERFACE_QUERY_INVALID', 'middleware_application_id');
  await refused(inventory('&side=left'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'side');
  await refused(inventory('&business_application_id=dpi'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'business_application_id');
  await refused(inventory('&q=a&q=b'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'q');
  await refused(inventory('&environment=staging'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'environment');
  await refused(`/interface-shared-legs/inventory?middleware_application_id=${randomUUID()}`, w.member, 404, null);
}

/** The selection of the list and the map keeps usages and the lines that have one; the filters keep lines. */
async function selection() {
  const keys = async (query: string) => (await get(inventory(query), w.member)).items.map(lineKey).sort();
  const sorted = (...ids: string[]) => [...ids].sort();
  // Production instances: the common extraction opens on the production usage only; no line without usage.
  const prod = await get(inventory('&environment=prod'), w.member);
  assert.deepEqual(prod.items.map(lineKey).sort(), sorted(w.movements, w.int31Load, w.int36Extract));
  const extraction = prod.items.find((line: any) => line.shared_leg_id === w.movements);
  assert.deepEqual([counts(extraction), extraction.configurations.map(usagesOf)], [[1, 1, 1], [[[w.p31, 'prod']]]]);
  // QA instances using a production deployment: INT-31 in QA and INT-32.
  const qa = await get(inventory('&environment=qa&used_environment=prod'), w.member);
  assert.deepEqual(qa.items.map(lineKey).sort(), sorted(w.movements, w.int31Load, w.int32Extract, w.int32Load));
  assert.deepEqual(qa.items.find((line: any) => line.shared_leg_id === w.movements).configurations.map(usagesOf), [[[w.q31, 'qa']]]);
  // Precisely EAI Prod, every attachment: three instances of § 2.4 and INT-36.
  assert.deepEqual(await keys(`&app_instance_id=${w.dep['EAI prod']}`), sorted(w.movements, w.int31Load, w.int32Extract, w.int32Load, w.int36Extract));
  // `application_id` reads as the selection reads it: an end of a usage of the instance is a deployment of it.
  const lab = await get(inventory(`&application_id=${w.app.Laboratoire}`), w.member);
  assert.deepEqual(lab.items.map(lineKey).sort(), sorted(w.movements, w.int31Load));
  assert.equal(lab.total, 2);
  // Outside the attachment: INT-31 in QA, INT-32 in QA; production instances stay out.
  assert.deepEqual(counts((await get(inventory('&outside_interface_instance_environment=true'), w.member)).items
    .find((line: any) => line.shared_leg_id === w.movements)), [1, 1, 1]);
  // Line filters: side, business application, search; without an instance filter, lines without usage stay.
  assert.deepEqual(await keys('&side=target'), sorted(w.int31Load, w.int32Load, w.orders, w.results));
  assert.deepEqual(await keys(`&business_application_id=${w.app.Laboratoire}`), sorted(w.int31Load, w.results));
  assert.deepEqual(await keys(`&business_application_id=${w.app.Pharmacie}&side=target`), sorted(w.int32Load, w.orders));
  assert.deepEqual(await keys('&q=MOUVEMENTS'), [w.movements]);
  // An interface's reference finds its private legs and the definitions its legs use.
  assert.deepEqual(await keys(`&q=${encodeURIComponent(w.int31.interface_reference)}`), sorted(w.movements, w.int31Load));
  assert.deepEqual(await keys('&q=pharmacie'), sorted(w.int32Extract, w.int32Load, w.orders));
  assert.deepEqual(await keys('&q=nothing%20here'), []);
  assert.deepEqual(await keys(`&q=pharmacie&environment=qa`), sorted(w.int32Extract, w.int32Load));
  // The search is literal: no pattern character, and a null character refused.
  for (const q of ['%', '_', '\\', '%25', 'mouvements%']) assert.deepEqual(await keys(`&q=${encodeURIComponent(q)}`), [], q);
  await refused(inventory('&q=a%00b'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'q');
  // Pages under a filter: the same total on each page, the same order as one page.
  for (const filter of ['&environment=qa&used_environment=prod', `&app_instance_id=${w.dep['EAI prod']}&q=dpi`]) {
    const whole = await get(inventory(`${filter}&limit=500`), w.member);
    const paged: string[] = [];
    for (let offset = 0; offset < whole.total; offset += 1) {
      const page = await get(inventory(`${filter}&limit=1&offset=${offset}`), w.member);
      assert.equal(page.total, whole.total, filter);
      paged.push(...page.items.map(lineKey));
    }
    assert.deepEqual(paged, whole.items.map(lineKey), filter);
    assert.ok(whole.total > 1, filter);
  }
  // flow_count follows the selection: the local legs with a kept usage.
  assert.equal((await get(inventory('&environment=qa'), w.member)).items.find((line: any) => line.shared_leg_id === w.movements).flow_count, 1);
  assert.deepEqual((await get(inventory('&environment=dev'), w.member)).items, []);
}

/** The network links of a line of the map, by owner, within what the reader may read. */
async function links() {
  const path = (query: string) => `/interface-connection-links?${query}`;
  const shared = await get(path(`shared_config_ids=${w.common}`), w.member);
  assert.deepEqual(shared.withheld, null);
  assert.deepEqual(shared.items.map((link: any) => [link.id, link.owner, link.shared_config_id, link.interface_binding_id, link.usage_count,
    link.connection.name]), [[w.commonLink, 'shared_config', w.common, null, 2, 'Lien commun']]);
  const both = await get(path(`shared_config_ids=${w.common},${w.unused}&interface_binding_ids=${w.p31Load}&interface_binding_ids=${w.q31Load}`), w.member);
  assert.deepEqual(both.items.map((link: any) => [link.id, link.owner, link.usage_count]),
    [[w.commonLink, 'shared_config', 2], [w.labLink, 'binding', 1]]);
  assert.ok(typeof both.items[1].connection.connection_reference === 'string');
  // A binding on a configuration owns no link.
  assert.deepEqual((await get(path(`interface_binding_ids=${w.p31Extract}`), w.member)).items, []);
  // A derived connection stores no risk: the effective one comes from the interface it serves, as on the interface's links.
  const risk = (link: any) => [link.connection.risk_mode, link.connection.criticality, link.connection.data_class, link.connection.contains_pii,
    link.connection.effective_criticality, link.connection.effective_data_class, link.connection.effective_contains_pii];
  assert.deepEqual(risk(shared.items[0]), ['derived', null, null, false, 'low', 'public', true]);
  // Bounds and malformed lists: 100 ids at most on the two lists together.
  const ids = (n: number) => Array.from({ length: n }, () => randomUUID()).join(',');
  await refused(path(`shared_config_ids=${ids(101)}`), w.member, 400, 'INTERFACE_QUERY_INVALID', 'shared_config_ids');
  await refused(path(`interface_binding_ids=${ids(101)}`), w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_binding_ids');
  await refused(path(`shared_config_ids=${ids(60)}&interface_binding_ids=${ids(41)}`), w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_binding_ids');
  assert.equal((await get(path(`shared_config_ids=${ids(59)},${w.common}&interface_binding_ids=${ids(40)}`), w.member)).items.length, 1);
  await refused(path(''), w.member, 400, 'INTERFACE_QUERY_INVALID', 'shared_config_ids');
  await refused(path('shared_config_ids=&interface_binding_ids='), w.member, 400, 'INTERFACE_QUERY_INVALID', 'shared_config_ids');
  await refused(path('interface_binding_ids=link'), w.member, 400, 'INTERFACE_QUERY_INVALID', 'interface_binding_ids');
}

/** Each profile on the three routes; another workspace finds nothing, as with unknown ids. */
async function rights() {
  const linksPath = `/interface-connection-links?shared_config_ids=${w.common}&interface_binding_ids=${w.p31Load}`;
  const exportPath = `/interface-files/export?middleware_application_id=${w.app.EAI}`;
  for (const path of [inventory(), linksPath, exportPath]) {
    assert.equal((await call(path, w.reader)).status, 200, path);
    await refused(path, w.network, 403, null);
    await refused(path, w.restricted, 403, 'MODULE_RIGHT_REQUIRED');
  }
  // Without Infrastructure, nothing about the network: no connection name.
  const withheld = await call(linksPath, w.reader);
  assert.deepEqual(withheld.body, { items: [], withheld: 'infrastructure' });
  assert.ok(!withheld.text.includes('Lien'));
  // The inventory reads the same for a reader and a member.
  assert.deepEqual(await get(inventory('&limit=500'), w.reader), await get(inventory('&limit=500'), w.member));
  // Another workspace: the middleware not found as an unknown one, the links as unknown ids.
  const real = await call(inventory(), w.stranger);
  const unknown = await call(`/interface-shared-legs/inventory?middleware_application_id=${randomUUID()}`, w.stranger);
  assert.deepEqual([real.status, real.body], [404, unknown.body]);
  const realLinks = await call(linksPath, w.stranger);
  const unknownLinks = await call(`/interface-connection-links?shared_config_ids=${randomUUID()}&interface_binding_ids=${randomUUID()}`, w.stranger);
  assert.deepEqual([realLinks.status, realLinks.body], [200, unknownLinks.body]);
  assert.deepEqual(realLinks.body, { items: [], withheld: null });
  // The other way: its middleware, definition, configuration and link are nothing here.
  const theirs = await call(`/interface-shared-legs/inventory?middleware_application_id=${other.eai}`, w.member);
  assert.deepEqual([theirs.status, theirs.body], [404, (await call(`/interface-shared-legs/inventory?middleware_application_id=${randomUUID()}`, w.member)).body]);
  assert.deepEqual(await get(`/interface-connection-links?shared_config_ids=${other.config}&interface_binding_ids=${other.link}`, w.member),
    { items: [], withheld: null });
  const theirFile = await call(`/interface-files/export?middleware_application_id=${other.eai}`, w.member);
  assert.deepEqual([theirFile.status, theirFile.body], [404, theirs.body]);
  const ours = (await call(`/interface-files/export?middleware_application_id=${w.app.EAI}`, w.member)).text;
  for (const id of [other.definition, other.config]) assert.ok(!ours.includes(id), id);
  assert.ok(!ours.includes('Lien B'));
  // Their own middleware reads for them, without anything of this workspace.
  const own = await get(`/interface-shared-legs/inventory?middleware_application_id=${other.eai}`, w.stranger);
  assert.deepEqual(own.items.map((line: any) => [line.shared_leg_id, line.configurations.map((c: any) => c.id)]), [[other.definition, [other.config]]]);
}

/** The file of EAI: only its interfaces, whole, read back unchanged; its parameter in the audit entry. */
async function file() {
  // The second family alone: an interface whose leg uses a definition of EAI, the relay declared.
  const int37 = await seed(w.tenantId, async (runner) => {
    const row = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
      data_category, integration_route_type, lifecycle) VALUES ($1, 'Commandes relais', 'Flux', $2, $3, 'operational', 'via_middleware', 'active')
      RETURNING id, interface_reference`, [w.tenantId, w.app.DPI, w.app.Pharmacie]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [w.tenantId, row.id, w.app.Relais]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
      order_index, shared_leg_id) VALUES ($1, $2, 'load', 'middleware', 'target', NULL, NULL, NULL, 2, $3)`, [w.tenantId, row.id, w.orders]);
    return row as { id: string; interface_reference: string };
  });
  const exported = await call(`/interface-files/export?format=csv&language=en&middleware_application_id=${w.app.EAI}`, w.member);
  assert.equal(exported.status, 200, exported.text);
  const rows = exported.text.trim().split('\n').slice(1);
  const interfaceRefs = rows.filter((row) => row.startsWith('interface,')).map((row) => row.split(',')[1]).sort();
  // Those that declare EAI (two middlewares included), INT-36, whose extract runs through EAI undeclared, and the
  // interface on a definition of EAI that declares the relay.
  assert.deepEqual(interfaceRefs, [w.int31, w.int32, w.int34, w.int35, w.int36, int37].map((row) => row.interface_reference).sort());
  // The instance selection applies to the file too: the QA instances keep INT-31 and INT-32.
  const qa = await call(`/interface-files/export?format=csv&language=en&middleware_application_id=${w.app.EAI}&environment=qa`, w.member);
  assert.deepEqual(qa.text.trim().split('\n').filter((row) => row.startsWith('interface,')).map((row) => row.split(',')[1]).sort(),
    [w.int31, w.int32].map((row) => row.interface_reference).sort());
  // A middleware unknown here: the inventory's answer, no file.
  const unknown = await call(`/interface-files/export?middleware_application_id=${randomUUID()}`, w.member);
  assert.deepEqual([unknown.status, unknown.body], [404, (await call(`/interface-shared-legs/inventory?middleware_application_id=${randomUUID()}`, w.member)).body]);
  // The definitions and configurations nobody uses come with their middleware.
  for (const id of [w.movements, w.orders, w.results, w.common, w.unused]) assert.ok(rows.some((row) => row.split(',')[1] === id), id);
  const check = await upload('/interface-files/import?language=en', w.member, exported.raw);
  assert.equal(check.status, 201, JSON.stringify(check.body));
  assert.deepEqual([check.body.ok, check.body.errors, check.body.inserted, check.body.updated, check.body.unchanged, check.body.total],
    [true, [], 0, 0, rows.length, rows.length], JSON.stringify(check.body.errors));
  // The audit entry keeps the parameter.
  const wanted = { format: 'csv', language: 'en', middleware_application_id: w.app.EAI };
  const deadline = Date.now() + 2000;
  let entries: any[] = [];
  while (!entries.length && Date.now() < deadline) {
    entries = (await seed(w.tenantId, (runner) => runner.query(
      "SELECT after_json FROM audit_log WHERE tenant_id = $1 AND action = 'export' ORDER BY created_at, id", [w.tenantId])))
      .map((row: any) => row.after_json).filter((entry: any) => isDeepStrictEqual(entry.query, wanted));
    if (!entries.length) await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.deepEqual([entries.length, entries[0]?.resource, entries[0]?.rows], [1, 'interface-files', rows.length]);
}

/** n more interfaces on the common extraction, each with a private load through EAI. */
async function addInterfaces(n: number) {
  await seed(w.tenantId, async (runner) => {
    for (let i = 0; i < n; i++) {
      const intf = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle) VALUES ($1, $2, 'Volume', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`,
      [w.tenantId, `Volume ${randomUUID().slice(0, 8)}`, w.app.DPI, w.app.Laboratoire]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [w.tenantId, intf.id, w.app.EAI]);
      const legs = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
        data_format, order_index, shared_leg_id) VALUES ($1, $2, 'extract', 'source', 'middleware', NULL, NULL, NULL, 1, $3),
        ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2, NULL) RETURNING id, leg_type`, [w.tenantId, intf.id, w.movements]);
      const legOf = (type: string) => legs.find((row: any) => row.leg_type === type).id;
      const path = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active')
        RETURNING id`, [w.tenantId, intf.id]);
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
        VALUES ($1, $2, $3, 'prod', $4, $5, $6, $7, $8, NULL), ($1, $2, $3, 'prod', $9, $6, $10, NULL, NULL, 'active')`,
      [w.tenantId, intf.id, path.id, legOf('extract'), w.dep['DPI prod'], w.dep['EAI prod'], w.common, w.movements, legOf('load'), w.dep['Laboratoire prod']]);
    }
  });
}

async function volume() {
  const paths = [inventory('&limit=500'), inventory('&environment=prod&q=volume&limit=500'),
    `/interface-connection-links?shared_config_ids=${w.common}&interface_binding_ids=${w.p31Load}`];
  const measure = async () => {
    const out: number[] = [];
    for (const path of paths) {
      const before = queries;
      await get(path, w.member);
      out.push(queries - before);
    }
    return out;
  };
  await addInterfaces(1);
  const single = await measure();
  const before = (await get(inventory('&limit=500'), w.member)).total;
  await addInterfaces(29);
  const thirty = await measure();
  assert.deepEqual(thirty, single, `queries for 1 and 30 more interfaces: ${paths.join(', ')}`);
  const after = await get(inventory('&limit=500'), w.member);
  assert.equal(after.total, before + 29);
  assert.deepEqual(counts(after.items.find((line: any) => line.shared_leg_id === w.movements)), [32, 31, 32]);
  console.log(`queries per request (inventory, filtered inventory, links), 1 and 30 more interfaces: ${JSON.stringify(single)}`);
}

const STAT_TABLES = ['interfaces', 'interface_legs', 'interface_bindings', 'interface_instances', 'interface_shared_legs', 'interface_shared_configs',
  'interface_middleware_applications', 'app_instances', 'applications'];

/** n interfaces on the common extraction with a private load through EAI, in a few statements. */
async function bulk(n: number, tag: string) {
  await seed(w.tenantId, async (runner) => {
    await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) SELECT $1, 'Bulk ' || $2 || '-' || g, 'Volume', $3, $4, 'operational', 'via_middleware', 'active'
      FROM generate_series(1, $5) g`, [w.tenantId, tag, w.app.DPI, w.app.Laboratoire, n]);
    const ids = `(SELECT id FROM interfaces WHERE tenant_id = $1 AND name LIKE 'Bulk ' || $2 || '-%')`;
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, id, $3 FROM ${ids} x`,
      [w.tenantId, tag, w.app.EAI]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, shared_leg_id)
      SELECT $1, id, 'extract', 'source', 'middleware', 1, $3 FROM ${ids} x`, [w.tenantId, tag, w.movements]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      SELECT $1, id, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2 FROM ${ids} x`, [w.tenantId, tag]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, id, 'prod', 'active' FROM ${ids} x`, [w.tenantId, tag]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
        target_instance_id, shared_config_id, shared_leg_id, status)
      SELECT $1, p.interface_id, p.id, 'prod', l.id, $3, $4, $5, $6, NULL FROM interface_instances p
        JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id AND l.leg_type = 'extract'
       WHERE p.tenant_id = $1 AND p.interface_id IN ${ids}`, [w.tenantId, tag, w.dep['DPI prod'], w.dep['EAI prod'], w.common, w.movements]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
        target_instance_id, status)
      SELECT $1, p.interface_id, p.id, 'prod', l.id, $3, $4, 'active' FROM interface_instances p
        JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id AND l.leg_type = 'load'
       WHERE p.tenant_id = $1 AND p.interface_id IN ${ids}`, [w.tenantId, tag, w.dep['EAI prod'], w.dep['Laboratoire prod']]);
  });
}

/** The bound of 10,000 interfaces applies to a middleware's interfaces, not to the workspace's. */
async function bound() {
  // The kept instances read by the list (`readKeptInterfaceInstances`, beside the file's own read of its interfaces'
  // instances) and its counters of the shared legs: read only when a filter or a sort needs them.
  const counters = async (path: string) => {
    captured = [];
    const t0 = Date.now();
    const answer = await call(path, w.member);
    const ms = Date.now() - t0;
    const texts = captured;
    captured = null;
    const kept = texts.filter((sql) => sql.includes('($2::uuid[] IS NULL OR p.interface_id = ANY($2::uuid[]))')).length;
    return { answer, ms, instances: kept > 1, sharedLegs: texts.some((sql) => sql.includes('l.shared_leg_id IS NOT NULL')) };
  };
  const path = `/interface-files/export?format=csv&language=en&middleware_application_id=${w.app.EAI}`;
  const small = (await call(path, w.member)).text;
  // An instance filter reads the kept instances, not the shared legs; the interfaces with a production instance.
  const prod = await counters('/interface-files/export?format=csv&language=en&environment=prod');
  assert.deepEqual([prod.answer.status, prod.instances, prod.sharedLegs], [200, true, false], prod.answer.text.slice(0, 300));
  const withProd = (await seed(w.tenantId, (runner) => runner.query(`SELECT DISTINCT i.interface_reference AS ref FROM interfaces i
    JOIN interface_instances p ON p.tenant_id = i.tenant_id AND p.interface_id = i.id WHERE i.tenant_id = $1 AND p.environment = 'prod'`,
  [w.tenantId]))).map((row: any) => row.ref).sort();
  assert.deepEqual(prod.answer.text.trim().split('\n').filter((row) => row.startsWith('interface,')).map((row) => row.split(',')[1]).sort(), withProd);
  // A sort on a counter reads both; the file, ordered by reference, stays the same.
  const sorted = await counters(`${path}&sort=shared_leg_count:DESC`);
  assert.deepEqual([sorted.answer.status, sorted.instances, sorted.sharedLegs], [200, true, true]);
  assert.equal(sorted.answer.text, small);
  // 10,002 more interfaces: a read without instance filter nor counter sort joins no counter.
  await seed(w.tenantId, (runner) => runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
    data_category, integration_route_type, lifecycle) SELECT $1, 'Direct ' || g, 'Volume', $2, $3, 'operational', 'direct', 'active'
    FROM generate_series(1, 10002) g`, [w.tenantId, w.app.ERP, w.app.Entrepot]));
  const all = await counters('/interface-files/export');
  assert.deepEqual([all.answer.status, all.answer.body?.code, all.instances, all.sharedLegs], [400, 'INTERFACE_FILE_TOO_LARGE', false, false]);
  const ofEai = await counters(path);
  assert.deepEqual([ofEai.answer.status, ofEai.instances, ofEai.sharedLegs], [200, false, false], ofEai.answer.text.slice(0, 300));
  assert.ok(ofEai.answer.text.includes(`interface,${w.int31.interface_reference},`));
  console.log(`export ms with 10,002 more interfaces: without middleware ${all.ms}, of EAI ${ofEai.ms}`);
  await seed(w.tenantId, (runner) => runner.query("DELETE FROM interfaces WHERE tenant_id = $1 AND name LIKE 'Direct %'", [w.tenantId]));
}

/**
 * The filtered inventory under statistics taken on the small set (run() analyzes before seeding): a few hundred lines
 * more, no ANALYZE, under 2 s. Then 4,000 lines with fresh statistics, timed.
 */
async function stale() {
  const filters = [`&app_instance_id=${w.dep['EAI prod']}&limit=500`, '&environment=prod&q=bulk&limit=500'];
  const timed = async (stage: string) => {
    const out: Record<string, number> = {};
    for (const filter of filters) {
      const t0 = Date.now();
      const page = await get(inventory(filter), w.member);
      out[filter.split('&')[1]] = Date.now() - t0;
      assert.ok(page.total >= 300, `${stage} ${filter}: ${page.total}`);
    }
    console.log(`inventory ms, ${stage}: ${JSON.stringify(out)}`);
    return out;
  };
  await bulk(300, 's');
  for (const [filter, ms] of Object.entries(await timed('300 lines, statistics of the small set'))) assert.ok(ms < 2000, `${filter}: ${ms} ms`);
  await bulk(3700, 't');
  for (const table of STAT_TABLES) await dataSource.query(`ANALYZE ${table}`);
  const total = (await get(inventory('&limit=1'), w.member)).total;
  assert.ok(total >= 4000, String(total));
  await timed(`${total} lines, fresh statistics`);
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    if (captured && typeof args[0] === 'string') captured.push(args[0]);
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('leg-inventory'), await createRaceTenant('leg-inventory-other')];
  try {
    // Statistics taken before the sets are written, as for a new workspace before the autoanalyze.
    for (const table of STAT_TABLES) await dataSource.query(`ANALYZE ${table}`);
    w = await setup(tenants[0], tenants[1]);
    other = await seedOther(tenants[1]);
    app = await NestFactory.create(LegInventoryProbeModule, { logger: false, bodyParser: false });
    app.use(...createBodyParsers());
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'leg-inventory-probe', name: 'Leg inventory probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const scenarios: Array<[string, () => Promise<void>]> = [
      ['closed: the inventory, the links and the file answer 403 before authentication', closed],
      ['open: one line per definition or private leg, each usage once, the applications of the deployments', () => withTargetModel(true, lines)],
      ['open: stable pages and refused parameters', () => withTargetModel(true, pages)],
      ['open: the instance selection keeps usages, the filters keep lines', () => withTargetModel(true, selection)],
      ['open: the network links of a line of the map, by owner', () => withTargetModel(true, links)],
      ['open: the rights of each profile, another workspace', () => withTargetModel(true, rights)],
      ['open: the file of a middleware, read back unchanged, audited', () => withTargetModel(true, file)],
      ['open: as many queries for 1 and 30 more interfaces', () => withTargetModel(true, volume)],
      ['open: the bound of the file on the interfaces of a middleware', () => withTargetModel(true, bound)],
      ['open: the filtered inventory with stale statistics, then at 4,000 lines', () => withTargetModel(true, stale)],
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
