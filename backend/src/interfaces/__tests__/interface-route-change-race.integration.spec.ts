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
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMappingGroup } from '../interface-mapping-group.entity';
import { InterfaceMappingRule } from '../interface-mapping-rule.entity';
import { InterfaceMappingSet } from '../interface-mapping-set.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceMappingsService } from '../services/interface-mappings.service';
import { seedRoute, services } from './interface-instance.fixtures';

// The route change against a binding created on the same INT, and against a mapping rule limited to one
// of its legs, on two connections of committed data: the later write is refused, or seen by the preview.

type Mg = EntityManager;
type Actor = { tenantId: string; userId: string; permissions: { applications: 'member' }; isAdmin: false };

function wiring(mg: Mg) {
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), new AuditService(mg.getRepository(AuditLog)));
  const mappings = new InterfaceMappingsService(mg.getRepository(InterfaceEntity), mg.getRepository(InterfaceLeg), mg.getRepository(InterfaceMappingSet),
    mg.getRepository(InterfaceMappingGroup), mg.getRepository(InterfaceMappingRule), new AuditService(mg.getRepository(AuditLog)));
  return { route: new InterfaceRouteChangeService(settings), commands: new InterfaceInstanceCommandsService(settings), mappings };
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

/** The legs of the INT, the types of the legs of its bindings and its flows. */
const shape = (race: Race, id: string) => race.read<{ legs: string[]; bindings: string[]; flows: number }>(
  `SELECT ARRAY(SELECT leg_type FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index)::text[] AS legs,
          ARRAY(SELECT l.leg_type FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
                 WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY 1)::text[] AS bindings,
          (SELECT count(*)::int FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2) AS flows`, [race.tenantId, id]);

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
        assert.deepEqual(await shape(race, route.id), [{ legs: ['direct'], bindings: [], flows: 0 }], 'the flow left with the route');
      } else {
        const [bound, changed] = await race2(race, binding, routeChange);
        assertSucceeded(bound, 'the binding');
        refused(changed, 409, ['retry', 'INTERFACE_CHANGE_PREVIEW_CHANGED'], 'the route change on a stale preview');
        assert.deepEqual(await shape(race, route.id), [{ legs: ['extract', 'load'], bindings: ['extract', 'load'], flows: 1 }], 'the route kept with its new binding');
        const fresh = await race.seedWith((r) => wiring(r.manager).route.preview(change, actor, { manager: r.manager }));
        assert.equal(fresh.removes.filter((item) => item.table === 'interface_bindings').length, 2);
        await race.seedWith((r) => wiring(r.manager).route.apply(change, actor, { manager: r.manager, fingerprint: fresh.fingerprint }));
        assert.deepEqual(await shape(race, route.id), [{ legs: ['direct'], bindings: [], flows: 0 }], 'the binding leaves with the route');
      }
    });
  }
}

/** The mapping rules of the INT, each with the type of the leg it is limited to (none: every leg). */
const rules = (race: Race, id: string) => race.read<{ id: string; leg: string | null }>(
  `SELECT m.id, l.leg_type AS leg FROM interface_mapping_rules m LEFT JOIN interface_legs l ON l.tenant_id = m.tenant_id AND l.id = m.applies_to_leg_id
    WHERE m.tenant_id = $1 AND m.interface_id = $2 ORDER BY m.id`, [race.tenantId, id]);

/**
 * The mapping writes lock neither the INT nor its legs: a rule limited to a leg of the old route while the
 * route change waits after its reads makes it retry, never widens the rule; committed before, the preview has it.
 */
async function routeAgainstMappingRule() {
  for (const order of ['rule during the change', 'rule first', 'rule before patch'] as const) {
    await withRace(`if04d-rule-${order.replace(/ /g, '-')}`, async (race) => {
      const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Rule' }, { applications: 'member' }));
      const actor: Actor = { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member' }, isAdmin: false };
      const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
      const rule: string = await race.seedWith(async (r) => {
        const [set] = await r.query("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, 'Map', true) RETURNING id",
          [race.tenantId, route.id]);
        const [row] = await r.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, order_index, operation_kind, lifecycle)
          VALUES ($1, $2, $3, 'Amount', 1, 'direct', 'active') RETURNING id`, [race.tenantId, route.id, set.id]);
        return row.id;
      });
      const change = { interface_id: route.id, integration_route_type: 'direct' };
      const { fingerprint } = await race.seedWith((r) => wiring(r.manager).route.preview(change, actor, { manager: r.manager }));
      const routeChange = (mg: Mg) => wiring(mg).route.apply(change, actor, { manager: mg, fingerprint });
      const limit = (mg: Mg) => wiring(mg).mappings.updateRule(rule, { applies_to_leg_id: route.extract.interface_leg_id }, person.id, { manager: mg });
      if (order === 'rule before patch') {
        const [limited, patched] = await race2(race, limit, (mg) =>
          services(mg).crud.update(route.id, { integration_route_type: 'direct' }, race.tenantId, person.id, { manager: mg }));
        assertSucceeded(limited, 'the rule acquires a target before the field write');
        refused(patched, 409, ['INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED'], 'the field write');
        assert.deepEqual(await rules(race, route.id), [{ id: rule, leg: 'extract' }]);
        return;
      }
      if (order === 'rule during the change') {
        const a = await race.open('route change');
        const b = await race.open('mapping rule');
        const gate = race.gate(a, { label: 'after its reads', when: 'before', match: (text) => text.includes('UPDATE interfaces SET integration_route_type') });
        const changed = race.start(a, routeChange);
        assert.equal(await progress(changed, { party: a, gate }), 'gated', 'the route change reaches its first write');
        const limited = race.start(b, limit);
        assert.equal(await progress(limited, { party: b }), 'settled', 'the mapping write waits on no lock of the route change');
        assertSucceeded(await settle(limited), 'the rule limited to the extract leg');
        gate.release();
        refused(await settle(changed), 409, ['retry'], 'the route change after the rule was limited');
        assert.deepEqual(await shape(race, route.id), [{ legs: ['extract', 'load'], bindings: [], flows: 0 }], 'the route is kept');
        assert.deepEqual(await rules(race, route.id), [{ id: rule, leg: 'extract' }], 'the rule is not widened');
      } else {
        await race.seedWith((r) => limit(r.manager));
        const stale = await settle(race.start(await race.open('route change'), routeChange));
        refused(stale, 409, ['INTERFACE_CHANGE_PREVIEW_CHANGED'], 'the route change on a preview older than the rule');
        const { preview } = (stale as { error: { getResponse(): { preview: { removes: Array<{ table: string; id: string }> } } } }).error.getResponse();
        assert.deepEqual(preview.removes.filter((item) => item.table === 'interface_mapping_rules').map((item) => item.id), [rule], 'the preview has the rule');
        assert.deepEqual(await rules(race, route.id), [{ id: rule, leg: 'extract' }]);
      }
    });
  }
}

async function relayAgainstDisable() {
  for (const first of ['relay', 'disable']) {
    await withRace(`local-relay-${first}`, async (race) => {
      const t = race.tenantId;
      const route = await race.seedWith((r) => seedRoute(r, t));
      const [{ application_id }] = await race.read<{ application_id: string }>(
        'SELECT application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', [t, route.id]);
      await race.seedWith((r) => r.query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2',
        [t, application_id]));
      const pin = (mg: Mg) => mg.query(
        `UPDATE interface_legs l SET to_relay_id = $3, source_application_id = i.source_application_id
           FROM interfaces i WHERE l.tenant_id = $1 AND l.id = $2 AND i.tenant_id = l.tenant_id AND i.id = l.interface_id`,
        [t, route.extract.interface_leg_id, application_id]);
      const disable = (mg: Mg) => mg.query('UPDATE applications SET etl_enabled = false WHERE tenant_id = $1 AND id = $2',
        [t, application_id]);
      const [won, lost] = first === 'relay' ? await race2(race, pin, disable) : await race2(race, disable, pin);
      assertSucceeded(won, first);
      assert.ok(!lost.ok);
      assert.equal((lost.error as { code: string }).code, '23514');
    });
  }
}

void runRaceSpecs('interface-route-change-race', [
  ['a fixed local relay against disabling ETL in both orders', relayAgainstDisable],
  ['the route change against a binding created on the same INT', routeAgainstBinding],
  ['the route change against a mapping rule limited to one of its legs', routeAgainstMappingRule],
]);
