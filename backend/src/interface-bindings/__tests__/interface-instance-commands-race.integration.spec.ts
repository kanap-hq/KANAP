// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { HttpException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { Application } from '../../applications/application.entity';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import {
  assert, assertSucceeded, describe, httpStatus, progress, runRaceSpecs, settle, sql, withRace,
  type GateRule, type Outcome, type Race,
} from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceBinding } from '../interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';

// T11 (§ 8.2): the commands of an interface instance against each other, against the deployments
// service and against the removal of their INT, on two connections of committed data. Each race:
// the first party runs and pauses (before its commit, or at a lock), the second is seen waiting
// on a lock, then both outcomes and the final rows are checked.

type Mg = EntityManager;
type Actor = { tenantId: string; userId: string; permissions: { applications: 'member' }; isAdmin: boolean };

function wiring(mg: Mg) {
  const audit = new AuditService(mg.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), audit);
  return {
    commands: new InterfaceInstanceCommandsService(settings),
    deployments: new AppInstancesService(mg.getRepository(AppInstance), mg.getRepository(Application),
      mg.getRepository(InterfaceBinding), mg.getRepository(AppAssetAssignment), audit, settings),
  };
}

const apply = (actor: Actor, command: object, fingerprint?: string) => (mg: Mg) =>
  wiring(mg).commands.apply(command, actor, { manager: mg, ...(fingerprint ? { fingerprint } : {}) });
const preview = (race: Race, actor: Actor, command: object) =>
  race.seedWith((r) => wiring(r.manager).commands.preview(command, actor, { manager: r.manager }));
const committed = <T>(race: Race, work: (mg: Mg) => Promise<T>) => race.seedWith((r) => work(r.manager));

async function seedActor(race: Race): Promise<Actor> {
  const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' }));
  return { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member' }, isAdmin: false };
}

/** A direct INT `from` to `to` with one leg, between applications that may already exist. */
async function seedDirect(runner: QueryRunner, tenantId: string, from: string, to: string) {
  const [intf] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, 'Stock', 'Stock', $2, $3, 'operational', 'direct', 'active') RETURNING id`, [tenantId, from, to]);
  const [leg] = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 1) RETURNING id`, [tenantId, intf.id]);
  return { id: String(intf.id), leg: String(leg.id) };
}

async function seedApps(runner: QueryRunner, tenantId: string) {
  const app = async (name: string) => String((await runner.query(
    'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `${name} ${randomUUID().slice(0, 6)}`]))[0].id);
  const erp = await app('ERP'), warehouse = await app('Warehouse');
  const deploy = async (application: string, environment: string, name: string | null = null) => String((await runner.query(
    'INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id',
    [tenantId, application, environment, name]))[0].id);
  return { erp, warehouse, deploy };
}

const bind = (interface_leg_id: string, source_instance_id: string, target_instance_id: string) =>
  ({ interface_leg_id, source_instance_id, target_instance_id });

const HOLD = "SELECT 'race: hold before commit'";

/**
 * The first party runs its whole work and pauses before its commit (or at `rule`, mid-command);
 * the second, started then, must wait on a lock of the first (`lock`: the table and mode of the
 * statement it waits in, read in `pg_stat_activity`); both are then let go.
 */
async function race2<T, U>(race: Race, first: (mg: Mg) => Promise<T>, second: (mg: Mg) => Promise<U>, rule?: GateRule, lock?: string) {
  const a = await race.open('first');
  const b = await race.open('second');
  const gate = race.gate(a, rule ?? { label: 'hold before commit', when: 'before', match: (text) => text === HOLD });
  const one = race.start(a, rule ? first : async (mg) => {
    const value = await first(mg);
    await mg.query(HOLD);
    return value;
  });
  assert.equal(await progress(one, { party: a, gate }), 'gated', 'the first party reaches its gate');
  const two = race.start(b, second);
  assert.equal(await progress(two, { party: b }), 'blocked', 'the second party waits on a lock of the first');
  const row = lock ? await race.readOne<{ query: string }>('SELECT query FROM pg_stat_activity WHERE pid = $1', [b.pid]) : null;
  gate.release();
  const outcomes = [await settle(one), await settle(two)] as [Outcome<T>, Outcome<U>];
  if (lock) {
    const held = /\bFROM (\w+)\b.*?\bFOR (NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b/i.exec((row?.query ?? '').replace(/\s+/g, ' '));
    assert.equal(held ? `${held[1]} FOR ${held[2].toUpperCase()}` : row?.query, lock, 'the lock the second party waits on');
  }
  return outcomes;
}

/** The party was refused with `status` and `code` (never a raw database error); returns the body. */
function refused(outcome: Outcome, status: number, code: string, who: string): any {
  assert.ok(!outcome.ok, `${who} must be refused with ${code}; it succeeded`);
  assert.equal(httpStatus(outcome.error), status, `${who}: ${describe(outcome)}`);
  const body = (outcome.error as HttpException).getResponse() as any;
  assert.equal(body.code, code, `${who}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

/** The instances of the INT with their bindings, ids sorted. */
const groups = (race: Race, interfaceId: string) => race.read<{ id: string; bindings: string[] }>(
  `SELECT p.id, COALESCE(array_agg(b.id ORDER BY b.id) FILTER (WHERE b.id IS NOT NULL), '{}')::text[] AS bindings
     FROM interface_instances p
     LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
    WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id ORDER BY p.id`, [race.tenantId, interfaceId]);

/** History entries of the tenant on the instance tables, by table and action. */
const history = (race: Race, recordIds?: string[]) => race.read<{ entry: string; n: number }>(
  `SELECT table_name || ':' || action AS entry, count(*)::int AS n FROM audit_log
    WHERE tenant_id = $1 AND table_name IN ('interface_instances', 'interface_bindings', 'interfaces', 'app_instances')
      AND ($2::uuid[] IS NULL OR record_id = ANY($2::uuid[]))
    GROUP BY 1 ORDER BY 1`, [race.tenantId, recordIds ?? null]);

/** No empty instance, no binding without its instance, no link without its binding, anywhere in the tenant. */
async function assertNoOrphans(race: Race) {
  const [row] = await race.read(
    `SELECT (SELECT count(*)::int FROM interface_instances p WHERE p.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)) AS empty_instances,
            (SELECT count(*)::int FROM interface_bindings b WHERE b.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM interface_instances p WHERE p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id)) AS orphan_bindings,
            (SELECT count(*)::int FROM interface_bindings b WHERE b.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM interfaces i WHERE i.tenant_id = b.tenant_id AND i.id = b.interface_id)) AS bindings_without_interface,
            (SELECT count(*)::int FROM interface_connection_links l WHERE l.tenant_id = $1 AND l.interface_binding_id IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = l.tenant_id AND b.id = l.interface_binding_id)) AS orphan_links`,
    [race.tenantId]);
  assert.deepEqual(row, { empty_instances: 0, orphan_bindings: 0, bindings_without_interface: 0, orphan_links: 0 });
}

const idOf = (path: { usages: Array<{ id: string; interface_leg_id: string }> } | null, leg: string) =>
  path!.usages.find((usage) => usage.interface_leg_id === leg)!.id;

/** 1. Two sessions remove one each of the same two bindings. */
async function twoRemovals() {
  await withRace('if03a-two-removals', async (race) => {
    const actor = await seedActor(race);
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const path = await committed(race, apply(actor, { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract, route.load] }));
    const extract = idOf(path, route.extract.interface_leg_id), load = idOf(path, route.load.interface_leg_id);
    const remove = (id: string) => ({ operation: 'delete_binding', interface_binding_id: id });
    for (const id of [extract, load]) assert.equal((await preview(race, actor, remove(id))).requires_confirmation, false, 'each removal alone keeps the flow');

    const [first, second] = await race2(race, apply(actor, remove(extract)), apply(actor, remove(load)));
    assertSucceeded(first, 'the first removal');
    const conflict = refused(second, 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', 'the second removal');
    assert.deepEqual(conflict.preview.removes, [{ table: 'interface_bindings', id: load }, { table: 'interface_instances', id: path!.id }]);
    assert.deepEqual(await groups(race, route.id), [{ id: path!.id, bindings: [load] }], 'the remaining binding is kept');

    assert.equal(await committed(race, apply(actor, remove(load), conflict.preview.fingerprint)), null);
    assert.deepEqual(await groups(race, route.id), [], 'no empty flow');
    assert.deepEqual(await history(race, [path!.id]), [{ entry: 'interface_instances:create', n: 1 }, { entry: 'interface_instances:delete', n: 1 }],
      'one removal of the flow in its history');
    await assertNoOrphans(race);
  });
}

/** 2. A binding added while the last one is removed, in both orders. */
async function addDuringLastRemoval() {
  await withRace('if03a-add-last', async (race) => {
    const actor = await seedActor(race);
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const create = { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract] };
    const add = (instanceId: string) => ({ operation: 'create_binding', interface_instance_id: instanceId, ...route.load });

    // The removal first: the addition finds the flow gone.
    const gone = await committed(race, apply(actor, create));
    const removeGone = { operation: 'delete_binding', interface_binding_id: idOf(gone, route.extract.interface_leg_id) };
    const confirmed = await preview(race, actor, removeGone);
    assert.equal(confirmed.requires_confirmation, true);
    const [removal, addition] = await race2(race, apply(actor, removeGone, confirmed.fingerprint), apply(actor, add(gone!.id)));
    assertSucceeded(removal, 'the removal of the last binding');
    refused(addition, 404, 'INTERFACE_INSTANCE_NOT_FOUND', 'the addition to the removed flow');
    assert.deepEqual(await groups(race, route.id), []);
    assert.deepEqual(await history(race, [gone!.id]), [{ entry: 'interface_instances:create', n: 1 }, { entry: 'interface_instances:delete', n: 1 }]);

    // The addition first: it brings a new deployment into the INT's scope, so the waiting removal
    // stops at its locks (409 `retry`); sent again, its preview is stale and no longer the last.
    const kept = await committed(race, apply(actor, create));
    const extract = idOf(kept, route.extract.interface_leg_id);
    const removeKept = { operation: 'delete_binding', interface_binding_id: extract };
    const stale = await preview(race, actor, removeKept);
    const [added, late] = await race2(race, apply(actor, add(kept!.id)), apply(actor, removeKept, stale.fingerprint));
    assertSucceeded(added, 'the addition');
    refused(late, 409, 'retry', 'the waiting removal');
    const again = await settle(committed(race, apply(actor, removeKept, stale.fingerprint)));
    const changed = refused(again, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the stale removal sent again');
    assert.deepEqual([changed.preview.requires_confirmation, changed.preview.removes], [false, [{ table: 'interface_bindings', id: extract }]]);
    const [group] = await groups(race, route.id);
    assert.deepEqual([group.id, group.bindings.length, group.bindings.includes(extract)], [kept!.id, 2, true], 'nothing removed');
    assert.deepEqual(await history(race, [kept!.id]), [{ entry: 'interface_instances:create', n: 1 }]);
    await assertNoOrphans(race);
  });
}

/** 3. Two flows on one leg and attachment both pass; two creations of the same cell of one flow: the second is refused. */
async function sameCell() {
  await withRace('if03a-same-cell', async (race) => {
    const actor = await seedActor(race);
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const create = { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract] };
    const [north, duplicate] = await race2(race, apply(actor, create), apply(actor, { ...create, name: 'South' }));
    refused(duplicate, 400, 'INTERFACE_INSTANCE_DUPLICATE_PATH', 'same path under another name');
    assert.deepEqual(await history(race), [{ entry: 'interface_bindings:create', n: 1 }, { entry: 'interface_instances:create', n: 1 }]);
    const south = await settle(committed(race, apply(actor, { ...create, bindings: [{ ...route.extract, jobs: [{ name: 'South' }] }] })));
    assertSucceeded(north, 'the first flow');
    assertSucceeded(south, 'the second flow on the same leg and attachment');
    const flow = (north as { value: { id: string } }).value;
    const other = (south as { value: { id: string } }).value;
    assert.deepEqual((await groups(race, route.id)).map((group) => [group.id, group.bindings.length]).sort(),
      [[flow.id, 1], [other.id, 1]].sort());

    const load = { operation: 'create_binding', interface_instance_id: flow.id, ...route.load };
    const [one, two] = await race2(race, apply(actor, load), apply(actor, load));
    assertSucceeded(one, 'the first load binding');
    refused(two, 400, 'INTERFACE_PATH_DUPLICATE_CELL', 'the second load binding of the same flow');
    const cells = await race.read(`SELECT interface_instance_id, interface_leg_id, count(*)::int AS n FROM interface_bindings
      WHERE tenant_id = $1 GROUP BY 1, 2`, [race.tenantId]);
    assert.deepEqual(cells.map((row) => row.n), [1, 1, 1], 'one binding per cell');
    assert.deepEqual(await history(race), [{ entry: 'interface_bindings:create', n: 3 }, { entry: 'interface_instances:create', n: 2 }]);
    await assertNoOrphans(race);
  });
}

/** 4. A deployment changes environment between the preview and the confirmation of a binding between environments. */
async function deploymentMoves() {
  await withRace('if03a-deployment-moves', async (race) => {
    const actor = await seedActor(race);
    const { intf, erpProd, whDev } = await race.seedWith(async (r) => {
      const { erp, warehouse, deploy } = await seedApps(r, race.tenantId);
      return { intf: await seedDirect(r, race.tenantId, erp, warehouse), erpProd: await deploy(erp, 'prod'), whDev: await deploy(warehouse, 'dev') };
    });
    const create = { operation: 'create_instance', interface_id: intf.id, environment: 'prod', bindings: [bind(intf.leg, erpProd, whDev)] };
    const move = async (environment: string) => {
      const change = { operation: 'change_deployment_environment', app_instance_id: whDev, environment };
      const { fingerprint } = await committed(race, (mg) => wiring(mg).deployments.previewEnvironmentChange(change, actor, { manager: mg }));
      return (mg: Mg) => wiring(mg).deployments.applyEnvironmentChange(change, actor, { manager: mg, fingerprint });
    };
    const environmentOf = async () => (await race.readOne('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', [race.tenantId, whDev]))!.environment;

    // The move first: the confirmation of the older preview writes nothing.
    const seen = await preview(race, actor, create);
    assert.deepEqual([seen.requires_confirmation, seen.usages[0].target_environment], [true, 'dev']);
    const [moved, confirmation] = await race2(race, await move('qa'), apply(actor, create, seen.fingerprint));
    assertSucceeded(moved, 'the move of the deployment');
    const changed = refused(confirmation, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the confirmation of the older preview');
    assert.equal(changed.preview.usages[0].target_environment, 'qa', 'the new preview shows the new environment');
    assert.deepEqual([await groups(race, intf.id), await environmentOf()], [[], 'qa']);
    assert.deepEqual(await history(race), [{ entry: 'app_instances:update', n: 1 }], 'nothing of the flow written');

    // The confirmation first: the move waits for it, then refuses.
    const fresh = await preview(race, actor, create);
    const [created, late] = await race2(race, apply(actor, create, fresh.fingerprint), await move('dev'));
    assertSucceeded(created, 'the confirmation');
    refused(late, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the later move');
    const [group] = await groups(race, intf.id);
    assert.equal(group.bindings.length, 1);
    assert.equal(await environmentOf(), 'qa', 'the deployment keeps the environment the flow was confirmed on');
    await assertNoOrphans(race);
  });
}

/** 5. Two commands that lock the same connections and deployments, named in opposite orders. */
async function oppositeOrders() {
  await withRace('if03a-opposite-orders', async (race) => {
    const actor = await seedActor(race);
    const seeded = await race.seedWith(async (r) => {
      const { erp, warehouse, deploy } = await seedApps(r, race.tenantId);
      const erpProd = await deploy(erp, 'prod'), whProd = await deploy(warehouse, 'prod');
      const out = await seedDirect(r, race.tenantId, erp, warehouse), back = await seedDirect(r, race.tenantId, warehouse, erp);
      const created = async (interface_id: string, leg: string, source: string, target: string) => idOf(await apply(actor, {
        operation: 'create_instance', interface_id, environment: 'prod', bindings: [bind(leg, source, target)] })(r.manager), leg);
      const outBinding = await created(out.id, out.leg, erpProd, whProd), backBinding = await created(back.id, back.leg, whProd, erpProd);
      const connections: Array<{ id: string }> = await r.query(
        `INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Primary', 'server_to_server'), ($1, 'Backup', 'server_to_server') RETURNING id`, [race.tenantId]);
      const ids = connections.map((row) => row.id).sort();
      await r.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id)
        SELECT $1, b, c FROM unnest($2::uuid[], $3::uuid[]) AS x(b, c)`,
      [race.tenantId, [outBinding, outBinding, backBinding, backBinding], [ids[0], ids[1], ids[1], ids[0]]]);
      return { erpProd, whProd, outBinding, backBinding };
    });
    const edit = (id: string, status: string, source: string, target: string) => apply(actor,
      { operation: 'update_binding', interface_binding_id: id, status, source_instance_id: source, target_instance_id: target });
    const out = (status: string) => edit(seeded.outBinding, status, seeded.erpProd, seeded.whProd);
    const back = (status: string) => edit(seeded.backBinding, status, seeded.whProd, seeded.erpProd);
    const connectionsHeld: GateRule = { label: 'connections locked', when: 'after', match: sql.lockOn('connections') };
    for (const [first, second, statuses] of [[out, back, ['active', 'deprecated']], [back, out, ['retired', 'deprecated']]] as const) {
      const outcomes = await race2(race, first(statuses[0]), second(statuses[1]), connectionsHeld);
      outcomes.forEach((outcome, i) => assertSucceeded(outcome, `party ${i + 1} of round ${statuses[0]}`));
      const rows = await race.read('SELECT id, status FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [race.tenantId, [seeded.outBinding, seeded.backBinding]]);
      const firstId = first === out ? seeded.outBinding : seeded.backBinding;
      assert.deepEqual(Object.fromEntries(rows.map((row) => [row.id === firstId ? 'first' : 'second', row.status])),
        { first: statuses[0], second: statuses[1] });
    }
    assert.equal((await race.readOne('SELECT count(*)::int AS n FROM interface_connection_links WHERE tenant_id = $1', [race.tenantId]))!.n, 4);
    assert.deepEqual(await history(race), [{ entry: 'interface_bindings:create', n: 2 }, { entry: 'interface_bindings:update', n: 4 },
      { entry: 'interface_instances:create', n: 2 }]);
    await assertNoOrphans(race);
  });
}

/** 6. A creation of a flow against the removal of its INT, and against the removal of one of its deployments. */
async function creationAgainstRemovals() {
  await withRace('if03a-creation-removals', async (race) => {
    const actor = await seedActor(race);
    const seeded = await race.seedWith(async (r) => {
      const { erp, warehouse, deploy } = await seedApps(r, race.tenantId);
      return {
        first: await seedDirect(r, race.tenantId, erp, warehouse), second: await seedDirect(r, race.tenantId, erp, warehouse),
        kept: await seedDirect(r, race.tenantId, erp, warehouse),
        erpProd: await deploy(erp, 'prod'), whProd: await deploy(warehouse, 'prod'),
        spare: await deploy(warehouse, 'prod', 'Spare'), used: await deploy(warehouse, 'prod', 'Used'),
      };
    });
    const create = (intf: { id: string; leg: string }, target: string) =>
      apply(actor, { operation: 'create_instance', interface_id: intf.id, environment: 'prod', bindings: [bind(intf.leg, seeded.erpProd, target)] });
    const removeInterface = (id: string) => (mg: Mg) => services(mg).crud.delete(id, actor.userId, { manager: mg, deleteRelatedBindings: true });
    const removeDeployment = (id: string) => (mg: Mg) => wiring(mg).deployments.delete(id, actor.userId, { manager: mg });
    const rowsOf = async (interfaceId: string) => (await race.readOne(
      `SELECT (SELECT count(*)::int FROM interfaces WHERE tenant_id = $1 AND id = $2) AS interfaces,
              (SELECT count(*)::int FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2) AS instances,
              (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2) AS bindings`, [race.tenantId, interfaceId]))!;
    const deploymentExists = async (id: string) =>
      (await race.read('SELECT id FROM app_instances WHERE tenant_id = $1 AND id = $2', [race.tenantId, id])).length === 1;

    // The creation first: its deployments enter the INT's scope, the waiting removal stops at its
    // locks (409 `retry`) and the flow stays whole; sent again, the INT goes with it, nothing left.
    const [created, removed] = await race2(race, create(seeded.first, seeded.whProd), removeInterface(seeded.first.id));
    assertSucceeded(created, 'the creation');
    refused(removed, 409, 'retry', 'the waiting removal of the INT');
    assert.deepEqual(await rowsOf(seeded.first.id), { interfaces: 1, instances: 1, bindings: 1 });
    assert.deepEqual(await committed(race, removeInterface(seeded.first.id)), { deleted: true, bindingsDeleted: 1 });
    assert.deepEqual(await rowsOf(seeded.first.id), { interfaces: 0, instances: 0, bindings: 0 });

    // The removal of the INT first: the creation finds no INT and writes nothing.
    const [gone, late] = await race2(race, removeInterface(seeded.second.id), create(seeded.second, seeded.whProd));
    assertSucceeded(gone, 'the removal of the INT');
    refused(late, 404, 'INTERFACE_NOT_FOUND', 'the creation on the removed INT');
    assert.deepEqual(await rowsOf(seeded.second.id), { interfaces: 0, instances: 0, bindings: 0 });

    // The removal of a deployment first: the creation that names it is refused.
    const [dropped, named] = await race2(race, removeDeployment(seeded.spare), create(seeded.kept, seeded.spare));
    assertSucceeded(dropped, 'the removal of the deployment');
    refused(named, 400, 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 'the creation naming the removed deployment');
    assert.deepEqual(await rowsOf(seeded.kept.id), { interfaces: 1, instances: 0, bindings: 0 });

    // The creation first: the removal of its deployment is refused, the flow stays whole.
    const [flow, refusedRemoval] = await race2(race, create(seeded.kept, seeded.used), removeDeployment(seeded.used));
    assertSucceeded(flow, 'the creation');
    refused(refusedRemoval, 409, 'DEPLOYMENT_IN_USE', 'the removal of a deployment now used');
    assert.deepEqual([await rowsOf(seeded.kept.id), await deploymentExists(seeded.used), await deploymentExists(seeded.spare)],
      [{ interfaces: 1, instances: 1, bindings: 1 }, true, false]);
    assert.deepEqual(await history(race), [
      { entry: 'app_instances:delete', n: 1 }, { entry: 'interface_bindings:create', n: 2 },
      { entry: 'interface_instances:create', n: 2 }, { entry: 'interfaces:delete', n: 2 },
    ]);
    await assertNoOrphans(race);
  });
}

const reclassify = (interface_instance_id: string, environment: string) => ({ operation: 'reclassify_instance', interface_instance_id, environment });
const attachments = (race: Race) => race.read<{ id: string; environment: string; bindings: string[] }>(
  `SELECT p.id, p.environment, array_agg(b.environment ORDER BY b.id)::text[] AS bindings FROM interface_instances p
     JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
    WHERE p.tenant_id = $1 GROUP BY p.id ORDER BY p.id`, [race.tenantId]);

/** 7. A reclassification against the addition of a binding to the same flow, in both orders. */
async function reclassifyAgainstAddition() {
  await withRace('if04b-reclassify-add', async (race) => {
    const actor = await seedActor(race);
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const flow = await committed(race, apply(actor, { operation: 'create_instance', interface_id: route.id, environment: 'qa', bindings: [route.qaExtract] }));
    const add = { operation: 'create_binding', interface_instance_id: flow!.id, ...route.qaLoad };

    // The reclassification first: the QA binding added to a Test flow is now outside its attachment and needs a confirmation.
    const toTest = await preview(race, actor, reclassify(flow!.id, 'test'));
    const [moved, added] = await race2(race, apply(actor, reclassify(flow!.id, 'test'), toTest.fingerprint), apply(actor, add), undefined, 'interfaces FOR UPDATE');
    assertSucceeded(moved, 'the reclassification');
    const confirm = refused(added, 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', 'the addition to the reclassified flow');
    assert.deepEqual(confirm.preview.gaps.created.map((gap: any) => gap.binding_id), ['new:0']);
    assert.deepEqual(await attachments(race), [{ id: flow!.id, environment: 'test', bindings: ['test'] }]);

    // The addition first: it brings a deployment into the INT's scope, the waiting reclassification stops (409 `retry`); sent again, its preview is stale.
    const toQa = await preview(race, actor, reclassify(flow!.id, 'qa'));
    const [joined, late] = await race2(race, apply(actor, add, confirm.preview.fingerprint), apply(actor, reclassify(flow!.id, 'qa'), toQa.fingerprint), undefined, 'interfaces FOR UPDATE');
    assertSucceeded(joined, 'the confirmed addition');
    refused(late, 409, 'retry', 'the waiting reclassification');
    const stale = refused(await settle(committed(race, apply(actor, reclassify(flow!.id, 'qa'), toQa.fingerprint))), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the stale reclassification');
    assert.equal(stale.preview.usages.length, 2, 'the new preview shows the binding added');
    await committed(race, apply(actor, reclassify(flow!.id, 'qa'), stale.preview.fingerprint));
    assert.deepEqual(await attachments(race), [{ id: flow!.id, environment: 'qa', bindings: ['qa', 'qa'] }]);
    assert.deepEqual(await history(race), [{ entry: 'interface_bindings:create', n: 2 }, { entry: 'interface_bindings:update', n: 3 },
      { entry: 'interface_instances:create', n: 1 }, { entry: 'interface_instances:update', n: 2 }]);
    await assertNoOrphans(race);
  });
}

/** 8. Two reclassifications into the same attachment: the second, previewed before the first, is stale; so is a third. */
async function twoReclassifications() {
  await withRace('if04b-two-reclassifications', async (race) => {
    const actor = await seedActor(race);
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const create = (environment: string, binding: object) =>
      committed(race, apply(actor, { operation: 'create_instance', interface_id: route.id, environment, bindings: [binding] }));
    const qa = await create('qa', route.qaExtract), prod = await create('prod', route.extract), loads = await create('prod', route.load);
    const [first, second, third] = [qa, prod, loads].map((flow) => reclassify(flow!.id, 'test'));
    const seen = await Promise.all([first, second, third].map((command) => preview(race, actor, command)));
    const [one, two] = await race2(race, apply(actor, first, seen[0].fingerprint), apply(actor, second, seen[1].fingerprint), undefined, 'interfaces FOR UPDATE');
    assertSucceeded(one, 'the first reclassification');
    refused(two, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the second reclassification, whose preview came before the first');
    const changed = refused(await settle(committed(race, apply(actor, third, seen[2].fingerprint))), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'a preview from before the first');
    assert.deepEqual(changed.preview.signals.filter((signal: any) => signal.code === 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS').map((signal: any) => signal.interface_instance_ids),
      [[qa!.id, loads!.id].sort()]);
    assert.deepEqual((await attachments(race)).map((row) => [row.id, row.environment, row.bindings]),
      [[qa!.id, 'test', ['test']], [prod!.id, 'prod', ['prod']], [loads!.id, 'prod', ['prod']]].sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)));
    assert.deepEqual(await history(race), [{ entry: 'interface_bindings:create', n: 3 }, { entry: 'interface_bindings:update', n: 1 },
      { entry: 'interface_instances:create', n: 3 }, { entry: 'interface_instances:update', n: 1 }]);
    await assertNoOrphans(race);
  });
}

void runRaceSpecs('interface-instance-commands-race', [
  ['1. two sessions remove the two bindings of a flow: the second asks for a confirmation, one removal of the flow', twoRemovals],
  ['2. a binding added during the removal of the last one, in both orders', addDuringLastRemoval],
  ['3. two flows on one leg pass, two creations of the same cell: the second is refused cleanly', sameCell],
  ['4. a deployment moved between the preview and the confirmation of a binding between environments', deploymentMoves],
  ['5. opposite lock entry orders on shared connections and deployments: both finish', oppositeOrders],
  ['6. a flow created against the removal of its INT and of a deployment', creationAgainstRemovals],
  ['7. a reclassification against the addition of a binding to the same flow, in both orders', reclassifyAgainstAddition],
  ['8. two reclassifications into the same attachment: the previews taken before the first are stale', twoReclassifications],
]);
