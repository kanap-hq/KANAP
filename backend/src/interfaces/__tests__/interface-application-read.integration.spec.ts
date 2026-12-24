// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readApplicationInterfaces } from '../interface-application-read';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelectionInput } from '../interface-instance-selection';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfacesService } from '../services/interfaces.service';
import { InterfacesController } from '../interfaces.controller';
import { applicationAsBefore } from './application-read-before';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { seedMixedEnvironments, seedParallelRelays, seedTwoSites } from './interface-usage-reference';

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

function rows(runner: QueryRunner, tenantId: string) {
  return async (table: string, values: Record<string, unknown>) => {
    const id = randomUUID();
    await runner.manager.insert(table, { tenant_id: tenantId, id, ...values });
    return id;
  };
}

/** § 2.4: the same extraction serves Prod and QA; the source application shows its Prod deployment on QA. */
async function crossedEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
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

/** § 2.1: two productions stay two entries; each on its own deployments. */
async function sites() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    {
      await w.addSouth();
      const lab = (await sheet(runner, w.tenantId, w.records)).filter((entry) => entry.id === w.labRoute.id);
      assert.deepEqual(lab.map((e) => [e.interface_instance_id, e.environment, e.deployment?.companies.map((c) => c.name)]),
        [[w.labNorth.id, 'prod', ['North']], [w.labSouth.id, 'prod', ['South']], [w.labQa.id, 'qa', []]]);
      const hub = await sheet(runner, w.tenantId, w.hub);
      assert.equal(hub.length, 5);
      assert.ok(hub.every((entry) => entry.roles.join() === 'middleware'));
      assert.deepEqual(hub.filter((e) => e.environment === 'prod').map((e) => e.deployment?.id), Array(4).fill(w.central));

      // The hub no longer declared as middleware of INT-31: its usages still run through the hub, the entries stay.
      await runner.query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2 AND application_id = $3',
        [w.tenantId, w.labRoute.id, w.hub]);
      assert.deepEqual((await sheet(runner, w.tenantId, w.hub)).filter((e) => e.id === w.labRoute.id)
        .map((e) => e.interface_instance_id), [w.labNorth.id, w.labSouth.id, w.labQa.id]);
    }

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
    {
      await w.addSouth();
      await same(w.tenantId, [w.records, w.lab, w.pharmacy, w.hub]);
      const entry = (await sheet(runner, w.tenantId, w.records)).filter((e) => e.id === unbound);
      assert.deepEqual(entry.map((e) => [e.interface_instance_id, e.environment, e.deployment, e.roles]), [[null, null, null, []]]);
      assert.equal((await sheet(runner, w.tenantId, w.records, { environment: 'prod' })).some((e) => e.id === unbound), false);
    }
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
    }
    for (const id of [foreign.records, 'not-an-id']) {
      await assert.rejects(readApplicationInterfaces(manager, w.tenantId, readerOf(w.tenantId), id), NotFoundException);
    }
    const seen = JSON.stringify([await sheet(runner, w.tenantId, w.records), await sheet(runner, w.tenantId, w.hub)]);
    for (const id of [foreign.records, foreign.hub, foreign.sourceProd, foreign.hubProd,
      foreign.labRoute.id, foreign.labQa.id, foreign.pharmacyQa.id]) assert.ok(!seen.includes(id), id);
    assert.ok(seen.includes(w.sourceProd));
  });
}

/** The same number of queries for 1 and 200 interfaces. */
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
      await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
          data_category, integration_route_type, lifecycle)
        SELECT $1, 'Plan ' || n, 'Plan', $2, $3, 'operational', 'via_middleware', 'active' FROM generate_series(1, $4::int) n`,
      [tenantId, source, target, n]);
      await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
        SELECT $1, id, $2 FROM interfaces WHERE tenant_id = $1`, [tenantId, hub]);
      await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index,
          trigger_type, integration_pattern, data_format)
        SELECT $1, id, 'extract', 'source', 'middleware', 0, 'schedule', 'batch', 'csv' FROM interfaces WHERE tenant_id = $1
        UNION ALL SELECT $1, id, 'load', 'middleware', 'target', 1, 'schedule', 'batch', 'json' FROM interfaces WHERE tenant_id = $1`,
      [tenantId]);
      await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, id, 'prod', 'active' FROM interfaces WHERE tenant_id = $1`, [tenantId]);
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
          source_instance_id, target_instance_id, status)
        SELECT $1, p.interface_id, p.id, l.id, 'prod',
               CASE l.leg_type WHEN 'extract' THEN $2::uuid ELSE $3::uuid END, CASE l.leg_type WHEN 'extract' THEN $3::uuid ELSE $4::uuid END, 'active'
          FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
         WHERE p.tenant_id = $1`, [tenantId, origin, relay, destination]);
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
  ['§ 2.4 Prod deployment on QA', crossedEnvironments],
  ['§ 2.1 two productions', sites],
  ['unbound interface and historical parity', historicalParity],
  ['restricted contributor, foreign application, two tenants', access],
  ['constant queries for 1 and 200 interfaces', plan],
  ['the service: historical without option, target with its reader', service],
]);
