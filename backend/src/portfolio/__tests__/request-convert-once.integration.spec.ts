// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { ItemNumberService } from '../../common/item-number.service';
import { PortfolioProject } from '../portfolio-project.entity';
import { PortfolioRequest } from '../portfolio-request.entity';
import {
  PortfolioRelationsService,
  type ProjectRelationsAccess,
  type ProjectRelationsContext,
} from '../portfolio-relations.service';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import {
  assert,
  captureAudit,
  inRolledBackTransaction,
  runSpecs,
  seedTenant,
} from '../../spend/__tests__/round-inputs.fixtures';

// An approved request converts once. Converting it again is a 400 and writes no project.
// A second project for the same need is created from the portfolio and linked to the request.
// The request's business processes travel with the conversion, then live apart: unlinking one on
// the project side leaves the request with both.

const ALREADY_CONVERTED = 'This request has already been converted to a project.';

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const rows = await runner.query(sql, params);
  return rows[0].id as string;
}

async function seed(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'req-convert');
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Member') RETURNING id`, [tenantId]);
  const userId = await one(
    runner,
    `INSERT INTO users (tenant_id, email, role_id, first_name, last_name) VALUES ($1, $2, $3, 'Ada', 'Spec') RETURNING id`,
    [tenantId, `ada-${randomUUID().slice(0, 8)}@example.test`, role],
  );
  const requestId = await one(
    runner,
    `INSERT INTO portfolio_requests (tenant_id, name, item_number, status, requestor_id) VALUES ($1, 'Cave climate', 3, 'approved', $2) RETURNING id`,
    [tenantId, userId],
  );
  return { tenantId, userId, requestId };
}

function crudFor(runner: QueryRunner, audit = captureAudit()) {
  return new PortfolioProjectsCrudService(
    runner.manager.getRepository(PortfolioProject),
    runner.manager.getRepository(PortfolioRequest),
    audit as any,
    { calculateEffortFromCriteria: async () => ({ estimated_effort_it: 0, estimated_effort_business: 0 }) } as any,
    { notifyTeamAdded: () => undefined, notifyItLeadOfTeamChange: () => undefined } as any,
    new ItemNumberService(),
    { createProjectPurposeFromRequest: async () => undefined } as any,
    undefined as any,
  );
}

async function projectCount(runner: QueryRunner, tenantId: string): Promise<number> {
  const [row] = await runner.query(
    `SELECT count(*)::int AS n FROM portfolio_projects WHERE tenant_id = $1`,
    [tenantId],
  );
  return row.n as number;
}

/** The business processes a request or a project holds, sorted here so the order never depends
 * on the database collation. */
async function processIdsOf(runner: QueryRunner, table: string, ownerColumn: string, ownerId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await runner.query(
    `SELECT business_process_id::text AS id FROM ${table} WHERE ${ownerColumn} = $1`,
    [ownerId],
  );
  return rows.map((row) => row.id).sort();
}

/** The processes of the seeded request, linked to it. */
async function seedRequestProcesses(runner: QueryRunner, tenantId: string, requestId: string): Promise<[string, string]> {
  const first = await one(
    runner,
    `INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Order to cash') RETURNING id`,
    [tenantId],
  );
  const second = await one(
    runner,
    `INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Procure to pay') RETURNING id`,
    [tenantId],
  );
  await runner.query(
    `INSERT INTO portfolio_request_business_processes (tenant_id, request_id, business_process_id)
     VALUES ($1, $2, $3), ($1, $2, $4)`,
    [tenantId, requestId, first, second],
  );
  return [first, second];
}

/** The relations context of a person who reads and writes every section of the tab. */
function relationsContext(runner: QueryRunner, data: { tenantId: string; userId: string }): ProjectRelationsContext {
  const access: ProjectRelationsAccess = {
    budget_lines: true, applications: true, assets: true, technologies: true, processes: true, source_requests: true,
  };
  return {
    manager: runner.manager,
    tenantId: data.tenantId,
    userId: data.userId,
    access,
    writes: { processes: true },
  };
}

function messageOf(err: unknown): string {
  if (!(err instanceof BadRequestException)) return '';
  const response = err.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  return Array.isArray(message) ? message.join(' ') : String(message ?? err.message);
}

/** Its applications and assets follow into the project, with a row in the project's History; the request keeps its own. */
async function testLinksFollow() {
  await inRolledBackTransaction(async (runner) => {
    const data = await seed(runner);
    const app = await one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Cave monitoring') RETURNING id`, [data.tenantId]);
    const asset = await one(runner, `INSERT INTO assets (tenant_id, name, kind, environment, is_cluster) VALUES ($1, 'SRV-CAVE', 'vm', 'prod', false) RETURNING id`, [data.tenantId]);
    await runner.query(`INSERT INTO portfolio_request_applications (tenant_id, request_id, application_id) VALUES ($1, $2, $3)`, [data.tenantId, data.requestId, app]);
    await runner.query(`INSERT INTO portfolio_request_assets (tenant_id, request_id, asset_id) VALUES ($1, $2, $3)`, [data.tenantId, data.requestId, asset]);
    const audit = captureAudit();
    const project = await crudFor(runner, audit).convertFromRequest(data.requestId, {}, data.tenantId, data.userId, { manager: runner.manager, userId: data.userId });
    for (const [table, column, id] of [['application_projects', 'application_id', app], ['asset_projects', 'asset_id', asset]]) {
      const rows = await runner.query(`SELECT ${column} AS id, project_id, tenant_id FROM ${table} WHERE ${column} = $1`, [id]);
      assert.deepEqual(rows, [{ id, project_id: project.id, tenant_id: data.tenantId }], table);
      const written = audit.entries.filter((row: any) => row.table === table && row.recordId === project.id);
      assert.deepEqual(written.map((row: any) => [row.before, row.after, row.userId]), [[{ ids: [] }, { ids: [id] }, data.userId]], `${table}: one row`);
    }
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM portfolio_request_assets WHERE request_id = $1`, [data.requestId]);
    assert.equal(n, 1, 'the request keeps its links');
  });
}

async function testApprovedConvertsOnce() {
  await inRolledBackTransaction(async (runner) => {
    const data = await seed(runner);
    const crud = crudFor(runner);
    const opts = { manager: runner.manager, userId: data.userId };

    const project = await crud.convertFromRequest(data.requestId, {}, data.tenantId, data.userId, opts);
    assert.ok(project.id, 'an approved request converts');
    assert.equal(await projectCount(runner, data.tenantId), 1, 'the first conversion creates one project');
    const [request] = await runner.query(`SELECT status FROM portfolio_requests WHERE id = $1`, [data.requestId]);
    assert.equal(request.status, 'converted');

    await assert.rejects(
      () => crud.convertFromRequest(data.requestId, { name: 'Second project' }, data.tenantId, data.userId, opts),
      (err: unknown) => {
        assert.ok(err instanceof BadRequestException, `expected 400, got ${err}`);
        assert.equal(err.getStatus(), 400);
        assert.equal(messageOf(err), ALREADY_CONVERTED);
        return true;
      },
    );
    assert.equal(await projectCount(runner, data.tenantId), 1, 'a second conversion creates no project');
    const [still] = await runner.query(
      `SELECT name FROM portfolio_projects WHERE tenant_id = $1`,
      [data.tenantId],
    );
    assert.equal(still.name, 'Cave climate', 'the refused name is not written');
  });
}

async function testConvertedPrerequisites() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, requestId, userId } = await seed(runner);
    const blocker = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name, status)
      VALUES ($1, 21, 'Prerequisite', 'planned') RETURNING id`, [tenantId]);
    const converted = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name, status)
      VALUES ($1, 22, 'Prerequisite request', 'converted') RETURNING id`, [tenantId]);
    await runner.query('INSERT INTO portfolio_request_projects (tenant_id, request_id, project_id) VALUES ($1, $2, $3)',
      [tenantId, converted, blocker]);
    await runner.query(
      `INSERT INTO portfolio_request_dependencies (tenant_id, request_id, depends_on_project_id, depends_on_request_id)
       VALUES ($1, $2, NULL, $3), ($1, $2, $4, NULL)`, [tenantId, requestId, converted, blocker]);
    const project = await crudFor(runner).convertFromRequest(requestId, {}, tenantId, userId, { manager: runner.manager, userId });
    const copied = await runner.query(
      `SELECT depends_on_project_id, dependency_type, notes FROM portfolio_project_dependencies
       WHERE tenant_id = $1 AND project_id = $2`, [tenantId, project.id]);
    assert.deepEqual(copied, [{ depends_on_project_id: blocker, dependency_type: 'blocks', notes: null }]);
  });
}

// The conversion copies the request's business processes in one insert, writes no entry of its own
// for them, and the two links never meet again.
async function testProcessesTravelWithTheConversion() {
  await inRolledBackTransaction(async (runner) => {
    const data = await seed(runner);
    const [first, second] = await seedRequestProcesses(runner, data.tenantId, data.requestId);
    const audit = captureAudit();
    const crud = crudFor(runner, audit);
    const opts = { manager: runner.manager, userId: data.userId };

    const project = await crud.convertFromRequest(data.requestId, {}, data.tenantId, data.userId, opts);
    assert.ok(project.id, 'the request converts');
    assert.deepEqual(
      await processIdsOf(runner, 'portfolio_project_business_processes', 'project_id', project.id),
      [first, second].sort(),
      'the project holds the request\'s business processes',
    );
    assert.equal(
      audit.entries.filter((entry) => entry.table === 'portfolio_project_business_processes').length,
      0,
      'the copy writes no entry of its own on the project',
    );

    // One link removed on the project side leaves the request untouched.
    const relations = new PortfolioRelationsService({} as any, {} as any, {} as any, captureAudit() as any);
    const removed = await relations.setProjectLink(
      'processes',
      first,
      false,
      relationsContext(runner, data),
      async () => ({ id: project.id, tenantId: data.tenantId }),
    );
    assert.deepEqual(removed, { ok: true, changed: true });
    assert.deepEqual(
      await processIdsOf(runner, 'portfolio_project_business_processes', 'project_id', project.id),
      [second],
      'the project lost the process it unlinked',
    );
    assert.deepEqual(
      await processIdsOf(runner, 'portfolio_request_business_processes', 'request_id', data.requestId),
      [first, second].sort(),
      'the request keeps both',
    );
  });
}

void runSpecs('request-convert-once.integration.spec', [
  ['an approved request converts once; a second conversion is a 400', testApprovedConvertsOnce],
  ['a prerequisite linked directly and via a request counts once', testConvertedPrerequisites],
  ['the conversion copies the business processes, then the links live apart', testProcessesTravelWithTheConversion],
  ['its applications and assets follow into the project', testLinksFollow],
]);
