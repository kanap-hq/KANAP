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
import { InterfaceFileLoadService } from '../interface-file-load';
import { InterfaceFilesController } from '../interface-files.controller';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';

// The interface file export over HTTP, with the real guards, request pipeline and export audit, on the shapes
// the commands write: two instances of one attachment, a QA instance on production deployments, a leg shared
// by two interfaces, a definition and a configuration nobody uses. The exact file, each value on its owner,
// the filters, the rights (Infrastructure, a restricted contributor, another workspace), the
// audit entry, and as many queries for 1 and 30 interfaces. Then the check of the import: the exported file
// read back unchanged in each format, nothing written, its refusals, and two instances of one name.

process.env.JWT_SECRET = process.env.JWT_SECRET || `interface-files-${randomUUID()}`;
process.env.RATE_LIMIT_ENABLED = 'false';

const m = dataSource.manager;
const audit = new AuditService(dataSource.getRepository(AuditLog));
const settings = new ItOpsSettingsService(dataSource.getRepository(Tenant), dataSource.getRepository(Location), audit);
const fixtures = services(m);
// The interface documents are not under test: a creation and a rename go without them.
Object.assign((fixtures.crud as any).integratedDocuments, { provisionForInterface: async () => undefined, syncTitles: async () => undefined });
const repos = [m.getRepository(InterfaceEntity), m.getRepository(InterfaceLeg), m.getRepository(InterfaceMiddlewareApplication),
  m.getRepository(Application), m.getRepository(InterfaceBinding)] as const;

const interfaces = new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, {} as any);

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }])],
  controllers: [InterfaceFilesController],
  providers: [
    { provide: InterfacesService, useValue: interfaces },
    InterfaceFileExportService,
    InterfaceFileLoadService,
    { provide: InterfaceInstanceCommandsService, useValue: new InterfaceInstanceCommandsService(settings) },
    { provide: InterfaceSharingCommandsService, useValue: new InterfaceSharingCommandsService(settings) },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    { provide: ItOpsSettingsService, useValue: settings },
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
    a: line('interface', { ref: refs.a, name: 'Orders', business_purpose: 'Orders', data_category: 'operational', source_application: refs.source, target_application: refs.target,
      route_type: 'via_middleware', middleware_applications: refs.hub, lifecycle: 'active' }),
    c: line('interface', { ref: refs.c, business_code: 'IF-RET', name: 'Returns', business_purpose: 'Goods sent back', data_category: 'operational', source_application: refs.source,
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
    prodA: line('instance', { ref: w.prodA, interface: refs.a, environment: 'prod', lifecycle: 'proposed', companies: `COMP-${w.armor}|COMP-${w.brest}` }),
    qaA: line('instance', { ref: w.qaA, interface: refs.a, name: 'QA on prod', environment: 'qa', lifecycle: 'proposed' }),
    north: line('instance', { ref: w.north, interface: refs.c, name: 'North', environment: 'prod', lifecycle: 'proposed' }),
    south: line('instance', { ref: w.south, interface: refs.c, name: 'South', environment: 'prod', lifecycle: 'proposed' }),
    tested: line('instance', { ref: w.tested, interface: refs.c, name: 'Tested', environment: 'qa', lifecycle: 'proposed' }),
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

/** The fingerprint of the last answer; the answer carries `FINGERPRINT` in its place. */
let fingerprint = '';
const FINGERPRINT = '<fingerprint>';
/** `content` null sends the form without a file. */
async function upload(path: string, person: Person | null, content: Buffer | string | null, filename = 'interfaces.csv', fields: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const form = new FormData();
  if (content !== null) form.append('file', new Blob([typeof content === 'string' ? content : new Uint8Array(content)]), filename);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  const headers: Record<string, string> = { 'x-probe-tenant': person?.tenant_id ?? w.tenantId };
  if (person) headers.authorization = `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}`;
  const res = await fetch(`${base}${path}`, { method: 'POST', body: form, headers, signal: AbortSignal.timeout(600_000) });
  const body = await res.json();
  for (const answer of [body, body?.preview]) {
    if (typeof answer?.fingerprint === 'string' && /^[0-9a-f]{32}$/.test(answer.fingerprint)) [fingerprint, answer.fingerprint] = [answer.fingerprint, FINGERPRINT];
  }
  return { status: res.status, body };
}
const check = (total: number, counts: { inserted?: number; updated?: number; unchanged?: number }, errors: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  status: 201, body: { ok: errors.length === 0, dryRun: true, total, inserted: 0, updated: 0, unchanged: 0, ...counts, errors, warnings: [], matched: [],
    notices: { dates: null, amounts: null }, gaps: [], requires_confirmation: false, fingerprint: FINGERPRINT, ...extra } });

const TABLES = ['interfaces', 'interface_legs', 'interface_middleware_applications', 'interface_instances', 'interface_instance_companies',
  'interface_bindings', 'interface_shared_legs', 'interface_shared_configs', 'interface_connection_links', 'app_instances'];
/** What a check must leave as it is: the rows of the interface tables, and the audit entries other than the exports (written after their answer). */
async function stored(tenantId: string) {
  return seed(tenantId, (runner) => one(runner, `SELECT ${TABLES.map((table) => `(SELECT count(*) FROM ${table} WHERE tenant_id = $1) AS ${table}`).join(', ')},
    (SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action <> 'export') AS audit,
    (SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'import') AS imports`, [tenantId]));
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
    grid.find((row) => row[0] === rowType && (row[1] === ref || row[INTERFACE_FILE_HEADERS.indexOf('instance')] === ref))![i]]).filter(([, value]) => value !== ''));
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

/** The refusals of the check: a command refused on its row, the rights, the ids of another workspace; a check that creates writes nothing either. */
async function refusals() {
  const before = await stored(w.tenantId);
  const created = csv([line('instance', { ref: '#dev', interface: w.refs.a, environment: 'dev' })]);
  const refused = [{ row: 2, code: 'INTERFACE_INSTANCE_BINDING_REQUIRED', message: 'A flow needs at least one binding.', params: {} }];
  assert.deepEqual(await upload('/interface-files/import?dryRun=true', w.member, created), check(1, {}, refused));
  const load = await upload('/interface-files/import?dryRun=false', w.member, created);
  assert.deepEqual(load, { status: 400, body: { ...check(1, {}, refused).body, dryRun: false } });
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
    matched: [{ row: 3, type: 'instance', ref: w.south }], updates: [{ row: 2, ref: w.refs.a, name: 'Orders', fields: ['name'] }], updatesTotal: 1,
    // The dev instance the usage creates uses production deployments: a gap to confirm.
    gaps: [{ row: 4, code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', operation: 'create_instance', environments: [{ source_environment: 'prod', target_environment: 'prod',
      cross_environment: false, outside_interface_instance_environment: true }], instance: { name: null, environment: 'dev' } }], requires_confirmation: true }));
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
  assert.deepEqual((await upload('/interface-files/import', w.member, csv([lines[2]]))).body.errors.map((error: any) => [error.code, error.column]),
    [['INTERFACE_FILE_LINK_NOTES_FIXED', 'notes']]);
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

async function compatibleClient() {
  const url = '/interface-files/export';
  const checkFile = '/interface-files/import?file_version=auto';
  const legacy = await file(url, w.member);
  assert.equal((await file(url + '?file_version=auto', w.member)).text, legacy.text);
  assert.equal((await call(url + '?file_version=3', w.member)).status, 400);
  await seed(w.tenantId, runner => runner.query(
    `UPDATE interface_legs l SET flow_label='Requests', target_application_id=i.target_application_id, sources_confirmed=false
       FROM interfaces i WHERE l.tenant_id=$1 AND i.tenant_id=$1 AND i.id=l.interface_id AND i.interface_reference=$2 AND l.leg_type='load'`,
    [w.tenantId, w.refs.a]));
  const before = await stored(w.tenantId);
  assert.equal((await call(url, w.member)).status, 409);
  assert.equal((await upload(checkFile + '&dryRun=false', w.member, legacy.body)).status, 409);
  for (const format of ['csv', 'xlsx']) {
    const current = await file(url + '?file_version=auto&format=' + format, w.member);
    const filename = 'interfaces.' + format;
    const preview = await upload(checkFile, w.member, current.body, filename);
    assert.equal(preview.status, 201);
    assert.equal(preview.body.unchanged, preview.body.total);
    const [entry] = await exportEntries({ file_version: 'auto', format }, 1);
    assert.deepEqual([entry?.resource, entry?.format, entry?.rows], ['interface-files', format, preview.body.total]);
    assert.equal((await upload('/interface-files/import', w.member, current.body, filename)).status, 409);
    assert.equal((await upload(checkFile, w.reader, current.body, filename)).status, 403);
    assert.equal((await upload(checkFile, stranger, current.body, filename)).status, 409);
    assert.equal((await upload(checkFile, w.writer, current.body, filename)).body.code, 'INTERFACE_FILE_LINK_RIGHT_REQUIRED');
    if (format === 'csv') {
      assert.ok(!current.text.includes('sources_confirmed'));
      const withheld = await file(url + '?file_version=2', w.writer);
      assert.deepEqual(JSON.parse(withheld.warnings!), ['INTERFACE_FILE_LINKS_WITHHELD']);
      assert.ok(!withheld.text.includes(w.refs.shared_link));
      assert.equal((await upload(checkFile, w.writer, withheld.body)).body.ok, true);
      const changed = current.text.replace('First line', 'Updated');
      assert.notEqual(changed, current.text);
      assert.equal((await upload(checkFile + '&dryRun=false', w.member, changed)).status, 409);
    }
  }
  assert.deepEqual(await stored(w.tenantId), before);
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

// The load ------------------------------------------------------------------------------------------------

/** A transaction of another connection, in the workspace. */
async function holder(tenantId: string): Promise<QueryRunner> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  await runner.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
  return runner;
}
/** The lock waits of the given kinds in this database, once `want` of them are there or after 15 s. */
async function waiters(kinds: string[], want: number): Promise<number> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const [row] = await dataSource.query(`SELECT count(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
      WHERE NOT l.granted AND l.locktype = ANY($1) AND a.datname = current_database()`, [kinds]);
    if (row.n >= want || Date.now() > deadline) return row.n;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const IMPORT = '/interface-files/import';
const LOAD = '/interface-files/import?dryRun=false';
/** A check, then its load on the check's fingerprint. */
async function checkThenLoad(person: Person, content: string | Buffer, filename = 'interfaces.csv') {
  const checked = await upload(IMPORT, person, content, filename);
  const shown = fingerprint;
  const loaded = await upload(LOAD, person, content, filename, { fingerprint: shown });
  return { checked, loaded, shown };
}

/** A new interface through the hub, written by hand with labels: its three legs, a definition, a configuration, an instance, two usages, two links. */
function handWritten(code = 'IF-NEW') {
  const { refs } = w;
  const hubProd = `${refs.hub} prod:COMP-${w.armor}|Brest\\: North`;
  const values = { trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' };
  return csv([
    line('interface', { ref: '#new', business_code: code, name: `New ${code}`, business_purpose: 'New orders', interface_type: 'supplier',
      source_application: refs.source, target_application: refs.target, route_type: 'via_middleware', middleware_applications: refs.hub }),
    line('definition', { ref: `#def-${code}`, name: `Extract ${code}`, leg_type: 'extract', business_application: refs.source, middleware_application: refs.hub, ...values }),
    line('leg', { interface: '#new', leg_type: 'extract', definition: `#def-${code}` }),
    line('leg', { interface: '#new', leg_type: 'load', ...values, job_name: 'new-job' }),
    line('configuration', { ref: '#cfg', definition: `#def-${code}`, source_deployment: `${refs.source} prod`, target_deployment: hubProd }),
    line('instance', { ref: '#prod', interface: '#new', environment: 'prod', name: 'Main' }),
    line('usage', { instance: '#prod', leg_type: 'extract', configuration: '#cfg' }),
    line('usage', { instance: '#prod', leg_type: 'load', source_deployment: hubProd, target_deployment: `${refs.target} prod`, status: 'proposed' }),
    line('link', { configuration: '#cfg', connection: refs.shared_link }),
    line('link', { instance: '#prod', leg_type: 'load', connection: refs.private_link, notes: 'New' }),
  ]);
}

/** The exported file loaded back: nothing changes, no command, the same fingerprint, one import entry. */
async function loadExported() {
  const before = await stored(w.tenantId);
  const exported = await file('/interface-files/export', w.member);
  const { checked, loaded, shown } = await checkThenLoad(w.member, exported.body);
  assert.deepEqual(checked, check(23, { unchanged: 23 }));
  await upload(IMPORT, w.member, exported.body);
  assert.equal(fingerprint, shown, 'the fingerprint of an unchanged state is stable');
  assert.deepEqual(loaded, { status: 201, body: { ...check(23, { unchanged: 23 }).body, dryRun: false } });
  assert.deepEqual(await stored(w.tenantId), { ...before, audit: String(Number(before.audit) + 1), imports: String(Number(before.imports) + 1) },
    'no command ran: one import entry, nothing else');
  // The import entry: the list, the file, the counts; written for the load alone.
  const entries = await seed(w.tenantId, (runner) => runner.query("SELECT after_json FROM audit_log WHERE tenant_id = $1 AND action = 'import'", [w.tenantId]));
  assert.deepEqual(entries.map((row: any) => row.after_json), [{ list: 'interface_files', filename: 'interfaces.csv', rows: 23, inserted: 0, updated: 0, unchanged: 23 }]);
}

/** A file written by hand: what the check shows is what the load writes; loaded again, it creates nothing. */
async function loadHandWritten() {
  const before = await stored(w.tenantId);
  const { checked, loaded } = await checkThenLoad(w.member, handWritten());
  assert.deepEqual(checked.body.errors, []);
  assert.deepEqual(loaded, { status: 201, body: { ...checked.body, dryRun: false } }, 'the check is the load');
  assert.deepEqual([checked.body.inserted, checked.body.gaps], [10, []]);
  const after = await stored(w.tenantId);
  assert.deepEqual(['interfaces', 'interface_legs', 'interface_instances', 'interface_bindings', 'interface_shared_legs', 'interface_shared_configs',
    'interface_connection_links', 'imports'].map((table) => Number(after[table]) - Number(before[table])), [1, 3, 1, 2, 1, 1, 2, 1]);
  const made = await seed(w.tenantId, (runner) => one(runner, `SELECT i.interface_type, i.data_category, i.interface_id AS code,
      (SELECT json_agg(json_build_object('type', l.leg_type, 'shared', l.shared_leg_id IS NOT NULL, 'job', l.job_name, 'pattern', l.integration_pattern) ORDER BY l.order_index)
         FROM interface_legs l WHERE l.tenant_id = i.tenant_id AND l.interface_id = i.id) AS legs,
      (SELECT count(*)::int FROM audit_log a WHERE a.tenant_id = i.tenant_id AND a.table_name = 'interfaces' AND a.record_id::text = i.id::text) AS history
    FROM interfaces i WHERE i.tenant_id = $1 AND i.interface_id = 'IF-NEW'`, [w.tenantId]));
  // The transform leg of the route keeps the catalog's values; the other two take the file's.
  assert.deepEqual(made, { interface_type: 'supplier', data_category: null, code: 'IF-NEW', history: 1, legs: [
    { type: 'extract', shared: true, job: null, pattern: null }, { type: 'transform', shared: false, job: null, pattern: made.legs[1].pattern },
    { type: 'load', shared: false, job: 'new-job', pattern: 'etl_batch' }] });
  // Loaded again: every row finds its record.
  const again = await checkThenLoad(w.member, handWritten());
  assert.deepEqual([again.checked.body.inserted, again.checked.body.updated, again.checked.body.unchanged, again.loaded.status], [0, 0, 10, 201]);
  assert.deepEqual({ ...await stored(w.tenantId), imports: after.imports, audit: after.audit }, after, 'no duplicate');
}

/**
 * Two production instances of one name, on a new interface: created by their labels (each on its own leg, as one leg takes one binding
 * per environment until the final constraints), then both ambiguous on a second load, nothing written.
 */
async function loadHomonyms() {
  const { refs } = w;
  const hubProd = `${refs.hub} prod:COMP-${w.armor}|Brest\\: North`;
  const values = { trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' };
  const rows = [
    line('interface', { business_code: 'IF-TWIN', name: 'Twins', business_purpose: 'Twins', data_category: 'transactional', source_application: refs.source,
      target_application: refs.target, route_type: 'via_middleware', middleware_applications: refs.hub }),
    line('leg', { interface: 'IF-TWIN', leg_type: 'extract', ...values }),
    line('leg', { interface: 'IF-TWIN', leg_type: 'load', ...values }),
    line('instance', { ref: '#one', interface: 'IF-TWIN', environment: 'prod', name: 'Twin' }),
    line('usage', { instance: '#one', leg_type: 'extract', source_deployment: `${refs.source} prod`, target_deployment: hubProd }),
    line('instance', { ref: '#two', interface: 'IF-TWIN', environment: 'prod', name: 'Twin' }),
    line('usage', { instance: '#two', leg_type: 'load', source_deployment: hubProd, target_deployment: `${refs.target} prod` }),
  ];
  const initial = await stored(w.tenantId);
  const duplicate = csv([...rows.slice(0, 5),
    line('instance', { ref: '#two', interface: 'IF-TWIN', environment: 'prod', name: 'Other' }),
    line('usage', { instance: '#two', leg_type: 'extract', source_deployment: `${refs.source} prod`, target_deployment: hubProd }),
  ]);
  const refused = await checkThenLoad(w.member, duplicate);
  for (const response of [refused.checked, refused.loaded]) {
    assert.deepEqual(response.body.errors.map((e: any) => e.code), ['INTERFACE_INSTANCE_DUPLICATE_PATH']);
  }
  assert.equal(refused.loaded.status, 400);
  assert.deepEqual(await stored(w.tenantId), initial);
  const content = csv(rows);
  const first = (await checkThenLoad(w.member, content)).loaded;
  assert.equal(first.status, 201, JSON.stringify(first.body.errors));
  const before = await stored(w.tenantId);
  const again = await upload(LOAD, w.member, content);
  assert.deepEqual([again.status, again.body.errors.map((error: any) => [error.row, error.code])],
    [400, [[5, 'INTERFACE_FILE_AMBIGUOUS'], [6, 'INTERFACE_FILE_REF_REFUSED'], [7, 'INTERFACE_FILE_AMBIGUOUS'], [8, 'INTERFACE_FILE_REF_REFUSED']]]);
  assert.deepEqual(await stored(w.tenantId), before, 'same quantities');

  // The first update alone would be a collision. Check the two final jobs together.
  const swap = (jobs: string[]) => csv([
    line('interface', { business_code: 'IF-SWAP', name: 'Parallel', business_purpose: 'Parallel', data_category: 'transactional',
      source_application: refs.source, target_application: refs.target, route_type: 'via_middleware', middleware_applications: refs.hub }),
    line('leg', { interface: 'IF-SWAP', leg_type: 'extract', ...values }),
    ...jobs.flatMap((env_job_name, i) => [
      line('instance', { ref: '#p' + i, interface: 'IF-SWAP', environment: 'prod', name: 'Path ' + i }),
      line('usage', { instance: '#p' + i, leg_type: 'extract', source_deployment: `${refs.source} prod`, target_deployment: hubProd, env_job_name }),
    ]),
  ]);
  for (const jobs of [['Day', 'Night'], ['Night', 'Day']]) {
    const { loaded } = await checkThenLoad(w.member, swap(jobs));
    assert.equal(loaded.status, 201, JSON.stringify(loaded.body.errors));
  }
  const rejected = await checkThenLoad(w.member, swap(['Day', 'Day']));
  assert.equal(rejected.loaded.status, 400);
  assert.equal(rejected.checked.body.errors[0].code, 'INTERFACE_INSTANCE_DUPLICATE_PATH');
}

/** What a load refuses whole: a moved instance, a row in error beside a good one, a command refused on its row; nothing written, no entry. */
async function loadRefusals() {
  const before = await stored(w.tenantId);
  const moved = await upload(LOAD, w.member, csv([line('instance', { ref: w.prodA, interface: w.refs.a, environment: 'qa' })]));
  assert.deepEqual([moved.status, moved.body.ok, moved.body.errors[0].code], [400, false, 'INTERFACE_FILE_ATTACHMENT_CHANGED']);
  const good = line('interface', { ref: w.refs.a, name: 'Orders renamed' });
  const mixed = await upload(LOAD, w.member, csv([good, line('instance', { interface: w.refs.a, environment: 'mars' })]));
  assert.deepEqual([mixed.status, mixed.body.updated, mixed.body.errors.map((error: any) => [error.row, error.code])], [400, 1, [[3, 'INTERFACE_FILE_VALUE_INVALID']]]);
  const [kept] = await seed(w.tenantId, (runner) => runner.query('SELECT name FROM interfaces WHERE tenant_id = $1 AND interface_reference = $2', [w.tenantId, w.refs.a]));
  assert.equal(kept.name, 'Orders', 'the valid update of a refused load is not kept');
  // Refused by the commands, on their rows: a category the catalog does not know, a leg the route has not.
  const commands = await upload(IMPORT, w.member, csv([
    line('interface', { ref: w.refs.c, data_category: 'nonsense' }),
    line('leg', { interface: w.refs.a, leg_type: 'transform', trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }),
    good,
  ]));
  assert.deepEqual(commands.body.errors.map((error: any) => [error.row, error.code, error.column]),
    [[2, 'INTERFACE_FILE_VALUE_INVALID', 'data_category'], [3, 'INTERFACE_LEG_NOT_FOUND', 'leg_type']]);
  assert.deepEqual([commands.body.updated, (await upload(LOAD, w.member, csv([line('interface', { ref: w.refs.c, data_category: 'nonsense' })]))).status], [1, 400]);
  for (const person of [w.reader, w.restricted]) assert.equal((await upload(LOAD, person, csv([good]))).status, 403);
  assert.deepEqual(await stored(w.tenantId), before);
  // Over 10 MB: 413 in plain words.
  const heavy = await upload(IMPORT, w.member, `${INTERFACE_FILE_HEADERS.join(',')}\n${'x'.repeat(10 * 1024 * 1024 + 1)}`);
  assert.deepEqual([heavy.status, heavy.body.code], [413, 'INTERFACE_FILE_TOO_HEAVY']);
  // No file, and past the reader's 20,000 rows: each refusal has its code, nothing is written.
  const none = await upload(IMPORT, w.member, null, undefined, { fingerprint: 'x' });
  assert.deepEqual([none.status, none.body.code], [400, 'INTERFACE_FILE_MISSING']);
  const long = await upload(IMPORT, w.member, csv(Array.from({ length: 20_001 }, (_, index) => line('interface', { name: `Row ${index}` }))));
  assert.deepEqual([long.status, long.body.code, long.body.params], [400, 'INTERFACE_FILE_TOO_MANY_ROWS', { max: 20_000 }]);
  assert.deepEqual(await stored(w.tenantId), before);
}

/** A usage outside its attachment and a change of a stored definition for all: 409 without the fingerprint, written with it. */
async function loadGaps() {
  const content = csv([
    line('instance', { ref: '#qa', interface: 'IF-NEW', environment: 'qa', name: 'QA on prod' }),
    line('usage', { instance: '#qa', leg_type: 'load', source_deployment: `${w.refs.hub} prod:COMP-${w.armor}|Brest\\: North`, target_deployment: `${w.refs.target} prod` }),
    line('definition', { ref: w.definition, name: 'Orders extract (all)' }),
  ]);
  const checked = await upload(IMPORT, w.member, content);
  assert.deepEqual([checked.body.ok, checked.body.requires_confirmation, checked.body.gaps.map((gap: any) => [gap.row, gap.code, gap.operation])],
    [true, true, [[2, 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', 'create_instance'], [4, 'INTERFACE_FILE_SHARED_CHANGE', 'update_shared_leg']]]);
  assert.deepEqual(checked.body.gaps[0].environments, [{ source_environment: 'prod', target_environment: 'prod', cross_environment: false, outside_interface_instance_environment: true }]);
  assert.deepEqual(checked.body.gaps[1].scope, { interface_count: 2, interface_instance_count: 5, environment_count: 2 });
  // The gap names the instance it is about.
  assert.deepEqual(checked.body.gaps[0].instance, { name: 'QA on prod', environment: 'qa' });
  const shown = fingerprint;
  const before = await stored(w.tenantId);
  const unconfirmed = await upload(LOAD, w.member, content);
  assert.deepEqual([unconfirmed.status, unconfirmed.body.code, unconfirmed.body.preview], [409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', checked.body]);
  // Another fingerprint: the state changed since the check.
  const stale = await upload(LOAD, w.member, content, 'interfaces.csv', { fingerprint: '0'.repeat(32) });
  assert.deepEqual([stale.status, stale.body.code, stale.body.preview], [409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', checked.body]);
  assert.deepEqual(await stored(w.tenantId), before);
  // The state moves after the check: its fingerprint no longer holds.
  await seed(w.tenantId, (runner) => runner.query("UPDATE interfaces SET name = 'Returns moved' WHERE tenant_id = $1 AND interface_reference = $2", [w.tenantId, w.refs.c]));
  assert.equal((await upload(LOAD, w.member, content, 'interfaces.csv', { fingerprint: shown })).body.code, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
  const confirmed = await upload(LOAD, w.member, content, 'interfaces.csv', { fingerprint });
  assert.deepEqual([confirmed.status, confirmed.body.ok, confirmed.body.dryRun], [201, true, false]);
  assert.equal(Number((await stored(w.tenantId)).interface_instances), Number(before.interface_instances) + 1);
}

/** Two loads of one new interface at once: the second waits, then finds the state changed; one interface. */
async function loadRace() {
  const content = handWritten('IF-RACE');
  await upload(IMPORT, w.member, content);
  const shown = fingerprint;
  // The workspace lock held elsewhere: both loads wait on it together, then pass one after the other.
  const held = await holder(w.tenantId);
  await held.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_file:${w.tenantId}`]);
  const pending = Promise.all([1, 2].map(() => upload(LOAD, w.member, content, 'interfaces.csv', { fingerprint: shown })));
  assert.equal(await waiters(['advisory'], 2), 2, 'both loads wait on the workspace lock');
  await held.commitTransaction();
  await held.release();
  const answers = await pending;
  assert.deepEqual(answers.map((answer) => [answer.status, answer.body.code ?? null, !!answer.body.preview]).sort(),
    [[201, null, false], [409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', true]]);
  const [count] = await seed(w.tenantId, (runner) => runner.query("SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1 AND interface_id = 'IF-RACE'", [w.tenantId]));
  assert.equal(count.n, 1);
}

/** Interfaces created by one file: direct, a leg, an instance taken from its usage. The cost of a check and a load, and the bound. */
async function loadVolume(n: number) {
  const { refs } = w;
  const rowsOf = (i: number) => [
    line('interface', { business_code: `VOL-${n}-${i}`, name: `Volume ${n} ${i}`, business_purpose: 'Volume', data_category: 'transactional',
      source_application: refs.source, target_application: refs.target, route_type: 'direct' }),
    line('leg', { interface: `VOL-${n}-${i}`, leg_type: 'direct', trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }),
    line('usage', { interface: `VOL-${n}-${i}`, environment: 'prod', leg_type: 'direct', source_deployment: `${refs.source} prod`, target_deployment: `${refs.target} prod` }),
  ];
  const content = csv(Array.from({ length: n }, (_, i) => rowsOf(i)).flat());
  const measure = async (fields: Record<string, string>, path: string) => {
    const [started, before] = [Date.now(), queries];
    const answer = await upload(path, w.member, content, 'interfaces.csv', fields);
    assert.equal(answer.status, 201, JSON.stringify(answer.body).slice(0, 500));
    return { ms: Date.now() - started, queries: queries - before, inserted: answer.body.inserted };
  };
  const checked = await measure({}, IMPORT);
  const loaded = await measure({ fingerprint }, LOAD);
  console.log(`measure ${n} interfaces: check ${checked.ms} ms ${checked.queries} queries, load ${loaded.ms} ms ${loaded.queries} queries`);
  assert.deepEqual([checked.inserted, loaded.inserted], [4 * n, 4 * n]);
}

async function loadBound() {
  const rows = Array.from({ length: 101 }, (_, i) => line('interface', { name: `Bound ${i}`, business_purpose: 'x', data_category: 'transactional',
    source_application: w.refs.source, target_application: w.refs.target, route_type: 'direct' }));
  for (const path of [IMPORT, LOAD]) {
    const answer = await upload(path, w.member, csv(rows));
    assert.deepEqual([answer.status, answer.body.code, answer.body.params], [400, 'INTERFACE_FILE_TOO_MANY_INTERFACES', { max: 100, count: 101 }], path);
  }
}

/**
 * The scope of a load: a new interface named as a definition neither waits on the interfaces that use the definition nor is
 * refused when they change. A deployment that appears while a load waits for its locks: 409 without a check to show.
 */
async function loadScope() {
  const content = csv([line('interface', { business_code: 'IF-PH', name: 'Orders extract', business_purpose: 'P', data_category: 'transactional',
    source_application: w.refs.source, target_application: w.refs.target, route_type: 'direct' })]);
  const held = await holder(w.tenantId);
  await held.query('SELECT id FROM interfaces WHERE tenant_id = $1 AND interface_reference = $2 FOR UPDATE', [w.tenantId, w.refs.a]);
  const started = Date.now();
  const checked = await upload(IMPORT, w.member, content);
  assert.deepEqual([checked.status, checked.body.ok, Date.now() - started < 3000], [201, true, true], 'no wait on an interface the file does not write');
  await held.rollbackTransaction();
  await held.release();
  const shown = fingerprint;
  await seed(w.tenantId, (runner) => runner.query("UPDATE interfaces SET business_purpose = 'Elsewhere', updated_at = now() WHERE tenant_id = $1 AND interface_reference = $2",
    [w.tenantId, w.refs.a]));
  assert.equal((await upload(LOAD, w.member, content, 'interfaces.csv', { fingerprint: shown })).status, 201);
  // A deployment of an application the file names, created while the load waits for that application.
  const late = csv([line('interface', { business_code: 'IF-LATE', name: 'Late', business_purpose: 'P', data_category: 'transactional',
    source_application: w.refs.source, target_application: w.refs.target, route_type: 'direct' })]);
  await upload(IMPORT, w.member, late);
  const blocker = await holder(w.tenantId);
  await blocker.query('SELECT id FROM applications WHERE tenant_id = $1 AND sequential_id = $2 FOR UPDATE', [w.tenantId, w.refs.source]);
  await blocker.query("INSERT INTO app_instances (tenant_id, application_id, environment) SELECT tenant_id, id, 'dev' FROM applications WHERE tenant_id = $1 AND sequential_id = $2",
    [w.tenantId, w.refs.source]);
  const waiting = upload(LOAD, w.member, late, 'interfaces.csv', { fingerprint });
  assert.equal(await waiters(['transactionid', 'tuple'], 1), 1, 'the load waits for the application');
  await blocker.commitTransaction();
  await blocker.release();
  const moved = await waiting;
  assert.deepEqual([moved.status, Object.keys(moved.body).sort(), moved.body.code], [409, ['code', 'message'], 'INTERFACE_CHANGE_PREVIEW_CHANGED']);
}

async function run() {
  await dataSource.initialize();
  const original = PostgresQueryRunner.prototype.query;
  PostgresQueryRunner.prototype.query = function (this: PostgresQueryRunner, ...args: any[]) {
    queries += 1;
    return (original as any).apply(this, args);
  } as any;
  let app: INestApplication | undefined;
  const tenants = [await createRaceTenant('interface-files'), await createRaceTenant('interface-files-other'), await createRaceTenant('interface-files-volume'),
    await createRaceTenant('interface-files-load')];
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
      ['the exact file, each value on its owner, the audit entry, csv and the workbook read back', contents],
      ['the filters of the list and of the instances, unused definitions and configurations, ids of another workspace', filters],
      ['Infrastructure withheld, refused profiles, another workspace', rights],
      ['too many rows refused before the shared values are read, and after the links', size],
      ['the exported file checked back unchanged, csv, French and the workbook, nothing written', reimport],
      ['the check refuses the load, the rights and the ids of another workspace', refusals],
      ['the answer of a check, a workbook of two sheets, names compared as SQL does', answerShape],
      ['link rows without Infrastructure', linksWithheld],
      ['as many queries for 1 and 30 interfaces, to export and to check', () => volume(tenants[2])],
      ['two instances of one name written by hand are both ambiguous', homonyms],
      ['a middleware without reference and a business code that is another reference, read back unchanged', middlewareWithoutReference],
      ['extended HTTP files, old clients, per-module rights and audit', compatibleClient],
      // The load, on a workspace of its own.
      ['load: a workspace of its own', async () => { w = await setup(tenants[3]); }],
      ['load: the exported file loaded back changes nothing, one import entry', loadExported],
      ['load: a file written by hand, the check is the load, loaded again without duplicate', loadHandWritten],
      ['load: two instances of one name created by their labels, then ambiguous', loadHomonyms],
      ['load: refused whole on a moved instance, a row in error, a refused command; rights, 413', loadRefusals],
      ['load: gaps to confirm, a stale fingerprint', loadGaps],
      ['load: two loads at once', loadRace],
      ['load: more interfaces than a check or a load takes', loadBound],
      ['load: the scope locked is what the file writes; a record that appears meanwhile', loadScope],
      ['load: the cost of a check and a load of 30 interfaces (or INTERFACE_FILE_LOAD_VOLUME), measured', () => loadVolume(Number(process.env.INTERFACE_FILE_LOAD_VOLUME ?? 30))],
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
