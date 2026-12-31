import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { NestFactory } from '@nestjs/core';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import type { TenantRequest } from '../../common/decorators/tenant.decorator';
import { Features } from '../../config/features';
import { setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { cveNameKey } from '../../vulnerabilities/cve-record';
import type { AiToolRegistry } from '../../ai/ai-tool.registry';
import type { InventoryController } from '../inventory.controller';
import type { ApplicationRights } from '../inventory-applications';
import type { InventoryListsService } from '../inventory-lists.service';
import type { InventoryReadingService } from '../inventory-reading.service';
import type { InventoryHost, InventorySoftware, InventorySource } from '../inventory.types';

// The inventory with the application's own services: what it writes goes through the technologies, the
// catalog, the operating systems, the assets and the assignments as they are. Every machine is invented.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'inventory-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

// The CVE.org list is off on-premise unless a customer turns it on: here it is on in both modes (`withoutCveList` for the other case).
Features.VULNERABILITY_FEED_ENABLED = true;
Features.CVE_LIST_FEED_ENABLED = true;
Features.LINUX_PACKAGES_FEED_ENABLED = true;

export async function withoutCveList(run: () => Promise<void>): Promise<void> {
  Features.CVE_LIST_FEED_ENABLED = false;
  try { await run(); } finally { Features.CVE_LIST_FEED_ENABLED = true; }
}

export type Harness = { close: () => Promise<void>; dataSource: DataSource; controller: InventoryController; reading: InventoryReadingService; lists: InventoryListsService; rights: (ctx: TenantRequest) => Promise<ApplicationRights>; tools: AiToolRegistry; /** Another service of the application. */ get: <T = any>(file: string, name: string) => T };

export async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const app = await NestFactory.createApplicationContext(require('../../app.module').AppModule, { logger: false, abortOnError: false });
  // The surface (the assistant on, its model set up) is the AI specs' business.
  app.get(require('../../ai/ai-policy.service').AiPolicyService).assertSurfaceAccess = async () => undefined;
  // The feeds are on: what a spec applies for good would have the NVD and the distributions read from the network, in the background.
  app.get(require('../../vulnerabilities/nvd-feed.service').NvdFeedService).collectNew = async () => undefined;
  app.get(require('../../vulnerabilities/linux-packages/linux-advisories-feed.service').LinuxAdvisoriesFeedService).collect = async () => [];
  return {
    get: (file, name) => app.get(require(`../../${file}`)[name]),
    tools: app.get(require('../../ai/ai-tool.registry').AiToolRegistry),
    close: () => app.close(), dataSource: app.get(DataSource),
    controller: app.get(require('../inventory.controller').InventoryController), reading: app.get(require('../inventory-reading.service').InventoryReadingService),
    lists: app.get(require('../inventory-lists.service').InventoryListsService), rights: require('../inventory.controller').rightsOf,
  };
}

export type World = { h: Harness; runner: QueryRunner; mg: EntityManager; tenantId: string; userId: string; locationId: string; ctx: TenantRequest };

export async function id(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<string> {
  return (await mg.query(`${sql} RETURNING id`, params))[0].id;
}

export async function seed(h: Harness, runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2::text, $2::text, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `inventory-${tag}`],
  );
  await setTenant(runner, tenantId);
  const roleId = await id(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Administrator', 'All')`, [tenantId]);
  const userId = await id(runner, `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Ada', 'Martin', $3, 'enabled')`, [tenantId, `ada-${tag}@example.test`, roleId]);
  const locationId = await id(runner, `INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, 'Lorient', 'on_prem', $2)`, [tenantId, `LOC-${tag}`]);
  // The description of an application is a document: a technology completed from the catalog has one when its type changes.
  await seedManagedDocsKnowledgeAssets(runner, tenantId, { supportedSourceEntityTypes: ['applications'] });
  return { h, runner, mg: runner.manager, tenantId, userId, locationId, ctx: contextOf(runner.manager, tenantId, userId) };
}

export function contextOf(manager: EntityManager, tenantId: string, userId: string, permissions: Record<string, string> = { infrastructure: 'admin', applications: 'admin' }): TenantRequest {
  return { manager, tenantId, userId, isAdmin: false, permissions } as unknown as TenantRequest;
}

/** A tenant of its own in a transaction that leaves nothing. */
export async function rolledBack(h: Harness, test: (world: World) => Promise<void>): Promise<void> {
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await test(await seed(h, runner));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

/** Runs what must be refused, keeping the transaction usable. */
export async function refused(world: World, run: () => Promise<unknown>, status: number, code?: string): Promise<any> {
  await world.runner.query('SAVEPOINT refused');
  try {
    await run();
  } catch (error) {
    await world.runner.query('ROLLBACK TO SAVEPOINT refused');
    assert.equal((error as any).status, status, String(error));
    const body = (error as any).getResponse();
    if (code) assert.equal(body.code, code);
    return body;
  }
  throw new Error('should have been refused');
}

const TABLES = ['inventory_software', 'inventory_installations', 'asset_external_links', 'asset_technologies', 'technologies', 'technology_versions', 'assets', 'asset_hardware_info', 'app_asset_assignments'];

/** Where each row lies: any write moves it, whatever it writes. */
export async function rowsOf({ mg, tenantId }: World): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const table of TABLES) {
    const [row] = await mg.query(`SELECT count(*) || ' ' || COALESCE(md5(string_agg(t.ctid::text, ',' ORDER BY t.ctid)), '') AS mark FROM ${table} t WHERE t.tenant_id = $1`, [tenantId]);
    found[table] = row.mark;
  }
  return found;
}

export async function asset(world: World, name: string, more: { fqdn?: string; serial?: string; environment?: string; kind?: string; cluster?: boolean; status?: string } = {}): Promise<string> {
  const assetId = await id(world.mg, `INSERT INTO assets (tenant_id, name, kind, environment, is_cluster, fqdn, status, location_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [world.tenantId, name, more.kind ?? 'vm', more.environment ?? 'prod', more.cluster ?? false, more.fqdn ?? null, more.status ?? 'active', world.locationId]);
  if (more.serial) await world.mg.query(`INSERT INTO asset_hardware_info (tenant_id, asset_id, serial_number) VALUES ($1, $2, $3)`, [world.tenantId, assetId, more.serial]);
  return assetId;
}

let numbers = 9000;
export async function technology(world: World, name: string, editor: string | null, versions: string[] = []): Promise<{ id: string; versions: string[] }> {
  const technologyId = await id(world.mg, `INSERT INTO technologies (tenant_id, item_number, name, editor, family) VALUES ($1, $2, $3, $4, 'other')`, [world.tenantId, (numbers += 1), name, editor]);
  const ids: string[] = [];
  for (const label of versions) ids.push(await id(world.mg, `INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, $3)`, [world.tenantId, technologyId, label]));
  return { id: technologyId, versions: ids };
}

/** An application with its deployments, one per environment given. */
export async function application(world: World, name: string, environments: string[] = ['prod']): Promise<string> {
  const applicationId = await id(world.mg, `INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [world.tenantId, name]);
  for (const environment of environments) await world.mg.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3)`, [world.tenantId, applicationId, environment]);
  return applicationId;
}

/** One developed in house: its name is never enough to say what a software is, and it follows none. */
export async function inHouse(world: World, name: string, environments?: string[]): Promise<string> {
  const applicationId = await application(world, name, environments);
  await world.mg.query(`UPDATE applications SET in_house = true WHERE id = $1`, [applicationId]);
  return applicationId;
}

/** A name CVE.org publishes, with `count` CVE. */
export async function published(mg: Pick<EntityManager, 'query'>, vendor: string, product: string, count = 1): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const cve = `CVE-2099-${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    await mg.query(`INSERT INTO vulnerability_cve_records (cve_id, state) VALUES ($1, 'published')`, [cve]);
    await mg.query(`INSERT INTO vulnerability_cve_affected (cve_id, container, vendor, product, vendor_key, product_key) VALUES ($1, 'cna', $2, $3, $4, $5)`, [cve, vendor, product, cveNameKey(vendor), cveNameKey(product)]);
  }
}

export const software = (publisher: string | null, name: string, version: string | null = null, more: Partial<InventorySoftware> = {}): InventorySoftware => ({ publisher, name, version, ...more });
export const host = (name: string, list: InventorySoftware[], more: Partial<InventoryHost['host']> = {}, os: InventoryHost['os'] = {}): InventoryHost => ({
  host: { external_id: name.toLowerCase(), name, ...more }, os, software: list,
});

export const read = (world: World, hosts: InventoryHost[], complete = true, source: InventorySource = 'file') =>
  world.h.reading.read(source, hosts, { manager: world.mg, tenantId: world.tenantId, userId: world.userId }, { complete });

export const PROD = { kind: 'virtual_machine', environment: 'prod' };
export const createHere = (world: World) => ({ action: 'create', asset: { ...PROD, location_id: world.locationId } });
/** Applies, and checks what the screen counts on: once everything was applied, nothing is ready any more. */
export async function apply(world: World, body: Record<string, unknown> = {}) {
  const report = await world.h.controller.apply(body, world.ctx);
  if (!body.software_ids && !body.server_ids) assert.deepEqual((({ software, servers, servers_to_update, records_to_complete }) => [software.ready, servers.ready, records_to_complete + servers_to_update - report.refused.items.filter(({ kind }) => kind === 'operating_system').length])(await world.h.controller.summary(world.ctx)), [0, 0, 0], 'ready after an application');
  return report;
}
export async function decideServer(world: World, name: string, decision: Record<string, unknown>) {
  return world.h.controller.decideServers({ ids: [(await serverNamed(world, name)).id], decision }, world.ctx);
}
/** Makes these machines questions, as a workspace without a location has them: nothing says where a new record would be. */
export async function unplaced(world: World, ...hosts: string[]): Promise<void> {
  await world.mg.query(`UPDATE asset_external_links SET proposal = '{"by":"rule","reason":"unknown_server"}'::jsonb WHERE tenant_id = $1 AND external_name = ANY($2::text[]) AND state = 'ambiguous'`, [world.tenantId, hosts]);
}
export async function decide(world: World, name: string, decision: Record<string, unknown>) {
  return world.h.controller.decideSoftware({ ids: [(await softwareNamed(world, name)).id], decision }, world.ctx);
}
export const difference = async (world: World) =>
  (await world.h.controller.differences({}, world.ctx)).items.map((row) => [row.kind, row.server.name, row.technology?.name ?? null] as const);

/** What a person deletes from the page of a server: the link of a technology, whoever wrote it. */
export async function removeLink(world: World, assetId: string, name: string): Promise<void> {
  const [link] = await world.mg.query(`SELECT at.id FROM asset_technologies at JOIN technologies t ON t.id = at.technology_id WHERE at.tenant_id = $1 AND at.asset_id = $2 AND t.name = $3`, [world.tenantId, assetId, name]);
  assert.ok(link, `no link to ${name}`);
  assert.equal((await world.h.get('assets/asset-technologies.controller', 'AssetTechnologiesController').remove(assetId, link.id, world.ctx)).changed, true);
}

/** The software of a state, by name. */
export async function names(world: World, state: string): Promise<string[]> {
  const page = await world.h.controller.software({ state, sort: 'name', limit: 200 }, world.ctx);
  return page.items.map(({ name }) => name);
}

export async function softwareNamed(world: World, name: string): Promise<any> {
  for (const state of ['to_decide', 'ready', 'applied', 'set_aside']) {
    const found = (await world.h.controller.software({ state, q: name, limit: 200 }, world.ctx)).items.find((item) => item.name === name);
    if (found) return found;
  }
  throw new Error(`${name} is in no list`);
}

export async function serverNamed(world: World, name: string): Promise<any> {
  for (const state of ['to_decide', 'ready', 'applied', 'set_aside', 'missing']) {
    const found = (await world.h.controller.servers({ state, limit: 200 }, world.ctx)).items.find((item) => item.name === name);
    if (found) return found;
  }
  throw new Error(`${name} is in no list`);
}

/** The links of a server, as its record shows them. */
export async function linksOf(world: World, assetId: string): Promise<Array<{ technology: string; version: string | null; number: string | null; source: string; os: boolean }>> {
  return world.mg.query(
    `SELECT t.name AS technology, v.label AS version, at.installed_version AS number, at.source || COALESCE(':' || at.source_ref, '') AS source, at.is_operating_system AS os
       FROM asset_technologies at JOIN technologies t ON t.id = at.technology_id LEFT JOIN technology_versions v ON v.id = at.technology_version_id
      WHERE at.tenant_id = $1 AND at.asset_id = $2 ORDER BY t.name, v.label`,
    [world.tenantId, assetId],
  );
}

/** Runs each test in its own tenant, rolled back; `ONLY=<name>` for one of them. */
export async function runInventorySpec(label: string, tests: ReadonlyArray<(world: World) => Promise<void>>): Promise<void> {
  const h = await createHarness();
  const failures: string[] = [];
  for (const test of tests) {
    if (process.env.ONLY && process.env.ONLY !== test.name) continue;
    try { await rolledBack(h, test); } catch (error) { failures.push(`${test.name}: ${(error as Error).stack?.split('\n').slice(0, 14).join('\n')}`); }
  }
  await h.close();
  if (failures.length > 0) { console.error(`${failures.length} failing\n${failures.join('\n\n')}`); process.exit(1); }
  console.log(`${label}: ok`);
  process.exit(0);
}
