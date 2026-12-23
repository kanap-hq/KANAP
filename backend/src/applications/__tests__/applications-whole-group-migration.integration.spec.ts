// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { ApplicationsWholeGroupDefault1856750000000 } from '../../migrations/1856750000000-applications-whole-group-default';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * Migration 1856750000000, in a rolled-back transaction: the applications without a company become
 * used by the whole group, with one row per company of their own tenant; the others do not change;
 * no modification date moves; a tenant without a company keeps the flag alone, and its first company
 * joins; rerun, nothing changes. Then the trigger of a new application of the whole group.
 */

const id = async (runner: QueryRunner, sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
const inTenant = (runner: QueryRunner, tenant: string) => runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
const company = (runner: QueryRunner, tenant: string, name: string) =>
  id(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenant, name]);
const application = (runner: QueryRunner, tenant: string, name: string, wholeGroup = false) =>
  id(runner, `INSERT INTO applications (tenant_id, name, all_companies, updated_at) VALUES ($1, $2, $3, '2026-01-02T03:04:05Z') RETURNING id`, [tenant, name, wholeGroup]);
const link = (runner: QueryRunner, tenant: string, app: string, companyId: string) =>
  runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenant, app, companyId]);

async function stateOf(runner: QueryRunner, tenant: string, app: string) {
  await inTenant(runner, tenant);
  const [row] = await runner.query(`SELECT all_companies, updated_at FROM applications WHERE tenant_id = $1 AND id = $2`, [tenant, app]);
  const links = await runner.query(`SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`, [tenant, app]);
  return { all: row.all_companies, companies: links.map((l: { id: string }) => l.id).sort(), at: new Date(row.updated_at).toISOString() };
}

async function migrate(runner: QueryRunner): Promise<string[]> {
  const logged: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    // Migrations run without a tenant.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await new ApplicationsWholeGroupDefault1856750000000().up(runner);
  } finally {
    console.log = log;
  }
  return logged.filter((line) => line.includes('ApplicationsWholeGroupDefault'));
}

async function testRepair() {
  await inRolledBackTransaction(async (runner) => {
    const at = '2026-01-02T03:04:05.000Z';
    const mine = await seedTenant(runner, 'whole-group-mine');
    await inTenant(runner, mine);
    const [north, south] = [await company(runner, mine, 'North'), await company(runner, mine, 'South')];
    const [none, chosen] = [await application(runner, mine, 'None'), await application(runner, mine, 'Chosen')];
    await link(runner, mine, chosen, north);
    const incomplete = await application(runner, mine, 'Incomplete', true);
    await runner.query(`DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id = $3`, [mine, incomplete, south]);
    const other = await seedTenant(runner, 'whole-group-other');
    await inTenant(runner, other);
    const west = await company(runner, other, 'West');
    const otherNone = await application(runner, other, 'Other none');
    const empty = await seedTenant(runner, 'whole-group-empty');
    await inTenant(runner, empty);
    const alone = await application(runner, empty, 'Alone');

    const logged = await migrate(runner);
    assert.ok(logged.some((line) => /[1-9]\d* application\(s\) without a company/.test(line)), logged.join('\n'));
    assert.deepEqual(await stateOf(runner, mine, none), { all: true, companies: [north, south].sort(), at }, 'the whole group, its date kept');
    assert.deepEqual(await stateOf(runner, mine, chosen), { all: false, companies: [north], at }, 'an application with a company does not change');
    assert.deepEqual(await stateOf(runner, mine, incomplete), { all: true, companies: [north, south].sort(), at }, 'a missing row is added');
    assert.deepEqual(await stateOf(runner, other, otherNone), { all: true, companies: [west], at }, 'the companies of its own tenant');
    assert.deepEqual(await stateOf(runner, empty, alone), { all: true, companies: [], at }, 'a tenant without a company');

    assert.deepEqual(await migrate(runner), [], 'rerun, nothing to do');
    assert.deepEqual(await stateOf(runner, mine, chosen), { all: false, companies: [north], at });

    await inTenant(runner, empty);
    const first = await company(runner, empty, 'First');
    assert.deepEqual((await stateOf(runner, empty, alone)).companies, [first], 'its first company joins');

    const security = await runner.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid IN ('applications'::regclass, 'application_companies'::regclass, 'companies'::regclass)`);
    assert.equal(security.length, 3);
    for (const row of security) assert.ok(row.relrowsecurity && row.relforcerowsecurity, `${row.relname}: RLS back on and forced`);
    const resting = await runner.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'applications'::regclass AND NOT tgisinternal AND tgenabled <> 'O'`);
    assert.deepEqual(resting, [], 'the triggers of applications are back');
  });
}

async function testANewApplicationOfTheWholeGroup() {
  await inRolledBackTransaction(async (runner) => {
    const other = await seedTenant(runner, 'whole-group-stranger');
    await inTenant(runner, other);
    await company(runner, other, 'Stranger');
    const mine = await seedTenant(runner, 'whole-group-new');
    await inTenant(runner, mine);
    const north = await company(runner, mine, 'North');
    assert.deepEqual((await stateOf(runner, mine, await application(runner, mine, 'Group', true))).companies, [north], 'every company of its tenant, no other');
    assert.deepEqual((await stateOf(runner, mine, await application(runner, mine, 'Chosen'))).companies, [], 'none without the flag');
  });
}

runSpecs('applications-whole-group-migration.integration.spec', [
  ['repair', testRepair],
  ['a new application of the whole group', testANewApplicationOfTheWholeGroup],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
