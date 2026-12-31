// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { DEFAULT_HOSTING_TYPES } from '../../it-ops-settings/it-ops-settings.service';
import { writeReportExport } from '../../common/report-export';
import { AuditService } from '../../audit/audit.service';
import { deleteItemTasks } from '../../spend/item-delete-cleanup';
import { DeadlineActionLinksService } from '../reports/deadline-action-links.service';
import { deadlineTargetOf, type ActionReach, type ActionType } from '../reports/deadline-actions';
import { EndOfSupportController } from '../reports/end-of-support.controller';
import { deadlinesExport } from '../reports/end-of-support-export';
import { deadlineRows } from '../reports/end-of-support-rows';
import { EndOfSupportService } from '../reports/end-of-support.service';
import { TechnologyReachService } from '../technology-reach.service';
import { application, asset, assign, contains, installed, one, technology, version } from './technologies.fixtures';

// What deals with a deadline of the "End of support" report, against a real database, in transactions
// rolled back at the end: the projects, requests and tasks attached to it and those only linked, what
// a converted request or task became, the states, the "Handled by" filter, attaching and detaching, and
// who may.

const ALL = { scope: undefined };
const REACH: ActionReach = { reads: { project: true, request: true, task: true }, viewer: { userId: null, isAdmin: true } };
const reading = (...types: ActionType[]): ActionReach => ({ ...REACH, reads: { project: types.includes('project'), request: types.includes('request'), task: types.includes('task') } });

const handledBy = (...values: string[]) => ({ action_state: { filterType: 'set', values } });

function addMonths(day: string, months: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function service() {
  const itOps = {
    getSettings: async () => ({
      serverKinds: [{ code: 'physical_server', is_physical: true }, { code: 'vm', is_physical: false }],
      hostingTypes: DEFAULT_HOSTING_TYPES,
    }),
  };
  return new EndOfSupportService(new TechnologyReachService(), itOps as any);
}

type LinkTable = 'technology_projects' | 'application_projects' | 'asset_projects';
const OWNER: Record<LinkTable, string> = { technology_projects: 'technology_id', application_projects: 'application_id', asset_projects: 'asset_id' };

/** A tenant with one database version, one operating system, one application and one piece of hardware, all ending in three months. */
async function seed(runner: QueryRunner, tag: string) {
  const [{ today }]: Array<{ today: string }> = await runner.query(`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today`);
  const end = addMonths(today, 3);
  const tenantId = await seedTenant(runner, tag);
  const s1 = await asset(runner, tenantId, `S1 ${tag}`);
  const s2 = await asset(runner, tenantId, `S2 ${tag}`);
  const s3 = await asset(runner, tenantId, `S3 ${tag}`);
  const vm = await asset(runner, tenantId, `VM ${tag}`);
  const host = await asset(runner, tenantId, `HOST ${tag}`);
  await runner.query(`UPDATE assets SET kind = 'physical_server', end_of_life_date = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, host, end]);
  await contains(runner, tenantId, host, vm);
  const db = await technology(runner, tenantId, 1, 'Database', 'database');
  const db1 = await version(runner, tenantId, db, '1', end);
  const db2 = await version(runner, tenantId, db, '2', end);
  await installed(runner, tenantId, s1, db, db1);
  await installed(runner, tenantId, s2, db, db1);
  await installed(runner, tenantId, s3, db, db2);
  const os = await technology(runner, tenantId, 2, 'System', 'operating_system');
  const os1 = await version(runner, tenantId, os, '1', end);
  await installed(runner, tenantId, s3, os, os1);
  const app = await application(runner, tenantId, `App ${tag}`);
  await runner.query(`UPDATE applications SET end_of_support_date = $2 WHERE id = $1`, [app, end]);
  await assign(runner, tenantId, app, s1);
  let number = 0;
  const project = async (name: string, plannedEnd: string | null, status = 'in_progress') => {
    number += 1;
    return one(runner,
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_end) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, number, name, status, plannedEnd]);
  };
  const link = (table: LinkTable, owner: string, projectId: string) => runner.query(
    `INSERT INTO ${table} (tenant_id, ${OWNER[table]}, project_id) VALUES ($1, $2, $3)`, [tenantId, owner, projectId]);
  const links = new DeadlineActionLinksService(new AuditService(undefined as any));
  const request = async (name: string, end: string | null, status = 'pending_review', originTask: string | null = null) => {
    number += 1;
    return one(runner,
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, target_delivery_date, origin_task_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, number, name, status, end, originTask]);
  };
  const task = async (title: string, end: string | null, status = 'open', incident: string | null = null) => {
    number += 1;
    return one(runner,
      `INSERT INTO tasks (tenant_id, item_number, title, status, due_date, related_object_type, related_object_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, number, title, status, end, incident ? 'incident' : null, incident]);
  };
  /** As a conversion leaves it: the link, then the status. */
  const convert = async (requestId: string, ...projects: string[]) => {
    for (const id of projects) await runner.query(`INSERT INTO portfolio_request_projects (tenant_id, request_id, project_id) VALUES ($1, $2, $3)`, [tenantId, requestId, id]);
    await runner.query(`UPDATE portfolio_requests SET status = 'converted' WHERE id = $1`, [requestId]);
  };
  const setAny = (key: string, type: ActionType, id: string, add: boolean, over: Record<string, unknown> = {}) => links.set(key, { type, id }, add, {
    manager: runner.manager, tenantId, userId: null, reach: REACH, writes: { infrastructure: true, applications: true }, ...over,
  });
  const set = (key: string, projectId: string, add: boolean, over: Record<string, unknown> = {}) => links.set(key, { type: 'project', id: projectId }, add, {
    manager: runner.manager, tenantId, userId: null, reach: REACH, writes: { infrastructure: true, applications: true }, ...over,
  });
  /** `handling`: the values ticked in the "Handled by" filter. */
  const read = async ({ handling }: { handling?: string[] } = {}, reach: ActionReach = REACH) => {
    const report = await service().deadlines({}, { manager: runner.manager, tenantId }, ALL, reach);
    return new Map(deadlineRows(report.items, { filters: handling ? handledBy(...handling) : null }).map((row) => [row.key, row]));
  };
  return {
    tenantId, today, end, project, request, task, convert, link, read, set, setAny,
    attach: (key: string, projectId: string) => set(key, projectId, true),
    before: addMonths(end, -1), after: addMonths(end, 1),
    assets: { s1, s2, s3, vm, host }, tech: { db, os }, versions: { db1, db2, os1 }, app,
    keys: { db1: `technology:${db1}`, db2: `technology:${db2}`, os: `operating_system:${os1}`, app: `application:${app}`, host: `hardware:end_of_life:${host}` },
  };
}

const others = (row: { other_actions: Array<{ name: string }> | null } | undefined) => row?.other_actions?.map((project) => project.name).sort();
const names = (row: { actions: Array<{ name: string }> | null } | undefined) => row?.actions?.map((project) => project.name).sort();

/** A link alone says nothing of the deadline: the project is listed apart, and the deadline has none. */
async function testLinkedOnly() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-which');
    await g.link('technology_projects', g.tech.db, await g.project('Database upgrade', g.before));
    const servers = await g.project('Server renewal', g.before);
    await g.link('asset_projects', g.assets.s1, servers);
    await g.link('asset_projects', g.assets.s2, servers);
    await g.link('asset_projects', g.assets.s3, await g.project('S3 only', null));
    await g.link('application_projects', g.app, await g.project('App rewrite', g.before));
    await g.link('asset_projects', g.assets.host, await g.project('Host replacement', g.before));
    await g.link('asset_projects', g.assets.vm, await g.project('VM work', g.before));

    const rows = await g.read();
    assert.ok([...rows.values()].every((row) => row.actions!.length === 0 && row.action_state === 'none'), 'no deadline has a project');
    const db1 = rows.get(g.keys.db1)!;
    assert.deepEqual(others(db1), ['Database upgrade', 'Server renewal'], 'its own and its servers\', never those of the application it touches');
    assert.deepEqual(others(rows.get(g.keys.db2)), ['Database upgrade', 'S3 only'], 'the technology names no version; the servers are those of the row');
    assert.deepEqual(others(rows.get(g.keys.os)), ['S3 only']);
    assert.deepEqual(others(rows.get(g.keys.app)), ['App rewrite'], 'the application alone, not its server');
    assert.deepEqual(others(rows.get(g.keys.host)), ['Host replacement'], 'the hardware alone, not what it carries');

    const own = db1.other_actions!.find((project) => project.name === 'Database upgrade')!;
    assert.deepEqual([own.reference, own.status, own.end, own.server_count], ['PRJ-1', 'in_progress', g.before, null]);
    assert.equal(db1.other_actions!.find((project) => project.name === 'Server renewal')!.server_count, 2);
    assert.equal(db1.server_count, 2);

    // Linked to the technology and to a server: shown once, as the item's own.
    await g.link('technology_projects', g.tech.db, servers);
    const again = (await g.read()).get(g.keys.db1)!;
    assert.deepEqual(others(again), ['Database upgrade', 'Server renewal']);
    assert.ok(again.other_actions!.every((project) => project.server_count === null));

    // Attached: it moves to the deadline's own, on that version alone.
    await g.attach(g.keys.db1, servers);
    const after = await g.read();
    assert.deepEqual([names(after.get(g.keys.db1)), others(after.get(g.keys.db1))], [['Server renewal'], ['Database upgrade']]);
    assert.deepEqual([names(after.get(g.keys.db2)), after.get(g.keys.db2)!.action_state], [[], 'none']);
  });
}

/** Attaching and detaching: several projects, each deadline apart, the item linked, one history entry read from both ends. */
async function testAttach() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-attach');
    await runner.query(`INSERT INTO asset_support_info (tenant_id, asset_id, support_expiry) VALUES ($1, $2, $3)`, [g.tenantId, g.assets.host, g.end]);
    const first = await g.project('First', g.before);
    const second = await g.project('Second', g.before);
    const contract = `hardware:support_contract:${g.assets.host}`;
    const audit = async () => runner.query(
      `SELECT record_id, action, parent_table, parent_id, COALESCE(after_json, before_json) AS payload FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'end_of_support_actions' ORDER BY created_at, id`, [g.tenantId]);
    const linked = async (table: LinkTable, owner: string) => (await runner.query(
      `SELECT project_id FROM ${table} WHERE tenant_id = $1 AND ${OWNER[table]} = $2`, [g.tenantId, owner])).map((row: any) => row.project_id).sort();

    assert.deepEqual(await g.attach(g.keys.os, first), { ok: true, changed: true });
    assert.deepEqual(await g.attach(g.keys.os, second), { ok: true, changed: true });
    assert.deepEqual(await g.attach(g.keys.os, second), { ok: true, changed: false }, 'already attached');
    assert.deepEqual(names((await g.read()).get(g.keys.os)), ['First', 'Second'], 'several projects on one deadline');
    assert.deepEqual(await linked('technology_projects', g.tech.os), [first, second].sort(), 'its Relations tab shows them');
    const written = await audit();
    assert.equal(written.length, 2, 'one entry per change');
    const entry = written.find((row: any) => row.parent_id === first);
    assert.deepEqual([entry.record_id, entry.action, entry.parent_table], [g.tech.os, 'create', 'portfolio_projects']);
    assert.deepEqual(entry.payload, { project_id: first, technology_id: g.tech.os, technology_version_id: g.versions.os1, version: '1' });

    await g.attach(g.keys.host, first);
    let rows = await g.read();
    assert.deepEqual([names(rows.get(g.keys.host)), names(rows.get(contract))], [['First'], []], 'the two dates of a piece of hardware apart');
    await g.attach(contract, second);
    await g.attach(g.keys.app, first);
    rows = await g.read();
    assert.deepEqual([names(rows.get(g.keys.host)), names(rows.get(contract)), names(rows.get(g.keys.app))], [['First'], ['Second'], ['First']]);
    assert.deepEqual([await linked('asset_projects', g.assets.host), await linked('application_projects', g.app)], [[first, second].sort(), [first]]);

    assert.deepEqual(await g.set(g.keys.host, first, false), { ok: true, changed: true });
    assert.deepEqual(await g.set(g.keys.host, first, false), { ok: true, changed: false });
    rows = await g.read();
    assert.deepEqual([names(rows.get(g.keys.host)), others(rows.get(g.keys.host)), names(rows.get(contract))], [[], ['First', 'Second'], ['Second']], 'the link stays, the other date too');
    assert.ok((await audit()).some((row: any) => row.action === 'delete' && row.record_id === g.assets.host && row.payload.asset_milestone === 'end_of_life'));

    // The row goes with its version and with its project.
    await runner.query(`DELETE FROM technology_versions WHERE id = $1`, [g.versions.os1]);
    await runner.query(`DELETE FROM portfolio_projects WHERE id = $1`, [second]);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM end_of_support_actions WHERE tenant_id = $1`, [g.tenantId]);
    assert.equal(n, 1, 'only the application and the first project remain');
  });
}

async function testAttachRefusals() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-refuse');
    const open = await g.project('Open', g.before);
    const closed = await g.project('Closed', g.before, 'done');
    const unknown = '00000000-0000-4000-8000-000000000000';
    const status = async (call: Promise<unknown>) => call.then(() => 200, (error: any) => error.getStatus?.() ?? error);
    assert.equal(await status(g.attach(g.keys.app, closed)), 400);
    assert.equal(await status(g.attach(g.keys.app, unknown)), 400);
    assert.equal(await status(g.attach(`application:${unknown}`, open)), 404);
    assert.equal(await status(g.attach(`technology:${g.app}`, open)), 404, 'an application is not a version');
    for (const key of ['', 'application', 'other:x', `hardware:${g.assets.host}`, `application:${g.app}'`]) assert.equal(await status(g.attach(key, open)), 400, key);
    const infrastructure = { writes: { infrastructure: true, applications: false } };
    assert.equal(await status(g.set(g.keys.app, open, true, infrastructure)), 403, 'an application needs its own right');
    assert.equal(await status(g.set(g.keys.db1, open, true, { writes: { infrastructure: false, applications: true } })), 403);
    assert.equal(await status(g.set(g.keys.db1, open, true, { reach: reading('request', 'task') })), 403);
    assert.equal(await status(g.set(g.keys.db1, open, true, infrastructure)), 200);

    // Another workspace: neither its project nor its deadline.
    const other = await seed(runner, 'eosa-refuse-b');
    const theirs = await other.project('Theirs', other.before);
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [g.tenantId]);
    assert.equal(await status(g.attach(g.keys.app, theirs)), 400);
    assert.equal(await status(g.attach(other.keys.app, open)), 404);
    assert.equal(deadlineTargetOf(undefined), null);
  });
}

async function testOpenProjectsOnly() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-open');
    for (const status of ['done', 'cancelled']) {
      const id = await g.project(status, g.before);
      await g.attach(g.keys.app, id);
      await runner.query(`UPDATE portfolio_projects SET status = $2 WHERE id = $1`, [id, status]);
    }
    assert.deepEqual((await g.read()).get(g.keys.app)!.actions, []);
    assert.equal((await g.read()).get(g.keys.app)!.action_state, 'none', 'a closed project counts for nothing');
    await g.attach(g.keys.app, await g.project('Paused', g.before, 'on_hold'));
    const row = (await g.read()).get(g.keys.app)!;
    assert.deepEqual(row.actions!.map((project) => [project.name, project.status]), [['Paused', 'on_hold']], 'a project on hold counts, with its status');
    assert.equal(row.action_state, 'planned');
  });
}

async function testEndsTooLate() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-late');
    const state = async (key: string) => (await g.read()).get(key)!.action_state;
    await g.attach(g.keys.app, await g.project('Same day', g.end));
    assert.equal(await state(g.keys.app), 'planned', 'ending on the day is in time');
    await g.attach(g.keys.host, await g.project('Late', g.after));
    assert.equal(await state(g.keys.host), 'late');
    const second = await g.project('Second', null);
    await g.attach(g.keys.host, second);
    assert.equal(await state(g.keys.host), 'late', 'one of them ends too late, the other has no planned end');
    await runner.query(`UPDATE portfolio_projects SET planned_end = $2 WHERE id = $1`, [second, addMonths(g.after, 1)]);
    const row = (await g.read()).get(g.keys.host)!;
    assert.equal(row.action_state, 'late');
    assert.deepEqual(row.actions!.map((project) => project.name), ['Late', 'Second'], 'the first planned end first');
    await runner.query(`UPDATE portfolio_projects SET planned_end = $2 WHERE id = $1`, [second, g.before]);
    assert.equal(await state(g.keys.host), 'late', 'the last to end decides');
    await runner.query(`UPDATE portfolio_projects SET planned_end = $2 WHERE tenant_id = $1 AND name = 'Late'`, [g.tenantId, g.before]);
    assert.equal(await state(g.keys.host), 'planned', 'every project ends in time');

    // In extended support the date is the end of extended support; past every end, nothing is "late".
    await g.attach(g.keys.db1, await g.project('Migration', g.after));
    assert.equal(await state(g.keys.db1), 'late');
    await runner.query(`UPDATE technology_versions SET standard_support_end = $2, extended_support_end = $3 WHERE id = $1`, [g.versions.db1, addMonths(g.today, -2), addMonths(g.end, 6)]);
    assert.equal(await state(g.keys.db1), 'planned', 'before the end of extended support');
    await runner.query(`UPDATE technology_versions SET extended_support_end = $2 WHERE id = $1`, [g.versions.db1, addMonths(g.today, -1)]);
    const ended = (await g.read()).get(g.keys.db1)!;
    assert.deepEqual([ended.state, ended.action_state], ['out_of_support', 'planned']);
  });
}

async function testFilter() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-filter');
    await g.attach(g.keys.app, await g.project('In time', g.before));
    await g.attach(g.keys.host, await g.project('Late', g.after));
    const keys = async (...handling: string[]) => Array.from((await g.read({ handling })).keys()).sort();
    const none = [g.keys.db1, g.keys.db2, g.keys.os];
    assert.deepEqual(await keys('none'), [...none].sort());
    assert.deepEqual(await keys('late'), [g.keys.host]);
    assert.deepEqual(await keys('none', 'late'), [...none, g.keys.host].sort());
    assert.equal((await g.read()).size, 5, 'no filter: every deadline');
    assert.deepEqual(await keys(), [], 'none ticked: none');
  });
}

/** The servers of a version that nothing attached is linked to, whatever the family, followed to the project a request became. */
async function testUncovered() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-uncovered');
    const { s1, s2 } = g.assets;
    const row = async (key = g.keys.db1, reach: ActionReach = REACH) => (await g.read({}, reach)).get(key)!;
    const left = async () => (await row()).uncovered_servers!.map((server) => server.id).sort();
    const cover = (table: string, column: string, id: string, asset: string) => runner.query(`INSERT INTO ${table} (tenant_id, ${column}, asset_id) VALUES ($1, $2, $3)`, [g.tenantId, id, asset]);
    const filtered = async (...handling: string[]) => Array.from((await g.read({ handling })).keys()).sort();
    assert.deepEqual(await left(), [s1, s2].sort(), 'nothing attached: every server');
    assert.deepEqual(await filtered('uncovered'), [], 'the filter wants something attached');

    const task = await g.task('First server', g.before);
    await g.setAny(g.keys.db1, 'task', task, true);
    assert.deepEqual(await left(), [s1, s2].sort(), 'attached, and linked to no server');
    await cover('task_assets', 'task_id', task, s1);
    await cover('task_assets', 'task_id', task, g.assets.s3);
    assert.deepEqual([await left(), (await row()).actions![0].server_count], [[s2], 1], 'a server of another version does not count');
    assert.deepEqual(await filtered('uncovered'), [g.keys.db1]);
    assert.deepEqual(await filtered('none', 'uncovered'), [g.keys.db1, g.keys.db2, g.keys.os, g.keys.app, g.keys.host].sort());

    const request = await g.request('Second server', g.before);
    await cover('portfolio_request_assets', 'request_id', request, s2);
    await g.setAny(g.keys.db1, 'request', request, true);
    assert.deepEqual([await left(), await filtered('uncovered')], [[], []], 'between them, every server');
    const project = await g.project('Second server', g.before);
    await g.convert(request, project);
    assert.deepEqual(await left(), [s2], 'the project counts for its own links');
    await g.link('asset_projects', s2, project);
    assert.deepEqual(await left(), []);
    await runner.query(`UPDATE tasks SET status = 'done' WHERE id = $1`, [task]);
    assert.deepEqual(await left(), [s1], 'closed, it covers nothing');

    // What covers a server counts, read or not; the row says no more than that.
    const hidden = await row(g.keys.db1, reading('task'));
    assert.deepEqual([hidden.actions, hidden.hidden_actions, hidden.uncovered_servers!.map((server) => server.id)], [[], 1, [s1]]);
    // An application and a piece of hardware are dealt with as a whole.
    await g.attach(g.keys.host, project);
    const host = await row(g.keys.host);
    assert.deepEqual([host.uncovered_servers, host.actions![0].server_count, (await row(g.keys.app)).uncovered_servers], [null, null, null]);

    // Another workspace: its links say nothing here.
    const other = await seed(runner, 'eosa-uncovered-b');
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [g.tenantId]);
    assert.deepEqual(await left(), [s1]);
    assert.ok(!(await g.read()).has(other.keys.db1));
  });
}

/** Without the read of every project, nothing says "no project": null, and no filter. */
async function testRights() {
  await inRolledBackTransaction(async (runner) => {
    const tag = 'eosa-rights';
    const g = await seed(runner, tag);
    await g.attach(g.keys.app, await g.project('Hidden', g.after));
    const user = async (roleName: string) => {
      const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [g.tenantId, roleName]);
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'portfolio_projects', 'reader')`, [g.tenantId, role]);
      return one(runner,
        `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Bea', 'Reader', $3, 'enabled') RETURNING id`,
        [g.tenantId, role, `${roleName.toLowerCase().replace(/ /g, '-')}.${tag}@example.invalid`]);
    };
    const reader = await user('Report reader');
    const contributor = await user('Business Contributor');
    const controller = new EndOfSupportController(service(), new DeadlineActionLinksService(new AuditService(undefined as any)));
    const get = (userId: string, permissions: Record<string, string>, query: Record<string, unknown> = {}, key?: string) => controller.deadlines(query, {
      manager: runner.manager, tenantId: g.tenantId, userId, isAdmin: false, permissions: { infrastructure: 'reader', applications: 'reader', ...permissions },
    } as any, key);

    const full = await get(reader, { portfolio_projects: 'reader' });
    assert.deepEqual(full.action_types, ['project']);
    assert.deepEqual(names(full.items.find((row) => row.key === g.keys.app)), ['Hidden']);
    for (const [label, hidden] of [
      ['without the right on projects', () => get(reader, {})],
      ['limited to their participations', () => get(contributor, { portfolio_projects: 'reader' })],
    ] as const) {
      const report = await hidden();
      assert.deepEqual(report.action_types, [], label);
      assert.ok(report.items.length > 0 && report.items.every((row) => row.actions === null && row.hidden_actions === null && row.other_actions === null && row.action_state === null && row.uncovered_servers === null), `${label}: null, never "none"`);
    }
    // Reads every project by another role, and edits the applications they take part in only: none attached here.
    const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Projects reader') RETURNING id`, [g.tenantId]);
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'portfolio_projects', 'reader')`, [g.tenantId, role]);
    const limited = await user('Business contributor ');
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [g.tenantId, limited, role]);
    const other = await g.project('Other', g.before);
    const attach = (userId: string, key: string) => controller.attachAction(key, { type: 'project', id: other }, {
      manager: runner.manager, tenantId: g.tenantId, userId, isAdmin: false,
      permissions: { infrastructure: 'member', applications: 'member', portfolio_projects: 'reader' },
    } as any).then((result) => result.changed, (error: any) => error.getStatus());
    assert.equal(await attach(limited, g.keys.app), 403);
    await runner.query(`INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [g.tenantId, g.app, limited]);
    assert.equal(await attach(limited, g.keys.app), true, 'an application they take part in');
    await runner.query(`DELETE FROM end_of_support_actions WHERE project_id = $1`, [other]);
    assert.equal(await attach(limited, g.keys.db1), true);
    assert.equal(await attach(reader, g.keys.app), true);

    // A filter on what they do not read is left out: an empty list would read as "none".
    const filters = JSON.stringify({ ...handledBy('none'), server_count: { filterType: 'number', type: 'greaterThan', filter: 1 } });
    for (const report of [await get(reader, {}, { filters }), await get(contributor, { portfolio_projects: 'reader' }, { filters })]) {
      assert.deepEqual(report.items.map((row) => row.key), [g.keys.db1], 'the other filter applies');
    }
    // One page of the list, with its total.
    const page = await get(reader, { portfolio_projects: 'reader' }, { limit: '2', page: '2', sort: 'subject_name:DESC' });
    assert.deepEqual([page.items.length, page.total, page.page, page.limit], [2, 5, 2, 2]);
    // The open row read again, what the reader may not read still counted without its name.
    const alone = await get(reader, {}, {}, g.keys.app);
    assert.deepEqual(alone.items.map((row) => [row.key, row.actions, row.action_state]), [[g.keys.app, null, null]]);
  });
}

/** The file: the project columns last, the filter named on the Parameters sheet; neither without the read of every project. */
async function testExport() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-export');
    await g.attach(g.keys.app, await g.project('Second', null));
    await g.attach(g.keys.app, await g.project('First', g.before));
    await g.attach(g.keys.host, await g.project('Late', g.after));
    const opts = { manager: runner.manager, tenantId: g.tenantId };
    const exportOf = async (query: Record<string, unknown>, language: 'en' | 'fr', reach: ActionReach | null = REACH) =>
      deadlinesExport(await service().deadlines({}, opts, ALL, reach), query, language);
    const exp = await exportOf({ fields: 'subject_type,action_state,action_end,uncovered_servers' }, 'en');
    const [table] = exp.tables;
    assert.deepEqual(table.columns.slice(1).map((column) => [column.header, column.kind]), [
      ['Handled by: references', 'text'], ['Handled by: names', 'text'], ['Not visible to you', 'number'], ['Handling', 'text'], ['Latest planned end', 'date'], ['Servers not covered', 'text'],
    ]);
    const cells = (type: string) => table.rows.find((row) => row[0] === type)!.slice(1);
    assert.deepEqual(cells('Application'), ['PRJ-2, PRJ-1', 'First, Second', null, 'Planned', { kind: 'date', iso: g.before }, '']);
    assert.deepEqual(cells('Hardware'), ['PRJ-3', 'Late', null, 'Ends too late', { kind: 'date', iso: g.after }, '']);
    assert.deepEqual(cells('Technology').slice(0, 5), ['', '', null, 'Nothing planned', null]);
    assert.match(String(cells('Technology')[5]), /^S\d eosa-export/, 'the servers nothing is linked to, by name');
    assert.deepEqual(exp.parameters.length, 2, 'the view and the horizon');
    const file = writeReportExport(exp, { format: 'csv', language: 'en', timeZone: 'UTC', generatedAt: new Date('2026-12-25T10:00:00Z'), generatedBy: 'Probe' });
    assert.match(file.body.toString('utf8'), /Handled by: references,Handled by: names,Not visible to you,Handling,Latest planned end,Servers not covered/);

    const both = await exportOf({ filters: handledBy('none', 'late') }, 'fr');
    assert.deepEqual(both.parameters[2], ['Traité par', 'Rien de prévu, Finit trop tard']);
    assert.equal(both.tables[0].rows.length, 4);
    assert.ok(both.tables[0].rows.every((row) => row[0] !== 'Application'), 'the filter applies');

    const hidden = await exportOf({}, 'en', null);
    assert.ok(!hidden.tables[0].columns.some((column) => /handl|planned/i.test(column.header)));
    assert.equal(hidden.tables[0].rows[0].length, hidden.tables[0].columns.length);
  });
}

/** A request goes from "requested" to its projects, however many, without anything attached again. */
async function testRequests() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-request');
    const row = async () => (await g.read()).get(g.keys.db1)!;
    const request = await g.request('Database upgrade', g.before);
    assert.deepEqual(await g.setAny(g.keys.db1, 'request', request, true), { ok: true, changed: true });
    let now = await row();
    assert.equal(now.action_state, 'requested');
    assert.deepEqual(now.actions!.map(({ type, reference, status, end, source }) => [type, reference, status, end, source]), [['request', 'REQ-1', 'pending_review', g.before, null]]);
    for (const status of ['candidate', 'on_hold', 'approved']) {
      await runner.query(`UPDATE portfolio_requests SET status = $2 WHERE id = $1`, [request, status]);
      assert.equal((await row()).action_state, 'requested', status);
    }
    await runner.query(`UPDATE portfolio_requests SET target_delivery_date = $2 WHERE id = $1`, [request, g.after]);
    assert.equal((await row()).action_state, 'late', 'wanted after the end of support');

    const [first, second] = [await g.project('First', g.before), await g.project('Second', g.after)];
    await g.convert(request, first);
    now = await row();
    assert.deepEqual([now.action_state, names(now)], ['planned', ['First']], 'its project takes over, with its own dates');
    assert.deepEqual(now.actions![0].source, { type: 'request', id: request, reference: 'REQ-1' });
    await runner.query(`INSERT INTO portfolio_request_projects (tenant_id, request_id, project_id) VALUES ($1, $2, $3)`, [g.tenantId, request, second]);
    now = await row();
    assert.deepEqual([now.action_state, names(now)], ['late', ['First', 'Second']], 'a project linked to it later counts too');
    // Attached itself as well: shown once, as attached.
    await g.attach(g.keys.db1, first);
    now = await row();
    assert.deepEqual(now.actions!.map(({ name, source }) => [name, source?.reference ?? null]), [['First', null], ['Second', 'REQ-1']]);
    await g.set(g.keys.db1, first, false);
    await runner.query(`UPDATE portfolio_projects SET status = 'done' WHERE id = ANY($1)`, [[first, second]]);
    assert.equal((await row()).action_state, 'none', 'its projects are closed');
    await g.setAny(g.keys.db1, 'request', request, false);
    assert.deepEqual([(await row()).actions, (await row()).action_state], [[], 'none']);

    const refused = await g.request('Refused', g.before);
    await g.setAny(g.keys.db1, 'request', refused, true);
    await runner.query(`UPDATE portfolio_requests SET status = 'rejected' WHERE id = $1`, [refused]);
    assert.equal((await row()).action_state, 'none', 'a rejected request counts for nothing');
    const empty = await g.request('Converted by hand', g.before);
    await g.setAny(g.keys.db1, 'request', empty, true);
    await g.convert(empty);
    assert.equal((await row()).action_state, 'none', 'converted, with no project');
  });
}

/** A task counts while it is open; converted into a request, the request takes over, then its project. */
async function testTasks() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-task');
    const row = async () => (await g.read()).get(g.keys.app)!;
    const task = await g.task('Upgrade it', g.before);
    await g.setAny(g.keys.app, 'task', task, true);
    let now = await row();
    assert.deepEqual([now.action_state, now.actions!.map(({ type, reference, end }) => [type, reference, end])], ['planned', [['task', 'T-1', g.before]]]);
    await runner.query(`UPDATE tasks SET due_date = $2 WHERE id = $1`, [task, g.after]);
    assert.equal((await row()).action_state, 'late');
    await runner.query(`UPDATE tasks SET status = 'done' WHERE id = $1`, [task]);
    assert.equal((await row()).action_state, 'none', 'done, and the application still ends');

    const request = await g.request('Asked', g.before, 'pending_review', task);
    now = await row();
    assert.deepEqual([now.action_state, now.actions!.map(({ type, source }) => [type, source?.reference])], ['requested', [['request', 'T-1']]], 'closed or not, the task became a request');
    await runner.query(`UPDATE tasks SET status = 'open' WHERE id = $1`, [task]);
    assert.deepEqual((await row()).actions!.map(({ type }) => type), ['request']);
    // The request rejected, the task still open counts again; the request taken up again, it does not.
    await runner.query(`UPDATE portfolio_requests SET status = 'rejected' WHERE id = $1`, [request]);
    assert.deepEqual((await row()).actions!.map(({ type, source }) => [type, source]), [['task', null]]);
    await runner.query(`UPDATE portfolio_requests SET status = 'pending_review' WHERE id = $1`, [request]);
    await g.convert(request, await g.project('Done at last', g.before));
    now = await row();
    assert.deepEqual([now.action_state, now.actions!.map(({ type, source }) => [type, source?.type, source?.reference])], ['planned', [['project', 'task', 'T-1']]]);

    // A mix: the last one to end decides.
    await g.setAny(g.keys.app, 'request', await g.request('Another', null), true);
    assert.equal((await row()).action_state, 'planned', 'a project and a request');
    await g.setAny(g.keys.app, 'task', await g.task('Late step', g.after), true);
    now = await row();
    assert.deepEqual([now.action_state, now.actions!.length], ['late', 3]);
    assert.deepEqual(Array.from((await g.read({ handling: ['requested'] })).keys()), []);
  });
}

/** What an attachment links besides, what is only linked, and its history. */
async function testLinksOfRequestsAndTasks() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-links');
    const [request, task] = [await g.request('Replace', g.before), await g.task('Replace it', g.before)];
    for (const key of [g.keys.app, g.keys.host, g.keys.db1]) {
      await g.setAny(key, 'request', request, true);
      await g.setAny(key, 'task', task, true);
    }
    const count = async (table: string) => (await runner.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [g.tenantId]))[0].n;
    for (const table of ['portfolio_request_applications', 'portfolio_request_assets', 'task_applications', 'task_assets']) assert.equal(await count(table), 1, table);
    const written = await runner.query(
      `SELECT record_id, parent_table, parent_id, after_json AS payload FROM audit_log WHERE tenant_id = $1 AND table_name = 'end_of_support_actions' AND record_id = $2 ORDER BY parent_table`, [g.tenantId, g.app]);
    assert.deepEqual(written.map((row: any) => [row.parent_table, row.parent_id, row.payload]), [
      ['portfolio_requests', request, { request_id: request, application_id: g.app }],
      ['tasks', task, { task_id: task, application_id: g.app }],
    ]);
    await g.setAny(g.keys.app, 'request', request, false);
    await g.setAny(g.keys.app, 'task', task, false);
    const row = (await g.read()).get(g.keys.app)!;
    assert.deepEqual([names(row), others(row)], [[], ['Replace']], 'the links stay; an open request is offered, a task is not');
    await runner.query(`UPDATE portfolio_requests SET status = 'rejected' WHERE id = $1`, [request]);
    assert.deepEqual(others((await g.read()).get(g.keys.app)), []);

    const status = async (call: Promise<unknown>) => call.then(() => 200, (error: any) => error.getStatus?.() ?? error);
    assert.equal(await status(g.setAny(g.keys.app, 'request', request, true)), 400, 'rejected');
    assert.equal(await status(g.setAny(g.keys.app, 'request', await g.request('Gone', null, 'converted'), true)), 400, 'converted');
    assert.equal(await status(g.setAny(g.keys.app, 'task', await g.task('Over', null, 'done'), true)), 400, 'done');
    assert.equal(await status(g.setAny(g.keys.app, 'task', request, true)), 400, 'a request is not a task');
    for (const type of ['request', 'task'] as const) {
      assert.equal(await status(g.setAny(g.keys.host, type, type === 'task' ? task : request, false, { reach: reading('project') })), 403, `${type}: its read is asked`);
    }
  });
}

/** What the caller may not read is counted, never named, and never "none". */
async function testHidden() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-hidden');
    const request = await g.request('Secret request', g.before);
    await g.setAny(g.keys.app, 'request', request, true);
    const row = async (reach: ActionReach) => (await g.read({}, reach)).get(g.keys.app)!;
    let now = await row(reading('task'));
    assert.deepEqual([now.actions, now.hidden_actions, now.action_state], [[], 1, 'hidden']);
    assert.ok(!Array.from((await g.read({ handling: ['none'] }, reading('task'))).keys()).includes(g.keys.app));

    await g.convert(request, await g.project('Secret project', g.before));
    now = await row(reading('request'));
    assert.deepEqual([now.actions, now.hidden_actions, now.action_state], [[], 1, 'hidden'], 'the project of a request the caller reads');
    now = await row(reading('project'));
    assert.deepEqual([names(now), now.actions![0].source, now.hidden_actions], [['Secret project'], { type: 'request', id: null, reference: null }, 0], 'its origin is said, not named');

    const incident = await one(runner, `INSERT INTO incidents (tenant_id, item_number, title, severity, confidential) VALUES ($1, 1, 'Confidential', 'critical', true) RETURNING id`, [g.tenantId]);
    const task = await g.task('Secret task', g.before, 'open', incident);
    const outsider = { ...REACH, viewer: { userId: null, isAdmin: false } };
    await assert.rejects(g.setAny(g.keys.host, 'task', task, true, { reach: outsider }), /tasks were not found/);
    await g.setAny(g.keys.host, 'task', task, true);
    const host = (await g.read({}, outsider)).get(g.keys.host)!;
    assert.deepEqual([host.actions, host.hidden_actions, host.action_state], [[], 1, 'hidden'], 'a task of a confidential incident');
    await runner.query(`UPDATE tasks SET status = 'done' WHERE id = $1`, [task]);
    assert.equal((await g.read({}, outsider)).get(g.keys.host)!.action_state, 'none', 'closed, it counts for nothing');
  });
}

/** The record a task belonged to is deleted, and the task with it: the request that came out of it keeps the deadline. */
async function testTaskDeletedWithItsRecord() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosa-handed');
    const contract = randomUUID(); // The delete of a contract hands its id only: the contract itself is not read.
    const task = await g.task('Replace it', g.before);
    await runner.query(`UPDATE tasks SET related_object_type = 'contract', related_object_id = $2 WHERE id = $1`, [task, contract]);
    const keys = [g.keys.db1, g.keys.app, g.keys.host];
    for (const key of keys) await g.setAny(key, 'task', task, true);
    const request = await g.request('Replace it', g.before, 'pending_review', task);
    // Attached itself too: its row stays the only one.
    await g.setAny(g.keys.app, 'request', request, true);
    await deleteItemTasks(runner.manager, 'contract', g.tenantId, contract, { audit: new AuditService(undefined as any), userId: null } as any);
    assert.equal((await runner.query(`SELECT 1 FROM tasks WHERE id = $1`, [task])).length, 0);
    const report = await g.read();
    for (const key of keys) assert.deepEqual(report.get(key)!.actions!.map(({ type, id, source }) => [type, id, source]), [['request', request, null]], key);
    const written = await runner.query(
      `SELECT record_id, after_json AS payload FROM audit_log WHERE tenant_id = $1 AND table_name = 'end_of_support_actions' AND parent_id = $2 AND action = 'create' ORDER BY created_at`, [g.tenantId, request]);
    assert.equal(written.length, 3, 'one row for the request attached by hand, two for the deadlines handed over');
    const version = written.find((row: any) => row.payload.technology_version_id);
    assert.equal(version.record_id, version.payload.technology_id);
    assert.ok(version.payload.version);
    assert.equal(written.find((row: any) => row.payload.asset_id).payload.asset_milestone, 'end_of_life');
  });
}

runSpecs('end-of-support-actions.integration.spec', [
  ['a link alone does not count', testLinkedOnly],
  ['attach and detach', testAttach],
  ['attach refusals', testAttachRefusals],
  ['open projects only', testOpenProjectsOnly],
  ['ends too late', testEndsTooLate],
  ['requests and their conversion', testRequests],
  ['tasks and their conversion', testTasks],
  ['links and refusals of requests and tasks', testLinksOfRequestsAndTasks],
  ['what the caller may not read', testHidden],
  ['a task deleted with its record', testTaskDeletedWithItsRecord],
  ['handling filter', testFilter],
  ['servers left out', testUncovered],
  ['who reads what', testRights],
  ['export', testExport],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
