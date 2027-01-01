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
import type { EntityManager, QueryRunner } from 'typeorm';
import { DataSource } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import dataSource from '../../data-source';
import { aggregateInterfaceInstances, readKeptInstanceEnvironments } from '../../ai/query/ai-interface-instances';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { Application } from '../../applications/application.entity';
import { ApplicationsController } from '../../applications/applications.controller';
import { ApplicationsDeleteService } from '../../applications/applications-delete.service';
import { ApplicationsCsvService } from '../../applications/applications-csv.service';
import { ApplicationSoftwareService, ApplicationsRelationsService, ApplicationsService } from '../../applications/services';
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
import { versionInterfaces } from '../../applications/services/application-version-sharing';
import { AssetsController } from '../../assets/assets.controller';
import { AssetsService } from '../../assets/services/assets.service';
import { AssetsListService } from '../../assets/services/assets-list.service';
import { AssetsDeleteService } from '../../assets/assets-delete.service';
import { AssetsCsvService } from '../../assets/assets-csv.service';
import { AssetImpactService } from '../../assets/services/asset-impact.service';
import { AssetRelationsTabService } from '../../assets/asset-relations-tab.service';
import { AppAssetAssignmentsController } from '../../app-asset-assignments/app-asset-assignments.controller';
import { AppAssetAssignmentsService } from '../../app-asset-assignments/app-asset-assignments.service';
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
import { IsolatedInterfaceEditor } from '../../interfaces/isolated-interface-editor';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { InterfaceFileLoadService } from '../../interface-files/interface-file-load';
import { InterfaceFilesController } from '../../interface-files/interface-files.controller';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsController } from '../../interface-bindings/interface-bindings.controller';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { interfaceInstanceCompaniesSql, readInterfaceInstanceCompanies, readRuleWorld } from '../../interface-bindings/binding-rule';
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
import { hasInterfaceInstanceFilter, interfaceInstanceSelectionSql, parseInterfaceInstanceSelection } from '../interface-instance-selection';
import { InterfaceLeg } from '../interface-leg.entity';
import { flowCodes, flowGroup, readFlowCodes } from '../interface-flow-values';
import { effectiveCompanyIdsSql } from '../interface-companies';
import { compileAgFilterCondition, createParamNameGenerator } from '../../common/ag-grid-filtering';
import { middlewareJoins, readDeclaredMiddleware, readMiddleware } from '../interface-middleware';
import { effectiveLegValue, readBindingRows, readEffectiveLegs } from '../interface-usage-read';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services';
import { InterfacesListService, readHistoricalMapRows } from '../services/interfaces-list.service';
import { seedRoute, services } from './interface-instance.fixtures';
import { applicationAsBefore, historicalAsBefore } from './application-read-before';
import { endsAsBefore, linkOptionsAsBefore, listEndsAsBefore } from './ends-read-before';
import { assertNoScanPerRow, holdStatistics, type Statement } from './plan-scans';
import { readLinkRows } from '../../connections/services/connections-list.service';
import { connectionLinkUsagesSql } from '../../interface-connection-links/connection-link-usages';
import { InterfaceBindingsManagementService } from '../services/interface-bindings.service';
import { giveJob } from './interface-jobs.fixtures';
import { seedConnection, seedConnectionLink } from './interface-seed-helpers';

// The eight reads using the usage projection, over HTTP with the real guards and pipeline:
// `/interfaces` and `/ids`, `/connections`, `/ids`, `/map`, `/:id`, `/:id/interface-link-options`, and
// `/applications/:id/map-summary`. Without `view`, the default projection ignores usage parameters.
// With `view=usages`, the usage projection on the shapes the commands write
// (two instances of one attachment, an instance restricted to a company), the same
// selection on the list and its ids, each profile served as without the view with only the other module
// withheld, another workspace's ids read as unknown ones, a number of queries that does not grow with the
// interfaces, and, on statistics taken before the rows of 4,000 interfaces, reads that scan no table per row.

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
  controllers: [InterfacesController, InterfaceBindingsController, InterfaceChangesController, ConnectionsController, ApplicationsController,
    InterfaceFilesController, AssetsController, AppAssetAssignmentsController],
  providers: [
    InterfaceFileExportService,
    InterfaceFileLoadService,
    { provide: InterfaceInstanceCommandsService, useValue: new InterfaceInstanceCommandsService(settings) },
    { provide: ItOpsSettingsService, useValue: settings },
    { provide: InterfacesService, useValue: new InterfacesService(new InterfacesListService(...repos, settings), fixtures.crud, fixtures.management, none) },
    { provide: InterfaceBindingsService, useValue: fixtures.bindings },
    {
      provide: ConnectionsService,
      useValue: new ConnectionsService(new ConnectionsListService(...connectionRepos, settings),
        new ConnectionsCrudService(...connectionRepos, settings, audit), none, none),
    },
    {
      provide: ApplicationsService,
      useValue: new ApplicationsService(new ApplicationsListService(m.getRepository(Application)), none, none, none, none, none, none),
    },
    {
      provide: InterfaceChangesService,
      useValue: new InterfaceChangesService(new InterfaceInstanceCommandsService(settings),
        new InterfaceRouteChangeService(), deployments, new IsolatedInterfaceEditor(settings)),
    },
    { provide: AssetsService, useValue: new AssetsService(new AssetsListService(m.getRepository(Asset), settings), none, none, none, none, none) },
    { provide: AppAssetAssignmentsService, useValue: new AppAssetAssignmentsService(m.getRepository(AppAssetAssignment),
      m.getRepository(AppInstance), m.getRepository(Asset), audit, settings) },
    { provide: AssetsDeleteService, useValue: none },
    { provide: AssetsCsvService, useValue: none },
    { provide: AssetImpactService, useValue: none },
    { provide: AssetRelationsTabService, useValue: none },
    { provide: ApplicationsDeleteService, useValue: none },
    { provide: ApplicationsCsvService, useValue: none },
    { provide: ApplicationsRelationsService, useValue: none },
    { provide: ApplicationSoftwareService, useValue: none },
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
  /** Business contributors: owner of the hub; restricted on Applications only; restricted on Infrastructure only. */
  bcOwner: Person; bcApps: Person; bcInfra: Person;
  /** Objects of the other workspace, by their real ids. */
  other: { hub: string; hubProd: string; connection: string; company: string };
};

let base = '';
let w: World;
let queries = 0;
/** The statements run, with their parameters, while it is an array. */
let captured: Statement[] | null = null;
/** Lets the statistics be refreshed again, once `run` has taken them. */
let release = async () => 0;
/** Interfaces of the volume workspace at the end of the volume scenario. */
const VOLUME = 4000;

async function waitForIdlePool() {
  const pool: any = (dataSource.driver as any).master;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (pool.totalCount === pool.idleCount && pool.waitingCount === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('a request left a connection out of the pool');
}

async function call(method: string, path: string, person: Person, body?: unknown, timeout = 15_000): Promise<Answer> {
  const headers: Record<string, string> = { 'x-probe-tenant': person.tenant_id, 'content-type': 'application/json',
    authorization: `Bearer ${jwt.sign(buildAccessTokenPayload(person), process.env.JWT_SECRET as string, { expiresIn: '10m' })}` };
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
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

async function confirmed(body: Record<string, unknown>): Promise<any> {
  const preview = await call('POST', '/interfaces/changes/preview', w.member, { command: body });
  assert.equal(preview.status, 200, preview.text);
  const applied = await call('POST', '/interfaces/changes/apply', w.member, { command: body, fingerprint: preview.body.fingerprint });
  assert.equal(applied.status, 200, applied.text);
  return applied.body;
}

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0];

async function setup(tenantId: string, otherTenantId: string, volume: string): Promise<World> {
  const { stranger, elsewhere } = await seed(otherTenantId, async (runner) => {
    const person = await seedPerson(runner, otherTenantId, { first: 'Sam', last: 'Elsewhere' }, { applications: 'admin', infrastructure: 'admin' });
    const route = await seedRoute(runner, otherTenantId);
    const hub = (await one(runner, 'SELECT application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2',
      [otherTenantId, route.id])).application_id as string;
    const company = (await one(runner, "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Other SA', 'FR', 'Paris') RETURNING id::text AS id",
      [otherTenantId])).id as string;
    const connection = await seedConnection(runner, otherTenantId, 'Other link');
    return { stranger: person, elsewhere: { hub, hubProd: route.extract.target_instance_id, connection, company } };
  });
  return seed(tenantId, async (runner) => {
    const member = await seedPerson(runner, tenantId, { first: 'Mia', last: 'Member' }, { applications: 'member', infrastructure: 'reader' });
    const reader = await seedPerson(runner, tenantId, { first: 'Rex', last: 'Reader' }, { applications: 'reader' });
    const network = await seedPerson(runner, tenantId, { first: 'Nia', last: 'Network' }, { infrastructure: 'reader' });
    const restricted = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
      { exactRoleName: 'Business Contributor' });
    // The same role as Bea, and an IT owner of the hub below: the hub is his to read today.
    const bcOwner = await seedPerson(runner, tenantId, { first: 'Bow', last: 'Owner' }, {});
    await runner.query('UPDATE users SET role_id = (SELECT role_id FROM users WHERE id = $2) WHERE tenant_id = $1 AND id = $3', [tenantId, restricted.id, bcOwner.id]);
    // A business contributor role, and another role giving the other module unrestricted (role names told apart by their spaces).
    const extraRole = async (person: Person, resource: string) => {
      const { id } = await one(runner, 'INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id', [tenantId, `Extra ${resource}`]);
      await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')", [tenantId, id, resource]);
      await runner.query('INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, false)', [tenantId, person.id, id]);
      return person;
    };
    const bcApps = await extraRole(await seedPerson(runner, tenantId, { first: 'Bap', last: 'Apps' }, { applications: 'member' },
      { exactRoleName: 'Business Contributor ' }), 'infrastructure');
    const bcInfra = await extraRole(await seedPerson(runner, tenantId, { first: 'Bin', last: 'Infra' }, { infrastructure: 'member' },
      { exactRoleName: ' Business Contributor' }), 'applications');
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
    await runner.query("INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')", [tenantId, first.hub, bcOwner.id]);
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
      company, otherCompany, prodFlow: flow!.id, binding, connection, volume, member, reader, network, restricted, stranger,
      bcOwner, bcApps, bcInfra, other: elsewhere };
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

async function sameAsToday() {
  for (const [path, extra] of wiredReads()) {
    const today = (await answer(path)).text;
    assert.equal((await answer(`${path}?${extra.replace('view=usages&', '')}`)).text, today, `${path} without view`);
  }
}

/**
 * The keys of each object of an answer, in order, with the type of each value (n number, s string, b boolean,
 * z null, o object, a array), by path, every item of an array read: each distinct line once, sorted.
 */
function shapeOf(value: unknown): string[] {
  const lines = new Set<string>();
  const type = (v: unknown) => (v === null ? 'z' : Array.isArray(v) ? 'a' : ({ number: 'n', string: 's', boolean: 'b', object: 'o' } as Record<string, string>)[typeof v] ?? '?');
  const visit = (v: unknown, path: string) => {
    if (Array.isArray(v)) return v.forEach((item) => visit(item, `${path}[]`));
    if (v === null || typeof v !== 'object') return;
    lines.add(`${path || '.'} ${Object.entries(v).map(([key, item]) => `${key}:${type(item)}`).join(' ')}`);
    for (const [key, item] of Object.entries(v)) visit(item, `${path}.${key}`);
  };
  visit(value, '');
  return [...lines].sort();
}

/** Today's answers of the member on the first data set, written down: the wiring must not move a key or a type. */
const TODAY: Record<string, string[]> = {
  '/interfaces': [
    '. items:a total:n page:n limit:n',
    '.items[] id:s tenant_id:s interface_reference:s interface_id:z name:s business_process_id:z business_purpose:s '
      + 'source_application_id:s target_application_id:s interface_type:z data_category:s integration_route_type:s lifecycle:s '
      + 'overview_notes:z criticality:z classification_incomplete:b impact_of_failure:z business_objects:z '
      + 'main_use_cases:z functional_rules:z core_transformations_summary:z error_handling_summary:z data_class:z '
      + 'contains_pii:b pii_description:z typical_data:z audit_logging:z security_controls_summary:z created_at:s '
      + 'updated_at:s source_application_name:s target_application_name:s business_process_name:z integration_pattern:a '
      + 'data_format:a middleware:a bindings_count:n environment_coverage:n binding_environments:a '
      + 'binding_deployments:a companies:a whole_group:b restricted_companies:a companies_out_of_rule:b',
    '.items[].binding_deployments[] id:s environment:s name:z companies:a shared:b alone:b',
    '.items[].middleware[] name:s reference:s',
  ],
  '/interfaces/ids': [
    '. ids:a refs:a total:n',
  ],
  '/connections': [
    '. items:a total:n page:n limit:n',
    '.items[] id:s tenant_id:s connection_reference:s name:s description:z topology:s source_asset_id:s '
      + 'source_entity_code:z destination_asset_id:s destination_entity_code:z lifecycle:s criticality:z data_class:z '
      + 'contains_pii:b risk_mode:s created_at:s updated_at:s source_server_id:s destination_server_id:s protocols:a '
      + 'protocol_labels:a source_label:s destination_label:s source_asset_name:s destination_asset_name:s '
      + 'multi_server_count:n linked_interface_count:n effective_criticality:z effective_data_class:z '
      + 'effective_contains_pii:b derived_interface_count:n classification_incomplete:b',
  ],
  '/connections/ids': [
    '. ids:a refs:a total:n',
  ],
  '/connections/map': [
    '. environment:s lifecycles:a nodes:a connections:a clusterMemberships:a',
    '.connections[] id:s connection_reference:s name:s topology:s lifecycle:s criticality:z data_class:z '
      + 'contains_pii:b classification_incomplete:b description:z protocol_codes:a protocol_labels:a '
      + 'protocol_port_overrides:o source_asset_id:s source_entity_code:z destination_asset_id:s '
      + 'destination_entity_code:z source_server_id:s destination_server_id:s server_ids:a legs:a',
    '.connections[].protocol_port_overrides ',
    '.nodes[] id:s name:s kind:s is_cluster:b environment:s hosting_category:s graph_tier:s implicit_member:b',
  ],
  '/connections/:id': [
    '. id:s tenant_id:s connection_reference:s name:s description:z topology:s source_asset_id:s '
      + 'source_entity_code:z destination_asset_id:s destination_entity_code:z lifecycle:s criticality:z data_class:z '
      + 'contains_pii:b risk_mode:s created_at:s updated_at:s source_server_id:s destination_server_id:s '
      + 'effective_criticality:z effective_data_class:z effective_contains_pii:b derived_interface_count:n '
      + 'classification_incomplete:b protocol_codes:a protocols:a servers:a source_server:o destination_server:o',
    '.destination_server id:s name:s asset_reference:s environment:s kind:s provider:s is_cluster:b',
    '.source_server id:s name:s asset_reference:s environment:s kind:s provider:s is_cluster:b',
  ],
  '/connections/:id/interface-link-options': [
    '. items:a',
    '.items[] binding_id:s interface_id:s interface_reference:s interface_code:z interface_name:s environment:s '
      + 'leg_type:s source_endpoint:z target_endpoint:z pattern:s binding_status:s source_deployment:o '
      + 'target_deployment:o',
    '.items[].source_deployment id:s application_id:s environment:s name:z companies:a shared:b alone:b',
    '.items[].target_deployment id:s application_id:s environment:s name:z companies:a shared:b alone:b',
  ],
  '/applications/:id/map-summary': [
    '. id:s reference:s name:s description:z editor:z criticality:z cyber_criticality:z recovery_wave:z '
      + 'rto_minutes:z rpo_minutes:z classification_justification:z classification_revision:n classification_review:z '
      + 'classification_review_state:s classification_reviewed_at:z assigned_servers:a business_owners:a it_owners:a '
      + 'support_contacts:a',
    '.assigned_servers[] id:s asset_reference:s name:s is_cluster:b environment:s app_instance_id:s deployment:o '
      + 'inherited:b via_clusters:a',
    '.assigned_servers[].deployment name:z companies:a shared:b alone:b',
    '.it_owners[] owner_type:s user_id:s name:s email:s',
  ],
};

async function defaultReads() {
  for (const [path] of wiredReads()) {
    const route = path.replace(w.connection, ':id').replace(w.hub, ':id');
    const shape = shapeOf((await answer(path)).body);
    assert.deepEqual(shape, TODAY[route], `${route}: today's answer`);
  }
  await sameAsToday();
  await historicalRights();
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
  await seed(w.tenantId, (runner) => seedConnectionLink(runner, w.tenantId, w.connection, { interface_binding_id: northBinding.id }));

  // The list: the three counters; an interface without instance stays without an instance filter.
  const counters = (row: any) => [row.environment_count, row.interface_instance_count, row.usage_count];
  const all = await bothLists('');
  const byId = new Map(all.map((row: any) => [row.id, row]));
  assert.deepEqual(counters(byId.get(route.id)), [2, 2, 3]);
  assert.deepEqual(counters(byId.get(second.id)), [1, 2, 2]);
  assert.deepEqual(counters(byId.get(w.empty.id)), [0, 0, 0]);
  const today = (await get('/interfaces?limit=100')).items.find((row: any) => row.id === second.id);
  for (const field of ['environment_count', 'interface_instance_count', 'usage_count']) assert.ok(!(field in today), field);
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
  assert.deepEqual(counters((await bothLists(`companies=${w.company}`))[0]), [1, 2, 2]);
  assert.deepEqual(counters((await bothLists(`companies=${w.otherCompany}`))[0]), [1, 1, 1]);
  assert.deepEqual(counters((await bothLists('environment=qa')).find((row: any) => row.id === route.id)), [1, 1, 1]);

  // A connection and its two links, read by its usages.
  const links = await get(`/connections/${w.connection}/interface-links?view=usages`);
  assert.deepEqual([links.interface_count, links.interface_instance_count, links.usage_count, links.link_count], [2, 2, 2, 2]);
  const usages = links.items.map((link: any) => link.usage);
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
  // Link options: the usages without this connection, each naming its instance.
  const options = await get(`/connections/${w.connection}/interface-link-options?view=usages`);
  assert.equal(options.withheld, null);
  assert.ok(!options.items.some((row: any) => row.binding_id === northBinding.id), 'a usage already linked is not offered');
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

// The default projection and ignored parameters obey the same limits.
async function historicalRights() {
  const hidden = { items: [], withheld: 'infrastructure' };
  const reverse = { items: [], withheld: 'applications' };
  const connection = `/connections/${w.connection}`;
  const asset = `/assets/${w.serverProd}/map-summary`;
  const assigned = '/applications/with-server-assignments';
  for (const suffix of ['', '?app_instance_id=ignored&historicalReader=admin', '?view=usages']) {
    for (const path of [`/interfaces/${w.route.id}/connection-links`, `/interface-bindings/${w.binding}/connection-links`]) {
      for (const person of [w.reader, w.bcInfra]) assert.deepEqual(await get(path + suffix, person), hidden);
      await get(path + suffix, w.bcApps, 403);
    }
    for (const path of [connection + '/interface-links', connection + '/interface-link-options']) {
      assert.deepEqual(await get(path + suffix, w.network), reverse);
    }
    const summary = await get(`/applications/${w.hub}/map-summary${suffix}`, w.reader);
    assert.deepEqual([summary.assigned_servers_withheld, summary.assigned_servers], [true, []]);
    const server = await get(asset + suffix, w.network);
    assert.deepEqual([server.assigned_applications_withheld, server.assigned_applications], [true, []]);
    for (const path of ['/connections', '/connections/map', connection, `/connections/by-server/${w.serverProd}`]) {
      const body = await get(path + suffix, w.network);
      const row = body.id ? body : (body.items ?? body.connections).find((item: any) => item.id === w.connection);
      assert.deepEqual(DERIVED.slice(0, 5).map((field) => row[field]), [null, null, null, null, true], path);
      if (body.items) assert.equal(row.linked_interface_count, null, path);
    }
  }
  // The write level is unchanged. The enriched update response follows the same rule as the detail.
  assert.equal((await call('PATCH', connection, w.network, {})).status, 403);
  const updated = await call('PATCH', connection, w.restricted, { description: 'Updated on the network' });
  assert.equal(updated.status, 200, updated.text);
  assert.deepEqual(DERIVED.slice(0, 5).map((field) => updated.body[field]), [null, null, null, null, true]);
  const full = await call('PATCH', connection, w.bcInfra, { description: null });
  assert.equal(full.status, 200, full.text);
  assert.ok(full.body.derived_interface_count > 0 && !('derived_counts_withheld' in full.body));
  await get(asset, w.reader, 403);
  await get(asset, w.stranger, 404);
  const server = await get(asset);
  assert.ok(!('assigned_applications_withheld' in server));
  assert.match(server.asset_reference, /^AST-\d+$/);
  assert.deepEqual(await get(`/assets/${server.asset_reference}/map-summary`), server);
  assert.deepEqual(await get(`/assets/${server.asset_reference}/map-summary`, w.network), await get(asset, w.network));
  assert.deepEqual(server.assigned_applications.map((a: any) => a.id), [w.hub]);
  for (const person of [w.bcApps, w.bcOwner]) {
    assert.deepEqual(await get(asset, person), { ...server, assigned_applications_withheld: true, assigned_applications: [] });
  }
  const filters = ['/app-server-assignments/servers-by-apps', '/app-asset-assignments/assets-by-apps'];
  const servers = async (path: string, person: Person) => {
    const res = await call('POST', path, person, { applicationIds: [w.hub], environments: ['prod'] });
    assert.equal(res.status, 201, res.text);
    return res.body;
  };
  assert.ok((await get(assigned)).items.some((a: any) => a.id === w.hub));
  for (const path of filters) assert.deepEqual((await servers(path, w.member)).items.map((s: any) => s.id), [w.serverProd]);
  for (const person of [w.reader, w.bcInfra, w.bcOwner]) {
    assert.deepEqual(await get(assigned, person), hidden);
    for (const path of filters) assert.deepEqual(await servers(path, person), hidden);
  }
  for (const person of [w.bcApps, w.stranger]) {
    assert.deepEqual(await get(assigned, person), { items: [] });
    for (const path of filters) assert.deepEqual(await servers(path, person), { items: [] });
  }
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
  assert.equal((await get('/connections', w.network)).items.find((row: any) => row.id === w.connection).linked_interface_count, null);
  await historicalRights();
  for (const path of ['/interfaces', '/interfaces/ids', summary]) await refused(`${path}?view=usages`, w.network, 403, null);
  await profiles();
  // Another workspace finds nothing of the first.
  const ours = [w.route.id, w.second.id, w.empty.id];
  assert.ok(!(await get('/interfaces?view=usages&environment=all', w.stranger)).items.some((row: any) => ours.includes(row.id)));
  assert.ok(!(await get('/interfaces/ids?view=usages', w.stranger)).ids.some((id: string) => ours.includes(id)));
  assert.ok(!(await get('/connections?view=usages', w.stranger)).items.some((row: any) => row.id === w.connection));
  for (const path of [connection, `${connection}/interface-link-options`, summary]) {
    const real = await call('GET', `${path}?view=usages`, w.stranger);
    assert.equal(real.status, 404, `${path}: ${real.text}`);
  }
}

/** What the usage projection adds to a connection; the rest of it is today's. */
const DERIVED = ['derived_interface_count', 'derived_interface_instance_count', 'derived_usage_count', 'derived_link_count', 'derived_counts_withheld',
  'linked_interface_count'];
/** `value` without `keys`, at every depth. */
const without = (value: unknown, keys: string[]) => JSON.parse(JSON.stringify(value, (key, v) => (keys.includes(key) ? undefined : v)));

/**
 * Every profile on every wired read: with the view, whoever today's read serves is served on the same objects,
 * and only the other module's part is withheld when that module is not read unrestricted. A business contributor
 * stays refused on the interface reads, as today.
 */
async function profiles() {
  const connection = `/connections/${w.connection}`;
  const summary = `/applications/${w.hub}/map-summary`;
  // [person, reads Applications unrestricted, reads Infrastructure unrestricted, served by map-summary today]
  const people: Array<[string, Person, boolean, boolean, boolean]> = [
    ['member', w.member, true, true, true], ['applications reader', w.reader, true, false, true], ['infrastructure reader', w.network, false, true, false],
    ['business contributor', w.restricted, false, false, false], ['business contributor owning the hub', w.bcOwner, false, false, true],
    ['restricted on Applications', w.bcApps, false, true, false], ['restricted on Infrastructure', w.bcInfra, true, false, true],
  ];
  const withheldCounts = { derived_interface_count: null, derived_interface_instance_count: null, derived_usage_count: null, derived_link_count: null,
    derived_counts_withheld: true };
  for (const [who, person, applications, infrastructure, ownsSummary] of people) {
    const pair = async (path: string) => {
      const [bare, usages] = [await call('GET', path, person), await call('GET', `${path}${path.includes('?') ? '&' : '?'}view=usages`, person)];
      assert.equal(usages.status, bare.status, `${who} ${path}: ${usages.text}`);
      return [bare, usages] as const;
    };
    for (const path of ['/interfaces', '/interfaces/ids']) {
      const [bare] = await pair(path);
      assert.equal(bare.status, applications ? 200 : 403, `${who} ${path}`);
    }
    const counts = (row: any) => Object.fromEntries(DERIVED.slice(0, 5).map((key) => [key, row[key]]));
    const [list, listed] = await pair('/connections');
    // Every profile but the Applications reader holds the Infrastructure level the connection routes ask.
    if (person === w.reader) {
      assert.equal(list.status, 403, `${who} /connections`);
    } else {
      assert.equal(list.status, 200, `${who} /connections`);
      assert.deepEqual(without(listed.body, DERIVED), without(list.body, DERIVED), `${who} /connections: the same connections`);
      const row = listed.body.items.find((item: any) => item.id === w.connection);
      if (applications) assert.deepEqual([row.derived_counts_withheld, row.linked_interface_count], [false, row.derived_interface_count]);
      else assert.deepEqual([counts(row), row.linked_interface_count], [withheldCounts, null], who);
      const [ids, idsWith] = await pair('/connections/ids');
      assert.deepEqual(idsWith.body, ids.body);
      const [, drawn] = await pair('/connections/map');
      const [map] = await pair('/connections/map');
      assert.deepEqual(without(drawn.body, DERIVED), without(map.body, DERIVED), `${who} /connections/map`);
      if (!applications) assert.deepEqual(counts(drawn.body.connections.find((item: any) => item.id === w.connection)), withheldCounts, who);
      const [record, recordWith] = await pair(connection);
      assert.deepEqual(without(recordWith.body, DERIVED), without(record.body, DERIVED), `${who} connection record`);
      if (!applications) {
        assert.deepEqual(counts(recordWith.body), withheldCounts, who);
        assert.deepEqual(counts(record.body), withheldCounts, who);
        assert.deepEqual(counts(map.body.connections.find((item: any) => item.id === w.connection)), withheldCounts, who);
        assert.deepEqual(counts(list.body.items.find((item: any) => item.id === w.connection)), withheldCounts, who);
      }
      for (const suffix of ['/interface-link-options', '/interface-links']) {
        const [bare, usages] = await pair(`${connection}${suffix}`);
        if (!applications) {
          assert.deepEqual(bare.body, usages.body, who);
          assert.deepEqual(usages.body, { items: [], withheld: 'applications' }, `${who} ${suffix}`);
          continue;
        }
        const bindings = suffix === '/interface-links'
          ? usages.body.items.map((link: any) => link.usage.interface_binding_id)
          : usages.body.items.map((item: any) => item.binding_id);
        assert.deepEqual(bindings.sort(), bare.body.items.map((item: any) => item.binding_id).sort(), `${who} ${suffix}: the same bindings`);
      }
    }
    const [bare, usages] = await pair(summary);
    assert.equal(bare.status === 200, ownsSummary, `${who} map-summary: ${bare.status}`);
    if (bare.status === 200) {
      if (!infrastructure) assert.deepEqual([bare.body.assigned_servers_withheld, bare.body.assigned_servers], [true, []], who);
      const servers = ['assigned_servers', 'assigned_servers_withheld'];
      assert.deepEqual(without(usages.body, servers), without(bare.body, servers), `${who} map-summary: the same application`);
      assert.deepEqual([usages.body.assigned_servers_withheld, usages.body.assigned_servers], infrastructure
        ? [false, bare.body.assigned_servers] : [true, []], `${who} map-summary servers`);
    }
  }
}

/** Another workspace's ids read as unknown ones, on every wired read that takes an id. */
async function isolation() {
  const { other } = w;
  const unknown = randomUUID();
  const norm = (text: string) => [other.connection, other.hub, other.hubProd, other.company, unknown].reduce((t, id) => t.split(id).join('ID'), text);
  const pairs: Array<[string, string]> = [
    [`/connections/${other.connection}`, `/connections/${unknown}`],
    [`/connections/${other.connection}/interface-link-options`, `/connections/${unknown}/interface-link-options`],
    [`/connections/${other.connection}/interface-links`, `/connections/${unknown}/interface-links`],
    [`/applications/${other.hub}/map-summary`, `/applications/${unknown}/map-summary`],
    [`/applications/${w.hub}/map-summary?app_instance_id=${other.hubProd}`, `/applications/${w.hub}/map-summary?app_instance_id=${unknown}`],
    [`/interfaces?app_instance_id=${other.hubProd}`, `/interfaces?app_instance_id=${unknown}`],
    [`/interfaces?application_id=${other.hub}`, `/interfaces?application_id=${unknown}`],
    [`/interfaces?companies=${other.company}`, `/interfaces?companies=${unknown}`],
    [`/interfaces/ids?app_instance_id=${other.hubProd}`, `/interfaces/ids?app_instance_id=${unknown}`],
    [`/interfaces/ids?companies=${other.company}`, `/interfaces/ids?companies=${unknown}`],
  ];
  for (const person of [w.member, w.network, w.reader]) {
    for (const [real, made] of pairs) {
      for (const view of ['', 'view=usages']) {
        const at = (path: string) => (view ? `${path}${path.includes('?') ? '&' : '?'}${view}` : path);
        const [a, b] = [await call('GET', at(real), person), await call('GET', at(made), person)];
        assert.deepEqual([a.status, norm(a.text)], [b.status, norm(b.text)], `${at(real)} as an unknown id`);
      }
    }
  }
  // Outside any workspace, the reads made by ids find nothing.
  const list = new InterfacesListService(...repos, settings);
  const filters = JSON.stringify({ source_application_name: { filterType: 'set', values: ['A'] }, companies_out_of_rule: { filterType: 'set', values: [true] } });
  for (const query of [{ q: 'A' }, { filters }, { sort: 'source_application_name:ASC' }]) {
    assert.deepEqual([(await list.list(query)).total, (await list.listIds(query)).total], [0, 0], `no workspace: ${Object.keys(query)}`);
  }
}

/** A tenant of production interfaces between the same three applications, their extracts linked to one connection: n more, written directly. */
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
      const connection = await seedConnection(runner, w.volume, 'Volume link');
      await runner.query('UPDATE connections SET source_asset_id = $3, destination_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [w.volume, connection, asset.id]);
    }
    const { source, hub, target, connection, source_instance, hub_instance, target_instance } = await volumeEnds(runner);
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
      // One job, or two that share an address and a pattern: the flow stays one row.
      if (n % 3) await giveJob(runner, w.volume, extract.id, { name: `Pull ${n}`, source_addresses: 'sftp://out\nsftp://spare', integration_pattern: 'file' });
      if (n % 3 === 2) {
        await giveJob(runner, w.volume, extract.id, { name: `Check ${n}`, source_addresses: 'sftp://check\nsftp://out', target_addresses: '/in', integration_pattern: 'batch' });
        await giveJob(runner, w.volume, extract.id, { name: `Tell ${n}`, integration_pattern: 'file' });
      }
    }
    return { hub, hubInstance: hub_instance as string, connection };
  });
}

/** Every interface of the volume workspace restricted to a company its applications do not have. */
async function restrictVolume() {
  await seed(w.volume, async (runner) => {
    const company = await one(runner, "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Volume SA', 'FR', 'Brest') RETURNING id", [w.volume]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) SELECT $1, id, $2 FROM interfaces WHERE tenant_id = $1', [w.volume, company.id]);
  });
}

/** The applications and deployments every interface of the volume workspace runs between, and their connection. */
async function volumeEnds(runner: QueryRunner): Promise<Record<'source' | 'hub' | 'target' | 'connection' | 'source_instance' | 'hub_instance' | 'target_instance', string>> {
  return one(runner, `SELECT s.id AS source, h.id AS hub, t.id AS target, c.id AS connection,
            sd.id AS source_instance, hd.id AS hub_instance, td.id AS target_instance
       FROM applications s
       JOIN applications h ON h.tenant_id = s.tenant_id AND h.name = 'Hub' JOIN applications t ON t.tenant_id = s.tenant_id AND t.name = 'Target'
       JOIN app_instances sd ON sd.tenant_id = s.tenant_id AND sd.application_id = s.id
       JOIN app_instances hd ON hd.tenant_id = s.tenant_id AND hd.application_id = h.id
       JOIN app_instances td ON td.tenant_id = s.tenant_id AND td.application_id = t.id
       JOIN connections c ON c.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1 AND s.name = 'Source'`, [w.volume]);
}

/** Statistics taken now, before the volume is written: they are stale for every row added after. */
const STATISTICS_TABLES = ['interfaces', 'interface_legs', 'interface_instances', 'interface_bindings',
  'interface_companies', 'interface_middleware_applications', 'app_instances', 'applications', 'interface_connection_links', 'companies'];
const analyzed = () => dataSource.query(`ANALYZE ${STATISTICS_TABLES.join(', ')}`);

async function volume() {
  const person = await seed(w.volume, (runner) => seedPerson(runner, w.volume, { first: 'Vic', last: 'Volume' }, { applications: 'reader', infrastructure: 'reader' }));
  const counted = async (path: string) => {
    const before = queries;
    await get(path, person);
    return queries - before;
  };
  const { hub, hubInstance, connection } = await addVolume(1);
  const paths = ['/interfaces?view=usages', '/interfaces/ids?view=usages', '/interfaces?view=usages&environment=prod&used_environment=prod',
    '/connections?view=usages', '/connections/ids?view=usages', '/connections/map?view=usages', `/connections/${connection}?view=usages`,
    `/connections/${connection}/interface-links?view=usages`, `/connections/${connection}/interface-link-options?view=usages`,
    `/applications/${hub}/map-summary?view=usages&app_instance_id=${hubInstance}`, '/interfaces/map?view=usages&used_environment=prod',
    '/interfaces?view=usages&sort=usage_count:DESC', '/interfaces/ids?view=usages&environment=prod&sort=interface_instance_count:ASC'];
  const single: number[] = [];
  for (const path of paths) single.push(await counted(path));
  await addVolume(29);
  const thirty: number[] = [];
  for (const path of paths) thirty.push(await counted(path));
  assert.deepEqual(thirty, single, `queries for 1 and 30 interfaces: ${paths.join(', ')}`);
  assert.equal((await get(`/connections/${connection}?view=usages`, person)).derived_interface_count, 30);
  assert.equal((await get('/interfaces/ids?view=usages', person)).total, 30);
  console.log(`  queries per read, 1 and 30 interfaces: ${paths.map((path, i) => `${path.split('?')[0]} ${single[i]}`).join('; ')}`);

  // 4,000 interfaces on statistics taken before the sets (run()), then analyzed: the filtered list, a page sorted by a
  // counter, the ids, the filtered map, the filtered file and the interfaces
  // of the hub with and without view. The proof is
  // the plan's, counted in rows whatever the load: no read scans a table of the model per row; none runs the
  // selection's SQL nor a joined aggregate. The times are printed, not bounded.
  try {
    await bulkVolume(VOLUME - 30, 'a');
    // 300 restrictions of another workspace written after the statistics: a read of the companies for each interface or
    // instance would scan them each time.
    await seed(w.tenantId, async (runner) => {
      await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) SELECT $1, 'Restriction ' || g, 'FR', 'Brest'
        FROM generate_series(1, 300) g`, [w.tenantId]);
      await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id)
        SELECT $1, $2, id FROM companies WHERE tenant_id = $1 AND name LIKE 'Restriction %'`, [w.tenantId, w.route.id]);
    });
    const volumeIds: string[] = (await seed(w.volume, (runner) => runner.query('SELECT id FROM interfaces WHERE tenant_id = $1', [w.volume])))
      .map((row: { id: string }) => row.id);
    await restrictVolume();
    const hubReference: string = (await seed(w.volume, (runner) => one(runner, 'SELECT sequential_id AS ref FROM applications WHERE tenant_id = $1 AND id = $2',
      [w.volume, hub]))).ref;
    const filter = 'environment=prod&used_environment=prod';
    const reads: Array<[string, string | ((mg: EntityManager) => Promise<unknown>)]> = [
      ['list', `/interfaces?view=usages&${filter}`], ['list by usages, page 3', `/interfaces?view=usages&${filter}&sort=usage_count:DESC&page=3&limit=50`],
      ['ids', `/interfaces/ids?view=usages&${filter}`], ['map', '/interfaces/map?view=usages&used_environment=prod'],
      ['file', `/interface-files/export?format=csv&language=en&${filter}`],
      ['file of a search', '/interface-files/export?format=csv&language=en&q=Bulk'],
      ['by company', `/interfaces?view=usages&companies=${randomUUID()}`], ['by application', `/interfaces/by-application/${hub}?view=usages&${filter}`],
      ['by application without view', `/interfaces/by-application/${hub}`], ['map without view', '/interfaces/map?environment=prod'],
      ['links of the connection', `/connections/${connection}/interface-links`], ['links of the connection with view', `/connections/${connection}/interface-links?view=usages`],
      ['connection links of an interface', `/interfaces/${volumeIds[0]}/connection-links`],
      ['list by a flow code', `/interfaces?filters=${encodeURIComponent(JSON.stringify({ integration_pattern: { filterType: 'set', values: ['batch'] } }))}`],
      ['list by a flow code with view', `/interfaces?view=usages&filters=${encodeURIComponent(JSON.stringify({ data_format: { filterType: 'text', type: 'contains', filter: 's' } }))}`],
      ['list by a company', `/interfaces?view=usages&filters=${encodeURIComponent(JSON.stringify({ companies: { filterType: 'set', values: ['Volume SA', null] } }))}`],
      ['companies of the filter', '/interfaces/filter-values/companies'],
      // The columns of the ends, searched, sorted and filtered, and the other columns read from the tables around.
      ['list of a search', '/interfaces?q=Volume&sort=integration_route_type:ASC'],
      ['list by its ends', `/interfaces?sort=source_application_name:ASC&filters=${encodeURIComponent(JSON.stringify({
        source_application_name: { filterType: 'set', values: ['Source'] }, target_application_name: { filterType: 'text', type: 'notContains', filter: 'Hub' },
        integration_route_type: { filterType: 'set', values: ['via_middleware'] }, environment: { filterType: 'set', values: ['prod'] } }))}`],
      ['list by a middleware', `/interfaces?sort=target_application_name:DESC&filters=${encodeURIComponent(JSON.stringify({
        middleware: { filterType: 'set', values: [hubReference] }, restricted_companies: { filterType: 'set', values: ['Volume SA'] } }))}`],
      ['list out of rule', `/interfaces?filters=${encodeURIComponent(JSON.stringify({ companies_out_of_rule: { filterType: 'set', values: [true] } }))}`],
      ['interfaces of a version', (mg) => versionInterfaces(mg, w.volume, hub)],
      ['connections', '/connections?view=usages'], ['map of the connections', '/connections/map?view=usages'],
      ['usages offered to the connection', `/connections/${connection}/interface-link-options?q=Bulk`],
    ];
    // Measured and printed, not held to the proof: the assistant's reads still run the selection's SQL.
    const measured: Array<[string, string | ((mg: EntityManager) => Promise<unknown>)]> = [
      ['assistant: attachments of a page', (mg) => readKeptInstanceEnvironments(mg, w.volume, parseInterfaceInstanceSelection({ environment: 'prod' }),
        volumeIds.slice(0, 50))],
      ['assistant: interfaces by used environment', (mg) => aggregateInterfaceInstances(mg, w.volume,
        parseInterfaceInstanceSelection({ environment: 'prod' }), volumeIds, 'used_environment')],
      // Today's form (without view) of the detail of an interface; the connection links of an interface with view.
      ['detail without view', `/interfaces/${volumeIds[0]}`], ['connection links of an interface with view', `/interfaces/${volumeIds[0]}/connection-links?view=usages`],
      // The map without view filtered on a company: `interface_effective_company_ids` for each interface, unseen by the proof.
      ['map without view, a company', `/interfaces/map?environment=prod&companies=${randomUUID()}`],
    ];
    const report = async (stage: string) => {
      const out: Record<string, string> = {};
      for (const [name, read] of measured) {
        captured = [];
        const started = Date.now();
        const status = typeof read === 'string'
          ? await call('GET', read, person, undefined, 120_000).then((res) => String(res.status), (error) => `no answer (${error?.name})`)
          : await seed(w.volume, (runner) => read(runner.manager)).then(() => 'read');
        const ms = Date.now() - started;
        const statements = captured;
        captured = null;
        const plan = await assertNoScanPerRow(w.volume, statements, name).catch(() => 'a scan per row');
        out[name] = `${ms} ms, ${status}; ${plan}`;
      }
      console.log(`  ${stage}, measured: ${JSON.stringify(out, null, 1)}`);
    };
    const probed = async (stage: string, names = reads.map(([name]) => name)) => {
      const out: Record<string, string> = {};
      const failures: string[] = [];
      for (const [name, path] of reads.filter(([read]) => names.includes(read))) {
        captured = [];
        const started = Date.now();
        // A read that does not answer is named.
        const res = await (typeof path === 'string' ? call('GET', path, person)
          : seed(w.volume, (runner) => path(runner.manager)).then((body: any) => ({ status: 200, body, text: '' }))).catch((error) => assert.fail(`${stage} ${name}: no answer (${error?.name}: ${error?.message})`));
        const ms = Date.now() - started;
        const statements = captured;
        captured = null;
        const file = name.startsWith('file') && res.status === 400 && res.body?.code === 'INTERFACE_FILE_TOO_LARGE';
        assert.ok(res.status === 200 || file, `${stage} ${name}: ${res.status} ${res.text.slice(0, 200)}`);
        if (name.startsWith('list') || name === 'ids') assert.equal(res.body.total, VOLUME, `${stage} ${name}`);
        if (name === 'by company') assert.equal(res.body.total, 0, `${stage} ${name}`);
        if (name.startsWith('by application')) assert.equal(res.body.items.length, VOLUME, `${stage} ${name}`);
        if (name === 'map without view') assert.equal(res.body.interfaces.length, VOLUME, `${stage} ${name}`);
        if (name === 'links of the connection') assert.equal(res.body.items.length, VOLUME, `${stage} ${name}`);
        if (name === 'links of the connection with view') assert.equal(res.body.usage_count, VOLUME, `${stage} ${name}`);
        if (name === 'connection links of an interface') assert.equal(res.body.items.length, 1, `${stage} ${name}`);
        // No aggregate joined to the list, and the selection's SQL never run: read by id (`readKeptInterfaceInstances`).
        const texts = statements.map(([sql]) => sql);
        assert.ok(!texts.some((sql) => /GROUP BY p\.tenant_id, p\.interface_id|MATERIALIZED \(SELECT p\./.test(sql)), `${stage} ${name}`);
        assert.ok(!texts.some((sql) => sql.includes(SELECTION_SQL)), `${stage} ${name}: the selection's SQL`);
        let plan: string;
        try {
          plan = await assertNoScanPerRow(w.volume, statements, `${stage} ${name}`);
        } catch (error) {
          failures.push((error as Error).message);
          plan = 'a scan per row';
        }
        out[name] = `${ms} ms${file ? ' (file too large)' : ''}; ${plan}`;
      }
      console.log(`  ${stage}: ${JSON.stringify(out, null, 1)}`);
      assert.deepEqual(failures, [], stage);
    };
    await probed(`${VOLUME} interfaces, statistics taken before them`);
    await report(`${VOLUME} interfaces, statistics taken before them`);
    assert.equal(await release(), 0, 'statistics refreshed during the stale reads');
    await analyzed();
    await probed(`${VOLUME} interfaces, fresh statistics`);
    await report(`${VOLUME} interfaces, fresh statistics`);
    await rewrittenAsBefore(w.volume, person);
    await sameAsBefore(w.volume, person, ['', filter, 'environment=qa', `app_instance_id=${hubInstance}`],
      ['usage_count:DESC', 'interface_instance_count:ASC', 'name:ASC']);
    await bulkVolume(10_000 - VOLUME, 'b');
    await probed('10,000 interfaces, statistics of 4,000', ['file']);
  } finally {
    await release();
  }
}

/** The reads written one table at a time, as their SQL read them joined before (main 301a854fe). */
const BEFORE = {
  bindingRows: `SELECT b.id, b.interface_id, b.interface_instance_id, b.interface_leg_id, b.environment,
            b.created_at, b.updated_at, b.status, b.source_instance_id, b.target_instance_id,
            p.name AS interface_instance_name, p.lifecycle AS interface_instance_lifecycle,
            i.lifecycle AS interface_lifecycle, i.integration_route_type AS route,
            i.source_application_id AS expected_source, i.target_application_id AS expected_target,
            l.leg_type, l.from_role, l.to_role, l.order_index,
            s.application_id AS source_application_id, t.application_id AS target_application_id,
            s.environment AS source_environment, t.environment AS target_environment,
            sa.name AS source_application_name, ta.name AS target_application_name,
            sm.id IS NOT NULL AS source_middleware, tm.id IS NOT NULL AS target_middleware
       FROM interface_bindings b
       LEFT JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       LEFT JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
             AND p.interface_id = b.interface_id AND p.environment = b.environment
       LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
       LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
       LEFT JOIN applications sa ON sa.tenant_id = b.tenant_id AND sa.id = s.application_id
       LEFT JOIN applications ta ON ta.tenant_id = b.tenant_id AND ta.id = t.application_id
       LEFT JOIN interface_middleware_applications sm ON sm.tenant_id = b.tenant_id
             AND sm.interface_id = b.interface_id AND sm.application_id = s.application_id
       LEFT JOIN interface_middleware_applications tm ON tm.tenant_id = b.tenant_id
             AND tm.interface_id = b.interface_id AND tm.application_id = t.application_id
      WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])
      ORDER BY b.interface_id, b.environment, l.order_index, b.created_at, b.id`,
  ruleBindings: `SELECT b.id::text AS id, b.interface_id::text AS interface_id, b.interface_leg_id::text AS interface_leg_id,
            b.interface_instance_id, l.leg_type, l.order_index, b.environment, l.from_role, l.to_role,
            b.source_instance_id::text AS source_instance_id, b.target_instance_id::text AS target_instance_id
       FROM interface_bindings b
       JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
      WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])
      ORDER BY b.interface_id, b.environment, l.order_index, b.id`,
  ruleInterfaces: `SELECT i.id::text AS id, i.interface_reference AS reference, i.name,
            i.source_application_id::text AS source_application_id, i.target_application_id::text AS target_application_id,
            COALESCE((SELECT array_agg(r.company_id::text ORDER BY r.company_id) FROM interface_companies r
                       WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id), '{}'::text[]) AS restriction,
            COALESCE((SELECT jsonb_agg(jsonb_build_object(
                       'id', p.id, 'interface_id', p.interface_id, 'environment', p.environment,
                       'restriction', ARRAY(SELECT r.company_id FROM interface_instance_companies r
                                             WHERE r.tenant_id = p.tenant_id AND r.interface_instance_id = p.id ORDER BY r.company_id)))
                        FROM interface_instances p
                       WHERE p.tenant_id = i.tenant_id AND p.interface_id = i.id), '[]'::jsonb) AS paths
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`,
  companies: `SELECT interface_instance_id, restriction, effective_company_ids, provisional, out_of_rule
       FROM (${interfaceInstanceCompaniesSql('$1', '$2')}) scope`,
  middleware: `SELECT i.id, ma.name, ma.sequential_id AS reference
       FROM interfaces i ${middlewareJoins('i').join(' ')}
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND ma.id IS NOT NULL
      ORDER BY i.id, ma.name, ma.sequential_id`,
  listDeployments: `SELECT b.interface_id, ARRAY(SELECT DISTINCT d.id::text
                          FROM interface_bindings b2
                          JOIN interfaces i2 ON i2.tenant_id = b2.tenant_id AND i2.id = b2.interface_id
                          JOIN app_instances d ON d.tenant_id = b2.tenant_id AND d.id IN (b2.source_instance_id, b2.target_instance_id)
                         WHERE b2.tenant_id = $1 AND b2.interface_id = b.interface_id
                           AND d.application_id IN (i2.source_application_id, i2.target_application_id)) AS deployments
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) GROUP BY b.interface_id`,
  effectiveLegs: `SELECT l.id, l.tenant_id, l.interface_id, l.leg_type, l.from_role, l.to_role,
            l.order_index, l.created_at, l.updated_at,
            ${effectiveLegValue('trigger_type')} AS trigger_type,
            ${effectiveLegValue('integration_pattern')} AS integration_pattern,
            ${effectiveLegValue('data_format')} AS data_format,
            ${effectiveLegValue('job_name')} AS job_name
       FROM interface_legs l
      WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])
      ORDER BY l.interface_id, l.order_index, l.created_at, l.id`,
};

/** What the jobs of `b` hold for a field, in their order: each address line once, each pattern once (that of its leg without a job). */
const jobsOf = `FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
  WHERE c.tenant_id = b.tenant_id AND c.binding_id = b.id`;
const addressesOf = (side: string) => `(SELECT string_agg(x.line, E'\\n' ORDER BY x.at) FROM (SELECT line, min(c.position * 1000 + n) AS at
  FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
  CROSS JOIN LATERAL regexp_split_to_table(j.${side}, E'\\n') WITH ORDINALITY s(line, n)
  WHERE c.tenant_id = b.tenant_id AND c.binding_id = b.id GROUP BY line) x)`;
const patternOf = `CASE WHEN EXISTS (SELECT 1 ${jobsOf}) THEN (SELECT string_agg(x.v, ', ' ORDER BY x.at) FROM (SELECT j.integration_pattern AS v, min(c.position) AS at
  ${jobsOf} AND j.integration_pattern <> '' GROUP BY 1) x) ELSE nullif(${effectiveLegValue('integration_pattern')}, '') END`;

/** The link rows of a connection and of an interface, as their SQL read them joined before (main fc6656afc). */
const LINKS_BEFORE = {
  connection: `SELECT u.link_id, u.notes, u.interface_binding_id AS binding_id,
            u.interface_instance_id, p.name AS interface_instance_name, b.environment,
            b.status AS binding_status,
            ${addressesOf('source_addresses')} AS source_endpoint, ${addressesOf('target_addresses')} AS target_endpoint,
            l.leg_type, ${patternOf} AS integration_pattern, l.order_index,
            i.id AS interface_id, i.interface_reference, i.interface_id AS interface_code, i.name AS interface_name,
            i.lifecycle AS interface_lifecycle, i.criticality AS interface_criticality,
            i.data_class AS interface_data_class, i.contains_pii AS interface_contains_pii,
            i.source_application_id, i.target_application_id,
            b.source_instance_id::text AS source_instance_id, b.target_instance_id::text AS target_instance_id
       FROM (${connectionLinkUsagesSql('$2')}) u
       LEFT JOIN interface_bindings b ON b.tenant_id = u.tenant_id AND b.id = u.interface_binding_id
       LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
       LEFT JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       LEFT JOIN interface_instances p ON p.tenant_id = u.tenant_id AND p.id = u.interface_instance_id
      WHERE u.connection_id = $1
      ORDER BY i.name ASC, b.environment ASC, l.order_index ASC, u.link_id ASC, u.interface_binding_id ASC`,
  interface: (where: string) => `SELECT u.link_id, u.interface_binding_id AS binding_id, u.notes,
              p.id AS interface_instance_id, p.name AS interface_instance_name, u.environment,
              s.environment AS source_environment, t.environment AS target_environment,
              b.status AS binding_status, leg.leg_type,
              c.id AS connection_id, c.connection_reference, c.name AS connection_name, c.topology, c.lifecycle,
              c.criticality, c.data_class, c.contains_pii, c.risk_mode,
              c.source_asset_id, c.destination_asset_id, c.source_entity_code, c.destination_entity_code,
              src.name AS source_server_name, src.is_cluster AS source_is_cluster,
              dst.name AS destination_server_name, dst.is_cluster AS destination_is_cluster,
              ARRAY(SELECT DISTINCT cp.connection_type_code FROM connection_protocols cp
                     WHERE cp.tenant_id = c.tenant_id AND cp.connection_id = c.id AND cp.connection_type_code IS NOT NULL
                     ORDER BY 1) AS protocol_codes
         FROM (${connectionLinkUsagesSql('$1')}) u
         JOIN interface_bindings b ON b.tenant_id = u.tenant_id AND b.id = u.interface_binding_id
         JOIN interface_legs leg ON leg.tenant_id = b.tenant_id AND leg.id = b.interface_leg_id
         JOIN connections c ON c.tenant_id = u.tenant_id AND c.id = u.connection_id
         LEFT JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
         LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
         LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
         LEFT JOIN assets src ON src.tenant_id = c.tenant_id AND src.id = c.source_asset_id
         LEFT JOIN assets dst ON dst.tenant_id = c.tenant_id AND dst.id = c.destination_asset_id
        WHERE ${where}
        ORDER BY c.name ASC, c.connection_reference ASC, u.environment ASC, leg.order_index ASC, u.link_id, u.interface_binding_id`,
};

/**
 * The link rows of each connection, and of the interfaces `interfaceIds` by attachment and by selection, against their
 * SQL of before: the same rows in the same order (the order index the new read sorts on aside).
 */
async function linksAsBefore(mg: EntityManager, tenantId: string, interfaceIds: string[]) {
  let rows = 0;
  for (const { id } of await mg.query('SELECT id FROM connections WHERE tenant_id = $1', [tenantId])) {
    const found = await readLinkRows(mg, tenantId, id);
    assert.deepEqual(found, await mg.query(LINKS_BEFORE.connection, [id, tenantId]), `links of the connection ${id}`);
    rows += found.length;
  }
  const read = (InterfaceBindingsManagementService.prototype as any).readInterfaceLinkRows;
  for (const interfaceId of interfaceIds) {
    for (const by of [{}, { environment: 'prod' }, { environment: 'qa' }, { selection: parseInterfaceInstanceSelection({ environment: 'prod' }) },
      { selection: parseInterfaceInstanceSelection({ environment: 'all', used_environment: 'prod' }) }]) {
      const params: unknown[] = [tenantId, interfaceId];
      const bind = (value: unknown) => `$${params.push(value)}`;
      const where = ['u.interface_id = $2'];
      if ('environment' in by) where.push(`u.environment = ${bind(by.environment)}`);
      if ('selection' in by) where.push(`u.interface_instance_id IN (SELECT kept.interface_instance_id FROM (${
        interfaceInstanceSelectionSql('$1', by.selection!, bind, 'ARRAY[$2::uuid]')}) kept)`);
      const found = (await read.call(null, mg, tenantId, interfaceId, by)).map(({ order_index: _order, ...row }: any) => row);
      assert.deepEqual(found, await mg.query(LINKS_BEFORE.interface(where.join(' AND ')), params), `connection links of ${interfaceId} ${JSON.stringify(by)}`);
      rows += found.length;
    }
  }
  assert.ok(rows > 0, 'link rows');
  return rows;
}

/** The historical map shape, without the jobs of each usage, which the answer adds. */
const mapBefore = (companies: boolean, ordered: boolean) => `SELECT b.id AS binding_id, b.interface_id, b.interface_leg_id, l.leg_type, l.from_role,
         l.to_role, b.environment, b.source_instance_id, b.target_instance_id, si.application_id AS binding_source_application_id,
         ti.application_id AS binding_target_application_id,
         b.status AS binding_status,
         i.interface_id AS interface_code, i.interface_reference, i.name AS interface_name, i.lifecycle AS interface_lifecycle,
         i.criticality AS interface_criticality, i.classification_incomplete, i.data_category, i.contains_pii, i.integration_route_type,
         i.source_application_id AS logical_source_application_id, i.target_application_id AS logical_target_application_id
       FROM interface_bindings b
       JOIN interfaces i ON i.id = b.interface_id
       JOIN interface_legs l ON l.id = b.interface_leg_id
       JOIN app_instances si ON si.id = b.source_instance_id
       JOIN app_instances ti ON ti.id = b.target_instance_id
       WHERE i.tenant_id = $1 AND b.environment = $2 AND i.lifecycle = ANY($3::text[])${companies ? ` AND ${effectiveCompanyIdsSql('i')} && $4::uuid[]` : ''}
       ${ordered ? 'ORDER BY b.created_at, b.id' : ''}`;

/**
 * The map without view, for each environment, lifecycles and companies, against its SQL of before ordered by creation then
 * id: the same rows, keys and order (the SQL of before had no order: as it was, the same rows in any order).
 */
async function mapAsBefore(mg: EntityManager, tenantId: string, companies: string[]) {
  const lifecycles: string[] = (await mg.query('SELECT DISTINCT lifecycle FROM interfaces WHERE tenant_id = $1', [tenantId])).map((row: any) => row.lifecycle);
  let rows = 0;
  for (const environment of ['prod', 'qa', 'test', 'dev']) {
    for (const kept of [lifecycles, lifecycles.slice(0, 1)]) {
      for (const chosen of [[], ...companies.map((company) => [company])]) {
        const params = [tenantId, environment, kept, ...(chosen.length ? [chosen] : [])];
        const found = await readHistoricalMapRows(mg, tenantId, environment, kept, chosen);
        const ordered: object[] = await mg.query(mapBefore(chosen.length > 0, true), params);
        const at = `map of ${environment}, ${kept.join('+')}, ${chosen.join('+') || 'all companies'}`;
        assert.deepEqual(found, ordered, at);
        assert.deepEqual(found.map((row) => Object.keys(row)), ordered.map((row) => Object.keys(row)), `${at}: the keys in their order`);
        const sorted = (list: object[]) => list.map((row) => JSON.stringify(row)).sort();
        assert.deepEqual(sorted(found), sorted(await mg.query(mapBefore(chosen.length > 0, false), params)), `${at}: as it was`);
        rows += found.length;
      }
    }
  }
  assert.ok(rows > 0, 'map rows');
  return rows;
}

const FLOW_MODELS: unknown[] = [
  { filterType: 'set', values: ['batch'] }, { filterType: 'set', values: [null] }, { filterType: 'set', values: ['api', null] },
  { filterType: 'set', values: [] }, { filterType: 'text', type: 'contains', filter: 'a' }, { filterType: 'text', type: 'notContains', filter: 'json' },
  { filterType: 'text', type: 'equals', filter: 'csv' }, { filterType: 'text', type: 'blank' }, { filterType: 'text', type: 'notBlank' },
  { filterType: 'text', operator: 'OR', conditions: [{ filterType: 'text', type: 'startsWith', filter: 'j' }, { filterType: 'text', type: 'blank' }] },
];

/**
 * The list filtered on a flow code (pattern or format), with and without view, against the subquery of before (main
 * fc6656afc): the same interfaces, total and pages, in the order of the unfiltered list.
 */
async function flowFiltersAsBefore(tenantId: string, person: Person) {
  const sizes: number[] = [];
  for (const view of ['', 'view=usages&']) {
    const all: string[] = (await get(`/interfaces/ids?${view}sort=name:ASC`, person)).ids;
    for (const field of ['integration_pattern', 'data_format'] as const) {
      for (const model of FLOW_MODELS) {
        const group = flowGroup(field);
        const condition = compileAgFilterCondition(model, { expression: group.expression }, createParamNameGenerator('old'))!;
        const [sql, params] = dataSource.driver.escapeQueryWithParameters(`SELECT i.id::text AS id FROM interfaces i ${group.joins[0]}
          WHERE i.tenant_id = :tenantId AND (${condition.sql})`, { ...condition.params, tenantId }, {});
        const kept = new Set((await seed(tenantId, (runner) => runner.query(sql, params))).map((row: any) => row.id));
        const expected = all.filter((id) => kept.has(id));
        const filters = encodeURIComponent(JSON.stringify({ [field]: model }));
        const at = `${field} ${JSON.stringify(model)} ${view || 'without view'}`;
        const ids = await get(`/interfaces/ids?${view}sort=name:ASC&filters=${filters}`, person);
        assert.deepEqual([ids.ids, ids.total], [expected, expected.length], `${at}: ids`);
        for (const page of [1, 2]) {
          const body = await get(`/interfaces?${view}sort=name:ASC&limit=3&page=${page}&filters=${filters}`, person);
          assert.deepEqual([body.items.map((row: any) => row.id), body.total], [expected.slice((page - 1) * 3, page * 3), expected.length], `${at}: page ${page}`);
        }
        sizes.push(expected.length);
      }
    }
  }
  return sizes;
}

/**
 * A workspace of routes with varied codes (none, one, several, mixed case, blank or spaces): the list filtered on a flow code there as the subquery of before.
 */
async function flowVariety(tenantId: string) {
  const person = await seed(tenantId, async (runner) => {
    const reader = await seedPerson(runner, tenantId, { first: 'Flo', last: 'Flow' }, { applications: 'reader' });
    const [a, b, hub] = (await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'A'), ($1, 'B'), ($1, 'Hub') RETURNING id", [tenantId]))
      .map((row: any) => row.id);
    const routes: Array<Array<[string, string]>> = [[], [['api', 'json']], [['batch', ''], ['api', '']], [['file', ' '], ['batch', 'csv']],
      [[' ', ' ']], [['Api', 'JSON'], ['api', 'xml']], [['batch', 'csv'], ['batch', 'json']]];
    for (const [n, legs] of routes.entries()) {
      const { id } = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type) VALUES ($1, $2, 'Flows', $3, $4, 'operational', $5) RETURNING id`,
      [tenantId, `Flow ${n}`, a, b, legs.length === 1 ? 'direct' : 'via_middleware']);
      for (const [k, [pattern, format]] of legs.entries()) {
        const [type, from, to] = legs.length === 1 ? ['direct', 'source', 'target'] : k === 0 ? ['extract', 'source', 'middleware'] : ['load', 'middleware', 'target'];
        await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
          order_index) VALUES ($1, $2, $3, $4, $5, 'event', $6, $7, $8)`,
        [tenantId, id, type, from, to, pattern, format, k]);
      }
    }
    return reader;
  });
  const sizes = await flowFiltersAsBefore(tenantId, person);
  assert.ok(sizes.some((size) => size > 0) && sizes.some((size) => size > 0 && size < 7), 'varied filters');
  console.log(`  list by a flow code, varied routes: ${sizes.length} filters as the SQL of before, kept ${sizes.join(' ')}`);
}

/**
 * The same workspace with routes of several sources, routes known by their legs or their header alone, stale middlewares,
 * restrictions, mappings, jobs and links: what the list searches, filters and sorts on the ends, the interfaces of a new
 * version, the restrictions, the usages a connection may take and its risk, as the SQL of before.
 */
async function endsVariety(tenantId: string) {
  const { person, connection } = await seed(tenantId, async (runner) => {
    const reader = await seedPerson(runner, tenantId, { first: 'Eve', last: 'Ends' }, { applications: 'reader', infrastructure: 'reader' });
    const id = async (sql: string, ...params: unknown[]) => (await one(runner, sql, [tenantId, ...params])).id as string;
    const app = Object.fromEntries((await runner.query('SELECT id, name FROM applications WHERE tenant_id = $1', [tenantId])).map((row: any) => [row.name, row.id]));
    await runner.query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2', [tenantId, app.Hub]);
    app.delta = await id("INSERT INTO applications (tenant_id, name) VALUES ($1, 'élan') RETURNING id");
    const flows: string[] = (await runner.query('SELECT id FROM interfaces WHERE tenant_id = $1 ORDER BY name', [tenantId])).map((row: any) => row.id);
    const route = async (name: string, source: string | null, target: string | null, type: string, legs: Array<[string | null, string | null]>, relay: string | null) => {
      const intf = await id(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
        integration_route_type, criticality, data_class, contains_pii) VALUES ($1, $2, 'Ends', $3, $4, 'operational', $5, 'high', 'public', true) RETURNING id`, name, source, target, type);
      if (relay) await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, intf, relay]);
      for (const [k, [from, to]] of legs.entries()) {
        await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
          order_index, source_application_id, target_application_id, from_relay_id, to_relay_id, sources_confirmed, flow_label)
          VALUES ($1, $2, $3, $4, $5, 'event', 'api', 'json', $6, $7, $8, $9, $10, $11, $12)`,
        [tenantId, intf, from && to ? 'direct' : from ? 'extract' : 'load', from ? 'source' : 'middleware', to ? 'target' : 'middleware', k, from, to,
          from ? null : relay, to ? null : relay, from ? null : false, `Label ${k}`]);
      }
      return intf;
    };
    await route('Ends 1', app.A, app.B, 'via_middleware', [[app.A, null], [app.delta, null], [null, app.B]], app.Hub);
    await route('Ends 2', app.A, app.A, 'direct', [[app.B, null], [null, app.delta], [null, app.B]], app.Hub);
    await route('Ends 3', app.delta, app.B, 'direct', [[app.delta, app.B], [app.delta, app.A]], null);
    // A middleware left on a direct route, a restriction inside the rule and outside it, a mapping.
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $4), ($1, $3, $4)', [tenantId, flows[1], flows[2], app.Hub]);
    const [alpha, beta] = [await id("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Alpha', 'FR', 'Brest') RETURNING id"),
      await id("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'beta', 'FR', 'Brest') RETURNING id")];
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, app.A, alpha]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $5), ($1, $2, $4), ($1, $3, $4)', [tenantId, flows[1], flows[2], alpha, beta]);
    const mapping = await id("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1, $2, 'Payroll set') RETURNING id", flows[3]);
    await runner.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, source_bindings)
      VALUES ($1, $2, $3, 'Net pay', '[{"path": "slip/amount"}]')`, [tenantId, flows[3], mapping]);
    // The company of A, a source that a flow declares, that a mapping sent takes, and that no flow takes: only the last breaks the rule.
    for (const taken of ['declared', 'mapped', 'none']) {
      const intf = await route(`Ends ${taken}`, app.delta, app.B, 'via_middleware', [[app.A, null], [null, app.B]], app.Hub);
      const [input, output] = (await runner.query('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index', [tenantId, intf])).map((row: any) => row.id);
      await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [tenantId, intf, alpha]);
      if (taken === 'declared') {
        await runner.query('INSERT INTO interface_leg_contributions (tenant_id, interface_id, input_leg_id, output_leg_id) VALUES ($1, $2, $3, $4)', [tenantId, intf, input, output]);
      }
      if (taken !== 'mapped') continue;
      const set = await id("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1, $2, 'Sent') RETURNING id", intf);
      const rule = await id("INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title) VALUES ($1, $2, $3, 'Amount') RETURNING id", intf, set);
      await runner.query(`INSERT INTO interface_mapping_fields (tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
        VALUES ($1, $2, $3, 'source', 0, $4, 'extract'), ($1, $2, $3, 'target', 0, $5, 'load')`, [tenantId, intf, rule, input, output]);
      await runner.query("INSERT INTO interface_message_links (tenant_id, interface_id, output_leg_id, output_type, mapping_set_id) VALUES ($1, $2, $3, 'load', $4)",
        [tenantId, intf, output, set]);
    }
    // Usages of three routes in two environments; a job of the first runs on another application.
    const deployment: Record<string, string> = {};
    for (const name of ['A', 'B', 'Hub', 'delta']) {
      deployment[name] = await id("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", app[name]);
    }
    const usages: string[] = [];
    for (const intf of flows.slice(1, 4)) {
      for (const environment of ['prod', 'qa']) {
        const path = await id("INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id", intf, environment, `Path ${environment}`);
        for (const { id: leg, leg_type } of await runner.query('SELECT id, leg_type FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index', [tenantId, intf])) {
          usages.push(await id(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
            target_instance_id, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id`, intf, path, environment, leg,
          leg_type === 'load' ? deployment.Hub : deployment.A, leg_type === 'extract' ? deployment.Hub : deployment.B));
        }
      }
    }
    await giveJob(runner, tenantId, usages[0], { name: 'Runner', source_addresses: 'sftp://ends', runner_instance_id: deployment.delta });
    const link = await seedConnection(runner, tenantId, 'Ends link');
    for (const usage of usages.slice(0, 3)) await seedConnectionLink(runner, tenantId, link, { interface_binding_id: usage });
    return { person: reader, connection: link };
  });
  const kept = await listEndsAsBefore((path) => get(path, person), tenantId, ['élan', 'A', 'B'],
    ['A, él', 'lan', 'Label 1', 'hub', 'payroll', 'net pay', 'slip/', 'Runner', 'Ends 3', 'nowhere', '%']);
  assert.ok(new Set(kept).size > 4, 'varied filters and searches');
  const { roles, restricted } = await seed(tenantId, (runner) => endsAsBefore(runner.manager, tenantId));
  assert.deepEqual([roles, restricted], [['both', 'runner', 'source', 'target', 'via_middleware'], 5]);
  const { items: broken } = await get(`/interfaces?sort=name:ASC&filters=${encodeURIComponent(JSON.stringify({ companies_out_of_rule: { filterType: 'set', values: [true] } }))}`, person);
  assert.deepEqual(broken.map((row: any) => row.name).filter((name: string) => name.startsWith('Ends')), ['Ends none'], 'a source no flow takes');
  const options = await linkOptionsAsBefore((path) => get(path, person), tenantId, connection, ['Flow 2', 'qa', 'load', 'hub', 'sftp://', 'nowhere']);
  console.log(`  list by its ends: ${kept.length} filters and searches as the SQL of before, kept ${kept.join(' ')}; link options ${options.join(' ')}`);
}

/**
 * The interfaces of each application without view, for an administrator and a reader, against their SQL of before
 * (`historicalAsBefore`).
 */
async function byApplicationAsBefore(tenantId: string) {
  const { people, applications } = await seed(tenantId, async (runner) => ({
    people: [await seedPerson(runner, tenantId, { first: 'Ada', last: 'Admin' }, { applications: 'admin' }),
      await seedPerson(runner, tenantId, { first: 'Rea', last: 'Reader' }, { applications: 'reader' })],
    applications: (await runner.query('SELECT id FROM applications WHERE tenant_id = $1 ORDER BY id', [tenantId])).map((row: any) => row.id) as string[],
  }));
  let rows = 0;
  let ties = 0;
  for (const application of applications) {
    for (const person of people) {
      const items = (await get(`/interfaces/by-application/${application}`, person)).items;
      const found = await seed(tenantId, (runner) => historicalAsBefore(runner.manager, tenantId, application, items));
      if (person === people[0]) [rows, ties] = [rows + found.rows, ties + found.ties];
    }
  }
  assert.ok(rows > 0, 'by application: rows');
  console.log(`  by application without view: ${rows} rows of ${applications.length} applications as the SQL of before, ${ties} on a tie it left open`);
}

/**
 * Every interface of a workspace through the rewritten reads and through their SQL of before: the usages with what
 * their checks read, the bindings of the rule, the companies of the instances, the middleware of the list and the
 * deployments a list row names. The same rows, in the same order.
 */
async function rewrittenAsBefore(tenantId: string, person: Person) {
  const ids = await seed(tenantId, async (runner) => {
    const all: string[] = (await runner.query('SELECT id FROM interfaces WHERE tenant_id = $1 ORDER BY id', [tenantId])).map((row: any) => row.id);
    const mg = runner.manager;
    const rows = await readBindingRows(mg, tenantId, all);
    assert.ok(rows.length > 0);
    const historical = await runner.query(BEFORE.bindingRows, [tenantId, all]);
    // Their jobs come in one more read.
    for (const row of rows) { assert.ok(Array.isArray(row.jobs)); delete (row as Partial<typeof row>).jobs; }
    const statuses = new Map<string, Set<string>>();
    for (const row of historical) {
      if (!statuses.has(row.interface_instance_id)) statuses.set(row.interface_instance_id, new Set());
      statuses.get(row.interface_instance_id)!.add(row.status);
    }
    for (const row of historical) {
      const codes = statuses.get(row.interface_instance_id)!;
      row.interface_instance_lifecycle = codes.has('active') ? 'active' : row.status;
    }
    assert.deepEqual(rows, historical, 'usages including their calculated instance status');
    const legs = await readEffectiveLegs(mg, tenantId, all);
    const legsBefore: object[] = await runner.query(BEFORE.effectiveLegs, [tenantId, all]);
    assert.ok(legs.length > 0, 'legs');
    assert.deepEqual(legs, legsBefore, 'effective legs');
    assert.deepEqual(legs.map((leg) => Object.keys(leg)), legsBefore.map((leg) => Object.keys(leg)), 'effective legs: the keys in their order');
    const world = await readRuleWorld(mg, tenantId, all);
    assert.deepEqual(world.bindings, await runner.query(BEFORE.ruleBindings, [tenantId, all]), 'rule');
    const ruled: any[] = await runner.query(BEFORE.ruleInterfaces, [tenantId, all]);
    const ruledPaths = ruled.flatMap((row) => row.paths);
    if (tenantId === w.tenantId) assert.ok(ruledPaths.some((path) => path.restriction.length > 0), 'an instance restricted');
    assert.deepEqual(world.interfaces, new Map(ruled.map(({ paths: _paths, ...row }) => [row.id, row])), 'rule interfaces');
    assert.deepEqual(world.interfaceInstances, new Map(ruledPaths.map((path) => [path.id, path])), 'rule instances');
    for (const row of ruled) assert.deepEqual(Object.keys(world.interfaces.get(row.id)!), Object.keys(row).filter((key) => key !== 'paths'));
    for (const path of ruledPaths) assert.deepEqual(Object.keys(world.interfaceInstances.get(path.id)!), Object.keys(path));
    const companies = await readInterfaceInstanceCompanies(mg, tenantId, all);
    assert.ok(companies.size > 0);
    assert.deepEqual(companies, new Map((await runner.query(BEFORE.companies, [tenantId, all]))
      .map(({ interface_instance_id, ...scope }: any) => [interface_instance_id, scope])), 'companies');
    const joined = new Map((await runner.query(BEFORE.companies, [tenantId, all])).map(({ interface_instance_id, ...scope }: any) => [interface_instance_id, scope]));
    for (const [id, scope] of companies) assert.deepEqual(Object.keys(scope), Object.keys(joined.get(id) as object), 'companies: the keys in their order');
    const middleware = new Map<string, Array<{ name: string; reference: string }>>();
    for (const { id, name, reference } of await runner.query(BEFORE.middleware, [tenantId, all])) {
      middleware.set(id, [...(middleware.get(id) ?? []), { name, reference }]);
    }
    assert.ok(middleware.size > 0);
    assert.deepEqual(await readMiddleware(mg, tenantId, all), middleware, 'middleware');
    // The declared middlewares of the map (by name) and of the file (a route through one), as their subqueries read them.
    const declaredBefore: Array<{ id: string; map: string[]; file: string[] }> = await runner.query(`SELECT i.id,
        ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                JOIN applications ma ON ma.tenant_id = m.tenant_id AND ma.id = m.application_id
               WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY lower(ma.name), ma.id) AS map,
        ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
               WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND i.integration_route_type = 'via_middleware') AS file,
        i.integration_route_type = 'via_middleware' AS routed
      FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, all]);
    const byName = await readDeclaredMiddleware(mg, tenantId, all, 'lower(a.name), a.id');
    assert.ok(declaredBefore.some((row) => row.map.length > 0), 'a declared middleware');
    for (const row of declaredBefore as any[]) {
      assert.deepEqual((byName.get(row.id) ?? []).map((application) => application.id), row.map, `map middleware of ${row.id}`);
      assert.deepEqual(row.routed ? (byName.get(row.id) ?? []).map((application) => application.id).sort() : [], [...row.file].sort(), `file middleware of ${row.id}`);
    }
    // The flow codes of the list's rows, as their subqueries read them.
    const flowsBefore: Array<{ id: string; integration_pattern: string[]; data_format: string[] }> = await runner.query(
      `SELECT i.id, ${flowCodes('integration_pattern')} AS integration_pattern, ${flowCodes('data_format')} AS data_format
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, all]);
    assert.ok(flowsBefore.some((row) => row.integration_pattern.length > 0), 'a flow code');
    assert.deepEqual(await readFlowCodes(mg, tenantId, all),
      new Map(flowsBefore.map(({ id, ...codes }) => [id, codes])), 'flow codes');
    // The interfaces of each application and the ends of their usages, without and with an instance selection.
    const applications: string[] = (await runner.query('SELECT id FROM applications WHERE tenant_id = $1', [tenantId])).map((row: any) => row.id);
    let ends = 0;
    for (const application of applications) {
      for (const selection of [undefined, parseInterfaceInstanceSelection({ environment: 'prod', used_environment: 'prod' })]) {
        ends += await applicationAsBefore(mg, tenantId, application, selection);
      }
    }
    assert.ok(ends > 0, 'ends');
    return all;
  });
  // A list row names the deployments its bindings name at its business ends.
  const named = new Map<string, string[]>((await seed(tenantId, (runner) => runner.query(BEFORE.listDeployments, [tenantId, ids])))
    .map((row: any) => [row.interface_id, [...row.deployments].sort()]));
  for (let page = 1; page <= Math.min(3, Math.ceil(ids.length / 100)); page += 1) {
    for (const row of (await get(`/interfaces?view=usages&limit=100&page=${page}`, person)).items) {
      assert.deepEqual(row.binding_deployments.map((deployment: any) => deployment.id).sort(), named.get(row.id) ?? [], `list row ${row.id}`);
    }
  }
  await byApplicationAsBefore(tenantId);
  const companies = tenantId === w.tenantId ? [w.company, w.otherCompany] : [randomUUID()];
  const mapRows = await seed(tenantId, (runner) => mapAsBefore(runner.manager, tenantId, companies));
  const linkRows = await seed(tenantId, (runner) => linksAsBefore(runner.manager, tenantId, ids.slice(0, 60)));
  console.log(`  link rows of the connections and of ${Math.min(60, ids.length)} interfaces: ${linkRows} as the SQL of before`);
  const sizes = await flowFiltersAsBefore(tenantId, person);
  console.log(`  map without view: ${mapRows} rows as the SQL of before; list by a flow code: ${sizes.length} filters as the SQL of before, kept ${sizes.join(' ')}`);
}

/** The text every statement of the instance selection carries (`interfaceInstanceSelectionSql`). */
const SELECTION_SQL = 'SELECT p.interface_id, p.id AS interface_instance_id FROM interface_instances p';

/** n more production interfaces of the volume workspace, as `addVolume` writes them, in a few statements. */
async function bulkVolume(n: number, tag: string) {
  await seed(w.volume, async (runner) => {
    const { source, hub, target, connection, source_instance, hub_instance, target_instance } = await volumeEnds(runner);
    const ids = "(SELECT id FROM interfaces WHERE tenant_id = $1 AND name LIKE 'Bulk ' || $2 || '-%')";
    await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) SELECT $1, 'Bulk ' || $2 || '-' || g, 'Volume', $3, $4, 'operational', 'via_middleware', 'active'
      FROM generate_series(1, $5::int) g`, [w.volume, tag, source, target, n]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, id, $3 FROM ${ids} x`,
      [w.volume, tag, hub]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
      order_index) SELECT $1, id, 'extract', 'source', 'middleware', 'schedule', 'batch', 'csv', 1 FROM ${ids} x`, [w.volume, tag]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format,
      order_index) SELECT $1, id, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 2 FROM ${ids} x`, [w.volume, tag]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, id, 'prod', 'active' FROM ${ids} x`,
      [w.volume, tag]);
    const bind = (type: string) => `FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
      AND l.leg_type = '${type}' WHERE p.tenant_id = $1 AND p.interface_id IN ${ids}`;
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
      target_instance_id, status) SELECT $1, p.interface_id, p.id, 'prod', l.id, $3, $4, 'active' ${bind('extract')}`,
    [w.volume, tag, source_instance, hub_instance]);
    await runner.query(`INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id)
      SELECT $1, $3, b.id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.source_instance_id = $4 AND b.interface_id IN ${ids}`,
    [w.volume, tag, connection, source_instance]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id,
      target_instance_id, status) SELECT $1, p.interface_id, p.id, 'prod', l.id, $3, $4, 'active' ${bind('load')}`, [w.volume, tag, hub_instance, target_instance]);
  });
}

/**
 * Reference query for comparing rows and counters with the selection by id. It joins the kept
 * instances as an aggregate, ordered by a counter then by id, or by id alone.
 */
async function before(tenantId: string, selectionQuery: string, counter: string | null, direction: string) {
  const selection = parseInterfaceInstanceSelection(Object.fromEntries(new URLSearchParams(selectionQuery)));
  return seed(tenantId, async (runner) => {
    const params: unknown[] = [];
    const selected = interfaceInstanceSelectionSql('app_current_tenant()', selection, (value) => `$${params.push(value)}`);
    const order = counter ? `COALESCE(ii.${counter}, 0) ${direction} NULLS LAST, i.id ASC` : 'i.id ASC';
    const rows: Array<{ id: string } & Record<string, number>> = await runner.query(
      `SELECT i.id, COALESCE(ii.environment_count, 0) AS environment_count, COALESCE(ii.interface_instance_count, 0) AS interface_instance_count,
              COALESCE(ii.usage_count, 0) AS usage_count
         FROM interfaces i
         LEFT JOIN (SELECT p.tenant_id, p.interface_id, count(DISTINCT p.environment)::int AS environment_count,
                           count(DISTINCT p.id)::int AS interface_instance_count, count(b.id)::int AS usage_count
                      FROM (${selected}) kept
                      JOIN interface_instances p ON p.tenant_id = app_current_tenant() AND p.id = kept.interface_instance_id
                      LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_id = p.interface_id
                       AND b.interface_instance_id = p.id AND b.environment = p.environment
                     GROUP BY p.tenant_id, p.interface_id) ii ON ii.tenant_id = i.tenant_id AND ii.interface_id = i.id
        WHERE i.tenant_id = app_current_tenant() ${hasInterfaceInstanceFilter(selection) ? 'AND ii.interface_id IS NOT NULL' : ''}
        ORDER BY ${order}`, params);
    return rows;
  });
}

const COUNTERS = ['environment_count', 'interface_instance_count', 'usage_count'];

/**
 * The list, its pages and its ids against the SQL of before, for each selection and sort: the same rows, the same
 * total, the same counters, and on a counter the same order (the other sorts are the SQL's own, unchanged).
 */
async function sameAsBefore(tenantId: string, person: Person, selections: string[], sorts: string[]) {
  for (const selection of selections) {
    for (const sort of ['', ...sorts]) {
      const [field, direction = 'DESC'] = sort.split(':');
      const counter = COUNTERS.includes(field) ? field : null;
      const old = await before(tenantId, selection, counter, direction.toUpperCase() === 'ASC' ? 'ASC' : 'DESC');
      const query = [selection, sort && `sort=${sort}`].filter(Boolean).join('&');
      const at = `${query || 'no parameter'} in ${tenantId === w.tenantId ? 'the main workspace' : 'the volume'}`;
      const ids = await get(`/interfaces/ids?view=usages${query ? `&${query}` : ''}`, person);
      assert.equal(ids.total, old.length, `${at}: ids total`);
      const oldIds = old.map((row) => row.id);
      if (counter) assert.deepEqual(ids.ids, oldIds, `${at}: ids order`);
      else assert.deepEqual([...ids.ids].sort(), [...oldIds].sort(), `${at}: ids`);
      const oldOf = new Map(old.map((row) => [row.id, row]));
      for (const page of new Set([1, 2, Math.max(1, Math.ceil(old.length / 50))])) {
        const body = await get(`/interfaces?view=usages&limit=50&page=${page}${query ? `&${query}` : ''}`, person);
        assert.equal(body.total, old.length, `${at}: total`);
        // The page is the slice of the ids (prev/next), in their order.
        assert.deepEqual(body.items.map((row: any) => row.id), ids.ids.slice((page - 1) * 50, page * 50), `${at}: page ${page}`);
        if (counter) assert.deepEqual(body.items.map((row: any) => row.id), oldIds.slice((page - 1) * 50, page * 50), `${at}: page ${page} order`);
        for (const row of body.items) {
          assert.deepEqual(COUNTERS.map((key) => row[key]), COUNTERS.map((key) => oldOf.get(row.id)![key]), `${at}: ${row.id}`);
        }
      }
    }
  }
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
  const tenants = [await createRaceTenant('interface-wired'), await createRaceTenant('interface-wired-other'), await createRaceTenant('interface-wired-volume'),
    await createRaceTenant('interface-wired-flows')];
  try {
    // Statistics taken before the sets are written, as for a new workspace before the autoanalyze, on tables that held rows
    // before: PostgreSQL then counts on no row, whatever their size since (an empty table never written is estimated by its size).
    const spare = await createRaceTenant('interface-wired-spare');
    tenants.push(spare);
    w = { volume: spare } as World;
    await addVolume(1);
    await restrictVolume();
    await dropRaceTenant(spare);
    await analyzed();
    // A table without a page is estimated by its size: its reads would pass without meeting the state.
    assert.deepEqual(await dataSource.query('SELECT relname FROM pg_class WHERE oid = ANY($1::regclass[]) AND relpages = 0', [STATISTICS_TABLES]), [],
      'every table keeps a page from before the statistics');
    // Held until the stale reads are proven: autovacuum would analyze the bulk write within a minute.
    release = await holdStatistics(STATISTICS_TABLES);
    w = await setup(tenants[0], tenants[1], tenants[2]);
    app = await NestFactory.create(WiredReadsProbeModule, { logger: false, bodyParser: false, abortOnError: false });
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
      ['default response and permissions for the eight reads', defaultReads],
      ['malformed views, selections and deployment bounds', malformed],
      ['the usage projection on two instances of one attachment, a restricted instance', shapes],
      ['usage parameters without a view keep the default response', sameAsToday],
      ['the list, its pages and its ids as the SQL of before, for each selection and sort', () => sameAsBefore(w.tenantId,
        w.member, ['', 'environment=prod', 'environment=qa', 'environment=all', 'environment=qa&used_environment=prod',
          'used_environment=prod&exclude_environment=prod', `companies=${w.company}`, `companies=${w.otherCompany}`, 'cross_environment=true',
          'outside_interface_instance_environment=true', `app_instance_id=${w.hubProd}`, `application_id=${w.source}&application_role=source`],
        ['usage_count:DESC', 'interface_instance_count:ASC', 'environment_count:DESC', 'name:ASC'])],
      ['the reads rewritten one table at a time as their SQL of before', () => rewrittenAsBefore(w.tenantId, w.member)],
      ['the list filtered on a flow code as the SQL of before, on varied routes', () => flowVariety(tenants[3])],
      ['the list by its ends, the restrictions and the links as the SQL of before, on varied routes', () => endsVariety(tenants[3])],
      ['the rights of each profile, another workspace', rights],
      ['another workspace\'s ids read as unknown ones', isolation],
      ['as many queries for 1 and 30 interfaces; at 4,000 on stale then fresh statistics and for the file of 10,000, no scan per row', volume],
    ];
    for (const [name, scenario] of scenarios) {
      await scenario();
      console.log(`ok - ${name}`);
    }
  } finally {
    await release();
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
