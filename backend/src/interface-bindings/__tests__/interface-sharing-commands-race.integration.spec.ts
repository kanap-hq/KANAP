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
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import {
  assert, assertSucceeded, describe, httpStatus, progress, runRaceSpecs, settle, sql, withRace,
  type GateRule, type Outcome, type Race,
} from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceBinding } from '../interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../interface-sharing-commands.service';

// T11 and § 8.2 for the sharing between interfaces: the commands on a shared leg definition and its
// shared configurations against each other, against a binding written by the flow commands and
// against a move of a deployment, on two connections of committed data. Each race: the first party
// runs and pauses (before its commit, or at a lock), the second is seen waiting on a lock of the
// first, then both outcomes, the history and the final rows are checked.

type Mg = EntityManager;
type Actor = { tenantId: string; userId: string; permissions: { applications: 'member' | 'admin'; infrastructure: 'reader' }; isAdmin: boolean };
type Result = { creates: Array<{ table: string; id: string }> } | null;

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

/** A sharing command applied in the party's transaction, under its own operation id when given. */
const share = (actor: Actor, command: object, fingerprint?: string, sourceRef?: string) => (mg: Mg) =>
  wiring(mg).sharing.apply(command, actor, { manager: mg, fingerprint, audit: sourceRef ? { sourceRef } : undefined });
const preview = (race: Race, actor: Actor, command: object) =>
  race.seedWith((r) => wiring(r.manager).sharing.preview(command, actor, { manager: r.manager }));
const committed = <T>(race: Race, work: (mg: Mg) => Promise<T>) => race.seedWith((r) => work(r.manager));
const created = (result: Result, table: string) => result!.creates.find((item) => item.table === table)!.id;

async function seedActor(race: Race): Promise<{ actor: Actor; admin: Actor }> {
  const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'admin', infrastructure: 'reader' }));
  const actor: Actor = { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member', infrastructure: 'reader' }, isAdmin: false };
  return { actor, admin: { ...actor, permissions: { ...actor.permissions, applications: 'admin' } } };
}

/** The seeding helpers of `interface-sharing-commands.integration.spec.ts`, on a committed seed transaction. */
function tools(r: QueryRunner, tenantId: string, actor: Actor) {
  const one = async (text: string, params: unknown[]) => String((await r.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, `${name} ${randomUUID().slice(0, 6)}`, name === 'Hub' || name === 'Mirth']);
  const deploy = (application: string, environment = 'prod', name: string | null = null) => one(
    'INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id', [tenantId, application, environment, name]);
  /** An INT through its middlewares: extract, transform, load. */
  const intf = async (name: string, source: string, target: string, ...middlewares: string[]) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, name, source, target]);
    await r.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, $2, unnest($3::uuid[])', [tenantId, id, middlewares]);
    const legs: Array<{ id: string; leg_type: string }> = await r.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0), ($1, $2, 'transform', 'middleware', 'middleware', 'scheduled', 'etl_batch', 'json', 1),
              ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 2) RETURNING id, leg_type`, [tenantId, id]);
    const leg = (type: string) => legs.find((row) => row.leg_type === type)!.id;
    return { id, extract: leg('extract'), load: leg('load') };
  };
  /** A flow of the INT in `environment`; each binding is `[leg, source, target]`. */
  const flow = async (interfaceId: string, environment: string, ...bindings: Array<[string, string, string]>) => {
    const path = await wiring(r.manager).instances.apply({ operation: 'create_instance', interface_id: interfaceId, environment,
      bindings: bindings.map(([interface_leg_id, source_instance_id, target_instance_id]) => ({ interface_leg_id, source_instance_id, target_instance_id, status: 'active' })) },
    actor, { manager: r.manager });
    return { id: path!.id, bindings: path!.usages.map((usage) => usage.id) };
  };
  /** A sharing command confirmed on its own preview. */
  const confirmed = async (command: object, who: Actor = actor): Promise<Result> =>
    share(who, command, (await wiring(r.manager).sharing.preview(command, who, { manager: r.manager })).fingerprint)(r.manager);
  return { one, app, deploy, intf, flow, confirmed, runner: r };
}
type Tools = ReturnType<typeof tools>;
const seedWith = <T>(race: Race, actor: Actor, fn: (s: Tools) => Promise<T>) => race.seedWith((r) => fn(tools(r, race.tenantId, actor)));

/**
 * Three INTs Records → Laboratory through Hub (A, B, C), each with a production flow that extracts
 * into the same relay. A's extraction promoted with its binding (definition D, configuration K, one
 * link to a connection); B's leg and binding attached to them; C private.
 */
async function world(race: Race, actor: Actor) {
  return seedWith(race, actor, async (s) => {
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, lab, hub), c = await s.intf('Results', records, lab, hub);
    const cells = {
      a: (await s.flow(a.id, 'prod', [a.extract, source, relay])).bindings[0],
      b: (await s.flow(b.id, 'prod', [b.extract, source, relay])).bindings[0],
      c: (await s.flow(c.id, 'prod', [c.extract, source, relay])).bindings[0],
    };
    const promoted = await s.confirmed({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [cells.a] });
    const definition = created(promoted, 'interface_shared_legs'), config = created(promoted, 'interface_shared_configs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition });
    await s.confirmed({ operation: 'attach_binding', interface_binding_id: cells.b, shared_config_id: config });
    const connection = await seedConnection(s.runner, race.tenantId, 'Primary');
    const link = await seedConnectionLink(s.runner, race.tenantId, connection, { shared_config_id: config });
    return { records, lab, hub, source, relay, a, b, c, cells, definition, config, connection, link };
  });
}
type World = Awaited<ReturnType<typeof world>>;
const attachLegC = (race: Race, actor: Actor, w: World) =>
  seedWith(race, actor, (s) => s.confirmed({ operation: 'attach_leg', interface_leg_id: w.c.extract, shared_leg_id: w.definition }));

const HOLD = "SELECT 'race: hold before commit'";

/** The statement the party waits in: `<table> FOR <mode>` for a locking read, else its first words. */
async function waitingOn(race: Race, pid: number): Promise<string> {
  const row = await race.readOne<{ query: string }>('SELECT query FROM pg_stat_activity WHERE pid = $1', [pid]);
  const text = (row?.query ?? '').replace(/\s+/g, ' ').trim();
  const lock = /\bFROM (\w+)\b.*?\bFOR (NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b/i.exec(text);
  return lock ? `${lock[1]} FOR ${lock[2].toUpperCase()}` : text.slice(0, 60);
}

/**
 * The first party runs its whole work and pauses before its commit (or at `rule`, mid-command); the
 * second, started then, must wait on a lock of the first (`expected`, the statement it waits in);
 * both are then let go.
 */
async function race2<T, U>(race: Race, label: string, expected: string, first: (mg: Mg) => Promise<T>, second: (mg: Mg) => Promise<U>, rule?: GateRule) {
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
  const waited = await waitingOn(race, b.pid);
  gate.release();
  const outcomes = [await settle(one), await settle(two)] as [Outcome<T>, Outcome<U>];
  console.log(`        · ${label}: the second waits on ${waited}; ${outcomes.map((o) => (o.ok ? 'ok' : codeOf(o))).join(' / ')}`);
  assert.equal(waited, expected, `${label}: the lock the second party waits on`);
  return outcomes;
}

const codeOf = (outcome: Outcome) => (outcome.ok ? 'ok' : `${httpStatus(outcome.error) ?? 'raw'} ${((outcome.error as HttpException)?.getResponse?.() as any)?.code ?? describe(outcome)}`);

/** The party was refused with `status` and `code` (never a raw database error); returns the body. */
function refused(outcome: Outcome, status: number, code: string, who: string): any {
  assert.ok(!outcome.ok, `${who} must be refused with ${code}; it succeeded`);
  assert.equal(httpStatus(outcome.error), status, `${who}: ${describe(outcome)}`);
  const body = (outcome.error as HttpException).getResponse() as any;
  assert.equal(body.code, code, `${who}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

/** History entries of one operation, by table and action. */
const historyOf = (race: Race, sourceRef: string) => race.read<{ entry: string; n: number }>(
  `SELECT table_name || ':' || action AS entry, count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 GROUP BY 1 ORDER BY 1`,
  [race.tenantId, sourceRef]);

/** The INTs whose leg uses the definition, sorted. */
const usersOfLeg = async (race: Race, definition: string) => (await race.read<{ id: string }>(
  'SELECT interface_id AS id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = $2 ORDER BY 1', [race.tenantId, definition])).map((row) => row.id);
/** The bindings that use the configuration, sorted. */
const usersOfConfig = async (race: Race, config: string) => (await race.read<{ id: string }>(
  'SELECT id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = $2 ORDER BY 1', [race.tenantId, config])).map((row) => row.id);
/** A property of a leg as the screens show it: its definition's when it is shared. */
const legValue = async (race: Race, leg: string, field: string) => (await race.readOne(
  `SELECT CASE WHEN l.shared_leg_id IS NULL THEN l.${field} ELSE d.${field} END AS value FROM interface_legs l
     LEFT JOIN interface_shared_legs d ON d.tenant_id = l.tenant_id AND d.id = l.shared_leg_id WHERE l.tenant_id = $1 AND l.id = $2`, [race.tenantId, leg]))!.value;
/** The definition the leg uses, or null. */
const definitionOf = async (race: Race, leg: string) => (await race.readOne(
  'SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', [race.tenantId, leg]))!.shared_leg_id;
const binding = (race: Race, id: string) => race.readOne('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [race.tenantId, id]);
const exists = async (race: Race, table: 'interface_shared_legs' | 'interface_shared_configs', id: string) =>
  (await race.read(`SELECT 1 FROM ${table} WHERE tenant_id = $1 AND id = $2`, [race.tenantId, id])).length === 1;

/**
 * No empty instance, no binding without its instance, no shared usage off its configuration (leg on
 * another definition, other deployments), no link with no owner or two, no history entry written
 * twice for one object by one operation, anywhere in the tenant.
 */
async function assertConsistent(race: Race) {
  const [row] = await race.read(
    `SELECT (SELECT count(*)::int FROM interface_instances p WHERE p.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)) AS empty_instances,
            (SELECT count(*)::int FROM interface_bindings b WHERE b.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM interface_instances p WHERE p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id)) AS orphan_bindings,
            (SELECT count(*)::int FROM interface_bindings b WHERE b.tenant_id = $1 AND b.shared_config_id IS NOT NULL AND NOT EXISTS (
               SELECT 1 FROM interface_shared_configs c
                 JOIN interface_legs l ON l.tenant_id = c.tenant_id AND l.shared_leg_id = c.shared_leg_id
                WHERE c.tenant_id = b.tenant_id AND c.id = b.shared_config_id AND l.id = b.interface_leg_id AND b.shared_leg_id = c.shared_leg_id
                  AND b.source_instance_id = c.source_instance_id AND b.target_instance_id = c.target_instance_id)) AS stray_usages,
            (SELECT count(*)::int FROM interface_connection_links l WHERE l.tenant_id = $1
               AND (l.interface_binding_id IS NULL) = (l.shared_config_id IS NULL)) AS ownerless_links,
            (SELECT count(*)::int FROM (SELECT 1 FROM audit_log WHERE tenant_id = $1 AND source_ref IS NOT NULL
               GROUP BY source_ref, table_name, record_id, action HAVING count(*) > 1) d) AS duplicate_history`,
    [race.tenantId]);
  assert.deepEqual(row, { empty_instances: 0, orphan_bindings: 0, stray_usages: 0, ownerless_links: 0, duplicate_history: 0 });
}

const interfacesLock = 'interfaces FOR UPDATE';

/** 1. A third INT attaches its leg while a change for all of the definition is confirmed, in both orders. */
async function legUpdateAgainstAttachment() {
  await withRace('if03c-leg-update', async (race) => {
    const { actor } = await seedActor(race);
    const update = (w: World) => ({ operation: 'update_shared_leg', shared_leg_id: w.definition, data_format: 'xml' });
    const attach = (w: World) => ({ operation: 'attach_leg', interface_leg_id: w.c.extract, shared_leg_id: w.definition });

    // The change first: the attachment confirmed on the older definition writes nothing, its new preview shows the new value.
    let w = await world(race, actor);
    let change = await preview(race, actor, update(w));
    const attachment = await preview(race, actor, attach(w));
    assert.deepEqual([change.scope.interface_ids, attachment.requires_confirmation], [[w.a.id, w.b.id].sort(), true]);
    let [refUpdate, refAttach] = [randomUUID(), randomUUID()];
    const [updated, stale] = await race2(race, 'race 1, change first', interfacesLock,
      share(actor, update(w), change.fingerprint, refUpdate), share(actor, attach(w), attachment.fingerprint, refAttach));
    assertSucceeded(updated, 'the change for all');
    const seen = refused(stale, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the attachment confirmed on the older definition');
    assert.deepEqual(seen.preview.differences, [{ table: 'interface_legs', id: w.c.extract, field: 'data_format', before: 'json', after: 'xml' }]);
    assert.deepEqual([await usersOfLeg(race, w.definition), await historyOf(race, refAttach)], [[w.a.id, w.b.id].sort(), []], 'C neither attached nor changed');
    assert.deepEqual(await historyOf(race, refUpdate), [{ entry: 'interface_legs:update', n: 2 }, { entry: 'interface_shared_legs:update', n: 1 }]);
    await committed(race, share(actor, attach(w), seen.preview.fingerprint));
    assert.equal(await legValue(race, w.c.extract, 'data_format'), 'xml', 'the attachment sees the changed definition');

    // The attachment first: the waiting change is stopped at its locks; sent again, its preview is
    // stale and the new one counts C; confirmed, every INT changes under one operation.
    w = await world(race, actor);
    change = await preview(race, actor, update(w));
    [refUpdate, refAttach] = [randomUUID(), randomUUID()];
    const [attached, late] = await race2(race, 'race 1, attachment first', interfacesLock,
      share(actor, attach(w), (await preview(race, actor, attach(w))).fingerprint, refAttach), share(actor, update(w), change.fingerprint, refUpdate));
    assertSucceeded(attached, 'the attachment');
    refused(late, 409, 'retry', 'the change for all waiting on the attachment');
    assert.deepEqual([await historyOf(race, refUpdate), await legValue(race, w.a.extract, 'data_format')], [[], 'json'], 'nothing changed');
    const again = refused(await settle(committed(race, share(actor, update(w), change.fingerprint))), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the change sent again');
    assert.deepEqual([again.preview.scope.interface_ids, again.preview.differences.map((d: any) => d.id).sort()],
      [[w.a.id, w.b.id, w.c.id].sort(), [w.a.extract, w.b.extract, w.c.extract].sort()], 'the new preview has the new scope');
    const ref = randomUUID();
    await committed(race, share(actor, update(w), again.preview.fingerprint, ref));
    assert.deepEqual(await historyOf(race, ref), [{ entry: 'interface_legs:update', n: 3 }, { entry: 'interface_shared_legs:update', n: 1 }]);
    await assertConsistent(race);
  });
}

/** 2. A third INT attaches its binding while a change for all of the configuration (a replacement of its relay) is confirmed, in both orders. */
async function configUpdateAgainstAttachment() {
  await withRace('if03c-config-update', async (race) => {
    const { actor } = await seedActor(race);
    const setup = async () => {
      const w = await world(race, actor);
      await attachLegC(race, actor, w);
      return { ...w, otherRelay: await seedWith(race, actor, (s) => s.deploy(w.hub, 'prod', 'Backup')) };
    };
    type W = Awaited<ReturnType<typeof setup>>;
    const update = (w: W) => ({ operation: 'update_shared_config', shared_config_id: w.config, target_instance_id: w.otherRelay, env_notes: 'Night' });
    const attach = (w: W) => ({ operation: 'attach_binding', interface_binding_id: w.cells.c, shared_config_id: w.config });

    // The replacement first: the attachment waits, then stops at its locks (a deployment entered
    // the scope); sent again on its older preview: 409 with the move shown; confirmed, it follows.
    let w = await setup();
    let change = await preview(race, actor, update(w));
    let attachment = await preview(race, actor, attach(w));
    assert.deepEqual([change.scope.interface_instance_count, attachment.requires_confirmation], [2, false]);
    let [refUpdate, refAttach] = [randomUUID(), randomUUID()];
    const [replaced, waiting] = await race2(race, 'race 2, replacement first', interfacesLock,
      share(actor, update(w), change.fingerprint, refUpdate), share(actor, attach(w), attachment.fingerprint, refAttach));
    assertSucceeded(replaced, 'the replacement');
    refused(waiting, 409, 'retry', 'the attachment waiting on the replacement');
    const kept = await binding(race, w.cells.c);
    assert.deepEqual([kept.shared_config_id, kept.target_instance_id, await historyOf(race, refAttach)], [null, w.relay, []], 'C untouched');
    assert.deepEqual(await historyOf(race, refUpdate), [{ entry: 'interface_bindings:update', n: 2 }, { entry: 'interface_shared_configs:update', n: 1 }]);
    const seen = refused(await settle(committed(race, share(actor, attach(w), attachment.fingerprint))), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the attachment sent again');
    assert.deepEqual([seen.preview.requires_confirmation, seen.preview.differences.map((d: any) => [d.field, d.after])],
      [true, [['target_instance_id', w.otherRelay], ['env_notes', 'Night']]]);
    await committed(race, share(actor, attach(w), seen.preview.fingerprint));
    assert.equal((await binding(race, w.cells.c)).target_instance_id, w.otherRelay, 'the attachment sees the replaced configuration');

    // The attachment first: the change waits, then answers 409 with C in its new scope; confirmed, C follows too.
    w = await setup();
    change = await preview(race, actor, update(w));
    attachment = await preview(race, actor, attach(w));
    [refUpdate, refAttach] = [randomUUID(), randomUUID()];
    const [attached, late] = await race2(race, 'race 2, attachment first', interfacesLock,
      share(actor, attach(w), attachment.fingerprint, refAttach), share(actor, update(w), change.fingerprint, refUpdate));
    assertSucceeded(attached, 'the attachment');
    const stale = refused(late, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the change confirmed before the attachment');
    assert.deepEqual([stale.preview.scope.interface_ids, stale.preview.scope.interface_instance_count], [[w.a.id, w.b.id, w.c.id].sort(), 3], 'the new scope');
    assert.deepEqual([await historyOf(race, refUpdate), (await binding(race, w.cells.a)).target_instance_id], [[], w.relay], 'nothing replaced');
    const ref = randomUUID();
    await committed(race, share(actor, update(w), stale.preview.fingerprint, ref));
    for (const id of [w.cells.a, w.cells.b, w.cells.c]) assert.equal((await binding(race, id)).target_instance_id, w.otherRelay);
    assert.deepEqual(await historyOf(race, ref), [{ entry: 'interface_bindings:update', n: 3 }, { entry: 'interface_shared_configs:update', n: 1 }]);
    await assertConsistent(race);
  });
}

/** 3. An attachment against the deletion of its shared resource (configuration, then definition), in both orders. */
async function attachmentAgainstDeletion() {
  await withRace('if03c-deletions', async (race) => {
    const { actor, admin } = await seedActor(race);
    const w = await world(race, actor);
    await attachLegC(race, actor, w);
    const spareConfig = () => seedWith(race, actor, async (s) => created(await s.confirmed({ operation: 'create_shared_config', shared_leg_id: w.definition,
      source_instance_id: w.source, target_instance_id: w.relay, status: 'active' }), 'interface_shared_configs'));
    const attachBinding = (config: string) => ({ operation: 'attach_binding', interface_binding_id: w.cells.c, shared_config_id: config });
    const dropConfig = (config: string) => ({ operation: 'delete_shared_config', shared_config_id: config });
    const deleted = async (command: object) => share(admin, command, (await preview(race, admin, command)).fingerprint);

    // The deletion first: the attachment finds no configuration.
    let config = await spareConfig();
    let attach = share(actor, attachBinding(config), (await preview(race, actor, attachBinding(config))).fingerprint);
    const [dropped, missing] = await race2(race, 'race 3, configuration deleted first', 'interface_shared_configs FOR UPDATE', await deleted(dropConfig(config)), attach);
    assertSucceeded(dropped, 'the deletion of the configuration');
    refused(missing, 404, 'INTERFACE_SHARED_CONFIG_NOT_FOUND', 'the attachment to the deleted configuration');
    assert.deepEqual([await exists(race, 'interface_shared_configs', config), (await binding(race, w.cells.c)).shared_config_id], [false, null]);

    // The attachment first: the deletion is stopped at its locks; sent again, it is refused: in use.
    config = await spareConfig();
    attach = share(actor, attachBinding(config), (await preview(race, actor, attachBinding(config))).fingerprint);
    const [attached, stopped] = await race2(race, 'race 3, configuration attached first', 'interface_shared_configs FOR UPDATE', attach, await deleted(dropConfig(config)));
    assertSucceeded(attached, 'the attachment');
    refused(stopped, 409, 'retry', 'the deletion waiting on the attachment');
    refused(await settle(committed(race, await deleted(dropConfig(config)))), 400, 'INTERFACE_SHARED_CONFIG_IN_USE', 'the deletion sent again');
    assert.deepEqual([await exists(race, 'interface_shared_configs', config), await usersOfConfig(race, config)], [true, [w.cells.c]]);

    // The same for a definition and the leg of a fourth INT.
    const { e, definitions } = await seedWith(race, actor, async (s) => {
      const intf = await s.intf('Invoices', w.records, w.lab, w.hub);
      await s.flow(intf.id, 'prod', [intf.extract, w.source, w.relay]);
      const definition = async (name: string) => created(await s.confirmed({ operation: 'create_shared_leg', name, leg_type: 'extract', business_application_id: w.records,
        middleware_application_id: w.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
      return { e: intf, definitions: [await definition('Records to Hub'), await definition('Records to Hub 2')] };
    });
    const attachLeg = (definition: string) => ({ operation: 'attach_leg', interface_leg_id: e.extract, shared_leg_id: definition });
    const dropLeg = (definition: string) => ({ operation: 'delete_shared_leg', shared_leg_id: definition });
    const [gone, noLeg] = await race2(race, 'race 3, definition deleted first', 'interface_shared_legs FOR UPDATE',
      await deleted(dropLeg(definitions[0])), share(actor, attachLeg(definitions[0]), (await preview(race, actor, attachLeg(definitions[0]))).fingerprint));
    assertSucceeded(gone, 'the deletion of the definition');
    refused(noLeg, 404, 'INTERFACE_SHARED_LEG_NOT_FOUND', 'the attachment to the deleted definition');
    assert.deepEqual([await exists(race, 'interface_shared_legs', definitions[0]), await definitionOf(race, e.extract)], [false, null]);
    const [legAttached, legStopped] = await race2(race, 'race 3, definition attached first', 'interface_shared_legs FOR UPDATE',
      share(actor, attachLeg(definitions[1]), (await preview(race, actor, attachLeg(definitions[1]))).fingerprint), await deleted(dropLeg(definitions[1])));
    assertSucceeded(legAttached, 'the attachment of the leg');
    refused(legStopped, 409, 'retry', 'the deletion waiting on the attachment of the leg');
    refused(await settle(committed(race, await deleted(dropLeg(definitions[1])))), 400, 'INTERFACE_SHARED_LEG_IN_USE', 'the deletion sent again');
    assert.deepEqual([await exists(race, 'interface_shared_legs', definitions[1]), await usersOfLeg(race, definitions[1])], [true, [e.id]]);
    await assertConsistent(race);
  });
}

/** 4. Two sessions make the two last usages of a configuration independent, then it is deleted. */
async function lastUsagesDetached() {
  await withRace('if03c-last-usages', async (race) => {
    const { actor, admin } = await seedActor(race);
    const w = await world(race, actor);
    const detach = (id: string) => ({ operation: 'detach_binding', interface_binding_id: id });
    for (const id of [w.cells.a, w.cells.b]) assert.equal((await preview(race, actor, detach(id))).requires_confirmation, false);
    const [refA, refB] = [randomUUID(), randomUUID()];
    const outcomes = await race2(race, 'race 4, two detachments', interfacesLock, share(actor, detach(w.cells.a), undefined, refA), share(actor, detach(w.cells.b), undefined, refB));
    outcomes.forEach((outcome, i) => assertSucceeded(outcome, `detachment ${i + 1}`));
    for (const ref of [refA, refB]) {
      assert.deepEqual(await historyOf(race, ref), [{ entry: 'interface_bindings:update', n: 1 }, { entry: 'interface_connection_links:create', n: 1 }]);
    }
    assert.deepEqual([await exists(race, 'interface_shared_configs', w.config), await usersOfConfig(race, w.config)], [true, []],
      'the configuration survives its last usage');
    const links = () => race.read('SELECT interface_binding_id, shared_config_id, connection_id FROM interface_connection_links WHERE tenant_id = $1 ORDER BY interface_binding_id NULLS FIRST',
      [race.tenantId]);
    assert.deepEqual(await links(), [{ interface_binding_id: null, shared_config_id: w.config, connection_id: w.connection },
      ...[w.cells.a, w.cells.b].sort().map((id) => ({ interface_binding_id: id, shared_config_id: null, connection_id: w.connection }))], 'one copy per binding');

    const drop = { operation: 'delete_shared_config', shared_config_id: w.config };
    const seen = await preview(race, admin, drop);
    assert.deepEqual([seen.blockers, seen.requires_confirmation], [[], true]);
    const ref = randomUUID();
    await committed(race, share(admin, drop, seen.fingerprint, ref));
    assert.deepEqual(await historyOf(race, ref), [{ entry: 'interface_connection_links:delete', n: 1 }, { entry: 'interface_shared_configs:delete', n: 1 }]);
    assert.deepEqual([await exists(race, 'interface_shared_configs', w.config), (await links()).map((row) => row.interface_binding_id)],
      [false, [w.cells.a, w.cells.b].sort()], 'the private copies and their connection stay');
    await assertConsistent(race);
  });
}

/** 5. Two commands from two INTs that share the definition, entered in opposite orders: the leg of one made independent, a binding of the other attached. */
async function oppositeEntries() {
  await withRace('if03c-opposite', async (race) => {
    const { actor } = await seedActor(race);
    const detachLeg = (w: World) => share(actor, { operation: 'detach_leg', interface_leg_id: w.a.extract });
    const attach = (w: World) => share(actor, { operation: 'attach_binding', interface_binding_id: w.cells.c, shared_config_id: w.config });
    const definitionsHeld: GateRule = { label: 'definitions locked', when: 'after', match: sql.lockOn('interface_shared_legs') };
    const configurationsHeld: GateRule = { label: 'configurations locked', when: 'after', match: sql.lockOn('interface_shared_configs') };
    for (const round of ['detachment', 'attachment'] as const) {
      const w = await world(race, actor);
      await attachLegC(race, actor, w);
      const outcomes = round === 'detachment'
        ? await race2(race, 'race 5, the leg of A made independent first', interfacesLock, detachLeg(w), attach(w), definitionsHeld)
        : await race2(race, 'race 5, the binding of C attached first', interfacesLock, attach(w), detachLeg(w), configurationsHeld);
      outcomes.forEach((outcome, i) => assertSucceeded(outcome, `party ${i + 1} of the ${round} round`));
      assert.deepEqual([await usersOfLeg(race, w.definition), await usersOfConfig(race, w.config)],
        [[w.b.id, w.c.id].sort(), [w.cells.b, w.cells.c].sort()], `${round} round: both written`);
      assert.equal((await binding(race, w.cells.a)).shared_config_id, null);
    }
    await assertConsistent(race);
  });
}

/** 6. A deployment of a configuration changes environment between the preview and the confirmation of an attachment, in both orders. */
async function deploymentMoves() {
  await withRace('if03c-deployment-moves', async (race) => {
    const { actor } = await seedActor(race);
    const w = await world(race, actor);
    await attachLegC(race, actor, w);
    const spare = (name: string) => seedWith(race, actor, async (s) => {
      const relay = await s.deploy(w.hub, 'prod', name);
      return { relay, config: created(await s.confirmed({ operation: 'create_shared_config', shared_leg_id: w.definition,
        source_instance_id: w.source, target_instance_id: relay, status: 'active' }), 'interface_shared_configs') };
    });
    const attachTo = (config: string) => ({ operation: 'attach_binding', interface_binding_id: w.cells.c, shared_config_id: config });
    const move = async (id: string) => {
      const change = { operation: 'change_deployment_environment', app_instance_id: id, environment: 'qa' };
      const { fingerprint } = await committed(race, (mg) => wiring(mg).deployments.previewEnvironmentChange(change, actor, { manager: mg }));
      return (mg: Mg) => wiring(mg).deployments.applyEnvironmentChange(change, actor, { manager: mg, fingerprint });
    };
    const environmentOf = async (id: string) => (await race.readOne('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', [race.tenantId, id]))!.environment;

    // The move first: the confirmation of the older preview writes nothing; the new preview shows the gap.
    let target = await spare('Spare');
    let seen = await preview(race, actor, attachTo(target.config));
    assert.deepEqual([seen.requires_confirmation, seen.gaps], [true, []]);
    let ref = randomUUID();
    // A deployment a shared configuration names changes environment through its own previewed change.
    const [moved, confirmation] = await race2(race, 'race 6, move first', 'app_instances FOR SHARE', await move(target.relay), share(actor, attachTo(target.config), seen.fingerprint, ref));
    assertSucceeded(moved, 'the move of the deployment');
    const changed = refused(confirmation, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the confirmation of the older preview');
    assert.equal(changed.preview.gaps.length, 1, 'the new preview shows the gap between environments');
    assert.deepEqual([await historyOf(race, ref), (await binding(race, w.cells.c)).shared_config_id, await environmentOf(target.relay)], [[], null, 'qa']);

    // The attachment first: the move waits, then stops; the deployment keeps the environment the attachment was confirmed on.
    target = await spare('Spare 2');
    seen = await preview(race, actor, attachTo(target.config));
    ref = randomUUID();
    const [attached, late] = await race2(race, 'race 6, attachment first', 'app_instances FOR UPDATE', share(actor, attachTo(target.config), seen.fingerprint, ref), await move(target.relay));
    assertSucceeded(attached, 'the attachment');
    refused(late, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the later move');
    const cell = await binding(race, w.cells.c);
    assert.deepEqual([cell.shared_config_id, cell.target_instance_id, await environmentOf(target.relay)], [target.config, target.relay, 'prod']);
    await assertConsistent(race);
  });
}

/** 7. A promotion of a leg against a private binding added to the same leg by the flow commands, through another middleware, in both orders. */
async function promotionAgainstBinding() {
  await withRace('if03c-promotion', async (race) => {
    const { actor } = await seedActor(race);
    const setup = () => seedWith(race, actor, async (s) => {
      const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub'), mirth = await s.app('Mirth');
      const x = await s.intf('Movements', records, lab, hub, mirth);
      const prod = await s.flow(x.id, 'prod', [x.extract, await s.deploy(records), await s.deploy(hub)]);
      const mirthQa = await s.deploy(mirth, 'qa');
      const qa = await s.flow(x.id, 'qa', [x.load, mirthQa, await s.deploy(lab, 'qa')]);
      return { x, prod, add: { operation: 'create_binding', interface_instance_id: qa.id, interface_leg_id: x.extract,
        source_instance_id: await s.deploy(records, 'qa'), target_instance_id: mirthQa, status: 'active' } };
    });
    const promote = (w: Awaited<ReturnType<typeof setup>>) => share(actor, { operation: 'promote_leg', interface_leg_id: w.x.extract, binding_ids: [w.prod.bindings[0]] });
    const add = (w: Awaited<ReturnType<typeof setup>>) => (mg: Mg) => wiring(mg).instances.apply(w.add, actor, { manager: mg });
    const definitions = async () => (await race.readOne('SELECT count(*)::int AS n FROM interface_shared_legs WHERE tenant_id = $1', [race.tenantId]))!.n;
    const extracts = async (x: { id: string; extract: string }) => (await race.readOne(
      'SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', [race.tenantId, x.extract]))!.n;

    // The promotion first: the binding through Mirth no longer fits the definition (Hub) and is refused.
    let w = await setup();
    assert.deepEqual((await race.seedWith((r) => wiring(r.manager).instances.preview(w.add, actor, { manager: r.manager }))).blockers, [], 'alone, the binding passes');
    const [promoted, refusedBinding] = await race2(race, 'race 7, promotion first', interfacesLock, promote(w), add(w));
    assertSucceeded(promoted, 'the promotion');
    refused(refusedBinding, 400, 'INTERFACE_SHARING_CELL_MIDDLEWARE', 'the binding through another middleware than the definition');
    assert.deepEqual([await definitions(), await extracts(w.x), await definitionOf(race, w.x.extract) !== null], [1, 1, true]);

    // The binding first: the promotion is stopped at its locks; sent again, it sees both relays and refuses.
    w = await setup();
    const [added, stopped] = await race2(race, 'race 7, binding first', interfacesLock, add(w), promote(w));
    assertSucceeded(added, 'the binding');
    refused(stopped, 409, 'retry', 'the promotion waiting on the binding');
    refused(await settle(committed(race, promote(w))), 400, 'INTERFACE_SHARING_CELL_MIDDLEWARE', 'the promotion sent again');
    assert.deepEqual([await definitions(), await extracts(w.x), await definitionOf(race, w.x.extract)], [1, 2, null], 'no definition for this leg');
    await assertConsistent(race);
  });
}

async function simultaneousBindingPromotions() {
  await withRace('binding-promotion', async (race) => {
    const { actor } = await seedActor(race);
    const w = await world(race, actor);
    await attachLegC(race, actor, w);
    const command = { operation: 'promote_binding', interface_binding_id: w.cells.c };
    const { fingerprint } = await preview(race, actor, command);
    const secondRef = randomUUID();
    const [first, second] = await race2(race, 'same binding twice', interfacesLock,
      share(actor, command, fingerprint), share(actor, command, fingerprint, secondRef));
    assertSucceeded(first, 'the first promotion');
    const stale = refused(second, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the second promotion');
    assert.equal(stale.preview.blockers[0].code, 'INTERFACE_SHARING_BINDING_SHARED');
    assert.deepEqual(await historyOf(race, secondRef), []);
    const configs = await race.read('SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $2', [race.tenantId, w.definition]);
    assert.equal(configs.length, 2, 'the original configuration and one new configuration');
    await assertConsistent(race);
  });
}

async function competingTreatments() {
  await withRace('treatment-reuse', async race => {
    const { actor } = await seedActor(race);
    const w = await world(race, actor);
    const create = { operation: 'create_instance', interface_id: w.a.id, environment: 'test',
      bindings: [{ interface_leg_id: w.a.extract, source_binding_id: w.cells.c }] };
    const opts = (manager: Mg) => ({ manager, treatments: true });
    const firstPreview = await committed(race, mg => wiring(mg).instances.preview(create, actor, opts(mg)));
    const rejected = randomUUID();
    const add = (mg: Mg, sourceRef = randomUUID()) => wiring(mg).instances.apply(create, actor,
      { ...opts(mg), fingerprint: firstPreview.fingerprint, audit: { sourceRef } });
    const [added, duplicate] = await race2(race, 'same private result in two drafts', interfacesLock, add, mg => add(mg, rejected));
    assertSucceeded(added, 'first draft');
    refused(duplicate, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'second draft');
    assert.deepEqual(await historyOf(race, rejected), []);
    const config = (await binding(race, w.cells.c))!.shared_config_id as string;
    const users = await usersOfConfig(race, config);
    assert.equal(users.length, 2);
    const edit = { operation: 'update_shared_config', shared_config_id: config, source_endpoint: '/new' };
    const previewOf = (command: object) => committed(race, mg => wiring(mg).sharing.preview(command, actor, opts(mg)));
    const apply = (command: object, fingerprint: string, sourceRef = randomUUID()) => (mg: Mg) =>
      wiring(mg).sharing.apply(command, actor, { ...opts(mg), fingerprint, audit: { sourceRef } });
    const other = { ...edit, target_endpoint: '/other' };
    const [saved, stale] = await race2(race, 'competing shared edits', interfacesLock,
      apply(edit, (await previewOf(edit)).fingerprint), apply(other, (await previewOf(other)).fingerprint, rejected));
    assertSucceeded(saved, 'first edit');
    refused(stale, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'second edit');
    const configRow = () => race.readOne('SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [race.tenantId, config]);
    assert.equal((await configRow())!.target_endpoint, null);
    const remove = (interface_binding_id: string) => ({ operation: 'delete_binding', interface_binding_id });
    const erase = async (id: string) => {
      const command = remove(id);
      const { fingerprint } = await committed(race, mg => wiring(mg).instances.preview(command, actor, opts(mg)));
      return (mg: Mg) => wiring(mg).instances.apply(command, actor, { ...opts(mg), fingerprint });
    };
    const editBeforeDelete = await previewOf(other);
    const [removed, lost] = await race2(race, 'remove one usage during confirmation', interfacesLock,
      await erase(users[0]), apply(other, editBeforeDelete.fingerprint, rejected));
    assertSucceeded(removed, 'first removal');
    refused(lost, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'propagation over a changed scope');
    const reuse = { operation: 'create_instance', interface_id: w.b.id, environment: 'test',
      bindings: [{ interface_leg_id: w.b.extract, shared_config_id: config }] };
    const { fingerprint } = await committed(race, mg => wiring(mg).instances.preview(reuse, actor, opts(mg)));
    const [last, obsolete] = await race2(race, 'last usage disappears during reuse', interfacesLock, await erase(users[1]),
      mg => wiring(mg).instances.apply(reuse, actor, { ...opts(mg), fingerprint, audit: { sourceRef: rejected } }));
    assertSucceeded(last, 'last removal');
    refused(obsolete, 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'stale reuse');
    assert.deepEqual(await historyOf(race, rejected), []);
    assert.deepEqual(await usersOfConfig(race, config), []);
    assert.equal((await configRow())!.source_endpoint, '/new');
    await assertConsistent(race);
  });
}

void runRaceSpecs('interface-sharing-commands-race', [
  ['independent promotion, competing edits and removal of the last usage', competingTreatments],
  ['1. a third INT attaches its leg during a change for all of the definition, in both orders', legUpdateAgainstAttachment],
  ['2. a third INT attaches its binding during a change for all of the configuration (replacement), in both orders', configUpdateAgainstAttachment],
  ['3. an attachment against the deletion of its configuration or definition, in both orders', attachmentAgainstDeletion],
  ['4. two detachments of the last two usages: the configuration survives, then is deleted', lastUsagesDetached],
  ['5. a leg made independent and a binding attached from two INTs of one definition: no deadlock', oppositeEntries],
  ['6. a deployment of a configuration moved between the preview and the confirmation of an attachment', deploymentMoves],
  ['two confirmations to share the same private binding', simultaneousBindingPromotions],
  ['7. a promotion against a private binding added to the same leg', promotionAgainstBinding],
]);
