// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceRouteChangeService } from '../interface-route-change';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';
import { services } from './interface-instance.fixtures';
import { seedConnection, seedConnectionLink, seedTenant, setCurrentTenant } from './interface-seed-helpers';

type Leg = 'direct' | 'extract' | 'transform' | 'load';

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const manager = runner.manager;
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const route = new InterfaceRouteChangeService(settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const sharing = new InterfaceSharingCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'member', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const opts = { manager };
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, `${name} ${randomUUID().slice(0, 6)}`, ['Hub', 'Narrow', 'Spare'].includes(name)]);
  const deploy = (application: string, environment = 'prod') =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, application, environment]);
  /** An INT, direct or through its middlewares, with the legs of its route by type. */
  const intf = async (kind: 'direct' | 'via_middleware', source: string, target: string, ...middlewares: string[]) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, 'Stock', 'Stock', $2, $3, 'operational', $4, 'active') RETURNING id`, [tenantId, source, target, kind]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, $2, unnest($3::uuid[])', [tenantId, id, middlewares]);
    const steps = kind === 'direct' ? [['direct', 'source', 'target']]
      : [['extract', 'source', 'middleware'], ['transform', 'middleware', 'middleware'], ['load', 'middleware', 'target']];
    const legs: Array<{ id: string; leg_type: Leg }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       SELECT $1, $2, s.t, s.f, s.r, 'schedule', 'batch', 'json', s.n FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS s(t, f, r, n)
       RETURNING id, leg_type`, [tenantId, id, steps.map((s) => s[0]), steps.map((s) => s[1]), steps.map((s) => s[2])]);
    return { id, legs: Object.fromEntries(legs.map((leg) => [leg.leg_type, leg.id])) as Record<Leg, string> };
  };
  /** A flow created by its command; one across environments is confirmed on its preview. */
  const flow = async (interface_id: string, environment: string, bindings: Array<[string, string, string] | { interface_leg_id: string; shared_config_id: string }>) => {
    const command = { operation: 'create_instance', interface_id, environment,
      bindings: bindings.map((b) => (Array.isArray(b) ? { interface_leg_id: b[0], source_instance_id: b[1], target_instance_id: b[2] } : b)) };
    const { fingerprint, requires_confirmation } = await instances.preview(command, actor, opts);
    const path = await instances.apply(command, actor, { ...opts, fingerprint: requires_confirmation ? fingerprint : undefined });
    return { id: path!.id, bindings: path!.usages.map((usage) => usage.id) };
  };
  const confirmed = async (command: object) => sharing.apply(command, actor, { ...opts, fingerprint: (await sharing.preview(command, actor, opts)).fingerprint });
  const created = (result: { creates: Array<{ table: string; id: string }> }, table: string) => result.creates.find((item) => item.table === table)!.id;
  const change = (command: object, fingerprint?: string, sourceRef?: string, who: InterfaceUsageReader = actor) =>
    route.apply(command, who, { ...opts, fingerprint, audit: sourceRef ? { sourceRef } : undefined });
  const { crud } = services(manager);
  // The managed documents are out of this spec: a renaming retitles nothing.
  Object.assign((crud as unknown as { integratedDocuments: object }).integratedDocuments, { syncTitles: async () => undefined });
  return { tenantId, manager, route, instances, actor, opts, app, deploy, intf, flow, confirmed, created, change, crud };
}

const TABLES = ['interface_instances', 'interface_bindings', 'interface_legs', 'interface_connection_links', 'interface_mapping_rules',
  'interface_middleware_applications', 'interface_shared_legs', 'interface_shared_configs', 'audit_log'];
async function counts(runner: QueryRunner, tenantId: string) {
  const [row] = await runner.query(
    `SELECT ${TABLES.map((table) => `(SELECT count(*)::int FROM ${table} WHERE tenant_id = $1) AS ${table}`).join(', ')},
            (SELECT string_agg(risk_mode, ',' ORDER BY id) FROM connections WHERE tenant_id = $1) AS risk,
            (SELECT string_agg(concat_ws('|', integration_route_type, source_application_id, target_application_id), ',' ORDER BY id)
               FROM interfaces WHERE tenant_id = $1) AS interfaces`, [tenantId]);
  return row;
}

/** The call is refused with `code` and writes nothing; returns the error body. */
async function refused(runner: QueryRunner, tenantId: string, run: () => Promise<unknown>, code: string): Promise<any> {
  const before = await counts(runner, tenantId);
  let body: any;
  await assert.rejects(run, (error: any) => {
    body = error.getResponse();
    assert.equal(body.code, code, JSON.stringify(body));
    return true;
  });
  assert.deepEqual(await counts(runner, tenantId), before, `${code} wrote nothing`);
  return body;
}

/** Runs `fn` and rolls it back. */
const branch = (runner: QueryRunner, fn: () => Promise<void>) =>
  assert.rejects(() => underSavepoint(runner, async () => { await fn(); throw new Error('branch'); }), /branch/);

const legTypes = async (runner: QueryRunner, tenantId: string, id: string) => (await runner.query(
  'SELECT leg_type FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index', [tenantId, id])).map((row: any) => row.leg_type);

/** T09: two productions and a targeted mapping rule, through Hub then direct; preview, confirmation, rules removed or moved, never widened. */
async function routeChange() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 't09');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub');
    const f = await s.intf('via_middleware', erp, warehouse, hub);
    const north = await s.deploy(erp), south = await s.deploy(erp), relay = await s.deploy(hub), store = await s.deploy(warehouse);
    const set = (await runner.query(`INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default, updated_at)
      VALUES ($1, $2, 'Map', true, '2020-01-01') RETURNING id`, [s.tenantId, f.id]))[0].id;
    const revised = async () => (await runner.query(`SELECT revision_number AS revision, updated_at > '2020-01-01' AS dated FROM interface_mapping_sets
      WHERE tenant_id = $1 AND id = $2`, [s.tenantId, set]))[0];
    const rule = async (key: string, leg: string | null) => String((await runner.query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, rule_key, order_index, operation_kind, lifecycle, applies_to_leg_id)
       VALUES ($1, $2, $3, $4, $4, 1, 'direct', 'active', $5) RETURNING id`, [s.tenantId, f.id, set, key, leg]))[0].id);
    const targeted = await rule('amount', f.legs.extract), general = await rule('currency', null);
    const cable = await seedConnection(runner, s.tenantId, 'Cable');
    {
      const a = await s.flow(f.id, 'prod', [[f.legs.extract, north, relay], [f.legs.load, relay, store]]);
      const b = await s.flow(f.id, 'prod', [[f.legs.extract, south, relay]]);
      const link = await seedConnectionLink(runner, s.tenantId, cable, { interface_binding_id: a.bindings[0] });
      const change = { interface_id: f.id, integration_route_type: 'direct' };
      const kept = await counts(runner, s.tenantId);
      const preview = await s.route.preview(change, s.actor, s.opts);
      assert.deepEqual(await counts(runner, s.tenantId), kept, 'a preview writes nothing');
      const ids = (table: string) => preview.removes.filter((item) => item.table === table).map((item) => item.id).sort();
      assert.deepEqual([ids('interface_instances'), ids('interface_bindings'), ids('interface_connection_links'), ids('interface_mapping_rules')],
        [[a.id, b.id].sort(), [...a.bindings, ...b.bindings].sort(), [link], [targeted]]);
      assert.deepEqual([preview.requires_confirmation, preview.connections_unlinked, preview.blockers], [true, { ids: [cable], count: 1 }, []]);
      await refused(runner, s.tenantId, () => s.change(change), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
      await refused(runner, s.tenantId, () => s.change({ ...change, mapping_rule_legs: { [targeted]: 'extract' } }), 'INTERFACE_ROUTE_CHANGE_LEG_TYPE_ABSENT');
      await refused(runner, s.tenantId, () => s.change({ ...change, mapping_rule_legs: { [general]: 'direct' } }), 'INTERFACE_MAPPING_RULE_NOT_FOUND');
      await refused(runner, s.tenantId, () => s.change({ interface_id: f.id, mapping_rule_legs: { [targeted]: 'load' } }), 'INTERFACE_COMMAND_INVALID');
      await branch(runner, async () => {
        const moved = { ...change, mapping_rule_legs: { [targeted]: 'direct' } };
        const result = await s.change(moved, (await s.route.preview(moved, s.actor, s.opts)).fingerprint);
        assert.deepEqual(result.updates, [{ table: 'interface_mapping_rules', id: targeted, leg_type: 'direct' }]);
        const [row] = await runner.query(`SELECT l.id = ANY($3::uuid[]) AS new_leg, l.leg_type FROM interface_mapping_rules m
          JOIN interface_legs l ON l.tenant_id = m.tenant_id AND l.id = m.applies_to_leg_id WHERE m.tenant_id = $1 AND m.id = $2`,
        [s.tenantId, targeted, result.creates.map((item) => item.id)]);
        assert.deepEqual(row, { new_leg: true, leg_type: 'direct' }, 'the rule follows to the direct leg');
        assert.deepEqual(await revised(), { revision: 2, dated: true }, 'a moved rule revises its mapping set');
      });
      const sourceRef = randomUUID();
      await s.change(change, preview.fingerprint, sourceRef);
      const after = await counts(runner, s.tenantId);
      assert.deepEqual([after.interface_instances, after.interface_bindings, after.interface_connection_links, after.risk], [0, 0, 0, 'manual']);
      assert.deepEqual(await legTypes(runner, s.tenantId, f.id), ['direct']);
      assert.deepEqual(await runner.query('SELECT id, applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1', [s.tenantId]),
        [{ id: general, applies_to_leg_id: null }], 'the targeted rule is removed, none is widened');
      assert.deepEqual(await revised(), { revision: 2, dated: true }, 'a removed rule revises its mapping set');
      const history = await runner.query(
        `SELECT table_name || ':' || action AS entry, count(*)::int AS n, bool_and(parent_id IS NOT DISTINCT FROM $3) AS under_int, bool_and(user_id = $4) AS author
           FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 GROUP BY 1 ORDER BY 1`, [s.tenantId, sourceRef, f.id, s.actor.userId]);
      const entry = (name: string, n: number, underInt = true) => ({ entry: name, n, under_int: underInt, author: true });
      assert.deepEqual(history, [entry('connections:update', 1, false), entry('interface_bindings:delete', 3), entry('interface_connection_links:delete', 1),
        entry('interface_instances:delete', 2), entry('interface_mapping_rules:delete', 1), entry('interfaces:update', 1, false)]);
      assert.equal((await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [s.tenantId]))[0].n - kept.audit_log, 9,
        'one entry per object, all under one operation');
    }
  });
}

/** Shared legs and configurations survive a route change and the deletion of an INT that uses them. */
async function sharedResourcesKept() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'shared');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub');
    const f = await s.intf('via_middleware', erp, warehouse, hub);
    const source = await s.deploy(erp), relay = await s.deploy(hub), store = await s.deploy(warehouse);
    const leg = s.created(await s.confirmed({ operation: 'create_shared_leg', name: 'Extract', leg_type: 'extract', business_application_id: erp,
      middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
    const config = s.created(await s.confirmed({ operation: 'create_shared_config', shared_leg_id: leg, source_instance_id: source, target_instance_id: relay }),
      'interface_shared_configs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: f.legs.extract, shared_leg_id: leg });
    const path = await s.flow(f.id, 'prod', [{ interface_leg_id: f.legs.extract, shared_config_id: config }, [f.legs.load, relay, store]]);
    const kept = await seedConnectionLink(runner, s.tenantId, await seedConnection(runner, s.tenantId, 'Shared cable'), { shared_config_id: config });
    const own = await seedConnection(runner, s.tenantId, 'Own cable');
    await seedConnectionLink(runner, s.tenantId, own, { interface_binding_id: path.bindings[1] });
    const shared = async () => (await runner.query(`SELECT (SELECT count(*)::int FROM interface_shared_legs WHERE tenant_id = $1) AS legs,
      (SELECT count(*)::int FROM interface_shared_configs WHERE tenant_id = $1) AS configs,
      (SELECT array_agg(id)::text[] FROM interface_connection_links WHERE tenant_id = $1) AS links`, [s.tenantId]))[0];
    const command = { interface_id: f.id, integration_route_type: 'direct' };
    await branch(runner, async () => {
      const preview = await s.route.preview(command, s.actor, s.opts);
      assert.deepEqual(preview.removes.filter((item) => item.shared).map((item) => item.id), [path.bindings[0]]);
      await s.change(command, preview.fingerprint);
      assert.deepEqual(await shared(), { legs: 1, configs: 1, links: [kept] });
    });
    const before = await counts(runner, s.tenantId);
    assert.deepEqual(await s.crud.bulkDelete([f.id], null, { manager: s.manager, deleteRelatedBindings: true }), { deleted: [f.id], failed: [] });
    assert.deepEqual(await shared(), { legs: 1, configs: 1, links: [kept] });
    const added = await runner.query(`SELECT table_name, action, record_id FROM audit_log WHERE tenant_id = $1 ORDER BY created_at OFFSET $2`,
      [s.tenantId, before.audit_log]);
    assert.deepEqual(added.map((row: any) => [row.table_name, row.action, row.record_id]), [['interfaces', 'delete', f.id], ['connections', 'update', own]],
      'the INT keeps its one entry; its connection left without links is manual again');
    assert.equal((await counts(runner, s.tenantId)).risk.split(',').filter((mode: string) => mode === 'manual').length, 1);
  });
}

/** Source, target and middleware changed on the same route: usages that no longer fit block; nothing touched applies. */
async function applicationsAndMiddleware() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'apps');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub'), other = await s.app('Other'), narrow = await s.app('Narrow');
    const company = async (name: string) => String((await runner.query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lille') RETURNING id", [s.tenantId, name]))[0].id);
    const north = await company('North'), south = await company('South');
    for (const [app, companies] of [[erp, [north, south]], [warehouse, [north, south]], [other, [north, south]], [narrow, [north]]] as const) {
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, $2, unnest($3::uuid[])', [s.tenantId, app, companies]);
    }
    const direct = await s.intf('direct', erp, warehouse);
    const flowOf = await s.flow(direct.id, 'prod', [[direct.legs.direct, await s.deploy(erp), await s.deploy(warehouse)]]);
    const wrong = await refused(runner, s.tenantId, () => s.change({ interface_id: direct.id, source_application_id: other }), 'INTERFACE_PATH_WRONG_APPLICATION');
    assert.deepEqual(wrong.params, { binding: flowOf.bindings[0], side: 'source' });

    const via = await s.intf('via_middleware', erp, warehouse, hub);
    const relay = await s.deploy(hub);
    const path = await s.flow(via.id, 'prod', [[via.legs.extract, await s.deploy(erp), relay]]);
    const undeclared = await refused(runner, s.tenantId, () => s.change({ interface_id: via.id, middleware_application_ids: [] }), 'INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED');
    assert.deepEqual(undeclared.params, { binding: path.bindings[0], side: 'target' });
    await s.flow(via.id, 'qa', [[via.legs.extract, await s.deploy(erp, 'qa'), await s.deploy(hub, 'qa')]]);
    const qa = (await runner.query("SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'qa'", [s.tenantId, via.id]))[0].id;
    await s.instances.apply({ operation: 'update_instance', interface_instance_id: qa, company_ids: [south] },
      s.actor, s.opts);
    const scope = await refused(runner, s.tenantId, () => s.change({ interface_id: via.id, target_application_id: narrow }), 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE');
    assert.deepEqual(scope.params, { interface_instance: qa }, 'no company named');
    const kept = await counts(runner, s.tenantId);
    const target = { interface_id: via.id, target_application_id: other, middleware_application_ids: [hub, narrow] };
    assert.equal((await s.route.preview(target, s.actor, s.opts)).requires_confirmation, false);
    await s.change(target);
    const after = await counts(runner, s.tenantId);
    assert.deepEqual([after.interface_bindings, after.interface_instances, after.interface_middleware_applications - kept.interface_middleware_applications, after.audit_log - kept.audit_log],
      [kept.interface_bindings, kept.interface_instances, 1, 1], 'nothing removed, one entry for the INT');

    const sharedIntf = await s.intf('via_middleware', erp, warehouse, hub);
    const leg = s.created(await s.confirmed({ operation: 'create_shared_leg', name: 'Extract', leg_type: 'extract', business_application_id: erp,
      middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: sharedIntf.legs.extract, shared_leg_id: leg });
    const definition = await refused(runner, s.tenantId, () => s.change({ interface_id: sharedIntf.id, middleware_application_ids: [] }),
      'INTERFACE_SHARING_MIDDLEWARE_NOT_DECLARED');
    assert.deepEqual(definition.params, { leg: sharedIntf.legs.extract });

    await refused(runner, s.tenantId, () => s.change({ interface_id: via.id, source_application_id: randomUUID() }), 'INTERFACE_APPLICATION_NOT_FOUND');
    const same = { interface_id: via.id, middleware_application_ids: [hub, narrow].sort().reverse() };
    const preview = await s.route.preview(same, s.actor, s.opts);
    assert.deepEqual([preview.requires_confirmation, preview.removes, preview.updates, preview.blockers], [false, [], [], []]);
    const unchanged = await counts(runner, s.tenantId);
    await s.change(same);
    assert.deepEqual(await counts(runner, s.tenantId), unchanged, 'the declared middleware in another order changes nothing');
  });
}

/** Rule I3 on the bindings a new source leaves: a side it breaks blocks, without a write; one already out of rule does not. */
async function companiesAfterApplicationChange() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'i3');
    const company = async (name: string) => String((await runner.query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lille') RETURNING id", [s.tenantId, name]))[0].id);
    const north = await company('North'), south = await company('South');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub'), narrow = await s.app('Narrow');
    for (const [app, companies] of [[erp, [north, south]], [warehouse, [north, south]], [narrow, [north]]] as const) {
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, $2, unnest($3::uuid[])', [s.tenantId, app, companies]);
    }
    const f = await s.intf('via_middleware', erp, warehouse, hub);
    const store = await s.deploy(warehouse);
    await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [s.tenantId, warehouse, store, south]);
    const path = await s.flow(f.id, 'prod', [[f.legs.load, await s.deploy(hub), store]]);
    const change = { interface_id: f.id, source_application_id: narrow };
    const broken = await refused(runner, s.tenantId, () => s.change(change), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
    assert.deepEqual([broken.params, broken.blockers.length], [{ binding: path.bindings[0], side: 'target' }, 1], 'the binding and its side, no name');
    // Restricted to North, the INT already leaves the South warehouse out of rule: the new source adds no break.
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [s.tenantId, f.id, north]);
    assert.deepEqual((await s.route.preview(change, s.actor, s.opts)).blockers, []);
    await s.change(change);
    assert.equal((await runner.query('SELECT source_application_id FROM interfaces WHERE tenant_id = $1 AND id = $2', [s.tenantId, f.id]))[0].source_application_id, narrow);
  });
}

/** The connections a route change leaves without links are part of its fingerprint, whether the author may read them or not. */
async function unlinkedConnections() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'unlinked');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse');
    const source = await s.deploy(erp), store = await s.deploy(warehouse);
    const a = await s.intf('direct', erp, warehouse), b = await s.intf('direct', erp, warehouse);
    const fa = await s.flow(a.id, 'prod', [[a.legs.direct, source, store]]), fb = await s.flow(b.id, 'prod', [[b.legs.direct, source, store]]);
    const cable = await seedConnection(runner, s.tenantId, 'Cable', { risk_mode: 'derived' });
    await seedConnectionLink(runner, s.tenantId, cable, { interface_binding_id: fa.bindings[0] });
    const other = await seedConnectionLink(runner, s.tenantId, cable, { interface_binding_id: fb.bindings[0] });
    const command = { interface_id: a.id, integration_route_type: 'via_middleware' };
    const reader = { ...s.actor, permissions: { applications: 'member' as const } };
    await refused(runner, s.tenantId, () => s.route.preview(command, reader, s.opts), 'MODULE_RIGHT_REQUIRED');
    const preview = await s.route.preview(command, s.actor, s.opts);
    assert.deepEqual(preview.connections_unlinked, { ids: null, count: 0 });
    await runner.query('DELETE FROM interface_connection_links WHERE tenant_id = $1 AND id = $2', [s.tenantId, other]);
    const stale = await refused(runner, s.tenantId, () => s.change(command, preview.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.deepEqual(stale.preview.connections_unlinked, { ids: [cable], count: 1 });
    await runner.query("DELETE FROM role_permissions WHERE tenant_id=$1 AND resource='infrastructure'", [s.tenantId]);
    await refused(runner, s.tenantId, () => s.change(command, stale.preview.fingerprint), 'MODULE_RIGHT_REQUIRED');
    const [remaining] = await runner.query('SELECT count(*)::int AS n FROM interface_connection_links WHERE tenant_id=$1 AND connection_id=$2', [s.tenantId, cable]);
    assert.equal(remaining.n, 1);
  });
}

/** Two INTs linked to one derived connection, deleted together: the connection is manual again once, when its last link goes. */
async function serialDeletion() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'delete');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse');
    const source = await s.deploy(erp), store = await s.deploy(warehouse);
    const a = await s.intf('direct', erp, warehouse), b = await s.intf('direct', erp, warehouse);
    const fa = await s.flow(a.id, 'prod', [[a.legs.direct, source, store]]), fb = await s.flow(b.id, 'prod', [[b.legs.direct, source, store]]);
    const cable = await seedConnection(runner, s.tenantId, 'Cable', { risk_mode: 'derived' });
    for (const binding of [fa.bindings[0], fb.bindings[0]]) await seedConnectionLink(runner, s.tenantId, cable, { interface_binding_id: binding });
    const before = await counts(runner, s.tenantId);
    assert.deepEqual(await s.crud.bulkDelete([a.id, b.id], null, { manager: s.manager, deleteRelatedBindings: true }), { deleted: [a.id, b.id], failed: [] });
    const added = await runner.query(`SELECT table_name, action, record_id, after_json->>'risk_mode' AS mode FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'connections'`, [s.tenantId]);
    assert.deepEqual(added, [{ table_name: 'connections', action: 'update', record_id: cable, mode: 'manual' }], 'one entry, when the last link goes');
    const after = await counts(runner, s.tenantId);
    assert.deepEqual([after.risk, after.interface_connection_links, after.audit_log - before.audit_log], ['manual', 0, 3], 'two INTs and the connection');
  });
}

/** The field write keeps the route intact unless its replacement is lossless. */
async function publicWrites() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'public');
    const opts = { manager: s.manager };
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub');
    const source = await s.deploy(erp), relay = await s.deploy(hub), store = await s.deploy(warehouse);
    const f = await s.intf('via_middleware', erp, warehouse, hub);
    const path = await s.flow(f.id, 'prod', [[f.legs.extract, source, relay], [f.legs.load, relay, store]]);
    const cable = await seedConnection(runner, s.tenantId, 'Cable');
    const link = await seedConnectionLink(runner, s.tenantId, cable, { interface_binding_id: path.bindings[0] });
    const shapes: Array<[string, () => Promise<unknown>]> = [
      ['shared leg', async () => s.confirmed({ operation: 'attach_leg', interface_leg_id: f.legs.extract, shared_leg_id: s.created(await s.confirmed({
        operation: 'create_shared_leg', name: 'Extract', leg_type: 'extract', business_application_id: erp, middleware_application_id: hub,
        trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs') })],
      ['two flows of one attachment', () => s.flow(f.id, 'prod', [[f.legs.load, relay, store]])],
      ['a restricted flow', async () => {
        const [company] = await runner.query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'North', 'FR', 'Lille') RETURNING id", [s.tenantId]);
        await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $4), ($1, $3, $4)', [s.tenantId, erp, warehouse, company.id]);
        await s.instances.apply({ operation: 'update_instance', interface_instance_id: path.id, company_ids: [company.id] }, s.actor, s.opts);
      }],
    ];
    const fields: object[] = [{ integration_route_type: 'direct' }, { source_application_id: hub }, { target_application_id: hub }, { middleware_application_ids: [] }];
    for (const [i, [name, make]] of shapes.entries()) {
      await branch(runner, async () => {
        {
          await make();
          for (const body of [fields[i], ...fields.filter((_, j) => j !== i)]) {
            await refused(runner, s.tenantId, () => s.crud.update(f.id, body, s.tenantId, null, opts), 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED');
          }
          const renamed = await s.crud.update(f.id, { name: `Stock ${name}`, integration_route_type: 'via_middleware', source_application_id: erp }, s.tenantId, null, opts);
          assert.equal(renamed.name, `Stock ${name}`, `${name}: a write of other fields and unchanged ones is accepted`);
        }
      });
    }
    // Even one private flow, on two deployments of the same environment, needs a preview.
    const previewRequired = 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED';
    for (const body of fields) {
      await refused(runner, s.tenantId, () => s.crud.update(f.id, body, s.tenantId, null, opts), previewRequired);
    }
    await s.crud.update(f.id, { middleware_application_ids: [hub, await s.app('Spare')] }, s.tenantId, null, opts);
    assert.deepEqual(await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2',
      [s.tenantId, cable]), [{ id: link }]);
    // No flow, but a mapping scoped to a leg: keep the actual rule and never clear its target.
    const bare = await s.intf('direct', erp, warehouse);
    const [set] = await runner.query("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1,$2,'Mapping') RETURNING id",
      [s.tenantId, bare.id]);
    const [rule] = await runner.query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, applies_to_leg_id)
       VALUES ($1, $2, $3, 'Amount', $4) RETURNING id`, [s.tenantId, bare.id, set.id, bare.legs.direct]);
    const change = () => s.crud.update(bare.id, { integration_route_type: 'via_middleware' }, s.tenantId, null, opts);
    await refused(runner, s.tenantId, change, previewRequired);
    await s.crud.update(bare.id, { source_application_id: hub }, s.tenantId, null, opts);
    const target = () => runner.query('SELECT id, applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2',
      [s.tenantId, bare.id]);
    assert.deepEqual(await target(), [{ id: rule.id, applies_to_leg_id: bare.legs.direct }]);
    await runner.query('UPDATE interface_mapping_rules SET applies_to_leg_id = NULL WHERE tenant_id = $1 AND id = $2', [s.tenantId, rule.id]);
    await change();
    assert.deepEqual(await legTypes(runner, s.tenantId, bare.id), ['extract', 'transform', 'load']);
    assert.deepEqual(await target(), [{ id: rule.id, applies_to_leg_id: null }]);

    const g = await s.intf('direct', erp, warehouse);
    const flowOf = await s.flow(g.id, 'prod', [[g.legs.direct, source, store]]);
    const other = await seedConnection(runner, s.tenantId, 'Other');
    await seedConnectionLink(runner, s.tenantId, other, { interface_binding_id: flowOf.bindings[0] });
    await refused(runner, s.tenantId, () => s.crud.delete(g.id, null, opts), 'INTERFACE_HAS_BINDINGS');
    const kept = await counts(runner, s.tenantId);
    assert.deepEqual(await s.crud.delete(g.id, null, { ...opts, deleteRelatedBindings: true }), { deleted: true, bindingsDeleted: 1 });
    const removed = await runner.query(`SELECT table_name, action FROM audit_log WHERE tenant_id = $1 ORDER BY created_at OFFSET $2`, [s.tenantId, kept.audit_log]);
    assert.deepEqual(removed, [{ table_name: 'interfaces', action: 'delete' }, { table_name: 'connections', action: 'update' }]);
  });
}

/** T12: reader, restricted Business Contributor and another session tenant refused; an administrator may; no access across tenants. */
async function rights() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'rights');
    const f = await s.intf('direct', await s.app('ERP'), await s.app('Warehouse'));
    const command = { interface_id: f.id, integration_route_type: 'via_middleware' };
    const contributor = await seedPerson(runner, s.tenantId, { first: 'Bea', last: 'Lee' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    for (const who of [{ ...s.actor, permissions: { applications: 'reader' as const } }, { ...s.actor, userId: contributor.id }, { ...s.actor, tenantId: randomUUID() }]) {
      await refused(runner, s.tenantId, () => s.route.preview(command, who, s.opts), 'MODULE_RIGHT_REQUIRED');
      await refused(runner, s.tenantId, () => s.change(command, undefined, undefined, who), 'MODULE_RIGHT_REQUIRED');
    }
    const admin = { ...s.actor, permissions: { ...s.actor.permissions, applications: 'admin' as const } };
    assert.equal((await s.route.preview(command, admin, s.opts)).requires_confirmation, false);
    const kept = await counts(runner, s.tenantId);
    const other = await setup(runner, 'other');
    await refused(runner, other.tenantId, () => other.change(command), 'INTERFACE_NOT_FOUND');
    await setCurrentTenant(runner, s.tenantId);
    assert.deepEqual(await counts(runner, s.tenantId), kept);
    await s.change(command);
    assert.deepEqual(await legTypes(runner, s.tenantId, f.id), ['extract', 'transform', 'load']);
  });
}

/** 409 on a stale preview (a binding added since); statements independent of the number of bindings (1 and 30). */
async function staleAndStatements() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'stale');
    const erp = await s.app('ERP'), warehouse = await s.app('Warehouse'), hub = await s.app('Hub');
    const f = await s.intf('via_middleware', erp, warehouse, hub);
    const relay = await s.deploy(hub);
    const path = await s.flow(f.id, 'prod', [[f.legs.extract, await s.deploy(erp), relay]]);
    const command = { interface_id: f.id, integration_route_type: 'direct' };
    const { fingerprint } = await s.route.preview(command, s.actor, s.opts);
    await s.instances.apply({ operation: 'create_binding', interface_instance_id: path.id, interface_leg_id: f.legs.load, source_instance_id: relay, target_instance_id: await s.deploy(warehouse) }, s.actor, s.opts);
    const stale = await refused(runner, s.tenantId, () => s.change(command, fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.equal(stale.preview.removes.filter((item: any) => item.table === 'interface_bindings').length, 2);

    const counted: Record<string, number> = {};
    const count = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      const query = runner.query.bind(runner);
      counted[name] = 0;
      runner.query = ((...args: Parameters<QueryRunner['query']>) => { counted[name]++; return query(...args); }) as QueryRunner['query'];
      try {
        return await run();
      } finally {
        runner.query = query;
      }
    };
    const source = await s.deploy(erp), store = await s.deploy(warehouse);
    {
      for (const n of [1, 30]) {
        const g = await s.intf('direct', erp, warehouse);
        const ids: string[] = (await runner.query(
          `WITH p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, $2, 'prod', 'active' FROM generate_series(1, $3) RETURNING id)
           INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
           SELECT $1, $2, p.id, $4, 'prod', $5, $6 FROM p RETURNING id`, [s.tenantId, g.id, n, g.legs.direct, source, store])).map((row: any) => row.id);
        await seedConnectionLink(runner, s.tenantId, await seedConnection(runner, s.tenantId, `Cable ${n}`), { interface_binding_id: ids[0] });
        const moved = { interface_id: g.id, integration_route_type: 'via_middleware' };
        const preview = await count(`preview ${n}`, () => s.route.preview(moved, s.actor, s.opts));
        await count(`apply ${n}`, () => s.change(moved, preview.fingerprint));
        assert.deepEqual(await legTypes(runner, s.tenantId, g.id), ['extract', 'transform', 'load']);
      }
    }
    assert.equal(counted['preview 30'], counted['preview 1'], JSON.stringify(counted));
    assert.equal(counted['apply 30'], counted['apply 1'], JSON.stringify(counted));
  });
}

void runSpecs('interface-route-change', [
  ['T09: route change with two productions and a targeted mapping rule', routeChange],
  ['shared resources kept by a route change and a deletion', sharedResourcesKept],
  ['source, target and middleware on the same route', applicationsAndMiddleware],
  ['rule I3 on the bindings a new source leaves', companiesAfterApplicationChange],
  ['the connections left without links in the fingerprint', unlinkedConnections],
  ['two INTs of one derived connection deleted together', serialDeletion],
  ['the field write refuses destructive or incompatible changes', publicWrites],
  ['T12: rights and tenants', rights],
  ['stale preview and constant statements', staleAndStatements],
]);
