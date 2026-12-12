import type { EntityManager, QueryRunner } from 'typeorm';
import { seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The "two productions" case of the deployment readers: an application of two companies A and B,
// with Production A and Production B (each on its own server, both on a common server), a shared
// Production named "Group", and a shared QA. Every server is at the location Brest.

export type World = {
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

export async function seed(runner: QueryRunner, tag: string): Promise<World> {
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

/** The pieces of a deployment's label a row carries, as the tests compare them. */
export const pieces = (w: World, id: string | null) => {
  const label: Record<string, { name: string | null; companies: string[]; shared: boolean; alone: boolean }> = {
    [w.prodA]: { name: null, companies: [w.A], shared: false, alone: false },
    [w.prodB]: { name: null, companies: [w.B], shared: false, alone: false },
    [w.prodGroup]: { name: 'Group', companies: [], shared: true, alone: false },
    [w.qa]: { name: null, companies: [], shared: true, alone: true },
  };
  return id ? label[id] : null;
};
export const piecesOf = (deployment: { name: string | null; companies: Array<{ id: string }>; shared: boolean; alone: boolean } | null) =>
  deployment ? { name: deployment.name, companies: deployment.companies.map((company) => company.id), shared: deployment.shared, alone: deployment.alone } : null;
