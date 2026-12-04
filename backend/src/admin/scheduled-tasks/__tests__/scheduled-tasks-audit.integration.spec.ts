import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import dataSource from '../../../data-source';
import { ScheduledTask } from '../scheduled-task.entity';
import { ScheduledTaskRun } from '../scheduled-task-run.entity';
import { ScheduledTasksController } from '../scheduled-tasks.controller';
import { ScheduledTasksService } from '../scheduled-tasks.service';

// A change of a task through `PATCH /admin/scheduled-tasks/:name` writes one audit entry in the
// request's transaction: table `scheduled_tasks`, action `update`, the task as the record, the
// task's name and the fields that changed, and the person who changed them. A save that changes
// nothing, and a refused schedule, write none. The request's transaction is rolled back; the task row is deleted.

function controller() {
  const registry = { deleteCronJob: () => undefined, addCronJob: () => undefined };
  const service = new ScheduledTasksService(
    dataSource.getRepository(ScheduledTask),
    dataSource.getRepository(ScheduledTaskRun),
    dataSource,
    registry as any,
  );
  (service as any).logger = { log: () => undefined, error: () => undefined, warn: () => undefined, debug: () => undefined };
  return new ScheduledTasksController(service);
}

async function seed(runner: QueryRunner) {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Scheduled tasks audit', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `scheduled-tasks-audit-${tenantId.slice(0, 8)}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Administrator', 'spec', false, false) RETURNING id`,
    [tenantId],
  );
  const userId = randomUUID();
  await runner.query(
    `INSERT INTO users (id, tenant_id, email, role_id, status, locale) VALUES ($1, $2, $3, $4, 'enabled', 'en')`,
    [userId, tenantId, `operator-${userId.slice(0, 8)}@kadratis.test`, role.id],
  );
  return { tenantId, userId };
}

/** The task row, committed (an installation table, outside the rolled-back transaction); deleted afterwards. */
async function seedTask() {
  const name = `spec-audit-${randomUUID().slice(0, 8)}`;
  const [task] = await dataSource.query(
    `INSERT INTO scheduled_tasks (name, description, cron_expression, enabled) VALUES ($1, 'spec', '0 3 * * *', true) RETURNING id`,
    [name],
  );
  return { name, taskId: task.id as string };
}

async function entries(runner: QueryRunner, tenantId: string, taskId: string) {
  return runner.query(
    `SELECT table_name, record_id, action, before_json, after_json, user_id
       FROM audit_log WHERE tenant_id = $1 AND table_name = 'scheduled_tasks' AND record_id = $2
      ORDER BY created_at, id`,
    [tenantId, taskId],
  );
}

async function main() {
  await dataSource.initialize();
  const task = await seedTask();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const seeded = { ...(await seed(runner)), ...task };
    const ctx = { manager: runner.manager, userId: seeded.userId, tenantId: seeded.tenantId } as any;
    const routes = controller();

    await routes.update(seeded.name, { cron_expression: '0 4 * * *' }, ctx);
    let rows = await entries(runner, seeded.tenantId, seeded.taskId);
    assert.equal(rows.length, 1, 'a schedule change writes one entry');
    assert.equal(rows[0].action, 'update');
    assert.equal(String(rows[0].record_id).toLowerCase(), seeded.taskId.toLowerCase(), 'the task is the record');
    assert.equal(rows[0].user_id, seeded.userId, 'the person who changed it');
    assert.deepEqual(rows[0].before_json, { name: seeded.name, cron_expression: '0 3 * * *' }, 'before: the name and the changed field only');
    assert.deepEqual(rows[0].after_json, { name: seeded.name, cron_expression: '0 4 * * *' }, 'after: the name and the changed field only');

    await routes.update(seeded.name, { enabled: false }, ctx);
    rows = await entries(runner, seeded.tenantId, seeded.taskId);
    assert.equal(rows.length, 2, 'a switch change writes one entry');
    assert.deepEqual(rows[1].before_json, { name: seeded.name, enabled: true });
    assert.deepEqual(rows[1].after_json, { name: seeded.name, enabled: false });
    assert.equal(rows[1].user_id, seeded.userId);

    await routes.update(seeded.name, { cron_expression: '0 4 * * *', enabled: false }, ctx);
    rows = await entries(runner, seeded.tenantId, seeded.taskId);
    assert.equal(rows.length, 2, 'a save that changes nothing writes no entry');

    await assert.rejects(routes.update(seeded.name, { cron_expression: 'not a schedule' }, ctx), BadRequestException);
    rows = await entries(runner, seeded.tenantId, seeded.taskId);
    assert.equal(rows.length, 2, 'a refused schedule writes no entry');
    const [stored] = await runner.query(`SELECT cron_expression, enabled FROM scheduled_tasks WHERE id = $1`, [seeded.taskId]);
    assert.deepEqual(stored, { cron_expression: '0 4 * * *', enabled: false }, 'the saved values, in the request\'s transaction');

    console.log('scheduled-tasks-audit.integration.spec: ok');
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
    await dataSource.query(`DELETE FROM scheduled_tasks WHERE id = $1`, [task.taskId]);
    await dataSource.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
