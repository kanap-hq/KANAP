// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ForbiddenException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { Application } from '../../applications/application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelectionInput } from '../interface-instance-selection';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesListService, type InterfaceListOptions } from '../services/interfaces-list.service';
import { InterfacesService } from '../services/interfaces.service';
import { services } from './interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { seedMixedEnvironments, seedParallelRelays, seedTwoSites } from './interface-usage-reference';

const TARGET_FIELDS = ['environment_count', 'interface_instance_count', 'usage_count', 'shared_leg_count'];
const set = (...values: Array<string | null>) => ({ filterType: 'set', values });

function lists(runner: QueryRunner, tenantId: string) {
  const { manager } = runner;
  const service = new InterfacesListService(manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMiddlewareApplication), manager.getRepository(Application),
    manager.getRepository(InterfaceBinding), {} as any);
  const usageReader = { tenantId, userId: randomUUID(), permissions: { applications: 'reader' } };
  const target = (input: InterfaceInstanceSelectionInput = {}): InterfaceListOptions =>
    ({ manager, usageReader, interfaceInstanceSelection: parseInterfaceInstanceSelection(input) });
  /** list and listIds give the same interfaces in the same order, and the same total. */
  const listed = async (query: Record<string, unknown>, opts: InterfaceListOptions) => {
    const result = await service.list(query, opts);
    const ids = await service.listIds(query, opts);
    assert.deepEqual(ids.ids, result.items.map((item: any) => item.id), JSON.stringify(query));
    assert.equal(ids.total, result.total);
    return result;
  };
  /** Per interface name: attachments, instances and usages kept. */
  const counts = async (input: InterfaceInstanceSelectionInput, query: Record<string, unknown> = {}) =>
    Object.fromEntries((await listed({ sort: 'name:ASC', limit: 100, ...query }, target(input))).items
      .map((item: any) => [item.name, [item.environment_count, item.interface_instance_count, item.usage_count]]));
  return { service, usageReader, target, listed, counts };
}

async function emptyInterface(runner: QueryRunner, tenantId: string, name: string, source: string, target: string,
  route: 'direct' | 'via_middleware' = 'direct'): Promise<string> {
  const [row] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id,
      target_application_id, data_category, integration_route_type, lifecycle)
    VALUES ($1, $2, $2, $3, $4, 'operational', $5, 'active') RETURNING id`, [tenantId, name, source, target, route]);
  return row.id;
}

/** § 2.4: the six selections, the homogeneous witness, an interface without instance, sorting on a counter. */
async function mixedEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const l = lists(runner, w.tenantId);
    const empty = await emptyInterface(runner, w.tenantId, 'Unused', w.records, w.lab);
    const lab = 'Lab movements', pharmacy = 'Pharmacy movements', inventory = 'Inventory';

    assert.deepEqual(await l.counts({}), { [lab]: [2, 2, 4], [pharmacy]: [1, 1, 2], [inventory]: [1, 1, 1], Unused: [0, 0, 0] });
    assert.deepEqual(await l.counts({ environment: 'all' }), await l.counts({}));
    assert.deepEqual(await l.counts({ environment: 'prod' }), { [lab]: [1, 1, 2] });
    const qa = { [lab]: [1, 1, 2], [pharmacy]: [1, 1, 2] };
    assert.deepEqual(await l.counts({ environment: 'qa' }), qa);
    assert.deepEqual(await l.counts({ environment: 'qa', used_environment: 'prod' }), qa);
    assert.deepEqual(await l.counts({ used_environment: 'prod' }), { [lab]: [2, 2, 4], [pharmacy]: [1, 1, 2], [inventory]: [1, 1, 1] });
    assert.deepEqual(await l.counts({ app_instance_id: w.hubProd }), { [lab]: [2, 2, 4], [pharmacy]: [1, 1, 2] });
    assert.deepEqual(await l.counts({ outside_interface_instance_environment: true }),
      { [lab]: [1, 1, 2], [pharmacy]: [1, 1, 2], [inventory]: [1, 1, 1] });

    // The attachments of the instances kept, as the row's environments: all of them without a selection, the QA
    // instance alone when only it uses another environment; as many as `environment_count`, none for an empty interface.
    const attachments = async (input: InterfaceInstanceSelectionInput) => {
      const { items } = await l.listed({ sort: 'name:ASC', limit: 100 }, l.target(input));
      for (const item of items as any[]) assert.equal(item.interface_instance_environments.length, item.environment_count, item.name);
      return Object.fromEntries(items.map((item: any) => [item.name, item.interface_instance_environments]));
    };
    const all = await attachments({});
    assert.deepEqual([all[lab], all[pharmacy], all.Unused], [['prod', 'qa'], ['qa'], []]);
    const outside = await attachments({ outside_interface_instance_environment: true });
    assert.deepEqual([outside[lab], outside[pharmacy]], [['qa'], ['qa']]);
    assert.deepEqual(await attachments({ environment: 'prod' }), { [lab]: ['prod'] });

    // The homogeneous QA witness counts under QA, never under QA using production.
    const [direct] = await runner.query(`SELECT i.source_application_id AS erp, i.target_application_id AS warehouse, l.id AS leg
      FROM interfaces i JOIN interface_legs l ON l.tenant_id = i.tenant_id AND l.interface_id = i.id
      WHERE i.tenant_id = $1 AND i.id = $2`, [w.tenantId, w.direct]);
    const [erpQa, warehouseQa] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment)
      VALUES ($1, $2, 'qa'), ($1, $3, 'qa') RETURNING id`, [w.tenantId, direct.erp, direct.warehouse]);
    const [witness] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      VALUES ($1, $2, 'qa', 'active') RETURNING id`, [w.tenantId, w.direct]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
        environment, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'qa', $5, $6, 'active')`,
    [w.tenantId, w.direct, witness.id, direct.leg, erpQa.id, warehouseQa.id]);
    assert.deepEqual(await l.counts({ environment: 'qa' }), { ...qa, [inventory]: [1, 1, 1] });
    assert.deepEqual(await l.counts({ environment: 'qa', used_environment: 'prod' }), qa);
    assert.deepEqual(await l.counts({ environment: 'all', used_environment: 'prod', exclude_environment: 'prod' }),
      { ...qa, [inventory]: [1, 1, 1] }, 'the dev path only');
    assert.deepEqual(await l.counts({}, { q: 'unus' }), { Unused: [0, 0, 0] }, 'an interface without usage is searchable');
    assert.deepEqual(await l.counts({ environment: 'qa' }, { q: 'unus' }), {});
    assert.deepEqual(await l.counts({ environment: 'qa' }, { filters: JSON.stringify({ name: { filterType: 'text', type: 'contains', filter: 'lab' } }) }),
      { [lab]: [1, 1, 2] }, 'business filters still apply');

    // Sorting on a counter, ties by id: list, its pages and listIds agree, with and without an instance filter.
    for (const [input, sort, expected] of [
      // Pharmacy and the witnessed direct route both count two usages: the id breaks the tie, as the product does.
      [{}, 'usage_count:DESC', [w.labRoute.id, ...[w.pharmacyRoute.id, w.direct].sort(), empty]],
      [{ environment: 'qa' }, 'usage_count:ASC', null],
      [{}, 'environment_count:DESC', null],
      // listIds joins the counters only for such a sort: the shared legs' one too.
      [{}, 'shared_leg_count:DESC', null],
      [{ environment: 'qa' }, 'shared_leg_count:ASC', null],
    ] as Array<[InterfaceInstanceSelectionInput, string, string[] | null]>) {
      const { items, total } = await l.listed({ sort, limit: 100 }, l.target(input));
      const ids = items.map((item: any) => item.id);
      if (expected) assert.deepEqual(ids, expected, sort);
      const field = sort.split(':')[0];
      const values = items.map((item: any) => item[field]);
      assert.deepEqual(values, [...values].sort((a, b) => (sort.endsWith('ASC') ? a - b : b - a)), sort);
      const paged: string[] = [];
      for (let page = 1; paged.length < total; page += 1) {
        paged.push(...(await l.service.list({ sort, limit: 1, page }, l.target(input))).items.map((item: any) => item.id));
      }
      assert.deepEqual(paged, ids, `pages for ${sort}`);
    }

  });
}

/** § 2.1: distinct counts, half-interfaces, companies through the query builder, effective model and format. */
async function twoSites() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    {
      await w.addSouth();
      const l = lists(runner, w.tenantId);
      const { items } = await l.listed({ sort: 'interface_reference:ASC' }, l.target());
      assert.deepEqual(items.map((item: any) => [item.interface_reference, ...TARGET_FIELDS.map((field) => item[field])]),
        [['INT-12', 2, 3, 6, 1], ['INT-13', 1, 2, 4, 2]]);
      assert.deepEqual([items.length, items.reduce((n: number, item: any) => n + item.interface_instance_count, 0),
        items.reduce((n: number, item: any) => n + item.usage_count, 0)], [2, 5, 10]);
      // QA cells are private: the half-interface still counts.
      const [qa] = (await l.service.list({}, l.target({ environment: 'qa' }))).items;
      assert.deepEqual([qa.id, qa.interface_instance_count, qa.usage_count, qa.shared_leg_count], [w.labRoute.id, 1, 2, 1]);
      assert.deepEqual(await l.counts({ companies: [w.north] }),
        { 'Lab movements': [2, 2, 4], 'Pharmacy movements': [1, 1, 2] }, 'the QA path serves every company');
      assert.deepEqual(await l.counts({ companies: [w.north], environment: 'prod' }),
        { 'Lab movements': [1, 1, 2], 'Pharmacy movements': [1, 1, 2] });
      assert.deepEqual(await l.counts({ app_instance_id: w.central, app_instance_role: 'source' }), {}, 'the hub is a middleware end');

      // The half-interfaces Kad and MCP keep a list to: one, or none, with the instance selection and the search.
      const [{ id: load }] = await runner.query(`SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Prescriptions'`, [w.tenantId]);
      const using = async (sharedLeg: string[] | 'none', input: InterfaceInstanceSelectionInput = {}, query: Record<string, unknown> = {}) =>
        (await l.listed({ sort: 'interface_reference:ASC', ...query }, { ...l.target(input), sharedLeg })).items.map((item: any) => item.interface_reference);
      assert.deepEqual([await using([w.extract]), await using([load]), await using('none')], [['INT-12', 'INT-13'], ['INT-13'], []]);
      assert.deepEqual([await using([w.extract], { environment: 'qa' }), await using([load], { environment: 'qa' })], [['INT-12'], []]);
      assert.deepEqual([await using([w.extract], {}, { q: 'pharm' }), await using([randomUUID()])], [['INT-13'], []]);
      assert.deepEqual(await l.counts({ app_instance_id: w.central, app_instance_role: 'middleware' }),
        { 'Lab movements': [1, 2, 4], 'Pharmacy movements': [1, 2, 4] });

      // Model and format read the definition of a shared leg, distinct, in order of first use.
      const historical = (await l.service.list({ sort: 'interface_reference:ASC' }, { manager: runner.manager })).items;
      assert.deepEqual(historical.map((item: any) => [item.data_format, item.integration_pattern]),
        [[['csv', 'json'], ['batch']], [['csv', 'json'], ['batch']]]);
      await runner.query(`UPDATE interface_legs SET integration_pattern = 'rest_api_sync' WHERE tenant_id = $1 AND id = $2`,
        [w.tenantId, w.labRoute.transform]);
      const flows = (filters: Record<string, unknown>) => l.listed({ sort: 'interface_reference:ASC', filters: JSON.stringify(filters) },
        { manager: runner.manager }).then(({ items: rows }) => rows.map((item: any) => item.interface_reference));
      assert.deepEqual(await flows({ integration_pattern: set('rest_api_sync'), data_format: set('csv') }), ['INT-12'],
        'model and format on two different legs');
      assert.deepEqual(await flows({ data_format: set('csv') }), ['INT-12', 'INT-13']);
      assert.deepEqual(await flows({ integration_pattern: set(null) }), []);

      // An interface without half-interface, and without instance.
      const alone = await emptyInterface(runner, w.tenantId, 'Alone', w.records, w.lab);
      const none = async (input: InterfaceInstanceSelectionInput = {}) => (await l.listed({}, { ...l.target(input), sharedLeg: 'none' })).items.map((item: any) => item.id);
      assert.deepEqual([await none(), await none({ environment: 'qa' })], [[alone], []]);
    }
  });
}

/** § 2.5: three independent paths; the Middleware filter on B finds invoicing only, a declared EAI without usage too. */
async function parallelRelays() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedParallelRelays(runner);
    const l = lists(runner, w.tenantId);
    const [{ ref }] = await runner.query('SELECT sequential_id AS ref FROM applications WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.b]);
    const byB = (filters: Record<string, unknown> = {}) => ({ filters: JSON.stringify({ middleware: set(ref), ...filters }) });
    assert.deepEqual(await l.counts({}), { Movements: [1, 1, 2], Invoices: [1, 1, 2], Images: [1, 1, 2] });
    assert.deepEqual(await l.counts({}, byB()), { Invoices: [1, 1, 2] });
    const [{ refC }] = await runner.query('SELECT sequential_id AS "refC" FROM applications WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.c]);
    const middleware = (...values: Array<string | null>) => ({ filters: JSON.stringify({ middleware: set(...values) }) });
    assert.deepEqual(await l.counts({}, middleware(ref, refC)), { Invoices: [1, 1, 2], Images: [1, 1, 2] }, 'B or C');
    await emptyInterface(runner, w.tenantId, 'Plain', w.a, w.c);
    assert.deepEqual(await l.counts({}, middleware(null)), { Plain: [0, 0, 0] }, 'no middleware');
    const declared = await emptyInterface(runner, w.tenantId, 'Declared', w.tool, w.c, 'via_middleware');
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)',
      [w.tenantId, declared, w.b]);
    assert.deepEqual(await l.counts({}, byB()), { Invoices: [1, 1, 2], Declared: [0, 0, 0] });
    assert.deepEqual(await l.counts({ environment: 'prod' }, byB()), { Invoices: [1, 1, 2] });
    assert.deepEqual(await l.counts({}, byB({ integration_route_type: set('direct') })), {});
    const [invoices] = (await l.service.list(byB(), { manager: runner.manager })).items;
    assert.deepEqual(invoices.middleware, [{ name: 'Hub B', reference: ref }]);
  });
}

/** Without the option, list and listIds answer as the controller does, without any target field. */
async function historicalContract() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    {
      await w.addSouth();
      const l = lists(runner, w.tenantId);
      const opts = { manager: runner.manager };
      const controller = new InterfacesController(new InterfacesService(l.service, undefined!, undefined!, undefined!),
        undefined!, undefined!, undefined!, runner.connection);
      const ctx = { ...l.usageReader, manager: runner.manager, userRoles: [] } as any;
      const query = { sort: 'interface_reference:ASC', limit: 1000 };
      const slipped = { ...query, environment: 'qa', used_environment: 'prod', companies: w.north, usageReader: ctx,
        usage_reader: 'true', interfaceInstanceSelection: parseInterfaceInstanceSelection({ environment: 'qa' }) };
      const legacy = await controller.list(query, ctx);
      assert.deepEqual(legacy, await l.service.list(query, opts));
      assert.deepEqual(await controller.list(slipped as any, ctx), legacy);
      assert.deepEqual(await l.service.list(slipped, opts), legacy);
      const ids = await controller.listIds(query, ctx);
      assert.deepEqual(ids, await l.service.listIds(query, opts));
      assert.deepEqual(await l.service.listIds(slipped, opts), ids);
      assert.deepEqual(ids.ids, legacy.items.map((item: any) => item.id));
      assert.deepEqual([legacy.total, legacy.page, legacy.limit], [2, 1, 1000]);
      const columns = runner.connection.getMetadata(InterfaceEntity).columns.map((column) => column.propertyName);
      const keys = [...new Set([...columns, 'binding_deployments', 'binding_environments', 'bindings_count',
        'business_process_name', 'companies', 'companies_out_of_rule', 'data_format', 'environment_coverage',
        'integration_pattern', 'middleware', 'restricted_companies', 'source_application_name', 'target_application_name', 'whole_group'])].sort();
      for (const item of legacy.items) {
        assert.deepEqual(Object.keys(item).sort(), keys);
        assert.ok(TARGET_FIELDS.every((field) => !(field in item)), 'no target field leaks');
      }
      assert.deepEqual(legacy.items.map((item: any) => [item.bindings_count, item.environment_coverage, item.binding_environments.sort()]),
        [[6, 2, ['prod', 'qa']], [4, 1, ['prod']]]);
      // A counter is no sort key of the historical projection: the default order stays.
      assert.deepEqual(await l.service.listIds({ sort: 'usage_count:ASC' }, opts), await l.service.listIds({ sort: 'interface_reference:ASC' }, opts));
      await assert.rejects(l.service.list(query, { manager: runner.manager, interfaceInstanceSelection: parseInterfaceInstanceSelection({}) }),
        /needs its usage reader/);
    }
  });
}

/** A restricted contributor, another tenant or a reader without Applications reads no target projection. */
async function access() {
  await inRolledBackTransaction(async (runner) => {
    const foreign = await seedMixedEnvironments(runner);
    const w = await seedTwoSites(runner);
    await setCurrentTenant(runner, w.tenantId);
    const l = lists(runner, w.tenantId);
    const contributor = await seedPerson(runner, w.tenantId, { first: 'Evan', last: 'Lee' },
      { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
    const restricted = { ...l.usageReader, userId: contributor.id };
    for (const usageReader of [restricted, { ...l.usageReader, isAdmin: true, tenantId: foreign.tenantId },
      { ...l.usageReader, permissions: { infrastructure: 'admin' } }] as any[]) {
      const opts = { manager: runner.manager, usageReader, interfaceInstanceSelection: parseInterfaceInstanceSelection({}) };
      await assert.rejects(l.service.list({}, opts), ForbiddenException);
      await assert.rejects(l.service.listIds({}, opts), ForbiddenException);
    }
    const listed = (await l.service.list({}, l.target())).items.map((item: any) => item.id).sort();
    assert.deepEqual(listed, [w.labRoute.id, w.pharmacyRoute.id].sort(), 'the session tenant only');
  });
}

/** The target list at 1, 15, 200 and 4,000 interfaces: a constant number of queries. */
async function measure() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'measure');
    const [source, target] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Source'), ($1, 'Target')
      RETURNING id`, [tenantId]);
    const [from, to] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment)
      VALUES ($1, $2, 'prod'), ($1, $3, 'prod') RETURNING id`, [tenantId, source.id, target.id]);
    const grow = async (size: number) => {
      await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
          data_category, integration_route_type, lifecycle)
        SELECT $1, 'Flow ' || g, 'Flow', $2, $3, 'operational', 'direct', 'active'
          FROM generate_series((SELECT count(*) FROM interfaces WHERE tenant_id = $1) + 1, $4) g`,
      [tenantId, source.id, target.id, size]);
      await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
          integration_pattern, data_format, order_index)
        SELECT $1, i.id, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0 FROM interfaces i
         WHERE i.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = i.id)`,
      [tenantId]);
      await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, i.id, 'prod', 'active' FROM interfaces i
         WHERE i.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = i.id)`,
      [tenantId]);
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
          environment, source_instance_id, target_instance_id, status)
        SELECT $1, p.interface_id, p.id, l.id, 'prod', $2, $3, 'active' FROM interface_instances p
          JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
         WHERE p.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = p.id)`,
      [tenantId, from.id, to.id]);
      // A server's tables have statistics; rows inserted in this transaction have none until analysed (rolled back with it).
      await runner.query('ANALYZE interfaces, interface_legs, interface_instances, interface_bindings');
    };
    const l = lists(runner, tenantId);
    const original = runner.query.bind(runner);
    let queries = 0;
    runner.query = ((...args: Parameters<QueryRunner['query']>) => {
      queries += 1;
      return original(...args);
    }) as QueryRunner['query'];
    const counted: number[] = [];
    try {
      for (const size of [1, 15, 200, 4000]) {
        await grow(size);
        queries = 0;
        const started = performance.now();
        const result = await l.service.list({ sort: 'usage_count:DESC', limit: 100 }, l.target({ used_environment: 'prod' }));
        const elapsed = performance.now() - started;
        assert.equal(result.total, size);
        counted.push(queries);
        if (size === 15) {
          const numbers = (await l.listed({ sort: 'interface_reference:ASC', limit: 100 }, l.target())).items
            .map((item: any) => Number(item.interface_reference.split('-')[1]));
          assert.deepEqual(numbers, Array.from({ length: 15 }, (_, i) => i + 1), 'the reference sorts by its number');
        }
        console.log(`target list, ${size} interfaces: ${queries} queries, ${elapsed.toFixed(0)} ms`);
      }
    } finally {
      runner.query = original;
    }
    assert.ok(counted.every((n) => n === counted[0]), `constant queries: ${counted}`);
  });
}

void runSpecs('Interfaces list instances', [
  ['§ 2.4 selections, witness, interface without instance, counter sort', mixedEnvironments],
  ['§ 2.1 distinct counts, half-interfaces, companies, effective model and format', twoSites],
  ['§ 2.5 three relays and the Middleware filter', parallelRelays],
  ['historical list and ids unchanged', historicalContract],
  ['refusals', access],
  ['constant queries from 1 to 4,000 interfaces', measure],
]);
