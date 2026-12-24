// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceSharedDefinitionsRemoved1856760000000 as Migration } from '../1856760000000-interface-shared-definitions-removed';
import { insert, prepareSharing, restoreSharedDefinitions, setTenant, SHARE } from './interface-instances.fixtures';

// Migration 1856760000000: a flow keeps every value and every network link it showed through a half-interface or
// a shared configuration, in two tenants that do not see each other; one difference and nothing is changed.

const migration = new Migration();
type World = Awaited<ReturnType<typeof world>>;

/**
 * A half-interface used by the extraction of `via`, whose middleware is not named though the interface declares
 * two and is not marked as one any more; a configuration shared by its production and qa usages, with two links; another one nobody uses, which
 * alone links a connection; a private usage under the same half-interface, with its own link.
 * `origin: false`: the shared configuration was made from a usage, without a half-interface.
 */
async function world(runner: QueryRunner, { origin = true } = {}) {
  const w = await prepareSharing(runner);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [w.tenantId, ...args]);
  const run = (sql: string, ...args: unknown[]) => runner.query(sql, [w.tenantId, ...args]);
  await run(`UPDATE interface_shared_legs SET job_name = 'Half job', updated_at = '2003-01-01' WHERE tenant_id = $1 AND id = $2`, w.leg);
  await run('UPDATE interface_legs SET source_application_id = $3 WHERE tenant_id = $1 AND id = $2', w.extract, w.source);
  const second = await one("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Second hub')");
  await run('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1,$2,$3)', w.via, second);
  const server = await one("INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1,'Batch','vm','prod')");
  await run(`UPDATE interface_shared_configs SET source_endpoint = '/in', target_endpoint = '/out', trigger_details = '{"cron":"0 4 * * *"}',
    env_job_name = NULL, produced_format = 'csv', result_name = 'orders.csv', authentication_mode = 'service_account', monitoring_url = 'https://watch.example',
    env_notes = 'Kept', integration_tool_application_id = $3, job_runner_asset_id = $4 WHERE tenant_id = $1 AND id = $2`, w.shared, w.hub, server);
  await run('UPDATE interface_connection_links SET interface_binding_id = NULL, shared_config_id = $2 WHERE tenant_id = $1', w.shared);
  await run(SHARE.replace('status = NULL', "status = 'paused'"), w.first, w.leg, w.shared);
  const usage = (instance: string, environment: string) => one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id,
    interface_leg_id, environment, source_instance_id, target_instance_id, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'active')`,
  w.via, instance, w.extract, environment, w.sourceDeployment, w.hubDeployment);
  const qaUsage = await usage(w.qa, 'qa');
  await run(SHARE.replace('status = NULL', "status = 'active'"), qaUsage, w.leg, w.shared);
  const testInstance = await one("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1,$2,'test','active')", w.via);
  const privateUsage = await usage(testInstance, 'test');
  await run("UPDATE interface_bindings SET env_job_name = 'Own job' WHERE tenant_id = $1 AND id = $2", privateUsage);
  await run('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, notes) VALUES ($1,$2,$3,$4)',
    privateUsage, w.network, 'Own');
  const alone = await one("INSERT INTO connections (tenant_id, name, topology, risk_mode) VALUES ($1,'Alone','server_to_server','derived')");
  await run("UPDATE connections SET risk_mode = 'derived' WHERE tenant_id = $1 AND id = $2", w.network);
  await run('INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1,$2,$3)', w.parallel, alone);
  if (!origin) await run('UPDATE interface_shared_configs SET shared_leg_id = NULL WHERE tenant_id = $1 AND id = $2', w.shared);
  return { ...w, second, server, qaUsage, privateUsage, alone };
}

const read = async (runner: QueryRunner, w: World) => {
  await setTenant(runner, w.tenantId);
  const rows = (sql: string): Promise<Array<Record<string, unknown> & { id: string }>> => runner.query(sql, [w.tenantId]);
  return {
    legs: await rows(`SELECT id, trigger_type, integration_pattern, data_format, job_name, from_relay_id, to_relay_id, updated_at
      FROM interface_legs WHERE tenant_id = $1 ORDER BY id`),
    bindings: await rows('SELECT * FROM interface_bindings WHERE tenant_id = $1 ORDER BY id'),
    links: await rows('SELECT interface_binding_id AS usage, connection_id AS connection, notes FROM interface_connection_links WHERE tenant_id = $1 ORDER BY 1, 3'),
  };
};
const byId = <T extends { id: string }>(rows: T[], id: string) => rows.find((row) => row.id === id)!;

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

const protection = async (runner: QueryRunner) => {
  const [{ open }] = await runner.query(`SELECT array_agg(relname::text) AS open FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('interface_legs','interface_bindings','interface_connection_links','connections','applications','app_instances',
      'interface_middleware_applications','interface_shared_configs','interface_shared_legs') AND NOT (relrowsecurity AND relforcerowsecurity)`);
  assert.equal(open, null, 'every table is protected again');
};

async function upgrade(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'shared definitions removed');
  await restoreSharedDefinitions(runner);
  const worlds = [await world(runner), await world(runner, { origin: false })];
  const before = new Map<World, Awaited<ReturnType<typeof read>>>();
  for (const w of worlds) before.set(w, await read(runner, w));

  const lines = await run(runner);
  await protection(runner);
  for (const w of worlds) {
    const old = before.get(w)!, now = await read(runner, w);
    // The leg took its four values and its middleware from the half-interface; the other legs do not move.
    assert.deepEqual(byId(now.legs, w.extract), { ...byId(old.legs, w.extract), trigger_type: 'scheduled', integration_pattern: 'etl_batch',
      data_format: 'json', job_name: 'Half job', to_relay_id: w.hub });
    for (const id of [w.directLeg, w.transform, w.load]) assert.deepEqual(byId(now.legs, id), byId(old.legs, id));
    const shared = { source_endpoint: '/in', target_endpoint: '/out', trigger_details: '{"cron":"0 4 * * *"}', env_job_name: null, produced_format: 'csv',
      result_name: 'orders.csv', authentication_mode: 'service_account', monitoring_url: 'https://watch.example', env_notes: 'Kept',
      integration_tool_application_id: w.hub, job_runner_instance_id: null, job_runner_asset_id: w.server };
    const without = ({ shared_config_id, shared_leg_id, is_private, config_leg_type, ...row }: Record<string, unknown>) => row;
    for (const id of [w.first, w.qaUsage]) assert.deepEqual(byId(now.bindings, id), { ...without(byId(old.bindings, id)), ...shared });
    for (const id of [w.last, w.directBinding, w.privateUsage]) assert.deepEqual(byId(now.bindings, id), without(byId(old.bindings, id)));
    assert.deepEqual([byId(now.bindings, w.first).status, byId(now.bindings, w.qaUsage).status], ['paused', 'active'], 'a status was already its own');
    const links = [[w.first, w.network, 'Primary'], [w.first, w.backup, 'Fallback'], [w.qaUsage, w.network, 'Primary'],
      [w.qaUsage, w.backup, 'Fallback'], [w.privateUsage, w.network, 'Own']];
    const key = (row: unknown[]) => row.join('|');
    assert.deepEqual(now.links.map((row) => key([row.usage, row.connection, row.notes])).sort(), links.map(key).sort());
    assert.deepEqual(await runner.query('SELECT id, risk_mode FROM connections WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY name',
      [w.tenantId, [w.alone, w.network]]), [{ id: w.alone, risk_mode: 'manual' }, { id: w.network, risk_mode: 'derived' }]);
    const said = lines.filter((line) => line.includes(`tenant ${w.tenantId}`)).join('\n');
    assert.match(said, new RegExp(`unused configuration ${w.parallel} removed \\(extract, Source to Hub, job not set, 1 network link`));
    assert.match(said, new RegExp(`unused configuration ${w.otherConfig} removed`));
    assert.doesNotMatch(said, new RegExp(`unused configuration ${w.shared}`));
    assert.match(said, new RegExp(`half-interface ${w.leg} removed \\(extract, "Shared extraction"\\), its values are on 1 leg`));
    assert.match(said, new RegExp(`half-interface ${w.alternative} removed \\(extract, "Other extraction"\\), no leg used it`));
    assert.match(said, /1 connection\(s\) without a link left/);
  }
  const [left] = await runner.query(`SELECT to_regclass('interface_shared_configs') AS configs, to_regclass('interface_shared_legs') AS legs,
    (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND (column_name LIKE 'shared_config%'
      OR column_name LIKE 'shared_leg%' OR column_name = 'private_binding' OR (table_name = 'interface_bindings' AND column_name = 'is_private'))) AS columns`);
  assert.deepEqual(left, { configs: null, legs: null, columns: 0 });

  const after = [];
  for (const w of worlds) after.push(await read(runner, w));
  assert.deepEqual(await run(runner), ['[Migration] InterfaceSharedDefinitionsRemoved: already removed']);
  for (const [index, w] of worlds.entries()) assert.deepEqual(await read(runner, w), after[index], 'a second run changes nothing');
  await assert.rejects(migration.down(), /restore the backup/);
}

/** Each lost value is found by the comparison, and the whole migration is given up. */
async function refusals(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'shared definitions removed');
  await restoreSharedDefinitions(runner);
  const worlds = [await world(runner), await world(runner)];
  const before = [];
  for (const w of worlds) before.push(await read(runner, w));
  const spoil: Array<[string, string, string]> = [
    ['interface_bindings', 'UPDATE', "NEW.target_endpoint := '/elsewhere'"],
    ['interface_bindings', 'UPDATE', 'RETURN NULL'],
    ['interface_bindings', 'UPDATE', 'NEW.updated_at := now()'],
    ['interface_legs', 'UPDATE', 'NEW.job_name := NULL'],
    ['interface_connection_links', 'INSERT', 'RETURN NULL'],
    ['interface_connection_links', 'INSERT', "NEW.notes := 'Other'"],
  ];
  for (const [table, event, action] of spoil) {
    await setTenant(runner, '');
    await runner.query(`SAVEPOINT spoiled;
      CREATE FUNCTION zz_spoil() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${action}; RETURN NEW; END $$;
      CREATE TRIGGER zz_spoil BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION zz_spoil()`);
    await assert.rejects(run(runner), /would not keep the values they show\. Nothing was changed/, `${table}: ${action}`);
    await runner.query('ROLLBACK TO SAVEPOINT spoiled');
    await protection(runner);
    for (const [index, w] of worlds.entries()) assert.deepEqual(await read(runner, w), before[index]);
  }
  // The only middleware left on the interface is not the one its half-interface goes through.
  await setTenant(runner, worlds[0].tenantId);
  await runner.query('SAVEPOINT undeclared');
  await runner.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2 AND application_id = $3',
    [worlds[0].tenantId, worlds[0].via, worlds[0].hub]);
  await assert.rejects(run(runner), /^Error: 1 leg\(s\) or binding\(s\) would not keep/);
  await runner.query('ROLLBACK TO SAVEPOINT undeclared');
  await runner.query('SAVEPOINT half');
  await runner.query('DROP TABLE interface_shared_configs CASCADE');
  await assert.rejects(migration.up(runner), /Only one of the two/);
  await runner.query('ROLLBACK TO SAVEPOINT half');
}

assertThrowawayDatabase('shared definitions removed');
void runSpecs('Interface shared definitions removed', [
  ['values, links, middleware, log, replay and isolation of two tenants', () => inRolledBackTransaction(upgrade)],
  ['one lost value cancels everything', () => inRolledBackTransaction(refusals)],
]);
