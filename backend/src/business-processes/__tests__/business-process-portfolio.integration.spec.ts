import 'dotenv/config';
import 'reflect-metadata';
import dataSource from '../../data-source';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { BusinessProcessPortfolioController } from '../business-process-portfolio.controller';

// The requests and the projects a business process carries (`GET /business-processes/:id/portfolio`,
// lot N3): a process shows what it carries and what its sub-processes carry, at every level, each
// row naming the sub-process it comes from. A side is null without the read of that module, a
// Business Contributor sees only the records they take part in, and nothing of another organisation
// comes out.

const READS = { business_processes: 'reader', portfolio_requests: 'reader', portfolio_projects: 'reader' };

const controller = new BusinessProcessPortfolioController();

function ctx(runner: { manager: any }, tenantId: string, permissions: Record<string, string>, userId: string | null) {
  return { tenantId, userId, isAdmin: false, permissions, manager: runner.manager } as any;
}

type Row = { id: string; item_number: number | null; name: string; status: string | null; via: { id: string; name: string; path: string } | null };

/** A process and its sub-processes, three levels: Production › Aging › Caves. */
async function tree(runner: { query: (sql: string, params?: unknown[]) => Promise<any[]> }, tenantId: string) {
  const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
  const production = await one(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Production') RETURNING id`, [tenantId]);
  const aging = await one(`INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, 'Aging', $2) RETURNING id`, [tenantId, production]);
  const caves = await one(`INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, 'Caves', $2) RETURNING id`, [tenantId, aging]);
  return { production, aging, caves };
}

async function testPortfolioOfTheProcess() {
  assert.deepEqual(
    Reflect.getMetadata(REQUIRE_LEVEL_KEY, (BusinessProcessPortfolioController.prototype as any).portfolio),
    { resource: 'business_processes', level: 'reader' },
    'the route reads a process',
  );
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-portfolio');
    const { production, aging, caves } = await tree(runner, tenantId);
    const request = async (number: number, name: string) => (await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'approved') RETURNING id`,
      [tenantId, number, name],
    ))[0].id as string;
    const project = async (number: number, name: string) => (await runner.query(
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'in_progress') RETURNING id`,
      [tenantId, number, name],
    ))[0].id as string;
    const link = (table: string, owner: string, target: string) => async (ownerId: string, processId: string) => {
      await runner.query(`INSERT INTO ${table} (tenant_id, ${owner}, ${target}) VALUES ($1, $2, $3)`, [tenantId, ownerId, processId]);
    };
    const linkRequest = link('portfolio_request_business_processes', 'request_id', 'business_process_id');
    const linkProject = link('portfolio_project_business_processes', 'project_id', 'business_process_id');

    const own = await request(1, 'Own request');
    const below = await request(2, 'Request two levels down');
    const carried = await project(1, 'Project one level down');
    await linkRequest(own, production);
    await linkRequest(below, caves);
    await linkProject(carried, aging);

    const body = await controller.portfolio(production, ctx(runner, tenantId, READS, null)) as { requests: Row[]; projects: Row[] };
    assert.deepEqual(body.requests.map((row) => [row.name, row.via?.name ?? null]), [
      ['Own request', null],
      ['Request two levels down', 'Caves'],
    ], 'the direct link first, then the one of a sub-process two levels down');
    assert.deepEqual(body.requests[1].via, { id: caves, name: 'Caves', path: 'Production › Aging › Caves' });
    assert.deepEqual(body.projects.map((row) => [row.name, row.via?.name ?? null]), [['Project one level down', 'Aging']]);
    assert.equal(body.projects[0].item_number, 1);
    assert.equal(body.projects[0].status, 'in_progress');

    // A row linked to the process and to one of its sub-processes comes out once, as a direct one.
    await linkProject(carried, production);
    const twice = await controller.portfolio(production, ctx(runner, tenantId, READS, null)) as { projects: Row[] };
    assert.deepEqual(twice.projects.map((row) => [row.name, row.via]), [['Project one level down', null]]);

    // Read from a sub-process, the walk goes down only: the link of Caves is its own, and what the
    // parent carries (the project of Aging) does not come out of it.
    const fromCaves = await controller.portfolio(caves, ctx(runner, tenantId, READS, null)) as { requests: Row[]; projects: Row[] };
    assert.deepEqual(fromCaves.requests.map((row) => [row.name, row.via]), [['Request two levels down', null]]);
    assert.deepEqual(fromCaves.projects, []);
  });
}

/**
 * A row linked to two branches of the tree comes out with the sub-process the tree puts first:
 * "Sales › Leads" before "Sales - EMEA" in the tree, and after it as a joined path.
 */
async function testPortfolioTreeOrder() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-portfolio-tree-order');
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;
    const production = await one(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Production') RETURNING id`, [tenantId]);
    const sales = await one(`INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, 'Sales', $2) RETURNING id`, [tenantId, production]);
    const leads = await one(`INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, 'Leads', $2) RETURNING id`, [tenantId, sales]);
    const emea = await one(`INSERT INTO business_processes (tenant_id, name, parent_id) VALUES ($1, 'Sales - EMEA', $2) RETURNING id`, [tenantId, production]);

    const request = async (number: number, name: string, processId: string) => {
      const id = await one(
        `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'approved') RETURNING id`,
        [tenantId, number, name],
      );
      await runner.query(
        `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
        [tenantId, id, processId],
      );
      return id;
    };
    // The first request is linked to both branches, the second to one of them.
    const crm = await request(1, 'CRM rollout', leads);
    await request(2, 'EMEA pricing', emea);
    await runner.query(
      `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
      [tenantId, crm, emea],
    );

    const body = await controller.portfolio(production, ctx(runner, tenantId, READS, null)) as { requests: Row[] };
    assert.deepEqual(
      body.requests.map((row) => [row.name, row.via?.name ?? null]),
      [['CRM rollout', 'Leads'], ['EMEA pricing', 'Sales - EMEA']],
      'the tree puts "Sales › Leads" before "Sales - EMEA", the joined path the other way round',
    );
    assert.deepEqual(body.requests[0].via, { id: leads, name: 'Leads', path: 'Production › Sales › Leads' });
    assert.deepEqual(body.requests[1].via, { id: emea, name: 'Sales - EMEA', path: 'Production › Sales - EMEA' });
  });
}

async function testPortfolioFollowsTheReads() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-portfolio-reads');
    const { production } = await tree(runner, tenantId);
    const requestId = (await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 1, 'Own request', 'approved') RETURNING id`,
      [tenantId],
    ))[0].id as string;
    await runner.query(
      `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
      [tenantId, requestId, production],
    );

    const withoutRequests = await controller.portfolio(production, ctx(runner, tenantId, { ...READS, portfolio_requests: '' }, null)) as any;
    assert.equal(withoutRequests.requests, null, 'no read of the requests: the side is null');
    assert.deepEqual(withoutRequests.projects, [], 'the projects are still read');
    const withoutProjects = await controller.portfolio(production, ctx(runner, tenantId, { ...READS, portfolio_projects: '' }, null)) as any;
    assert.equal(withoutProjects.projects, null);
    assert.equal(withoutProjects.requests.length, 1);
    const withoutBoth = await controller.portfolio(production, ctx(runner, tenantId, { business_processes: 'reader' }, null)) as any;
    assert.deepEqual([withoutBoth.requests, withoutBoth.projects], [null, null]);
  });
}

async function testPortfolioContributorScope() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-portfolio-contributor');
    const { production } = await tree(runner, tenantId);
    const one = async (sql: string, params: unknown[]) => (await runner.query(sql, params))[0];
    const contributorId = (await one(
      `INSERT INTO users (tenant_id, email, role_id, first_name, last_name) VALUES ($1, $2, $3, 'Luc', 'Bernard') RETURNING id`,
      [tenantId, `bp-${tenantId.slice(0, 8)}-bc@example.test`,
        (await one(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor') RETURNING id`, [tenantId])).id],
    )).id as string;

    const request = async (number: number, name: string, requestorId: string | null) => {
      const id = (await one(
        `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, requestor_id) VALUES ($1, $2, $3, 'approved', $4) RETURNING id`,
        [tenantId, number, name, requestorId],
      )).id as string;
      await runner.query(
        `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
        [tenantId, id, production],
      );
      return id;
    };
    const project = async (number: number, name: string, sponsorId: string | null) => {
      const id = (await one(
        `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, business_sponsor_id) VALUES ($1, $2, $3, 'in_progress', $4) RETURNING id`,
        [tenantId, number, name, sponsorId],
      )).id as string;
      await runner.query(
        `INSERT INTO portfolio_project_business_processes (tenant_id, project_id, business_process_id) VALUES ($1, $2, $3)`,
        [tenantId, id, production],
      );
      return id;
    };
    const theirs = await request(1, 'Their request', contributorId);
    const foreignRequest = await request(2, 'Another request', null);
    const theirProject = await project(1, 'Their project', contributorId);
    await project(2, 'Another project', null);

    const contributor = await controller.portfolio(production, ctx(runner, tenantId, READS, contributorId)) as { requests: Row[]; projects: Row[] };
    assert.deepEqual(contributor.requests.map((row) => row.id), [theirs], 'a request they do not take part in is hidden');
    assert.notEqual(contributor.requests[0].id, foreignRequest);
    assert.deepEqual(contributor.projects.map((row) => row.id), [theirProject]);

    const reader = await controller.portfolio(production, ctx(runner, tenantId, READS, null)) as { requests: Row[]; projects: Row[] };
    assert.equal(reader.requests.length, 2, 'anyone who reads the module sees them all');
    assert.equal(reader.projects.length, 2);
  });
}

async function testPortfolioOfAnotherOrganisation() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-portfolio-tenant');
    const { production } = await tree(runner, tenantId);
    const requestId = (await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 1, 'Own request', 'approved') RETURNING id`,
      [tenantId],
    ))[0].id as string;
    await runner.query(
      `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
      [tenantId, requestId, production],
    );

    const otherTenant = await seedTenant(runner, 'bp-portfolio-tenant-other');
    const { production: otherProduction } = await tree(runner, otherTenant);
    const otherRequestId = (await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 9, 'Other request', 'approved') RETURNING id`,
      [otherTenant],
    ))[0].id as string;
    await runner.query(
      `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id) VALUES ($1, $2, $3)`,
      [otherTenant, otherRequestId, otherProduction],
    );

    await setTenant(runner, tenantId);
    const body = await controller.portfolio(production, ctx(runner, tenantId, READS, null)) as { requests: Row[] };
    assert.deepEqual(body.requests.map((row) => row.name), ['Own request'], 'nothing of another organisation');
    // The process of the other organisation is not this tenant's: it is not found, not empty.
    await assert.rejects(() => controller.portfolio(otherProduction, ctx(runner, tenantId, READS, null)), /Business process not found/);
  });
}

void runSpecs('business-process-portfolio.integration.spec', [
  ['the process and its sub-processes', testPortfolioOfTheProcess],
  ['the sub-process the tree puts first', testPortfolioTreeOrder],
  ['a side is null without its read', testPortfolioFollowsTheReads],
  ['a business contributor sees the records they take part in', testPortfolioContributorScope],
  ['another organisation stays out', testPortfolioOfAnotherOrganisation],
]);

// `dataSource` is imported so the CI runner schedules this spec on the database lane.
void dataSource;