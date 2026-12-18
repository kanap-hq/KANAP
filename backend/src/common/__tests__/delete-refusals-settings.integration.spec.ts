import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AiTaskMutationSupportService } from '../../ai/mutation/ai-task-mutation-support.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItemNumberService } from '../item-number.service';
import { PortfolioActivity } from '../../portfolio/portfolio-activity.entity';
import { TaskActivitiesService } from '../../tasks/task-activities.service';
import { TasksUnifiedService } from '../../tasks/tasks-unified.service';
import { TenantsService } from '../../tenants/tenants.service';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { Application } from '../../applications/application.entity';
import { ApplicationsDeleteService } from '../../applications/applications-delete.service';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { PortfolioClassificationService } from '../../portfolio/portfolio-classification.service';
import { PortfolioEmploymentTypesService } from '../../portfolio/portfolio-employment-types.service';
import { PortfolioRequestsService } from '../../portfolio/portfolio-requests.service';
import { PortfolioTeamsService } from '../../portfolio/portfolio-teams.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { Role } from '../../roles/role.entity';
import { RolesController } from '../../roles/roles.controller';
import { RolesService } from '../../roles/roles.service';
import { Task } from '../../tasks/task.entity';
import { TasksDeleteService } from '../../tasks/tasks-delete.service';
import { UserRole } from '../../users/user-role.entity';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

// The settings lists and the other refusable deletes answer as the master data ones (lot 5 bis):
// a 409 whose `code` the interface translates, with what holds the record counted per kind
// (`usages`) or the values its sentence names (`params`), so no English message reaches the
// interface. Each test runs under a throwaway tenant in a rolled-back transaction.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const noAudit = { log: async () => undefined } as any;

async function withRollback(fn: (runner: QueryRunner, tenantId: string) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Delete refusals', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `del-settings-${tenantId.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    await fn(runner, tenantId);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(sql, params))[0].id as string;
}

let savepoint = 0;
let itemNumber = 800_000;

/** The refusal of a delete, under a savepoint: a 409 with the code, the counts per kind and the params. */
async function expectRefusal(
  runner: QueryRunner,
  run: () => Promise<unknown>,
  code: string,
  usages: Array<{ type: string; total: number }>,
  message: RegExp,
  params?: Record<string, unknown>,
) {
  const name = `refusal_${(savepoint += 1)}`;
  await runner.query(`SAVEPOINT ${name}`);
  try {
    await assert.rejects(run, (err: unknown) => {
      assert.ok(err instanceof ConflictException, `a 409, got ${(err as Error)?.constructor?.name}: ${(err as Error)?.message}`);
      const body = err.getResponse() as Record<string, unknown>;
      assert.equal(body.code, code);
      assert.deepEqual(body.usages, usages);
      assert.match(String(body.message), message);
      assert.deepEqual(body.params, params);
      return true;
    });
  } finally {
    await runner.query(`ROLLBACK TO SAVEPOINT ${name}`);
  }
}

async function request(runner: QueryRunner, t: string, columns: Record<string, unknown> = {}): Promise<string> {
  const keys = Object.keys(columns);
  return one(
    runner,
    `INSERT INTO portfolio_requests (tenant_id, name, item_number${keys.map((k) => `, ${k}`).join('')})
     VALUES ($1, 'Request', $2${keys.map((_, i) => `, $${i + 3}`).join('')}) RETURNING id`,
    [t, (itemNumber += 1), ...keys.map((k) => columns[k])],
  );
}

async function testClassification() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const opts = { manager: m };
    const formerlyShipped = await one(runner, `INSERT INTO portfolio_sources (tenant_id, name, is_system) VALUES ($1, 'Built in', true) RETURNING id`, [t]);
    const source = await one(runner, `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Board') RETURNING id`, [t]);
    const category = await one(runner, `INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Growth') RETURNING id`, [t]);
    const stream = await one(runner, `INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, 'Sales') RETURNING id`, [t, category]);
    const taskType = await one(runner, `INSERT INTO portfolio_task_types (tenant_id, name) VALUES ($1, 'Review') RETURNING id`, [t]);
    await request(runner, t, { source_id: source, category_id: category, stream_id: stream });
    await request(runner, t, { source_id: source, category_id: category, stream_id: stream });
    await one(runner, `INSERT INTO portfolio_projects (tenant_id, name, item_number, source_id) VALUES ($1, 'Project', $2, $3) RETURNING id`, [t, (itemNumber += 1), source]);
    await one(runner, `INSERT INTO tasks (tenant_id, title, item_number, task_type_id) VALUES ($1, 'Task', $2, $3) RETURNING id`, [t, (itemNumber += 1), taskType]);

    await expectRefusal(runner, () => svc.deleteSource(source, t, opts), 'RECORD_USED_BY',
      [{ type: 'requests', total: 2 }, { type: 'projects', total: 1 }], /Board/);
    await expectRefusal(runner, () => svc.deleteCategory(category, t, opts), 'RECORD_USED_BY', [{ type: 'requests', total: 2 }], /Growth/);
    await expectRefusal(runner, () => svc.deleteStream(stream, t, opts), 'RECORD_USED_BY', [{ type: 'requests', total: 2 }], /Sales/);
    await expectRefusal(runner, () => svc.deleteTaskType(taskType, t, opts), 'RECORD_USED_BY', [{ type: 'tasks', total: 1 }], /Review/);

    // The check before the delete answers the same refusals, and nothing for a free item, a formerly shipped one included.
    const freeSource = await one(runner, `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Free') RETURNING id`, [t]);
    const freeCategory = await one(runner, `INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, 'Free') RETURNING id`, [t]);
    const freeStream = await one(runner, `INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, 'Free') RETURNING id`, [t, freeCategory]);
    const freeTaskType = await one(runner, `INSERT INTO portfolio_task_types (tenant_id, name) VALUES ($1, 'Free') RETURNING id`, [t]);
    assert.deepEqual(await svc.deleteCheck('sources', [formerlyShipped, source, freeSource, 'nope'], t, opts), {
      refused: [
        { id: source, name: 'Board', code: 'RECORD_USED_BY', usages: [{ type: 'requests', total: 2 }, { type: 'projects', total: 1 }] },
      ],
    });
    assert.deepEqual(await svc.deleteCheck('categories', [category, freeCategory], t, opts), {
      refused: [{ id: category, name: 'Growth', code: 'RECORD_USED_BY', usages: [{ type: 'requests', total: 2 }] }],
    });
    assert.deepEqual(await svc.deleteCheck('streams', [freeStream, stream], t, opts), {
      refused: [{ id: stream, name: 'Sales', code: 'RECORD_USED_BY', usages: [{ type: 'requests', total: 2 }] }],
    });
    assert.deepEqual(await svc.deleteCheck('task-types', [taskType, freeTaskType], t, opts), {
      refused: [{ id: taskType, name: 'Review', code: 'RECORD_USED_BY', usages: [{ type: 'tasks', total: 1 }] }],
    });
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM portfolio_sources WHERE tenant_id = $1`, [t]))[0].n, 3);
  });
}

async function testTeamsAndContractTypes() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const teams = new PortfolioTeamsService(null as any);
    const types = new PortfolioEmploymentTypesService(null as any);
    const formerlyShipped = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name, is_system) VALUES ($1, 'Core', true) RETURNING id`, [t]);
    const team = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Apps') RETURNING id`, [t]);
    await one(runner, `INSERT INTO portfolio_teams (tenant_id, name, parent_id) VALUES ($1, 'Apps north', $2) RETURNING id`, [t, team]);
    const type = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Contractor') RETURNING id`, [t]);
    const builtInType = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Internal', true) RETURNING id`, [t]);
    await contributor(runner, t, { team_id: team, employment_type_id: type });

    await expectRefusal(runner, () => teams.delete(team, t, { manager: m }), 'TEAM_NOT_EMPTY',
      [{ type: 'team_members', total: 1 }, { type: 'sub_teams', total: 1 }], /^Cannot delete team "Apps"/);
    await expectRefusal(runner, () => types.delete(type, t, { manager: m }), 'RECORD_USED_BY',
      [{ type: 'contributors', total: 1 }], /assigned to contributors/);
    // A built-in contract type stays refused, free as it is.
    await expectRefusal(runner, () => types.delete(builtInType, t, { manager: m }), 'BUILT_IN_RECORD', [], /^Cannot delete a built-in contract type \("Internal"\)/);

    const freeTeam = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Free') RETURNING id`, [t]);
    const freeType = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Free') RETURNING id`, [t]);
    assert.deepEqual(await teams.deleteCheck([formerlyShipped, team, freeTeam, 'nope'], t, { manager: m }), {
      refused: [
        { id: team, name: 'Apps', code: 'TEAM_NOT_EMPTY', usages: [{ type: 'team_members', total: 1 }, { type: 'sub_teams', total: 1 }] },
      ],
    });
    assert.deepEqual(await types.deleteCheck([freeType, type, builtInType], t, { manager: m }), {
      refused: [
        { id: type, name: 'Contractor', code: 'RECORD_USED_BY', usages: [{ type: 'contributors', total: 1 }] },
        { id: builtInType, name: 'Internal', code: 'BUILT_IN_RECORD', usages: [] },
      ],
    });
  });
}

/** A contributor (with its own person), with `columns` of its configuration set. */
async function contributor(runner: QueryRunner, t: string, columns: Record<string, unknown> = {}): Promise<string> {
  const n = (itemNumber += 1);
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [t, `Role ${n}`]);
  const user = await one(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, $2, $3) RETURNING id`, [t, `person-${n}@example.test`, role]);
  const keys = Object.keys(columns);
  return one(
    runner,
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number${keys.map((k) => `, ${k}`).join('')})
     VALUES ($1, $2, $3${keys.map((_, i) => `, $${i + 4}`).join('')}) RETURNING id`,
    [t, user, n, ...keys.map((k) => columns[k])],
  );
}

type Carrier = 'requests' | 'projects' | 'tasks' | 'contributors' | 'documents';

/**
 * A record of `carrier` that names the value through `columns` (a contributor through its
 * defaults, a document through a classification), and the gesture that frees it again.
 */
async function carry(runner: QueryRunner, t: string, carrier: Carrier, columns: Record<string, string>): Promise<() => Promise<void>> {
  const keys = Object.keys(columns);
  const clear = (table: string, id: string, prefix = '') => async () => {
    await runner.query(`UPDATE ${table} SET ${keys.map((k) => `${prefix}${k} = NULL`).join(', ')} WHERE id = $1`, [id]);
  };
  const insert = (table: string, label: string, name: string) => one(
    runner,
    `INSERT INTO ${table} (tenant_id, ${label}, item_number${keys.map((k) => `, ${k}`).join('')})
     VALUES ($1, $2, $3${keys.map((_, i) => `, $${i + 4}`).join('')}) RETURNING id`,
    [t, name, (itemNumber += 1), ...keys.map((k) => columns[k])],
  );
  switch (carrier) {
    case 'requests':
      return clear('portfolio_requests', await request(runner, t, columns));
    case 'projects':
      return clear('portfolio_projects', await insert('portfolio_projects', 'name', 'Project'));
    case 'tasks':
      return clear('tasks', await insert('tasks', 'title', 'Task'));
    case 'contributors':
      return clear('portfolio_team_member_configs', await contributor(runner, t, Object.fromEntries(keys.map((k) => [`default_${k}`, columns[k]]))), 'default_');
    case 'documents': {
      const library = await one(runner, `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, $2, $3) RETURNING id`, [t, `Docs ${itemNumber}`, `docs-${itemNumber}`]);
      const document = await one(runner, `INSERT INTO documents (tenant_id, title, library_id, item_number) VALUES ($1, 'Document', $2, $3) RETURNING id`,
        [t, library, (itemNumber += 1)]);
      const [categoryId] = await runner.query(
        `SELECT category_id::text AS id FROM portfolio_streams WHERE tenant_id = $1 AND id = $2`, [t, columns.stream_id ?? null]);
      const classification = await one(
        runner,
        `INSERT INTO document_classifications (tenant_id, document_id, category_id, stream_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [t, document, columns.category_id ?? categoryId?.id, columns.stream_id ?? null],
      );
      return async () => { await runner.query(`DELETE FROM document_classifications WHERE id = $1`, [classification]); };
    }
  }
}

/** The rows of the tenant that still name `id` in any column that may hold it. */
async function referencesTo(runner: QueryRunner, t: string, id: string): Promise<number> {
  const [{ n }] = await runner.query(
    `SELECT (SELECT count(*) FROM portfolio_requests WHERE tenant_id = $1 AND $2 IN (source_id, category_id, stream_id))
          + (SELECT count(*) FROM portfolio_projects WHERE tenant_id = $1 AND $2 IN (source_id, category_id, stream_id))
          + (SELECT count(*) FROM tasks WHERE tenant_id = $1 AND $2 IN (source_id, category_id, stream_id, task_type_id))
          + (SELECT count(*) FROM portfolio_team_member_configs WHERE tenant_id = $1 AND $2 IN (default_source_id, default_category_id, default_stream_id, team_id))
          + (SELECT count(*) FROM portfolio_teams WHERE tenant_id = $1 AND parent_id = $2)
          + (SELECT count(*) FROM document_classifications WHERE tenant_id = $1 AND $2 IN (category_id, stream_id)) AS n`,
    [t, id],
  );
  return Number(n);
}

/**
 * Every list made ordinary, on a value an older version shipped (`is_system`): free, it is not
 * refused; used by each record that may name it, the delete is refused with that count; used by
 * all at once, with every count; freed again, it is deleted whole, with no reference left. A
 * category also counts what its streams carry, and takes its streams with it. Another tenant
 * holding the same names is untouched.
 */
async function testFormerlyShippedValues() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const teams = new PortfolioTeamsService(null as any);
    const opts = { manager: m };
    const marked = (table: string, name: string) => one(runner, `INSERT INTO ${table} (tenant_id, name, is_system) VALUES ($1, $2, true) RETURNING id`, [t, name]);
    const streamOf = (categoryId: string, name: string) => one(
      runner, `INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, $3) RETURNING id`, [t, categoryId, name]);

    // Another tenant with the same names, set up first: none of its rows may move.
    const other = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Other tenant', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [other, `del-other-${other.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other]);
    const otherSource = await one(runner, `INSERT INTO portfolio_sources (tenant_id, name, is_system) VALUES ($1, 'IT', true) RETURNING id`, [other]);
    const otherCategory = await one(runner, `INSERT INTO portfolio_categories (tenant_id, name, is_system) VALUES ($1, 'Run', true) RETURNING id`, [other]);
    await runner.query(`INSERT INTO portfolio_streams (tenant_id, category_id, name) VALUES ($1, $2, 'Ops')`, [other, otherCategory]);
    await runner.query(`INSERT INTO portfolio_task_types (tenant_id, name, is_system) VALUES ($1, 'Task', true)`, [other]);
    await runner.query(`INSERT INTO portfolio_teams (tenant_id, name, is_system) VALUES ($1, 'Infrastructure', true)`, [other]);
    await request(runner, other, { source_id: otherSource, category_id: otherCategory });
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [t]);

    const source = await marked('portfolio_sources', 'IT');
    const category = await marked('portfolio_categories', 'Run');
    const stream = await streamOf(category, 'Ops');
    const spare = await streamOf(category, 'Spare');
    const taskType = await marked('portfolio_task_types', 'Task');

    const families: Array<{
      kind: 'sources' | 'categories' | 'streams'; id: string; name: string;
      carriers: Array<[Carrier, Record<string, string>]>;
      remove: () => Promise<void>;
    }> = [
      { kind: 'sources', id: source, name: 'IT', remove: () => svc.deleteSource(source, t, opts),
        carriers: [['requests', { source_id: source }], ['projects', { source_id: source }], ['tasks', { source_id: source }], ['contributors', { source_id: source }]] },
      { kind: 'streams', id: stream, name: 'Ops', remove: () => svc.deleteStream(stream, t, opts),
        carriers: [['requests', { stream_id: stream }], ['projects', { stream_id: stream }], ['tasks', { stream_id: stream }],
          ['contributors', { stream_id: stream }], ['documents', { stream_id: stream }]] },
      // Last: the category takes its streams with it.
      { kind: 'categories', id: category, name: 'Run', remove: () => svc.deleteCategory(category, t, opts),
        carriers: [['requests', { category_id: category }], ['projects', { category_id: category }], ['tasks', { category_id: category }],
          ['contributors', { category_id: category }], ['documents', { category_id: category }],
          // What its streams carry, without the category itself.
          ['requests', { stream_id: spare }], ['projects', { stream_id: spare }],
          ['tasks', { stream_id: spare }], ['documents', { stream_id: spare }], ['contributors', { stream_id: spare }]] },
    ];

    for (const family of families) {
      const entity = family.kind === 'sources' ? 'source' : family.kind === 'streams' ? 'stream' : 'category';
      assert.deepEqual(await svc.deleteCheck(family.kind, [family.id], t, opts), { refused: [] }, `${family.name}: free, not refused`);
      // Each carrier on its own, then freed.
      for (const [carrier, columns] of family.carriers) {
        const free = await carry(runner, t, carrier, columns);
        const usages = [{ type: carrier, total: 1 }];
        assert.deepEqual(await svc.deleteCheck(family.kind, [family.id], t, opts),
          { refused: [{ id: family.id, name: family.name, code: 'RECORD_USED_BY', usages }] }, `${family.name}: used by ${carrier}`);
        await expectRefusal(runner, family.remove, 'RECORD_USED_BY', usages,
          new RegExp(`^Cannot delete ${entity} "${family.name}": it is used by 1 `));
        await free();
      }
      // All at once: each kind counted, in a fixed order.
      const frees = [];
      for (const [carrier, columns] of family.carriers) frees.push(await carry(runner, t, carrier, columns));
      const totals = new Map<string, number>();
      for (const [carrier] of family.carriers) totals.set(carrier, (totals.get(carrier) ?? 0) + 1);
      const order: Carrier[] = ['requests', 'projects', 'tasks', 'contributors', 'documents'];
      const usages = order.filter((type) => totals.has(type)).map((type) => ({ type, total: totals.get(type)! }));
      await expectRefusal(runner, family.remove, 'RECORD_USED_BY', usages, new RegExp(family.name));
      for (const free of frees) await free();
      // Freed: deleted whole.
      await family.remove();
      assert.equal(await referencesTo(runner, t, family.id), 0, `${family.name}: no reference left`);
    }
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM portfolio_sources WHERE id = $1`, [source]))[0].n, 0);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM portfolio_categories WHERE id = $1`, [category]))[0].n, 0);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM portfolio_streams WHERE category_id = $1`, [category]))[0].n, 0, 'its streams went with it');
    assert.equal(await referencesTo(runner, t, spare), 0, 'no reference to its streams left');

    // The task type: used by a task, refused; freed, deleted. Kad then creates a task without a type.
    const freeTask = await carry(runner, t, 'tasks', { task_type_id: taskType });
    await expectRefusal(runner, () => svc.deleteTaskType(taskType, t, opts), 'RECORD_USED_BY', [{ type: 'tasks', total: 1 }], /Task/);
    await freeTask();
    await svc.deleteTaskType(taskType, t, opts);
    assert.equal(await referencesTo(runner, t, taskType), 0);
    const kad = Object.create(AiTaskMutationSupportService.prototype) as AiTaskMutationSupportService;
    assert.equal(await kad.resolveDefaultTaskType({ manager: m, tenantId: t } as any), null, 'Kad finds no default type');
    // Kad then creates its task through the task service with no type, as its create-task operation does.
    const audit = new AuditService(m.getRepository(AuditLog));
    const notifications = { notifyTaskAssigned: async () => undefined, getTaskRecipients: async () => [], notifyStatusChange: async () => undefined };
    const activities = new TaskActivitiesService(m.getRepository(PortfolioActivity), m.getRepository(Task), notifications as any, {} as any, audit);
    const none = undefined as any;
    const taskService = new TasksUnifiedService(m.getRepository(Task), audit, none, none, notifications as any, new ItemNumberService(), activities, none, none);
    const created: any = await taskService.createForTarget(
      { type: null, id: null, payload: { title: 'Kad task', status: 'open', task_type_id: null } as any }, undefined, { manager: m, tenantId: t } as any,
    );
    const [kadTask] = await runner.query(`SELECT task_type_id FROM tasks WHERE tenant_id = $1 AND id = $2`, [t, created.id]);
    assert.equal(kadTask.task_type_id, null, 'the task is created without a type');

    // A formerly shipped team: with a member and a sub-team, refused; emptied, deleted.
    const team = await marked('portfolio_teams', 'Infrastructure');
    const member = await contributor(runner, t, { team_id: team });
    const child = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name, parent_id) VALUES ($1, 'Network', $2) RETURNING id`, [t, team]);
    await expectRefusal(runner, () => teams.delete(team, t, opts), 'TEAM_NOT_EMPTY',
      [{ type: 'team_members', total: 1 }, { type: 'sub_teams', total: 1 }], /^Cannot delete team "Infrastructure"/);
    await runner.query(`UPDATE portfolio_team_member_configs SET team_id = NULL WHERE id = $1`, [member]);
    await runner.query(`UPDATE portfolio_teams SET parent_id = NULL WHERE id = $1`, [child]);
    assert.deepEqual(await teams.deleteCheck([team], t, opts), { refused: [] });
    await teams.delete(team, t, opts);
    assert.equal(await referencesTo(runner, t, team), 0);

    // The other tenant kept everything.
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other]);
    const [kept] = await runner.query(
      `SELECT (SELECT count(*)::int FROM portfolio_sources WHERE tenant_id = $1) AS sources,
              (SELECT count(*)::int FROM portfolio_categories WHERE tenant_id = $1) AS categories,
              (SELECT count(*)::int FROM portfolio_streams WHERE tenant_id = $1) AS streams,
              (SELECT count(*)::int FROM portfolio_task_types WHERE tenant_id = $1) AS task_types,
              (SELECT count(*)::int FROM portfolio_teams WHERE tenant_id = $1) AS teams,
              (SELECT count(*)::int FROM portfolio_requests WHERE tenant_id = $1 AND source_id IS NOT NULL AND category_id IS NOT NULL) AS requests`,
      [other],
    );
    assert.deepEqual(kept, { sources: 1, categories: 1, streams: 1, task_types: 1, teams: 1, requests: 1 }, 'the other tenant is untouched');
  });
}

/** A save refused because the name is taken: a 409 `duplicate`, under a savepoint. */
async function expectDuplicate(runner: QueryRunner, run: () => Promise<unknown>, message: RegExp) {
  const name = `duplicate_${(savepoint += 1)}`;
  await runner.query(`SAVEPOINT ${name}`);
  try {
    await assert.rejects(run, (err: unknown) => {
      assert.ok(err instanceof ConflictException, `a 409, got ${(err as Error)?.constructor?.name}: ${(err as Error)?.message}`);
      const body = err.getResponse() as Record<string, unknown>;
      assert.equal(body.code, 'duplicate');
      assert.match(String(body.message), message);
      return true;
    });
  } finally {
    await runner.query(`ROLLBACK TO SAVEPOINT ${name}`);
  }
}

/** The six lists refuse a name already taken (a stream: in its category) with a 409 `duplicate`, on create and on rename. */
async function testDuplicateNames() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const opts = { manager: m };
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const teams = new PortfolioTeamsService(null as any);
    const types = new PortfolioEmploymentTypesService(null as any);

    const source = await svc.createSource(t, { name: 'Board' }, opts);
    const otherSource = await svc.createSource(t, { name: 'Audit' }, opts);
    await expectDuplicate(runner, () => svc.createSource(t, { name: 'Board' }, opts), /Board/);
    await expectDuplicate(runner, () => svc.updateSource(otherSource.id, t, { name: 'Board' }, opts), /Board/);
    // The comparison keeps the case, as the unique key does.
    assert.equal((await svc.updateSource(source.id, t, { name: 'board' }, opts)).name, 'board');

    const category = await svc.createCategory(t, { name: 'Growth' }, opts);
    const otherCategory = await svc.createCategory(t, { name: 'Run' }, opts);
    await expectDuplicate(runner, () => svc.createCategory(t, { name: 'Growth' }, opts), /Growth/);
    await expectDuplicate(runner, () => svc.updateCategory(otherCategory.id, t, { name: 'Growth' }, opts), /Growth/);

    await svc.createStream(t, { category_id: category.id, name: 'Sales' }, opts);
    const otherStream = await svc.createStream(t, { category_id: category.id, name: 'Ops' }, opts);
    await expectDuplicate(runner, () => svc.createStream(t, { category_id: category.id, name: 'Sales' }, opts), /Sales/);
    await expectDuplicate(runner, () => svc.updateStream(otherStream.id, t, { name: 'Sales' }, opts), /Sales/);
    // Another category may hold the same stream name.
    assert.equal((await svc.createStream(t, { category_id: otherCategory.id, name: 'Sales' }, opts)).name, 'Sales');

    await svc.createTaskType(t, { name: 'Review' }, opts);
    const otherTaskType = await svc.createTaskType(t, { name: 'Change' }, opts);
    await expectDuplicate(runner, () => svc.createTaskType(t, { name: 'Review' }, opts), /Review/);
    await expectDuplicate(runner, () => svc.updateTaskType(otherTaskType.id, t, { name: 'Review' }, opts), /Review/);

    await teams.create(t, { name: 'Apps' }, opts);
    const otherTeam = await teams.create(t, { name: 'Data' }, opts);
    await expectDuplicate(runner, () => teams.create(t, { name: 'Apps' }, opts), /Apps/);
    await expectDuplicate(runner, () => teams.update(otherTeam.id, t, { name: 'Apps' }, opts), /Apps/);

    await types.create(t, { name: 'Internal' }, opts);
    const otherType = await types.create(t, { name: 'Contractor' }, opts);
    await expectDuplicate(runner, () => types.create(t, { name: 'Internal' }, opts), /Internal/);
    await expectDuplicate(runner, () => types.update(otherType.id, t, { name: 'Internal' }, opts), /Internal/);
  });
}

/**
 * A contract type or a task type the app shows translated (built in, or coded, keeping its shipped
 * name) holds that name in each of the four languages: creating or renaming another value under any
 * of them is refused as a taken name, whatever the case and the edge spaces. A renamed one shows its
 * own name and frees the shipped ones; another word stays free.
 */
async function testShippedNamesTaken() {
  await withRollback(async (runner, t) => {
    const opts = { manager: runner.manager };
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const types = new PortfolioEmploymentTypesService(null as any);
    const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Internal', true) RETURNING id`, [t]);
    const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, is_system) VALUES ($1, 'Staff', true) RETURNING id`, [t]);
    const custom = await types.create(t, { name: 'Contractor' }, opts);
    for (const name of ['Interne', 'Intern', 'Interno', 'internal', '  INTERNE ']) {
      await expectDuplicate(runner, () => types.create(t, { name }, opts), /already exists/);
      await expectDuplicate(runner, () => types.update(custom.id, t, { name }, opts), /already exists/);
    }
    // The built-in type itself may take one of its own names.
    assert.equal((await types.update(internal, t, { name: 'Interne' }, opts)).name, 'Interne');
    // Renamed, it frees its shipped names; "External" is renamed to "Staff", so "Externe" is free.
    assert.equal((await types.create(t, { name: 'Internal' }, opts)).name, 'Internal');
    assert.equal((await types.create(t, { name: 'Externe' }, opts)).name, 'Externe');
    assert.equal((await types.update(custom.id, t, { name: 'Interim' }, opts)).name, 'Interim');
    void external;

    await one(runner, `INSERT INTO portfolio_task_types (tenant_id, name, code) VALUES ($1, 'Task', 'task') RETURNING id`, [t]);
    const review = await svc.createTaskType(t, { name: 'Review' }, opts);
    for (const name of ['Tâche', 'Aufgabe', 'Tarea', ' task ']) {
      await expectDuplicate(runner, () => svc.createTaskType(t, { name }, opts), /already exists/);
      await expectDuplicate(runner, () => svc.updateTaskType(review.id, t, { name }, opts), /already exists/);
    }
    assert.equal((await svc.createTaskType(t, { name: 'Tâches' }, opts)).name, 'Tâches');
  });
}

/**
 * "Add default values" and the workspace seed skip a shipped value when another value of the list
 * already holds one of its shipped names (the rule of the names, in the four languages); replayed
 * on an untouched workspace, they create nothing.
 */
async function testSeedsSkipTakenShippedNames() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const opts = { manager: m };
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const types = new PortfolioEmploymentTypesService(null as any);
    const tenants = Object.create(TenantsService.prototype) as any;
    const taskTypes = async (): Promise<string[]> => (await runner.query(
      `SELECT code, name FROM portfolio_task_types WHERE tenant_id = $1 ORDER BY display_order, name`, [t])).map((r: any) => `${r.code ?? '-'}:${r.name}`);
    const contractTypes = async (): Promise<string[]> => (await runner.query(
      `SELECT name, is_system FROM portfolio_employment_types WHERE tenant_id = $1 ORDER BY display_order, name`, [t])).map((r: any) => `${r.name}${r.is_system ? '*' : ''}`);

    // "Task" deleted, then "Tâche" created: neither seed brings "Task" back.
    await svc.seedAllDefaults(t, m);
    const task = (await runner.query(`SELECT id FROM portfolio_task_types WHERE tenant_id = $1 AND code = 'task'`, [t]))[0].id;
    await svc.deleteTaskType(task, t, opts);
    await svc.createTaskType(t, { name: 'Tâche' }, opts);
    await svc.seedAllDefaults(t, m);
    await tenants.seedDefaultTaskTypes(m, t);
    assert.deepEqual((await taskTypes()).filter((entry) => /task|Tâche/i.test(entry)), ['-:Tâche']);

    // A custom "Interne": neither seed creates the built-in "Internal".
    await types.create(t, { name: 'Interne' }, opts);
    assert.deepEqual(await types.seedDefaults(t, m), { created: 3 });
    await tenants.seedDefaultEmploymentTypes(m, t);
    assert.deepEqual((await contractTypes()).sort(), ['Apprentice*', 'External*', 'Interne', 'Other*']);
  });

  // An untouched workspace: the seeds replayed change nothing.
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = new PortfolioClassificationService(null as any, null as any, null as any, null as any);
    const types = new PortfolioEmploymentTypesService(null as any);
    const tenants = Object.create(TenantsService.prototype) as any;
    await svc.seedAllDefaults(t, m);
    await types.seedDefaults(t, m);
    const snapshot = async () => runner.query(
      `SELECT (SELECT string_agg(code || ':' || name, ',' ORDER BY code) FROM portfolio_task_types WHERE tenant_id = $1) AS tasks,
              (SELECT string_agg(name, ',' ORDER BY name) FROM portfolio_employment_types WHERE tenant_id = $1) AS contracts`, [t]);
    const before = await snapshot();
    await svc.seedAllDefaults(t, m);
    assert.deepEqual(await types.seedDefaults(t, m), { created: 0 });
    await tenants.seedDefaultTaskTypes(m, t);
    await tenants.seedDefaultEmploymentTypes(m, t);
    assert.deepEqual(await snapshot(), before);
  });
}

/** The counts the teams and contract types lists carry are the tenant's own. */
async function testListCounts() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const teams = new PortfolioTeamsService(null as any);
    const types = new PortfolioEmploymentTypesService(null as any);
    const team = await one(runner, `INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Apps') RETURNING id`, [t]);
    const type = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name) VALUES ($1, 'Contractor') RETURNING id`, [t]);
    await contributor(runner, t, { team_id: team, employment_type_id: type });
    await contributor(runner, t, { team_id: team, employment_type_id: type });
    // A contributor of another tenant pointing at this tenant's team and type.
    const other = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Other tenant', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [other, `del-count-${other.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other]);
    await contributor(runner, other, { team_id: team, employment_type_id: type });
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [t]);
    // The policy would hide the other tenant's row anyway: lifted for the owner in this rolled-back
    // transaction, so only the counts' own tenant_id predicate keeps it out.
    await runner.query(`ALTER TABLE portfolio_team_member_configs NO FORCE ROW LEVEL SECURITY`);
    const [{ seen }] = await runner.query(
      `SELECT count(*)::int AS seen FROM portfolio_team_member_configs WHERE team_id = $1`, [team],
    );
    assert.equal(seen, 3, 'the other tenant\'s contributor is visible to the counts');

    const listed = await teams.list(t, { manager: m });
    assert.deepEqual(listed.map((row) => [row.name, row.member_count]), [['Apps', 2]]);
    const typed = await types.list(t, { manager: m });
    assert.deepEqual(typed.map((row) => [row.name, row.usage_count]), [['Contractor', 2]]);
  });
}

async function testRolesAndProcessCategories() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const roles = new RolesController(
      new RolesService(m.getRepository(Role), m.getRepository(RolePermission)),
      null as any,
      m.getRepository(Role),
      null as any,
      m.getRepository(UserRole),
      noAudit,
    );
    const req = { queryRunner: runner, user: { sub: randomUUID() } };
    const builtIn = await one(runner, `INSERT INTO roles (tenant_id, role_name, is_built_in) VALUES ($1, 'Reader', true) RETURNING id`, [t]);
    const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Buyers') RETURNING id`, [t]);
    const user = await one(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, 'bo@example.test', $2) RETURNING id`, [t, role]);
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [t, user, role]);
    await expectRefusal(runner, () => roles.deleteRole(builtIn, req), 'ROLE_BUILT_IN', [], /^Cannot delete built-in role "Reader"/);
    await expectRefusal(runner, () => roles.deleteRole(role, req), 'ROLE_IN_USE', [{ type: 'users', total: 1 }], /with users assigned/);

  });
}

async function testAppInstances() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = new AppInstancesService(null as any, null as any, null as any, null as any, noAudit, null as any);
    const app = await one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'ERP') RETURNING id`, [t]);
    const instance = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [t, app]);
    for (const name of ['srv-1', 'srv-2']) {
      const asset = await one(runner,
        `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, created_at, updated_at)
         VALUES ($1, $2, 'physical_server', 'on_premise', 'prod', 'active', now(), now()) RETURNING id`, [t, name]);
      await runner.query(`INSERT INTO app_asset_assignments (tenant_id, asset_id, app_instance_id, role) VALUES ($1, $2, $3, 'app')`, [t, asset, instance]);
    }
    await expectRefusal(runner, () => svc.delete(instance, null, { manager: m }), 'DEPLOYMENT_IN_USE',
      [{ type: 'server_assignments', total: 2 }], /^Cannot delete deployment with server assignments/);
  });
}

async function testKnowledge() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: noAudit, assertDocumentWritable: async () => undefined, assertLibraryWritable: async () => undefined });
    const library = await one(runner, `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Docs', 'docs') RETURNING id`, [t]);
    const type = await one(runner, `INSERT INTO document_types (tenant_id, name) VALUES ($1, 'Runbook') RETURNING id`, [t]);
    const doc = (title: string) => one(runner,
      `INSERT INTO documents (tenant_id, title, library_id, item_number, document_type_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [t, title, library, (itemNumber += 1), type]);
    const free = await doc('Free');
    const managed = await doc('Request brief');
    await runner.query(
      `INSERT INTO integrated_document_bindings (tenant_id, source_entity_type, source_entity_id, slot_key, document_id) VALUES ($1, 'requests', $2, 'purpose', $3)`,
      [t, randomUUID(), managed]);
    const folder = await one(runner, `INSERT INTO document_folders (tenant_id, name, library_id) VALUES ($1, 'Ops', $2) RETURNING id`, [t, library]);
    const child = await one(runner, `INSERT INTO document_folders (tenant_id, name, library_id, parent_id) VALUES ($1, 'Night', $2, $3) RETURNING id`, [t, library, folder]);

    assert.deepEqual(await svc.deleteCheck([free, managed, 'nope'], { manager: m }), {
      refused: [{ id: managed, name: 'Request brief', code: 'KNOWLEDGE_DOCUMENT_MANAGED', usages: [] }],
    });
    await expectRefusal(runner, () => svc.remove(managed, null, { manager: m }), 'KNOWLEDGE_DOCUMENT_MANAGED', [], /cannot be moved or deleted/);
    await expectRefusal(runner, () => svc.deleteType(type, { manager: m }), 'RECORD_USED_BY', [{ type: 'documents', total: 2 }], /document type in use/);
    await expectRefusal(runner, () => svc.deleteFolder(folder, { manager: m }), 'KNOWLEDGE_FOLDER_HAS_SUBFOLDERS',
      [{ type: 'sub_folders', total: 1 }], /child folders/);
    // The check before a folder's delete: the folder with subfolders, not the empty one.
    assert.deepEqual(await svc.folderDeleteCheck([child, folder, 'nope'], { manager: m }), {
      refused: [{ id: folder, name: 'Ops', code: 'KNOWLEDGE_FOLDER_HAS_SUBFOLDERS', usages: [{ type: 'sub_folders', total: 1 }] }],
    });
    const bulk = await svc.bulkRemove([free, managed], null, { manager: m });
    assert.deepEqual(bulk.deleted, [free]);
    assert.deepEqual(bulk.failed.map((f) => [f.code, f.usages]), [['KNOWLEDGE_DOCUMENT_MANAGED', []]]);
  });
}

async function testRequestsAndTasks() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const requests = Object.create(PortfolioRequestsService.prototype) as PortfolioRequestsService;
    const converted = await request(runner, t, { status: 'converted' });
    await expectRefusal(runner, () => requests.delete(converted, null, { manager: m }), 'REQUEST_CONVERTED', [], /^Converted requests cannot be deleted/);

    const tasks = new TasksDeleteService(m.getRepository(Task), noAudit, { recalculateUserMonth: async () => undefined } as any);
    const task = (title: string) => one(runner, `INSERT INTO tasks (tenant_id, title, item_number) VALUES ($1, $2, $3) RETURNING id`, [t, title, (itemNumber += 1)]);
    const free = await task('Free');
    const origin = await task('Origin');
    await request(runner, t, { origin_task_id: origin });
    const [{ item_number }] = await runner.query(`SELECT item_number FROM portfolio_requests WHERE origin_task_id = $1`, [origin]);
    const params = { reference: `REQ-${item_number}` };

    assert.deepEqual(await tasks.deleteCheck([free, origin, 'nope'], { manager: m }), {
      refused: [{ id: origin, name: 'Origin', code: 'TASK_REQUEST_ORIGIN', usages: [], params }],
    });
    await expectRefusal(runner, () => tasks.delete(origin, { manager: m }), 'TASK_REQUEST_ORIGIN', [], /origin of request REQ-/, params);
    const bulk = await tasks.bulkDelete([free, origin], null, { manager: m });
    assert.deepEqual(bulk.deleted, [free]);
    assert.deepEqual(bulk.failed.map((f) => [f.code, f.params]), [['TASK_REQUEST_ORIGIN', params]]);
  });
}

async function testInterfaces() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = Object.create(InterfacesCrudService.prototype) as InterfacesCrudService;
    Object.assign(svc, { audit: noAudit, integratedDocuments: { deleteForEntity: async () => undefined } });
    const source = await one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'CRM') RETURNING id`, [t]);
    const target = await one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'ERP') RETURNING id`, [t]);
    const from = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [t, source]);
    const to = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [t, target]);
    const iface = (name: string, ref: string) => one(runner,
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
         integration_route_type, interface_reference)
       VALUES ($1, $2, 'Sync', $3, $4, 'master_data', 'direct', $5) RETURNING id`, [t, name, source, target, ref]);
    const free = await iface('Free', 'INT-9001');
    const bound = await iface('Orders', 'INT-9002');
    const leg = await one(runner,
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'event', 'api', 'json', 0) RETURNING id`, [t, bound]);
    for (const environment of ['prod', 'test']) {
      await runner.query(
        `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`, [t, bound, leg, environment, from, to, await interfaceInstanceOf(runner, t, bound, environment)]);
    }

    await expectRefusal(runner, () => svc.delete(bound, null, { manager: m }), 'INTERFACE_HAS_BINDINGS',
      [{ type: 'interface_bindings', total: 2 }], /^Cannot delete interface with bindings/);
    // The check before the delete answers the same refusal, and nothing for the free interface.
    assert.deepEqual(await svc.deleteCheck([free, bound, 'nope'], { manager: m }), {
      refused: [{ id: bound, name: 'Orders', code: 'INTERFACE_HAS_BINDINGS', usages: [{ type: 'interface_bindings', total: 2 }] }],
    });
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM interface_bindings WHERE interface_id = $1`, [bound]))[0].n, 2);
    // The window's alternative: deleting the bindings with it lifts the refusal.
    await svc.delete(bound, null, { manager: m, deleteRelatedBindings: true });
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM interfaces WHERE id = $1`, [bound]))[0].n, 0);
  });
}

async function testApplications() {
  await withRollback(async (runner, t) => {
    const m = runner.manager;
    const svc = new ApplicationsDeleteService(m.getRepository(Application), noAudit, null as any, { deleteForEntity: async () => 0 } as any);
    const app = (name: string) => one(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [t, name]);
    const crm = await app('CRM');
    const erp = await app('ERP');
    const hub = await app('Hub');
    const free = await app('Free');
    for (const environment of ['prod', 'test']) {
      await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3)`, [t, free, environment]);
    }
    let ref = 9100;
    const iface = (source: string, target: string) => runner.query(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
         integration_route_type, interface_reference)
       VALUES ($1, 'Flow', 'Sync', $2, $3, 'master_data', 'direct', $4)`, [t, source, target, `INT-${(ref += 1)}`]);
    await iface(crm, erp);
    await iface(erp, hub);

    // Source or target: an application with interfaces is refused, counted, and stays.
    await expectRefusal(runner, () => svc.delete(erp, { manager: m }), 'APPLICATION_HAS_INTERFACES',
      [{ type: 'interfaces', total: 2 }], /^Cannot delete application "ERP": it is used by 2 interfaces\. Disable it instead\./);
    await expectRefusal(runner, () => svc.delete(hub, { manager: m }), 'APPLICATION_HAS_INTERFACES', [{ type: 'interfaces', total: 1 }], /Hub/);

    // The check: the refusals in the order asked, and the deployments the others take with them.
    assert.deepEqual(await svc.deleteCheck([free, erp, crm, 'nope'], { manager: m }), {
      refused: [
        { id: erp, name: 'ERP', code: 'APPLICATION_HAS_INTERFACES', usages: [{ type: 'interfaces', total: 2 }] },
        { id: crm, name: 'CRM', code: 'APPLICATION_HAS_INTERFACES', usages: [{ type: 'interfaces', total: 1 }] },
      ],
      removes: [{ type: 'app_instances', total: 2 }],
    });
    assert.deepEqual(await svc.deleteCheck([crm], { manager: m }), {
      refused: [{ id: crm, name: 'CRM', code: 'APPLICATION_HAS_INTERFACES', usages: [{ type: 'interfaces', total: 1 }] }],
      removes: [],
    });

    const bulk = await svc.bulkDelete([free, erp], null, { manager: m });
    assert.deepEqual(bulk.deleted, [free]);
    assert.deepEqual(bulk.failed.map((f) => [f.name, f.code, f.usages]), [['ERP', 'APPLICATION_HAS_INTERFACES', [{ type: 'interfaces', total: 2 }]]]);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1`, [t]))[0].n, 2);
  });
}

async function run() {
  await dataSource.initialize();
  try {
    for (const test of [testClassification, testTeamsAndContractTypes, testFormerlyShippedValues, testDuplicateNames, testShippedNamesTaken, testSeedsSkipTakenShippedNames, testListCounts, testRolesAndProcessCategories, testAppInstances, testKnowledge, testRequestsAndTasks, testInterfaces, testApplications]) {
      await test();
      console.log(`  ok ${test.name}`);
    }
  } finally {
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('delete-refusals-settings.integration.spec.ts OK'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
