// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { EndOfSupportActions1856820000000 } from '../1856820000000-end-of-support-actions';

// The table of the projects, requests and tasks attached to a deadline: what one row may name, what it never holds twice,
// its isolation, and the way back.

const migration = new EndOfSupportActions1856820000000();
const one = async (runner: QueryRunner, sql: string, params: unknown[]): Promise<string> => (await runner.query(sql, params))[0].id;

async function refused(runner: QueryRunner, sql: string, params: unknown[], code: string) {
  await runner.query('SAVEPOINT refused');
  await assert.rejects(runner.query(sql, params), (error: any) => (error.code ?? error.driverError?.code) === code);
  await runner.query('ROLLBACK TO SAVEPOINT refused');
}

async function workspace(runner: QueryRunner, slug: string) {
  const tenantId = await seedTenant(runner, slug);
  const project = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 1, 'Project') RETURNING id`, [tenantId]);
  const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name) VALUES ($1, 1, 'Request') RETURNING id`, [tenantId]);
  const task = await one(runner, `INSERT INTO tasks (tenant_id, item_number, title) VALUES ($1, 1, 'Task') RETURNING id`, [tenantId]);
  const technology = await one(runner, `INSERT INTO technologies (tenant_id, item_number, name) VALUES ($1, 1, 'Database') RETURNING id`, [tenantId]);
  const version = await one(runner, `INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, '1') RETURNING id`, [tenantId, technology]);
  const asset = await one(runner, `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'Host', 'physical_server', 'prod') RETURNING id`, [tenantId]);
  return { tenantId, project, request, task, version, asset };
}

async function testShape() {
  await inRolledBackTransaction(async (runner) => {
    await assertThrowawayConnection(runner.connection, 'end of support actions');
    const other = await workspace(runner, 'eosa-mig-b');
    const w = await workspace(runner, 'eosa-mig-a');
    const add = `INSERT INTO end_of_support_actions (tenant_id, project_id, technology_version_id, asset_id, asset_milestone) VALUES ($1, $2, $3, $4, $5)`;
    await runner.query(add, [w.tenantId, w.project, w.version, null, null]);
    await runner.query(add, [w.tenantId, w.project, null, w.asset, 'end_of_life']);
    await runner.query(add, [w.tenantId, w.project, null, w.asset, 'support_contract']);
    await refused(runner, add, [w.tenantId, w.project, w.version, null, null], '23505');
    await refused(runner, add, [w.tenantId, w.project, null, null, null], '23514');
    await refused(runner, add, [w.tenantId, w.project, w.version, w.asset, 'end_of_life'], '23514');
    await refused(runner, add, [w.tenantId, w.project, null, w.asset, null], '23514');
    await refused(runner, add, [w.tenantId, w.project, w.version, null, 'end_of_life'], '23514');
    await refused(runner, add, [w.tenantId, w.project, null, w.asset, 'other'], '23514');
    // One record per row, of any of the three families, once per deadline.
    const record = `INSERT INTO end_of_support_actions (tenant_id, project_id, request_id, task_id, technology_version_id) VALUES ($1, $2, $3, $4, $5)`;
    await runner.query(record, [w.tenantId, null, w.request, null, w.version]);
    await runner.query(record, [w.tenantId, null, null, w.task, w.version]);
    await refused(runner, record, [w.tenantId, null, w.request, null, w.version], '23505');
    await refused(runner, record, [w.tenantId, null, null, w.task, w.version], '23505');
    await refused(runner, record, [w.tenantId, null, null, null, w.version], '23514');
    await refused(runner, record, [w.tenantId, w.project, w.request, null, w.version], '23514');
    await refused(runner, record, [w.tenantId, null, other.request, null, w.version], '23503');
    await refused(runner, record, [w.tenantId, null, null, other.task, w.version], '23503');
    // The row goes with its record.
    await runner.query(`DELETE FROM tasks WHERE id = $1`, [w.task]);
    await runner.query(`DELETE FROM portfolio_requests WHERE id = $1`, [w.request]);
    assert.equal((await runner.query(`SELECT 1 FROM end_of_support_actions WHERE tenant_id = $1 AND project_id IS NULL`, [w.tenantId])).length, 0);
    // Neither side from another tenant, nor a row written into one.
    await refused(runner, add, [w.tenantId, other.project, w.version, null, null], '23503');
    await refused(runner, add, [w.tenantId, w.project, other.version, null, null], '23503');
    await refused(runner, add, [other.tenantId, other.project, other.version, null, null], '42501');
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.tenantId]);
    assert.equal((await runner.query(`SELECT 1 FROM end_of_support_actions`)).length, 0, 'another workspace reads none');
  });
}

async function testAgainAndBack() {
  await inRolledBackTransaction(async (runner) => {
    await assertThrowawayConnection(runner.connection, 'end of support actions');
    const w = await workspace(runner, 'eosa-mig-c');
    await runner.query(`INSERT INTO end_of_support_actions (tenant_id, project_id, technology_version_id) VALUES ($1, $2, $3)`, [w.tenantId, w.project, w.version]);
    await migration.up(runner);
    assert.equal((await runner.query(`SELECT 1 FROM end_of_support_actions`)).length, 1, 'a second run keeps the rows');
    await migration.down(runner);
    assert.equal((await runner.query(`SELECT to_regclass('end_of_support_actions') AS name`))[0].name, null);
    await migration.up(runner);
    const [{ secured }] = await runner.query(
      `SELECT relrowsecurity AND relforcerowsecurity AS secured FROM pg_class WHERE oid = 'end_of_support_actions'::regclass`);
    assert.equal(secured, true);
  });
}

assertThrowawayDatabase('end of support actions');
void runSpecs('end-of-support-actions migration', [
  ['what a row may hold', testShape],
  ['run again and back', testAgainAndBack],
]);
