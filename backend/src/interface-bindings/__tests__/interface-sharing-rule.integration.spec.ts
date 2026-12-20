// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { prepareSharing, SHARE, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedFork, seedMixedEnvironments, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';
import { lockInterfaceInstances, lockInterfaceSharing } from '../../interfaces/interface-instance-write';
import { readEffectiveLegs } from '../../interfaces/interface-usage-read';
import { publicLeg } from '../../interfaces/services/interfaces-base.service';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { interfaceChangeFingerprint, type PathBinding } from '../interface-path-rule';
import {
  checkCellConfiguration, checkLegDefinition, CONFIGURATION_VALUES,
  type ConfigurationValues, type SharingConfiguration, type SharingDefinition, type SharingInterface,
} from '../interface-sharing-rule';

/**
 * The sharing rules (`interface-sharing-rule.ts`), on inputs read as a command reads them; the lock of
 * the shared resources; the fingerprint's shared part; and the two public PATCH routes on shared rows.
 */

async function intfOf(runner: QueryRunner, tenantId: string, id: string): Promise<SharingInterface> {
  const [row] = await runner.query(
    `SELECT i.id, i.source_application_id, i.target_application_id,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1) AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, id]);
  return row;
}

/** Every cell of an INT, with its two deployments. */
async function cellsOf(runner: QueryRunner, tenantId: string, interfaceId: string): Promise<PathBinding[]> {
  const rows = await runner.query(
    `SELECT b.id, b.interface_leg_id, s.id AS sid, s.application_id AS sapp, s.environment AS senv,
            t.id AS tid, t.application_id AS tapp, t.environment AS tenv
       FROM interface_bindings b
       JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
      WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY b.id`, [tenantId, interfaceId]);
  return rows.map((b: any) => ({ id: b.id, interface_leg_id: b.interface_leg_id,
    source: { id: b.sid, application_id: b.sapp, environment: b.senv }, target: { id: b.tid, application_id: b.tapp, environment: b.tenv } }));
}

async function legOf(runner: QueryRunner, tenantId: string, interfaceId: string, legId: string) {
  return (await readEffectiveLegs(runner.manager, tenantId, [interfaceId])).find((leg) => leg.id === legId)!;
}

async function definitionOf(runner: QueryRunner, tenantId: string, id: string): Promise<SharingDefinition> {
  const [row] = await runner.query('SELECT * FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
  return row;
}

const linked = (column: string) => `ARRAY(SELECT l.connection_id::text FROM interface_connection_links l
  WHERE l.tenant_id = x.tenant_id AND l.${column} = x.id ORDER BY 1) AS connection_ids`;

async function configurationOf(runner: QueryRunner, tenantId: string, id: string): Promise<SharingConfiguration> {
  const [row] = await runner.query(
    `SELECT x.*, ${linked('shared_config_id')}, s.application_id AS sapp, s.environment AS senv, t.application_id AS tapp, t.environment AS tenv
       FROM interface_shared_configs x
       JOIN app_instances s ON s.tenant_id = x.tenant_id AND s.id = x.source_instance_id
       JOIN app_instances t ON t.tenant_id = x.tenant_id AND t.id = x.target_instance_id
      WHERE x.tenant_id = $1 AND x.id = $2`, [tenantId, id]);
  return { ...row, source: { id: row.source_instance_id, application_id: row.sapp, environment: row.senv },
    target: { id: row.target_instance_id, application_id: row.tapp, environment: row.tenv } };
}

async function privateCellOf(runner: QueryRunner, tenantId: string, id: string): Promise<ConfigurationValues> {
  const [row] = await runner.query(
    `SELECT x.*, ${linked('interface_binding_id')} FROM interface_bindings x WHERE x.tenant_id = $1 AND x.id = $2`, [tenantId, id]);
  return row;
}

const codes = (refusals: Array<{ code: string; binding_id?: string; side?: string }>) =>
  refusals.map((r) => [r.code, r.binding_id ?? null, r.side ?? null]);

async function testLegDefinition() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const intf = await intfOf(runner, w.tenantId, w.via);
    const cells = await cellsOf(runner, w.tenantId, w.via);
    const extract = await legOf(runner, w.tenantId, w.via, w.extract);
    const alternative = await definitionOf(runner, w.tenantId, w.alternative);
    assert.deepEqual(checkLegDefinition({ intf, leg: extract, definition: alternative, cells }), { refusals: [], differences: [] },
      'a definition of the same type, business application and declared middleware, over a fitting private cell');

    const load = await legOf(runner, w.tenantId, w.via, w.load);
    const loading = { ...alternative, id: 'loading', leg_type: 'load', business_application_id: w.target, integration_pattern: 'old_pattern' };
    assert.deepEqual(checkLegDefinition({ intf, leg: load, definition: loading, cells }), { refusals: [], differences: [
      { field: 'trigger_type', leg: 'old_trigger', definition: 'scheduled' },
      { field: 'data_format', leg: 'old_format', definition: 'json' },
      { field: 'job_name', leg: 'Night', definition: null },
    ] }, 'the private properties the definition would replace are listed');

    const transform = await legOf(runner, w.tenantId, w.via, w.transform);
    for (const [leg, definition] of [[transform, alternative], [load, alternative], [extract, loading]] as const) {
      assert.deepEqual(codes(checkLegDefinition({ intf, leg, definition, cells }).refusals), [['INTERFACE_SHARING_LEG_TYPE', null, null]]);
    }
    assert.deepEqual(codes(checkLegDefinition({ intf, leg: extract, definition: { ...alternative, business_application_id: w.target }, cells }).refusals), [
      ['INTERFACE_SHARING_WRONG_APPLICATION', null, null], ['INTERFACE_SHARING_CELL_APPLICATION', w.first, 'source'],
    ], 'the business application of an extraction is the source of the INT');
    assert.deepEqual(codes(checkLegDefinition({ intf, leg: extract, definition: { ...alternative, middleware_application_id: w.target }, cells }).refusals), [
      ['INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED', null, null], ['INTERFACE_SHARING_CELL_MIDDLEWARE', w.first, 'target'],
    ], 'a middleware the INT does not declare');
  });
}

/** T06: North shares on IRIS while a private cell of the same leg runs on Mirth: blocked before attachment. */
async function testMixedMiddlewareRefused() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seedTwoSites(runner);
    const [mirth] = await runner.query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Mirth') RETURNING id", [s.tenantId]);
    const [relay] = await runner.query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id", [s.tenantId, mirth.id]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [s.tenantId, s.labRoute.id, mirth.id]);
    await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2', [s.tenantId, s.labQa.extract, relay.id]);
    const intf = await intfOf(runner, s.tenantId, s.labRoute.id);
    const cells = await cellsOf(runner, s.tenantId, s.labRoute.id);
    const leg = await legOf(runner, s.tenantId, s.labRoute.id, s.labRoute.extract);
    const iris = await definitionOf(runner, s.tenantId, s.extract);
    assert.deepEqual(codes(checkLegDefinition({ intf, leg, definition: iris, cells }).refusals),
      [['INTERFACE_SHARING_CELL_MIDDLEWARE', s.labQa.extract, 'target']], 'the private cell on Mirth blocks the IRIS definition');
    assert.deepEqual(codes(checkLegDefinition({ intf, leg, definition: { ...iris, id: 'mirth', middleware_application_id: mirth.id }, cells }).refusals),
      [['INTERFACE_SHARING_CELL_MIDDLEWARE', s.labNorth.extract, 'target']], 'and the shared North cell on IRIS blocks a Mirth definition');
  });
}

async function testCellConfiguration() {
  await inRolledBackTransaction(async (runner) => {
    const m = await seedMixedEnvironments(runner);
    const definition = await definitionOf(runner, m.tenantId, m.extract);
    let configuration = await configurationOf(runner, m.tenantId, m.common);
    const connections = m.links.map((link) => link.connection).sort();
    const fresh = checkCellConfiguration({ definition, configuration, cell: await privateCellOf(runner, m.tenantId, m.pharmacyQa.extract) });
    assert.deepEqual(fresh.refusals, []);
    assert.deepEqual(fresh.comparison!.values.map((v) => [v.field, v.change]),
      CONFIGURATION_VALUES.map((field) => [field, field === 'status' ? 'same' : 'none']), 'an empty address proves no identity');
    assert.deepEqual([fresh.comparison!.connections, fresh.comparison!.loses], [{ kept: [], lost: [], added: connections }, false]);

    const local = await seedConnection(runner, m.tenantId, 'Local');
    await seedConnectionLink(runner, m.tenantId, local, { interface_binding_id: m.pharmacyQa.extract });
    await seedConnectionLink(runner, m.tenantId, m.links[0].connection, { interface_binding_id: m.pharmacyQa.extract });
    await runner.query(`UPDATE interface_bindings SET source_endpoint = 'sftp://north', target_endpoint = 'mq://hub', env_notes = 'Night run'
      WHERE tenant_id = $1 AND id = $2`, [m.tenantId, m.pharmacyQa.extract]);
    await runner.query(`UPDATE interface_shared_configs SET source_endpoint = 'sftp://central', target_endpoint = 'mq://hub',
      monitoring_url = 'https://watch', status = 'proposed' WHERE tenant_id = $1 AND id = $2`, [m.tenantId, m.common]);
    configuration = await configurationOf(runner, m.tenantId, m.common);
    const lossy = checkCellConfiguration({ definition, configuration, cell: await privateCellOf(runner, m.tenantId, m.pharmacyQa.extract) });
    assert.deepEqual(lossy.comparison!.values.filter((v) => v.change !== 'none').map((v) => [v.field, v.cell, v.configuration, v.change]), [
      ['source_endpoint', 'sftp://north', 'sftp://central', 'lost'], ['target_endpoint', 'mq://hub', 'mq://hub', 'same'],
      ['monitoring_url', null, 'https://watch', 'added'], ['env_notes', 'Night run', null, 'lost'], ['status', 'active', 'proposed', 'lost'],
    ]);
    assert.deepEqual(lossy.comparison!.connections, { kept: [m.links[0].connection], lost: [local], added: [m.links[1].connection] });
    assert.equal(lossy.comparison!.loses, true);

    const otherApp = { ...configuration, source: { ...configuration.source, application_id: m.lab } };
    assert.deepEqual(codes(checkCellConfiguration({ definition, configuration: otherApp, cell: null }).refusals),
      [['INTERFACE_SHARING_CONFIGURATION_APPLICATION', null, 'source']], 'a deployment of another application');
    assert.equal(checkCellConfiguration({ definition, configuration, cell: null }).comparison, null);
  });
  await inRolledBackTransaction(async (runner) => {
    const s = await seedTwoSites(runner);
    const definition = await definitionOf(runner, s.tenantId, s.extract);
    const loading = await configurationOf(runner, s.tenantId, s.pharmacyLoad);
    assert.deepEqual(codes(checkCellConfiguration({ definition, configuration: loading, cell: null }).refusals), [
      ['INTERFACE_SHARING_OTHER_DEFINITION', null, null],
      ['INTERFACE_SHARING_CONFIGURATION_APPLICATION', null, 'source'], ['INTERFACE_SHARING_CONFIGURATION_APPLICATION', null, 'target'],
    ], 'a configuration of another definition');
    assert.deepEqual(checkCellConfiguration({ definition, configuration: await configurationOf(runner, s.tenantId, s.northExtract), cell: null }).refusals, []);
  });
}

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

async function testSharingLock() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    await runner.query('DELETE FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = $2', [w.tenantId, w.first]);
    await runner.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
    const other = await prepareSharing(runner);
    await setTenant(runner, w.tenantId);
    const locks = await lockInterfaceSharing(runner.manager, w.tenantId, { sharedLegIds: [w.leg.toUpperCase()], sharedConfigIds: [w.otherConfig] });
    assert.deepEqual(ids(locks.definitions), [w.leg]);
    assert.deepEqual(ids(locks.configurations), [w.shared, w.parallel, w.otherConfig].sort(), 'named, and every one of the named definitions, by id');
    assert.ok([...locks.definitions, ...locks.configurations].every((row) => row.updated_at instanceof Date));
    assert.deepEqual(locks.interfaceIds, [w.via]);
    assert.deepEqual(await lockInterfaceSharing(runner.manager, w.tenantId, { sharedLegIds: [w.alternative], sharedConfigIds: [] }),
      { definitions: [await definitionOf(runner, w.tenantId, w.alternative)], configurations: await runner.query(
        'SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.otherConfig]), interfaceIds: [] }, 'a definition without users');
    await setTenant(runner, other.tenantId);
    assert.deepEqual(await lockInterfaceSharing(runner.manager, other.tenantId, { sharedLegIds: [w.leg], sharedConfigIds: [w.shared] }),
      { definitions: [], configurations: [], interfaceIds: [] }, 'nothing of another tenant');

    const fork = await seedFork(runner, 'extract');
    const both = [fork.first.id, fork.second.id].sort();
    assert.deepEqual((await lockInterfaceSharing(runner.manager, fork.tenantId, { sharedLegIds: [], sharedConfigIds: [fork.common] })).interfaceIds, both);
    const sharing = { sharedLegIds: [fork.shared], sharedConfigIds: [] };
    assert.deepEqual((await lockInterfaceInstances(runner.manager, fork.tenantId, both, { sharing })).sharing!.interfaceIds, both);
    await runner.query('SAVEPOINT late');
    await assert.rejects(() => lockInterfaceInstances(runner.manager, fork.tenantId, [fork.first.id], { sharing }),
      (error: any) => error.getStatus() === 409 && error.getResponse().code === 'retry', 'a user outside the INTs locked: retry');
    await runner.query('ROLLBACK TO SAVEPOINT late');
  });
}

async function testFingerprint() {
  const parts = { tenant_id: 't', user_id: 'u', operation: 'op', company_ids: ['c'], link_ids: ['l'],
    usages: [{ id: 'b', updated_at: new Date('2026-01-02T00:00:00Z') }, { id: 'a', updated_at: '2026-01-01' }],
    deployments: [{ id: 'd', environment: 'prod' }] };
  // Computed with the fingerprint of the interface instance commands before the shared part existed.
  assert.equal(interfaceChangeFingerprint(parts), '1a44a950b8ea7168c6d396a264fef06c');
  assert.equal(interfaceChangeFingerprint({ ...parts, shared: [] }), '1a44a950b8ea7168c6d396a264fef06c');
  const shared = [{ id: 'x', updated_at: new Date('2026-02-01T00:00:00Z') }, { id: 'y', updated_at: '2026-02-02' }];
  const once = interfaceChangeFingerprint({ ...parts, shared });
  assert.notEqual(once, interfaceChangeFingerprint(parts));
  assert.equal(interfaceChangeFingerprint({ ...parts, shared: [...shared].reverse() }), once, 'sorted');
  assert.notEqual(interfaceChangeFingerprint({ ...parts, shared: [shared[0], { id: 'y', updated_at: '2026-02-03' }] }), once, 'a version changed');
}

const refusedWith = (code: string) => (error: any) => error.getStatus?.() === 400 && error.getResponse().code === code;

/** T24: a local PATCH never changes the shared definition or configuration, and never ends on a raw constraint error. */
async function testPublicPatchGuards() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    await runner.query('DELETE FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = $2', [w.tenantId, w.first]);
    await runner.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
    const { bindings, management } = services(runner.manager);
    const opts = { manager: runner.manager };
    const binding = () => runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.first]);
    const stored = await binding();
    for (const payload of [{ env_notes: 'Changed' }, { status: 'active' }, { authentication_mode: 'basic' }, { source_endpoint: 'sftp://x' },
      { integration_tool_application_id: w.hub }, { target_instance_id: w.targetDeployment }]) {
      await runner.query('SAVEPOINT patch');
      await assert.rejects(() => bindings.update(w.first, payload, w.tenantId, null, opts), refusedWith('INTERFACE_BINDING_SHARED'), JSON.stringify(payload));
      await runner.query('ROLLBACK TO SAVEPOINT patch');
    }
    assert.deepEqual(await binding(), stored, 'nothing written');
    const kept = await bindings.update(w.first, { status: 'proposed', env_notes: null, source_endpoint: ' ', integration_tool_application_id: null }, w.tenantId, null, opts);
    assert.equal(kept.id, w.first);
    assert.deepEqual(await binding(), stored, 'a no-op keeps the original modification date');
    const [after] = await binding();
    assert.deepEqual([after.shared_config_id, after.status, after.env_notes, after.source_endpoint], [w.shared, 'proposed', null, null], 'a PATCH without change goes on');
    await bindings.update(w.last, { env_notes: 'Changed', status: 'active' }, w.tenantId, null, opts);
    const [own] = await runner.query('SELECT env_notes, status FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.last]);
    assert.deepEqual([own.env_notes, own.status], ['Changed', 'active'], 'a private binding is written as before');

    const legs = () => runner.query('SELECT * FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [w.tenantId, w.via]);
    const before = await legs();
    for (const item of [{ trigger_type: 'event_based' }, { job_name: 'Day' }, { data_format: null }]) {
      await runner.query('SAVEPOINT legs');
      await assert.rejects(() => management.updateLegs(w.via, { items: [{ id: w.load, job_name: 'Day' }, { id: w.extract, ...item }] }, w.tenantId, null, opts),
        refusedWith('INTERFACE_LEG_SHARED'), JSON.stringify(item));
      await runner.query('ROLLBACK TO SAVEPOINT legs');
    }
    assert.deepEqual(await legs(), before, 'nothing written');
    const answer = await management.updateLegs(w.via, { items: [
      { id: w.extract, trigger_type: 'Scheduled', integration_pattern: 'etl_batch', data_format: 'json', job_name: '' },
      { id: w.load, trigger_type: 'event_based', job_name: 'Day' },
    ] }, w.tenantId, null, opts);
    assert.deepEqual(answer.items, (await readEffectiveLegs(runner.manager, w.tenantId, [w.via])).map(publicLeg), 'the answer gives the legs as their list reads them');
    const shared = answer.items.find((leg: any) => leg.id === w.extract) as any;
    assert.deepEqual([shared.trigger_type, shared.integration_pattern, shared.data_format], ['scheduled', 'etl_batch', 'json'],
      'a shared leg answers with the values of its definition');
    const [extract, load] = [w.extract, w.load].map((id) => (before as any[]).find((leg) => leg.id === id));
    const now = new Map<string, any>((await legs()).map((leg: any) => [leg.id, leg]));
    assert.deepEqual(['trigger_type', 'integration_pattern', 'data_format', 'job_name'].map((f) => now.get(extract.id)[f]), [null, null, null, null],
      'the shared leg keeps its columns empty');
    assert.deepEqual([now.get(load.id).trigger_type, now.get(load.id).job_name], ['event_based', 'Day'], 'a private leg is written as before');
  });
}

void runSpecs('interface sharing rule', [
  ['a definition fits a leg, or the refusals and the differences', testLegDefinition],
  ['T06: a private cell on another middleware blocks the definition', testMixedMiddlewareRefused],
  ['a configuration fits a cell, and the comparison says what is lost', testCellConfiguration],
  ['the lock of the shared resources and the INTs that use them', testSharingLock],
  ['the fingerprint covers the shared versions, unchanged without them', testFingerprint],
  ['T24: the public PATCH routes refuse a change of a shared value', testPublicPatchGuards],
]);
