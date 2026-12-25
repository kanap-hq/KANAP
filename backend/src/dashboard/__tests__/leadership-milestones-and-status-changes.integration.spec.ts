import 'dotenv/config';
// @database-spec: the database comes through round-inputs.fixtures (data-source).
import { randomUUID } from 'crypto';
import { DashboardDataService } from '../dashboard-data.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The dashboard's "projects I lead" tile names the next milestone: the first `pending` one by
// date, a pending date already past included. Milestones only carry `pending`, `achieved` and
// `missed`, so an `achieved` milestone dated earlier must not be named.
// The "project status changes" tile lists every activity carrying a status change, whatever
// its type: `change`, `decision` or `comment`.

const service = new DashboardDataService();

async function seedUser(runner: any, tenantId: string) {
  const roleId = (await runner.query(
    `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Spec role') RETURNING id`,
    [tenantId],
  ))[0].id as string;
  return (await runner.query(
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id) VALUES ($1, $2, 'Spec', 'User', $3) RETURNING id`,
    [tenantId, `spec-${randomUUID()}@example.test`, roleId],
  ))[0].id as string;
}

async function testNextMilestoneIsFirstPending(runner: any) {
  const tenantId = await seedTenant(runner, 'leadership-milestones');
  const userId = await seedUser(runner, tenantId);
  const projectId = (await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, business_lead_id) VALUES ($1, 1, 'Led project', $2) RETURNING id`,
    [tenantId, userId],
  ))[0].id as string;
  const milestone = async (name: string, targetDate: string, status: string) => {
    await runner.query(
      `INSERT INTO portfolio_project_milestones (tenant_id, project_id, name, target_date, status) VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, projectId, name, targetDate, status],
    );
  };
  await milestone('Achieved earlier', '2026-01-01', 'achieved');
  await milestone('Missed earlier', '2026-02-01', 'missed');
  await milestone('Pending in the past', '2026-03-01', 'pending');
  await milestone('Pending later', '2026-04-01', 'pending');

  const rows = await service.getMyLeadershipProjects(userId, 5, { manager: runner.manager });
  assert.equal(rows.length, 1, 'one led project');
  assert.equal(rows[0].next_milestone?.name, 'Pending in the past', 'the next milestone is the first pending one, past date included');
  console.log('  next milestone: the first pending one by date, past date included: OK');
}

async function testStatusChangesOfEveryType(runner: any) {
  const tenantId = await seedTenant(runner, 'status-changes');
  const projectId = (await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 1, 'Changed project') RETURNING id`,
    [tenantId],
  ))[0].id as string;
  for (const type of ['change', 'decision', 'comment']) {
    await runner.query(
      `INSERT INTO portfolio_activities (tenant_id, project_id, type, changed_fields)
       VALUES ($1, $2, $3, '{"status":["planned","in_progress"]}'::jsonb)`,
      [tenantId, projectId, type],
    );
  }
  const rows = await service.getProjectStatusChanges(5, 10, { manager: runner.manager });
  assert.equal(rows.length, 3, 'every activity carrying a status change, whatever its type');
  assert.deepEqual(
    rows.map((row) => [row.previousStatus, row.nextStatus]).sort(),
    [['planned', 'in_progress'], ['planned', 'in_progress'], ['planned', 'in_progress']],
    'each row carries the status it went from to',
  );
  console.log('  project status changes: change, decision and comment all listed: OK');
}

void runSpecs('dashboard-leadership', [
  ['names the first pending milestone', () => inRolledBackTransaction(testNextMilestoneIsFirstPending)],
  ['lists status changes of every activity type', () => inRolledBackTransaction(testStatusChangesOfEveryType)],
]);
