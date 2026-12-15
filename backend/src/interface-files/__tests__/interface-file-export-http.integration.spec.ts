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
import { XLSX_CONTENT_TYPE } from '../../common/xlsx';
import { readXlsxGrid } from '../../common/xlsx/read';
import { writeXlsx } from '../../common/xlsx/write';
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
import { nameKey } from '../interface-file-classify';
import { InterfaceFileExportService } from '../interface-file-export';
import { InterfaceFilesController } from '../interface-files.controller';

// The interface file export over HTTP, with the real guards, request pipeline and export audit, on the shapes
// the commands write: two instances of one attachment, a QA instance on production deployments, a leg shared
// by two interfaces, a definition and a configuration nobody uses. The exact file, each value on its owner,
// the filters, the rights (Infrastructure, a restricted contributor, another workspace), the switch off, the
// audit entry, and as many queries for 1 and 30 interfaces. Then the check of the import: the exported file
// read back unchanged in each format, nothing written, its refusals, and two instances of one name.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-files-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;

const interfaces = new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, {} as any);

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfaceFilesController],
  providers: [
    { provide: InterfacesService, useValue: interfaces },
    InterfaceFileExportService,
    ListContextsService,
    { provide: UsersService, useFactory: () => new (UsersService as any)(dataSource.getRepository(User)) },
    { provide: PermissionsService, useFactory: () => new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)) },
    { provide: DataSource, useValue: dataSource },
    { provide: StripeConfigService, useValue: { isConfigured: () => false } },
  ],
})
class InterfaceFilesProbeModule {}

type Answer = { status: number; text: string; body: Buffer; type: string | null; warnings: string | null };
let base = '';
let queries = 0;

async function call(path: string, person: Person): Promise<Answer> {
  const token = jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' });
  const res = await fetch(`${base}${path}`, { headers: { 'x-probe-tenant': person.tenant_id, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  const body = Buffer.from(await res.arrayBuffer());
  const sheet = !!res.headers.get('content-type')?.includes('sheet');
  // The text without its byte order mark.
  const text = sheet ? '' : body.toString('utf8').replace(/^\uFEFF/, '');
  return { status: res.status, text, body, type: res.headers.get('content-type'), warnings: res.headers.get('x-csv-warnings') };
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
    const writer = await seedPerson(runner, tenantId, { first: 'Wes', last: 'Writer' }, { applications: 'member' });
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
      for (const application of [apps.hub, apps.source, apps.target]) {
        await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, application, company.id]);
      }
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
    // The values a file must keep as they are: separators, a line break, formula triggers, an integration tool.
    await run(sharing, { operation: 'update_shared_config', shared_config_id: alone, target_endpoint: 'https://hub.example/in',
      monitoring_url: 'https://monitor.example', env_notes: 'a;b', env_job_name: '=SUM(1)', integration_tool_application_id: apps.source });
    // A private usage on a leg that uses a definition: its own values, its leg still pointing at the definition.
    const tested = await run(instances, { operation: 'create_instance', interface_id: c.id, environment: 'qa', name: 'Tested',
      bindings: [{ interface_leg_id: cLeg('extract'), source_instance_id: sourceQa, target_instance_id: hubQa, source_endpoint: 'sftp://records;in',
        env_notes: 'First line\nSecond, line', trigger_details: '-', env_job_name: '=cmd', authentication_mode: 'api_key', integration_tool_application_id: apps.hub }] });
    // A restriction of the production flow to the two companies, named in another order.
    await run(instances, { operation: 'update_instance', interface_instance_id: prodA.id, company_ids: [companies[2].id, companies[0].id] });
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
    return { tenantId, member, reader, network, restricted, writer, refs, hub: apps.hub, armor: companies[0].item_number,
      brest: companies[2].item_number, tested: tested.id, prodA: prodA.id, qaA: qaA.id, north: north.id, south: south.id, definition, config, spare, alone };
  });
}

type World = Awaited<ReturnType<typeof setup>>;
let w: World;
let stranger: Person;
/** An application of the other workspace. */
let foreign = '';

/** The rows the scenarios expect, by name. */
function rows() {
  const { refs } = w;
  const hubProd = `${refs.hub} prod:COMP-${w.armor}|Brest\\: North`;
  const prod = { source_environment: 'prod', target_environment: 'prod' };
  // A shared usage repeats the deployments of its configuration.
  const shared = { configuration: w.config, source_deployment: `${refs.source} prod`, target_deployment: hubProd, ...prod };
  const qa = { source_deployment: `${refs.source} qa`, target_deployment: `${refs.hub} qa`, source_environment: 'qa', target_environment: 'qa' };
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
    // A formula trigger is written behind the apostrophe of the formula guard.
    alone: line('configuration', { ref: w.alone, definition: w.definition, ...qa, target_endpoint: 'https://hub.example/in', env_job_name: "'=SUM(1)",
      monitoring_url: 'https://monitor.example', env_notes: 'a;b', status: 'proposed', integration_tool: refs.source }),
    prodA: line('instance', { ref: w.prodA, interface: refs.a, environment: 'prod', lifecycle: 'active', companies: `COMP-${w.armor}|COMP-${w.brest}` }),
    qaA: line('instance', { ref: w.qaA, interface: refs.a, name: 'QA on prod', environment: 'qa', lifecycle: 'active' }),
    north: line('instance', { ref: w.north, interface: refs.c, name: 'North', environment: 'prod', lifecycle: 'active' }),
    south: line('instance', { ref: w.south, interface: refs.c, name: 'South', environment: 'prod', lifecycle: 'active' }),
    tested: line('instance', { ref: w.tested, interface: refs.c, name: 'Tested', environment: 'qa', lifecycle: 'active' }),
    prodExtract: line('usage', { interface: refs.a, instance: w.prodA, environment: 'prod', leg_type: 'extract', ...shared }),
    prodLoad: line('usage', { interface: refs.a, instance: w.prodA, environment: 'prod', leg_type: 'load', source_deployment: hubProd,
      target_deployment: `${refs.target} prod`, ...prod, status: 'proposed' }),
    // The QA instance's extraction is the production one: its attachment is QA, its deployments are in production.
    qaExtract: line('usage', { interface: refs.a, instance: w.qaA, environment: 'qa', leg_type: 'extract', ...shared }),
    northExtract: line('usage', { interface: refs.c, instance: w.north, environment: 'prod', leg_type: 'extract', ...shared }),
    southLoad: line('usage', { interface: refs.c, instance: w.south, environment: 'prod', leg_type: 'load', source_deployment: hubProd,
      target_deployment: `${refs.target} prod`, ...prod, status: 'proposed' }),
    testedExtract: line('usage', { interface: refs.c, instance: w.tested, environment: 'qa', leg_type: 'extract', ...qa,
      source_endpoint: 'sftp://records;in', trigger_details: "'-", env_job_name: "'=cmd", authentication_mode: 'api_key', env_notes: '"First line\nSecond, line"',
      status: 'proposed', integration_tool: refs.hub }),
    sharedLink: line('link', { configuration: w.config, connection: refs.shared_link }),
    privateLink: line('link', { interface: refs.a, instance: w.prodA, leg_type: 'load', connection: refs.private_link, notes: 'Primary' }),
  };
}

/**
 * The export entries of the workspace whose stored query is `query`. A route that answers itself (`@Res()`) sends its
 * file before its transaction commits: with `wanted`, wait up to 2 s for that many entries.
 */
async function exportEntries(query: Record<string, string>, wanted = 0): Promise<any[]> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const rows: any[] = await seed(w.tenantId, (runner) => runner.query(
      `SELECT after_json FROM audit_log WHERE tenant_id = $1 AND action = 'export' ORDER BY created_at, id`, [w.tenantId]));
    const found = rows.map((row) => row.after_json).filter((entry) => isDeepStrictEqual(entry.query, query));
    if (found.length >= wanted || Date.now() > deadline) return found;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function upload(path: string, person: Person | null, content: Buffer | string, filename = 'interfaces.csv'): Promise<{ status: number; body: any }> {
  const form = new FormData();
  form.append('file', new Blob([typeof content === 'string' ? content : new Uint8Array(content)]), filename);
  const headers: Record<string, string> = { 'x-probe-tenant': person?.tenant_id ?? w.tenantId };
  if (person) headers.authorization = `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}`;
  const res = await fetch(`${base}${path}`, { method: 'POST', body: form, headers, signal: AbortSignal.timeout(15_000) });
  return { status: res.status, body: await res.json() };
}
const check = (total: number, counts: { inserted?: number; updated?: number; unchanged?: number }, errors: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  status: 201, body: { ok: errors.length === 0, dryRun: true, total, inserted: 0, updated: 0, unchanged: 0, ...counts, errors, warnings: [], matched: [],
    notices: { dates: null, amounts: null }, ...extra } });

const TABLES = ['interfaces', 'interface_legs', 'interface_middleware_applications', 'interface_instances', 'interface_instance_companies',
  'interface_bindings', 'interface_shared_legs', 'interface_shared_configs', 'interface_connection_links', 'app_instances'];
/** What a check must leave as it is: the rows of the interface tables, and the audit entries other than the exports (written after their answer). */
async function stored(tenantId: string) {
  return seed(tenantId, (runner) => one(runner, `SELECT ${TABLES.map((table) => `(SELECT count(*) FROM ${table} WHERE tenant_id = $1) AS ${table}`).join(', ')},
    (SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action <> 'export') AS audit,
    (SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'import') AS imports`, [tenantId]));
}

async function closed() {
  assert.equal(Features.INTERFACE_TARGET_MODEL, false, 'off by default');
  for (const person of [w.member, w.reader, w.restricted]) {
    const answer = await call('/interface-files/export?probe=closed', person);
    assert.deepEqual([answer.status, code(answer)], [403, 'FEATURE_DISABLED']);
  }
  // Before authentication: without a token too.
  const anonymous = await fetch(`${base}/interface-files/export?probe=closed`, { headers: { 'x-probe-tenant': w.tenantId } });
  assert.deepEqual([anonymous.status, (await anonymous.json()).code], [403, 'FEATURE_DISABLED']);
  assert.deepEqual(await exportEntries({ probe: 'closed' }), [], 'a closed export writes no audit entry');
  for (const person of [w.member, null]) assert.deepEqual(await upload('/interface-files/import', person, csv([])).then((a) => [a.status, a.body.code]), [403, 'FEATURE_DISABLED']);
}

async function contents() {
  const r = rows();
  const everything = [r.a, r.c, r.aExtract, r.aLoad, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone,
    r.prodA, r.qaA, r.north, r.south, r.tested, r.prodExtract, r.prodLoad, r.qaExtract, r.northExtract, r.southLoad, r.testedExtract];
  const all = await file('/interface-files/export?format=csv&language=en', w.member);
  assert.equal(all.text, csv([...everything, r.sharedLink, r.privateLink]));
  assert.equal(all.warnings, null);
  const [entry] = await exportEntries({ format: 'csv', language: 'en' }, 1);
  assert.deepEqual([entry?.resource, entry?.format, entry?.rows], ['interface-files', 'csv', 23]);
  // French: the language's separator; a value holding it is quoted.
  const french = (await file('/interface-files/export?language=fr', w.member)).text;
  assert.ok(french.startsWith('row_type;ref;interface;') && french.includes(';"a;b";'));
  // The workbook holds the same cells, the formula triggers behind the same apostrophe.
  const workbook = await file('/interface-files/export?format=xlsx', w.member);
  assert.equal(workbook.type, XLSX_CONTENT_TYPE);
  const [book] = await exportEntries({ format: 'xlsx' }, 1);
  assert.deepEqual([book?.format, book?.rows], ['xlsx', 23]);
  const grid = readXlsxGrid(workbook.body).rows.map((row) => INTERFACE_FILE_HEADERS.map((_, i) => {
    const cell = row[i];
    return !cell || cell.kind === 'empty' ? '' : cell.kind === 'text' || cell.kind === 'number' ? cell.value : cell.iso;
  }));
  assert.deepEqual([grid.length, grid[0]], [24, [...INTERFACE_FILE_HEADERS]]);
  const cells = (rowType: string, ref: string) => Object.fromEntries(INTERFACE_FILE_HEADERS.map((column, i) => [column,
    grid.find((row) => row[0] === rowType && (row[1] === ref || row[20] === ref))![i]]).filter(([, value]) => value !== ''));
  assert.deepEqual(cells('usage', w.tested), { row_type: 'usage', interface: w.refs.c, instance: w.tested, environment: 'qa', leg_type: 'extract',
    source_deployment: `${w.refs.source} qa`, target_deployment: `${w.refs.hub} qa`, source_environment: 'qa', target_environment: 'qa',
    source_endpoint: 'sftp://records;in', trigger_details: "'-", env_job_name: "'=cmd", authentication_mode: 'api_key', env_notes: 'First line\nSecond, line',
    status: 'proposed', integration_tool: w.refs.hub });
  assert.deepEqual(cells('configuration', w.alone).env_job_name, "'=SUM(1)");
}

async function filters() {
  const r = rows();
  // The QA attachment: its interfaces, the whole path of each instance, the shared values they read, no unused definition.
  assert.equal((await file('/interface-files/export?environment=qa', w.member)).text,
    csv([r.a, r.c, r.aExtract, r.aLoad, r.cExtract, r.cLoad, r.definition, r.config, r.qaA, r.tested, r.qaExtract, r.testedExtract, r.sharedLink]));
  assert.equal((await exportEntries({ environment: 'qa' }, 1)).length, 1, 'the audit entry keeps the filters');
  // The list's search keeps one interface; the definitions and configurations nobody uses come with their middleware.
  const returns = '/interface-files/export?q=Returns';
  const searched = csv([r.c, r.cExtract, r.cLoad, r.definition, r.config, r.north, r.south, r.tested, r.northExtract, r.southLoad, r.testedExtract, r.sharedLink]);
  assert.equal((await file(returns, w.member)).text, searched);
  assert.equal((await file(`${returns}&middleware_application_id=${w.hub}`, w.member)).text,
    csv([r.c, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone, r.north, r.south, r.tested, r.northExtract, r.southLoad,
      r.testedExtract, r.sharedLink]));
  const model = JSON.stringify({ name: { filterType: 'text', type: 'equals', filter: 'Orders' } });
  const filtered = await file(`/interface-files/export?filters=${encodeURIComponent(model)}`, w.member);
  assert.ok(filtered.text.includes(r.a) && !filtered.text.includes(r.c), 'the list filters apply');
  assert.equal((await exportEntries({ filters: model }, 1)).length, 1);
  // Ids of another workspace: nothing of it. A middleware of another workspace is not found, as an unknown one.
  const theirs = await call(`${returns}&middleware_application_id=${foreign}`, w.member);
  const unknown = await call(`${returns}&middleware_application_id=${randomUUID()}`, w.member);
  assert.deepEqual([theirs.status, theirs.text], [404, unknown.text]);
  assert.equal(JSON.parse(theirs.text).message, 'Application not found');
  assert.equal((await file(`/interface-files/export?application_id=${foreign}`, w.member)).text, csv([]));
  const foreignModel = JSON.stringify({ business_process_id: { filterType: 'text', type: 'equals', filter: foreign } });
  assert.equal((await file(`/interface-files/export?filters=${encodeURIComponent(foreignModel)}`, w.member)).text, csv([]));
  for (const [query, field] of [['middleware_application_id=hub', 'middleware_application_id'], ['environment=staging', 'environment'], ['used_environment=mars', 'used_environment']]) {
    const answer = await call(`/interface-files/export?${query}`, w.member);
    assert.deepEqual([answer.status, code(answer), JSON.parse(answer.text).params?.field], [400, 'INTERFACE_QUERY_INVALID', field], query);
  }
  assert.equal((await call('/interface-files/export?format=pdf', w.member)).status, 400);
  assert.equal((await call('/interface-files/export?language=it', w.member)).status, 400);
  // A refused export is rolled back with its audit entry.
  assert.deepEqual(await exportEntries({ environment: 'staging' }), [], 'a refused export writes no audit entry');
}

async function rights() {
  const r = rows();
  // Without Infrastructure: no link row, and the warning that says so.
  const reader = await file('/interface-files/export', w.reader);
  assert.equal(reader.text, csv([r.a, r.c, r.aExtract, r.aLoad, r.cExtract, r.cLoad, r.definition, r.spare, r.config, r.alone,
    r.prodA, r.qaA, r.north, r.south, r.tested, r.prodExtract, r.prodLoad, r.qaExtract, r.northExtract, r.southLoad, r.testedExtract]));
  assert.equal(reader.warnings, '["INTERFACE_FILE_LINKS_WITHHELD"]');
  for (const person of [w.restricted, w.network]) assert.equal((await call('/interface-files/export?probe=refused', person)).status, 403);
  assert.equal(code(await call('/interface-files/export?probe=refused', w.restricted)), 'MODULE_RIGHT_REQUIRED');
  assert.deepEqual(await exportEntries({ probe: 'refused' }), [], 'a refused export writes no audit entry');
  // Another workspace exports its own interfaces: none.
  assert.equal((await file('/interface-files/export', stranger)).text, csv([]));
}

/**
 * The ceiling of the file, lowered by the service's own parameter: the 17 rows of interfaces, legs, instances and
 * usages are counted before the shared values, deployments and links are read; the 23rd row comes with the links.
 */
async function size() {
  const service = new InterfaceFileExportService(interfaces);
  const reader = { tenantId: w.tenantId, userId: w.member.id, isAdmin: false, permissions: { applications: 'member', infrastructure: 'reader' } } as any;
  const counted = async (max?: number) => {
    const before = queries;
    try {
      const done = await seed(w.tenantId, (runner) => service.exportInterfaceFile(runner.manager, reader, {}, 'en', 'csv', max));
      return { rows: done.rows, code: null, max: null, queries: queries - before };
    } catch (error: any) {
      const body = error?.getResponse?.();
      if (!body?.code) throw error;
      return { rows: null, code: body.code, max: body.params?.max, queries: queries - before };
    }
  };
  const early = await counted(16);
  const late = await counted(22);
  assert.deepEqual([early.code, early.max, late.code, late.max], ['INTERFACE_FILE_TOO_LARGE', '16', 'INTERFACE_FILE_TOO_LARGE', '22']);
  assert.ok(early.queries + 4 < late.queries, `refused before the shared values are read: ${early.queries} then ${late.queries} queries`);
  assert.deepEqual([(await counted(23)).rows, (await counted()).rows], [23, 23]);
}

/** The exported file read back as it is: each row unchanged, in each format, and nothing written. */
async function reimport() {
  const before = await stored(w.tenantId);
  for (const [query, language, filename] of [['format=csv&language=en', 'en', 'interfaces.csv'], ['format=csv&language=fr', 'fr', 'interfaces.csv'],
    ['format=xlsx&language=fr', 'fr', 'interfaces.xlsx']]) {
    const exported = await file(`/interface-files/export?${query}`, w.member);
    assert.deepEqual(await upload(`/interface-files/import?language=${language}`, w.member, exported.body, filename), check(23, { unchanged: 23 }), query);
  }
  assert.deepEqual(await stored(w.tenantId), before, 'a check writes nothing');
}

/** The refusals of the check: the load, the rights, the ids of another workspace; a check that creates writes nothing either. */
async function refusals() {
  const before = await stored(w.tenantId);
  const created = csv([line('instance', { ref: '#dev', interface: w.refs.a, environment: 'dev' })]);
  assert.deepEqual(await upload('/interface-files/import?dryRun=true', w.member, created), check(1, { inserted: 1 }));
  const load = await upload('/interface-files/import?dryRun=false', w.member, created);
  assert.deepEqual([load.status, load.body.code], [400, 'INTERFACE_FILE_LOAD_UNAVAILABLE']);
  for (const person of [w.reader, w.restricted, w.network]) assert.equal((await upload('/interface-files/import', person, created)).status, 403);
  assert.equal((await upload('/interface-files/import', w.restricted, created)).body.code, 'MODULE_RIGHT_REQUIRED');
  assert.deepEqual(await stored(w.tenantId), before, 'nothing written, no import entry');
  // Another workspace reads the ids of this one: not found, and nothing more said.
  const elsewhere = await upload('/interface-files/import', stranger, csv([line('instance', { ref: w.prodA, interface: w.refs.a, environment: 'prod' })]));
  assert.deepEqual(elsewhere, check(1, {}, [{ row: 2, column: 'ref', code: 'INTERFACE_FILE_NOT_FOUND', message: `"${w.prodA}" was not found.`,
    params: { column: 'ref', value: w.prodA } }]));
}

/** The answer: an update with its columns, a record taken over, an instance a usage creates, announced. */
async function answerShape() {
  const hubProd = `${w.refs.hub} prod:COMP-${w.armor}|Brest\\: North`;
  const answer = await upload('/interface-files/import', w.member, csv([
    line('interface', { ref: w.refs.a, name: 'Orders renamed' }),
    line('instance', { ref: '#south', interface: w.refs.c, name: 'South', environment: 'prod' }),
    line('usage', { interface: w.refs.c, environment: 'dev', leg_type: 'load', source_deployment: hubProd, target_deployment: `${w.refs.target} prod` }),
  ]));
  assert.deepEqual(answer, check(3, { inserted: 2, updated: 1, unchanged: 1 }, [], {
    warnings: [{ row: 4, column: 'instance', code: 'INTERFACE_FILE_INSTANCE_CREATED', message: `An instance of ${w.refs.c} in dev will be created for this usage.`,
      params: { interface: w.refs.c, environment: 'dev' } }],
    matched: [{ row: 3, type: 'instance', ref: w.south }], updates: [{ row: 2, ref: w.refs.a, name: 'Orders', fields: ['name'] }], updatesTotal: 1 }));
  // A workbook of two sheets: the first is read, and the answer says so.
  const cells = { row_type: 'instance', ref: w.prodA, interface: w.refs.a, environment: 'prod' } as Record<string, string>;
  const book = writeXlsx({ language: 'en', sheets: [{ name: 'Interfaces', headers: INTERFACE_FILE_HEADERS, rows: [INTERFACE_FILE_HEADERS.map((column) => cells[column] ?? '')] },
    { name: 'Notes', headers: ['note'], rows: [] }] });
  assert.deepEqual(await upload('/interface-files/import', w.member, book, 'interfaces.xlsx'),
    check(1, { unchanged: 1 }, [], { notices: { dates: null, amounts: null, firstSheetOnly: 'Interfaces' } }));
  // Natural keys compare names as SQL does: outer spaces only, then lower case.
  const samples = [' Orders ', '\tOrders', 'Orders\u00a0', '  Café  Bar '];
  const keys = await seed(w.tenantId, (runner) => runner.query('SELECT lower(btrim(x)) AS k FROM unnest($1::text[]) WITH ORDINALITY AS t(x, n) ORDER BY n', [samples]));
  assert.deepEqual(keys.map((row: any) => row.k), samples.map(nameKey));
}

/** Without Infrastructure, link rows are refused alike: an existing connection and an absent one, a right note and a wrong one. */
async function linksWithheld() {
  const r = rows();
  const lines = [r.privateLink, r.privateLink.replace(w.refs.private_link, 'CONN-99999'), r.privateLink.replace('Primary', 'Guess'), r.sharedLink];
  const writer = await upload('/interface-files/import', w.writer, csv(lines));
  assert.deepEqual(writer.body.errors.map((error: any) => ({ ...error, row: 0 })), lines.map(() => ({ row: 0, code: 'INTERFACE_FILE_LINK_RIGHT_REQUIRED',
    message: 'Network links need the Infrastructure read right.', params: {} })));
  // With it, the same rows say what they find.
  const member = await upload('/interface-files/import', w.member, csv([lines[0], lines[1], lines[3]]));
  assert.deepEqual([member.body.errors.map((error: any) => error.code), member.body.unchanged], [['INTERFACE_FILE_NOT_FOUND'], 2]);
  assert.equal((await upload('/interface-files/import', w.member, csv([lines[2]]))).body.updated, 1);
}

/**
 * A middleware without reference: the export leaves the cell blank. And a business code that is the reference of another
 * interface: the reference the export writes still names its own interface. The file reads back unchanged.
 */
async function middlewareWithoutReference() {
  await seed(w.tenantId, async (runner) => {
    const app = await one(runner, "INSERT INTO applications (tenant_id, name) VALUES ($1, 'Unnumbered hub') RETURNING id", [w.tenantId]);
    await runner.query('UPDATE applications SET sequential_id = NULL WHERE tenant_id = $1 AND id = $2', [w.tenantId, app.id]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
      SELECT tenant_id, id, $2 FROM interfaces WHERE tenant_id = $1 AND interface_reference = $3`, [w.tenantId, app.id, w.refs.c]);
    await runner.query('UPDATE interfaces SET interface_id = $3 WHERE tenant_id = $1 AND interface_reference = $2', [w.tenantId, w.refs.c, w.refs.a]);
  });
  const exported = await file('/interface-files/export', w.member);
  const row = exported.text.split('\n').find((text) => text.startsWith(`interface,${w.refs.c},`))!.split(',');
  assert.deepEqual([row[INTERFACE_FILE_HEADERS.indexOf('middleware_applications')], row[INTERFACE_FILE_HEADERS.indexOf('route_type')]], ['', 'via_middleware']);
  assert.ok(exported.text.includes(`interface,${w.refs.c},,${w.refs.a},Returns,`), 'the code of the second interface is the reference of the first');
  // The 23 rows of the reimport, and the instance of the homonyms.
  assert.deepEqual(await upload('/interface-files/import', w.member, exported.body), check(24, { unchanged: 24 }));
}

/** Two production instances of one name, written by hand without their ids: both rows ambiguous, nothing else. */
async function homonyms() {
  const twin = await seed(w.tenantId, async (runner) => (await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
    SELECT tenant_id, interface_id, environment, name, lifecycle FROM interface_instances WHERE tenant_id = $1 AND id = $2 RETURNING id`, [w.tenantId, w.north])).id);
  const rowOf = (label: string) => line('instance', { ref: label, interface: w.refs.c, name: 'North', environment: 'prod' });
  const answer = await upload('/interface-files/import', w.member, csv([rowOf('#one'), rowOf('#two')]));
  assert.deepEqual(answer.body.errors.map((error: any) => [error.row, error.code, error.params.candidates.split(', ').sort().join()]),
    [2, 3].map((row) => [row, 'INTERFACE_FILE_AMBIGUOUS', [w.north, twin].sort().join()]));
  assert.deepEqual(answer, check(2, {}, answer.body.errors));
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
  const rights = { applications: 'member', infrastructure: 'reader' } as const;
  const person = await seed(tenantId, (runner) => seedPerson(runner, tenantId, { first: 'Vic', last: 'Volume' }, rights));
  const counted = async () => {
    const before = queries;
    const answer = await file('/interface-files/export', person);
    return { queries: queries - before, rows: answer.text.trim().split('\n').length - 1 };
  };
  // The file to check comes from the service: an export over HTTP writes its audit entry after its answer.
  const checked = async () => {
    const reader = { tenantId, userId: person.id, isAdmin: false, permissions: rights } as any;
    const { content, rows } = await seed(tenantId, (runner) => new InterfaceFileExportService(interfaces).exportInterfaceFile(runner.manager, reader, {}, 'en', 'csv'));
    const before = queries;
    const answer = await upload('/interface-files/import', person, content);
    assert.deepEqual(answer, check(rows, { unchanged: rows }));
    return queries - before;
  };
  await addVolume(tenantId, 1);
  const singleCheck = await checked();
  const single = await counted();
  await addVolume(tenantId, 29);
  await seed(tenantId, async (runner) => {
    for (let tries = 0; Number((await one(runner, "SELECT count(*) AS n FROM audit_log WHERE tenant_id = $1 AND action = 'export'", [tenantId])).n) < 1; tries++) {
      assert.ok(tries < 80, 'the export entry is written');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  });
  const thirtyCheck = await checked();
  const thirty = await counted();
  // Per interface: its row, two legs, one instance, two usages, one private link; once: a definition, a configuration, its link.
  assert.deepEqual([single.rows, thirty.rows], [7 + 3, 7 * 30 + 3]);
  assert.equal(thirty.queries, single.queries, 'as many queries for 1 and 30 interfaces');
  assert.equal(thirtyCheck, singleCheck, 'as many queries to check 1 and 30 interfaces');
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
    foreign = await seed(tenants[1], async (runner) => (await one(runner, "INSERT INTO applications (tenant_id, name) VALUES ($1, 'Elsewhere') RETURNING id", [tenants[1]])).id);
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
      ['open: the exact file, each value on its owner, the audit entry, csv and the workbook read back', () => withTargetModel(true, contents)],
      ['open: the filters of the list and of the instances, unused definitions and configurations, ids of another workspace', () => withTargetModel(true, filters)],
      ['open: Infrastructure withheld, refused profiles, another workspace', () => withTargetModel(true, rights)],
      ['open: too many rows refused before the shared values are read, and after the links', () => withTargetModel(true, size)],
      ['open: the exported file checked back unchanged, csv, French and the workbook, nothing written', () => withTargetModel(true, reimport)],
      ['open: the check refuses the load, the rights and the ids of another workspace', () => withTargetModel(true, refusals)],
      ['open: the answer of a check, a workbook of two sheets, names compared as SQL does', () => withTargetModel(true, answerShape)],
      ['open: link rows without Infrastructure', () => withTargetModel(true, linksWithheld)],
      ['open: as many queries for 1 and 30 interfaces, to export and to check', () => withTargetModel(true, () => volume(tenants[2]))],
      ['open: two instances of one name written by hand are both ambiguous', () => withTargetModel(true, homonyms)],
      ['open: a middleware without reference and a business code that is another reference, read back unchanged', () => withTargetModel(true, middlewareWithoutReference)],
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
