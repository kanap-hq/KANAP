import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager, QueryRunner } from 'typeorm';
import { Application } from '../../applications/application.entity';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { TechnologyReachService } from '../../technologies/technology-reach.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// "Two productions": the readers of the deployments once an environment holds several of them. The
// case: an application of two companies A and B, with Production A and Production B (each on its
// own server, both on a common server), a shared Production named "Group", and a shared QA. Each
// reader names every deployment, merges none and repeats none.

type World = {
  tenantId: string;
  app: string;
  A: string;
  B: string;
  prodA: string;
  prodB: string;
  prodGroup: string;
  qa: string;
  srvA: string;
  srvB: string;
  srvCommon: string;
  srvGroup: string;
  srvQa: string;
  manager: EntityManager;
};

async function seed(runner: QueryRunner, tag: string): Promise<World> {
  const tenantId = await seedTenant(runner, tag);
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const A = await company('Armor SA');
  const B = await company('Bretagne SAS');
  const app = await one(`INSERT INTO applications (tenant_id, name, sequential_id, status) VALUES ($1, 'Ledger', 'APP-1', 'enabled') RETURNING id`, [tenantId]);
  for (const id of [A, B]) {
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, app, id]);
  }
  const deployment = async (environment: string, companies: string[], name: string | null = null) => {
    const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, app, environment, name]);
    for (const company of companies) {
      await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, app, id, company]);
    }
    return id;
  };
  const prodA = await deployment('prod', [A]);
  const prodB = await deployment('prod', [B]);
  const prodGroup = await deployment('prod', [], 'Group');
  const qa = await deployment('qa', []);
  const location = await one(`INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, 'Brest', 'on_prem', 'LOC-BRE') RETURNING id`, [tenantId]);
  const server = (name: string, reference: string) => one(
    `INSERT INTO assets (tenant_id, name, asset_reference, kind, provider, environment, status, location_id, created_at, updated_at)
     VALUES ($1, $2, $3, 'physical_server', 'on_premise', 'prod', 'active', $4, now(), now()) RETURNING id`,
    [tenantId, name, reference, location],
  );
  const srvA = await server('srv-a', 'AST-1');
  const srvB = await server('srv-b', 'AST-2');
  const srvCommon = await server('srv-common', 'AST-3');
  const srvGroup = await server('srv-group', 'AST-4');
  const srvQa = await server('srv-qa', 'AST-5');
  const assign = (instance: string, asset: string, role: string) => runner.query(
    `INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, $4)`, [tenantId, instance, asset, role]);
  await assign(prodA, srvA, 'app');
  await assign(prodB, srvB, 'app');
  await assign(prodA, srvCommon, 'db');
  await assign(prodB, srvCommon, 'db');
  await assign(prodGroup, srvGroup, 'app');
  await assign(qa, srvQa, 'app');
  return { tenantId, app, A, B, prodA, prodB, prodGroup, qa, srvA, srvB, srvCommon, srvGroup, srvQa, manager: runner.manager };
}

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

/** The pieces of a deployment's label a row carries, as the tests compare them. */
const pieces = (w: World, id: string | null) => {
  const label: Record<string, { name: string | null; companies: string[]; shared: boolean; alone: boolean }> = {
    [w.prodA]: { name: null, companies: [w.A], shared: false, alone: false },
    [w.prodB]: { name: null, companies: [w.B], shared: false, alone: false },
    [w.prodGroup]: { name: 'Group', companies: [], shared: true, alone: false },
    [w.qa]: { name: null, companies: [], shared: true, alone: true },
  };
  return id ? label[id] : null;
};
const piecesOf = (deployment: { name: string | null; companies: Array<{ id: string }>; shared: boolean; alone: boolean } | null) =>
  deployment ? { name: deployment.name, companies: deployment.companies.map((company) => company.id), shared: deployment.shared, alone: deployment.alone } : null;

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

void runSpecs('two-productions', [
  ['applications list: each environment once', testApplicationsListEnvironments],
  ['technology reach: rows per deployment', testTechnologyReach],
]);
