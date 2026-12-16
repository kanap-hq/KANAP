import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';

// Kad and the MCP server read, with the target model on, the interfaces of an application by real deployment (as its
// Interfaces tab) and the interface links of a connection by usage (as its page), with the four derived counts in the
// connection's detail and list. A person reads there what the routes give them: withheld with the reason, never
// "none" or 0. The lists are capped and the rest counted, texts are cut and said so, the worst case stays under the
// MCP server's 64,000 characters, and the queries do not grow with the volume. With the model off, today's answers.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-application-connection-interfaces-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; tools: any; connections: any };
type Mixed = Awaited<ReturnType<typeof seedMixedEnvironments>>;

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-application-connection-interfaces.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), connections: app.get(require('../../connections/services').ConnectionsService) };
}

/** A person of `tenantId` whose role (`roleName`) reads `resources`, with the reader the routes build for them. */
async function person(runner: QueryRunner, tenantId: string, roleName: string, resources: string[]) {
  const [role] = await runner.query('INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleName]);
  for (const resource of resources) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, role.id, resource]);
  }
  const [user] = await runner.query(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
    VALUES ($1, $2, 'Reader', 'Tester', $3, 'enabled') RETURNING id`, [tenantId, `reader-${randomUUID().slice(0, 8)}@example.test`, role.id]);
  return {
    c: { tenantId, userId: user.id, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager },
    reader: { tenantId, userId: user.id, isAdmin: false, permissions: Object.fromEntries(resources.map((resource) => [resource, 'reader'])) },
  };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const COUNTS = ['derived_interface_count', 'derived_interface_instance_count', 'derived_usage_count', 'derived_link_count'];
const detail = (h: Harness, c: any, entityType: string, id: string) => h.tools.execute(c, 'get_entity_detail', { entity_type: entityType, entity_id: id });
const list = (h: Harness, c: any) => h.tools.execute(c, 'query_entities', { entity_type: 'connections', limit: 50 });
const withheldFields = (result: any) => (result.fields_withheld ?? []).map((entry: any) => entry.field).sort();
const forbidden = (error: any) => error?.getStatus?.() === 403;
const notFound = (error: any) => error?.getStatus?.() === 404;

/** Queries sent while `run` runs. */
async function counted(runner: QueryRunner, run: () => Promise<unknown>): Promise<number> {
  const original = runner.query.bind(runner);
  let count = 0;
  (runner as any).query = (...args: any[]) => { count += 1; return (original as any)(...args); };
  try { await run(); } finally { (runner as any).query = original; }
  return count;
}

/** The application: source, middleware, a QA instance on a Prod deployment, every profile against the route. */
async function testApplication(h: Harness, runner: QueryRunner, w: Mixed, people: Record<string, any>) {
  const records = await detail(h, people.full.c, 'applications', w.records);
  const row = (r: any) => [r.deployment, r.interface, r.instance, r.instance_environment, r.roles, r.outside_interface_instance_environment];
  assert.deepEqual(records.data.interface_deployments.map(row), [
    ['Prod', 'INT-31', 'Prod', 'prod', 'source', false],
    ['Prod', 'INT-31', 'QA', 'qa', 'source', true],
    ['QA', 'INT-32', 'QA', 'qa', 'source', false],
  ], 'the QA instance of INT-31 runs through the Prod deployment, said so');
  const first = records.data.interface_deployments[0];
  assert.deepEqual([first.deployment_environment_name, first.instance_environment_name, first.roles_name, first.interface_name],
    ['Prod', 'Prod', 'Source', 'Lab movements']);
  assert.equal(records.data.interface_count, 2);
  assert.match(records.data.interface_deployments_note, /Interfaces tab/);
  assert.ok(!('interface_deployments_not_shown' in records.data) && !('texts_cut' in records.data));

  const hub = await detail(h, people.full.c, 'applications', w.hub);
  assert.deepEqual(hub.data.interface_deployments.map(row), [
    ['Prod', 'INT-31', 'Prod', 'prod', 'middleware', false],
    ['Prod', 'INT-31', 'QA', 'qa', 'middleware', true],
    ['Prod', 'INT-32', 'QA', 'qa', 'middleware', true],
  ]);
  assert.ok(!UUID.test(JSON.stringify(hub.data.interface_deployments)), 'no id in the section');
  assert.equal(hub.fields_withheld, undefined, 'a reader of everything');

  // Applications alone: the same rows, nothing of the connections, the deployments' companies withheld as today.
  const landscape = await detail(h, people.applications.c, 'applications', w.hub);
  assert.deepEqual(landscape.data.interface_deployments.map(row), hub.data.interface_deployments.map(row));
  assert.ok(!/connection|network/i.test(JSON.stringify(landscape.data.interface_deployments)));
  assert.deepEqual(withheldFields(landscape), ['all_companies', 'companies', 'departments', 'deployments.companies']);

  // A restricted Business Contributor who owns Hub reads its page, the route refuses its interfaces: withheld, never none.
  await runner.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`,
    [w.tenantId, w.hub, people.contributor.reader.userId]);
  const own = await detail(h, people.contributor.c, 'applications', w.hub);
  assert.equal(own.data.interface_deployments, null);
  assert.ok(withheldFields(own).includes('interface_deployments'));
  assert.match(own.fields_withheld.find((e: any) => e.field === 'interface_deployments').reason, /never say the application has no interface/);
  const { readApplicationInterfaces } = require('../../interfaces/interface-application-read');
  await assert.rejects(() => readApplicationInterfaces(runner.manager, w.tenantId, people.contributor.reader, w.hub), forbidden);

  // Refused as the route: Infrastructure alone, no right; another tenant's application is not found.
  for (const who of ['infrastructure', 'budget']) {
    await assert.rejects(() => detail(h, people[who].c, 'applications', w.hub), forbidden, who);
    await assert.rejects(() => readApplicationInterfaces(runner.manager, w.tenantId, people[who].reader, w.hub), forbidden, who);
  }
}

/** A connection with two private links, a shared configuration of two usages and one nobody uses; counts as the route. */
async function testConnection(h: Harness, runner: QueryRunner, w: Mixed, people: Record<string, any>) {
  const [primary] = w.links.map((l) => l.connection);
  const unused = randomUUID();
  await runner.query(`INSERT INTO interface_shared_configs (tenant_id, id, shared_leg_id, source_instance_id, target_instance_id, status)
    VALUES ($1, $2, $3, $4, $5, 'active')`, [w.tenantId, unused, w.extract, w.sourceQa, w.hubProd]);
  await runner.query(`INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id, shared_config_id)
    VALUES ($1, $2, $3, NULL), ($1, $2, $4, NULL), ($1, $2, NULL, $5)`, [w.tenantId, primary, w.labProd.load, w.pharmacyQa.extract, unused]);

  const result = await detail(h, people.full.c, 'connections', primary);
  const priv = (r: any) => [r.interface, r.instance, r.leg_type, r.source_deployment, r.target_deployment];
  assert.deepEqual(result.data.interface_links.map(priv).sort(), [
    ['INT-31', 'Prod', 'load', 'Hub · Prod', 'Laboratory · Prod'],
    ['INT-32', 'QA', 'extract', 'Patient records · QA', 'Hub · Prod'],
  ]);
  assert.deepEqual(result.data.interface_links.map((r: any) => r.leg_type_name).sort(), ['Extract', 'Load']);
  const shared = result.data.shared_configuration_links;
  assert.deepEqual(shared.map((s: any) => [s.usage_count, s.unused]).sort(), [[0, true], [2, false]]);
  const used = shared.find((s: any) => !s.unused);
  assert.deepEqual([used.half_interface, used.source_deployment, used.target_deployment, used.leg_type],
    ['Movements', 'Patient records · Prod', 'Hub · Prod', 'extract']);
  const idle = shared.find((s: any) => s.unused);
  assert.deepEqual([idle.half_interface, idle.leg_type, idle.leg_type_name, idle.source_deployment, idle.target_deployment],
    ['Movements', 'extract', 'Extract', 'Patient records · QA', 'Hub · Prod'],
    'a configuration nobody uses, named with its ends');
  assert.deepEqual(result.data.shared_configuration_usages.map((u: any) => [u.configuration, u.interface, u.instance, u.leg_type]).sort(),
    [[used.configuration, 'INT-31', 'Prod', 'extract'], [used.configuration, 'INT-31', 'QA', 'extract']]);
  assert.ok(!UUID.test(JSON.stringify([result.data.interface_links, shared, result.data.shared_configuration_usages])), 'no id');
  assert.ok(!/not named/.test(result.data.interface_links_note));
  assert.equal(result.fields_withheld, undefined);

  // The four counts are the route's (`GET /connections/:id` and its interface links, with the same reader).
  const route = await h.connections.get(primary, w.tenantId, { manager: runner.manager, usageReader: people.full.reader });
  const links = await h.connections.listInterfaceLinks(primary, w.tenantId, { manager: runner.manager, usageReader: people.full.reader });
  const counts = COUNTS.map((key) => result.entity.metadata[key]);
  assert.deepEqual(counts, COUNTS.map((key) => route[key]));
  assert.deepEqual(counts, [links.interface_count, links.interface_instance_count, links.usage_count, links.link_count]);
  assert.deepEqual(counts, [2, 3, 4, 4]);
  const listed = (await list(h, people.full.c)).items.find((item: any) => item.id === primary);
  assert.deepEqual(COUNTS.map((key) => listed.metadata[key]), counts, 'the list gives the same four counts');

  // Infrastructure alone: the route withholds the interfaces; Kad says so, never 0 or none.
  const network = await detail(h, people.infrastructure.c, 'connections', primary);
  assert.deepEqual([network.data.interface_links, network.data.shared_configuration_links, network.data.shared_configuration_usages], [null, null, null]);
  assert.deepEqual(COUNTS.map((key) => network.entity.metadata[key]), [null, null, null, null]);
  assert.deepEqual(withheldFields(network), ['derived_interface_count', 'interface_links']);
  assert.deepEqual(await h.connections.listInterfaceLinks(primary, w.tenantId, { manager: runner.manager, usageReader: people.infrastructure.reader }),
    { items: [], withheld: 'applications' });
  const networkList = await list(h, people.infrastructure.c);
  assert.deepEqual(COUNTS.map((key) => networkList.items.find((item: any) => item.id === primary).metadata[key]), [null, null, null, null]);
  assert.deepEqual(withheldFields(networkList), ['derived_interface_count']);

  // Applications and Infrastructure without Companies: the deployments named without their companies, and said so.
  const blind = await detail(h, people.noCompanies.c, 'connections', primary);
  assert.deepEqual(blind.data.interface_links.map(priv).sort(), result.data.interface_links.map(priv).sort());
  assert.deepEqual(withheldFields(blind), ['deployments.companies']);

  // A restricted Business Contributor of Applications, reader of Infrastructure: withheld as the route does.
  const contributor = await detail(h, people.networkContributor.c, 'connections', primary);
  assert.equal(contributor.data.interface_links, null);
  assert.deepEqual(withheldFields(contributor), ['derived_interface_count', 'interface_links']);

  // Refused as the route: Applications alone, the Business Contributor without Infrastructure, no right.
  for (const who of ['applications', 'contributor', 'budget']) {
    await assert.rejects(() => detail(h, people[who].c, 'connections', primary), forbidden, who);
    await assert.rejects(() => h.connections.listInterfaceLinks(primary, w.tenantId, { manager: runner.manager, usageReader: people[who].reader }), forbidden, who);
  }
  return { primary };
}

/**
 * Volume, then the worst case of the review: sixty more interfaces through Hub (63 rows), their extraction on the
 * shared configuration of Primary and their loading linked privately to it (64 links); names of 200 characters made of
 * characters JSON escapes and a pair of surrogates, twelve companies of 80 characters on Hub's Prod deployments, 252
 * countries of data residency named in its detail, a connection description of 20,000 characters. As many queries before and after; the whole answer under 64,000; texts cut on
 * their serialized size; the rest counted with the way to read it.
 */
async function testVolume(h: Harness, runner: QueryRunner, w: Mixed, people: Record<string, any>, primary: string) {
  const single = [await counted(runner, () => detail(h, people.full.c, 'applications', w.hub)),
    await counted(runner, () => detail(h, people.full.c, 'connections', primary))];
  const [{ lab }] = await runner.query('SELECT target_instance_id AS lab FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.labProd.load]);
  const rows: Record<string, any[]> = { interfaces: [], interface_middleware_applications: [], interface_legs: [], interface_instances: [],
    interface_bindings: [], interface_connection_links: [] };
  for (let n = 1; n <= 60; n += 1) {
    const id = randomUUID(), extract = randomUUID(), load = randomUUID(), instance = randomUUID(), loading = randomUUID();
    rows.interfaces.push({ id, interface_reference: `INT-${100 + n}`, name: `Flow ${n}`, source_application_id: w.records,
      target_application_id: w.lab, integration_route_type: 'via_middleware', business_purpose: 'x', data_category: 'operational', lifecycle: 'active' });
    rows.interface_middleware_applications.push({ interface_id: id, application_id: w.hub });
    rows.interface_legs.push({ id: extract, interface_id: id, leg_type: 'extract', from_role: 'source', to_role: 'middleware', order_index: 0, shared_leg_id: w.extract },
      { id: load, interface_id: id, leg_type: 'load', from_role: 'middleware', to_role: 'target', order_index: 1, shared_leg_id: null,
        trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' });
    rows.interface_instances.push({ id: instance, interface_id: id, environment: 'prod', name: `Instance ${n}`, lifecycle: 'active' });
    rows.interface_bindings.push({ interface_id: id, interface_instance_id: instance, environment: 'prod', interface_leg_id: extract,
      source_instance_id: w.sourceProd, target_instance_id: w.hubProd, shared_config_id: w.common, shared_leg_id: w.extract, status: null },
    { id: loading, interface_id: id, interface_instance_id: instance, environment: 'prod', interface_leg_id: load,
      source_instance_id: w.hubProd, target_instance_id: lab, shared_config_id: null, shared_leg_id: null, status: 'active' });
    rows.interface_connection_links.push({ connection_id: primary, interface_binding_id: loading });
  }
  for (const [table, batch] of Object.entries(rows)) {
    const columns = [...new Set(batch.flatMap((row) => Object.keys(row)))];
    const params: unknown[] = [w.tenantId];
    const values = batch.map((row) => `($1, ${columns.map((column) => (row[column] === undefined ? 'DEFAULT' : `$${params.push(row[column])}`)).join(', ')})`);
    await runner.query(`INSERT INTO ${table} (tenant_id, ${columns.join(', ')}) VALUES ${values.join(', ')}`, params);
  }
  assert.deepEqual([await counted(runner, () => detail(h, people.full.c, 'applications', w.hub)),
    await counted(runner, () => detail(h, people.full.c, 'connections', primary))], single, 'as many queries for 3 and 63 interfaces');
  console.log(`  queries (application, connection): ${JSON.stringify(single)}`);
  const plain = await detail(h, people.full.c, 'applications', w.hub);
  assert.deepEqual([plain.data.interface_deployments.length, plain.data.interface_deployments_not_shown], [30, 33], 'the cap in rows');

  // The worst case: every name of 200 characters, quotes and backslashes (two characters each once serialized) and a pair.
  const heavy = `"\\😀${'"\\'.repeat(100)}`;
  for (const table of ['applications', 'interfaces', 'interface_instances', 'connections', 'interface_shared_legs']) {
    await runner.query(`UPDATE ${table} SET name = left(name || $2, 200) WHERE tenant_id = $1`, [w.tenantId, heavy]);
  }
  await runner.query(`UPDATE connections SET description = $3 WHERE tenant_id = $1 AND id = $2`, [w.tenantId, primary, 'd'.repeat(20000)]);
  // A rest heavy in names the tools add (the review's case): 252 countries of data residency of Hub, each named in the answer.
  const regions = new Intl.DisplayNames(['en'], { type: 'region' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const countries = letters.flatMap((a) => letters.map((b) => a + b)).filter((code) => { try { return regions.of(code) !== code; } catch { return false; } }).slice(0, 252);
  await runner.query(`INSERT INTO application_data_residency (tenant_id, application_id, country_iso) SELECT $1, $2, c FROM unnest($3::text[]) c`,
    [w.tenantId, w.hub, countries]);
  const residency = await detail(h, people.full.c, 'applications', w.hub);
  const residencySize = JSON.stringify(residency).length;
  const named = residency.data.data_residency.filter((row: any) => typeof row.country_iso_name === 'string').length;
  console.log(`  rest heavy in names: application ${residencySize} characters (${residency.data.interface_deployments.length} rows, ${named} countries named)`);
  assert.ok(named >= 240, `${named} countries named in the rest`);
  assert.ok(residencySize < 64000, `${residencySize} characters with a rest heavy in names, under 64,000`);
  assert.equal(residency.data.interface_deployments.length + residency.data.interface_deployments_not_shown, 63);
  await runner.query('DELETE FROM application_data_residency WHERE tenant_id = $1 AND application_id = $2', [w.tenantId, w.hub]);
  const companies = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city)
    SELECT $1, left('Company ' || g || ' ' || $2, 80), 'FR', 'Lille' FROM generate_series(1, 12) g RETURNING id`, [w.tenantId, heavy]);
  for (const { id } of companies) {
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [w.tenantId, w.hub, id]);
  }
  const [{ id: other }] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`,
    [w.tenantId, w.hub]);
  await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id)
    SELECT $1, $2, $3, c FROM unnest($4::uuid[]) c`, [w.tenantId, w.hub, w.hubProd, companies.slice(1).map((c: any) => c.id)]);
  await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`,
    [w.tenantId, w.hub, other, companies[0].id]);
  const serialized = (text: string | null) => (text === null ? 0 : JSON.stringify(text).length - 2);
  const whole = (text: string | null) => !text || !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);

  const app = await detail(h, people.full.c, 'applications', w.hub);
  const section = app.data.interface_deployments;
  assert.equal(section.length + app.data.interface_deployments_not_shown, 63);
  assert.equal(app.data.interface_count, 62);
  assert.match(app.data.interface_deployments_next, /interface_shared_legs with inventory_of/, 'Hub is a middleware');
  assert.match(app.data.interface_deployments_next, /not found by these filters/);
  assert.ok(!/\ball\b/.test(app.data.interface_deployments_next.replace('lists every row', '')), 'the filters are not said to find all');
  const appTexts = section.flatMap((r: any) => [r.deployment, r.interface_name, r.instance]);
  assert.ok(appTexts.every((text: string | null) => serialized(text) <= 100 && whole(text)), 'cut on the serialized size, never in a pair');
  assert.equal(app.data.texts_cut ?? 0, appTexts.filter((text: string | null) => text?.endsWith('…')).length);
  const appSize = JSON.stringify(app).length;
  assert.ok(section.length > 0, 'the rows still get what the rest leaves');

  const connection = await detail(h, people.full.c, 'connections', primary);
  const shown = connection.data.interface_links.length + connection.data.shared_configuration_links.length;
  assert.equal(shown + (connection.data.interface_links_not_shown ?? 0) + (connection.data.shared_configuration_links_not_shown ?? 0), 64,
    'sixty-two private links and two configurations, shown or counted');
  assert.match(connection.data.interface_links_next, /connection page lists every link/);
  const connectionTexts = [...connection.data.interface_links, ...connection.data.shared_configuration_links, ...connection.data.shared_configuration_usages]
    .flatMap((r: any) => [r.interface_name, r.instance, r.half_interface, r.source_deployment, r.target_deployment].filter((t) => t !== undefined));
  assert.ok(connectionTexts.every((text: string | null) => serialized(text) <= 100 && whole(text)));
  assert.ok(!UUID.test(JSON.stringify([section, connection.data.interface_links, connection.data.shared_configuration_links,
    connection.data.shared_configuration_usages])), 'no id in the worst case');
  assert.deepEqual(COUNTS.map((key) => connection.entity.metadata[key]), [62, 63, 124, 64]);
  const connectionSize = JSON.stringify(connection).length;
  console.log(`  worst case: application ${appSize} characters (${section.length} rows), connection ${connectionSize} (${shown} links)`);
  assert.ok(appSize < 64000 && connectionSize < 64000, 'the whole answer under the MCP server\'s 64,000');
}

/** Today's answers with the model off, as `origin/main` gives them (read there with the model off): keys and values. */
const TODAY_CONNECTION_METADATA = { connection_reference: 'CONN-1', topology: 'server_to_server', source: null, destination: null, protocols: null,
  criticality: null, data_class: null, contains_pii: false, risk_mode: 'derived', derived_interface_count: 2,
  topology_name: 'Server to server', risk_mode_name: 'Derived' };
const TODAY_CONNECTION_KEYS = ['classification_incomplete', 'connection_reference', 'contains_pii', 'created_at', 'criticality', 'data_class',
  'derived_interface_count', 'description', 'destination_asset_id', 'destination_entity_code', 'destination_server', 'destination_server_id',
  'effective_contains_pii', 'effective_criticality', 'effective_data_class', 'id', 'legs', 'lifecycle', 'lifecycle_name', 'name', 'protocol_codes',
  'protocols', 'risk_mode', 'risk_mode_name', 'servers', 'source_asset_id', 'source_entity_code', 'source_server', 'source_server_id', 'topology',
  'topology_name', 'updated_at'];
const TODAY_APPLICATION_KEYS = ['access_methods', 'all_companies', 'attachments', 'budget_lines_count', 'business_criticality_label',
  'business_criticality_rank', 'category', 'category_name', 'classification_justification', 'classification_review', 'classification_review_reason',
  'classification_review_state', 'classification_review_state_name', 'classification_reviewed_at', 'classification_reviewer_name',
  'classification_revision', 'companies', 'components', 'contains_pii', 'contracts_count', 'created_at', 'criticality', 'cyber_criticality',
  'cyber_criticality_label', 'cyber_criticality_rank', 'data_class', 'data_class_label', 'data_class_rank', 'data_residency', 'departments',
  'deployments', 'derived_total_users', 'description', 'disabled_at', 'editor', 'end_of_support_date', 'etl_enabled', 'external_facing',
  'go_live_date', 'hosting_model', 'id', 'instances', 'is_suite', 'last_dr_test', 'licensing', 'lifecycle', 'lifecycle_name', 'linked_budget_lines',
  'linked_contracts', 'links', 'mfa_supported', 'name', 'notes', 'open_vulnerabilities', 'owners', 'predecessor_id', 'projects', 'recovery_wave',
  'recovery_wave_label', 'recovery_wave_order', 'relation_counts', 'retired_date', 'rpo_minutes', 'rto_minutes', 'sequential_id',
  'severe_vulnerabilities', 'sso_enabled', 'status', 'status_name', 'suites', 'supplier_id', 'support_contacts', 'support_notes', 'updated_at',
  'users_mode', 'users_mode_name', 'users_override', 'users_year', 'version'];
const TODAY_LIST_KEYS = ['complete', 'filters_applied', 'filters_ignored', 'items', 'limit', 'page', 'returned', 'scope', 'sort', 'sort_ignored',
  'total', 'truncated'];

/** With the model off: today's details and list, keys and values. */
async function testModelOff(h: Harness, w: Mixed, people: Record<string, any>, primary: string) {
  const app = await detail(h, people.full.c, 'applications', w.hub);
  assert.deepEqual(Object.keys(app.data).sort(), TODAY_APPLICATION_KEYS);
  assert.equal(app.fields_withheld, undefined);
  for (const who of ['full', 'infrastructure']) {
    const connection = await detail(h, people[who].c, 'connections', primary);
    assert.deepEqual(Object.keys(connection.data).sort(), TODAY_CONNECTION_KEYS, who);
    assert.deepEqual(connection.entity.metadata, TODAY_CONNECTION_METADATA, who);
    assert.equal(connection.fields_withheld, undefined, who);
    const listed = await list(h, people[who].c);
    assert.deepEqual(Object.keys(listed).sort(), TODAY_LIST_KEYS, who);
    assert.deepEqual(listed.items.find((item: any) => item.id === primary).metadata, TODAY_CONNECTION_METADATA, who);
  }
}

async function run() {
  const h = await createHarness();
  const { Features } = require('../../config/features');
  const targetModel = Features.INTERFACE_TARGET_MODEL;
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    Features.INTERFACE_TARGET_MODEL = true;
    const elsewhere = await seedTwoSites(runner);
    const stranger = await person(runner, elsewhere.tenantId, 'Stranger', ['applications', 'infrastructure', 'companies']);
    const w = await seedMixedEnvironments(runner);
    await setCurrentTenant(runner, w.tenantId);
    const people: Record<string, any> = {
      full: await person(runner, w.tenantId, 'Full', ['applications', 'infrastructure', 'companies', 'departments']),
      applications: await person(runner, w.tenantId, 'Landscape', ['applications']),
      infrastructure: await person(runner, w.tenantId, 'Network', ['infrastructure']),
      contributor: await person(runner, w.tenantId, 'Business Contributor', ['applications']),
      noCompanies: await person(runner, w.tenantId, 'Landscape and network', ['applications', 'infrastructure']),
      budget: await person(runner, w.tenantId, 'Budget', ['budget']),
    };
    // A second Business Contributor who also holds the Network role: restricted on Applications, reader of Infrastructure.
    const [{ role_id: contributorRole }] = await runner.query('SELECT role_id FROM users WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, people.contributor.reader.userId]);
    const [{ role_id: networkRole }] = await runner.query('SELECT role_id FROM users WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, people.infrastructure.reader.userId]);
    const [{ id: both }] = await runner.query(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
      VALUES ($1, $2, 'Reader', 'Tester', $3, 'enabled') RETURNING id`, [w.tenantId, `reader-${randomUUID().slice(0, 8)}@example.test`, contributorRole]);
    await runner.query('INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3), ($1, $2, $4)', [w.tenantId, both, contributorRole, networkRole]);
    people.networkContributor = { c: { ...people.full.c, userId: both },
      reader: { tenantId: w.tenantId, userId: both, isAdmin: false, permissions: { applications: 'reader', infrastructure: 'reader' } } };
    await testApplication(h, runner, w, people);
    const { primary } = await testConnection(h, runner, w, people);
    // Another tenant's records are not found.
    await setCurrentTenant(runner, elsewhere.tenantId);
    await assert.rejects(() => detail(h, stranger.c, 'applications', w.hub), notFound);
    await assert.rejects(() => detail(h, stranger.c, 'connections', primary), notFound);
    await setCurrentTenant(runner, w.tenantId);
    await runner.query('SAVEPOINT volume');
    await testVolume(h, runner, w, people, primary);
    await runner.query('ROLLBACK TO SAVEPOINT volume');
    Features.INTERFACE_TARGET_MODEL = false;
    await testModelOff(h, w, people, primary);
  } finally {
    Features.INTERFACE_TARGET_MODEL = targetModel;
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-application-connection-interfaces.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
