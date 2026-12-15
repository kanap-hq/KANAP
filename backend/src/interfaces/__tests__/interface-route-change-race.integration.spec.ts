// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, describe, httpStatus, progress, runRaceSpecs, settle, withRace, type Outcome, type Race } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { seedRoute } from './interface-instance.fixtures';

// The route change against a binding created on the same INT, on two connections of committed data:
// the binding leaves with the route, or the later command is refused; never a binding on a removed leg.

type Mg = EntityManager;
type Actor = { tenantId: string; userId: string; permissions: { applications: 'member' }; isAdmin: false };

function wiring(mg: Mg) {
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), new AuditService(mg.getRepository(AuditLog)));
  return { route: new InterfaceRouteChangeService(settings), commands: new InterfaceInstanceCommandsService(settings) };
}

const HOLD = "SELECT 'race: hold before commit'";

/** The first party runs and pauses before its commit; the second, started then, waits on a lock of the first. */
async function race2<T, U>(race: Race, first: (mg: Mg) => Promise<T>, second: (mg: Mg) => Promise<U>) {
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
  gate.release();
  return [await settle(one), await settle(two)] as [Outcome<T>, Outcome<U>];
}

function refused(outcome: Outcome, status: number, codes: string[], who: string) {
  assert.ok(!outcome.ok, `${who} must be refused; it succeeded`);
  assert.equal(httpStatus(outcome.error), status, `${who}: ${describe(outcome)}`);
  const { code } = (outcome.error as { getResponse(): { code: string } }).getResponse();
  assert.ok(codes.includes(code), `${who}: ${code}`);
}

/** The legs of the INT and its bindings, each with the type of its leg (none for a leg gone). */
const shape = (race: Race, id: string) => race.read<{ legs: string[]; bindings: string[] }>(
  `SELECT ARRAY(SELECT leg_type FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index)::text[] AS legs,
          ARRAY(SELECT COALESCE(l.leg_type, 'none') FROM interface_bindings b LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
                 WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY 1)::text[] AS bindings`, [race.tenantId, id]);

async function routeAgainstBinding() {
  for (const order of ['route first', 'binding first'] as const) {
    await withRace(`if04d-route-${order.replace(' ', '-')}`, async (race) => {
      const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' }));
      const actor: Actor = { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member' }, isAdmin: false };
      const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
      const path = await race.seedWith((r) => wiring(r.manager).commands.apply(
        { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract] }, actor, { manager: r.manager }));
      const change = { interface_id: route.id, integration_route_type: 'direct' };
      const { fingerprint } = await race.seedWith((r) => wiring(r.manager).route.preview(change, actor, { manager: r.manager }));
      const routeChange = (mg: Mg) => wiring(mg).route.apply(change, actor, { manager: mg, fingerprint });
      const binding = (mg: Mg) => wiring(mg).commands.apply({ operation: 'create_binding', interface_instance_id: path!.id, ...route.load }, actor, { manager: mg });
      if (order === 'route first') {
        const [changed, bound] = await race2(race, routeChange, binding);
        assertSucceeded(changed, 'the route change');
        refused(bound, 404, ['INTERFACE_INSTANCE_NOT_FOUND'], 'the binding on a flow the route removed');
        assert.deepEqual(await shape(race, route.id), [{ legs: ['direct'], bindings: [] }]);
      } else {
        const [bound, changed] = await race2(race, binding, routeChange);
        assertSucceeded(bound, 'the binding');
        refused(changed, 409, ['retry', 'INTERFACE_CHANGE_PREVIEW_CHANGED'], 'the route change on a stale preview');
        assert.deepEqual(await shape(race, route.id), [{ legs: ['extract', 'load'], bindings: ['extract', 'load'] }]);
        const fresh = await race.seedWith((r) => wiring(r.manager).route.preview(change, actor, { manager: r.manager }));
        assert.equal(fresh.removes.filter((item) => item.table === 'interface_bindings').length, 2);
        await race.seedWith((r) => wiring(r.manager).route.apply(change, actor, { manager: r.manager, fingerprint: fresh.fingerprint }));
        assert.deepEqual(await shape(race, route.id), [{ legs: ['direct'], bindings: [] }], 'the binding leaves with the route');
      }
    });
  }
}

void runRaceSpecs('interface-route-change-race', [
  ['the route change against a binding created on the same INT', routeAgainstBinding],
]);
