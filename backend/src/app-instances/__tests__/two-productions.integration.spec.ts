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

void runSpecs('two-productions', [
  ['applications list: each environment once', testApplicationsListEnvironments],
  ['technology reach: rows per deployment', testTechnologyReach],
  ['impact, map panel, location, offered servers: each deployment named', testServerAndLocationReaders],
  ['history and audit log detail: a deployment named whole', testHistory],
]);
