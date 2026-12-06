import 'dotenv/config';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PermissionGuard } from '../../auth/permission.guard';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { UsersService } from '../../users/users.service';
import { User } from '../../users/user.entity';
import { SpendItem } from '../spend-item.entity';
import { CapexItemsController } from '../capex-items.controller';
import { CapexVersionsController } from '../capex-versions.controller';
import { CapexTasksController } from '../capex-tasks.controller';
import { CapexItemsDeleteService, SpendItemsDeleteService } from '../spend-items-delete.service';
import { CapexItemContactsService, SpendItemContactsService } from '../spend-item-contacts.service';
import { CapexVersionsService, SpendVersionsService } from '../spend-versions.service';
import { CapexAllocationsService, SpendAllocationsService } from '../spend-allocations.service';
import { BudgetLinesController } from '../budget-lines.controller';
import { BudgetLinesService } from '../budget-lines.service';
import { BudgetLineChildrenController } from '../budget-line-children.controller';
import { BudgetLineVersionsController } from '../budget-line-versions.controller';
import { BudgetLineTasksController } from '../budget-line-tasks.controller';
import { BudgetLineTypeChangeService } from '../budget-line-type-change.service';
import { BudgetLineContractsController } from '../../contracts/budget-line-contracts.controller';
import { ContractsService } from '../../contracts/contracts.service';
import { ApplicationsController } from '../../applications/applications.controller';
import { AssetsController } from '../../assets/assets.controller';
import { PortfolioProjectsController } from '../../portfolio/portfolio-projects.controller';
import { PortfolioRequestsController } from '../../portfolio/portfolio-requests.controller';
import { BUDGET_LINES_NOT_FOUND } from '../budget-line-links';
import { SUMMARY_SCOPES } from '../spend-summary.builder';
import { TasksUnifiedService } from '../../tasks/tasks-unified.service';
import { UserTimeAggregateService } from '../../portfolio/services/user-time-aggregate.service';
import { ItemNumberService } from '../../common/item-number.service';
import { realSummaryDeps } from './oracle/oracle-deps';
import { itemService, seedCompany } from './cost-center.fixtures';
import { assert, captureAudit, amountsService, inRolledBackTransaction, period, runSpecs, setTenant } from './round-inputs.fixtures';

// A task created through a line's route carries a creation token, signed with the JWT secret.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'capex-alias-foreign-nature-spec-secret';

// The CAPEX routes (`/capex-items*`, `/capex-versions*`, aliases on the single family since lot
// Z1 of plan planning/budget-unifie.md) never reach an OPEX line, the mirror of
// `budget-line-foreign-nature.integration.spec.ts` (a CAPEX line through the OPEX routes):
// - every CAPEX route addressed by an OPEX line's id, reference (BL-n, OPX-n, bare number) or the
//   id of one of its children answers 404 (an OPX-n reference 400, as before) to a user with the
//   budget right (who passes the guard: since lot R one right covers both natures, so the nature
//   predicate alone keeps the line out); the same call answers once the line is turned CAPEX (the
//   404 is the nature's);
// - a bulk delete through the CAPEX routes names nothing and keeps the OPEX line and its children;
// - a CAPEX line answers through the same routes, by UUID, CPX-n, BL-n and bare number, with its
//   CPX number in `item_number` and its BL number in `reference`.
// The neutral routes that take their place (`/budget-lines/*`, and the `:id/budget-lines`
// segments of applications, assets, projects and requests) serve a line of either nature, on the
// same services and guards (`testNeutralRoutes`, `testNeutralLinkSegments`): each answers for the
// OPEX line and for the same line turned CAPEX; a person without the route's right is refused by
// the guard; a person with limited data access who reads no line gets the 404 of a missing line.
// Everything runs in a transaction rolled back at the end.

const YEAR = 2026;
const OPEX_NUMBER = 990201;
const CAPEX_NUMBER = 990202;
const CAPEX_CPX = 41;

type Level = 'reader' | 'contributor' | 'member' | 'admin';
type World = {
  tenantId: string;
  companyId: string;
  contactId: string;
  projectId: string;
  applicationId: string;
  budgetUser: string;
  opex: { id: string; versionId: string; linkId: string; contactLinkId: string; attachmentId: string; taskId: string };
  capex: { id: string; versionId: string };
};

const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;

async function seedRole(runner: QueryRunner, tenantId: string, label: string, permissions: Record<string, Level>): Promise<string> {
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, `CAPEX alias ${label}`]);
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
  }
  return one(
    runner,
    `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Alias', $3, $4, 'enabled') RETURNING id`,
    [tenantId, roleId, label, `${label}-${randomUUID()}@example.invalid`],
  );
}

/** A line of `nature` with a version of YEAR (twelve months) and a manual allocation. */
async function seedLine(runner: QueryRunner, tenantId: string, companyId: string, nature: 'opex' | 'capex', itemNumber: number) {
  const capex = nature === 'capex';
  const id = await one(
    runner,
    `INSERT INTO spend_items (tenant_id, nature, item_number, legacy_number, product_name, currency, effective_start, paying_company_id,
                              ppe_type, investment_type, priority)
     VALUES ($1, $2, $3, $4, $5, 'EUR', '2020-01-01', $6, $7, $8, $9) RETURNING id`,
    [
      tenantId, nature, itemNumber, capex ? `CPX-${CAPEX_CPX}` : `OPX-${itemNumber}`, `${nature} line ${itemNumber}`, companyId,
      capex ? 'hardware' : null, capex ? 'replacement' : null, capex ? 'medium' : null,
    ],
  );
  const versionId = await one(
    runner,
    `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, input_grain, as_of_date, budget_year, allocation_method)
     VALUES ($1, $2, $3, 'monthly', $4, $5, 'manual_company') RETURNING id`,
    [tenantId, id, `Y${YEAR}`, `${YEAR}-01-01`, YEAR],
  );
  for (let month = 1; month <= 12; month++) {
    await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, $3, 100)`, [tenantId, versionId, period(month, YEAR)]);
  }
  await runner.query(
    `INSERT INTO spend_allocations (tenant_id, version_id, company_id, allocation_pct) VALUES ($1, $2, $3, 100)`,
    [tenantId, versionId, companyId],
  );
  return { id, versionId };
}

async function seedWorld(runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'CAPEX alias', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `capex-alias-${tenantId.slice(0, 8)}`],
  );
  await setTenant(runner, tenantId);
  const { companyId } = await seedCompany(runner, tenantId, 'CAPEX alias company');
  const contactId = await one(runner, `INSERT INTO contacts (tenant_id, email) VALUES ($1, 'alias@example.invalid') RETURNING id`, [tenantId]);
  const projectId = await one(runner, `INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, 'Alias project', 990201) RETURNING id`, [tenantId]);
  const applicationId = await one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Alias app') RETURNING id`, [tenantId]);
  const budgetUser = await seedRole(runner, tenantId, 'budget-admin', { budget: 'admin', tasks: 'member' });
  const opex = await seedLine(runner, tenantId, companyId, 'opex', OPEX_NUMBER);
  const capex = await seedLine(runner, tenantId, companyId, 'capex', CAPEX_NUMBER);
  const linkId = await one(runner, `INSERT INTO spend_links (tenant_id, spend_item_id, url) VALUES ($1, $2, 'https://example.invalid/o') RETURNING id`, [tenantId, opex.id]);
  const contactLinkId = await one(
    runner,
    `INSERT INTO spend_item_contacts (tenant_id, spend_item_id, contact_id, role) VALUES ($1, $2, $3, 'commercial') RETURNING id`,
    [tenantId, opex.id, contactId],
  );
  const attachmentId = await one(
    runner,
    `INSERT INTO spend_attachments (tenant_id, spend_item_id, original_filename, stored_filename, storage_path)
     VALUES ($1, $2, 'o.pdf', 'o.pdf', $3) RETURNING id`,
    [tenantId, opex.id, `files/${tenantId}/spend/${opex.id}/o.pdf`],
  );
  const taskId = await one(
    runner,
    `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id) VALUES ($1, 990201, 'OPEX task', 'capex_item', $2) RETURNING id`,
    [tenantId, opex.id],
  );
  return {
    tenantId, companyId, contactId, projectId, applicationId, budgetUser,
    opex: { ...opex, linkId, contactLinkId, attachmentId, taskId },
    capex,
  };
}

let savepoints = 0;

/** `fn` in a savepoint of its own, rolled back and released afterwards (they nest). */
async function inSavepoint<T>(runner: QueryRunner, fn: () => Promise<T>): Promise<T> {
  const name = `alias_variant_${++savepoints}`;
  await runner.query(`SAVEPOINT ${name}`);
  try {
    return await fn();
  } finally {
    await runner.query(`ROLLBACK TO SAVEPOINT ${name}`);
    await runner.query(`RELEASE SAVEPOINT ${name}`);
  }
}

/** `fn` with the OPEX line turned CAPEX (enums and a CPX number of its own number), rolled back afterwards. */
function asCapexLine<T>(runner: QueryRunner, w: World, fn: () => Promise<T>): Promise<T> {
  return inSavepoint(runner, async () => {
    await runner.query(
      `UPDATE spend_items SET nature = 'capex', legacy_number = 'CPX-' || item_number, ppe_type = 'software', investment_type = 'other', priority = 'low'
        WHERE tenant_id = $1 AND id = $2`,
      [w.tenantId, w.opex.id],
    );
    return fn();
  });
}

function buildGuard(): PermissionGuard {
  return new PermissionGuard(
    new Reflector(),
    new (UsersService as any)(dataSource.getRepository(User)),
    new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)),
    dataSource,
    { isConfigured: () => false } as any,
  );
}

async function guardAllows(runner: QueryRunner, w: World, userId: string, controller: any, handler: string, method: string): Promise<boolean> {
  const req: any = { method, user: { sub: userId }, tenant: { id: w.tenantId }, queryRunner: runner };
  const http = { getRequest: () => req, getResponse: () => ({}), getNext: () => undefined };
  const context = {
    getHandler: () => controller.prototype[handler],
    getClass: () => controller,
    switchToHttp: () => http,
    getType: () => 'http',
    getArgs: () => [req, {}, undefined],
    getArgByIndex: (i: number) => [req, {}, undefined][i],
  } as unknown as ExecutionContext;
  try {
    return await buildGuard().canActivate(context);
  } catch (err) {
    if (err instanceof HttpException && err.getStatus() === 403) return false;
    throw err;
  }
}

/** The status a handler answers: 200 when it resolves, the HttpException's status otherwise. */
async function statusOf(runner: QueryRunner, call: () => Promise<unknown>): Promise<{ status: number; body?: unknown }> {
  return inSavepoint(runner, async () => {
    try {
      return { status: 200, body: await call() };
    } catch (err) {
      if (err instanceof HttpException) return { status: err.getStatus(), body: err.getResponse() };
      throw err;
    }
  });
}

function controllers(runner: QueryRunner) {
  const none = undefined as any;
  const audit = captureAudit();
  const svc = itemService('capex', audit);
  // Storage, task numbering and activities stubbed: every route answers as it would for a CAPEX line.
  const storage = {
    deleteObject: async () => undefined,
    putObject: async () => undefined,
    getObjectStream: async () => ({ stream: { pipe: () => undefined }, contentType: 'application/pdf', contentLength: 1 }),
  };
  svc.storage = storage;
  const items = new CapexItemsController(
    svc,
    new CapexItemsDeleteService(runner.manager.getRepository(SpendItem), none, none, none, audit as any, storage as any, new UserTimeAggregateService()),
    storage as any,
    new CapexItemContactsService(none, none, none, audit as any),
    none,
    audit as any,
    none,
    none,
    none,
  ) as any;
  const deps = realSummaryDeps(SUMMARY_SCOPES.capex);
  const versions = new CapexVersionsController(
    new CapexVersionsService(none, none, audit as any, { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any),
    amountsService('capex', audit) as any,
    new CapexAllocationsService(none, none, deps.allocationCalculator as any, audit as any),
  ) as any;
  const unified = new TasksUnifiedService(
    none, audit as any, none, none, { getTaskRecipients: async () => [] } as any, new ItemNumberService(),
    { logChange: async () => undefined } as any, { cleanupOrphanedImages: async () => undefined } as any, none,
  );
  const tasks = new CapexTasksController(unified) as any;
  return { svc, items, versions, tasks, storage, audit, deps };
}

/** The neutral controllers, on the services of both natures. */
function neutralControllers(runner: QueryRunner) {
  const none = undefined as any;
  const { svc: capexSvc, tasks: aliasTasks, storage, audit, deps } = controllers(runner);
  const opexSvc = itemService('opex', audit);
  opexSvc.storage = storage;
  const repo = runner.manager.getRepository(SpendItem);
  const deleter = (Deleter: any) => new Deleter(repo, none, none, none, audit as any, storage as any, new UserTimeAggregateService());
  const lines = new BudgetLinesController(
    new BudgetLinesService(none, none, deleter(SpendItemsDeleteService), deleter(CapexItemsDeleteService), opexSvc, capexSvc, audit as any),
    none,
    none,
  ) as any;
  const children = new BudgetLineChildrenController(
    opexSvc,
    capexSvc,
    new SpendItemContactsService(none, none, none, audit as any),
    new CapexItemContactsService(none, none, none, audit as any),
    storage as any,
    new BudgetLineTypeChangeService(opexSvc, capexSvc, audit as any, new ItemNumberService()),
    none,
    audit as any,
    none,
  ) as any;
  const currency = { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any;
  const versions = new BudgetLineVersionsController(
    new SpendVersionsService(none, none, audit as any, currency),
    new CapexVersionsService(none, none, audit as any, currency),
    amountsService('opex', audit) as any,
    amountsService('capex', audit) as any,
    new SpendAllocationsService(none, none, deps.allocationCalculator as any, audit as any),
    new CapexAllocationsService(none, none, deps.allocationCalculator as any, audit as any),
  ) as any;
  const tasks = new BudgetLineTasksController((aliasTasks as any).unified) as any;
  const contracts = new BudgetLineContractsController(new (ContractsService as any)()) as any;
  return { lines, children, versions, tasks, contracts };
}

/** A person of the tenant with limited data access and no node: they read no line. */
async function seedLimited(runner: QueryRunner, w: World): Promise<string> {
  const userId = await seedRole(runner, w.tenantId, 'limited', { budget: 'admin', tasks: 'member' });
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, userId]);
  return userId;
}

/** `fn` under the limited access of `userId` (`data_access_apply`), undone afterwards. */
function asLimited<T>(runner: QueryRunner, userId: string, fn: () => Promise<T>): Promise<T> {
  return inSavepoint(runner, async () => {
    const [{ mode }] = await runner.query(`SELECT data_access_apply($1) AS mode`, [userId]);
    assert.equal(mode, 'limited', 'the person is limited');
    return fn();
  });
}

async function testRoutes() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedWorld(runner);
    const { items, versions, tasks } = controllers(runner);
    // The linked reads the permission guard would set: the routes refuse a module the person does not read.
    const ctx = { manager: runner.manager, tenantId: w.tenantId, userId: w.budgetUser, permissions: { budget: 'admin', portfolio_projects: 'reader', applications: 'reader', contracts: 'reader' } } as any;
    const req = { queryRunner: runner, user: { sub: w.budgetUser }, tenant: { id: w.tenantId } };
    const O = w.opex;
    const res = { setHeader: () => undefined } as any;
    const file = { originalname: 'x.txt', mimetype: 'text/plain', buffer: Buffer.from('x'), size: 1 } as any;

    // [controller, handler, method, call]: every route addressed by the OPEX line's id, reference or a child's id.
    const routes: Array<[any, string, string, () => Promise<unknown>]> = [
      [CapexItemsController, 'get', 'GET', () => items.get(O.id, ctx)],
      [CapexItemsController, 'get', 'GET', () => items.get(`BL-${OPEX_NUMBER}`, ctx)],
      [CapexItemsController, 'get', 'GET', () => items.get(String(OPEX_NUMBER), ctx)],
      [CapexItemsController, 'meta', 'GET', () => items.meta(O.id, ctx)],
      [CapexItemsController, 'relationCounts', 'GET', () => items.relationCounts(O.id, ctx)],
      [CapexItemsController, 'yearlyTotals', 'GET', () => items.yearlyTotals(O.id, '2025', '2027', ctx)],
      [CapexItemsController, 'share', 'POST', () => items.share(O.id, { recipient_emails: ['someone@example.invalid'] }, ctx)],
      [CapexItemsController, 'summaryNeighbors', 'GET', () => items.summaryNeighbors({ id: O.id }, ctx)],
      [CapexItemsController, 'bulkReplaceProjects', 'POST', () => items.bulkReplaceProjects(O.id, { project_ids: [w.projectId] }, ctx)],
      [CapexItemsController, 'bulkReplaceApplications', 'POST', () => items.bulkReplaceApplications(O.id, { application_ids: [w.applicationId] }, ctx)],
      [CapexItemsController, 'listLinks', 'GET', () => items.listLinks(O.id, ctx)],
      [CapexItemsController, 'createLink', 'POST', () => items.createLink(O.id, { url: 'https://example.invalid/new' }, ctx)],
      [CapexItemsController, 'updateLink', 'PATCH', () => items.updateLink(O.id, O.linkId, { url: 'https://example.invalid/upd' }, ctx)],
      [CapexItemsController, 'deleteLink', 'DELETE', () => items.deleteLink(O.id, O.linkId, ctx)],
      [CapexItemsController, 'downloadAttachment', 'GET', () => items.downloadAttachment(O.attachmentId, res, ctx)],
      [CapexItemsController, 'deleteAttachment', 'PATCH', () => items.deleteAttachment(O.attachmentId, ctx)],
      [CapexItemsController, 'listAttachments', 'GET', () => items.listAttachments(O.id, ctx)],
      [CapexItemsController, 'uploadAttachment', 'POST', () => items.uploadAttachment(O.id, file, ctx)],
      [CapexItemsController, 'listContacts', 'GET', () => items.listContacts(O.id, ctx)],
      [CapexItemsController, 'attachContact', 'POST', () => items.attachContact(O.id, { contactId: w.contactId, role: 'technical' }, ctx)],
      [CapexItemsController, 'detachContact', 'DELETE', () => items.detachContact(O.id, O.contactLinkId, ctx)],
      [CapexItemsController, 'syncContactsFromSupplier', 'POST', () => items.syncContactsFromSupplier(O.id, ctx)],
      [CapexItemsController, 'update', 'PATCH', () => items.update(O.id, { notes: 'Written through CAPEX' }, ctx)],
      [CapexItemsController, 'delete', 'DELETE', () => items.delete(O.id, ctx)],
      [CapexVersionsController, 'listForItem', 'GET', () => versions.listForItem(O.id, req)],
      [CapexVersionsController, 'createForItem', 'POST', () => versions.createForItem(O.id, { version_name: 'New', budget_year: 2030 }, req)],
      [CapexVersionsController, 'updateForItem', 'PATCH', () => versions.updateForItem(O.id, { id: O.versionId, notes: 'x' }, req)],
      [CapexVersionsController, 'upsertAmounts', 'POST', () => versions.upsertAmounts(O.versionId, { kind: 'annual', year: YEAR, totals: { planned: 1 } }, req)],
      [CapexVersionsController, 'upsertAllocations', 'POST', () => versions.upsertAllocations(O.versionId, { items: [{ company_id: w.companyId, department_id: null, allocation_pct: 100 }] }, req)],
      [CapexVersionsController, 'putAllocations', 'PUT', () => versions.putAllocations(O.versionId, { method: 'default' }, req)],
      [CapexVersionsController, 'listAllocations', 'GET', () => versions.listAllocations(O.versionId, req)],
      [CapexVersionsController, 'listAmounts', 'GET', () => versions.listAmounts(O.versionId, req, String(YEAR))],
      [CapexVersionsController, 'listAmounts', 'GET', () => versions.listAmounts(O.versionId, req, undefined)],
      [CapexTasksController, 'list', 'GET', () => tasks.list(O.id, req)],
      [CapexTasksController, 'create', 'POST', () => tasks.create(O.id, { title: 'Through CAPEX' }, req)],
      [CapexTasksController, 'update', 'PATCH', () => tasks.update(O.id, { id: O.taskId, title: 'Through CAPEX' }, req)],
    ];
    const state = () => runner.query(
      `SELECT (SELECT row_version FROM spend_items WHERE id = $1) AS rv,
              (SELECT count(*)::int FROM spend_links WHERE spend_item_id = $1) AS links,
              (SELECT count(*)::int FROM spend_attachments WHERE spend_item_id = $1) AS attachments,
              (SELECT count(*)::int FROM spend_item_contacts WHERE spend_item_id = $1) AS contacts,
              (SELECT count(*)::int FROM spend_versions WHERE spend_item_id = $1) AS versions,
              (SELECT count(*)::int FROM portfolio_project_opex WHERE opex_id = $1) AS projects,
              (SELECT count(*)::int FROM application_spend_items WHERE spend_item_id = $1) AS applications`,
      [O.id],
    );
    const before = await state();
    for (const [controller, handler, method, call] of routes) {
      const label = `${controller.name}.${handler}`;
      assert.equal(await guardAllows(runner, w, w.budgetUser, controller, handler, method), true, `${label}: the budget user passes the guard`);
      const answer = await statusOf(runner, call);
      assert.equal(answer.status, 404, `${label}: 404 for the OPEX line (${JSON.stringify(answer.body)})`);
      // The same call on the same line turned CAPEX answers: the 404 is the nature's, nothing else's.
      const asCapex = await asCapexLine(runner, w, () => statusOf(runner, call));
      assert.equal(asCapex.status, 200, `${label}: 200 once the line is CAPEX (${JSON.stringify(asCapex.body)?.slice(0, 200)})`);
    }

    // The 404 of an OPEX line's UUID reads as the CAPEX routes' "not found" of before, the same as
    // for a line that does not exist; the contact routes keep their own text of before.
    const missing = randomUUID();
    const notFound: Array<[string, () => Promise<unknown>, string]> = [
      ['the detail of an OPEX line', () => items.get(O.id, ctx), 'CAPEX item not found'],
      ['the detail of no line', () => items.get(missing, ctx), 'CAPEX item not found'],
      ['the versions of an OPEX line', () => versions.listForItem(O.id, req), 'CAPEX item not found'],
      ['a contact attached to no line', () => items.attachContact(missing, { contactId: w.contactId, role: 'technical' }, ctx), 'Capex item not found'],
      ['the supplier sync of no line', () => items.syncContactsFromSupplier(missing, ctx), 'Capex item not found'],
    ];
    for (const [label, call, message] of notFound) {
      const answer = await statusOf(runner, call);
      assert.deepEqual([answer.status, (answer.body as any)?.message], [404, message], `${label}: 404 "${message}"`);
    }

    // An OPX reference is refused by the CAPEX routes as before lot Z1 (400, the reference's form), saying nothing of the line.
    const opx = await statusOf(runner, () => items.get(`OPX-${OPEX_NUMBER}`, ctx));
    assert.deepEqual([opx.status, (opx.body as any).message], [400, `Invalid reference for capex: expected CPX-N, got OPX-${OPEX_NUMBER}`], 'OPX-n on a CAPEX route');

    // A bulk delete names nothing: the line is not found, its name stays hidden, it is kept.
    const bulk = await statusOf(runner, () => items.bulkDelete({ ids: [O.id] }, ctx));
    assert.equal(bulk.status, 200);
    assert.deepEqual((bulk.body as any).deleted, [], 'nothing deleted');
    assert.equal((bulk.body as any).failed[0].name, 'Unknown', "the OPEX line's name is not given");
    assert.deepEqual(await state(), before, 'the OPEX line and its children are untouched');

    // Control: the CAPEX line answers through the same routes and references, with the CAPEX contract.
    for (const ref of [w.capex.id, `CPX-${CAPEX_CPX}`, String(CAPEX_CPX), `BL-${CAPEX_NUMBER}`]) {
      const line = await items.get(ref, ctx);
      assert.deepEqual(
        [line.id, line.item_number, line.reference, line.description, 'product_name' in line, 'nature' in line],
        [w.capex.id, CAPEX_CPX, `BL-${CAPEX_NUMBER}`, `capex line ${CAPEX_NUMBER}`, false, false],
        `the CAPEX line by ${ref}: CPX number, BL reference, CAPEX fields`,
      );
    }
    const capexVersions = await versions.listForItem(w.capex.id, req);
    assert.deepEqual(capexVersions.map((version: any) => version.capex_item_id), [w.capex.id], "the CAPEX line's version names its line capex_item_id");
  });
}

/** The routes whose service answers a missing child otherwise than 404, as their aliases do. */
const MISSING_CHILD_STATUS: Record<string, number> = { upsertAllocations: 400, listAllocations: 400 };

type NeutralRoute = [controller: any, handler: string, method: string, call: () => Promise<unknown>];

async function testNeutralRoutes() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedWorld(runner);
    const { lines, children, versions, tasks, contracts } = neutralControllers(runner);
    const ctx = { manager: runner.manager, tenantId: w.tenantId, userId: w.budgetUser, permissions: { budget: 'admin', portfolio_projects: 'reader', applications: 'reader', contracts: 'reader', infrastructure: 'reader' } } as any;
    const req = { queryRunner: runner, user: { sub: w.budgetUser }, tenant: { id: w.tenantId }, permissions: ctx.permissions };
    const O = w.opex;
    const res = { setHeader: () => undefined } as any;
    const file = { originalname: 'x.txt', mimetype: 'text/plain', buffer: Buffer.from('x'), size: 1 } as any;
    const noRight = await seedRole(runner, w.tenantId, 'no-right', {});
    const limited = await seedLimited(runner, w);

    // Every neutral route of a line or of a child of a line, addressed by the OPEX line's id, its
    // BL reference or a child's id.
    const routes: NeutralRoute[] = [
      [BudgetLineChildrenController, 'yearlyTotals', 'GET', () => children.yearlyTotals(O.id, '2025', '2027', ctx)],
      [BudgetLineChildrenController, 'meta', 'GET', () => children.meta(`BL-${OPEX_NUMBER}`, ctx)],
      [BudgetLineChildrenController, 'relationCounts', 'GET', () => children.relationCounts(O.id, ctx)],
      [BudgetLineChildrenController, 'share', 'POST', () => children.share(O.id, { recipient_emails: ['someone@example.invalid'] }, ctx)],
      [BudgetLineChildrenController, 'listLinks', 'GET', () => children.listLinks(O.id, ctx)],
      [BudgetLineChildrenController, 'createLink', 'POST', () => children.createLink(O.id, { url: 'https://example.invalid/new' }, ctx)],
      [BudgetLineChildrenController, 'updateLink', 'PATCH', () => children.updateLink(O.id, O.linkId, { url: 'https://example.invalid/upd' }, ctx)],
      [BudgetLineChildrenController, 'deleteLink', 'DELETE', () => children.deleteLink(O.id, O.linkId, ctx)],
      [BudgetLineChildrenController, 'downloadAttachment', 'GET', () => children.downloadAttachment(O.attachmentId, res, ctx)],
      [BudgetLineChildrenController, 'deleteAttachment', 'PATCH', () => children.deleteAttachment(O.attachmentId, ctx)],
      [BudgetLineChildrenController, 'listAttachments', 'GET', () => children.listAttachments(O.id, ctx)],
      [BudgetLineChildrenController, 'uploadAttachment', 'POST', () => children.uploadAttachment(O.id, file, ctx)],
      [BudgetLineChildrenController, 'listContacts', 'GET', () => children.listContacts(O.id, ctx)],
      [BudgetLineChildrenController, 'attachContact', 'POST', () => children.attachContact(O.id, { contactId: w.contactId, role: 'technical' }, ctx)],
      [BudgetLineChildrenController, 'detachContact', 'DELETE', () => children.detachContact(O.id, O.contactLinkId, ctx)],
      [BudgetLineChildrenController, 'syncContactsFromSupplier', 'POST', () => children.syncContactsFromSupplier(O.id, ctx)],
      [BudgetLineChildrenController, 'bulkReplaceProjects', 'POST', () => children.bulkReplaceProjects(O.id, { project_ids: [w.projectId] }, ctx)],
      [BudgetLineChildrenController, 'bulkReplaceApplications', 'POST', () => children.bulkReplaceApplications(O.id, { application_ids: [w.applicationId] }, ctx)],
      [BudgetLineChildrenController, 'listTechnologies', 'GET', () => children.listTechnologies(O.id, ctx)],
      [BudgetLineChildrenController, 'bulkReplaceTechnologies', 'POST', () => children.bulkReplaceTechnologies(O.id, { technology_ids: [] }, ctx)],
      [BudgetLineChildrenController, 'changeTypeCheck', 'GET', () => children.changeTypeCheck(O.id, undefined, ctx)],
      [BudgetLinesController, 'delete', 'DELETE', () => lines.delete(O.id, ctx)],
      [BudgetLineVersionsController, 'listForItem', 'GET', () => versions.listForItem(O.id, ctx)],
      [BudgetLineVersionsController, 'createForItem', 'POST', () => versions.createForItem(O.id, { version_name: 'New', budget_year: 2030 }, ctx)],
      [BudgetLineVersionsController, 'updateForItem', 'PATCH', () => versions.updateForItem(O.id, { id: O.versionId, notes: 'x' }, ctx)],
      [BudgetLineVersionsController, 'upsertAmounts', 'POST', () => versions.upsertAmounts(O.versionId, { kind: 'annual', year: YEAR, totals: { planned: 1 } }, ctx)],
      [BudgetLineVersionsController, 'upsertAllocations', 'POST', () => versions.upsertAllocations(O.versionId, { items: [{ company_id: w.companyId, department_id: null, allocation_pct: 100 }] }, ctx)],
      [BudgetLineVersionsController, 'putAllocations', 'PUT', () => versions.putAllocations(O.versionId, { method: 'default' }, ctx)],
      [BudgetLineVersionsController, 'listAllocations', 'GET', () => versions.listAllocations(O.versionId, ctx)],
      [BudgetLineVersionsController, 'listAmounts', 'GET', () => versions.listAmounts(O.versionId, ctx, String(YEAR))],
      [BudgetLineTasksController, 'list', 'GET', () => tasks.list(O.id, req)],
      [BudgetLineTasksController, 'create', 'POST', () => tasks.create(O.id, { title: 'Through the budget line' }, req)],
      [BudgetLineTasksController, 'update', 'PATCH', () => tasks.update(O.id, { id: O.taskId, title: 'Through the budget line' }, req)],
      [BudgetLineContractsController, 'list', 'GET', () => contracts.list(O.id, req)],
      [BudgetLineContractsController, 'bulkReplace', 'POST', () => contracts.bulkReplace(O.id, { contract_ids: [] }, req)],
    ];
    const state = async () => (await runner.query(
      `SELECT (SELECT count(*)::int FROM spend_attachments WHERE spend_item_id = $1) AS attachments`,
      [O.id],
    ))[0] as { attachments: number };
    // The seeded task names its line `capex_item`: an OPEX line's tasks are `spend_item`.
    const taskOf = (type: string) => runner.query(`UPDATE tasks SET related_object_type = $2 WHERE tenant_id = $1 AND id = $3`, [w.tenantId, type, O.taskId]);
    for (const [controller, handler, method, call] of routes) {
      const label = `${controller.name}.${handler}`;
      assert.equal(await guardAllows(runner, w, w.budgetUser, controller, handler, method), true, `${label}: the budget user passes the guard`);
      assert.equal(await guardAllows(runner, w, noRight, controller, handler, method), false, `${label}: a person without the right is refused`);
      const opex = await inSavepoint(runner, async () => {
        await taskOf('spend_item');
        return statusOf(runner, call);
      });
      assert.equal(opex.status, 200, `${label}: 200 for the OPEX line (${JSON.stringify(opex.body)?.slice(0, 200)})`);
      const capex = await asCapexLine(runner, w, () => statusOf(runner, call));
      assert.equal(capex.status, 200, `${label}: 200 for the line turned CAPEX (${JSON.stringify(capex.body)?.slice(0, 200)})`);
      const hidden = await asLimited(runner, limited, () => statusOf(runner, call));
      if (handler === 'deleteAttachment') {
        // A missing attachment is no error for this route, as before: nothing is deleted.
        assert.equal(hidden.status, 200, `${label}: ${JSON.stringify(hidden.body)}`);
        assert.equal((await state()).attachments, 1, `${label}: the attachment of a line the person does not read stays`);
        continue;
      }
      if (handler === 'listAmounts') {
        // The months of a missing version are an empty list for this route, as before: none is shown.
        assert.deepEqual([hidden.status, (hidden.body as any)?.items], [200, []], `${label}: no month of a line the person does not read`);
        continue;
      }
      const expected = MISSING_CHILD_STATUS[handler] ?? 404;
      assert.equal(hidden.status, expected, `${label}: ${expected} for a person who does not read the line, as for a missing one (${JSON.stringify(hidden.body)?.slice(0, 200)})`);
    }

    // The children of a CAPEX line keep the shape of the aliases: its versions name it `capex_item_id`.
    const capexVersions = await versions.listForItem(`BL-${CAPEX_NUMBER}`, ctx);
    assert.deepEqual(capexVersions.map((version: any) => version.capex_item_id), [w.capex.id], 'a CAPEX line\'s versions, through its BL reference');
    const byCpx = await versions.listForItem(`CPX-${CAPEX_CPX}`, ctx);
    assert.deepEqual(byCpx.map((version: any) => version.id), [w.capex.versionId], 'a CAPEX line through its CPX reference');
  });
}

/**
 * The `:id/budget-lines` segments of applications, assets, projects and requests: a replacement
 * gives each nature's service the ids of its lines; an id that is not a UUID, names no line or a
 * line the person does not read is refused first, with a message that does not say which; a list
 * joins both natures with their BL reference.
 */
async function testNeutralLinkSegments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedWorld(runner);
    const limited = await seedLimited(runner, w);
    const calls: Array<[string, string[]]> = [];
    const recorder = new Proxy({}, {
      get: (_target, name) => async (...args: any[]) => {
        const ids = args.find((arg) => Array.isArray(arg));
        if (ids) calls.push([String(name), ids]);
        if (String(name).startsWith('listLinked')) {
          return String(name).includes('Capex')
            ? { items: [{ id: w.capex.id, description: 'capex line', item_number: CAPEX_NUMBER }] }
            : { items: [{ id: w.opex.id, product_name: 'opex line', item_number: OPEX_NUMBER }] };
        }
        // An asset's replacement answers its list after.
        return { ok: true, added: ids?.length ?? 0, removed: 0, items: [] };
      },
    });
    const instance = (Controller: any) => {
      const controller = Object.create(Controller.prototype);
      controller.svc = recorder;
      controller.resolveForAccess = async (id: string) => ({ id });
      controller.readApplicationOpts = async () => ({});
      return controller;
    };
    const apps = instance(ApplicationsController);
    const assets = instance(AssetsController);
    const projects = instance(PortfolioProjectsController);
    const requests = instance(PortfolioRequestsController);
    const permissions = { budget: 'reader', applications: 'member', infrastructure: 'member', portfolio_projects: 'contributor', portfolio_requests: 'member' };
    const ctx = { manager: runner.manager, tenantId: w.tenantId, userId: w.budgetUser, permissions } as any;
    const req = { queryRunner: runner, user: { sub: w.budgetUser }, tenant: { id: w.tenantId }, permissions };
    const ids = [w.opex.id, w.capex.id];
    const writes: Array<[string, any, string, string, (list: unknown[]) => Promise<any>, string, string]> = [
      ['application', ApplicationsController, 'bulkReplaceLinkedBudgetLines', 'POST', (list) => apps.bulkReplaceLinkedBudgetLines('A', { budget_line_ids: list }, ctx), 'bulkReplaceLinkedSpendItems', 'bulkReplaceLinkedCapexItems'],
      ['asset', AssetsController, 'replaceLinkedBudgetLines', 'POST', (list) => assets.replaceLinkedBudgetLines('A', { budget_line_ids: list }, req), 'bulkReplaceLinkedSpendItems', 'bulkReplaceLinkedCapexItems'],
      ['project', PortfolioProjectsController, 'bulkReplaceBudgetLines', 'POST', (list) => projects.bulkReplaceBudgetLines('P', { budget_line_ids: list }, ctx), 'bulkReplaceOpex', 'bulkReplaceCapex'],
      ['request', PortfolioRequestsController, 'bulkReplaceBudgetLines', 'POST', (list) => requests.bulkReplaceBudgetLines('R', { budget_line_ids: list }, req), 'bulkReplaceOpex', 'bulkReplaceCapex'],
    ];
    const noRight = await seedRole(runner, w.tenantId, 'segments-no-right', {});
    /** The 400 of an id that names no line the person reads, before any write. */
    const refused = async (what: string, call: () => Promise<unknown>) => {
      calls.length = 0;
      const answer = await statusOf(runner, call);
      assert.deepEqual([answer.status, (answer.body as any)?.message], [400, BUDGET_LINES_NOT_FOUND], `${what}: refused with the neutral message`);
      assert.deepEqual(calls, [], `${what}: nothing written`);
    };
    for (const [label, Controller, handler, method, call, opexMember, capexMember] of writes) {
      assert.equal(await guardAllows(runner, w, noRight, Controller, handler, method), false, `${label}: a person without the right is refused`);
      calls.length = 0;
      await call([...ids, '  ']);
      assert.deepEqual(calls, [[opexMember, [w.opex.id]], [capexMember, [w.capex.id]]], `${label}: each nature's service gets the ids of its lines, a blank entry ignored`);
      await refused(`${label}, an unknown id`, () => call([w.opex.id, randomUUID()]));
      await refused(`${label}, an id that is not a UUID`, () => call([w.capex.id, 'CPX-1']));
      await refused(`${label}, lines the person does not read`, () => asLimited(runner, limited, () => call(ids)));
    }
    for (const [label, Controller, call] of [
      ['application', ApplicationsController, () => apps.listLinkedBudgetLines('A', ctx)],
      ['asset', AssetsController, () => assets.listLinkedBudgetLines('A', req)],
    ] as Array<[string, any, () => Promise<any>]>) {
      assert.equal(await guardAllows(runner, w, noRight, Controller, 'listLinkedBudgetLines', 'GET'), false, `${label} list: a person without the right is refused`);
      assert.deepEqual((await call()).items, [
        { id: w.capex.id, product_name: 'capex line', item_number: CAPEX_NUMBER, nature: 'capex', reference: `BL-${CAPEX_NUMBER}` },
        { id: w.opex.id, product_name: 'opex line', item_number: OPEX_NUMBER, nature: 'opex', reference: `BL-${OPEX_NUMBER}` },
      ], `${label} list: both natures, by title, with their BL reference`);
    }
  });
}

/**
 * The references on the neutral routes: a write takes `CPX-n` as the old number only, a read the
 * line of BL number n first. Line A: BL 5, old CPX-12; line B: BL 40, old CPX-5. `CPX-5` writes on
 * B (delete, link), and reads A.
 */
async function testWriteReferences() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedWorld(runner);
    const { lines, children, versions, tasks } = neutralControllers(runner);
    const ctx = { manager: runner.manager, tenantId: w.tenantId, userId: w.budgetUser, permissions: { budget: 'admin', tasks: 'member' } } as any;
    const req = { queryRunner: runner, user: { sub: w.budgetUser }, tenant: { id: w.tenantId }, permissions: ctx.permissions };
    const line = (itemNumber: number, legacy: string) => one(
      runner,
      `INSERT INTO spend_items (tenant_id, nature, item_number, legacy_number, product_name, currency, effective_start, paying_company_id)
       VALUES ($1, 'capex', $2, $3, $4, 'EUR', '2020-01-01', $5) RETURNING id`,
      [w.tenantId, itemNumber, legacy, `line ${itemNumber}`, w.companyId],
    );
    const a = await line(5, 'CPX-12');
    const b = await line(40, 'CPX-5');
    await runner.query(`INSERT INTO spend_links (tenant_id, spend_item_id, url) VALUES ($1, $2, 'https://example.invalid/a')`, [w.tenantId, a]);
    const exists = async (id: string) => (await runner.query(`SELECT 1 FROM spend_items WHERE tenant_id = $1 AND id = $2`, [w.tenantId, id])).length === 1;

    await inSavepoint(runner, async () => {
      await lines.delete('CPX-5', ctx);
      assert.deepEqual([await exists(a), await exists(b)], [true, false], 'DELETE CPX-5: line B, of old number CPX-5, is deleted; A stays');
    });
    await inSavepoint(runner, async () => {
      await lines.delete('BL-5', ctx);
      assert.deepEqual([await exists(a), await exists(b)], [false, true], 'DELETE BL-5: line A is deleted');
    });
    const writtenOn = async (call: () => Promise<unknown>, sql: string) => inSavepoint(runner, async () => {
      await call();
      return (await runner.query(sql, [w.tenantId]))[0]?.line;
    });
    assert.equal(await writtenOn(() => children.createLink('CPX-5', { url: 'https://example.invalid/new' }, ctx),
      `SELECT spend_item_id AS line FROM spend_links WHERE tenant_id = $1 AND url = 'https://example.invalid/new'`), b, 'a link through CPX-5 goes on B');
    assert.equal(await writtenOn(() => versions.createForItem('CPX-5', { version_name: 'Ref', budget_year: 2031 }, ctx),
      `SELECT spend_item_id AS line FROM spend_versions WHERE tenant_id = $1 AND version_name = 'Ref'`), b, 'a version through CPX-5 goes on B');
    assert.equal(await writtenOn(() => tasks.create('CPX-5', { title: 'Ref task' }, req),
      `SELECT related_object_id AS line FROM tasks WHERE tenant_id = $1 AND title = 'Ref task'`), b, 'a task through CPX-5 goes on B');
    const read = await children.listLinks('CPX-5', ctx);
    assert.deepEqual(read.map((link: any) => link.url), ['https://example.invalid/a'], 'a read through CPX-5 reads A, by the rule of the reads');
    const missing = await statusOf(runner, () => lines.delete('CPX-77', ctx));
    assert.equal(missing.status, 404, 'DELETE of an old number nobody holds: 404, though a line may have that BL number');
  });
}

runSpecs('capex-alias-foreign-nature.integration.spec', [
  ['testRoutes', testRoutes],
  ['testNeutralRoutes', testNeutralRoutes],
  ['testNeutralLinkSegments', testNeutralLinkSegments],
  ['testWriteReferences', testWriteReferences],
]);
