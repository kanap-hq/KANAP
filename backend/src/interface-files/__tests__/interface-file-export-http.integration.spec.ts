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
import { XLSX_CONTENT_TYPE } from '../../common/xlsx';
import { Features } from '../../config/features';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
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
import { INTERFACE_FILE_HEADERS, type InterfaceFileColumn, type InterfaceFileRowType } from '../interface-file-columns';
import { InterfaceFilesController } from '../interface-files.controller';

// The interface file export over HTTP, with the real guards, request pipeline and export audit, on the shapes
// the commands write: two instances of one attachment, a QA instance on production deployments, a leg shared
// by two interfaces, a definition and a configuration nobody uses. The exact file, each value on its owner,
// the filters, the rights (Infrastructure, a restricted contributor, another workspace), the switch off, the
// audit entry, and as many queries for 1 and 30 interfaces.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-files-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfaceFilesController],
  providers: [
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, {} as any) },
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    { provide: PermissionsService, useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)) },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class InterfaceFilesProbeModule {}

type Answer = { status: number; text: string; type: string | null; warnings: string | null };
let base = '';
let queries = 0;

async function call(path: string, person: Person): Promise<Answer> {
  const token = jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' });
  const res = await fetch(`${base}${path}`, { headers: { 'x-probe-tenant': person.tenant_id, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  const text = res.headers.get('content-type')?.includes('sheet') ? '' : await res.text();
  if (!text) await res.arrayBuffer();
  return { status: res.status, text, type: res.headers.get('content-type'), warnings: res.headers.get('x-csv-warnings') };
}
async function file(path: string, person: Person): Promise<Answer> {
  const answer = await call(path, person);
  assert.equal(answer.status, 200, `${path}: ${answer.text}`);
  return answer;
}
const code = (answer: Answer) => JSON.parse(answer.text).code;

async function withTargetModel<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
  const before = Features.INTERFACE_TARGET_MODEL;
  Features.INTERFACE_TARGET_MODEL = enabled;
  try { return await run(); } finally { Features.INTERFACE_TARGET_MODEL = before; }
}

/** One expected line, by column. */
function line(type: InterfaceFileRowType, values: Partial<Record<InterfaceFileColumn, string>> = {}): string {
  return INTERFACE_FILE_HEADERS.map((column) => (column === 'row_type' ? type : values[column] ?? '')).join(',');
}
// `fetch` reads the text without its byte order mark.
const csv = (lines: string[]) => `${INTERFACE_FILE_HEADERS.join(',')}\n${lines.map((text) => `${text}\n`).join('')}`;
const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

async function setup(tenantId: string) {
  return seed(tenantId, async (runner) => {
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'member', infrastructure: 'reader' });
    const reader = await seedPerson(runner, tenantId, { first: 'Rex', last: 'Reader' }, { applications: 'reader' });
    const network = await seedPerson(runner, tenantId, { first: 'Nia', last: 'Network' }, { infrastructure: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
      { exactRoleName: 'Business Contributor' });
    const a = await seedRoute(runner, tenantId);
    await runner.query("UPDATE interfaces SET lifecycle = 'active' WHERE tenant_id = $1", [tenantId]);
    // A second interface between the same applications, through the same middleware.
    const c = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle, interface_id)
      SELECT tenant_id, 'Returns', 'Goods sent back', source_application_id, target_application_id, data_category, integration_route_type,
             'active', 'IF-RET' FROM interfaces WHERE tenant_id = $1 AND id = $2 RETURNING id`, [tenantId, a.id]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
      SELECT tenant_id, $3, application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2`, [tenantId, a.id, c.id]);
    const cLegs = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
        integration_pattern, data_format, job_name, order_index)
      VALUES ($1, $2, 'extract', 'source', 'middleware', 'schedule', 'batch', 'json', NULL, 1),
             ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 'returns-job', 2) RETURNING id, leg_type`, [tenantId, c.id]);
    const cLeg = (type: string) => cLegs.find((row: any) => row.leg_type === type).id;
    const [sourceProd, hubProd, targetProd] = [a.extract.source_instance_id, a.extract.target_instance_id, a.load.target_instance_id];
    const [sourceQa, hubQa] = [a.qaExtract.source_instance_id, a.qaExtract.target_instance_id];
    const apps = await one(runner, `SELECT i.source_application_id AS source, i.target_application_id AS target, h.application_id AS hub
      FROM interfaces i JOIN interface_middleware_applications h ON h.tenant_id = i.tenant_id AND h.interface_id = i.id
      WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, a.id]);
    // The production hub serves two companies; the import, which reads a name trimmed and in any case, would find two
    // companies for the first one.
    const companies = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city)
      VALUES ($1, 'Armor', 'FR', 'Rennes'), ($1, ' armor ', 'FR', 'Brest'), ($1, 'Brest: North', 'FR', 'Brest') RETURNING id, item_number`, [tenantId]);
    for (const company of [companies[0], companies[2]]) {
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, apps.hub, company.id]);
      await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)',
        [tenantId, apps.hub, hubProd, company.id]);
    }

    const actor = { tenantId, userId: member.id, permissions: { applications: 'member' }, isAdmin: false } as any;
    const instances = new InterfaceInstanceCommandsService(settings);
    const sharing = new InterfaceSharingCommandsService(settings);
    const run = async (service: InterfaceInstanceCommandsService | InterfaceSharingCommandsService, body: Record<string, unknown>): Promise<any> => {
      const preview = await service.preview(body, actor, { manager: runner.manager });
      return (service as any).apply(body, actor, { manager: runner.manager, fingerprint: preview.fingerprint });
    };
    const bindingOf = async (instanceId: string, legId: string) => (await one(runner, `SELECT id FROM interface_bindings
      WHERE tenant_id = $1 AND interface_instance_id = $2 AND interface_leg_id = $3`, [tenantId, instanceId, legId])).id;
    const prodA = await run(instances, { operation: 'create_instance', interface_id: a.id, environment: 'prod', bindings: [a.extract, a.load] });
    const qaA = await run(instances, { operation: 'create_instance', interface_id: a.id, environment: 'qa', name: 'QA on prod', bindings: [a.extract] });
    await run(sharing, { operation: 'promote_leg', interface_leg_id: a.extract.interface_leg_id, name: 'Orders extract',
      binding_ids: [await bindingOf(prodA.id, a.extract.interface_leg_id)] });
    const { definition, config } = await one(runner, `SELECT shared_leg_id AS definition, id AS config FROM interface_shared_configs WHERE tenant_id = $1`, [tenantId]);
    await run(sharing, { operation: 'attach_binding', shared_config_id: config, interface_binding_id: await bindingOf(qaA.id, a.extract.interface_leg_id) });
    await run(sharing, { operation: 'attach_leg', interface_leg_id: cLeg('extract'), shared_leg_id: definition });
    const north = await run(instances, { operation: 'create_instance', interface_id: c.id, environment: 'prod', name: 'North',
      bindings: [{ interface_leg_id: cLeg('extract'), shared_config_id: config }] });
    const south = await run(instances, { operation: 'create_instance', interface_id: c.id, environment: 'prod', name: 'South',
      bindings: [{ interface_leg_id: cLeg('load'), source_instance_id: hubProd, target_instance_id: targetProd }] });
    const spare = (await run(sharing, { operation: 'create_shared_leg', name: 'Spare load', leg_type: 'load', business_application_id: apps.target,
      middleware_application_id: apps.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }))
      .creates.find((row: any) => row.table === 'interface_shared_legs').id;
    const alone = (await run(sharing, { operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: sourceQa, target_instance_id: hubQa }))
      .creates.find((row: any) => row.table === 'interface_shared_configs').id;
    await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Orders link'),
      { interface_binding_id: await bindingOf(prodA.id, a.load.interface_leg_id) }, 'Primary');
    await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Shared link'), { shared_config_id: config });

    const refs = await one(runner, `SELECT
        (SELECT interface_reference FROM interfaces WHERE tenant_id = $1 AND id = $2) AS a,
        (SELECT interface_reference FROM interfaces WHERE tenant_id = $1 AND id = $3) AS c,
        (SELECT sequential_id FROM applications WHERE tenant_id = $1 AND id = $4) AS source,
        (SELECT sequential_id FROM applications WHERE tenant_id = $1 AND id = $5) AS target,
        (SELECT sequential_id FROM applications WHERE tenant_id = $1 AND id = $6) AS hub,
        (SELECT connection_reference FROM connections WHERE tenant_id = $1 AND name = 'Orders link') AS private_link,
        (SELECT connection_reference FROM connections WHERE tenant_id = $1 AND name = 'Shared link') AS shared_link`,
    [tenantId, a.id, c.id, apps.source, apps.target, apps.hub]);
    return { tenantId, member, reader, network, restricted, refs, hub: apps.hub, armor: companies[0].item_number,
      prodA: prodA.id, qaA: qaA.id, north: north.id, south: south.id, definition, config, spare, alone };
  });
}

type World = Awaited<ReturnType<typeof setup>>;
let w: World;
let stranger: Person;

/** The rows the scenarios expect, by name. */
function rows() {
  const { refs } = w;
  const hubProd = `${refs.hub} prod:COMP-${w.armor}|Brest\\: North`;
  const prod = { source_environment: 'prod', target_environment: 'prod' };
  return {
    a: line('interface', { ref: refs.a, name: 'Orders', business_purpose: 'Orders', source_application: refs.source, target_application: refs.target,
      route_type: 'via_middleware', middleware_applications: refs.hub, lifecycle: 'active' }),
    c: line('interface', { ref: refs.c, business_code: 'IF-RET', name: 'Returns', business_purpose: 'Goods sent back', source_application: refs.source,
      target_application: refs.target, route_type: 'via_middleware', middleware_applications: refs.hub, lifecycle: 'active' }),
    aExtract: line('leg', { interface: refs.a, leg_type: 'extract', definition: w.definition }),
    aLoad: line('leg', { interface: refs.a, leg_type: 'load', trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' }),
    cExtract: line('leg', { interface: refs.c, leg_type: 'extract', definition: w.definition }),
    cLoad: line('leg', { interface: refs.c, leg_type: 'load', trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json', job_name: 'returns-job' }),
    definition: line('definition', { ref: w.definition, name: 'Orders extract', leg_type: 'extract', business_application: refs.source,
      middleware_application: refs.hub, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' }),
    spare: line('definition', { ref: w.spare, name: 'Spare load', leg_type: 'load', business_application: refs.target,
      middleware_application: refs.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }),
    config: line('configuration', { ref: w.config, definition: w.definition, source_deployment: `${refs.source} prod`, target_deployment: hubProd,
      ...prod, status: 'proposed' }),
    alone: line('configuration', { ref: w.alone, definition: w.definition, source_deployment: `${refs.source} qa`, target_deployment: `${refs.hub} qa`,
      source_environment: 'qa', target_environment: 'qa', status: 'proposed' }),
    prodA: line('instance', { ref: w.prodA, interface: refs.a, environment: 'prod', lifecycle: 'active' }),
    qaA: line('instance', { ref: w.qaA, interface: refs.a, name: 'QA on prod', environment: 'qa', lifecycle: 'active' }),
    north: line('instance', { ref: w.north, interface: refs.c, name: 'North', environment: 'prod', lifecycle: 'active' }),
    south: line('instance', { ref: w.south, interface: refs.c, name: 'South', environment: 'prod', lifecycle: 'active' }),
    prodExtract: line('usage', { interface: refs.a, instance: w.prodA, environment: 'prod', leg_type: 'extract', configuration: w.config, ...prod }),
    prodLoad: line('usage', { interface: refs.a, instance: w.prodA, environment: 'prod', leg_type: 'load', source_deployment: hubProd,
      target_deployment: `${refs.target} prod`, ...prod, status: 'proposed' }),
    // The QA instance's extraction is the production one: its attachment is QA, its deployments are in production.
    qaExtract: line('usage', { interface: refs.a, instance: w.qaA, environment: 'qa', leg_type: 'extract', configuration: w.config, ...prod }),
    northExtract: line('usage', { interface: refs.c, instance: w.north, environment: 'prod', leg_type: 'extract', configuration: w.config, ...prod }),
    southLoad: line('usage', { interface: refs.c, instance: w.south, environment: 'prod', leg_type: 'load', source_deployment: hubProd,
      target_deployment: `${refs.target} prod`, ...prod, status: 'proposed' }),
    sharedLink: line('link', { configuration: w.config, connection: refs.shared_link }),
    privateLink: line('link', { interface: refs.a, instance: w.prodA, leg_type: 'load', connection: refs.private_link, notes: 'Primary' }),
  };
}

async function exportRows(tenantId: string): Promise<any[]> {
  return seed(tenantId, (runner) => runner.query(`SELECT after_json FROM audit_log WHERE tenant_id = $1 AND action = 'export' ORDER BY created_at, id`, [tenantId]));
}

async function closed() {
  assert.equal(Features.INTERFACE_TARGET_MODEL, false, 'off by default');
  const before = (await exportRows(w.tenantId)).length;
  for (const person of [w.member, w.reader, w.restricted]) {
    const answer = await call('/interface-files/export', person);
    assert.deepEqual([answer.status, code(answer)], [403, 'FEATURE_DISABLED']);
  }
  // Before authentication: without a token too.
  const anonymous = await fetch(`${base}/interface-files/export`, { headers: { 'x-probe-tenant': w.tenantId } });
  assert.deepEqual([anonymous.status, (await anonymous.json()).code], [403, 'FEATURE_DISABLED']);
  assert.equal((await exportRows(w.tenantId)).length, before, 'a closed export writes no audit entry');
}

async function contents() {
  const r = rows();
  const all = await file('/interface-files/export?format=csv&language=en', w.member);
  assert.equal(all.text, csv([r.a, r.c, r.aExtract, r.aLoad, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone,
    r.prodA, r.qaA, r.north, r.south, r.prodExtract, r.prodLoad, r.qaExtract, r.northExtract, r.southLoad, r.sharedLink, r.privateLink]));
  assert.equal(all.warnings, null);
  const entry = (await exportRows(w.tenantId)).at(-1).after_json;
  assert.deepEqual([entry.resource, entry.format, entry.rows], ['interface-files', 'csv', 21]);
  // French: the language's separator.
  assert.ok((await file('/interface-files/export?language=fr', w.member)).text.startsWith('row_type;ref;interface;'));
  const workbook = await file('/interface-files/export?format=xlsx', w.member);
  assert.equal(workbook.type, XLSX_CONTENT_TYPE);
  assert.deepEqual([(await exportRows(w.tenantId)).at(-1).after_json.format, (await exportRows(w.tenantId)).at(-1).after_json.rows], ['xlsx', 21]);
}

async function filters() {
  const r = rows();
  // The QA attachment: its interface, the whole path of its instance, the shared values it reads, no unused definition.
  assert.equal((await file('/interface-files/export?environment=qa', w.member)).text,
    csv([r.a, r.aExtract, r.aLoad, r.definition, r.config, r.qaA, r.qaExtract, r.sharedLink]));
  // The list's search keeps one interface; the definitions and configurations nobody uses come with their middleware.
  const returns = `/interface-files/export?q=Returns`;
  assert.equal((await file(returns, w.member)).text,
    csv([r.c, r.cExtract, r.cLoad, r.definition, r.config, r.north, r.south, r.northExtract, r.southLoad, r.sharedLink]));
  assert.equal((await file(`${returns}&middleware_application_id=${w.hub}`, w.member)).text,
    csv([r.c, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone, r.north, r.south, r.northExtract, r.southLoad, r.sharedLink]));
  const filtered = await file(`/interface-files/export?filters=${encodeURIComponent(JSON.stringify({ name: { filterType: 'text', type: 'equals', filter: 'Orders' } }))}`, w.member);
  assert.ok(filtered.text.includes(r.a) && !filtered.text.includes(r.c), 'the list filters apply');
  for (const [query, field] of [['middleware_application_id=hub', 'middleware_application_id'], ['environment=staging', 'environment'], ['used_environment=mars', 'used_environment']]) {
    const answer = await call(`/interface-files/export?${query}`, w.member);
    assert.deepEqual([answer.status, code(answer), JSON.parse(answer.text).params?.field], [400, 'INTERFACE_QUERY_INVALID', field], query);
  }
  assert.equal((await call('/interface-files/export?format=pdf', w.member)).status, 400);
}

async function rights() {
  const r = rows();
  // Without Infrastructure: no link row, and the warning that says so.
  const reader = await file('/interface-files/export', w.reader);
  assert.equal(reader.text, csv([r.a, r.c, r.aExtract, r.aLoad, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone,
    r.prodA, r.qaA, r.north, r.south, r.prodExtract, r.prodLoad, r.qaExtract, r.northExtract, r.southLoad]));
  assert.equal(reader.warnings, '["INTERFACE_FILE_LINKS_WITHHELD"]');
  const before = (await exportRows(w.tenantId)).length;
  for (const person of [w.restricted, w.network]) assert.equal((await call('/interface-files/export', person)).status, 403);
  assert.equal(code(await call('/interface-files/export', w.restricted)), 'MODULE_RIGHT_REQUIRED');
  assert.equal((await exportRows(w.tenantId)).length, before, 'a refused export writes no audit entry');
  // Another workspace exports its own interfaces: none.
  assert.equal((await file('/interface-files/export', stranger)).text, csv([]));
}

/** A tenant of production interfaces through one shared configuration, n more of them, written directly. */
async function addVolume(tenantId: string, n: number) {
  return seed(tenantId, async (runner) => {
    let deployments = await runner.query('SELECT application_id, id FROM app_instances WHERE tenant_id = $1', [tenantId]);
    if (!deployments.length) {
      const apps = await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source'), ($1, 'Hub'), ($1, 'Target') RETURNING id, name", [tenantId]);
      for (const app of apps) await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')", [tenantId, app.id]);
      deployments = await runner.query('SELECT application_id, id FROM app_instances WHERE tenant_id = $1', [tenantId]);
      const of = (name: string) => apps.find((row: any) => row.name === name).id;
      const at = (name: string) => deployments.find((row: any) => row.application_id === of(name)).id;
      const leg = await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
        trigger_type, integration_pattern, data_format) VALUES ($1, 'Volume extract', 'extract', $2, $3, 'schedule', 'batch', 'csv') RETURNING id`, [tenantId, of('Source'), of('Hub')]);
      const config = await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, leg.id, at('Source'), at('Hub')]);
      await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Volume link'), { shared_config_id: config.id });
    }
    const v = await one(runner, `SELECT sl.business_application_id AS source, sl.middleware_application_id AS hub, sl.id AS leg, c.id AS config,
        c.source_instance_id AS source_instance, c.target_instance_id AS hub_instance, t.application_id AS target, t.id AS target_instance
      FROM interface_shared_legs sl JOIN interface_shared_configs c ON c.tenant_id = sl.tenant_id AND c.shared_leg_id = sl.id
      JOIN app_instances t ON t.tenant_id = sl.tenant_id AND t.application_id NOT IN (sl.business_application_id, sl.middleware_application_id)
      WHERE sl.tenant_id = $1`, [tenantId]);
    for (let i = 0; i < n; i++) {
      const intf = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle) VALUES ($1, $2, 'Volume', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`,
      [tenantId, `Volume ${randomUUID().slice(0, 8)}`, v.source, v.target]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, intf.id, v.hub]);
      const legs = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
        data_format, order_index, shared_leg_id) VALUES ($1, $2, 'extract', 'source', 'middleware', NULL, NULL, NULL, 1, $3),
        ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2, NULL) RETURNING id, leg_type`, [tenantId, intf.id, v.leg]);
      const path = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, intf.id]);
      const legOf = (type: string) => legs.find((row: any) => row.leg_type === type).id;
      const [load] = await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
        VALUES ($1, $2, $3, 'prod', $4, $5, $6, $7, $8, NULL), ($1, $2, $3, 'prod', $9, $6, $10, NULL, NULL, 'active') RETURNING id, shared_config_id`,
      [tenantId, intf.id, path.id, legOf('extract'), v.source_instance, v.hub_instance, v.config, v.leg, legOf('load'), v.target_instance]).then((rows: any[]) => rows.filter((row) => !row.shared_config_id));
      await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, `Load link ${i}`), { interface_binding_id: load.id });
    }
  });
}

async function volume(tenantId: string) {
  const person = await seed(tenantId, (runner) => seedPerson(runner, tenantId, { first: 'Vic', last: 'Volume' }, { applications: 'reader', infrastructure: 'reader' }));
  const counted = async () => {
    const before = queries;
    const answer = await file('/interface-files/export', person);
    return { queries: queries - before, rows: answer.text.trim().split('\n').length - 1 };
  };
  await addVolume(tenantId, 1);
  const single = await counted();
  await addVolume(tenantId, 29);
  const thirty = await counted();
  // Per interface: its row, two legs, one instance, two usages, one private link; once: a definition, a configuration, its link.
  assert.deepEqual([single.rows, thirty.rows], [7 + 3, 7 * 30 + 3]);
  assert.equal(thirty.queries, single.queries, 'as many queries for 1 and 30 interfaces');
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-files'), await createRaceTenant('interface-files-other'), await createRaceTenant('interface-files-volume')];
  try {
    w = await setup(tenants[0]);
    stranger = await seed(tenants[1], (runner) => seedPerson(runner, tenants[1], { first: 'Sam', last: 'Elsewhere' }, { applications: 'admin', infrastructure: 'admin' }));
    app = await NestFactory.create(InterfaceFilesProbeModule, { logger: false, bodyParser: false, abortOnError: false });
    app.use(...createBodyParsers());
    app.use((req: any, _res: any, next: () => void) => {
      const header = req.headers['x-probe-tenant'];
      if (header) req.tenant = { id: header, slug: 'interface-files-probe', name: 'Interface files probe' };
      next();
    });
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const scenarios: Array<[string, () => Promise<void>]> = [
      ['closed: 403 before authentication, no audit entry', closed],
      ['open: the exact file, each value on its owner, the audit entry, csv and xlsx', () => withTargetModel(true, contents)],
      ['open: the filters of the list and of the instances, unused definitions and configurations', () => withTargetModel(true, filters)],
      ['open: Infrastructure withheld, refused profiles, another workspace', () => withTargetModel(true, rights)],
      ['open: as many queries for 1 and 30 interfaces', () => withTargetModel(true, () => volume(tenants[2]))],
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
