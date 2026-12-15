// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const manager = runner.manager;
  const audit = new AuditService(manager.getRepository(AuditLog));
  const commands = new InterfaceInstanceCommandsService(
    new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit),
  );
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  return { tenantId, manager, commands, actor, opts: { manager } };
}

const tables = ['interface_instances', 'interface_instance_companies', 'interface_bindings', 'interface_connection_links', 'connections', 'audit_log'];
async function counts(runner: QueryRunner, tenantId: string) {
  const [row] = await runner.query(
    `SELECT ${tables.map((table) => `(SELECT count(*)::int FROM ${table} WHERE tenant_id = $1) AS ${table}`).join(', ')}`, [tenantId],
  );
  return row;
}

/** The command is refused with `code` and writes nothing; returns the error body. */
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

const bind = (interface_leg_id: string, source_instance_id: string, target_instance_id: string) =>
  ({ interface_leg_id, source_instance_id, target_instance_id });

/** ERP to Warehouse, direct (`legs` direct legs) or through Hub (extract, transform, load). */
async function seedFlow(runner: QueryRunner, tenantId: string, route: 'direct' | 'via_middleware', legCount = 1) {
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `${name} ${randomUUID().slice(0, 6)}`]);
  const source = await app('ERP'), target = await app('Warehouse'), hub = await app('Hub');
  const deploy = (application: string, environment = 'prod', name: string | null = null) => one(
    'INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id', [tenantId, application, environment, name]);
  const intf = await one(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, 'Stock', 'Stock', $2, $3, 'operational', $4, 'active') RETURNING id`, [tenantId, source, target, route]);
  const steps = route === 'direct' ? Array.from({ length: legCount }, () => ['direct', 'source', 'target'])
    : [['extract', 'source', 'middleware'], ['transform', 'middleware', 'middleware'], ['load', 'middleware', 'target']];
  if (route === 'via_middleware') {
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, intf, hub]);
  }
  const legs: Array<{ id: string; order_index: number }> = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     SELECT $1, $2, s.leg_type, s.from_role, s.to_role, 'schedule', 'batch', 'json', s.n
       FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS s(leg_type, from_role, to_role, n) RETURNING id, order_index`,
    [tenantId, intf, steps.map((s) => s[0]), steps.map((s) => s[1]), steps.map((s) => s[2])],
  );
  return { source, target, hub, intf, deploy, legs: legs.sort((a, b) => a.order_index - b.order_index).map((leg) => leg.id) };
}

/** T16: no bindings, an empty list, a valid and an invalid binding: refused without residue; one binding is enough. History. */
async function creationNeedsABinding() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'create');
    const route = await seedRoute(runner, tenantId);
    const create = (bindings?: unknown) => ({ operation: 'create_instance', interface_id: route.id, environment: 'prod', ...(bindings ? { bindings } : {}) });
    const apply = (command: unknown) => () => commands.apply(command, actor, opts);
    await refused(runner, tenantId, apply(create()), 'INTERFACE_INSTANCE_BINDING_REQUIRED');
    await refused(runner, tenantId, apply(create([])), 'INTERFACE_INSTANCE_BINDING_REQUIRED');
    const invalid = await refused(runner, tenantId, apply(create([route.extract, { ...route.load, source_instance_id: route.extract.source_instance_id }])),
      'INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED');
    assert.deepEqual(invalid.params, { binding: 'new:1', side: 'source' });
    await refused(runner, tenantId, apply(create([route.extract, route.extract])), 'INTERFACE_PATH_DUPLICATE_CELL');
    await refused(runner, tenantId, apply({ ...create([route.extract]), shared_config_id: randomUUID() }), 'INTERFACE_COMMAND_INVALID');
    await refused(runner, tenantId, apply({ ...create([route.extract]), environment: 'all' }), 'INTERFACE_COMMAND_INVALID');
    await refused(runner, tenantId, apply(create([{ ...route.extract, interface_leg_id: 'leg' }])), 'INTERFACE_COMMAND_INVALID');

    const before = await counts(runner, tenantId);
    const preview = await commands.preview(create([route.extract]), actor, opts);
    assert.deepEqual(await counts(runner, tenantId), before, 'a preview writes nothing');
    assert.equal(preview.requires_confirmation, false, 'a homogeneous private path needs no confirmation');
    assert.deepEqual(preview.creates, [{ table: 'interface_instances', id: 'new' }, { table: 'interface_bindings', id: 'new:0' }]);
    const sourceRef = randomUUID();
    const path = await commands.apply(create([{ ...route.extract, env_notes: ' Nightly ' }]), actor, { ...opts, audit: { sourceRef } });
    assert.ok(path);
    assert.deepEqual([path.environment, path.lifecycle, path.name, path.covered_legs, path.total_legs], ['prod', 'deprecated', null, 1, 2]);
    assert.equal(path.usages[0].env_notes, 'Nightly');
    const history = await runner.query(
      `SELECT table_name, action, parent_table, parent_id, source_ref, user_id FROM audit_log
        WHERE tenant_id = $1 ORDER BY table_name`, [tenantId]);
    const entry = { action: 'create', parent_table: 'interfaces', parent_id: route.id, source_ref: sourceRef, user_id: actor.userId };
    assert.deepEqual(history, [{ table_name: 'interface_bindings', ...entry }, { table_name: 'interface_instances', ...entry }]);
  });
}

/** T02: two productions and a QA flow under one INT; only the cell collision is refused; the older command must choose. */
async function twoProductions() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, manager, commands, actor, opts } = await setup(runner, 'two');
    const route = await seedRoute(runner, tenantId);
    const create = (name: string, environment: string, binding: object) =>
      ({ operation: 'create_instance', interface_id: route.id, environment, name, bindings: [binding] });
    const north = await commands.apply(create('North', 'prod', route.extract), actor, opts);
    const taken = await refused(runner, tenantId, () => commands.apply(create('South', 'prod', route.extract), actor, opts), 'INTERFACE_BINDING_TAKEN');
    assert.deepEqual(taken.params, { binding: 'new:0', environment: 'prod' });
    await withMultipleProductions(runner, async () => {
      const south = await commands.apply(create('South', 'prod', route.extract), actor, opts);
      await commands.apply(create('Group', 'qa', route.qaExtract), actor, opts);
      await refused(runner, tenantId, () => commands.apply({ operation: 'create_binding', interface_instance_id: north!.id, ...route.extract }, actor, opts),
        'INTERFACE_PATH_DUPLICATE_CELL');
      const { bindings } = services(manager);
      const choice = await refused(runner, tenantId, () => bindings.create(route.id, route.load, tenantId, null, { manager }), 'INTERFACE_INSTANCE_CHOICE_REQUIRED');
      assert.deepEqual(choice, {
        code: 'INTERFACE_INSTANCE_CHOICE_REQUIRED', message: 'Several flows of this interface use this environment. Choose the flow.',
        params: { environment: 'prod' }, interface_instances: [north!.id, south!.id].sort().map((id) => ({ id, environment: 'prod' })),
      }, 'no name: the readers check the right to read them');
      const loaded = await commands.apply({ operation: 'create_binding', interface_instance_id: north!.id, ...route.load }, actor, opts);
      assert.equal(loaded?.usage_count, 2);
      const columns = await runner.query(
        'SELECT environment, count(*)::int AS n FROM interface_instances WHERE tenant_id = $1 GROUP BY environment ORDER BY environment', [tenantId]);
      assert.deepEqual(columns, [{ environment: 'prod', n: 2 }, { environment: 'qa', n: 1 }]);
    });
  });
}

/** T18: ERP Prod to Warehouse Dev, Dev to Prod, a QA flow on two Prod ends; confirmation and a stale preview. */
async function betweenEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'cross');
    const f = await seedFlow(runner, tenantId, 'direct');
    const erpProd = await f.deploy(f.source), erpDev = await f.deploy(f.source, 'dev');
    const whProd = await f.deploy(f.target), whDev = await f.deploy(f.target, 'dev');
    const create = (environment: string, source: string, target: string) =>
      ({ operation: 'create_instance', interface_id: f.intf, environment, bindings: [bind(f.legs[0], source, target)] });
    for (const [environment, source, target, ends] of [['prod', erpProd, whDev, ['prod', 'dev']], ['dev', erpDev, whProd, ['dev', 'prod']]] as const) {
      const command = create(environment, source, target);
      const preview = await commands.preview(command, actor, opts);
      assert.equal(preview.requires_confirmation, true);
      assert.deepEqual(preview.gaps.created.map((gap) => gap.binding_id), ['new:0']);
      const conflict = await refused(runner, tenantId, () => commands.apply(command, actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
      assert.equal(conflict.preview.fingerprint, preview.fingerprint);
      const path = await commands.apply(command, actor, { ...opts, fingerprint: preview.fingerprint });
      assert.deepEqual([path?.environment, path?.usages[0].source_environment, path?.usages[0].target_environment, path?.cross_environment],
        [environment, ...ends, true], 'the attachment is kept as given');
    }
    const qa = create('qa', erpProd, whProd);
    const stale = await commands.preview(qa, actor, opts);
    assert.deepEqual([stale.requires_confirmation, stale.usages[0].cross_environment, stale.usages[0].outside_interface_instance_environment], [true, false, true]);
    await runner.query(`UPDATE app_instances SET environment = 'pre_prod' WHERE tenant_id = $1 AND id = $2`, [tenantId, whProd]);
    await refused(runner, tenantId, () => commands.apply(qa, actor, { ...opts, fingerprint: stale.fingerprint }), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    await runner.query(`UPDATE app_instances SET environment = 'prod' WHERE tenant_id = $1 AND id = $2`, [tenantId, whProd]);
    const fresh = await commands.preview(qa, actor, opts);
    assert.equal(fresh.fingerprint, stale.fingerprint, 'the same state gives the same fingerprint');
    const path = await commands.apply(qa, actor, { ...opts, fingerprint: fresh.fingerprint });
    assert.deepEqual([path?.environment, path?.used_environments, path?.outside_interface_instance_environment], ['qa', ['prod'], true]);
  });
}

/** T20: an extraction alone, then its complement through two relays; a load from another QA relay contradicts the transformation. */
async function partialPath() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'partial');
    const f = await seedFlow(runner, tenantId, 'via_middleware');
    const [extract, transform, load] = f.legs;
    const sourceProd = await f.deploy(f.source), hubProd = await f.deploy(f.hub), hubQa = await f.deploy(f.hub, 'qa');
    const otherHubQa = await f.deploy(f.hub, 'qa', 'Second'), targetQa = await f.deploy(f.target, 'qa');
    const confirmed = async (command: object) => commands.apply(command, actor, { ...opts, fingerprint: (await commands.preview(command, actor, opts)).fingerprint });
    const first = await confirmed({ operation: 'create_instance', interface_id: f.intf, environment: 'qa', bindings: [bind(extract, sourceProd, hubProd)] });
    assert.deepEqual([first?.covered_legs, first?.total_legs, first?.outside_interface_instance_environment], [1, 3, true]);
    const add = (leg: string, source: string, target: string) => ({ operation: 'create_binding', interface_instance_id: first!.id, ...bind(leg, source, target) });
    await confirmed(add(transform, hubProd, hubQa));
    const contradiction = await refused(runner, tenantId, () => commands.apply(add(load, otherHubQa, targetQa), actor, opts), 'INTERFACE_PATH_CONTRADICTS_STEP');
    assert.equal(contradiction.params.side, 'source');
    const done = await commands.apply(add(load, hubQa, targetQa), actor, opts);
    assert.deepEqual([done?.covered_legs, done?.continuity], [3, 'continuous']);
    const loadId = done!.usages.find((usage) => usage.interface_leg_id === load)!.id;
    const edit = (fields: object) => () => commands.apply({ operation: 'update_binding', interface_binding_id: loadId, ...fields }, actor, opts);
    await refused(runner, tenantId, edit({ source_instance_id: otherHubQa }), 'INTERFACE_PATH_CONTRADICTS_STEP');
    await refused(runner, tenantId, edit({ environment: 'prod', env_notes: 'Hourly' }), 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS');
    const edited = await edit({ env_notes: ' Hourly ' })();
    assert.equal(edited?.usages.find((usage) => usage.id === loadId)?.env_notes, 'Hourly');
  });
}

/** The restriction of an instance: created with one, I3 refused for the binding at fault, a change that would break a binding refused. */
async function companyRestriction() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'companies');
    const f = await seedFlow(runner, tenantId, 'direct');
    const company = async (name: string) => String((await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [tenantId, name]))[0].id);
    const north = await company('North'), south = await company('South');
    for (const application_id of [f.source, f.target]) {
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)', [tenantId, application_id, north, south]);
    }
    const serving = async (application: string, name: string, company_id: string) => {
      const id = await f.deploy(application, 'prod', name);
      await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)',
        [tenantId, application, id, company_id]);
      return id;
    };
    const erpNorth = await serving(f.source, 'North', north), whNorth = await serving(f.target, 'North', north), whSouth = await serving(f.target, 'South', south);
    const create = (company_ids: string[], target: string) =>
      ({ operation: 'create_instance', interface_id: f.intf, environment: 'prod', company_ids, bindings: [bind(f.legs[0], erpNorth, target)] });
    const apply = (command: object) => () => commands.apply(command, actor, opts);
    const outOfRule = await refused(runner, tenantId, apply(create([south], whSouth)), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
    assert.deepEqual([outOfRule.params.binding, outOfRule.params.side, outOfRule.params.companies], ['new:0', 'source', 'South']);
    const path = await commands.apply(create([north], whNorth), actor, opts);
    assert.deepEqual(path?.restriction, [north]);
    const update = (fields: object) => ({ operation: 'update_instance', interface_instance_id: path!.id, ...fields });
    const broken = await refused(runner, tenantId, apply(update({ company_ids: [south] })), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
    assert.deepEqual(broken.blockers.map((blocker: any) => blocker.params.binding), [path!.usages[0].id]);
    const otherCompany = await company('Elsewhere');
    for (const company_ids of [[randomUUID()], [otherCompany]]) {
      const scope = await refused(runner, tenantId, apply(update({ company_ids })), 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE');
      assert.deepEqual(scope.blockers, [{
        code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'The companies of this flow must be among the companies of its interface.', params: {},
      }], 'no company named');
    }
    const contradicts = await refused(runner, tenantId, apply(update({ environment: 'qa' })), 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS');
    assert.deepEqual(contradicts, { code: 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', message: 'The environment does not match the flow.', params: { environment: 'qa' } });
    const renamed = await commands.apply(update({ name: ' North site ', company_ids: [] }), actor, opts);
    assert.deepEqual([renamed?.name, renamed?.restriction], ['North site', []]);
    const history = await runner.query(
      `SELECT action, before_json->'company_ids' AS before, after_json->'company_ids' AS after, after_json->>'name' AS name
         FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances' ORDER BY created_at`, [tenantId]);
    assert.deepEqual(history, [
      { action: 'create', before: null, after: [north], name: null },
      { action: 'update', before: [north], after: [], name: 'North site' },
    ]);
    // The source becomes out of rule after the fact: the other side may move, the faulty side only into the rule.
    await commands.apply(update({ company_ids: [north] }), actor, opts);
    await runner.query('UPDATE app_instance_companies SET company_id = $3 WHERE tenant_id = $1 AND app_instance_id = $2', [tenantId, erpNorth, south]);
    const whOther = await serving(f.target, 'North 2', north), erpSouth = await serving(f.source, 'South', south);
    const moveEnd = (fields: object) => () => commands.apply({ operation: 'update_binding', interface_binding_id: path!.usages[0].id, ...fields }, actor, opts);
    assert.equal((await moveEnd({ target_instance_id: whOther })())?.usages[0].target_instance_id, whOther);
    await refused(runner, tenantId, moveEnd({ source_instance_id: erpSouth }), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
  });
}

/** The last binding: its removal removes the flow, after a confirmation, with one history entry. A flow removed whole keeps its connections. */
async function lastBinding() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'last');
    const route = await seedRoute(runner, tenantId);
    const create = (environment: string, bindings: object[]) => commands.apply({ operation: 'create_instance', interface_id: route.id, environment, bindings }, actor, opts);
    const linked = async (bindingId: string) => {
      const [connection] = await runner.query(`INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Cable', 'server_to_server') RETURNING id`, [tenantId]);
      await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [tenantId, bindingId, connection.id]);
    };
    const path = await create('prod', [route.extract, route.load]);
    const idOf = (leg: string) => path!.usages.find((usage) => usage.interface_leg_id === leg)!.id;
    await linked(idOf(route.load.interface_leg_id));
    const afterLoad = await commands.apply({ operation: 'delete_binding', interface_binding_id: idOf(route.load.interface_leg_id) }, actor, opts);
    assert.equal(afterLoad?.usage_count, 1);
    const last = { operation: 'delete_binding', interface_binding_id: idOf(route.extract.interface_leg_id) };
    const preview = await commands.preview(last, actor, opts);
    assert.deepEqual([preview.requires_confirmation, preview.signals], [true, []], 'no signal on a flow removed');
    assert.deepEqual(preview.removes.map((item) => item.table), ['interface_bindings', 'interface_instances']);
    await refused(runner, tenantId, () => commands.apply(last, actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await linked(idOf(route.extract.interface_leg_id));
    await refused(runner, tenantId, () => commands.apply(last, actor, { ...opts, fingerprint: preview.fingerprint }), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const again = await commands.preview(last, actor, opts);
    assert.deepEqual(again.removes.map((item) => item.table), ['interface_bindings', 'interface_connection_links', 'interface_instances'], 'the link added since');
    assert.equal(await commands.apply(last, actor, { ...opts, fingerprint: again.fingerprint }), null);

    const qa = await create('qa', [route.qaExtract, route.qaLoad]);
    await linked(qa!.usages[0].id);
    const removal = await commands.preview({ operation: 'delete_instance', interface_instance_id: qa!.id }, actor, opts);
    assert.deepEqual([removal.requires_confirmation, removal.removes.map((item) => item.table).sort()],
      [false, ['interface_bindings', 'interface_bindings', 'interface_connection_links', 'interface_instances']]);
    assert.deepEqual(removal.signals, [], 'no signal on a flow removed');
    assert.equal(await commands.apply({ operation: 'delete_instance', interface_instance_id: qa!.id }, actor, opts), null);
    const left = await counts(runner, tenantId);
    assert.deepEqual([left.interface_instances, left.interface_bindings, left.interface_connection_links, left.connections], [0, 0, 0, 3]);
    const removed = await runner.query(
      `SELECT table_name, count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND action = 'delete' GROUP BY table_name ORDER BY table_name`, [tenantId]);
    assert.deepEqual(removed, [{ table_name: 'interface_bindings', n: 4 }, { table_name: 'interface_connection_links', n: 3 }, { table_name: 'interface_instances', n: 2 }],
      'one removal entry per flow, one per link');
  });
}

/** A binding removed with two private links: one history entry per link under the INT, one for the connection left without any link. */
async function removedLinks() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'removed-links');
    const route = await seedRoute(runner, tenantId);
    const path = await commands.apply({ operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract, route.load] }, actor, opts);
    const idOf = (leg: string) => path!.usages.find((usage) => usage.interface_leg_id === leg)!.id;
    const load = idOf(route.load.interface_leg_id), extract = idOf(route.extract.interface_leg_id);
    const connection = async (name: string) => String((await runner.query(
      `INSERT INTO connections (tenant_id, name, topology, risk_mode) VALUES ($1, $2, 'server_to_server', 'derived') RETURNING id`, [tenantId, name]))[0].id);
    const alone = await connection('Alone'), both = await connection('Both');
    const link = async (bindingId: string, connectionId: string) => String((await runner.query(
      'INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3) RETURNING id', [tenantId, bindingId, connectionId]))[0].id);
    const links = [await link(load, alone), await link(load, both)];
    await link(extract, both);
    const remove = { operation: 'delete_binding', interface_binding_id: load };
    const seen = await commands.preview(remove, actor, opts);
    assert.deepEqual(seen.removes.filter((item) => item.table === 'interface_connection_links').map((item) => item.id), [...links].sort());
    const sourceRef = randomUUID();
    await commands.apply(remove, actor, { ...opts, fingerprint: seen.fingerprint, audit: { sourceRef } });
    const history = await runner.query(`SELECT table_name, action, record_id, parent_table, parent_id FROM audit_log
      WHERE tenant_id = $1 AND source_ref = $2 AND table_name <> 'interface_bindings' ORDER BY table_name, record_id`, [tenantId, sourceRef]);
    assert.deepEqual(history, [
      { table_name: 'connections', action: 'update', record_id: alone, parent_table: null, parent_id: null },
      ...[...links].sort().map((id) => ({ table_name: 'interface_connection_links', action: 'delete', record_id: id, parent_table: 'interfaces', parent_id: route.id })),
    ]);
  });
}

/** Rights: a reader, a restricted Business Contributor and another session tenant are refused before any state read; no leak between tenants. */
async function rights() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'rights');
    const route = await seedRoute(runner, tenantId);
    const command = { operation: 'create_instance', interface_id: route.id, environment: 'prod', bindings: [route.extract] };
    const contributor = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Lee' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    for (const who of [{ ...actor, permissions: { applications: 'reader' as const } }, { ...actor, userId: contributor.id }, { ...actor, tenantId: randomUUID() }]) {
      for (const target of [command, { ...command, interface_id: randomUUID() }]) {
        await refused(runner, tenantId, () => commands.preview(target, who, opts), 'MODULE_RIGHT_REQUIRED');
      }
    }
    const path = await commands.apply(command, actor, opts);
    const kept = await counts(runner, tenantId);
    const other = await setup(runner, 'other');
    const foreign = (target: object, code: string) => refused(runner, other.tenantId, () => other.commands.apply(target, other.actor, other.opts), code);
    await foreign(command, 'INTERFACE_NOT_FOUND');
    await foreign({ operation: 'delete_instance', interface_instance_id: path!.id }, 'INTERFACE_INSTANCE_NOT_FOUND');
    await foreign({ operation: 'delete_binding', interface_binding_id: path!.usages[0].id }, 'INTERFACE_BINDING_NOT_FOUND');
    await setCurrentTenant(runner, tenantId);
    assert.deepEqual(await counts(runner, tenantId), kept);
  });
}

/** A stored anomaly (a relay no longer declared) is tolerated while its deployment stays put; a moved end is checked again. */
async function storedAnomaly() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'anomaly');
    const f = await seedFlow(runner, tenantId, 'via_middleware');
    const app = async (name: string) => String((await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]))[0].id);
    const sourceProd = await f.deploy(f.source), hubProd = await f.deploy(f.hub), targetProd = await f.deploy(f.target);
    const sourceQa = await f.deploy(f.source, 'qa'), hubQa = await f.deploy(f.hub, 'qa');
    const relay = await f.deploy(await app('Relay')), bus = await app('Bus'), busProd = await f.deploy(bus);
    const create = (environment: string, source: string, target: string) =>
      commands.apply({ operation: 'create_instance', interface_id: f.intf, environment, bindings: [bind(f.legs[0], source, target)] }, actor, opts);
    const path = await create('prod', sourceProd, hubProd), qa = await create('qa', sourceQa, hubQa);
    await runner.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', [tenantId, f.intf]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, f.intf, bus]);
    const accepted = async (command: object) => {
      const preview = await commands.preview(command, actor, opts);
      assert.deepEqual(preview.blockers, [], JSON.stringify(command));
      return commands.apply(command, actor, { ...opts, fingerprint: preview.fingerprint });
    };
    const extract = path!.usages[0].id;
    const move = (fields: object) => ({ operation: 'update_binding', interface_binding_id: extract, ...fields });
    await accepted({ operation: 'update_instance', interface_instance_id: path!.id, name: 'Night' });
    await accepted(move({ env_notes: 'Hourly' }));
    assert.deepEqual((await commands.preview({ operation: 'delete_instance', interface_instance_id: path!.id }, actor, opts)).blockers, []);
    for (const [fields, code] of [[{ target_instance_id: relay }, 'INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED'], [{ source_instance_id: targetProd }, 'INTERFACE_PATH_WRONG_APPLICATION']] as const) {
      assert.deepEqual((await commands.preview(move(fields), actor, opts)).blockers.map((blocker) => blocker.code), [code]);
      await refused(runner, tenantId, () => commands.apply(move(fields), actor, opts), code);
    }
    const moved = await accepted(move({ target_instance_id: busProd }));
    assert.equal(moved?.usages[0].target_instance_id, busProd, 'a declared relay');
    assert.equal(await accepted({ operation: 'delete_binding', interface_binding_id: qa!.usages[0].id }), null, 'the binding and its flow removed');
  });
}

/** A stored binding whose deployment is gone does not block the flow; a command naming that deployment is refused. */
async function deploymentGone() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'gone');
    const f = await seedFlow(runner, tenantId, 'direct', 2);
    const erp = await f.deploy(f.source), wh = await f.deploy(f.target), lost = await f.deploy(f.target, 'prod', 'Lost');
    const path = await commands.apply({ operation: 'create_instance', interface_id: f.intf, environment: 'prod',
      bindings: [bind(f.legs[0], erp, wh), bind(f.legs[1], erp, lost)] }, actor, opts);
    const kept = path!.usages.find((usage) => usage.interface_leg_id === f.legs[0])!.id;
    const orphan = path!.usages.find((usage) => usage.interface_leg_id === f.legs[1])!.id;
    // Rolled back with the transaction: a deployment removed before the cascade existed.
    await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_target');
    await runner.query('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', [tenantId, lost]);
    const rename = { operation: 'update_instance', interface_instance_id: path!.id, name: 'Kept' };
    const preview = await commands.preview(rename, actor, opts);
    assert.deepEqual([preview.blockers, preview.requires_confirmation], [[], false]);
    assert.equal(preview.usages.find((usage) => usage.id === orphan)?.target_environment, null);
    assert.equal((await commands.apply(rename, actor, opts))?.name, 'Kept');
    const named = await refused(runner, tenantId,
      () => commands.apply({ operation: 'update_binding', interface_binding_id: kept, target_instance_id: lost }, actor, opts), 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND');
    assert.deepEqual(named.params, { binding: kept });
    const onOrphan = (fields: object) => () => commands.apply({ operation: 'update_binding', interface_binding_id: orphan, ...fields }, actor, opts);
    const resent = await onOrphan({ target_instance_id: lost, env_notes: 'Resent' })();
    assert.equal(resent?.usages.find((usage) => usage.id === orphan)?.env_notes, 'Resent', 'a stored end sent back unchanged stays unknown');
    await refused(runner, tenantId, onOrphan({ source_instance_id: randomUUID() }), 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND');
    assert.equal((await commands.apply({ operation: 'delete_binding', interface_binding_id: orphan }, actor, opts))?.usage_count, 1);
  });
}

/** T03 and a path 1/3 through the commands: the preview signals a missing relay and the empty legs. */
async function previewSignals() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'signals');
    const f = await seedFlow(runner, tenantId, 'via_middleware');
    const [extract, transform, load] = f.legs;
    const source = await f.deploy(f.source), north = await f.deploy(f.hub, 'prod', 'North'), south = await f.deploy(f.hub, 'prod', 'South');
    const target = await f.deploy(f.target);
    const create = (bindings: object[]) => ({ operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings });
    const partial = await commands.preview(create([bind(extract, source, north)]), actor, opts);
    assert.deepEqual(partial.signals, [{ code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: [transform, load] }]);
    const t03 = await commands.preview(create([bind(extract, source, north), bind(load, south, target)]), actor, opts);
    assert.deepEqual([t03.blockers, t03.signals], [[], [
      { code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: ['new:0', 'new:1'] }, { code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: [transform] },
    ]]);
  });
}

/** A grouped correction of a path: the relay moved in one command, checked on the final path only. */
async function groupedCorrection() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'grouped');
    const f = await seedFlow(runner, tenantId, 'via_middleware');
    const [extract, transform, load] = f.legs;
    const source = await f.deploy(f.source), target = await f.deploy(f.target);
    const first = await f.deploy(f.hub, 'prod', 'First'), second = await f.deploy(f.hub, 'prod', 'Second'), qaHub = await f.deploy(f.hub, 'qa');
    const path = await commands.apply({ operation: 'create_instance', interface_id: f.intf, environment: 'prod',
      bindings: [bind(extract, source, first), bind(transform, first, first), bind(load, first, target)] }, actor, opts);
    const idOf = (leg: string) => path!.usages.find((usage) => usage.interface_leg_id === leg)!.id;
    const relayTo = (hub: string) => [
      { interface_binding_id: idOf(extract), target_instance_id: hub },
      { interface_binding_id: idOf(transform), source_instance_id: hub, target_instance_id: hub },
      { interface_binding_id: idOf(load), source_instance_id: hub },
    ];
    const group = (bindings: object[]) => ({ operation: 'update_bindings', interface_instance_id: path!.id, bindings });
    for (const edit of relayTo(second)) {
      await refused(runner, tenantId, () => commands.apply({ operation: 'update_binding', ...edit }, actor, opts), 'INTERFACE_PATH_CONTRADICTS_STEP');
    }
    const other = await commands.apply({ operation: 'create_instance', interface_id: f.intf, environment: 'qa', bindings: [bind(transform, qaHub, qaHub)] }, actor, opts);
    const invalid = { code: 'INTERFACE_COMMAND_INVALID', message: 'This change is not valid.' };
    assert.deepEqual(await refused(runner, tenantId, () => commands.apply(group([]), actor, opts), invalid.code), { ...invalid, params: { field: 'bindings' } });
    assert.deepEqual(await refused(runner, tenantId, () => commands.apply(group([relayTo(second)[0], relayTo(first)[0]]), actor, opts), invalid.code),
      { ...invalid, params: { field: 'bindings.1.interface_binding_id' } });
    await refused(runner, tenantId, () => commands.apply(group([...relayTo(second), { interface_binding_id: other!.usages[0].id, env_notes: 'x' }]), actor, opts),
      'INTERFACE_BINDING_NOT_FOUND');
    const preview = await commands.preview(group(relayTo(second)), actor, opts);
    assert.deepEqual([preview.blockers, preview.requires_confirmation], [[], false]);
    const sourceRef = randomUUID();
    const moved = await commands.apply(group(relayTo(second)), actor, { ...opts, audit: { sourceRef } });
    assert.deepEqual(Object.fromEntries(moved!.usages.map((usage) => [usage.interface_leg_id, [usage.source_instance_id, usage.target_instance_id]])),
      { [extract]: [source, second], [transform]: [second, second], [load]: [second, target] });
    assert.equal(moved?.continuity, 'continuous');
    const history = await runner.query('SELECT table_name, action, count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 GROUP BY 1, 2',
      [tenantId, sourceRef]);
    assert.deepEqual(history, [{ table_name: 'interface_bindings', action: 'update', n: 3 }]);
    const toQa = group(relayTo(qaHub));
    const crossing = await commands.preview(toQa, actor, opts);
    assert.deepEqual([crossing.blockers, crossing.requires_confirmation, crossing.gaps.created.length], [[], true, 3]);
    await refused(runner, tenantId, () => commands.apply(toQa, actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    assert.equal((await commands.apply(toQa, actor, { ...opts, fingerprint: crossing.fingerprint }))?.used_environments.length, 2);
    const oneRef = randomUUID(), [noted, ...same] = relayTo(qaHub);
    await commands.apply(group([{ ...noted, env_notes: 'Night' }, ...same]), actor, { ...opts, audit: { sourceRef: oneRef } });
    const one = await runner.query('SELECT record_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [tenantId, oneRef]);
    assert.deepEqual(one, [{ record_id: noted.interface_binding_id }], 'one entry for the one binding changed');
  });
}

/** `update_binding` creating a gap between environments needs a confirmation; a private value on that binding then needs none. */
async function gapThenValue() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'gap');
    const f = await seedFlow(runner, tenantId, 'direct');
    const erp = await f.deploy(f.source), wh = await f.deploy(f.target), whDev = await f.deploy(f.target, 'dev');
    const path = await commands.apply({ operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings: [bind(f.legs[0], erp, wh)] }, actor, opts);
    const edit = (fields: object) => ({ operation: 'update_binding', interface_binding_id: path!.usages[0].id, ...fields });
    const preview = await commands.preview(edit({ target_instance_id: whDev }), actor, opts);
    assert.deepEqual([preview.requires_confirmation, preview.gaps.created.length], [true, 1]);
    await refused(runner, tenantId, () => commands.apply(edit({ target_instance_id: whDev }), actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await commands.apply(edit({ target_instance_id: whDev }), actor, { ...opts, fingerprint: preview.fingerprint });
    const noted = await commands.apply(edit({ env_notes: 'Hourly' }), actor, opts);
    assert.deepEqual([noted?.usages[0].env_notes, noted?.cross_environment], ['Hourly', true]);
    // Values already in place write nothing (`updated_at = now()` is fixed in the transaction: the history count decides).
    const stamp = () => runner.query(`SELECT updated_at, (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1) AS n
      FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [tenantId, path!.usages[0].id]);
    const kept = await stamp();
    await commands.apply(edit({ target_instance_id: whDev, env_notes: 'Hourly' }), actor, opts);
    await commands.apply({ operation: 'update_bindings', interface_instance_id: path!.id, bindings: [{ interface_binding_id: path!.usages[0].id, env_notes: 'Hourly' }] }, actor, opts);
    assert.deepEqual(await stamp(), kept, 'no write, no history');
  });
}

/** § 4.3.5: a private binding written under a shared definition follows it, by the four commands and the public writes; one left in place is tolerated. */
async function definitionCells() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, manager, commands, actor, opts } = await setup(runner, 'definition');
    const f = await seedFlow(runner, tenantId, 'via_middleware');
    const [extract, , load] = f.legs;
    const [other] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Hub 2') RETURNING id`, [tenantId]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, f.intf, other.id]);
    const [definition] = await runner.query(
      `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
       VALUES ($1, 'ERP to Hub', 'extract', $2, $3, 'schedule', 'batch', 'json') RETURNING id`, [tenantId, f.source, f.hub]);
    await runner.query('UPDATE interface_legs SET shared_leg_id = $2, trigger_type = NULL, integration_pattern = NULL, data_format = NULL WHERE id = $1', [extract, definition.id]);
    const erp = await f.deploy(f.source), hub = await f.deploy(f.hub), hub2 = await f.deploy(f.hub), wrong = await f.deploy(other.id), wh = await f.deploy(f.target);
    const apply = (command: object) => () => commands.apply(command, actor, opts);
    const outside = async (run: () => Promise<unknown>, binding: string) => {
      const body = await refused(runner, tenantId, run, 'INTERFACE_SHARING_CELL_MIDDLEWARE');
      assert.deepEqual(body.params, { binding, side: 'target' });
      return body;
    };
    await withMultipleProductions(runner, async () => {
      const create = (target: string) => ({ operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings: [bind(extract, erp, target)] });
      const refusal = await outside(apply(create(wrong)), 'new:0');
      const path = await commands.apply(create(hub), actor, opts);
      const cell = path!.usages[0].id;
      const loads = await commands.apply({ operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings: [bind(load, hub, wh)] }, actor, opts);
      await outside(apply({ operation: 'create_binding', interface_instance_id: loads!.id, ...bind(extract, erp, wrong) }), 'new:0');
      await commands.apply({ operation: 'create_binding', interface_instance_id: loads!.id, ...bind(extract, erp, hub) }, actor, opts);
      await outside(apply({ operation: 'update_binding', interface_binding_id: cell, target_instance_id: wrong }), cell);
      await outside(apply({ operation: 'update_bindings', interface_instance_id: path!.id, bindings: [{ interface_binding_id: cell, target_instance_id: wrong }] }), cell);
      await commands.apply({ operation: 'update_binding', interface_binding_id: cell, target_instance_id: hub2 }, actor, opts);

      // The public writes answer the same refusal; a private leg is not read for it.
      const { bindings } = services(manager);
      const erpDev = await f.deploy(f.source, 'dev'), hubDev = await f.deploy(f.hub, 'dev'), wrongDev = await f.deploy(other.id, 'dev');
      const write = { tenantId, userId: actor.userId, opts: { manager } };
      const publicRefusal = await outside(() => bindings.create(f.intf, bind(extract, erpDev, wrongDev), write.tenantId, write.userId, write.opts), 'new');
      assert.equal(publicRefusal.message, refusal.message);
      const created = await bindings.create(f.intf, bind(extract, erpDev, hubDev), write.tenantId, write.userId, write.opts);
      await outside(() => bindings.update(created.id, { target_instance_id: wrongDev }, write.tenantId, write.userId, write.opts), created.id);

      // A binding stored out of the definition stays while it is left in place.
      await runner.query('UPDATE interface_bindings SET target_instance_id = $2 WHERE id = $1', [cell, wrong]);
      await commands.apply({ operation: 'update_instance', interface_instance_id: path!.id, name: 'North' }, actor, opts);
      await commands.apply({ operation: 'update_binding', interface_binding_id: cell, env_notes: 'Kept' }, actor, opts);
      await bindings.update(cell, { env_notes: 'Public' }, write.tenantId, write.userId, write.opts);
      assert.deepEqual(await runner.query('SELECT target_instance_id, env_notes FROM interface_bindings WHERE id = $1', [cell]), [{ target_instance_id: wrong, env_notes: 'Public' }]);
    });
  });
}

/** The number of statements does not depend on the number of bindings: preview, creation, grouped edit, restriction, removal. */
async function constantStatements() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'statements');
    const counts: Record<string, number> = {};
    const counted = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      const query = runner.query.bind(runner);
      counts[name] = 0;
      runner.query = ((...args: Parameters<QueryRunner['query']>) => { counts[name]++; return query(...args); }) as QueryRunner['query'];
      try {
        return await run();
      } finally {
        runner.query = query;
      }
    };
    const statements = async (n: number) => {
      const f = await seedFlow(runner, tenantId, 'direct', 30);
      const source = await f.deploy(f.source), target = await f.deploy(f.target);
      const [company] = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [tenantId, `North ${n}`]);
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, unnest($2::uuid[]), $3',
        [tenantId, [f.source, f.target], company.id]);
      await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id)
        SELECT $1, unnest($2::uuid[]), unnest($3::uuid[]), $4`, [tenantId, [f.source, f.target], [source, target], company.id]);
      const command = { operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings: f.legs.slice(0, n).map((leg) => bind(leg, source, target)) };
      await commands.preview(command, actor, opts);
      await counted('preview', () => commands.preview(command, actor, opts));
      const path = await counted('create', () => commands.apply(command, actor, opts));
      assert.equal(path?.usage_count, n);
      const bindings = path!.usages.map((usage) => ({ interface_binding_id: usage.id, env_notes: 'Hourly' }));
      await counted('update_bindings', () => commands.apply({ operation: 'update_bindings', interface_instance_id: path!.id, bindings }, actor, opts));
      await counted('restriction', () => commands.apply({ operation: 'update_instance', interface_instance_id: path!.id, company_ids: [company.id] }, actor, opts));
      assert.equal(await counted('delete_instance', () => commands.apply({ operation: 'delete_instance', interface_instance_id: path!.id }, actor, opts)), null);
      return { ...counts };
    };
    assert.deepEqual(await statements(30), await statements(1));
  });
}

void runSpecs('interface-instance-commands', [
  ['T16: a flow needs a binding, history', creationNeedsABinding],
  ['T02: two productions and the older ambiguous command', twoProductions],
  ['T18: between environments, confirmation and stale preview', betweenEnvironments],
  ['T20: a partial path and its complement', partialPath],
  ['company restriction of a flow', companyRestriction],
  ['the last binding and a whole flow', lastBinding],
  ['private links removed with their binding, history', removedLinks],
  ['rights and tenant isolation', rights],
  ['a stored anomaly does not cover a move', storedAnomaly],
  ['a stored binding whose deployment is gone', deploymentGone],
  ['T03 and a partial path: signals in the preview', previewSignals],
  ['a grouped correction of a path', groupedCorrection],
  ['a gap needs a confirmation, a private value then none', gapThenValue],
  ['a private binding under a shared definition', definitionCells],
  ['statements independent of the bindings', constantStatements],
]);
