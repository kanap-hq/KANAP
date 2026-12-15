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
      assert.deepEqual(choice.interface_instances, [
        { id: north!.id, name: 'North', environment: 'prod' }, { id: south!.id, name: 'South', environment: 'prod' },
      ].sort((a, b) => a.name.localeCompare(b.name)));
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
    await refused(runner, tenantId, apply(update({ company_ids: [randomUUID()] })), 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE');
    await refused(runner, tenantId, apply(update({ environment: 'qa' })), 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS');
    const renamed = await commands.apply(update({ name: ' North site ', company_ids: [] }), actor, opts);
    assert.deepEqual([renamed?.name, renamed?.restriction], ['North site', []]);
    const history = await runner.query(
      `SELECT action, before_json->'company_ids' AS before, after_json->'company_ids' AS after, after_json->>'name' AS name
         FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances' ORDER BY created_at`, [tenantId]);
    assert.deepEqual(history, [
      { action: 'create', before: null, after: [north], name: null },
      { action: 'update', before: [north], after: [], name: 'North site' },
    ]);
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
    assert.equal(preview.requires_confirmation, true);
    assert.deepEqual(preview.removes.map((item) => item.table), ['interface_bindings', 'interface_instances']);
    await refused(runner, tenantId, () => commands.apply(last, actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    assert.equal(await commands.apply(last, actor, { ...opts, fingerprint: preview.fingerprint }), null);

    const qa = await create('qa', [route.qaExtract, route.qaLoad]);
    await linked(qa!.usages[0].id);
    const removal = await commands.preview({ operation: 'delete_instance', interface_instance_id: qa!.id }, actor, opts);
    assert.deepEqual([removal.requires_confirmation, removal.removes.map((item) => item.table).sort()],
      [false, ['interface_bindings', 'interface_bindings', 'interface_connection_links', 'interface_instances']]);
    assert.equal(await commands.apply({ operation: 'delete_instance', interface_instance_id: qa!.id }, actor, opts), null);
    const left = await counts(runner, tenantId);
    assert.deepEqual([left.interface_instances, left.interface_bindings, left.interface_connection_links, left.connections], [0, 0, 0, 2]);
    const removed = await runner.query(
      `SELECT table_name, count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND action = 'delete' GROUP BY table_name ORDER BY table_name`, [tenantId]);
    assert.deepEqual(removed, [{ table_name: 'interface_bindings', n: 4 }, { table_name: 'interface_instances', n: 2 }], 'one removal entry per flow');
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

/** The number of statements does not depend on the number of bindings of the command. */
async function constantStatements() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, commands, actor, opts } = await setup(runner, 'statements');
    const statements = async (n: number) => {
      const f = await seedFlow(runner, tenantId, 'direct', 30);
      const source = await f.deploy(f.source), target = await f.deploy(f.target);
      const command = { operation: 'create_instance', interface_id: f.intf, environment: 'prod', bindings: f.legs.slice(0, n).map((leg) => bind(leg, source, target)) };
      await commands.preview(command, actor, opts);
      const query = runner.query.bind(runner);
      let count = 0;
      runner.query = ((...args: Parameters<QueryRunner['query']>) => { count++; return query(...args); }) as QueryRunner['query'];
      try {
        const path = await commands.apply(command, actor, opts);
        assert.equal(path?.usage_count, n);
      } finally {
        runner.query = query;
      }
      return count;
    };
    assert.equal(await statements(30), await statements(1));
  });
}

void runSpecs('interface-instance-commands', [
  ['T16: a flow needs a binding, history', creationNeedsABinding],
  ['T02: two productions and the older ambiguous command', twoProductions],
  ['T18: between environments, confirmation and stale preview', betweenEnvironments],
  ['T20: a partial path and its complement', partialPath],
  ['company restriction of a flow', companyRestriction],
  ['the last binding and a whole flow', lastBinding],
  ['rights and tenant isolation', rights],
  ['statements independent of the bindings', constantStatements],
]);
