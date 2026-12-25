// @database-spec
import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { DEFAULT_HOSTING_TYPES } from '../../it-ops-settings/it-ops-settings.service';
import { writeReportExport } from '../../common/report-export';
import { EndOfSupportController } from '../reports/end-of-support.controller';
import { EndOfSupportService } from '../reports/end-of-support.service';
import { TechnologyReachService } from '../technology-reach.service';
import { application, asset, assign, contains, installed, one, technology, version } from './technologies.fixtures';

// The projects of the "End of support" report against a real database, in transactions rolled back at
// the end: which projects a deadline shows, "no project" and "ends too late", the `project` filter,
// and who reads them.

const ALL = { scope: undefined };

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
  const read = async (query: Record<string, unknown> = {}) => {
    const report = await service().deadlines(query, { manager: runner.manager, tenantId }, ALL, true);
    return new Map(report.items.map((row) => [row.key, row]));
  };
  return {
    tenantId, today, end, project, link, read,
    before: addMonths(end, -1), after: addMonths(end, 1),
    assets: { s1, s2, s3, vm, host }, tech: { db, os }, versions: { db1, db2, os1 }, app,
    keys: { db1: `technology:${db1}`, db2: `technology:${db2}`, os: `operating_system:${os1}`, app: `application:${app}`, host: `hardware:end_of_life:${host}` },
  };
}

const names = (row: { projects: Array<{ name: string }> | null } | undefined) => row?.projects?.map((project) => project.name).sort();

/** The item's own projects, and for a technology or an operating system those of the servers its row counts. */
async function testWhichProjects() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosp-which');
    await g.link('technology_projects', g.tech.db, await g.project('Database upgrade', g.before));
    const servers = await g.project('Server renewal', g.before);
    await g.link('asset_projects', g.assets.s1, servers);
    await g.link('asset_projects', g.assets.s2, servers);
    await g.link('asset_projects', g.assets.s3, await g.project('S3 only', null));
    await g.link('application_projects', g.app, await g.project('App rewrite', g.before));
    await g.link('asset_projects', g.assets.host, await g.project('Host replacement', g.before));
    await g.link('asset_projects', g.assets.vm, await g.project('VM work', g.before));

    const rows = await g.read();
    const db1 = rows.get(g.keys.db1)!;
    assert.deepEqual(names(db1), ['Database upgrade', 'Server renewal'], 'its own and its servers\', never those of the application it touches');
    assert.deepEqual(names(rows.get(g.keys.db2)), ['Database upgrade', 'S3 only'], 'the technology names no version; the servers are those of the row');
    assert.deepEqual(names(rows.get(g.keys.os)), ['S3 only']);
    assert.deepEqual(names(rows.get(g.keys.app)), ['App rewrite'], 'the application alone, not its server');
    assert.deepEqual(names(rows.get(g.keys.host)), ['Host replacement'], 'the hardware alone, not what it carries');

    const own = db1.projects!.find((project) => project.name === 'Database upgrade')!;
    assert.deepEqual([own.reference, own.status, own.planned_end, own.server_count], ['PRJ-1', 'in_progress', g.before, null]);
    assert.equal(db1.projects!.find((project) => project.name === 'Server renewal')!.server_count, 2);
    assert.equal(db1.server_count, 2);

    // Linked to the technology and to a server: shown once, as the item's own.
    await g.link('technology_projects', g.tech.db, servers);
    const again = (await g.read()).get(g.keys.db1)!;
    assert.deepEqual(names(again), ['Database upgrade', 'Server renewal']);
    assert.ok(again.projects!.every((project) => project.server_count === null));
  });
}

async function testOpenProjectsOnly() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosp-open');
    await g.link('application_projects', g.app, await g.project('Done', g.before, 'done'));
    await g.link('application_projects', g.app, await g.project('Cancelled', g.before, 'cancelled'));
    assert.deepEqual((await g.read()).get(g.keys.app)!.projects, []);
    assert.equal((await g.read()).get(g.keys.app)!.project_state, 'none', 'a closed project counts for nothing');
    await g.link('application_projects', g.app, await g.project('Paused', g.before, 'on_hold'));
    const row = (await g.read()).get(g.keys.app)!;
    assert.deepEqual(row.projects!.map((project) => [project.name, project.status]), [['Paused', 'on_hold']], 'a project on hold counts, with its status');
    assert.equal(row.project_state, 'linked');
  });
}

async function testEndsTooLate() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosp-late');
    const state = async (key: string) => (await g.read()).get(key)!.project_state;
    await g.link('application_projects', g.app, await g.project('Same day', g.end));
    assert.equal(await state(g.keys.app), 'linked', 'ending on the day is in time');
    await g.link('asset_projects', g.assets.host, await g.project('Late', g.after));
    assert.equal(await state(g.keys.host), 'late');
    const second = await g.project('Second', null);
    await g.link('asset_projects', g.assets.host, second);
    assert.equal(await state(g.keys.host), 'linked', 'one project without a planned end: not said late');
    await runner.query(`UPDATE portfolio_projects SET planned_end = $2 WHERE id = $1`, [second, addMonths(g.after, 1)]);
    const row = (await g.read()).get(g.keys.host)!;
    assert.equal(row.project_state, 'late', 'every project ends after the date');
    assert.deepEqual(row.projects!.map((project) => project.name), ['Late', 'Second'], 'the first planned end first');
    await runner.query(`UPDATE portfolio_projects SET planned_end = $2 WHERE id = $1`, [second, g.before]);
    assert.equal(await state(g.keys.host), 'linked', 'one project ends in time');

    // In extended support the date is the end of extended support; past every end, nothing is "late".
    await g.link('technology_projects', g.tech.db, await g.project('Migration', g.after));
    assert.equal(await state(g.keys.db1), 'late');
    await runner.query(`UPDATE technology_versions SET standard_support_end = $2, extended_support_end = $3 WHERE id = $1`, [g.versions.db1, addMonths(g.today, -2), addMonths(g.end, 6)]);
    assert.equal(await state(g.keys.db1), 'linked', 'before the end of extended support');
    await runner.query(`UPDATE technology_versions SET extended_support_end = $2 WHERE id = $1`, [g.versions.db1, addMonths(g.today, -1)]);
    const ended = (await g.read()).get(g.keys.db1)!;
    assert.deepEqual([ended.state, ended.project_state], ['out_of_support', 'linked']);
  });
}

async function testFilter() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosp-filter');
    await g.link('application_projects', g.app, await g.project('In time', g.before));
    await g.link('asset_projects', g.assets.host, await g.project('Late', g.after));
    const keys = async (project: unknown) => Array.from((await g.read({ project })).keys()).sort();
    const none = [g.keys.db1, g.keys.db2, g.keys.os];
    assert.deepEqual(await keys('none'), [...none].sort());
    assert.deepEqual(await keys('late'), [g.keys.host]);
    assert.deepEqual(await keys('none,late'), [...none, g.keys.host].sort());
    assert.equal((await keys('')).length, 5, 'empty: every deadline');
    await assert.rejects(g.read({ project: 'linked' }), /project must be one of none, late/);
    await assert.rejects(g.read({ project: 'none,none' }), /project names a value twice/);
    await assert.rejects(g.read({ project: ['none'] }), /project must be given once/);
  });
}

/** Without the read of every project, nothing says "no project": null, and no filter. */
async function testRights() {
  await inRolledBackTransaction(async (runner) => {
    const tag = 'eosp-rights';
    const g = await seed(runner, tag);
    await g.link('application_projects', g.app, await g.project('Hidden', g.after));
    const user = async (roleName: string) => {
      const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [g.tenantId, roleName]);
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'portfolio_projects', 'reader')`, [g.tenantId, role]);
      return one(runner,
        `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Bea', 'Reader', $3, 'enabled') RETURNING id`,
        [g.tenantId, role, `${roleName.toLowerCase().replace(/ /g, '-')}.${tag}@example.invalid`]);
    };
    const reader = await user('Report reader');
    const contributor = await user('Business Contributor');
    const controller = new EndOfSupportController(service());
    const get = (userId: string, permissions: Record<string, string>, query: Record<string, unknown> = {}) => controller.deadlines(query, {
      manager: runner.manager, tenantId: g.tenantId, userId, isAdmin: false, permissions: { infrastructure: 'reader', applications: 'reader', ...permissions },
    } as any);

    const full = await get(reader, { portfolio_projects: 'reader' });
    assert.equal(full.projects_visible, true);
    assert.deepEqual(names(full.items.find((row) => row.key === g.keys.app)), ['Hidden']);
    for (const [label, hidden] of [
      ['without the right on projects', () => get(reader, {})],
      ['limited to their participations', () => get(contributor, { portfolio_projects: 'reader' })],
    ] as const) {
      const report = await hidden();
      assert.equal(report.projects_visible, false, label);
      assert.ok(report.items.length > 0 && report.items.every((row) => row.projects === null && row.project_state === null), `${label}: null, never "none"`);
    }
    await assert.rejects(get(reader, {}, { project: 'none' }), /right to read every project/);
    await assert.rejects(get(contributor, { portfolio_projects: 'reader' }, { project: 'none' }), /right to read every project/);
  });
}

/** The file: the project columns last, the filter named on the Parameters sheet; neither without the read of every project. */
async function testExport() {
  await inRolledBackTransaction(async (runner) => {
    const g = await seed(runner, 'eosp-export');
    await g.link('application_projects', g.app, await g.project('Second', null));
    await g.link('application_projects', g.app, await g.project('First', g.before));
    await g.link('asset_projects', g.assets.host, await g.project('Late', g.after));
    const opts = { manager: runner.manager, tenantId: g.tenantId };
    const exp = await service().exportTable({ list: 'deadlines' }, 'en', opts, ALL, true);
    const [table] = exp.tables;
    assert.deepEqual(table.columns.slice(-4).map((column) => [column.header, column.kind]), [
      ['Project references', 'text'], ['Project names', 'text'], ['Earliest planned end', 'date'], ['Project state', 'text'],
    ]);
    const cells = (type: string) => table.rows.find((row) => row[0] === type)!.slice(-4);
    assert.deepEqual(cells('Application'), ['PRJ-2, PRJ-1', 'First, Second', { kind: 'date', iso: g.before }, 'Linked project']);
    assert.deepEqual(cells('Hardware'), ['PRJ-3', 'Late', { kind: 'date', iso: g.after }, 'Ends too late']);
    assert.deepEqual(cells('Technology'), ['', '', null, 'No project']);
    assert.deepEqual(exp.parameters[3], ['Project', 'All']);
    const file = writeReportExport(exp, { format: 'csv', language: 'en', timeZone: 'UTC', generatedAt: new Date('2026-12-25T10:00:00Z'), generatedBy: 'Probe' });
    assert.match(file.body.toString('utf8'), /Project references,Project names,Earliest planned end,Project state/);

    const both = await service().exportTable({ list: 'deadlines', project: 'none,late' }, 'fr', opts, ALL, true);
    assert.deepEqual(both.parameters[3], ['Projet', 'Aucun projet, Finit trop tard']);
    assert.equal(both.tables[0].rows.length, 4);
    assert.ok(both.tables[0].rows.every((row) => row[0] !== 'Application'), 'the filter applies');

    const hidden = await service().exportTable({ list: 'deadlines', project: '' }, 'en', opts, ALL);
    assert.ok(!hidden.tables[0].columns.some((column) => /project|planned/i.test(column.header)));
    assert.equal(hidden.tables[0].rows[0].length, hidden.tables[0].columns.length);
    assert.equal(hidden.parameters.length, 3);
    await assert.rejects(service().exportTable({ list: 'deadlines', project: 'none' }, 'en', opts, ALL), /right to read every project/);
    await assert.rejects(service().exportTable({ list: 'gaps', project: 'none' }, 'en', opts, ALL, true), /deadlines list only/);
  });
}

runSpecs('end-of-support-projects.integration.spec', [
  ['which projects a deadline shows', testWhichProjects],
  ['open projects only', testOpenProjectsOnly],
  ['ends too late', testEndsTooLate],
  ['project filter', testFilter],
  ['who reads the projects', testRights],
  ['export', testExport],
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
