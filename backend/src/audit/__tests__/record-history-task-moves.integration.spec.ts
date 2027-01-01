// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { incidentViewerFromContext, auditLogIncidentVisibilitySql, type IncidentViewer } from '../../incidents/incident-visibility';
import { countChangesSinceCreation } from '../../common/creation/creation-changes';
import { RecordHistoryService, type RecordHistoryChange, type RecordHistoryContext } from '../record-history.service';
import { audit, seedHistoryData, seedPerson, type HistorySeed, type Level, type Person } from './record-history.fixtures';

// A task moved from one record to another reads on both sides (its row names the new record as its
// parent, and the one it left only in `before_json`):
// - on the record left, removed with the record it went to; on the other, added with the one it left;
// - the same on every record that holds tasks (project, contract, budget line, incident), and a task
//   simply attached or detached reads without another record;
// - the other record is named with the reader's rights only: module, data access, neighbouring
//   workspace;
// - a task gone to an incident the reader may not see, or come from one, has no line at all, on no
//   page, in no count, and does not date the other record;
// - the page of a record on a journal of many rows reads these moves through the existing indexes;
// - the record left is dated by the move, as the one reached.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const ALL: Record<string, Level> = {
  tasks: 'reader', budget: 'reader', contracts: 'reader', incidents: 'reader', portfolio_projects: 'reader', companies: 'reader',
};
const without = (...modules: string[]) => Object.fromEntries(Object.entries(ALL).filter(([module]) => !modules.includes(module)));

type Row = Record<string, unknown>;
type Related = { type: string; id: string } | null;
type Seeded = { data: HistorySeed; projectB: string; secret: string; reader: Person; reporter: Person; limited: Person };

type Reading = { person: Person; tenantId: string; permissions?: Record<string, Level>; limited?: boolean };

/** One read of a person, in its own transaction, under their data access. */
async function reading<T>({ person, tenantId, permissions = ALL, limited = false }: Reading, read: (ctx: RecordHistoryContext, manager: EntityManager) => Promise<T>): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (limited) {
      const rows: Array<{ mode: string }> = await runner.query(`SELECT data_access_apply($1) AS mode`, [person.id]);
      assert.equal(rows[0]?.mode, 'limited', 'the transaction takes the limited role');
    }
    const ctx: RecordHistoryContext = { tenantId, userId: person.id, isAdmin: false, permissions, manager: runner.manager };
    return await read(ctx, runner.manager);
  } finally {
    await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

async function history(person: Person, tenantId: string, table: string, id: string, permissions = ALL, limited = false): Promise<RecordHistoryChange[]> {
  const page = await reading({ person, tenantId, permissions, limited }, (ctx) => new RecordHistoryService().list(ctx, table, id, { limit: '100' }));
  return page.items.flatMap((item) => item.changes);
}

/** The sentences on one task: `+T-50 <PRJ-7`, `-T-50 >a contract`. */
function said(changes: RecordHistoryChange[], reference: string): string[] {
  const name = (value: any) => (value.hidden ? `${value.deleted ? 'a deleted' : 'a'} ${value.kind}` : value.reference ?? value.label);
  return changes
    .filter((change) => change.field === 'task' && ((change.after ?? change.before) as any)?.reference === reference)
    .map((change) => `${change.event === 'added' ? '+' : '-'}${reference}${change.movedFrom ? ` <${name(change.movedFrom)}` : ''}${change.movedTo ? ` >${name(change.movedTo)}` : ''}`);
}

/** A task that goes through these records in turn, each step written as the task writer does (whole row, before and after). */
async function taskThrough(runner: QueryRunner, tenantId: string, userId: string, itemNumber: number, steps: Related[]): Promise<string> {
  const last = steps[steps.length - 1];
  const [{ id, row }]: Array<{ id: string; row: Row }> = await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, to_jsonb(tasks) AS row`,
    [tenantId, itemNumber, `Task ${itemNumber}`, last?.type ?? null, last?.id ?? null],
  );
  const at = (related: Related): Row => ({ ...row, related_object_type: related?.type ?? null, related_object_id: related?.id ?? null });
  await audit(runner, { table: 'tasks', recordId: id, action: 'create', after: at(steps[0]), userId });
  for (let i = 1; i < steps.length; i += 1) {
    await audit(runner, { table: 'tasks', recordId: id, action: 'update', before: at(steps[i - 1]), after: at(steps[i]), userId });
  }
  return id;
}

async function seedMoves(runner: QueryRunner, tenantId: string, foreign: { project: string }): Promise<Seeded> {
  const data = await seedHistoryData(runner, tenantId);
  const reader = await seedPerson(runner, tenantId, { first: 'Alba', last: 'All' }, ALL);
  const reporter = await seedPerson(runner, tenantId, { first: 'Remi', last: 'Reporter' }, ALL);
  const limited = await seedPerson(
    runner, tenantId, { first: 'Lila', last: 'Limited' }, { tasks: 'reader', budget: 'reader' }, { mode: 'limited', nodeCompanyId: data.companyA },
  );
  const [{ id: projectB }] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 8, 'Project Beta') RETURNING id`, [tenantId],
  );
  const [{ id: secret }] = await runner.query(
    `INSERT INTO incidents (tenant_id, item_number, title, severity, confidential, reporter_user_id)
     VALUES ($1, 41, 'Breach', 'critical', true, $2) RETURNING id`, [tenantId, reporter.id],
  );
  const a: Related = { type: 'project', id: data.project };
  const b: Related = { type: 'project', id: projectB };
  const contract: Related = { type: 'contract', id: data.contractA };
  const line: Related = { type: 'spend_item', id: data.opexLine };
  const incident: Related = { type: 'incident', id: data.incident };
  const through = (n: number, steps: Related[]) => taskThrough(runner, tenantId, reader.id, n, steps);
  await through(50, [a, b]);
  await through(51, [a, contract, line, incident, a]);
  await through(52, [null, a, null]);
  await through(53, [{ type: 'capex_item', id: data.capexLine }, { type: 'spend_item', id: data.capexLine }]);
  await through(54, [line, { type: 'spend_item', id: data.hiddenLine }]);
  await through(55, [a, { type: 'incident', id: secret }]);
  await through(56, [a, { type: 'project', id: foreign.project }]);
  await through(57, [a, { type: 'project', id: randomUUID() }]);
  await through(59, [{ type: 'incident', id: secret }, a]);
  await through(60, [a, { type: 'incident', id: secret }, b]);
  await through(61, [line, { type: 'incident', id: secret }]);
  // An older row without its state before, and an update that keeps the record.
  const kept = await through(58, [a]);
  const row = { related_object_type: 'project', related_object_id: data.project };
  await audit(runner, { table: 'tasks', recordId: kept, action: 'update', before: null, after: { ...row, title: 'x' }, userId: reader.id });
  await audit(runner, { table: 'tasks', recordId: kept, action: 'update', before: { ...row, title: 'x' }, after: { ...row, title: 'y' }, userId: reader.id });
  return { data, projectB, secret, reader, reporter, limited };
}

async function testBothSides({ data, projectB, reader }: Seeded) {
  const of = (table: string, id: string) => history(reader, data.tenantId, table, id);
  const a = await of('portfolio_projects', data.project);
  assert.deepEqual(said(a, 'T-50'), ['-T-50 >PRJ-8', '+T-50'], 'the project left says where the task went');
  assert.deepEqual(said(await of('portfolio_projects', projectB), 'T-50'), ['+T-50 <PRJ-7'], 'the project reached says where it came from');
  assert.equal((a.find((change) => change.movedTo && (change.movedTo as any).reference === 'PRJ-8')?.movedTo as any)?.label, 'Project Beta');

  // Every record that holds tasks, each move on its two pages, and back to the first one.
  const contract = await of('contracts', data.contractA);
  const contractRef = said(await of('spend_items', data.opexLine), 'T-51')[1]?.split('<')[1];
  assert.ok(contractRef && !contractRef.startsWith('a '), 'the contract is named on the line');
  assert.deepEqual(said(a, 'T-51'), ['+T-51 <INC-4', `-T-51 >${contractRef}`, '+T-51']);
  assert.deepEqual(said(contract, 'T-51'), ['-T-51 >BL-1', '+T-51 <PRJ-7']);
  assert.deepEqual(said(await of('spend_items', data.opexLine), 'T-51'), ['-T-51 >INC-4', `+T-51 <${contractRef}`]);
  assert.deepEqual(said(await of('incidents', data.incident), 'T-51'), ['-T-51 >PRJ-7', '+T-51 <BL-1']);

  assert.deepEqual(said(a, 'T-52'), ['-T-52', '+T-52'], 'attached, then detached: no other record');
  assert.deepEqual(said(await of('spend_items', data.capexLine), 'T-53'), ['+T-53'], 'the two names of a budget line are one record');
  assert.deepEqual(said(a, 'T-57'), ['-T-57 >a deleted project', '+T-57'], 'a record deleted since');
  assert.deepEqual(said(a, 'T-58'), ['+T-58'], 'an update that keeps the record, or whose state before is unknown, moves nothing');
  console.log('  both sides of a move, on each record that holds tasks: OK');
}

async function testTaskHistory({ data, reader }: Seeded) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  let task: string;
  try {
    await runner.startTransaction();
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [data.tenantId]);
    [{ id: task }] = await runner.query(`SELECT id FROM tasks WHERE tenant_id = $1 AND item_number = 50`, [data.tenantId]);
  } finally {
    await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
  const moved = (await history(reader, data.tenantId, 'tasks', task)).filter((change) => change.field === 'related_object');
  assert.deepEqual(moved.map((change) => [(change.before as any)?.reference, (change.after as any)?.reference]), [['PRJ-7', 'PRJ-8'], [undefined, 'PRJ-7']],
    'the task itself still reads as moved from one record to the other');
  console.log('  the history of the task is unchanged: OK');
}

async function testRights({ data, projectB, reader, limited }: Seeded, foreign: { data: HistorySeed; reader: Person }) {
  const silent = (changes: RecordHistoryChange[], names: string[]) => {
    const text = JSON.stringify(changes);
    for (const name of names) assert.ok(!text.includes(name), `not in the answer: ${name}`);
  };
  // The module of the other record.
  const noContracts = await history(reader, data.tenantId, 'portfolio_projects', data.project, without('contracts'));
  assert.ok(said(noContracts, 'T-51').includes('-T-51 >a contract'), 'without contracts: its kind only');
  silent(noContracts, ['Support Contract', data.contractA]);
  const noProjects = await history(reader, data.tenantId, 'contracts', data.contractA, without('portfolio_projects'));
  assert.ok(said(noProjects, 'T-51').includes('+T-51 <a project'), 'without projects: its kind only, on the side reached too');
  silent(noProjects, ['Project Alpha', data.project]);

  // A line outside the person's data access.
  const line = await history(limited, data.tenantId, 'spend_items', data.opexLine, { tasks: 'reader', budget: 'reader' }, true);
  assert.ok(line.some((change) => change.event === 'removed' && (change.movedTo as any)?.hidden && (change.movedTo as any)?.kind === 'budget_line'), 'limited: a budget line');
  silent(line, ['Beta line', 'BL-3', data.hiddenLine]);
  assert.ok(said(await history(reader, data.tenantId, 'spend_items', data.opexLine), 'T-54').includes('-T-54 >BL-3'), 'with access to all data: the line');

  const outsider = await history(reader, data.tenantId, 'portfolio_projects', data.project);

  // The neighbouring workspace: a payload that names its project names nothing, and its rows stay its own.
  assert.ok(said(outsider, 'T-56').some((text) => /^-T-56 >a (deleted )?project$/.test(text)), 'a project of another workspace is not named');
  silent(outsider, [foreign.data.project]);
  const neighbour = await history(foreign.reader, foreign.data.tenantId, 'portfolio_projects', foreign.data.project);
  silent(neighbour, ['Task 50', 'Task 56', 'T-56', 'Project Beta', data.project, projectB]);
  await assert.rejects(() => history(foreign.reader, foreign.data.tenantId, 'portfolio_projects', data.project), (error: any) => error?.status === 404);
  console.log('  the other record follows the module, the data access, the confidentiality and the workspace: OK');
}

/**
 * A task gone to an incident the person may not see, or come from it: no line on the other record,
 * not even an unnamed one, whatever the page is cut at, in the counts read before "Cancel creation"
 * nor in the audit log. Those who read the incident read every line.
 */
async function testHiddenIncident({ data, projectB, secret, reader, reporter, limited }: Seeded) {
  const { tenantId, project } = data;
  const tasks = (changes: RecordHistoryChange[]) => changes.filter((change) => change.field === 'task');
  const unnamed = (changes: RecordHistoryChange[]) => tasks(changes).filter((change) => (
    [change.before, change.after].some((value: any) => value?.hidden) || [change.movedFrom, change.movedTo].some((value: any) => value?.hidden && value.kind === 'incident')
  ));
  const outsider = await history(reader, tenantId, 'portfolio_projects', project);
  assert.deepEqual(unnamed(outsider), [], 'no unnamed task, no unnamed incident');
  for (const word of ['Breach', 'INC-41', secret, 'T-55', 'T-59']) assert.ok(!JSON.stringify(outsider).includes(word), word);
  assert.deepEqual(said(outsider, 'T-60'), ['+T-60'], 'a task that is now on a record they read keeps its other lines');
  assert.deepEqual(said(await history(reader, tenantId, 'portfolio_projects', projectB), 'T-60'), []);

  const [{ ids: quiet }] = await seed(tenantId, (runner) => runner.query(
    `SELECT array_agg(a.id) AS ids FROM audit_log a JOIN tasks t ON t.id = a.record_id AND t.tenant_id = a.tenant_id WHERE a.tenant_id = $1 AND t.item_number = 61`, [tenantId],
  )) as Array<{ ids: string[] }>;
  assert.equal(quiet.length, 2);
  for (const access of [
    { person: reader }, { person: limited, permissions: { tasks: 'reader', budget: 'reader' } as Record<string, Level>, limited: true },
  ]) {
    const page = await reading({ tenantId, ...access }, (ctx) => new RecordHistoryService().list(ctx, 'spend_items', data.opexLine, { limit: '100' }));
    assert.ok(!page.items.some((entry) => quiet.includes(entry.id)), 'nor on a budget line, whatever the data access');
  }

  // Its reporter, and the administrators of the register, read both sides.
  for (const [person, permissions] of [[reporter, ALL], [reader, { ...ALL, incidents: 'admin' as Level }]] as const) {
    const a = await history(person, tenantId, 'portfolio_projects', project, permissions);
    assert.deepEqual(said(a, 'T-55'), ['-T-55 >INC-41', '+T-55']);
    assert.deepEqual(said(a, 'T-59'), ['+T-59 <INC-41']);
    assert.deepEqual(said(a, 'T-60'), ['-T-60 >INC-41', '+T-60']);
    assert.deepEqual(said(await history(person, tenantId, 'portfolio_projects', projectB, permissions), 'T-60'), ['+T-60 <INC-41']);
  }

  // Cut one entry at a time: each page holds one, and the last page says it is the last.
  const pages = await reading({ person: reader, tenantId }, async (ctx) => {
    const found: number[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: unknown[]; nextCursor: string | null } = await new RecordHistoryService().list(ctx, 'portfolio_projects', projectB, { limit: '1', ...(cursor ? { cursor } : {}) });
      found.push(page.items.length);
      cursor = page.nextCursor;
    } while (cursor);
    return found;
  });
  assert.deepEqual(pages, [1], 'the newest row, hidden, leaves no empty page');

  const counted = (person: Person) => reading({ person, tenantId }, async (ctx, manager) => (
    (await countChangesSinceCreation(manager, tenantId, 'portfolio_projects', project, { viewer: incidentViewerFromContext(ctx) })).children.task
  ));
  assert.equal((await counted(reporter)) - (await counted(reader)), 4, 'the count before a cancel leaves the same four rows out');

  const logged = (viewer: IncidentViewer) => reading({ person: reader, tenantId }, async (_ctx, manager) => {
    const params: unknown[] = [tenantId];
    const visible = auditLogIncidentVisibilitySql('a', viewer, tenantId, params);
    const rows: Array<{ n: number }> = await manager.query(
      `SELECT DISTINCT (coalesce(a.after_json, a.before_json) ->> 'item_number')::int AS n FROM audit_log a
        WHERE a.tenant_id = $1 AND a.table_name = 'tasks'
          AND (a.before_json ->> 'related_object_id' = '${secret}' OR a.after_json ->> 'related_object_id' = '${secret}')${visible} ORDER BY 1`, params,
    );
    return rows.map((row) => row.n);
  });
  assert.deepEqual(await logged({ userId: reader.id, isAdmin: false }), [], 'the audit log leaves out the same rows');
  assert.deepEqual(await logged({ userId: reporter.id, isAdmin: false }), [55, 59, 60, 61]);
  console.log('  a task gone to an incident the reader may not see, or come from it, has no line: OK');
}

/** The record a task leaves is dated by the move, as the record it reaches; not by one a confidential incident is part of. */
async function testDates({ data, projectB, secret, reader }: Seeded) {
  const old = '2020-01-02T03:04:05.000Z';
  const year = (rows: Array<{ id: string; updated_at: Date }>, id: string) => new Date(rows.find((row) => row.id === id)!.updated_at).getFullYear();
  const dates = await seed(data.tenantId, async (runner) => {
    const [{ id, row }]: Array<{ id: string; row: Row }> = await runner.query(
      `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id)
       VALUES ($1, 70, 'Dated', 'project', $2) RETURNING id, to_jsonb(tasks) AS row`, [data.tenantId, projectB],
    );
    await runner.query(`UPDATE portfolio_projects SET updated_at = $2 WHERE tenant_id = $1`, [data.tenantId, old]);
    await audit(runner, { table: 'tasks', recordId: id, action: 'update', before: { ...row, related_object_id: data.project }, after: row, userId: reader.id });
    return runner.query(`SELECT id, updated_at FROM portfolio_projects WHERE tenant_id = $1`, [data.tenantId]) as Promise<Array<{ id: string; updated_at: Date }>>;
  });
  for (const id of [data.project, projectB]) {
    assert.ok(year(dates, id) > 2020, 'both projects are dated by the move');
  }
  // Their date is read by people who may not see the incident: it would tell them of the move.
  for (const [number, before, after] of [[71, 'project', 'incident'], [72, 'incident', 'project']] as const) {
    const quiet = await seed(data.tenantId, async (runner) => {
      const ids = { project: data.project, incident: secret };
      const [{ id, row }]: Array<{ id: string; row: Row }> = await runner.query(
        `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id)
         VALUES ($1, $2, 'Quiet', $3, $4) RETURNING id, to_jsonb(tasks) AS row`, [data.tenantId, number, after, ids[after]],
      );
      for (const table of ['portfolio_projects', 'incidents']) await runner.query(`UPDATE ${table} SET updated_at = $2 WHERE tenant_id = $1`, [data.tenantId, old]);
      await audit(runner, { table: 'tasks', recordId: id, action: 'update', before: { ...row, related_object_type: before, related_object_id: ids[before] }, after: row, userId: reader.id });
      return runner.query(
        `SELECT id, updated_at FROM portfolio_projects WHERE tenant_id = $1 UNION ALL SELECT id, updated_at FROM incidents WHERE tenant_id = $1`, [data.tenantId],
      ) as Promise<Array<{ id: string; updated_at: Date }>>;
    });
    assert.equal(year(quiet, data.project), 2020, `${before} to ${after}: the project keeps its date`);
    assert.ok(year(quiet, secret) > 2020, `${before} to ${after}: the incident is dated`);
  }
  console.log('  the record left and the record reached are dated: OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('record-history-task-moves');
  const foreignTenantId = await createRaceTenant('record-history-task-moves-foreign');
  try {
    const foreign = await seed(foreignTenantId, async (runner) => ({
      data: await seedHistoryData(runner, foreignTenantId),
      reader: await seedPerson(runner, foreignTenantId, { first: 'Nora', last: 'Next' }, ALL),
    }));
    const seeded = await seed(tenantId, (runner) => seedMoves(runner, tenantId, { project: foreign.data.project }));
    console.log('record history of moved tasks');
    await testBothSides(seeded);
    await testTaskHistory(seeded);
    await testRights(seeded, foreign);
    await testHiddenIncident(seeded);
    await testDates(seeded);
    console.log('record-history-task-moves.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dropRaceTenant(foreignTenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
