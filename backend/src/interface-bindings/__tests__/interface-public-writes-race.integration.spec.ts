// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { HttpException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Asset } from '../../assets/asset.entity';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedApps, seedConnection, seedConnectionLink, seedInterface } from '../../interfaces/__tests__/interface-seed-helpers';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import {
  assert, assertSucceeded, describe, httpStatus, progress, runRaceSpecs, settle, sql, withRace,
  type GateRule, type Outcome, type Race,
} from '../../spend/__tests__/race-harness';

// The public writes of network links on two connections of committed data: a series link from a
// connection against the removal of a link or of a binding, and two series links that name the same
// bindings. The first party runs and pauses before its commit; the second, started then, is seen
// waiting on a lock of the first (or, where no lock is shared, finishing); both outcomes, the history
// and the final rows are checked. Each race runs on its own tenant, dropped afterwards.

type Mg = EntityManager;

function seriesLink(mg: Mg) {
  const read = async () => ({ lifecycleStates: [{ code: 'active' }] });
  const settings = { getSettings: read, getSettingsForWrite: read, getClassificationCatalog: async () => DEFAULT_CLASSIFICATION_CATALOG } as any;
  return new ConnectionsListService(mg.getRepository(Connection), mg.getRepository(ConnectionServer), mg.getRepository(ConnectionProtocol),
    mg.getRepository(ConnectionLeg), mg.getRepository(Asset), settings);
}

const link = (race: Race, connection: string, bindingIds: string[], userId: string) => (mg: Mg) =>
  seriesLink(mg).bulkLinkInterfaceBindings(connection, race.tenantId, bindingIds, userId, { manager: mg });

/** Two people, and three interfaces with one production binding each. */
async function world(race: Race) {
  return race.seedWith(async (r) => {
    const ada = await seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member', infrastructure: 'member' });
    const bob = await seedPerson(r, race.tenantId, { first: 'Bob', last: 'Race' }, { applications: 'member', infrastructure: 'member' });
    const apps = await seedApps(r, race.tenantId);
    const [b0, b1, b2] = [
      (await seedInterface(r, race.tenantId, apps, { name: 'Orders' })).bindingId,
      (await seedInterface(r, race.tenantId, apps, { name: 'Invoices' })).bindingId,
      (await seedInterface(r, race.tenantId, apps, { name: 'Payments' })).bindingId,
    ];
    return { ada: ada.id, bob: bob.id, b0, b1, b2 };
  });
}

const HOLD = "SELECT 'race: hold before commit'";

/** The row lock modes of `pg_locks` (the tuple lock a waiter holds while it waits for the row). */
const TUPLE_MODES: Record<string, string> = {
  AccessShareLock: 'FOR KEY SHARE', RowShareLock: 'FOR SHARE', ExclusiveLock: 'FOR NO KEY UPDATE', AccessExclusiveLock: 'FOR UPDATE',
};

/**
 * The row lock the party waits for, `<table> FOR <mode>`, read from the tuple lock it holds in `pg_locks`
 * (the statement text of `pg_stat_activity` is cut before the `FOR` of a long ORM query); else its statement's first words.
 */
async function waitingOn(race: Race, pid: number): Promise<string> {
  const tuple = await race.readOne<{ rel: string; mode: string }>(
    "SELECT relation::regclass::text AS rel, mode FROM pg_locks WHERE pid = $1 AND locktype = 'tuple'", [pid]);
  if (tuple) return `${tuple.rel} ${TUPLE_MODES[tuple.mode] ?? tuple.mode}`;
  const row = await race.readOne<{ query: string }>('SELECT query FROM pg_stat_activity WHERE pid = $1', [pid]);
  return (row?.query ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

const codeOf = (outcome: Outcome) => (outcome.ok ? 'ok' : `${httpStatus(outcome.error) ?? 'raw'} ${describe(outcome)}`);

/**
 * The first party runs its whole work and pauses before its commit (or at `rule`, mid-command); the
 * second, started then, must wait on a lock of the first (`expected`, the row lock it waits for), or
 * finish when `expected` is null; both are then let go.
 */
async function race2<T, U>(
  race: Race, label: string, expected: string | null, first: (mg: Mg) => Promise<T>, second: (mg: Mg) => Promise<U>, rule?: GateRule,
) {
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
  const state = await progress(two, { party: b });
  const waited = state === 'blocked' ? await waitingOn(race, b.pid) : null;
  gate.release();
  const outcomes = [await settle(one), await settle(two)] as [Outcome<T>, Outcome<U>];
  console.log(`        · ${label}: the second ${waited ? `waits on ${waited}` : state}; ${outcomes.map(codeOf).join(' / ')}`);
  assert.equal(state, expected ? 'blocked' : 'settled', `${label}: the second party ${expected ? 'waits on a lock of the first' : 'shares no lock with the first'}`);
  assert.equal(waited, expected, `${label}: the lock the second party waits on`);
  return outcomes;
}

/** History entries of a person, `table:action` with their count, and the risk mode each connection entry ends with. */
const historyOf = (race: Race, userId: string) => race.read<{ entry: string; n: number }>(
  `SELECT table_name || ':' || action || COALESCE(':' || (after_json->>'risk_mode'), '') AS entry, count(*)::int AS n
     FROM audit_log WHERE tenant_id = $1 AND user_id = $2 GROUP BY 1 ORDER BY 1`, [race.tenantId, userId]);

const linksOf = async (race: Race, connection: string) => (await race.read<{ interface_binding_id: string }>(
  'SELECT interface_binding_id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2 ORDER BY 1',
  [race.tenantId, connection])).map((row) => row.interface_binding_id);
const modeOf = async (race: Race, connection: string) =>
  (await race.readOne<{ risk_mode: string }>('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [race.tenantId, connection]))!.risk_mode;

/** No link without its owner, no record written twice by one person, no history entry for a link that never was. */
async function assertConsistent(race: Race) {
  const [row] = await race.read(
    `SELECT (SELECT count(*)::int FROM interface_connection_links l WHERE l.tenant_id = $1
               AND (l.interface_binding_id IS NULL) = (l.shared_config_id IS NULL)) AS ownerless_links,
            (SELECT count(*)::int FROM (SELECT 1 FROM audit_log WHERE tenant_id = $1
               GROUP BY user_id, table_name, record_id, action HAVING count(*) > 1) d) AS duplicate_history,
            (SELECT count(*)::int FROM interface_connection_links l WHERE l.tenant_id = $1 AND NOT EXISTS (
               SELECT 1 FROM audit_log a WHERE a.tenant_id = l.tenant_id AND a.table_name = 'interface_connection_links'
                 AND a.record_id = l.id AND a.action = 'create')) AS unrecorded_links`,
    [race.tenantId]);
  return row;
}

/** 1. A series link against the removal of the last link of the same connection, in both orders. */
async function seriesAgainstLastLinkRemoval() {
  await withRace('if04a-last-link', async (race) => {
    for (const round of ['series first', 'removal first'] as const) {
      const w = await world(race);
      const { connection, last } = await race.seedWith(async (r) => {
        const connection = await seedConnection(r, race.tenantId, `Shared ${round}`);
        return { connection, last: await seedConnectionLink(r, race.tenantId, connection, { interface_binding_id: w.b0 }) };
      });
      const series = link(race, connection, [w.b2, w.b1], w.ada);
      const removal = (mg: Mg) => services(mg).bindings.deleteConnectionLink(w.b0, last, w.bob, { manager: mg });
      const outcomes = round === 'series first'
        ? await race2(race, `race 1, ${round}`, 'connections FOR UPDATE', series, removal)
        : await race2(race, `race 1, ${round}`, 'connections FOR UPDATE', removal, series);
      outcomes.forEach((outcome, i) => assertSucceeded(outcome, `party ${i + 1} of the ${round} round`));
      assert.deepEqual([await linksOf(race, connection), await modeOf(race, connection)], [[w.b1, w.b2].sort(), 'derived'],
        `${round}: the series' links stay, the mode follows them`);
      // Series first: the removal leaves two links, no change of mode. Removal first: manual, then derived again by the series.
      assert.deepEqual([await historyOf(race, w.ada), await historyOf(race, w.bob)], round === 'series first'
        ? [[{ entry: 'interface_connection_links:create', n: 2 }], [{ entry: 'interface_connection_links:delete', n: 1 }]]
        : [[{ entry: 'connections:update:derived', n: 1 }, { entry: 'interface_connection_links:create', n: 2 }],
          [{ entry: 'connections:update:manual', n: 1 }, { entry: 'interface_connection_links:delete', n: 1 }]], `${round}: one entry per link and per connection changed`);
    }
    assert.deepEqual(await assertConsistent(race), { ownerless_links: 0, duplicate_history: 0, unrecorded_links: 0 },
      'the seeded links are gone, every other one recorded');
  });
}

/**
 * 2. A series link against the removal of one of its bindings, in both orders, and with the series paused
 * after its links: the link stands with its binding, or neither. The series dates the interfaces of its
 * links last (their history), skipping an interface another write holds: the removal, waiting on the
 * binding the series holds, never waits for it in return.
 */
async function seriesAgainstBindingRemoval() {
  await withRace('if04a-binding-removal', async (race) => {
    const linksWritten: GateRule = { label: 'links written', when: 'after', match: sql.insertInto('interface_connection_links') };
    for (const round of ['series first', 'series paused after its links', 'removal first'] as const) {
      const w = await world(race);
      const connection = await race.seedWith((r) => seedConnection(r, race.tenantId, `Uplink ${round}`, { risk_mode: 'manual' }));
      const series = link(race, connection, [w.b1, w.b2], w.ada);
      const removal = (mg: Mg) => services(mg).bindings.delete(w.b1, w.bob, { manager: mg });
      if (round !== 'removal first') {
        const [linked, removed] = round === 'series first'
          ? await race2(race, `race 2, ${round}`, 'interfaces FOR UPDATE', series, removal)
          : await race2(race, `race 2, ${round}`, 'interface_bindings FOR UPDATE', series, removal, linksWritten);
        assertSucceeded(linked, 'the series');
        assertSucceeded(removed, 'the removal of the binding');
        assert.deepEqual([await linksOf(race, connection), await modeOf(race, connection)], [[w.b2], 'derived'], 'b1 gone with its link');
        assert.deepEqual([await historyOf(race, w.ada), await historyOf(race, w.bob)], [
          [{ entry: 'connections:update:derived', n: 1 }, { entry: 'interface_connection_links:create', n: 2 }],
          [{ entry: 'interface_bindings:delete', n: 1 }, { entry: 'interface_connection_links:delete', n: 1 },
            { entry: 'interface_instances:delete', n: 1 }],
        ], 'the link removed with its binding is recorded, and the instance left empty');
      } else {
        const [removed, late] = await race2(race, `race 2, ${round}`, 'interface_bindings FOR KEY SHARE', removal, series);
        assertSucceeded(removed, 'the removal of the binding');
        assert.ok(!late.ok && httpStatus(late.error) === 404 && /Binding not found/.test((late.error as HttpException).message),
          `the series names a binding gone: 404, never a raw key error; ${describe(late)}`);
        assert.deepEqual([await linksOf(race, connection), await modeOf(race, connection), await historyOf(race, w.ada)], [[], 'manual', []],
          'nothing written for any binding of the series');
      }
      const [{ n }] = await race.read<{ n: number }>('SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [race.tenantId, w.b1]);
      assert.equal(n, 0, `${round}: the binding is gone`);
    }
    assert.deepEqual(await assertConsistent(race), { ownerless_links: 0, duplicate_history: 0, unrecorded_links: 0 });
  });
}

/** 3. Two series links on two connections that name the same bindings, in opposite selection orders: no deadlock. */
async function twoSeriesOnSharedBindings() {
  await withRace('if04a-two-series', async (race) => {
    const w = await world(race);
    const [left, right] = await race.seedWith(async (r) => [
      await seedConnection(r, race.tenantId, 'Left', { risk_mode: 'manual' }), await seedConnection(r, race.tenantId, 'Right', { risk_mode: 'manual' }),
    ]);
    const outcomes = await race2(race, 'race 3, two series', null, link(race, left, [w.b1, w.b2], w.ada), link(race, right, [w.b2, w.b1], w.bob));
    outcomes.forEach((outcome, i) => assertSucceeded(outcome, `series ${i + 1}`));
    for (const connection of [left, right]) {
      assert.deepEqual([await linksOf(race, connection), await modeOf(race, connection)], [[w.b1, w.b2].sort(), 'derived']);
    }
    for (const person of [w.ada, w.bob]) {
      assert.deepEqual(await historyOf(race, person), [{ entry: 'connections:update:derived', n: 1 }, { entry: 'interface_connection_links:create', n: 2 }]);
    }
    assert.deepEqual(await assertConsistent(race), { ownerless_links: 0, duplicate_history: 0, unrecorded_links: 0 });
  });
}

void runRaceSpecs('interface-public-writes-race', [
  ['1. a series link against the removal of the last link of the same connection, in both orders', seriesAgainstLastLinkRemoval],
  ['2. a series link against the removal of one of its bindings, in both orders', seriesAgainstBindingRemoval],
  ['3. two series links on two connections that name the same bindings: no deadlock', twoSeriesOnSharedBindings],
]);
