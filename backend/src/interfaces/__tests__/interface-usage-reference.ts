import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedTenant } from './interface-seed-helpers';

/** Call after preparing the parents. Only the second production requires this temporary schema. */
export async function withMultipleProductions(runner: QueryRunner, run: () => Promise<void>) {
  assert.ok(runner.isTransactionActive);
  await runner.query('SAVEPOINT multiple_productions');
  try {
    await runner.query(`ALTER TABLE interface_bindings ALTER COLUMN interface_instance_id SET NOT NULL,
      DROP CONSTRAINT uq_interface_binding_env_leg`);
    await run();
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT multiple_productions');
    await runner.query('RELEASE SAVEPOINT multiple_productions');
    const restored = await runner.query(`SELECT a.attnotnull, c.convalidated
      FROM pg_attribute a JOIN pg_constraint c ON c.conrelid = a.attrelid
      WHERE a.attrelid = 'interface_bindings'::regclass AND a.attname = 'interface_instance_id'
        AND c.conname = 'uq_interface_binding_env_leg' AND c.contype = 'u'`);
    assert.deepEqual(restored, [{ attnotnull: false, convalidated: true }]);
  }
}

/** Allocate keys up front so each table can be inserted in one batch, parents first. */
async function reference(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const rows = new Map<string, Record<string, unknown>[]>();
  const add = (table: string, values: Record<string, unknown>): string => {
    const id = randomUUID();
    if (!rows.has(table)) rows.set(table, []);
    rows.get(table)!.push({ tenant_id: tenantId, id, ...values });
    return id;
  };
  // Named columns: a table without an entity in the data source (`app_instance_companies` under AppModule)
  // would take the values in the order of the object's keys. An absent value keeps the column's default.
  const flush = async () => {
    for (const [table, batch] of rows) {
      const columns = [...new Set(batch.flatMap((row) => Object.keys(row)))];
      const params: unknown[] = [];
      const values = batch.map((row) => `(${columns.map((column) =>
        (row[column] === undefined ? 'DEFAULT' : `$${params.push(row[column])}`)).join(', ')})`);
      await runner.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(', ')}`, params);
    }
    rows.clear();
  };
  const app = (name: string) => add('applications', { name });
  const deploy = (application_id: string, environment = 'prod', company_id?: string) => {
    const app_instance_id = add('app_instances', { application_id, environment });
    if (company_id) add('app_instance_companies', { application_id, app_instance_id, company_id });
    return app_instance_id;
  };
  const definition = (leg_type: 'extract' | 'load', business_application_id: string,
    middleware_application_id: string, name: string) => add('interface_shared_legs', {
    name, leg_type, business_application_id, middleware_application_id,
    trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'csv',
  });
  const config = (shared_leg_id: string, source_instance_id: string, target_instance_id: string) =>
    add('interface_shared_configs', { shared_leg_id, source_instance_id, target_instance_id, status: 'active' });
  const intf = (number: number, name: string, source_application_id: string,
    target_application_id: string, integration_route_type: 'direct' | 'via_middleware') =>
    add('interfaces', { interface_reference: `INT-${number}`, name, source_application_id, target_application_id,
      integration_route_type, business_purpose: name, data_category: 'operational', lifecycle: 'active' });
  const leg = (interface_id: string, leg_type: string, from_role: string, to_role: string,
    order_index: number, shared_leg_id?: string) =>
    add('interface_legs', { interface_id, leg_type, from_role, to_role, order_index, shared_leg_id,
      trigger_type: shared_leg_id ? null : 'schedule', integration_pattern: shared_leg_id ? null : 'batch',
      data_format: shared_leg_id ? null : 'json' });
  const route = (number: number, name: string, source: string, target: string, hub: string,
    sharedExtract?: string, sharedLoad?: string) => {
    const id = intf(number, name, source, target, 'via_middleware');
    add('interface_middleware_applications', { interface_id: id, application_id: hub });
    return { id, sharedExtract, sharedLoad,
      extract: leg(id, 'extract', 'source', 'middleware', 0, sharedExtract),
      transform: leg(id, 'transform', 'middleware', 'middleware', 1),
      load: leg(id, 'load', 'middleware', 'target', 2, sharedLoad) };
  };
  const path = (local: ReturnType<typeof route>, environment: string, source: string, hub: string, target: string,
    options: { extract?: string; load?: string; company?: string; name?: string; tool?: string; exitHub?: string } = {}) => {
    const interface_id = local.id;
    const id = add('interface_instances', { interface_id, environment, name: options.name, lifecycle: 'active' });
    if (options.company) add('interface_instance_companies', { interface_instance_id: id, company_id: options.company });
    const bind = (interface_leg_id: string, source_instance_id: string, target_instance_id: string,
      shared_config_id?: string, definitionId?: string) =>
      add('interface_bindings', { interface_id, interface_instance_id: id, environment, interface_leg_id,
        source_instance_id, target_instance_id, shared_config_id, shared_leg_id: shared_config_id ? definitionId : null,
        status: shared_config_id ? null : 'active', integration_tool_application_id: options.tool });
    return { id,
      extract: bind(local.extract, source, hub, options.extract, local.sharedExtract),
      transform: options.exitHub && bind(local.transform, hub, options.exitHub),
      load: bind(local.load, options.exitHub ?? hub, target, options.load, local.sharedLoad) };
  };
  const mapping = (interface_id: string, environment_scope?: string[], applies_to_leg_id?: string) => {
    const mapping_set_id = add('interface_mapping_sets', { interface_id, name: 'Fields' });
    return add('interface_mapping_rules', { interface_id, mapping_set_id, title: 'Identifier', environment_scope, applies_to_leg_id });
  };
  return { tenantId, add, flush, app, deploy, definition, config, intf, leg, route, path, mapping };
}

/** Seed the northern site and QA. Call addSouth inside withMultipleProductions. */
export async function seedTwoSites(runner: QueryRunner) {
  const { tenantId, add, flush, app, deploy, definition, config, route, path, mapping } = await reference(runner, 'sites');
  const north = add('companies', { name: 'North', country_iso: 'FR', city: 'Lille' });
  const south = add('companies', { name: 'South', country_iso: 'FR', city: 'Nice' });
  const records = app('Patient records'), lab = app('Laboratory'), pharmacy = app('Pharmacy'), hub = app('Hub');
  for (const application_id of [records, lab, pharmacy]) {
    for (const company_id of [north, south]) add('application_companies', { application_id, company_id });
  }
  const northSource = deploy(records, 'prod', north), southSource = deploy(records, 'prod', south);
  const northLab = deploy(lab, 'prod', north), southLab = deploy(lab, 'prod', south);
  const central = deploy(hub), group = deploy(pharmacy);
  const extract = definition('extract', records, hub, 'Movements');
  const load = definition('load', pharmacy, hub, 'Prescriptions');
  const northExtract = config(extract, northSource, central), southExtract = config(extract, southSource, central);
  const pharmacyLoad = config(load, central, group);
  const labRoute = route(12, 'Lab movements', records, lab, hub, extract);
  const pharmacyRoute = route(13, 'Pharmacy movements', records, pharmacy, hub, extract, load);
  const labRule = mapping(labRoute.id);
  const northSite = { extract: northExtract, company: north, name: 'North' };
  const labNorth = path(labRoute, 'prod', northSource, central, northLab, northSite);
  const pharmacyNorth = path(pharmacyRoute, 'prod', northSource, central, group, { ...northSite, load: pharmacyLoad });
  const labQa = path(labRoute, 'qa', deploy(records, 'qa'), deploy(hub, 'qa'), deploy(lab, 'qa'), { name: 'Group' });
  await flush();
  const southSite = { extract: southExtract, company: south, name: 'South' };
  const labSouth = path(labRoute, 'prod', southSource, central, southLab, southSite);
  const pharmacySouth = path(pharmacyRoute, 'prod', southSource, central, group, { ...southSite, load: pharmacyLoad });
  return { tenantId, addSouth: flush, north, south, records, lab, pharmacy, hub, central, extract, northExtract,
    southExtract, pharmacyLoad, labRoute, pharmacyRoute, labRule, labNorth, labSouth, labQa, pharmacyNorth, pharmacySouth };
}

export async function seedSelectiveRoutes(runner: QueryRunner) {
  const { tenantId, flush, app, deploy, route, path } = await reference(runner, 'selective');
  const a = app('Records A'), b = app('Records B'), hub = app('Hub');
  const lab = app('Laboratory'), pharmacy = app('Pharmacy'), imaging = app('Imaging');
  const aLab = route(21, 'A to lab', a, lab, hub), aPharmacy = route(22, 'A to pharmacy', a, pharmacy, hub);
  const bPharmacy = route(23, 'B to pharmacy', b, pharmacy, hub), bImaging = route(24, 'B to imaging', b, imaging, hub);
  const inEnvironment = (env: string) => {
    const sourceA = deploy(a, env), sourceB = deploy(b, env), relay = deploy(hub, env), drugs = deploy(pharmacy, env);
    return { sourceA, sourceB, relay,
      aLab: path(aLab, env, sourceA, relay, deploy(lab, env)),
      aPharmacy: path(aPharmacy, env, sourceA, relay, drugs),
      bPharmacy: env === 'qa' ? path(bPharmacy, env, sourceB, relay, drugs) : undefined,
      bImaging: path(bImaging, env, sourceB, relay, deploy(imaging, env)) };
  };
  const prod = inEnvironment('prod'), qa = inEnvironment('qa');
  await flush();
  return { tenantId, a, b, hub, lab, pharmacy, imaging, aLab, aPharmacy, bPharmacy, bImaging, prod, qa };
}

export async function seedFork(runner: QueryRunner, side: 'extract' | 'load') {
  const { tenantId, flush, app, deploy, definition, config, route, path } = await reference(runner, side);
  const source = app('Records A'), target = app('Pharmacy'), hub = app('Hub');
  const origin = deploy(source), destination = deploy(target), relay = deploy(hub);
  const outgoing = side === 'extract';
  const other = app(outgoing ? 'Laboratory' : 'Records B');
  const shared = definition(side, outgoing ? source : target, hub, 'Movements');
  const common = outgoing ? config(shared, origin, relay) : config(shared, relay, destination);
  const branch = (n: number, from: string, to: string) =>
    route(n, `Transfer ${n}`, from, to, hub, outgoing ? shared : undefined, outgoing ? undefined : shared);
  const first = branch(12, outgoing ? source : other, outgoing ? other : target);
  const second = branch(13, source, target);
  const left = path(first, 'prod', outgoing ? origin : deploy(other), relay, outgoing ? deploy(other) : destination, { [side]: common });
  const right = path(second, 'prod', origin, relay, destination, { [side]: common });
  await flush();
  return { tenantId, first, second, left, right, shared, common, source, target, hub, other };
}

export async function seedMixedEnvironments(runner: QueryRunner) {
  const { tenantId, add, flush, app, deploy, definition, config, intf, leg, route, path, mapping } = await reference(runner, 'mixed');
  const records = app('Patient records'), lab = app('Laboratory'), pharmacy = app('Pharmacy'), hub = app('Hub');
  const sourceProd = deploy(records), sourceQa = deploy(records, 'qa'), hubProd = deploy(hub);
  const extract = definition('extract', records, hub, 'Movements'), common = config(extract, sourceProd, hubProd);
  const labRoute = route(31, 'Lab movements', records, lab, hub, extract);
  const pharmacyRoute = route(32, 'Pharmacy movements', records, pharmacy, hub);
  const labProd = path(labRoute, 'prod', sourceProd, hubProd, deploy(lab), { extract: common });
  const labQa = path(labRoute, 'qa', sourceProd, hubProd, deploy(lab, 'qa'), { extract: common });
  const pharmacyQa = path(pharmacyRoute, 'qa', sourceQa, hubProd, deploy(pharmacy, 'qa'));
  const qaRule = mapping(labRoute.id, ['qa'], labRoute.extract);
  const erp = app('ERP'), warehouse = app('Warehouse');
  const direct = intf(33, 'Inventory', erp, warehouse, 'direct');
  const dev = add('interface_instances', { interface_id: direct, environment: 'dev', lifecycle: 'active' });
  const inventory = add('interface_bindings', { interface_id: direct, interface_instance_id: dev, environment: 'dev',
    interface_leg_id: leg(direct, 'direct', 'source', 'target', 0), source_instance_id: deploy(erp),
    target_instance_id: deploy(warehouse, 'dev'), status: 'active' });
  const links = ['Primary', 'Backup'].map(name => {
    const connection = add('connections', { name, topology: 'server_to_server', risk_mode: 'derived' });
    const link = add('interface_connection_links', { connection_id: connection, shared_config_id: common, notes: name });
    return { connection, link };
  });
  await flush();
  return { tenantId, records, lab, pharmacy, hub, sourceProd, sourceQa, hubProd, extract, common,
    labRoute, pharmacyRoute, labProd, labQa, pharmacyQa, qaRule, direct, dev, inventory, links };
}

export async function seedParallelRelays(runner: QueryRunner, transfer = false) {
  const { tenantId, add, flush, app, deploy, route, path } = await reference(runner, 'parallel');
  const source = app('Patient records'), origin = deploy(source), tool = app('Scheduler');
  const a = app('Hub A'), b = app('Hub B'), c = app('Hub C');
  const relayA = deploy(a), relayB = deploy(b), relayC = deploy(c);
  const lab = app('Laboratory'), billing = app('Billing'), imaging = app('Imaging');
  const movements = route(41, 'Movements', source, lab, a);
  const invoices = route(42, 'Invoices', source, billing, b);
  const images = route(43, 'Images', source, imaging, c);
  if (transfer) add('interface_middleware_applications', { interface_id: movements.id, application_id: b });
  const movement = path(movements, 'prod', origin, relayA, deploy(lab), { tool, exitHub: transfer ? relayB : undefined });
  const invoice = path(invoices, 'prod', origin, relayB, deploy(billing), { tool });
  const image = path(images, 'prod', origin, relayC, deploy(imaging), { tool });
  await flush();
  return { tenantId, a, b, c, relayA, relayB, relayC, tool, movements, invoices, images, movement, invoice, image };
}
