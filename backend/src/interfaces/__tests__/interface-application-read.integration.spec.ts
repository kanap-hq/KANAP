// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readApplicationInterfaces, readMiddlewareLegInventory, type MiddlewareLegLine } from '../interface-application-read';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelectionInput } from '../interface-instance-selection';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfacesService } from '../services/interfaces.service';
import { InterfacesController } from '../interfaces.controller';
import { applicationAsBefore } from './application-read-before';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { seedMixedEnvironments, seedParallelRelays, seedTwoSites, withMultipleProductions } from './interface-usage-reference';

const PAGE = { limit: 50, offset: 0 };
const readerOf = (tenantId: string) =>
  ({ tenantId, userId: randomUUID(), permissions: { applications: 'reader' } }) as unknown as InterfaceUsageReader;
const sorted = (ids: (string | null | undefined)[]) => [...ids].sort();

async function sheet(runner: QueryRunner, tenantId: string, applicationId: string, input?: InterfaceInstanceSelectionInput,
  mg: EntityManager = runner.manager) {
  await setCurrentTenant(runner, tenantId);
  const selection = input ? parseInterfaceInstanceSelection(input) : undefined;
  if (mg === runner.manager) await applicationAsBefore(mg, tenantId, applicationId, selection);
  return (await readApplicationInterfaces(mg, tenantId, readerOf(tenantId), applicationId, selection)).items;
}

async function inventory(runner: QueryRunner, tenantId: string, applicationId: string, page = PAGE, mg = runner.manager) {
  await setCurrentTenant(runner, tenantId);
  return readMiddlewareLegInventory(mg, tenantId, readerOf(tenantId), applicationId, page);
}

const byDefinition = (lines: MiddlewareLegLine[], id: string) => lines.find((line) => line.shared_leg_id === id)!;
const byLeg = (lines: MiddlewareLegLine[], id: string) => lines.find((line) => line.interface_leg_id === id);
const counts = (line: { usage_count: number; interface_count: number; interface_instance_count: number }) =>
  [line.usage_count, line.interface_count, line.interface_instance_count];

function rows(runner: QueryRunner, tenantId: string) {
  return async (table: string, values: Record<string, unknown>) => {
    const id = randomUUID();
    await runner.manager.insert(table, { tenant_id: tenantId, id, ...values });
    return id;
  };
}

/** § 2.4: one shared extraction serves Prod and QA; the source application shows its Prod deployment on QA. */
async function sharedExtraction() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const { items, total } = await inventory(runner, w.tenantId, w.hub);
    assert.equal(items.filter((line) => line.shared_leg_id === w.extract).length, 1);
    const movements = byDefinition(items, w.extract);
    assert.deepEqual([movements.side, movements.business_application?.id, movements.flow_count], ['source', w.records, 1]);
    const [common] = movements.configurations;
    assert.equal(movements.configurations.length, 1);
    assert.deepEqual([common.id, common.scope, common.source_deployment?.id, common.source_deployment?.environment,
      common.target_deployment?.id, common.target_deployment?.environment], [w.common, 'shared', w.sourceProd, 'prod', w.hubProd, 'prod']);
    assert.deepEqual(common.usages.map((u) => [u.environment, u.interface_instance_id, u.interface.id]),
      [['prod', w.labProd.id, w.labRoute.id], ['qa', w.labQa.id, w.labRoute.id]]);
    assert.deepEqual(counts(common), [2, 1, 2]);
    assert.deepEqual(counts(movements), [2, 1, 2]);
    assert.deepEqual(movements.private_cells, []);
    // Private legs through the hub: INT-31 load, INT-32 extract and load. The direct INT-33 has none.
    assert.equal(total, 4);
    const load = byLeg(items, w.labRoute.load)!;
    assert.deepEqual([load.kind, load.side, load.interface?.id], ['private_leg', 'target', w.labRoute.id]);
    assert.deepEqual(load.private_cells.map((c) => [c.scope, c.environment, c.source_deployment?.id]),
      [['private', 'prod', w.hubProd], ['private', 'qa', w.hubProd]]);
    assert.deepEqual(counts(load), [2, 1, 2]);
    assert.deepEqual(counts(byLeg(items, w.pharmacyRoute.extract)!), [1, 1, 1]);
    // Groups are paged before they are expanded, in a stable order.
    const paged = [];
    for (let offset = 0; offset < 5; offset++) paged.push(...(await inventory(runner, w.tenantId, w.hub, { limit: 1, offset })).items);
    assert.deepEqual(paged, items);
    assert.deepEqual(await inventory(runner, w.tenantId, w.hub, { limit: 10, offset: 10 }), { items: [], total: 4 });
    await assert.rejects(inventory(runner, w.tenantId, w.hub, { limit: 0, offset: 0 }), BadRequestException);

    const source = await sheet(runner, w.tenantId, w.records);
    const qa = source.find((entry) => entry.interface_instance_id === w.labQa.id)!;
    assert.deepEqual([qa.environment, qa.deployment?.id, qa.deployment?.environment, qa.roles],
      ['qa', w.sourceProd, 'prod', ['source']]);
    assert.deepEqual(sorted(source.map((e) => e.interface_instance_id)), sorted([w.labProd.id, w.labQa.id, w.pharmacyQa.id]));
    const kept = await sheet(runner, w.tenantId, w.records, { environment: 'qa' });
    assert.deepEqual(sorted(kept.map((e) => e.interface_instance_id)), sorted([w.labQa.id, w.pharmacyQa.id]));
    const onProd = await sheet(runner, w.tenantId, w.records, { app_instance_id: w.sourceProd });
    assert.deepEqual(sorted(onProd.map((e) => e.interface_instance_id)), sorted([w.labProd.id, w.labQa.id]));

    // A historical usage whose target deployment no longer resolves keeps its entry for the known source.
    const [{ erp }] = await runner.query('SELECT source_application_id AS erp FROM interfaces WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.direct]);
    await runner.query('SAVEPOINT missing_deployment');
    try {
      await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_target');
      await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
        [w.tenantId, w.inventory, randomUUID()]);
      const entries = await sheet(runner, w.tenantId, erp);
      assert.deepEqual(entries.map((e) => [e.interface_instance_id, e.roles]), [[w.dev, ['source']]]);
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT missing_deployment');
      await runner.query('RELEASE SAVEPOINT missing_deployment');
    }
  });
}

/** § 2.1: two productions stay two entries; the common platform counts each usage once. § 2.5: each relay its legs. */
async function sitesAndRelays() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    await withMultipleProductions(runner, async () => {
      await w.addSouth();
      const lab = (await sheet(runner, w.tenantId, w.records)).filter((entry) => entry.id === w.labRoute.id);
      assert.deepEqual(lab.map((e) => [e.interface_instance_id, e.environment, e.deployment?.companies.map((c) => c.name)]),
        [[w.labNorth.id, 'prod', ['North']], [w.labSouth.id, 'prod', ['South']], [w.labQa.id, 'qa', []]]);
      const hub = await sheet(runner, w.tenantId, w.hub);
      assert.equal(hub.length, 5);
      assert.ok(hub.every((entry) => entry.roles.join() === 'middleware'));
      assert.deepEqual(hub.filter((e) => e.environment === 'prod').map((e) => e.deployment?.id), Array(4).fill(w.central));

      const { items } = await inventory(runner, w.tenantId, w.hub);
      const movements = byDefinition(items, w.extract);
      for (const id of [w.northExtract, w.southExtract]) {
        assert.deepEqual(counts(movements.configurations.find((config) => config.id === id)!), [2, 2, 2]);
      }
      assert.deepEqual(movements.private_cells.map((c) => c.interface_binding_id), [w.labQa.extract]);
      assert.deepEqual(counts(movements), [5, 2, 5]);
      const prescriptions = items.find((line) => line.configurations.some((c) => c.id === w.pharmacyLoad))!;
      assert.deepEqual(counts(prescriptions), [2, 1, 2]);
      assert.deepEqual(byLeg(items, w.labRoute.load)!.private_cells.map((c) => c.interface_instance_id),
        [w.labNorth.id, w.labSouth.id, w.labQa.id]);
      assert.equal(items.length, 3);
      // The hub no longer declared as middleware of INT-31: its usages still run through the hub, the entries stay.
      await runner.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2 AND application_id = $3',
        [w.tenantId, w.labRoute.id, w.hub]);
      assert.deepEqual((await sheet(runner, w.tenantId, w.hub)).filter((e) => e.id === w.labRoute.id)
        .map((e) => e.interface_instance_id), [w.labNorth.id, w.labSouth.id, w.labQa.id]);
    });

    for (const transfer of [false, true]) {
      const r = await seedParallelRelays(runner, transfer);
      const legs = async (hub: string) => (await inventory(runner, r.tenantId, hub)).items
        .map((line) => line.interface_leg_id).sort();
      assert.deepEqual(await legs(r.a), sorted(transfer ? [r.movements.extract] : [r.movements.extract, r.movements.load]));
      assert.deepEqual(await legs(r.b), sorted([r.invoices.extract, r.invoices.load, ...(transfer ? [r.movements.load] : [])]));
      assert.deepEqual(await legs(r.c), sorted([r.images.extract, r.images.load]));
    }
  });
}

/** A definition without flow, one without configuration, a configuration without usage, an interface without usage. */
async function fourStates() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const add = rows(runner, w.tenantId);
    const definition = (name: string) => add('interface_shared_legs', { name, leg_type: 'load', business_application_id: w.pharmacy,
      middleware_application_id: w.hub, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'csv' });
    const idle = await definition('Idle'), waiting = await definition('Waiting');
    const spare = await add('interface_shared_configs', { shared_leg_id: w.extract, source_instance_id: w.sourceQa,
      target_instance_id: w.hubProd, status: 'active' });
    const pending = await add('interfaces', { interface_reference: 'INT-34', name: 'Pending', source_application_id: w.records,
      target_application_id: w.pharmacy, integration_route_type: 'via_middleware', business_purpose: 'Pending',
      data_category: 'operational', lifecycle: 'active' });
    await add('interface_middleware_applications', { interface_id: pending, application_id: w.hub });
    for (const [leg_type, from_role, to_role, order_index, shared_leg_id] of [
      ['extract', 'source', 'middleware', 0, w.extract], ['load', 'middleware', 'target', 1, waiting]] as const) {
      await add('interface_legs', { interface_id: pending, leg_type, from_role, to_role, order_index, shared_leg_id });
    }
    const { items } = await inventory(runner, w.tenantId, w.hub);
    const state = (line: MiddlewareLegLine) => [line.flow_count, line.configurations.length,
      line.configurations.filter((c) => !c.usages.length).length, line.unbound_interfaces.map((i) => i.interface_reference)];
    assert.deepEqual(state(byDefinition(items, idle)), [0, 0, 0, []], 'without flow');
    assert.deepEqual(state(byDefinition(items, waiting)), [1, 0, 0, ['INT-34']], 'without configuration');
    const movements = byDefinition(items, w.extract);
    assert.deepEqual(state(movements), [2, 2, 1, ['INT-34']], 'an unused configuration beside an interface without usage');
    const unused = movements.configurations.find((config) => config.id === spare)!;
    assert.deepEqual([unused.source_deployment?.environment, unused.target_deployment?.id, unused.usages, counts(unused)],
      ['qa', w.hubProd, [], [0, 0, 0]], 'known ends, no attachment');
    assert.deepEqual(counts(movements), [2, 1, 2]);
  });
}

/** A private leg without usage belongs to its only declared middleware; with two, it stays to be specified. */
async function privateLegWithoutUsage() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const add = rows(runner, w.tenantId);
    const draft = await add('interfaces', { interface_reference: 'INT-35', name: 'Draft', source_application_id: w.records,
      target_application_id: w.lab, integration_route_type: 'via_middleware', business_purpose: 'Draft',
      data_category: 'operational', lifecycle: 'active' });
    await add('interface_middleware_applications', { interface_id: draft, application_id: w.hub });
    const leg = await add('interface_legs', { interface_id: draft, leg_type: 'extract', from_role: 'source',
      to_role: 'middleware', order_index: 0, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' });
    const line = byLeg((await inventory(runner, w.tenantId, w.hub)).items, leg)!;
    assert.deepEqual([line.kind, line.flow_count, line.private_cells, counts(line)], ['private_leg', 1, [], [0, 0, 0]]);
    const second = await add('applications', { name: 'Second hub' });
    await add('interface_middleware_applications', { interface_id: draft, application_id: second });
    for (const hub of [w.hub, second]) assert.equal(byLeg((await inventory(runner, w.tenantId, hub)).items, leg), undefined);
  });
}

/** An unbound interface stays for its business ends; distinct interfaces match the historical tab. */
async function historicalParity() {
  await inRolledBackTransaction(async (runner) => {
    const list = new InterfacesListService(null as any, null as any, null as any, null as any, null as any, null as any);
    const same = async (tenantId: string, apps: string[]) => {
      for (const app of apps) {
        const historic = (await list.listByApplication(app, tenantId, { manager: runner.manager })).items;
        const entries = await sheet(runner, tenantId, app);
        assert.deepEqual(sorted([...new Set(entries.map((e) => e.id))]), sorted([...new Set(historic.map((e) => e.id))]), app);
      }
    };
    const w = await seedTwoSites(runner);
    const unbound = await rows(runner, w.tenantId)('interfaces', { interface_reference: 'INT-14', name: 'Unbound',
      source_application_id: w.records, target_application_id: w.lab, integration_route_type: 'via_middleware',
      business_purpose: 'Unbound', data_category: 'operational', lifecycle: 'active' });
    await rows(runner, w.tenantId)('interface_middleware_applications', { interface_id: unbound, application_id: w.hub });
    await withMultipleProductions(runner, async () => {
      await w.addSouth();
      await same(w.tenantId, [w.records, w.lab, w.pharmacy, w.hub]);
      const entry = (await sheet(runner, w.tenantId, w.records)).filter((e) => e.id === unbound);
      assert.deepEqual(entry.map((e) => [e.interface_instance_id, e.environment, e.deployment, e.roles]), [[null, null, null, []]]);
      assert.equal((await sheet(runner, w.tenantId, w.records, { environment: 'prod' })).some((e) => e.id === unbound), false);
    });
    const r = await seedParallelRelays(runner);
    await same(r.tenantId, [r.tool, r.a, r.b]);
    assert.ok((await sheet(runner, r.tenantId, r.a)).every((e) => e.integration_tools.map((t) => t.id).join() === r.tool));
  });
}

async function access() {
  await inRolledBackTransaction(async (runner) => {
    const foreign = await seedMixedEnvironments(runner);
    const w = await seedMixedEnvironments(runner);
    const { manager } = runner;
    const contributor = await seedPerson(runner, w.tenantId, { first: 'Evan', last: 'Lee' },
      { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
    const restricted = { ...readerOf(w.tenantId), userId: contributor.id };
    for (const reader of [restricted, readerOf(foreign.tenantId)]) {
      await assert.rejects(readApplicationInterfaces(manager, w.tenantId, reader, w.records), ForbiddenException);
      await assert.rejects(readMiddlewareLegInventory(manager, w.tenantId, reader, w.hub, PAGE), ForbiddenException);
    }
    for (const id of [foreign.records, 'not-an-id']) {
      await assert.rejects(readApplicationInterfaces(manager, w.tenantId, readerOf(w.tenantId), id), NotFoundException);
      await assert.rejects(readMiddlewareLegInventory(manager, w.tenantId, readerOf(w.tenantId), id, PAGE), NotFoundException);
    }
    const seen = JSON.stringify([await sheet(runner, w.tenantId, w.records), await sheet(runner, w.tenantId, w.hub),
      await inventory(runner, w.tenantId, w.hub)]);
    for (const id of [foreign.records, foreign.hub, foreign.sourceProd, foreign.hubProd, foreign.extract, foreign.common,
      foreign.labRoute.id, foreign.labQa.id, foreign.pharmacyQa.id]) assert.ok(!seen.includes(id), id);
    assert.ok(seen.includes(w.common));
  });
}

/** The same number of queries for 1 and 200 usages of a shared extraction. */
async function plan() {
  await inRolledBackTransaction(async (runner) => {
    const measured: number[][] = [];
    for (const n of [1, 200]) {
      const tenantId = await seedTenant(runner, `app-plan-${n}`);
      const add = rows(runner, tenantId);
      const [source, hub, target] = [await add('applications', { name: 'Plan source' }),
        await add('applications', { name: 'Plan hub' }), await add('applications', { name: 'Plan target' })];
      const origin = await add('app_instances', { application_id: source, environment: 'prod' });
      const relay = await add('app_instances', { application_id: hub, environment: 'prod' });
      const destination = await add('app_instances', { application_id: target, environment: 'prod' });
      const extract = await add('interface_shared_legs', { name: 'Plan', leg_type: 'extract', business_application_id: source,
        middleware_application_id: hub, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'csv' });
      const config = await add('interface_shared_configs', { shared_leg_id: extract, source_instance_id: origin,
        target_instance_id: relay, status: 'active' });
      await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
          data_category, integration_route_type, lifecycle)
        SELECT $1, 'Plan ' || n, 'Plan', $2, $3, 'operational', 'via_middleware', 'active' FROM generate_series(1, $4::int) n`,
      [tenantId, source, target, n]);
      await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
        SELECT $1, id, $2 FROM interfaces WHERE tenant_id = $1`, [tenantId, hub]);
      await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index,
          shared_leg_id, trigger_type, integration_pattern, data_format)
        SELECT $1, id, 'extract', 'source', 'middleware', 0, $2::uuid, NULL, NULL, NULL FROM interfaces WHERE tenant_id = $1
        UNION ALL SELECT $1, id, 'load', 'middleware', 'target', 1, NULL::uuid, 'schedule', 'batch', 'json' FROM interfaces WHERE tenant_id = $1`,
      [tenantId, extract]);
      await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, id, 'prod', 'active' FROM interfaces WHERE tenant_id = $1`, [tenantId]);
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
          source_instance_id, target_instance_id, shared_config_id, shared_leg_id, status)
        SELECT $1, p.interface_id, p.id, l.id, 'prod',
               CASE l.leg_type WHEN 'extract' THEN $2::uuid ELSE $3::uuid END, CASE l.leg_type WHEN 'extract' THEN $3::uuid ELSE $4::uuid END,
               CASE l.leg_type WHEN 'extract' THEN $5::uuid END, l.shared_leg_id, CASE l.leg_type WHEN 'load' THEN 'active' END
          FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
         WHERE p.tenant_id = $1`, [tenantId, origin, relay, destination, config]);
      let queries = 0;
      const mg = Object.create(runner.manager) as EntityManager;
      mg.query = ((sql: string, parameters?: unknown[]) => {
        queries += 1;
        return runner.manager.query(sql, parameters);
      }) as EntityManager['query'];
      const step = async (read: () => Promise<number>, expected: number) => {
        queries = 0;
        assert.equal(await read(), expected);
        return queries;
      };
      measured.push([
        await step(async () => (await sheet(runner, tenantId, source, undefined, mg)).length, n),
        await step(async () => (await sheet(runner, tenantId, hub, { environment: 'prod' }, mg)).length, n),
        await step(async () => (await inventory(runner, tenantId, hub, PAGE, mg)).items[0].usage_count, n),
      ]);
    }
    assert.deepEqual(measured[0], measured[1]);
  });
}

/** The service: the controller's answer without option, `readApplicationInterfaces` with the reader. */
async function service() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    await setCurrentTenant(runner, w.tenantId);
    const { manager } = runner;
    const list = new InterfacesListService(null as any, null as any, null as any, null as any, null as any, null as any);
    const interfaces = new InterfacesService(list, undefined!, undefined!, undefined!);
    const controller = new InterfacesController(interfaces, undefined!, undefined!, undefined!, runner.connection);
    const usageReader = readerOf(w.tenantId);
    const ctx = { ...usageReader, manager, userRoles: [] } as any;
    for (const app of [w.records, w.hub]) {
      const legacy = await controller.listByApplication(app, ctx);
      assert.deepEqual(await interfaces.listByApplication(app, w.tenantId, { manager }), legacy);
      assert.ok(legacy.items.length > 0 && legacy.items.every((item) => !('interface_instance_id' in item)), app);
      assert.deepEqual(await interfaces.listByApplication(app, w.tenantId, { manager, usageReader }),
        await readApplicationInterfaces(manager, w.tenantId, usageReader, app));
      const qa = parseInterfaceInstanceSelection({ environment: 'qa' });
      assert.deepEqual(await interfaces.listByApplication(app, w.tenantId, { manager, usageReader, interfaceInstanceSelection: qa }),
        await readApplicationInterfaces(manager, w.tenantId, usageReader, app, qa));
    }
    await assert.rejects(interfaces.listByApplication(w.records, w.tenantId,
      { manager, interfaceInstanceSelection: parseInterfaceInstanceSelection({}) }), /needs its usage reader/);
    const contributor = await seedPerson(runner, w.tenantId, { first: 'Evan', last: 'Lee' },
      { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
    await assert.rejects(controller.listByApplication(w.records, { ...ctx, userId: contributor.id }), ForbiddenException);
    await assert.rejects(interfaces.listByApplication(w.records, w.tenantId,
      { manager, usageReader: { ...usageReader, userId: contributor.id } }), ForbiddenException);
  });
}

void runSpecs('interface-application-read', [
  ['§ 2.4 shared extraction under Prod to Prod, Prod deployment on QA', sharedExtraction],
  ['§ 2.1 two productions, § 2.5 each relay its legs', sitesAndRelays],
  ['four distinct states of a definition', fourStates],
  ['private leg without usage, one then two declared relays', privateLegWithoutUsage],
  ['unbound interface and historical parity', historicalParity],
  ['restricted contributor, foreign application, two tenants', access],
  ['constant queries for 1 and 200 usages', plan],
  ['the service: historical without option, target with its reader', service],
]);
