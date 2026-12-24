import 'dotenv/config';
import 'reflect-metadata';
import { Application } from '../../applications/application.entity';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { TechnologyReachService } from '../../technologies/technology-reach.service';
import { TechnologyLinksService } from '../../technologies/technology-links.service';
import { AssetImpactService } from '../../assets/services/asset-impact.service';
import { AssetsListService } from '../../assets/services/assets-list.service';
import { Asset } from '../../assets/asset.entity';
import { readLocationRelations } from '../../locations/location-relations';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { loadAuditReferences } from '../../audit/audit-references';
import { RecordHistoryService } from '../../audit/record-history.service';
import { readableFamilies } from '../../audit/record-history/families';
import { seedPerson, type Level } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { AppInstancesService } from '../app-instances.service';
import { servedCompaniesOf } from '../../app-asset-assignments/served-companies';
import { AppAssetAssignmentsService } from '../../app-asset-assignments/app-asset-assignments.service';
import { AssetsCrudService } from '../../assets/services/assets-crud.service';
import { AssetsCsvService } from '../../assets/assets-csv.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { DEFAULT_HOSTING_TYPES, DEFAULT_TECHNOLOGY_FAMILIES } from '../../it-ops-settings/it-ops-settings.service';
import { OperatingSystemService } from '../../technologies/operating-system.service';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { pieces, piecesOf, seed } from './two-productions.fixtures';

// "Two productions": the readers of the deployments once an environment holds several of them
// (`two-productions.fixtures.ts`). Each reader names every deployment, merges none and repeats none.

/** Point 1: the Environments column names each environment once, its filter unchanged. */
async function testApplicationsListEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-list');
    const list = new ApplicationsListService(w.manager.getRepository(Application));
    const opts = { manager: w.manager, tenantId: w.tenantId };
    const text = await list.list({ filters: JSON.stringify({ environments: { filterType: 'text', type: 'equals', filter: 'prod,qa' } }) }, opts);
    assert.deepEqual(text.items.map((item: any) => item.id), [w.app], 'the column reads "prod,qa", each environment once');
    const set = await list.list({ filters: JSON.stringify({ environments: { filterType: 'set', values: ['prod'] } }) }, opts);
    assert.deepEqual(set.items.map((item: any) => item.id), [w.app], 'the set filter keeps the application once');
    const values = await list.listFilterValues({ fields: 'environments' }, opts);
    assert.deepEqual(values.environments, ['prod', 'qa']);
  });
}

/** Point 2: the reach names the deployment of each hosted row, and a server of one production never hides a path of the other. */
async function testTechnologyReach() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-reach');
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const esxi = await one(`INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 1, 'ESXi', 'hypervisor') RETURNING id`, [w.tenantId]);
    const pg = await one(`INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 2, 'PostgreSQL', 'database') RETURNING id`, [w.tenantId]);
    // srv-b (Production B) hosts srv-a (Production A) as a VM; ESXi on srv-b; PostgreSQL on the common server.
    await runner.query(`INSERT INTO asset_relations (tenant_id, asset_id, related_asset_id, relation_type) VALUES ($1, $2, $3, 'contains')`, [w.tenantId, w.srvB, w.srvA]);
    await runner.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id) VALUES ($1, $2, $3)`, [w.tenantId, w.srvB, esxi]);
    await runner.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id) VALUES ($1, $2, $3)`, [w.tenantId, w.srvCommon, pg]);
    const reach = new TechnologyReachService();

    const ofPg = (await reach.applicationsOfTechnologies(w.manager, w.tenantId, [pg])).filter((row) => row.kind === 'hosted');
    assert.deepEqual(ofPg.map((row) => row.app_instance_id).sort(), [w.prodA, w.prodB].sort(), 'one hosted row per production on the common server');
    for (const row of ofPg) {
      assert.equal(row.environment, 'prod');
      assert.deepEqual(piecesOf(row.deployment), pieces(w, row.app_instance_id), 'each row names its deployment');
    }

    const ofApp = (await reach.technologiesOfApplications(w.manager, w.tenantId, [w.app])).filter((row) => row.kind === 'hosted' && row.technology_id === esxi);
    const byDeployment = new Map(ofApp.map((row) => [row.app_instance_id, row]));
    assert.equal(ofApp.length, 2, 'ESXi reaches both productions');
    assert.equal(byDeployment.get(w.prodB)?.asset_id, w.srvB);
    assert.equal(byDeployment.get(w.prodB)?.via_asset_id, null, 'installed on its own server');
    assert.equal(byDeployment.get(w.prodA)?.asset_id, w.srvA, 'Production A keeps its row: the host is a server of Production B only');
    assert.equal(byDeployment.get(w.prodA)?.via_asset_id, w.srvB);
    assert.deepEqual(piecesOf(byDeployment.get(w.prodA)!.deployment), pieces(w, w.prodA));
  });
}

/** Point 3: the impact, the map's side panel, the location's Relations tab and the offered servers name each deployment. */
async function testServerAndLocationReaders() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-servers');
    const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

    const impact = await new AssetImpactService().impactOf(w.srvCommon, { manager: w.manager, tenantId: w.tenantId, applications: {}, processes: false });
    const ledger = impact.applications!.find((app) => app.id === w.app)!;
    assert.deepEqual(ledger.environments, ['prod'], 'the environments stay as they were');
    assert.deepEqual(ids(ledger.deployments), [w.prodA, w.prodB], 'both productions on the common server, each once');
    for (const deployment of ledger.deployments) assert.deepEqual(piecesOf(deployment), pieces(w, deployment.id));

    const summary = await new AssetsListService(w.manager.getRepository(Asset)).mapSummary(w.srvCommon, { manager: w.manager, tenantId: w.tenantId });
    assert.deepEqual(summary.assigned_applications.map((row: any) => row.app_instance_id).sort(), [w.prodA, w.prodB].sort(), 'one row per production, none merged');
    for (const row of summary.assigned_applications as any[]) assert.deepEqual(piecesOf(row.deployment), pieces(w, row.app_instance_id));

    const [{ location_id }] = await runner.query(`SELECT location_id FROM assets WHERE id = $1`, [w.srvA]);
    const relations = await readLocationRelations(w.manager, location_id, { access: { assets: true, applications: true } as any });
    const atLocation = relations.applications!.find((app) => app.id === w.app)!;
    assert.deepEqual(atLocation.environments, ['prod', 'qa']);
    assert.deepEqual(ids(atLocation.deployments), [w.prodA, w.prodB, w.prodGroup, w.qa], 'production first, then by label');
    assert.deepEqual(piecesOf(atLocation.deployments[2]), pieces(w, w.prodGroup), 'the shared one says so');

    const links = new TechnologyLinksService(null as any, new TechnologyReachService(), null as any);
    const servers = await links.deploymentServersOfApplication(w.app, { manager: w.manager, tenantId: w.tenantId });
    const common = servers.find((server) => server.asset_id === w.srvCommon)!;
    assert.deepEqual(common.environments, ['prod']);
    assert.deepEqual(ids(common.deployments), [w.prodA, w.prodB], 'the common server runs both productions');
    assert.deepEqual(ids(servers.find((server) => server.asset_id === w.srvGroup)!.deployments), [w.prodGroup]);
  });
}

/** Point 5: an entry on a deployment whose environment holds several names it whole, in the history and the audit log detail. */
async function testHistory() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-history');
    const audit = new AuditService(w.manager.getRepository(AuditLog));
    const instances = new AppInstancesService(null as any, null as any, null as any, null as any, audit, null as any);
    const reads: Record<string, Level> = { applications: 'reader', companies: 'reader' };
    const person = await seedPerson(runner, w.tenantId, { first: 'History', last: 'Reader' }, reads);
    await instances.update(w.prodA, { notes: 'Armor only' }, person.id, { manager: w.manager, tenantId: w.tenantId });
    await instances.update(w.qa, { notes: 'Shared QA' }, person.id, { manager: w.manager, tenantId: w.tenantId });

    const history = async (permissions: Record<string, Level>) => (await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions, manager: w.manager }, 'applications', w.app,
    )).items.filter((item) => item.subject.kind === 'instance');
    const items = await history(reads);
    const prod = items.find((item) => item.subject.label === 'prod');
    assert.deepEqual(prod?.subject.deployment, { name: null, companies: [{ id: w.A, name: 'Armor SA' }], shared: false }, 'Production A named whole');
    assert.equal(items.find((item) => item.subject.label === 'qa')?.subject.deployment, undefined, 'the only QA: its environment suffices');
    const withoutCompanies = await history({ applications: 'reader' });
    assert.deepEqual(withoutCompanies.find((item) => item.subject.label === 'prod')?.subject.deployment, { name: null, companies: null, shared: false }, 'companies withheld');

    const [entry] = await runner.query(`SELECT * FROM audit_log WHERE tenant_id = $1 AND table_name = 'app_instances' AND record_id = $2`, [w.tenantId, w.prodA]);
    const fakeAssignment = { ...entry, table_name: 'app_asset_assignments', record_id: null, before_json: null, after_json: { app_instance_id: w.prodA, asset_id: w.srvA, role: 'app' } };
    const reader = { manager: w.manager, tenantId: w.tenantId, userId: person.id, isAdmin: false, viewer: { userId: person.id, isAdmin: false } };
    const references = await loadAuditReferences(reader as any, fakeAssignment, readableFamilies({ isAdmin: false, permissions: reads } as any));
    assert.deepEqual((references.records?.[w.prodA] as any)?.deployment, { environment: 'prod', name: null, companies: [{ id: w.A, name: 'Armor SA' }], shared: false }, 'the audit log detail names the deployment');
  });
}

/** A deployment's companies, its creation and a deployment deleted since: each entry names its deployment. */
async function testHistoryDeploymentEntries() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-history-entries');
    const audit = new AuditService(w.manager.getRepository(AuditLog));
    const reads: Record<string, Level> = { applications: 'reader', companies: 'reader' };
    const person = await seedPerson(runner, w.tenantId, { first: 'History', last: 'Entries' }, reads);
    const parent = { table: 'applications' as const, id: w.app };
    const write = (entry: Parameters<AuditService['log']>[0]) => audit.log(entry, { manager: w.manager });
    await write({ table: 'app_instance_companies', recordId: w.prodA, action: 'update', before: [w.A], after: [w.A, w.B].sort(), userId: person.id, parent });
    await write({ table: 'app_instances', recordId: w.prodGroup, action: 'create', before: null, after: { id: w.prodGroup, application_id: w.app, environment: 'prod', name: 'Group' }, userId: person.id });
    const [{ id: gone }] = await runner.query(`SELECT gen_random_uuid()::text AS id`);
    await write({ table: 'app_instances', recordId: gone, action: 'create', before: null, after: { id: gone, application_id: w.app, environment: 'prod', name: 'Takeover' }, userId: person.id });
    await write({ table: 'app_instance_companies', recordId: gone, action: 'update', before: [], after: [w.A], userId: person.id, parent });
    await write({ table: 'app_instances', recordId: gone, action: 'delete', before: { id: gone, application_id: w.app, environment: 'prod', name: 'Takeover' }, after: null, userId: person.id });

    const items = (await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions: reads, manager: w.manager }, 'applications', w.app,
    )).items;
    const companies = items.find((item) => item.changes.some((change) => change.field === 'company_id' || change.field === 'company'));
    assert.ok(companies, 'the companies entry is listed');
    const onProdA = items.filter((item) => item.subject.deployment?.companies?.some((company) => company.id === w.A) && item.subject.deployment?.name === null);
    assert.equal(onProdA.length, 1, 'the companies entry of Production A');
    assert.equal(onProdA[0].subject.kind, 'instance', 'a deployment\'s companies are titled as the deployment, never as a segment');
    assert.equal(onProdA[0].subject.label, 'prod');
    const created = items.find((item) => item.action === 'create' && item.subject.deployment?.name === 'Group');
    assert.equal(created?.subject.label, 'prod', 'a creation in an environment holding several names its deployment under its environment');
    const goneEntries = items.filter((item) => item.subject.deployment?.name === 'Takeover');
    assert.equal(goneEntries.length, 3, 'a deployment deleted since reads by the name the journal keeps');
    for (const item of goneEntries) assert.equal(item.subject.label, 'prod');
  });
}

/** An interface's binding names its two ends: the application, and the deployment as its environment needs. */
async function testHistoryBindings() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-history-bindings');
    const audit = new AuditService(w.manager.getRepository(AuditLog));
    const reads: Record<string, Level> = { applications: 'reader', companies: 'reader' };
    const person = await seedPerson(runner, w.tenantId, { first: 'Binding', last: 'Reader' }, reads);
    const [{ id: iface }] = await runner.query(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, interface_reference)
       VALUES ($1, 'Ledger feed', 'Feed', $2, $2, 'operational', 'direct', 'INT-1') RETURNING id`,
      [w.tenantId, w.app],
    );
    const [{ id: leg }] = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'scheduled', 'batch', 'csv', 1) RETURNING id`,
      [w.tenantId, iface],
    );
    const binding = (environment: string, source: string, target: string) => ({ interface_id: iface, interface_leg_id: leg, environment, source_instance_id: source, target_instance_id: target });
    const [{ id: onProd }] = await runner.query(`SELECT gen_random_uuid()::text AS id`);
    const [{ id: onQa }] = await runner.query(`SELECT gen_random_uuid()::text AS id`);
    await audit.log({ table: 'interface_bindings', recordId: onProd, action: 'create', before: null, after: binding('prod', w.prodA, w.prodGroup), userId: person.id }, { manager: w.manager });
    await audit.log({ table: 'interface_bindings', recordId: onQa, action: 'delete', before: binding('qa', w.qa, w.qa), after: null, userId: person.id }, { manager: w.manager });

    const items = (await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions: reads, manager: w.manager }, 'interfaces', iface,
    )).items.filter((item) => item.subject.kind === 'binding');
    const prod = items.find((item) => item.subject.label === 'prod');
    assert.deepEqual(prod?.subject.bindingDeployments, {
      source: { environment: 'prod', name: null, companies: [{ id: w.A, name: 'Armor SA' }], shared: false, application: 'Ledger' },
      target: { environment: 'prod', name: 'Group', companies: [], shared: true, application: 'Ledger' },
    }, 'both productions named whole');
    const onlyQa = { environment: 'qa', name: null, companies: null, shared: false, application: 'Ledger' };
    assert.deepEqual(items.find((item) => item.subject.label === 'qa')?.subject.bindingDeployments, { source: onlyQa, target: onlyQa }, 'the only QA: its environment suffices');
    assert.ok(items.every((item) => item.subject.leg === undefined), 'a direct route: its single leg is not named');

    // The audit log detail of the binding names each deployment by its label.
    const [row] = await runner.query(`SELECT * FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_bindings' AND record_id = $2`, [w.tenantId, onProd]);
    const reader = { manager: w.manager, tenantId: w.tenantId, userId: person.id, isAdmin: false, viewer: { userId: person.id, isAdmin: false } };
    const references = await loadAuditReferences(reader as any, row, readableFamilies({ isAdmin: false, permissions: reads } as any));
    assert.deepEqual((references.records?.[w.prodA] as any)?.deployment, { environment: 'prod', name: null, companies: [{ id: w.A, name: 'Armor SA' }], shared: false }, 'the source deployment');
    assert.equal((references.records?.[w.prodGroup] as any)?.deployment?.name, 'Group', 'the target deployment');
  });
}

/** A binding of a route with several legs names its leg, also for a leg removed since, by its last snapshot. */
async function testHistoryBindingLegs() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-history-binding-legs');
    const audit = new AuditService(w.manager.getRepository(AuditLog));
    const reads: Record<string, Level> = { applications: 'reader' };
    const person = await seedPerson(runner, w.tenantId, { first: 'Leg', last: 'Reader' }, reads);
    const [{ id: iface }] = await runner.query(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, interface_reference)
       VALUES ($1, 'Ledger relay', 'Feed', $2, $2, 'operational', 'via_middleware', 'INT-2') RETURNING id`,
      [w.tenantId, w.app],
    );
    const leg = async (type: string, order: number) => String((await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, $3, 'source', 'middleware', 'scheduled', 'batch', 'csv', $4) RETURNING id`,
      [w.tenantId, iface, type, order],
    ))[0].id);
    const extract = await leg('extract', 1);
    const transform = await leg('transform', 2);
    const load = await leg('load', 3);
    // The load leg is removed since: the journal keeps its last snapshot. Another leg was never named there.
    await audit.log({ table: 'interface_legs', recordId: iface, action: 'update', before: [{ id: load, leg_type: 'load', order_index: 3 }], after: [{ id: load, leg_type: 'load', order_index: 3, job_name: 'nightly' }], userId: person.id }, { manager: w.manager });
    await runner.query(`DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2`, [w.tenantId, load]);
    const [{ id: unknownLeg }] = await runner.query(`SELECT gen_random_uuid()::text AS id`);
    for (const legId of [extract, transform, load, unknownLeg]) {
      const [{ id }] = await runner.query(`SELECT gen_random_uuid()::text AS id`);
      await audit.log({ table: 'interface_bindings', recordId: id, action: 'create', before: null, after: { interface_id: iface, interface_leg_id: legId, environment: 'qa', source_instance_id: w.qa, target_instance_id: w.qa }, userId: person.id }, { manager: w.manager });
    }

    const items = (await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions: reads, manager: w.manager }, 'interfaces', iface,
    )).items.filter((item) => item.subject.kind === 'binding');
    // Two bindings in the same environment are told apart by their leg; the removed leg reads as the
    // journal keeps it; a leg the journal never named reads by its environment alone.
    assert.deepEqual(items.map((item) => item.subject.leg ?? '').sort(), ['', 'extract', 'load', 'transform'], 'each binding named by its leg');
  });
}

/** Point 7: the companies a server serves, computed (a member through its cluster, a shared deployment bringing its application's), in its read, the list (column, filter, values) and the export. */
async function testServedCompanies() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-served');
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const [{ location_id }] = await runner.query(`SELECT location_id FROM assets WHERE id = $1`, [w.srvA]);
    const asset = (name: string, reference: string, cluster = false) => one(
      `INSERT INTO assets (tenant_id, name, asset_reference, kind, provider, environment, status, is_cluster, location_id, created_at, updated_at)
       VALUES ($1, $2, $3, 'physical_server', 'on_premise', 'prod', 'active', $4, $5, now(), now()) RETURNING id`,
      [w.tenantId, name, reference, cluster, location_id]);
    // A cluster carrying Production A, its member inheriting it; a server of nothing.
    const cluster = await asset('cl-a', 'AST-6', true);
    const node = await asset('node-a', 'AST-7');
    const lonely = await asset('srv-lonely', 'AST-8');
    await runner.query(`INSERT INTO asset_cluster_members (tenant_id, cluster_id, asset_id) VALUES ($1, $2, $3)`, [w.tenantId, cluster, node]);
    await runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [w.tenantId, w.prodA, cluster]);

    const served = await servedCompaniesOf(w.manager, w.tenantId, [w.srvA, w.srvB, w.srvCommon, w.srvGroup, w.srvQa, cluster, node, lonely]);
    const names = (id: string) => (served.get(id) ?? []).map((company) => company.name);
    assert.deepEqual(names(w.srvA), ['Armor SA'], 'Production A serves A');
    assert.deepEqual(names(w.srvB), ['Bretagne SAS']);
    assert.deepEqual(names(w.srvCommon), ['Armor SA', 'Bretagne SAS'], 'the common server serves both');
    assert.deepEqual(names(w.srvGroup), ['Armor SA', 'Bretagne SAS'], 'a shared deployment brings every company of its application');
    assert.deepEqual(names(node), ['Armor SA'], 'a member through its cluster');
    assert.deepEqual(names(lonely), [], 'nothing deployed: none');


    const list = new AssetsListService(w.manager.getRepository(Asset));
    const opts = { manager: w.manager, tenantId: w.tenantId };
    const filtered = async (values: Array<string | null>) => (await list.list({ sort: 'name:ASC', filters: JSON.stringify({ served_companies: { filterType: 'set', values } }) }, opts)).items.map((item: any) => item.name);
    assert.deepEqual(await filtered(['Bretagne SAS']), ['srv-b', 'srv-common', 'srv-group', 'srv-qa']);
    assert.deepEqual(await filtered([null]), ['srv-lonely'], '"None": a server that serves no company');
    assert.deepEqual(await filtered(['Armor SA', null]), ['cl-a', 'node-a', 'srv-a', 'srv-common', 'srv-group', 'srv-lonely', 'srv-qa']);
    const all = await list.list({ sort: 'name:ASC', limit: 50 }, opts);
    assert.deepEqual(all.items.find((item: any) => item.name === 'srv-common')?.served_companies, ['Armor SA', 'Bretagne SAS'], 'the list column');
    const values = await list.listFilterValues({ fields: 'served_companies' }, opts);
    assert.deepEqual(values.served_companies, ['Armor SA', 'Bretagne SAS', null]);

    const settings: any = { serverKinds: [], lifecycleStates: [], domains: [], adminZones: [], ipAddressTypes: [], technologyFamilies: DEFAULT_TECHNOLOGY_FAMILIES, hostingTypes: DEFAULT_HOSTING_TYPES };
    const itOps = { getSettings: async () => settings, getSettingsForWrite: async () => settings };
    const audit = { log: async () => undefined };
    const operatingSystems = new OperatingSystemService(audit as any, itOps as any, new TechnologyCatalogService(audit as any, itOps as any));
    const read = await new AssetsCrudService(w.manager.getRepository(Asset), null as any, null as any, null as any, null as any, operatingSystems)
      .get(w.srvCommon, { manager: w.manager, tenantId: w.tenantId } as any);
    assert.deepEqual(read.served_companies, [{ id: w.A, name: 'Armor SA' }, { id: w.B, name: 'Bretagne SAS' }], 'the asset read');

    const csv = new AssetsCsvService(new CsvExportService(new CsvResolverService()), null as any, itOps as any, operatingSystems, list);
    const exported = await csv.export({ manager: w.manager, tenantId: w.tenantId, language: 'en', scope: 'data', fields: ['name', 'served_companies'], query: { sort: 'name:ASC' } });
    const lines = String(exported.content).replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    assert.equal(lines[0], 'Name,Companies served');
    assert.ok(lines.includes('srv-common,"Armor SA, Bretagne SAS"'), lines.join('\n'));
    assert.ok(lines.includes('srv-lonely,'), lines.join('\n'));
  });
}

/** Point 8: the other readers aligned: a server's Deployments tab, the application's map panel and its read. */
async function testOtherReaders() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'two-prod-others');
    const opts = { manager: w.manager, tenantId: w.tenantId };
    const onCommon = await new AppAssetAssignmentsService(null as any, null as any, null as any, null as any, null as any).listByAsset(w.srvCommon, opts);
    assert.deepEqual(onCommon.map((row: any) => [row.app_instance_id, piecesOf(row.deployment)]).sort(),
      [[w.prodA, pieces(w, w.prodA)], [w.prodB, pieces(w, w.prodB)]].sort(), 'the server\'s tab names both productions');
    const summary = await new ApplicationsListService(w.manager.getRepository(Application)).mapSummary(w.app, opts);
    const common = (summary.assigned_servers as any[]).filter((row) => row.id === w.srvCommon);
    assert.deepEqual(common.map((row) => row.app_instance_id).sort(), [w.prodA, w.prodB].sort(), 'the map panel: the common server once per production');
    for (const row of common) assert.deepEqual(piecesOf(row.deployment), pieces(w, row.app_instance_id));
    const listed = await new ApplicationsListService(w.manager.getRepository(Application)).list({ include: 'instances' }, opts);
    const instances = (listed.items.find((item: any) => item.id === w.app) as any).instances as any[];
    assert.deepEqual(instances.map((row) => [row.id, piecesOf(row)]).sort(), [w.prodA, w.prodB, w.prodGroup, w.qa].map((id) => [id, pieces(w, id)]).sort(), 'the list\'s deployments');
  });
}

void runSpecs('two-productions', [
  ['applications list: each environment once', testApplicationsListEnvironments],
  ['technology reach: rows per deployment', testTechnologyReach],
  ['impact, map panel, location, offered servers: each deployment named', testServerAndLocationReaders],
  ['history and audit log detail: a deployment named whole', testHistory],
  ['history: companies, creation and deleted deployment named', testHistoryDeploymentEntries],
  ['history: a binding names its deployments', testHistoryBindings],
  ['history: a binding names its leg when the route has several', testHistoryBindingLegs],
  ['companies served by a server', testServedCompanies],
  ['other readers: server tab, map panel, list', testOtherReaders],
]);
