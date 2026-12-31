// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { writeAuditLog } from '../../audit/audit.service';
import {
  assert,
  inRolledBackTransaction,
  runSpecs,
  seedTenant,
  setTenant,
} from '../../spend/__tests__/round-inputs.fixtures';
import { PortfolioProject } from '../portfolio-project.entity';
import { PortfolioRequest } from '../portfolio-request.entity';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import { PortfolioWeeklyReportService } from '../services/portfolio-weekly-report.service';

// The Period review and the effort allocations of a project, audited under a table of their own:
// the project is in Modified with its allocation mode, through the real writers and the real
// report. The Costs tab gesture is in `funded-effort-race.integration.spec.ts`.

const DAY = '2026-03-11';
const review = new PortfolioWeeklyReportService();

type Seed = { tenantId: string; ada: string; bob: string; project: string };
type EffortType = 'it' | 'business';

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = await seedTenant(runner, 'review-effort');
  const insert = async (sql: string, params: unknown[]) =>
    String((await runner.query(`${sql} RETURNING id`, [tenantId, ...params]))[0].id);
  const role = await insert(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Member')`, []);
  const user = (name: string) =>
    insert(`INSERT INTO users (tenant_id, email, role_id, first_name, last_name) VALUES ($1, $2, $3, $4, 'Spec')`, [
      `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@example.test`, role, name,
    ]);
  const ada = await user('Ada');
  const bob = await user('Bob');
  const project = await insert(
    `INSERT INTO portfolio_projects (tenant_id, name, item_number, status, it_lead_id, business_lead_id)
     VALUES ($1, 'Cellar', 1, 'in_progress', $2, $2)`, [ada],
  );
  await runner.query(
    `INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'it_team'), ($1, $2, $3, 'business_team')`, [tenantId, project, bob],
  );
  return { tenantId, ada, bob, project };
}

/** Runs a write, then dates the audit rows it wrote: one transaction gives them all the same time. */
async function at(runner: QueryRunner, s: Seed, moment: string, write: () => Promise<unknown>) {
  const ids = async (): Promise<string[]> =>
    (await runner.query('SELECT id FROM audit_log WHERE tenant_id = $1', [s.tenantId])).map((row: { id: string }) => row.id);
  const known = await ids();
  await write();
  const written = (await ids()).filter((id) => !known.includes(id));
  assert.equal(written.length, 1, 'the write leaves one history row');
  await runner.query('UPDATE audit_log SET created_at = $3 WHERE tenant_id = $1 AND id = ANY($2)', [s.tenantId, written, moment]);
}

function writers(runner: QueryRunner, s: Seed) {
  const crud = new PortfolioProjectsCrudService(
    runner.manager.getRepository(PortfolioProject),
    runner.manager.getRepository(PortfolioRequest),
    { log: (entry: any) => writeAuditLog(runner.manager, entry) } as any,
    undefined as any, undefined as any, undefined as any, undefined as any, undefined as any,
  );
  const opts = { manager: runner.manager, userId: s.ada };
  return {
    manual: (type: EffortType, adaShare = 100) =>
      crud.setEffortAllocations(s.project, type, [
        { user_id: s.ada, allocation_pct: adaShare },
        { user_id: s.bob, allocation_pct: 100 - adaShare },
      ], opts),
    auto: (type: EffortType) => crud.resetEffortAllocations(s.project, type, opts),
    project: (action: 'create' | 'update', before: unknown, after: unknown) =>
      writeAuditLog(runner.manager, { table: 'portfolio_projects', recordId: s.project, action, before, after, userId: s.ada }),
  };
}

const query = (tenantId: string) => ({
  tenantId, timeZone: 'UTC', startDate: DAY, endDate: DAY, entities: ['project' as const],
});

async function lists(runner: QueryRunner, tenantId: string, extra: Record<string, unknown> = {}) {
  const { projects } = await review.list({ ...query(tenantId), ...extra }, { manager: runner.manager });
  const names = (rows: Array<{ name: string }>) => rows.map((row) => row.name);
  return {
    created: names(projects.created),
    closed: names(projects.closed),
    modified: projects.modified.map((row) => ({
      name: row.name,
      statusChain: row.changes?.statusChain,
      fields: row.changes?.fields.map((field) => [field.key, field.before, field.after]),
    })),
    validations: projects.roadmapValidations,
  };
}

const NOTHING = { created: [], closed: [], modified: [], validations: undefined };
const modified = (...fields: string[][]) => ({
  ...NOTHING, modified: [{ name: 'Cellar', statusChain: [], fields }],
});

const scenario = (run: (runner: QueryRunner, s: Seed, write: ReturnType<typeof writers>) => Promise<void>) => () =>
  inRolledBackTransaction(async (runner) => {
    const s = await seed(runner);
    await run(runner, s, writers(runner, s));
  });

void runSpecs('portfolio-weekly-report-effort-allocations.integration.spec', [
  ...(['it', 'business'] as const).map((type): [string, () => Promise<void>] => [
    `${type}: Automatic to Manual, and back the next day`,
    scenario(async (runner, s, write) => {
      const key = `${type}_effort_allocation_mode`;
      await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual(type));
      assert.deepEqual(await lists(runner, s.tenantId), modified([key, 'auto', 'manual']));
      await at(runner, s, '2026-03-12T09:00:00Z', () => write.auto(type));
      assert.deepEqual(await lists(runner, s.tenantId, { startDate: '2026-03-12', endDate: '2026-03-12' }),
        modified([key, 'manual', 'auto']));
    }),
  ]),
  ['Automatic, Manual, Automatic in the period: listed without a field', scenario(async (runner, s, write) => {
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual('it'));
    await at(runner, s, `${DAY}T10:00:00Z`, () => write.auto('it'));
    assert.deepEqual(await lists(runner, s.tenantId), modified());
  })],
  ['only the shares moved: listed without a field', scenario(async (runner, s, write) => {
    await at(runner, s, '2026-03-10T09:00:00Z', () => write.manual('it'));
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual('it', 60));
    assert.deepEqual(await lists(runner, s.tenantId), modified());
  })],
  ['a change outside the period or in another tenant is not listed', scenario(async (runner, s, write) => {
    await at(runner, s, '2026-03-10T23:59:59Z', () => write.manual('it'));
    await at(runner, s, '2026-03-12T00:00:00Z', () => write.auto('it'));
    assert.deepEqual(await lists(runner, s.tenantId), NOTHING);
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual('business'));
    assert.equal((await lists(runner, s.tenantId)).modified.length, 1);
    const other = await seedTenant(runner, 'review-other');
    assert.deepEqual(await lists(runner, other), NOTHING);
    await setTenant(runner, s.tenantId);
    assert.deepEqual(await lists(runner, other), NOTHING, 'the tenant of the query alone keeps it out');
  })],
  ['a project closed in the period stays in Closed', scenario(async (runner, s, write) => {
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.project('update', { status: 'in_progress' }, { status: 'done' }));
    await at(runner, s, `${DAY}T10:00:00Z`, () => write.manual('it'));
    assert.deepEqual(await lists(runner, s.tenantId), { ...NOTHING, closed: ['Cellar'] });
    assert.deepEqual(await lists(runner, s.tenantId, { statuses: ['done'] }), { ...NOTHING, closed: ['Cellar'] });
  })],
  ['a project created in the period stays in Created', scenario(async (runner, s, write) => {
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.project('create', null, { name: 'Cellar', status: 'in_progress' }));
    await at(runner, s, `${DAY}T10:00:00Z`, () => write.manual('it'));
    assert.deepEqual(await lists(runner, s.tenantId), { ...NOTHING, created: ['Cellar'] });
  })],
  ['an allocation change reaches no status', scenario(async (runner, s, write) => {
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual('it'));
    assert.deepEqual(await lists(runner, s.tenantId, { statuses: ['in_progress'] }), NOTHING);
  })],
  ['the exports carry the change in words', scenario(async (runner, s, write) => {
    await at(runner, s, `${DAY}T09:00:00Z`, () => write.manual('it'));
    const opts = { manager: runner.manager, language: 'en' as const };
    const csv = await review.exportCsv(query(s.tenantId), opts);
    const line = csv.content.split(/\r?\n/).find((row) => row.includes('Cellar'));
    assert.match(line ?? '', /IT effort allocation mode: Automatic → Manual/);
  })],
]);
