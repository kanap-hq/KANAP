// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { HttpException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { Application } from '../../applications/application.entity';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, withRace, type Outcome, type Race } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { AppInstance } from '../app-instance.entity';
import { AppInstancesService } from '../app-instances.service';

// § 8.2 for a deployment's change of environment: the change, confirmed on its preview, against an
// attachment of a binding to a shared configuration that names the deployment, in both orders, on two
// connections of committed data. The second party waits on a lock of the first; the later one sees a
// state other than its preview's and writes nothing.

type Mg = EntityManager;
type Actor = { tenantId: string; userId: string; permissions: { applications: 'member' }; isAdmin: boolean };

function wiring(mg: Mg) {
  const audit = new AuditService(mg.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), audit);
  return {
    sharing: new InterfaceSharingCommandsService(settings),
    instances: new InterfaceInstanceCommandsService(settings),
    deployments: new AppInstancesService(mg.getRepository(AppInstance), mg.getRepository(Application),
      mg.getRepository(InterfaceBinding), mg.getRepository(AppAssetAssignment), audit, settings),
  };
}

const HOLD = "SELECT 'race: hold before commit'";

/** The first party runs and pauses before its commit; the second waits on one of its locks (read in `pg_stat_activity`); both are let go. */
async function race2(race: Race, expected: string, first: (mg: Mg) => Promise<unknown>, second: (mg: Mg) => Promise<unknown>): Promise<Outcome[]> {
  const a = await race.open('first');
  const b = await race.open('second');
  const gate = race.gate(a, { label: 'hold before commit', when: 'before', match: (text) => text === HOLD });
  const one = race.start(a, async (mg) => {
    const value = await first(mg);
    await mg.query(HOLD);
    return value;
  });
  assert.equal(await progress(one, { party: a, gate }), 'gated', 'the first party reaches its gate');
  const two = race.start(b, second);
  assert.equal(await progress(two, { party: b }), 'blocked', 'the second party waits on a lock of the first');
  const row = await race.readOne<{ query: string }>('SELECT query FROM pg_stat_activity WHERE pid = $1', [b.pid]);
  const lock = /\bFROM (\w+)\b.*?\bFOR (NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b/i.exec((row?.query ?? '').replace(/\s+/g, ' '));
  gate.release();
  const outcomes = [await settle(one), await settle(two)];
  assert.equal(lock ? `${lock[1]} FOR ${lock[2].toUpperCase()}` : row?.query, expected, 'the lock the second party waits on');
  return outcomes;
}

function refused(outcome: Outcome, status: number, code: string, who: string) {
  assert.ok(!outcome.ok, `${who} must be refused with ${code}`);
  assert.equal(httpStatus(outcome.error), status, who);
  assert.equal(((outcome.error as HttpException).getResponse() as any).code, code, who);
}

/** Two INTs Records → Laboratory through Hub in production; A's extraction promoted (configuration K), B's leg on its definition, B's binding private. */
async function world(race: Race, actor: Actor) {
  return race.seedWith(async (r) => {
    const one = async (text: string, params: unknown[]) => String((await r.query(text, params))[0].id);
    const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [race.tenantId, `${name} ${randomUUID().slice(0, 6)}`, name === 'Hub']);
    const deploy = (application: string) => one("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", [race.tenantId, application]);
    const records = await app('Records'), lab = await app('Laboratory'), hub = await app('Hub');
    const source = await deploy(records), relay = await deploy(hub);
    const w = wiring(r.manager), opts = { manager: r.manager };
    const cells: string[] = [], extracts: string[] = [];
    for (const name of ['Movements', 'Orders']) {
      const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
        integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [race.tenantId, name, records, lab]);
      await r.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [race.tenantId, id, hub]);
      const extract = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0) RETURNING id`, [race.tenantId, id]);
      const path = await w.instances.apply({ operation: 'create_instance', interface_id: id, environment: 'prod',
        bindings: [{ interface_leg_id: extract, source_instance_id: source, target_instance_id: relay, status: 'active' }] }, actor, opts);
      cells.push(path!.usages[0].id);
      extracts.push(extract);
    }
    const confirmed = async (command: object) => w.sharing.apply(command, actor, { ...opts, fingerprint: (await w.sharing.preview(command, actor, opts)).fingerprint });
    const promoted = await confirmed({ operation: 'promote_leg', interface_leg_id: extracts[0], binding_ids: [cells[0]] });
    const created = (table: string) => promoted.creates.find((item) => item.table === table)!.id;
    await confirmed({ operation: 'attach_leg', interface_leg_id: extracts[1], shared_leg_id: created('interface_shared_legs') });
    return { relay, cell: cells[1], config: created('interface_shared_configs') };
  });
}

/** The change of environment against an attachment to a configuration that names the deployment, in both orders. */
async function moveAgainstAttachment() {
  await withRace('if04b-move-attach', async (race) => {
    const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' }));
    const actor: Actor = { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member' }, isAdmin: false };
    const read = (mg: Mg) => wiring(mg);
    const moveCommand = (relay: string) => ({ operation: 'change_deployment_environment', app_instance_id: relay, environment: 'test' });
    const attachCommand = (w: { cell: string; config: string }) => ({ operation: 'attach_binding', interface_binding_id: w.cell, shared_config_id: w.config });
    const previews = async (w: Awaited<ReturnType<typeof world>>) => race.seedWith(async (r) => ({
      move: (await read(r.manager).deployments.previewEnvironmentChange(moveCommand(w.relay), actor, { manager: r.manager })).fingerprint,
      attach: (await read(r.manager).sharing.preview(attachCommand(w), actor, { manager: r.manager })).fingerprint,
    }));
    const move = (w: Awaited<ReturnType<typeof world>>, fingerprint: string, sourceRef: string) => (mg: Mg) =>
      read(mg).deployments.applyEnvironmentChange(moveCommand(w.relay), actor, { manager: mg, fingerprint, audit: { sourceRef } });
    const attach = (w: Awaited<ReturnType<typeof world>>, fingerprint: string, sourceRef: string) => (mg: Mg) =>
      read(mg).sharing.apply(attachCommand(w), actor, { manager: mg, fingerprint, audit: { sourceRef } });
    const state = async (w: Awaited<ReturnType<typeof world>>, refs: string[]) => [
      (await race.readOne('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', [race.tenantId, w.relay]))!.environment,
      (await race.readOne('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [race.tenantId, w.cell]))!.shared_config_id,
      ...(await Promise.all(refs.map(async (ref) => (await race.readOne('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [race.tenantId, ref]))!.n))),
    ];

    // The change first: the attachment confirmed on the older preview writes nothing.
    let w = await world(race, actor);
    let seen = await previews(w);
    let refs = [randomUUID(), randomUUID()];
    let [moved, late] = await race2(race, 'app_instances FOR SHARE', move(w, seen.move, refs[0]), attach(w, seen.attach, refs[1]));
    assertSucceeded(moved, 'the change of environment');
    refused(late, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the attachment after the change');
    assert.deepEqual(await state(w, refs), ['test', null, 1, 0]);

    // The attachment first: the change confirmed on the older preview writes nothing; the deployment stays.
    w = await world(race, actor);
    seen = await previews(w);
    refs = [randomUUID(), randomUUID()];
    [late, moved] = await race2(race, 'app_instances FOR UPDATE', attach(w, seen.attach, refs[0]), move(w, seen.move, refs[1]));
    assertSucceeded(late, 'the attachment');
    refused(moved, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the change after the attachment');
    assert.deepEqual((await state(w, refs)).slice(0, 2), ['prod', w.config]);
    assert.equal((await state(w, refs))[3], 0, 'the later change writes no history');
  });
}

void runRaceSpecs('deployment-environment-change-race', [
  ['the change of a deployment\'s environment against an attachment to its configuration, in both orders', moveAgainstAttachment],
]);
