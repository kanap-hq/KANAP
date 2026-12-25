import 'dotenv/config';
// @database-spec: the database comes through round-inputs.fixtures (data-source).
import { randomUUID } from 'crypto';
import { getDefaultEmailBranding } from '../../email/email-branding';
import { ScheduledNotificationsService } from '../scheduled-notifications.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// A task closed long ago and only retitled this week must not come back in the weekly review:
// the task is still `done` and its last passage to `done` is what falls in the week, read in
// `audit_log` (a creation already `done` counts, a later reopening does not). The same rule
// reads the tasks closed on the person's projects.

const service = new ScheduledNotificationsService(
  undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any,
);

async function seedUser(runner: any, tenantId: string) {
  const roleId = (await runner.query(
    `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`,
    [tenantId, `Spec role ${randomUUID()}`],
  ))[0].id as string;
  return (await runner.query(
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id) VALUES ($1, $2, 'Spec', 'User', $3) RETURNING id`,
    [tenantId, `spec-${randomUUID()}@example.test`, roleId],
  ))[0].id as string;
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
const hoursAhead = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

async function audit(runner: any, tenantId: string, recordId: string, action: string, before: any, after: any, at: string) {
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, created_at)
     VALUES ($1, 'tasks', $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [tenantId, recordId, action, JSON.stringify(before), JSON.stringify(after), at],
  );
}

async function task(runner: any, tenantId: string, userId: string, itemNumber: number, title: string, updatedAt: string) {
  return (await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, status, assignee_user_id, updated_at)
     VALUES ($1, $2, $3, 'done', $4, $5) RETURNING id`,
    [tenantId, itemNumber, title, userId, updatedAt],
  ))[0].id as string;
}

async function testMyClosedTasks(runner: any) {
  const tenantId = await seedTenant(runner, 'weekly-review-closed');
  const userId = await seedUser(runner, tenantId);
  const weekStart = hoursAgo(7 * 24);
  const weekEnd = hoursAgo(0);
  const now = hoursAgo(0);

  const oldDone = await task(runner, tenantId, userId, 1, 'Closed long ago', now);
  await audit(runner, tenantId, oldDone, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(60 * 24));

  const closedThisWeek = await task(runner, tenantId, userId, 2, 'Closed this week', now);
  await audit(runner, tenantId, closedThisWeek, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(48));

  const createdDone = await task(runner, tenantId, userId, 3, 'Created already done', now);
  await audit(runner, tenantId, createdDone, 'create', null, { status: 'done' }, hoursAgo(24));

  const retitled = await task(runner, tenantId, userId, 4, 'Retitled this week', now);
  await audit(runner, tenantId, retitled, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(72));
  await audit(runner, tenantId, retitled, 'update', { status: 'done', title: 'Old title' }, { status: 'done', title: 'Retitled this week' }, hoursAgo(12));

  const redoneAfterWeek = await task(runner, tenantId, userId, 5, 'Redone after the week', now);
  await audit(runner, tenantId, redoneAfterWeek, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(72));
  await audit(runner, tenantId, redoneAfterWeek, 'update', { status: 'done' }, { status: 'in_progress' }, hoursAgo(48));
  await audit(runner, tenantId, redoneAfterWeek, 'update', { status: 'in_progress' }, { status: 'done' }, hoursAhead(1));

  const { tasksClosed } = await service.weeklyReviewTasks(runner.manager, tenantId, userId, weekStart, weekEnd);
  assert.deepEqual(
    tasksClosed.map((row) => row.id).sort(),
    [closedThisWeek, createdDone, retitled].sort(),
    'closed this week by its last passage to done: a retitle does not bring a task back, a passage after the week does not count',
  );
  console.log('  my closed tasks: last passage to done in the week, creation included: OK');
}

async function testClosedOnMyProjects(runner: any) {
  const tenantId = await seedTenant(runner, 'weekly-review-projects');
  const userId = await seedUser(runner, tenantId);
  const projectId = (await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, business_lead_id) VALUES ($1, 1, 'My project', $2) RETURNING id`,
    [tenantId, userId],
  ))[0].id as string;
  const otherId = await seedUser(runner, tenantId);
  const closedThisWeek = (await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, status, assignee_user_id, creator_id, related_object_type, related_object_id, updated_at)
     VALUES ($1, 1, 'Closed on my project', 'done', $2, $2, 'project', $3, $4) RETURNING id`,
    [tenantId, otherId, projectId, hoursAgo(25)],
  ))[0].id as string;
  await audit(runner, tenantId, closedThisWeek, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(72));
  const oldDone = (await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, status, assignee_user_id, creator_id, related_object_type, related_object_id, updated_at)
     VALUES ($1, 2, 'Old on my project', 'done', $2, $2, 'project', $3, $4) RETURNING id`,
    [tenantId, otherId, projectId, hoursAgo(25)],
  ))[0].id as string;
  await audit(runner, tenantId, oldDone, 'update', { status: 'open' }, { status: 'done' }, hoursAgo(60 * 24));

  const sent: Array<{ html: string }> = [];
  const serviceWithEmail = new ScheduledNotificationsService(
    undefined as any,
    { send: async (message: { html: string }) => { sent.push(message); } } as any,
    undefined as any, undefined as any, undefined as any, undefined as any,
  );
  (serviceWithEmail as any).getTenantAppUrl = async () => 'https://acme.example.com';
  (serviceWithEmail as any).resolveBranding = async () => getDefaultEmailBranding();
  const result = await (serviceWithEmail as any).sendWeeklyReviewForUser({
    user_id: userId,
    tenant_id: tenantId,
    email: 'ada@example.com',
    first_name: 'Ada',
    last_name: 'Lovelace',
    timezone: 'UTC',
    locale: 'en',
  }, runner.manager);
  assert.equal(result, 'sent');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].html.includes('Closed on my project'), 'the task closed this week on the project is listed');
  assert.ok(!sent[0].html.includes('Old on my project'), 'the task closed long ago is not brought back by its recent edit');
  console.log('  closed on my projects: last passage to done in the week: OK');
}

void runSpecs('weekly-review-closed', [
  ['my closed tasks follow the last passage to done', () => inRolledBackTransaction(testMyClosedTasks)],
  ['tasks closed on my projects follow the last passage to done', () => inRolledBackTransaction(testClosedOnMyProjects)],
]);
