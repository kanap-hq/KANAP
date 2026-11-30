import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { applyDataAccess } from '../../data-access/data-access';
import { LIMITED_ROLE, PgClient, roleExists } from '../../data-access/__tests__/data-access-test-helpers';
import { seed } from '../../data-access/__tests__/data-access-line-seed';

// The check-box filters of the task list (phase, priority, assignee, requestor), through the
// routes, under the participation scope of a Business Contributor and under a limited data
// access. The values route offers the values of the rows the person sees, no more, no less; an
// empty set, one value and two values never error.

process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'task-list-scoped-set-filters-spec';

const FIELDS = ['phase_name', 'priority_level', 'assignee_name', 'creator_name'] as const;

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

function clientOf(runner: QueryRunner): PgClient {
  return { query: async (sql: string, params?: unknown[]) => ({ rows: await runner.query(sql, params as any[]) }) } as unknown as PgClient;
}

/** Values compared as a set, the blank written `(blank)`. */
function asSet(values: Array<unknown>): string[] {
  return [...new Set(values.map((value) => (value == null ? '(blank)' : String(value))))].sort();
}

type Task = { id: string } & Record<string, unknown>;
type TaskSpec = { priority: string; assignee: string; creator: string; phase: string | null };

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for task-list-scoped-set-filters.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { TasksController } = require('../tasks.controller');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const tasks = app.get(TasksController);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();

  let number = 0;
  const insertTask = (tenantId: string, type: string, related: string, spec: TaskSpec, viewers: string[]) => {
    number += 1;
    return insertId(runner,
      `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id, phase_id,
         priority_level, assignee_user_id, creator_id, labels, owner_ids, viewer_ids)
       VALUES ($1, $2, $3, 'open', $4, $5, $6, $7, $8, $9, '[]'::jsonb, '[]'::jsonb, $10::jsonb)`,
      [tenantId, number, `Task ${number}`, type, related, spec.phase, spec.priority, spec.assignee, spec.creator, JSON.stringify(viewers)]);
  };
  const reqOf = (tenantId: string, userId: string, isAdmin: boolean, permissions: Record<string, string>) => ({
    tenantId, userId, isAdmin, permissions, manager: runner.manager, queryRunner: runner, user: { sub: userId }, tenant: { id: tenantId },
  });
  const listed = async (req: unknown, filters?: Record<string, unknown>): Promise<Task[]> => (
    await tasks.list({ limit: 100, ...(filters ? { filters: JSON.stringify(filters) } : {}) }, req)
  ).items;
  const ids = (rows: Task[]) => rows.map((row) => row.id).sort();

  /**
   * For one person: the rows shown are `sees`, every column offers exactly the values of those rows
   * and none of `hidden`, and every set case answers the rows of `sees` that carry a ticked value.
   */
  const check = async (who: string, req: unknown, sees: string[], hidden: Record<string, Array<string | null>>) => {
    const rows = await listed(req);
    assert.deepEqual(ids(rows), [...sees].sort(), `${who}: rows shown`);
    for (const field of FIELDS) {
      const offered = (await tasks.listFilterValues({ fields: field }, req))[field] ?? [];
      assert.deepEqual(asSet(offered), asSet(rows.map((row) => row[field])), `${who}: values of ${field}`);
      for (const value of hidden[field] ?? []) {
        assert.ok(!offered.includes(value), `${who}: ${field} offers ${value}, on a row not shown`);
      }
      const shown = [...new Set(rows.map((row) => row[field] as string | null))].filter((value) => value != null) as string[];
      const sets: Array<Array<string | null>> = [[], shown.slice(0, 1), [...shown.slice(0, 1), ...(hidden[field] ?? []).slice(0, 1)], shown.slice(0, 2)];
      for (const values of sets) {
        const expected = rows.filter((row) => values.includes((row[field] ?? null) as string | null));
        assert.deepEqual(ids(await listed(req, { [field]: { filterType: 'set', values } })), ids(expected),
          `${who}: ${field} with ${JSON.stringify(values)}`);
      }
    }
  };

  try {
    // Participation: Bea leads project Mine and reads its tasks; project Theirs is not hers.
    const tenantId = randomUUID();
    const slug = `task-set-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const roleId = await insertId(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor')`, [tenantId]);
    const user = (first: string, last: string) => insertId(runner,
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, $4, $5, 'enabled')`,
      [tenantId, `${first.toLowerCase()}-${tenantId.slice(0, 8)}@example.test`, first, last, roleId]);
    const bea = await user('Bea', 'Contributor');
    const ivan = await user('Ivan', 'Itowner');
    const zed = await user('Zed', 'Other');
    const mine = await insertId(runner,
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, business_lead_id) VALUES ($1, 1, 'Mine', $2)`, [tenantId, bea]);
    const theirs = await insertId(runner,
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, business_lead_id) VALUES ($1, 2, 'Theirs', $2)`, [tenantId, zed]);
    const phase = (project: string, name: string) => insertId(runner,
      `INSERT INTO portfolio_project_phases (tenant_id, project_id, name) VALUES ($1, $2, $3)`, [tenantId, project, name]);
    const design = await phase(mine, 'Design');
    const build = await phase(mine, 'Build');
    const run_ = await phase(theirs, 'Run');
    const t1 = await insertTask(tenantId, 'project', mine, { priority: 'high', assignee: ivan, creator: bea, phase: design }, [bea]);
    const t2 = await insertTask(tenantId, 'project', mine, { priority: 'low', assignee: bea, creator: ivan, phase: build }, [bea]);
    const t3 = await insertTask(tenantId, 'project', mine, { priority: 'normal', assignee: bea, creator: bea, phase: null }, [bea]);
    const t4 = await insertTask(tenantId, 'project', theirs, { priority: 'blocker', assignee: zed, creator: zed, phase: run_ }, []);

    const admin = reqOf(tenantId, bea, true, { tasks: 'admin', portfolio_projects: 'admin' });
    const contributor = reqOf(tenantId, bea, false, { tasks: 'member', portfolio_projects: 'contributor' });
    await check('administrator', admin, [t1, t2, t3, t4], {});
    await check('contributor', contributor, [t1, t2, t3], {
      phase_name: ['Run'], priority_level: ['blocker'], assignee_name: ['Zed Other'], creator_name: ['Zed Other'],
    });
    console.log('  task set filters under the participation scope: OK');

    // Limited data access: a task on a line the person reads, one on a line they do not.
    if (!(await roleExists(clientOf(runner)))) {
      if (process.env.CI) assert.fail(`CI installs ${LIMITED_ROLE} before the migrations (infra/scripts/data-access-role.sql)`);
      console.log(`  task set filters under a limited access: ${LIMITED_ROLE} not installed, skipped`);
      return;
    }
    const s = await seed(clientOf(runner));
    const marta = s.persons.marta;
    await runner.query('SAVEPOINT reads');
    await applyDataAccess(runner, marta);
    const readable = new Set<string>((await runner.query(`SELECT id FROM spend_items WHERE id = ANY($1)`, [Object.values(s.lines)]))
      .map((row: { id: string }) => row.id));
    await runner.query('ROLLBACK TO SAVEPOINT reads');
    const shownLine = Object.values(s.lines).find((id) => readable.has(id));
    const hiddenLine = Object.values(s.lines).find((id) => !readable.has(id));
    assert.ok(shownLine && hiddenLine, 'the seed gives the person a line read and a line not read');
    const l1 = await insertTask(s.tenantId, 'spend_item', shownLine, { priority: 'high', assignee: s.persons.ulla, creator: marta, phase: null }, []);
    const l2 = await insertTask(s.tenantId, 'spend_item', shownLine, { priority: 'low', assignee: marta, creator: s.persons.ulla, phase: null }, []);
    const l3 = await insertTask(s.tenantId, 'spend_item', hiddenLine, { priority: 'blocker', assignee: s.persons.nina, creator: s.persons.nina, phase: null }, []);
    const hiddenName = (await runner.query(`SELECT email FROM users WHERE id = $1`, [s.persons.nina]))[0].email;
    await runner.query('SAVEPOINT limited');
    try {
      await applyDataAccess(runner, marta);
      await check('limited', reqOf(s.tenantId, marta, false, { tasks: 'member', budget: 'reader' }), [l1, l2], {
        priority_level: ['blocker'], assignee_name: [hiddenName], creator_name: [hiddenName],
      });
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT limited');
    }
    assert.ok(l3);
    console.log('  task set filters under a limited access: OK');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
