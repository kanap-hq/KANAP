// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceJobs1856770000000 as Migration } from '../1856770000000-interface-jobs';
import { insert, reject, restoreFlowValues, seed, setTenant } from './interface-instances.fixtures';

// Migration 1856770000000: each flow keeps, on its job, every technical value it showed. A released version gives
// each flow its own job; a development one shares the job of a name and a place. One difference and nothing is changed.

const migration = new Migration();
type World = Awaited<ReturnType<typeof world>>;
type Row = Record<string, unknown>;
const COLUMNS = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'authentication_mode', 'monitoring_url', 'env_notes',
  'integration_tool_application_id', 'produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id', 'trigger_type', 'integration_pattern'];

/** Three flows of the seed (`directBinding`, `first`, `last`), more flows of the same legs, a server and two applications outside the flows. */
async function world(runner: QueryRunner) {
  const w = await seed(runner);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [w.tenantId, ...args]);
  const run = (sql: string, ...args: unknown[]) => runner.query(sql, [w.tenantId, ...args]);
  await run("UPDATE interface_legs SET trigger_type = 'scheduled', integration_pattern = 'etl_batch', data_format = 'json', job_name = NULL WHERE tenant_id = $1");
  await run('UPDATE interface_bindings SET env_notes = NULL WHERE tenant_id = $1');
  const server = await one("INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1,'Batch','vm','prod')");
  const tool = await one("INSERT INTO applications (tenant_id, name) VALUES ($1,'Scheduler')");
  /** One more flow of a leg of `via`, in an instance of its own; `values`: its technical columns. */
  const flow = async (leg: string, values: Record<string, string | null> = {}, day = '2005-01-01') => {
    const instance = await one("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1,$2,'prod','active')", w.via);
    const [from, to] = leg === w.load ? [w.hubDeployment, w.targetDeployment] : [w.sourceDeployment, w.hubDeployment];
    const fields = Object.keys(values);
    return one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id,
      target_instance_id, status, created_at, updated_at${fields.map((field) => `, ${field}`).join('')})
      VALUES ($1,$2,$3,$4,'prod',$5,$6,'active',$7,$7${fields.map((_, index) => `, $${index + 8}`).join('')})`,
    w.via, instance, leg, from, to, day, ...Object.values(values));
  };
  const set = (id: string, values: Record<string, string | null>) => run(
    `UPDATE interface_bindings SET ${Object.keys(values).map((field, index) => `${field} = $${index + 3}`).join(', ')} WHERE tenant_id = $1 AND id = $2`,
    id, ...Object.values(values));
  return { ...w, server, tool, flow, set, run };
}

async function run(runner: QueryRunner) {
  await setTenant(runner, '');
  const lines: string[] = [];
  const { log, error } = console;
  console.log = console.error = (line: string) => lines.push(line);
  try {
    await migration.up(runner);
  } finally {
    Object.assign(console, { log, error });
  }
  return lines;
}

/** The jobs of each flow, in order, with what the flow itself keeps. */
async function read(runner: QueryRunner, w: World) {
  await setTenant(runner, w.tenantId);
  const flows: Row[] = await runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 ORDER BY id', [w.tenantId]);
  const jobs: Row[] = await runner.query(`SELECT c.binding_id, c.interface_id, c.position, j.* FROM interface_binding_jobs c
    JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id WHERE c.tenant_id = $1 ORDER BY c.binding_id, c.position`, [w.tenantId]);
  return { flows, jobs, of: (id: string) => jobs.filter((job) => job.binding_id === id) };
}

const job = (values: Row) => ({ name: null, runner_instance_id: null, runner_asset_id: null, roles: [], trigger_type: 'scheduled', trigger_details: null,
  integration_pattern: 'etl_batch', data_format: 'json', authentication_mode: null, monitoring_url: null, source_addresses: null, target_addresses: null,
  notes: null, ...values });
const values = (row: Row) => {
  const { id, tenant_id, binding_id, interface_id, position, created_at, updated_at, ...rest } = row;
  return rest;
};

const protection = async (runner: QueryRunner) => {
  const [{ open }] = await runner.query(`SELECT array_agg(relname::text) AS open FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('interface_legs','interface_bindings','interfaces','applications','app_instances','interface_jobs','interface_binding_jobs',
      'interface_job_messages') AND NOT (relrowsecurity AND relforcerowsecurity)`);
  assert.equal(open, null, 'every table is protected');
};

/** What a released version could hold: no place, and values that a flow reads from its leg. */
async function released(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'interface jobs');
  await restoreFlowValues(runner);
  const worlds = [await world(runner), await world(runner)];
  const seeded = new Map<World, Record<string, string>>();
  const before = new Map<World, Row[]>();
  for (const w of worlds) {
    await setTenant(runner, w.tenantId);
    // The leg of the direct flow names its job and its format; the flow has none of its own.
    await w.run("UPDATE interface_legs SET job_name = 'Night', data_format = 'csv', trigger_type = '', integration_pattern = 'api_sync' WHERE tenant_id = $1 AND id = $2", w.directLeg);
    await w.set(w.first, { source_endpoint: ' /in ', target_endpoint: '/out\n\n/out2\r\n/out', trigger_details: '{"cron":"0 4 * * *"}', env_job_name: ' Load ',
      authentication_mode: 'service_account', monitoring_url: 'https://watch.example', env_notes: 'Kept\n  as is', integration_tool_application_id: w.hub });
    // The second workspace labels its loading.
    if (w === worlds[1]) await w.run("UPDATE interface_legs SET flow_label = 'Orders', target_application_id = $3, sources_confirmed = true WHERE tenant_id = $1 AND id = $2", w.load, w.target);
    const ids = {
      bare: await w.flow(w.extract, { env_job_name: '  ', source_endpoint: '', integration_tool_application_id: w.hub }),
      sameName: await w.flow(w.extract, { env_job_name: 'Load' }),
      noName: await w.flow(w.load, { target_endpoint: 'sftp://drop' }),
      outside: await w.flow(w.load, { integration_tool_application_id: w.tool }),
      outsideNotes: await w.flow(w.load, { env_job_name: 'Send', env_notes: 'Call first', integration_tool_application_id: w.tool }),
      ownFormat: await w.flow(w.extract, { produced_format: 'xml' }),
      legFormat: await w.flow(w.extract, { produced_format: 'json', trigger_type: 'scheduled', integration_pattern: 'etl_batch' }),
      ownTrigger: await w.flow(w.extract, { trigger_type: 'manual' }),
    };
    seeded.set(w, ids);
    before.set(w, (await runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 ORDER BY id', [w.tenantId])));
  }

  const lines = await run(runner);
  await protection(runner);
  for (const w of worlds) {
    const ids = seeded.get(w)!, now = await read(runner, w);
    const only = (id: string) => {
      const found = now.of(id);
      assert.equal(found.length, 1);
      assert.equal(found[0].position, 0);
      return found[0];
    };
    const kept = before.get(w)!.map((row) => Object.fromEntries(Object.entries(row).filter(([field]) => !COLUMNS.includes(field))));
    assert.deepEqual(now.flows, kept, 'a flow keeps the rest of its row, dates included');
    assert.deepEqual(values(only(w.directBinding)), job({ name: 'Night', data_format: 'csv', trigger_type: null, integration_pattern: 'api_sync' }), 'the values of the leg');
    assert.deepEqual(values(only(w.first)), job({ name: 'Load', roles: ['extract'], source_addresses: '/in', target_addresses: '/out\n/out2',
      trigger_details: '{"cron":"0 4 * * *"}', authentication_mode: 'service_account', monitoring_url: 'https://watch.example', notes: 'Kept\n  as is' }));
    const dated = before.get(w)!.find((row) => row.id === w.first)!;
    assert.deepEqual([only(w.first).created_at, only(w.first).updated_at], [dated.created_at, dated.updated_at]);
    assert.notEqual(only(ids.sameName).id, only(w.first).id, 'a name without a place shares nothing');
    const loading = w === worlds[1] ? 'Orders' : 'Hub → Target';
    assert.deepEqual(values(only(ids.noName)), job({ name: loading, roles: ['load'], target_addresses: 'sftp://drop' }), 'the name of the flow');
    assert.deepEqual(values(only(ids.outside)), job({ name: loading, roles: ['load'], notes: 'Integration tool: Scheduler' }));
    assert.deepEqual(values(only(ids.outsideNotes)), job({ name: 'Send', roles: ['load'], notes: 'Call first\nIntegration tool: Scheduler' }));
    assert.deepEqual(values(only(ids.ownFormat)), job({ name: 'Source → Hub', roles: ['extract'], data_format: 'xml' }));
    assert.deepEqual(values(only(ids.ownTrigger)), job({ name: 'Source → Hub', roles: ['extract'], trigger_type: 'manual' }));
    // Trigger, pattern and format as the leg has them, and a tool at an end of the flow, are no job.
    for (const id of [w.last, ids.bare, ids.legFormat]) assert.deepEqual(now.of(id), []);
    assert.deepEqual(await runner.query('SELECT * FROM interface_job_messages WHERE tenant_id = $1', [w.tenantId]), [], 'no message is linked');
  }
  assert.ok(!lines.some((line) => /\/in|\/out|sftp|watch\.example/.test(line)), 'the log holds no address');
  const [{ left }] = await runner.query("SELECT count(*)::int AS left FROM information_schema.columns WHERE table_name = 'interface_bindings' AND column_name = ANY($1)", [COLUMNS]);
  assert.equal(left, 0);

  const after = [];
  for (const w of worlds) after.push(await read(runner, w));
  assert.deepEqual(await run(runner), ['[Migration] InterfaceJobs: already done']);
  for (const [index, w] of worlds.entries()) {
    const again = await read(runner, w);
    assert.deepEqual([again.flows, again.jobs], [after[index].flows, after[index].jobs], 'a second run changes nothing');
  }
  await assert.rejects(migration.down(), /restore the backup/);
  await lifecycle(runner, worlds[0], worlds[1], seeded.get(worlds[0])!);
}

/** The rules the tables keep by themselves: one job per name and place, no job without a flow, no tenant crossed. */
async function lifecycle(runner: QueryRunner, w: World, other: World, ids: Record<string, string>) {
  const foreign = (await read(runner, other)).of(other.first)[0].id;
  const now = await read(runner, w);
  const [first, sameName] = [now.of(w.first)[0], now.of(ids.sameName)[0]];
  const link = 'INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position) VALUES ($1,$2,$3,$4,1)';
  await reject(runner, link, [w.tenantId, w.via, w.last, foreign]);
  await reject(runner, link, [w.tenantId, w.direct, w.last, first.id]);
  await reject(runner, link, [w.tenantId, w.via, w.first, first.id], '23505');
  await reject(runner, "INSERT INTO interface_jobs (tenant_id, name) VALUES ($1, ' x')", [w.tenantId], '23514');
  await reject(runner, "INSERT INTO interface_jobs (tenant_id, name, roles) VALUES ($1, 'x', '{direct}')", [w.tenantId], '23514');
  await w.run('UPDATE interface_jobs SET runner_instance_id = $3 WHERE tenant_id = $1 AND id = $2', first.id, w.hubDeployment);
  await reject(runner, 'UPDATE interface_jobs SET name = $3, runner_instance_id = $4 WHERE tenant_id = $1 AND id = $2',
    [w.tenantId, sameName.id, 'LOAD', w.hubDeployment], '23505');
  await reject(runner, 'UPDATE interface_jobs SET runner_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [w.tenantId, first.id, w.server], '23514');

  const alive = async (id: unknown) => (await runner.query('SELECT count(*)::int AS n FROM interface_jobs WHERE tenant_id = $1 AND id = $2', [w.tenantId, id]))[0].n;
  const messages = async () => (await runner.query('SELECT job_id FROM interface_job_messages WHERE tenant_id = $1', [w.tenantId])).length;
  await runner.query(link, [w.tenantId, w.via, w.last, first.id]);
  await runner.query('INSERT INTO interface_job_messages (tenant_id, interface_id, job_id, mapping_set_id) VALUES ($1,$2,$3,$4)', [w.tenantId, w.via, first.id, w.mapping]);
  const drop = (binding: string) => w.run('DELETE FROM interface_binding_jobs WHERE tenant_id = $1 AND binding_id = $2', binding);
  await drop(w.first);
  assert.deepEqual([await alive(first.id), await messages()], [1, 1], 'another flow of the interface carries it');
  await w.run('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', w.last);
  assert.deepEqual([await alive(first.id), await messages()], [0, 0], 'the job goes with its last flow, with its links');
  await runner.query('DELETE FROM interfaces WHERE tenant_id = $1', [w.tenantId]);
  const [{ n }] = await runner.query('SELECT count(*)::int AS n FROM interface_jobs WHERE tenant_id = $1', [w.tenantId]);
  assert.equal(n, 0, 'no job outlives the interfaces');
}

/** Flows of a development version: the same name at the same place is one job. */
async function shared(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'interface jobs');
  await restoreFlowValues(runner);
  const w = await world(runner), other = await world(runner);
  await setTenant(runner, w.tenantId);
  const placed = { env_job_name: 'EXPORT', job_runner_instance_id: w.hubDeployment };
  await w.set(w.first, { ...placed, source_endpoint: '/a\n/b', target_endpoint: '/x', trigger_type: 'scheduled' });
  const late = await w.flow(w.load, { ...placed, source_endpoint: '/c\n/a' });
  const none = await w.flow(w.extract, placed, '2004-01-01');
  const elsewhere = await w.flow(w.extract, { env_job_name: 'EXPORT', job_runner_asset_id: w.server, env_notes: 'Other place' });
  await setTenant(runner, other.tenantId);
  await other.set(other.first, { env_job_name: 'EXPORT', job_runner_instance_id: other.hubDeployment, env_notes: 'Other workspace' });

  await setTenant(runner, w.tenantId);
  // Names with a blank at an end, as an old rename could store, and flows whose two deployments are gone.
  await w.run("UPDATE applications SET name = ' ' || name WHERE tenant_id = $1");
  const nowhere = await w.flow(w.load, { target_endpoint: '/nowhere' });
  await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_source, DROP CONSTRAINT fk_interface_bindings_target');
  const gone = [randomUUID(), randomUUID()];
  await w.run('UPDATE interface_bindings SET source_instance_id = $3, target_instance_id = $4 WHERE tenant_id = $1 AND id = $2', nowhere, ...gone);
  const blank = await w.flow(w.load, { target_endpoint: '/blank' });

  const lines = await run(runner);
  const now = await read(runner, w);
  assert.equal(now.of(blank)[0].name, 'Hub →  Target');
  const [{ name: owner }] = await w.run('SELECT i.name FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2', w.via);
  assert.equal(now.of(nowhere)[0].name, owner, 'the interface, for a flow that names nothing');
  const ids = [w.first, none, late].map((id) => now.of(id)[0]?.id);
  assert.equal(new Set(ids).size, 1, 'one job for the three flows');
  const [one] = now.of(w.first);
  const dates = now.flows.filter((row) => [w.first, none, late].includes(row.id as string));
  const at = (field: string) => dates.map((row) => +(row[field] as Date));
  assert.deepEqual([+(one.created_at as Date), +(one.updated_at as Date)], [Math.min(...at('created_at')), Math.max(...at('updated_at'))]);
  const { source_addresses, ...rest } = values(one);
  assert.deepEqual(rest, (({ source_addresses: _, ...expected }) => expected)(job({ name: 'EXPORT', runner_instance_id: w.hubDeployment, roles: ['extract', 'load'], target_addresses: '/x' })));
  assert.deepEqual(String(source_addresses).split('\n').sort(), ['/a', '/b', '/c'], 'each address once');
  assert.deepEqual(values(now.of(elsewhere)[0]), job({ name: 'EXPORT', runner_asset_id: w.server, roles: ['extract'], notes: 'Other place' }));
  assert.equal((await read(runner, other)).of(other.first)[0].notes, 'Other workspace');
  assert.ok(lines.includes(`[Migration] InterfaceJobs: tenant ${w.tenantId}: "EXPORT" is one job for 3 flows`));
}

/** What cannot be moved without a loss stops the upgrade, and so does each value lost on the way. */
async function refusals(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'interface jobs');
  await restoreFlowValues(runner);
  const w = await world(runner);
  await setTenant(runner, w.tenantId);
  const placed = { env_job_name: 'EXPORT', job_runner_instance_id: w.hubDeployment };
  await w.set(w.first, { ...placed, source_endpoint: '/a', env_notes: 'Kept' });
  const twin = await w.flow(w.extract, { ...placed, env_notes: 'Kept' });
  const state = async () => {
    await setTenant(runner, w.tenantId);
    return runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 ORDER BY id', [w.tenantId]);
  };
  const before = await state();
  const attempt = async (prepare: () => Promise<unknown>, message: RegExp, said?: RegExp) => {
    await setTenant(runner, w.tenantId);
    await runner.query('SAVEPOINT refused');
    await prepare();
    await setTenant(runner, '');
    const lines: string[] = [];
    const { log, error } = console;
    console.log = console.error = (line: string) => lines.push(line);
    try {
      await assert.rejects(migration.up(runner), message);
    } finally {
      Object.assign(console, { log, error });
    }
    if (said) assert.match(lines.join('\n'), said);
    await runner.query('ROLLBACK TO SAVEPOINT refused');
    assert.deepEqual(await state(), before);
  };
  const cannot = /cannot be moved without losing a value/;
  const pair = [w.first, twin].sort().map((id) => `INT-\\d+ ${id}`).join(', ');
  for (const [column, value, name] of [['env_notes', 'Other', 'notes'], ['env_notes', null, 'notes'], ['authentication_mode', 'certificate', 'authentication_mode'],
    ['monitoring_url', 'https://watch.example', 'monitoring_url'], ['trigger_details', 'hourly', 'trigger_details'], ['trigger_type', 'manual', 'trigger_type'],
    ['integration_pattern', 'api_sync', 'integration_pattern'], ['produced_format', 'xml', 'data_format'], ['env_job_name', 'Export', 'name'],
    ['integration_tool_application_id', w.tool, 'notes']] as const) {
    await attempt(() => w.set(twin, { [column]: value }), cannot, new RegExp(`has different values \\(${name}\\), flows ${pair}`));
  }
  await attempt(() => w.set(twin, { result_name: 'orders.csv' }), cannot, new RegExp(`a result name has no place any more, flows INT-\\d+ ${twin}`));
  await attempt(() => w.set(twin, { env_job_name: null }), cannot, new RegExp(`a job without a name has a place, flows INT-\\d+ ${twin}`));

  // A value lost while it is copied, once the new tables are there.
  const lost = /would not keep the values they show\. Nothing was changed/;
  for (const [table, action] of [
    ['interface_jobs', "NEW.source_addresses := '/elsewhere'"], ['interface_jobs', "NEW.source_addresses := '/a' || chr(10) || '/b', NEW.notes := NULL"],
    ['interface_jobs', 'NEW.trigger_type := NULL'], ['interface_jobs', "NEW.roles := '{}'"], ['interface_jobs', 'NEW.runner_instance_id := NULL'],
    ['interface_binding_jobs', 'RETURN NULL'],
  ] as const) {
    await attempt(async () => {
      const create = (migration as unknown as { create: (r: QueryRunner) => Promise<void> }).create.bind(migration);
      Object.assign(migration, { create: async (r: QueryRunner) => {
        await create(r);
        await r.query(`CREATE FUNCTION zz_spoil() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${action.replace(', NEW', '; NEW')}; RETURN NEW; END $$;
          CREATE TRIGGER zz_spoil BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION zz_spoil()`);
      } });
    }, lost);
    delete (migration as unknown as { create?: unknown }).create;
  }
  await attempt(() => runner.query('ALTER TABLE interface_bindings DROP COLUMN result_name'), /only partly there/);
}

assertThrowawayDatabase('interface jobs');
void runSpecs('Interface jobs', [
  ['a released version: one job per flow, the values of its leg, replay, two tenants and the life of a job', () => inRolledBackTransaction(released)],
  ['a development version: one job for the same name at the same place', () => inRolledBackTransaction(shared)],
  ['a difference, or a lost value, cancels everything', () => inRolledBackTransaction(refusals)],
]);
