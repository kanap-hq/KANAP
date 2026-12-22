import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { Application } from '../../applications/application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesListService } from '../services/interfaces-list.service';
import { seedApps, seedInterface, seedTenant, setCurrentTenant } from './interface-seed-helpers';

// The interfaces list compiles the grid's filter model column by column: a set filter
// keeps every selected value (it used to keep the first one), an empty set matches
// nothing, and the prev/next ids walk exactly the rows the list returns. Criticality
// sorts by the tenant catalog's rank, as connections do, with unknown values last; the
// application, process, data category and personal data columns sort too.

// Ranks that disagree with the alphabetical order of the codes.
const CATALOG = {
  businessCriticalityLevels: [
    { code: 'business_critical', label: 'Critical', description: '', rank: 4, maxMtdMinutes: 240 },
    { code: 'high', label: 'High', description: '', rank: 3, maxMtdMinutes: 1440 },
    { code: 'low', label: 'Low', description: '', rank: 1, maxMtdMinutes: null },
  ],
  cyberCriticalityLevels: [],
  dataClasses: [],
  recoveryWaves: [],
};

function service(manager: EntityManager, catalogTenants: string[]) {
  const settings = {
    getClassificationCatalog: async (tenantId: string) => {
      catalogTenants.push(tenantId);
      return CATALOG;
    },
  };
  return new InterfacesListService(
    manager.getRepository(InterfaceEntity),
    manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMiddlewareApplication),
    manager.getRepository(Application),
    manager.getRepository(InterfaceBinding),
    settings as any,
  );
}

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantA = await seedTenant(runner, 'intf-a');
    const apps = await seedApps(runner, tenantA);
    const [billing] = await runner.query(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Billing') RETURNING id`, [tenantA]);
    const [payroll] = await runner.query(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, 'Payroll') RETURNING id`, [tenantA]);
    const invoices = await seedInterface(runner, tenantA, apps, {
      name: 'Invoices', lifecycle: 'active', criticality: 'business_critical', interface_type: 'partner', data_category: 'transactional',
      contains_pii: true, business_process_id: billing.id,
    });
    const payslips = await seedInterface(runner, tenantA, apps, {
      name: 'Payslips', lifecycle: 'deprecated', criticality: 'high', interface_type: 'internal', data_category: 'master_data',
      contains_pii: true, business_process_id: payroll.id,
    });
    const rates = await seedInterface(runner, tenantA, apps, {
      name: 'Rates', lifecycle: 'proposed', criticality: 'low', data_category: 'reference_data',
    });

    // Another tenant's interface with the same values never shows.
    const tenantB = await seedTenant(runner, 'intf-b');
    const appsB = await seedApps(runner, tenantB);
    const other = await seedInterface(runner, tenantB, appsB, { name: 'Invoices B', lifecycle: 'active', criticality: 'business_critical' });

    const addMiddleware = async (tenant: string, name: string) => {
      const [app] = await runner.query(
        'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id, sequential_id AS ref', [tenant, name],
      );
      return app;
    };
    const through = async (tenant: string, id: string, ...applications: string[]) => {
      await runner.query("UPDATE interfaces SET integration_route_type = 'via_middleware' WHERE tenant_id = $1 AND id = $2", [tenant, id]);
      await runner.query(
        `INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
         SELECT $1, $2, unnest($3::uuid[])`, [tenant, id, applications],
      );
    };
    await through(tenantB, other.id, (await addMiddleware(tenantB, 'Other tenant')).id);

    await runner.query("UPDATE interface_legs SET data_format = 'private_format' WHERE tenant_id = $1 AND interface_id = $2", [tenantB, other.id]);

    await setCurrentTenant(runner, tenantA);
    const catalogTenants: string[] = [];
    const svc = service(runner.manager, catalogTenants);
    const opts = { manager: runner.manager };
    const query = (filters: Record<string, unknown>) => ({ filters: JSON.stringify(filters), sort: 'name:ASC', limit: 100 });
    const names = async (filters: Record<string, unknown>) => {
      const result = await svc.list(query(filters), opts);
      const ids = await svc.listIds(query(filters), opts);
      // list and listIds apply the same filters and order.
      assert.deepEqual(ids.ids, result.items.map((item: any) => item.id), `ids for ${JSON.stringify(filters)}`);
      assert.equal(ids.total, result.total);
      assert.equal(result.total, result.items.length);
      return result.items.map((item: any) => item.name);
    };
    const set = (...values: Array<string | null>) => ({ filterType: 'set', values });

    assert.deepEqual(await names({}), ['Invoices', 'Payslips', 'Rates']);

    assert.deepEqual(await svc.middlewareFilterValues(opts), [{ value: null, label: null }]);
    const alpha = await addMiddleware(tenantA, 'Alpha');
    const bridge = await addMiddleware(tenantA, 'Bridge');
    const homonym = await addMiddleware(tenantA, 'Bridge');
    await through(tenantA, invoices.id, bridge.id, alpha.id);
    await through(tenantA, payslips.id, bridge.id);
    await through(tenantA, rates.id, homonym.id);
    assert.deepEqual(await svc.middlewareFilterValues(opts), [
      { value: alpha.ref, label: 'Alpha' }, { value: bridge.ref, label: 'Bridge' }, { value: homonym.ref, label: 'Bridge' },
    ]);
    const throughBridge = { middleware: set(bridge.ref) };
    assert.deepEqual(await names(throughBridge), ['Invoices', 'Payslips']);
    assert.deepEqual(await names({ middleware: set(alpha.ref, bridge.ref) }), ['Invoices', 'Payslips']);
    assert.deepEqual(await names({ middleware: set(homonym.ref) }), ['Rates']);
    assert.deepEqual(await names({ middleware: set() }), []);
    assert.deepEqual(await names({ middleware: set(null) }), []);
    const first = await svc.list({ ...query(throughBridge), limit: 1 }, opts);
    assert.equal(first.total, 2);
    assert.deepEqual(first.items[0].middleware, [{ reference: alpha.ref, name: 'Alpha' }, { reference: bridge.ref, name: 'Bridge' }]);
    const next = await svc.list({ ...query(throughBridge), page: 2, limit: 1 }, opts);
    assert.deepEqual(next.items.map(row => row.name), ['Payslips']);
    await runner.query("UPDATE interfaces SET integration_route_type = 'direct' WHERE tenant_id = $1 AND id = $2", [tenantA, rates.id]);
    assert.deepEqual(await names({ middleware: set(homonym.ref) }), [], 'stale links on direct routes are ignored');
    assert.deepEqual(await names({ middleware: set(null, alpha.ref) }), ['Invoices', 'Rates']);
    assert.deepEqual(await names({ integration_route_type: set('via_middleware'), middleware: set(null, alpha.ref) }), ['Invoices']);
    assert.deepEqual(await names({ integration_route_type: set('direct', 'via_middleware') }), ['Invoices', 'Payslips', 'Rates']);
    assert.deepEqual(await names({ integration_route_type: set('direct'), ...throughBridge }), []);
    assert.deepEqual((await svc.list(query({ middleware: set(null) }), opts)).items[0].middleware, []);
    assert.deepEqual(await svc.middlewareFilterValues(opts), [
      { value: alpha.ref, label: 'Alpha' }, { value: bridge.ref, label: 'Bridge' }, { value: null, label: null },
    ]);
    // One flow uses XML twice and REST only on the last leg. Rates has no format.
    await runner.query(`UPDATE interface_legs SET integration_pattern = 'soap_webservice', data_format = 'xml'
                        WHERE tenant_id = $1 AND interface_id = $2`, [tenantA, invoices.id]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
                          integration_pattern, data_format, order_index) VALUES
                        ($1, $2, 'transform', 'middleware', 'middleware', 'event_based', '', 'xml', 1),
                        ($1, $2, 'load', 'middleware', 'target', 'event_based', 'rest_api_sync', 'csv', 2)`, [tenantA, invoices.id]);
    await runner.query("UPDATE interface_legs SET data_format = '' WHERE tenant_id = $1 AND interface_id = $2", [tenantA, rates.id]);
    assert.deepEqual(await svc.flowFilterValues('integration_pattern', opts), ['rest_api_sync', 'soap_webservice']);
    assert.deepEqual(await svc.flowFilterValues('data_format', opts), ['csv', 'json', 'xml', null]);
    const rest = { integration_pattern: set('rest_api_sync') };
    assert.deepEqual(await names({ ...rest, data_format: set('xml') }), ['Invoices']);
    assert.deepEqual(await names({ integration_pattern: set(null) }), []);
    assert.deepEqual(await names({ integration_pattern: set('soap_webservice', 'rest_api_sync') }), ['Invoices', 'Payslips', 'Rates']);
    assert.deepEqual(await names({ data_format: set('csv', 'xml', 'json'), ...throughBridge }), ['Invoices', 'Payslips']);
    assert.deepEqual(await names({ data_format: set('csv', null) }), ['Invoices', 'Rates']);
    assert.deepEqual(await names({ data_format: set() }), []);
    assert.deepEqual(await names({ data_format: set('private_format') }), []);
    assert.deepEqual(await names({ integration_pattern: set('soap_webservice'), data_format: set('json') }), []);
    const flowPage = await svc.list({ ...query({ data_format: set('xml', 'csv', 'json') }), limit: 1 }, opts);
    assert.equal(flowPage.total, 2);
    assert.deepEqual(flowPage.items[0].integration_pattern, ['soap_webservice', 'rest_api_sync']);
    assert.deepEqual(flowPage.items[0].data_format, ['xml', 'csv']);
    await assert.rejects(() => names({ data_format: { ...set('json'), mode: 'exclude' } }), /cannot exclude/);
    // A code is text: a date or number model, alone or in a combined one, is a refused query.
    for (const [field, model] of [['data_format', { filterType: 'date', type: 'equals', dateFrom: '2026-01-01' }],
      ['integration_pattern', { filterType: 'number', type: 'greaterThan', filter: 3 }],
      ['data_format', { filterType: 'text', operator: 'OR', conditions: [{ filterType: 'text', type: 'contains', filter: 'x' },
        { filterType: 'number', type: 'blank' }] }]] as const) {
      await assert.rejects(() => svc.list(query({ [field]: model }), opts),
        (err: any) => err?.getStatus?.() === 400 && err.getResponse()?.code === 'INTERFACE_QUERY_INVALID' && err.getResponse()?.params?.field === field);
    }
    await assert.rejects(() => names({ middleware: { ...set(bridge.ref), mode: 'exclude' } }), /cannot exclude/);

    // Two values return both.
    assert.deepEqual(await names({ lifecycle: set('active', 'deprecated') }), ['Invoices', 'Payslips']);
    assert.deepEqual(await names({ criticality: set('business_critical', 'low') }), ['Invoices', 'Rates']);
    assert.deepEqual(await names({ data_category: set('master_data', 'reference_data') }), ['Payslips', 'Rates']);
    assert.deepEqual(await names({ interface_type: set('partner') }), ['Invoices']);
    assert.deepEqual(await names({ interface_type: set('internal', null) }), ['Payslips', 'Rates']);
    assert.deepEqual(await names({ business_process_id: set(billing.id, payroll.id) }), ['Invoices', 'Payslips']);
    assert.deepEqual(await names({ business_process_id: set(null) }), ['Rates']);
    assert.deepEqual(await names({ contains_pii: set('false') }), ['Rates']);
    assert.deepEqual(await names({ contains_pii: set('true', 'false') }), ['Invoices', 'Payslips', 'Rates']);

    // The prev/next id list honours its limit even though the query joins other tables.
    const capped = await svc.listIds({ sort: 'name:ASC', limit: 2 }, opts);
    assert.equal(capped.total, 3);
    assert.equal(capped.ids.length, 2);

    // An empty set returns none.
    assert.deepEqual(await names({ lifecycle: set() }), []);
    assert.deepEqual(await names({ criticality: set() }), []);

    // Filters combine; text and environment filters still apply.
    assert.deepEqual(await names({ lifecycle: set('active', 'deprecated'), contains_pii: set('true'), criticality: set('high') }), ['Payslips']);
    assert.deepEqual(await names({ name: { filterType: 'text', type: 'contains', filter: 'slip' } }), ['Payslips']);
    assert.deepEqual(await names({ binding_environments: { filterType: 'text', type: 'contains', filter: 'pro' } }), ['Invoices', 'Payslips', 'Rates']);
    assert.deepEqual(await names({ binding_environments: { filterType: 'text', type: 'contains', filter: 'qa' } }), []);

    // The business process filter offers the processes in use, and blank for none.
    const values = await svc.businessProcessFilterValues(opts);
    assert.deepEqual(values, [
      { value: null, label: null },
      { value: billing.id, label: 'Billing' },
      { value: payroll.id, label: 'Payroll' },
    ]);

    // Criticality sorts by catalog rank, not by code; unknown and empty values come last
    // both ways. The list, its pages and the prev/next ids agree.
    assert.deepEqual(catalogTenants, [], 'the catalog is read only to sort by criticality');
    await seedInterface(runner, tenantA, apps, { name: 'Legacy', criticality: 'not_in_catalog' });
    await seedInterface(runner, tenantA, apps, { name: 'Unset', criticality: null });
    const sorted = async (sort: string) => {
      const result = await svc.list({ sort, limit: 100 }, opts);
      const ids = await svc.listIds({ sort }, opts);
      assert.deepEqual(ids.ids, result.items.map((item: any) => item.id), `ids for ${sort}`);
      const paged: string[] = [];
      for (let page = 1; page <= 3; page += 1) {
        paged.push(...(await svc.list({ sort, limit: 2, page }, opts)).items.map((item: any) => item.id));
      }
      assert.deepEqual(paged, ids.ids, `pages for ${sort}`);
      return result.items.map((item: any) => item.name);
    };
    assert.deepEqual((await sorted('integration_route_type:DESC')).slice(0, 2).sort(), ['Invoices', 'Payslips']);
    const ascending = await sorted('criticality:ASC');
    assert.deepEqual(ascending.slice(0, 3), ['Rates', 'Payslips', 'Invoices']);
    assert.deepEqual(ascending.slice(3).sort(), ['Legacy', 'Unset']);
    const descending = await sorted('criticality:DESC');
    assert.deepEqual(descending.slice(0, 3), ['Invoices', 'Payslips', 'Rates']);
    assert.deepEqual(descending.slice(3).sort(), ['Legacy', 'Unset']);
    assert.ok(catalogTenants.length > 0 && catalogTenants.every((id) => id === tenantA), 'the session tenant\'s catalog ranks the rows');

    // Other columns keep sorting on the stored value.
    assert.deepEqual(await sorted('name:DESC'), ['Unset', 'Rates', 'Payslips', 'Legacy', 'Invoices']);

    // Source and target sort by application name, business process by process name, ignoring
    // case; empty values last both ways. Ties keep the id order.
    const [accounting] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'accounting') RETURNING id`, [tenantA]);
    const [accountingInstance] = await runner.query(
      `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`,
      [tenantA, accounting.id],
    );
    await seedInterface(runner, tenantA, { ...apps, source: accounting.id, sourceInstance: accountingInstance.id }, { name: 'Zeta' });
    assert.equal((await sorted('source_application_name:ASC'))[0], 'Zeta');
    assert.equal((await sorted('source_application_name:DESC'))[5], 'Zeta');
    await seedInterface(runner, tenantA, { ...apps, target: accounting.id, targetInstance: accountingInstance.id }, { name: 'Omega' });
    const byTarget = async (sort: string) => (await svc.list({ sort, limit: 100 }, opts)).items.map((item: any) => item.name);
    assert.equal((await byTarget('target_application_name:ASC'))[0], 'Omega');
    assert.equal((await byTarget('target_application_name:DESC'))[6], 'Omega');
    const byProcessAsc = await byTarget('business_process_id:ASC');
    assert.deepEqual(byProcessAsc.slice(0, 2), ['Invoices', 'Payslips']);
    assert.deepEqual((await byTarget('business_process_id:DESC')).slice(0, 2), ['Payslips', 'Invoices']);

    // Personal data: without before with when ascending.
    const byPii = await byTarget('contains_pii:ASC');
    assert.deepEqual(byPii.slice(5).sort(), ['Invoices', 'Payslips']);
    assert.deepEqual((await byTarget('contains_pii:DESC')).slice(0, 2).sort(), ['Invoices', 'Payslips']);

    // Interface type and data category sort on the stored code.
    assert.deepEqual((await byTarget('interface_type:ASC')).slice(0, 2), ['Payslips', 'Invoices']);
    const byCategory = await byTarget('data_category:DESC');
    assert.deepEqual(byCategory.slice(0, 2), ['Invoices', 'Rates']);
    assert.equal((await byTarget('data_category:ASC'))[6], 'Invoices');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('interfaces list filter integration tests passed'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
