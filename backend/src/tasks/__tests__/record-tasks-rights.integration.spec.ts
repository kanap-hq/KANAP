// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ExecutionContext, HttpException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PermissionGuard } from '../../auth/permission.guard';
import { ItemNumberService } from '../../common/item-number.service';
import { ContractsController } from '../../contracts/contracts.controller';
import { ContractsService } from '../../contracts/contracts.service';
import { IncidentsTasksController } from '../../incidents/incidents-tasks.controller';
import { IncidentsService } from '../../incidents/services';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { PortfolioProjectTasksController } from '../../portfolio/portfolio-project-tasks.controller';
import { PortfolioDependenciesService } from '../../portfolio/services/portfolio-dependencies.service';
import { PortfolioProjectsCrudService } from '../../portfolio/services/portfolio-projects-crud.service';
import { PortfolioProjectsService } from '../../portfolio/services/portfolio-projects.service';
import { BudgetLineTasksController } from '../../spend/budget-line-tasks.controller';
import { SpendTasksController } from '../../spend/spend-tasks.controller';
import { SpendTasksService } from '../../spend/spend-tasks.service';
import { TasksController } from '../../spend/tasks.controller';
import { TasksService } from '../../spend/tasks.service';
import { assert, captureAudit, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { TasksUnifiedService } from '../tasks-unified.service';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'record-tasks-rights-integration-spec-secret';

// The tasks of a contract, a budget line, an incident or a project are read and changed from the
// record with two rights: the record's, and the one of the tasks at the level of the Tasks page
// (reader to read, member to change). A Business Contributor finds there the tasks the Tasks page
// shows them; a person with limited data access, those of the lines and contracts they read. The
// task named in the body or the address belongs to the record of the address, or it is not found.
// Each route is run with its own guards, then its handler, in a transaction rolled back at the end.

type Level = 'reader' | 'contributor' | 'member' | 'admin';
type Rights = Record<string, Level>;
type RecordKind = 'contract' | 'spend_item' | 'incident' | 'project';
const KINDS: RecordKind[] = ['contract', 'spend_item', 'incident', 'project'];

const MODULES = ['contracts', 'budget', 'incidents', 'portfolio_projects'];
const on = (level: Level): Rights => Object.fromEntries(MODULES.map((module) => [module, level]));

const ROLES: Record<string, { name: string; rights: Rights }> = {
  records: { name: 'Records without tasks', rights: on('member') },
  tasksOnly: { name: 'Tasks without records', rights: { tasks: 'admin' } },
  reader: { name: 'Reader of both', rights: { ...on('reader'), tasks: 'reader' } },
  contributor: { name: 'Contributor to both', rights: { ...on('contributor'), tasks: 'contributor' } },
  tasksReader: { name: 'Records and tasks read', rights: { ...on('member'), tasks: 'reader' } },
  member: { name: 'Member of both', rights: { ...on('member'), tasks: 'member' } },
  // The shipped role (`tenants.service.ts`).
  bc: { name: 'Business Contributor', rights: { portfolio_requests: 'member', portfolio_projects: 'contributor', tasks: 'member', applications: 'reader', users: 'reader' } },
};

type Person = keyof typeof PERSONS;
const PERSONS = {
  records: ['records'], tasksOnly: ['tasksOnly'], reader: ['reader'], contributor: ['contributor'], tasksReader: ['tasksReader'],
  member: ['member'], bc: ['bc'], bcRecords: ['bc', 'records'], limited: ['member'],
} as const;

type Space = {
  tenantId: string;
  users: Record<Person, string>;
  records: Record<RecordKind, string>;
  others: Record<RecordKind, string>;
  /** A task of the record nobody holds, one of the record assigned to `bcRecords`, one of the other record. */
  tasks: Record<RecordKind, { plain: string; mine: string; other: string }>;
  standalone: string;
};

let number = 970000;
const one = async (runner: QueryRunner, sql: string, params: unknown[]) => (await runner.query(sql, params))[0].id as string;

async function seedRecord(runner: QueryRunner, tenantId: string, kind: RecordKind, companyId: string, supplierId: string): Promise<string> {
  const n = ++number;
  if (kind === 'contract') {
    return one(runner, `INSERT INTO contracts (tenant_id, item_number, name, company_id, supplier_id, start_date, duration_months, currency)
      VALUES ($1, $2, $3, $4, $5, '2026-01-01', 12, 'EUR') RETURNING id`, [tenantId, n, `Contract ${n}`, companyId, supplierId]);
  }
  if (kind === 'spend_item') {
    return one(runner, `INSERT INTO spend_items (tenant_id, nature, item_number, legacy_number, product_name, currency, effective_start, paying_company_id)
      VALUES ($1, 'opex', $2, $3, $4, 'EUR', '2020-01-01', $5) RETURNING id`, [tenantId, n, `OPX-${n}`, `Line ${n}`, companyId]);
  }
  if (kind === 'incident') {
    return one(runner, `INSERT INTO incidents (tenant_id, item_number, title, status, severity, detected_at)
      VALUES ($1, $2, $3, 'open', 'minor', now()) RETURNING id`, [tenantId, n, `Incident ${n}`]);
  }
  return one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'in_progress') RETURNING id`, [tenantId, n, `Project ${n}`]);
}

async function seedTask(runner: QueryRunner, tenantId: string, type: RecordKind | null, id: string | null, title: string, assignee?: string): Promise<string> {
  return one(runner, `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id, assignee_user_id)
    VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [tenantId, ++number, title, type, id, assignee ?? null]);
}

async function seedSpace(runner: QueryRunner, tag: string): Promise<Space> {
  const tenantId = await seedTenant(runner, tag);
  const roleIds: Record<string, string> = {};
  for (const [key, role] of Object.entries(ROLES)) {
    roleIds[key] = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, role.name]);
    for (const [resource, level] of Object.entries(role.rights)) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleIds[key], resource, level]);
    }
  }
  const users = {} as Space['users'];
  for (const [person, roles] of Object.entries(PERSONS)) {
    const id = await one(runner, `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled') RETURNING id`,
      [tenantId, roleIds[roles[0]], person, `${person}-${randomUUID()}@example.invalid`]);
    for (const [index, role] of roles.entries()) {
      await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, $4)`, [tenantId, id, roleIds[role], index === 0]);
    }
    users[person as Person] = id;
  }
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [tenantId, users.limited]);
  const companyId = await one(runner, `INSERT INTO companies (tenant_id, name, item_number, country_iso, city, base_currency) VALUES ($1, $2, $3, 'FR', 'Paris', 'EUR') RETURNING id`, [tenantId, `Company ${tag}`, ++number]);
  const supplierId = await one(runner, `INSERT INTO suppliers (tenant_id, name, item_number) VALUES ($1, $2, $3) RETURNING id`, [tenantId, `Supplier ${tag}`, ++number]);
  const records = {} as Space['records'];
  const others = {} as Space['others'];
  const tasks = {} as Space['tasks'];
  for (const kind of KINDS) {
    records[kind] = await seedRecord(runner, tenantId, kind, companyId, supplierId);
    others[kind] = await seedRecord(runner, tenantId, kind, companyId, supplierId);
    tasks[kind] = {
      plain: await seedTask(runner, tenantId, kind, records[kind], `Plain ${kind}`),
      mine: await seedTask(runner, tenantId, kind, records[kind], `Mine ${kind}`, users.bcRecords),
      other: await seedTask(runner, tenantId, kind, others[kind], `Other ${kind}`),
    };
  }
  return { tenantId, users, records, others, tasks, standalone: await seedTask(runner, tenantId, null, null, 'Standalone') };
}

// ---------------------------------------------------------------------------------------------
// The controllers, on the real task service; mail, storage and numbering side effects stubbed.

function controllers() {
  const none = undefined as any;
  const audit = captureAudit() as any;
  const unified = new TasksUnifiedService(
    none, audit, none, { recalculateForTask: async () => undefined } as any, { getTaskRecipients: async () => [] } as any, new ItemNumberService(),
    { logChange: async () => undefined } as any, { cleanupOrphanedImages: async () => undefined } as any, { recalculateActualEffort: async () => undefined } as any,
  );
  const contracts = new (ContractsService as any)() as any;
  contracts.unifiedTasks = unified;
  const incidents = new IncidentsService(none, audit, none, none);
  const crud = new PortfolioProjectsCrudService(none, none, audit, none, none, none, none, none);
  const projects = new PortfolioProjectsService(none, crud, new PortfolioDependenciesService(none, audit), none, none, none, none, none);
  const time = {
    listForTask: async () => [], sumForTask: async () => 0, listForProject: async () => [], sumForProjectByCategory: async () => ({ it: 0, business: 0 }),
    create: async () => ({ id: 'entry' }), update: async () => ({ id: 'entry' }), delete: async () => undefined,
  };
  const activities = { listForTask: async () => [], create: async () => ({ id: 'activity' }), updateComment: async () => ({ id: 'activity' }) };
  const tasksPage = Object.create(TasksController.prototype) as any;
  Object.assign(tasksPage, {
    svc: new (TasksService as any)(), unified,
    perms: new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)),
  });
  return {
    contracts: new ContractsController(contracts, none, none, none) as any,
    budgetLines: new BudgetLineTasksController(unified) as any,
    spendItems: new SpendTasksController(new SpendTasksService(unified)) as any,
    incidents: new IncidentsTasksController(unified, incidents) as any,
    projects: new PortfolioProjectTasksController(unified, time as any, activities as any, projects, none) as any,
    tasksPage,
  };
}

type Controllers = ReturnType<typeof controllers>;

function permissionGuard(): PermissionGuard {
  return new PermissionGuard(
    new Reflector(),
    new (UsersService as any)(dataSource.getRepository(User)),
    new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission)),
    dataSource,
    { isConfigured: () => false } as any,
  );
}

type Answer = { status: number; body: any };

/** One request: the guards of the handler in their order, then the handler, undone afterwards. */
async function send(
  runner: QueryRunner, space: Space, person: Person, controller: any, handler: string, method: string, call: (req: any) => unknown,
  opts: { limited?: boolean } = {},
): Promise<Answer> {
  const userId = space.users[person];
  const req: any = { method, user: { sub: userId }, tenant: { id: space.tenantId }, queryRunner: { manager: runner.manager } };
  await runner.query('SAVEPOINT request');
  try {
    const context = {
      getHandler: () => controller[handler], getClass: () => controller.constructor, getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }),
    } as unknown as ExecutionContext;
    try {
      for (const Guard of Reflect.getMetadata(GUARDS_METADATA, controller[handler]) ?? []) {
        const guard = Guard === PermissionGuard ? permissionGuard() : new Guard(new Reflector());
        if (!(await guard.canActivate(context))) return { status: 403, body: null };
      }
      if (opts.limited) {
        const [{ mode }] = await runner.query(`SELECT data_access_apply($1) AS mode`, [userId]);
        assert.equal(mode, 'limited');
      }
      return { status: 200, body: await call(req) };
    } catch (err) {
      if (err instanceof HttpException) return { status: err.getStatus(), body: err.getResponse() };
      throw err;
    }
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT request');
  }
}

/** What `@Tenant()` hands to the handler: a context of its own, without the request's `user` or `tenant`. */
const tenantOf = (req: any) => ({
  tenantId: req.tenant.id, userId: req.user.sub, userRoles: [], isAdmin: req.isAdmin === true, permissions: req.permissions ?? {},
  queryRunner: req.queryRunner, manager: req.queryRunner.manager,
});

type RouteSet = {
  name: string;
  kind: RecordKind;
  list: (c: Controllers, id: string) => [any, string, (req: any) => unknown];
  create: (c: Controllers, id: string) => [any, string, (req: any) => unknown];
  update: (c: Controllers, id: string, task: string) => [any, string, (req: any) => unknown];
};

const body = (task: string) => ({ id: task, title: 'Changed' });
const ROUTES: RouteSet[] = [
  {
    name: '/contracts/:id/tasks', kind: 'contract',
    list: (c, id) => [c.contracts, 'listTasks', (req) => c.contracts.listTasks(id, req)],
    create: (c, id) => [c.contracts, 'createTask', (req) => c.contracts.createTask(id, { title: 'New' }, req)],
    update: (c, id, task) => [c.contracts, 'updateTask', (req) => c.contracts.updateTask(id, body(task), req)],
  },
  {
    name: '/budget-lines/:id/tasks', kind: 'spend_item',
    list: (c, id) => [c.budgetLines, 'list', (req) => c.budgetLines.list(id, req)],
    create: (c, id) => [c.budgetLines, 'create', (req) => c.budgetLines.create(id, { title: 'New' }, req)],
    update: (c, id, task) => [c.budgetLines, 'update', (req) => c.budgetLines.update(id, body(task), req)],
  },
  {
    name: '/spend-items/:id/tasks', kind: 'spend_item',
    list: (c, id) => [c.spendItems, 'list', (req) => c.spendItems.list(id, req)],
    create: (c, id) => [c.spendItems, 'create', (req) => c.spendItems.create(id, { title: 'New' }, req)],
    update: (c, id, task) => [c.spendItems, 'update', (req) => c.spendItems.update(id, body(task), req)],
  },
  {
    name: '/incidents/:id/tasks', kind: 'incident',
    list: (c, id) => [c.incidents, 'list', (req) => c.incidents.list(id, tenantOf(req))],
    create: (c, id) => [c.incidents, 'create', (req) => c.incidents.create(id, { title: 'New' }, tenantOf(req))],
    update: (c, id, task) => [c.incidents, 'update', (req) => c.incidents.update(id, body(task), tenantOf(req))],
  },
  {
    name: '/portfolio/projects/:id/tasks', kind: 'project',
    list: (c, id) => [c.projects, 'listTasks', (req) => c.projects.listTasks(id, req)],
    create: (c, id) => [c.projects, 'createTask', (req) => c.projects.createTask(id, { title: 'New' }, req)],
    update: (c, id, task) => [c.projects, 'updateTask', (req) => c.projects.updateTask(id, task, { title: 'Changed' }, req)],
  },
];

/** The other routes of a project's tasks: the summaries, the time and the comments. */
const PROJECT_READS: Array<[string, (c: any, id: string, task: string, req: any) => unknown]> = [
  ['getTaskStatusSummary', (c, id, _task, req) => c.getTaskStatusSummary(id, req)],
  ['getProjectTimeSummary', (c, id, _task, req) => c.getProjectTimeSummary(id, req)],
  ['getProjectTaskTimeEntries', (c, id, _task, req) => c.getProjectTaskTimeEntries(id, req)],
  ['listTimeEntries', (c, id, task, req) => c.listTimeEntries(id, task, req)],
  ['getTimeSum', (c, id, task, req) => c.getTimeSum(id, task, req)],
  ['listActivities', (c, id, task, req) => c.listActivities(id, task, req)],
];
const PROJECT_WRITES: Array<[string, (c: any, id: string, task: string, req: any) => unknown]> = [
  ['createTimeEntry', (c, id, task, req) => c.createTimeEntry(id, task, { hours: 1, logged_at: '2026-06-01' }, req)],
  ['createActivity', (c, id, task, req) => c.createActivity(id, task, { type: 'comment', content: 'Hello' }, req)],
];

const titles = (answer: Answer) => (Array.isArray(answer.body) ? answer.body.map((task: any) => task.title).sort() : answer.body);

/** Every check of `fn` runs; the failures are reported together. */
async function collect(fn: (check: (label: string, actual: unknown, expected: unknown) => void) => Promise<void>) {
  const failures: string[] = [];
  await fn((label, actual, expected) => {
    try {
      assert.deepEqual(actual, expected);
    } catch {
      failures.push(`${label}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    }
  });
  assert.equal(failures.length, 0, `${failures.length} wrong\n    ${failures.join('\n    ')}`);
}

/** Read, create and change, for each person on each record: the status of each. */
const MATRIX: Array<[Person, { list: number; create: number; update: number }]> = [
  ['records', { list: 403, create: 403, update: 403 }],
  ['tasksOnly', { list: 403, create: 403, update: 403 }],
  ['reader', { list: 200, create: 403, update: 403 }],
  ['contributor', { list: 200, create: 403, update: 403 }],
  ['tasksReader', { list: 200, create: 403, update: 403 }],
  ['member', { list: 200, create: 200, update: 200 }],
];

async function testRightsMatrix() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedSpace(runner, 'matrix');
    const c = controllers();
    await collect(async (check) => {
      for (const route of ROUTES) {
        const id = s.records[route.kind];
        const task = s.tasks[route.kind].plain;
        for (const [person, expected] of MATRIX) {
          const run = async (method: string, [controller, handler, call]: [any, string, (req: any) => unknown]) => (await send(runner, s, person, controller, handler, method, call)).status;
          check(`${route.name}, ${person}`, {
            list: await run('GET', route.list(c, id)), create: await run('POST', route.create(c, id)), update: await run('PATCH', route.update(c, id, task)),
          }, expected);
        }
      }
      for (const [person, expected] of MATRIX) {
        for (const [routes, status] of [[PROJECT_READS, expected.list], [PROJECT_WRITES, expected.update]] as const) {
          for (const [handler, call] of routes) {
            const answer = await send(runner, s, person, c.projects, handler, routes === PROJECT_READS ? 'GET' : 'POST', (req) => call(c.projects, s.records.project, s.tasks.project.plain, req));
            check(`project ${handler}, ${person}`, answer.status, status);
          }
        }
      }
    });
  });
}

async function testBusinessContributor() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedSpace(runner, 'contributor');
    const c = controllers();
    await collect(async (check) => {
      for (const route of ROUTES) {
        const id = s.records[route.kind];
        const mine = s.tasks[route.kind].mine;
        const plain = s.tasks[route.kind].plain;
        const run = (person: Person, method: string, [controller, handler, call]: [any, string, (req: any) => unknown]) => send(runner, s, person, controller, handler, method, call);
        // The shipped role alone reads neither budget, contracts nor incidents; it takes part in no project here.
        const refused = route.kind === 'project' ? 404 : 403;
        check(`${route.name}, the role alone`, [
          (await run('bc', 'GET', route.list(c, id))).status, (await run('bc', 'POST', route.create(c, id))).status, (await run('bc', 'PATCH', route.update(c, id, plain))).status,
        ], [refused, refused, refused]);
        // With the record's right from another role: the tasks they take part in, as on the Tasks page.
        const listed = await run('bcRecords', 'GET', route.list(c, id));
        check(`${route.name}, with the record's right: list`, [listed.status, titles(listed)], [200, [`Mine ${route.kind}`]]);
        check(`${route.name}, with the record's right: their task`, (await run('bcRecords', 'PATCH', route.update(c, id, mine))).status, 200);
        check(`${route.name}, with the record's right: another's task`, (await run('bcRecords', 'PATCH', route.update(c, id, plain))).status, 404);
      }
      // On a project they take part in, every task, with no other role.
      await runner.query(`UPDATE portfolio_projects SET business_lead_id = $3 WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.records.project, s.users.bc]);
      const project = ROUTES[ROUTES.length - 1];
      const [controller, handler, call] = project.list(c, s.records.project);
      const listed = await send(runner, s, 'bc', controller, handler, 'GET', call);
      check('project they take part in: list', [listed.status, titles(listed)], [200, ['Mine project', 'Plain project']]);
      const [, update, change] = project.update(c, s.records.project, s.tasks.project.plain);
      check('project they take part in: change', (await send(runner, s, 'bc', controller, update, 'PATCH', change)).status, 200);
      for (const [name, write] of PROJECT_WRITES) {
        check(`project they take part in: ${name}`, (await send(runner, s, 'bc', controller, name, 'POST', (req) => write(controller, s.records.project, s.tasks.project.plain, req))).status, 200);
      }
    });
  });
}

async function testTaskOfTheAddress() {
  await inRolledBackTransaction(async (runner) => {
    const neighbour = await seedSpace(runner, 'neighbour');
    const s = await seedSpace(runner, 'address');
    const c = controllers();
    const title = async (id: string) => (await runner.query(`SELECT title FROM tasks WHERE id = $1`, [id]))[0]?.title;
    await collect(async (check) => {
      for (const route of ROUTES) {
        const id = s.records[route.kind];
        const update = async (task: string) => {
          const [controller, handler, call] = route.update(c, id, task);
          return (await send(runner, s, 'member', controller, handler, 'PATCH', call)).status;
        };
        check(`${route.name}: a task of the record`, await update(s.tasks[route.kind].plain), 200);
        check(`${route.name}: a standalone task`, await update(s.standalone), 404);
        check(`${route.name}: a task of another record`, await update(s.tasks[route.kind].other), 404);
        const otherKind = KINDS.find((kind) => kind !== route.kind)!;
        check(`${route.name}: a task of a record of another kind`, await update(s.tasks[otherKind].plain), 404);
        check(`${route.name}: a task of another workspace`, await update(neighbour.tasks[route.kind].plain), 404);
        check(`${route.name}: an unknown task`, await update(randomUUID()), 404);
        // The record of another workspace gives none of its tasks and takes none.
        const [controller, list, read] = route.list(c, neighbour.records[route.kind]);
        const listed = await send(runner, s, 'member', controller, list, 'GET', read);
        check(`${route.name}: the record of another workspace, list`, listed.status === 404 || (listed.status === 200 && listed.body.length === 0), true);
        const [, create, add] = route.create(c, neighbour.records[route.kind]);
        check(`${route.name}: the record of another workspace, create`, (await send(runner, s, 'member', controller, create, 'POST', add)).status, 404);
      }
      for (const [handler, call] of [...PROJECT_READS.slice(3), ...PROJECT_WRITES]) {
        for (const task of [s.standalone, s.tasks.project.other, neighbour.tasks.project.plain]) {
          check(`project ${handler}: a task of elsewhere`, (await send(runner, s, 'member', c.projects, handler, 'GET', (req) => call(c.projects, s.records.project, task, req))).status, 404);
        }
      }
      check('the standalone task is as it was', await title(s.standalone), 'Standalone');
    });
    await setTenant(runner, s.tenantId);
  });
}

async function testLimitedDataAccess() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedSpace(runner, 'limited');
    const c = controllers();
    await collect(async (check) => {
      for (const route of ROUTES.filter(({ kind }) => kind === 'contract' || kind === 'spend_item')) {
        const id = s.records[route.kind];
        const run = ([controller, handler, call]: [any, string, (req: any) => unknown], method: string) => send(runner, s, 'limited', controller, handler, method, call, { limited: true });
        const listed = await run(route.list(c, id), 'GET');
        check(`${route.name}, a record out of reach: list`, listed.status === 404 || (listed.status === 200 && listed.body.length === 0), true);
        check(`${route.name}, a record out of reach: create`, (await run(route.create(c, id), 'POST')).status, 404);
        check(`${route.name}, a record out of reach: change`, (await run(route.update(c, id, s.tasks[route.kind].plain), 'PATCH')).status, 404);
      }
    });
  });
}

/** A task is linked to a record from the Tasks page by a person who reads the record's module. */
async function testMoveToARecord() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedSpace(runner, 'move');
    const { tasksPage } = controllers();
    await collect(async (check) => {
      for (const kind of KINDS) {
        const next = { related_object_type: kind, related_object_id: s.records[kind] };
        const move = async (person: Person) => (await send(runner, s, person, tasksPage, 'move', 'PATCH', (req) => tasksPage.move(s.standalone, next, req))).status;
        const patch = async (person: Person, relation: object = next, task = s.standalone) => (await send(runner, s, person, tasksPage, 'updateTask', 'PATCH', (req) => tasksPage.updateTask(task, { title: 'Moved', ...relation }, req))).status;
        check(`${kind}: move without the record's right`, await move('tasksOnly'), 403);
        check(`${kind}: move with both`, await move('member'), 200);
        if (kind === 'project') continue;
        check(`${kind}: change with a new record, without its right`, await patch('tasksOnly'), 403);
        check(`${kind}: change with a new record, with both`, await patch('member'), 200);
        // The task stays where it is: the Tasks page asks the tasks right alone, as before.
        check(`${kind}: change that keeps the record`, await patch('tasksOnly', next, s.tasks[kind].plain), 200);
        check(`${kind}: change that names no record`, await patch('tasksOnly', {}, s.tasks[kind].plain), 200);
      }
    });
  });
}

/** A body that gives no known type of record, or none at all, is refused as a bad request, whoever sends it. */
async function testUnknownRecordType() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedSpace(runner, 'unknown-type');
    const { tasksPage } = controllers();
    await collect(async (check) => {
      for (const person of ['tasksOnly', 'member'] as const) {
        const patch = async (sent: unknown) => (await send(runner, s, person, tasksPage, 'updateTask', 'PATCH', (req) => tasksPage.updateTask(s.standalone, sent, req))).status;
        for (const type of ['foo', 'request', '', { a: 1 }, ['contract']]) {
          check(`${person}: type ${JSON.stringify(type)}`, await patch({ related_object_type: type, related_object_id: s.records.contract }), 400);
        }
        for (const sent of [undefined, null, [], 'text']) check(`${person}: body ${JSON.stringify(sent)}`, await patch(sent), 400);
        check(`${person}: no record`, await patch({ related_object_type: null, related_object_id: null, title: 'Kept alone' }), 200);
      }
    });
  });
}

void runSpecs('record-tasks-rights.integration.spec', [
  ['testRightsMatrix', testRightsMatrix],
  ['testBusinessContributor', testBusinessContributor],
  ['testTaskOfTheAddress', testTaskOfTheAddress],
  ['testLimitedDataAccess', testLimitedDataAccess],
  ['testMoveToARecord', testMoveToARecord],
  ['testUnknownRecordType', testUnknownRecordType],
]);
