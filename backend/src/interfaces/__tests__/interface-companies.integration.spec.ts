import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { Application } from '../../applications/application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { parseInterfaceInstanceSelection } from '../interface-instance-selection';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfaceBindingsManagementService } from '../services/interface-bindings.service';
import { InterfacesCrudService } from '../services/interfaces-crud.service';
import { readInterfaceCompanies } from '../interface-companies';
import { seedInterface, seedTenant } from './interface-seed-helpers';

// The companies of an interface (`interface-companies.ts`): computed from its applications (the
// companies common to both, else those of both), or given by its restriction; rule I2 at the
// restriction's write and at a change of source or target. The list's column and filter read the
// companies its instances serve (`interface-served-companies.ts`), as the map does.

const SETTINGS = {
  lockSettingsForWrite: async () => {},
  getSettings: async () => ({ lifecycleStates: [{ code: 'active' }] }),
  getClassificationCatalog: async () => ({ businessCriticalityLevels: [], cyberCriticalityLevels: [], dataClasses: [], recoveryWaves: [] }),
};

function repos(manager: EntityManager) {
  return [
    manager.getRepository(InterfaceEntity),
    manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMiddlewareApplication),
    manager.getRepository(Application),
    manager.getRepository(InterfaceBinding),
    SETTINGS as any,
  ] as const;
}

type World = {
  runner: QueryRunner;
  tenantId: string;
  company: Record<'A' | 'B' | 'C', string>;
  app: (name: string, companies: Array<'A' | 'B' | 'C'>) => Promise<string>;
  intf: (name: string, source: string, target: string) => Promise<string>;
  effective: (id: string) => Promise<string[]>;
  restrict: (id: string, companies: Array<'A' | 'B' | 'C'>) => Promise<void>;
};

async function inWorld(fn: (world: World) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await seedTenant(runner, 'intf-co');
    const company = {} as World['company'];
    for (const name of ['A', 'B', 'C'] as const) {
      company[name] = (await runner.query(
        `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id::text AS id`, [tenantId, `Company ${name}`],
      ))[0].id;
    }
    const app: World['app'] = async (name, companies) => {
      const [row] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id::text AS id`, [tenantId, name]);
      for (const key of companies) {
        await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, row.id, company[key]]);
      }
      const [instance] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [tenantId, row.id]);
      appInstances.set(row.id, instance.id);
      return row.id;
    };
    const appInstances = new Map<string, string>();
    const intf: World['intf'] = async (name, source, target) => (await seedInterface(runner, tenantId, {
      source, target, sourceInstance: appInstances.get(source)!, targetInstance: appInstances.get(target)!,
    }, { name })).id;
    const names = new Map(Object.entries(company).map(([key, id]) => [id, key]));
    const effective: World['effective'] = async (id) => ((await readInterfaceCompanies(runner.manager, tenantId, [id])).get(id)?.effective ?? [])
      .map((row) => names.get(row.id)!).sort();
    const restrict: World['restrict'] = async (id, companies) => {
      for (const key of companies) {
        await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, company[key]]);
      }
    };
    await fn({ runner, tenantId, company, app, intf, effective, restrict });
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

const codeOf = (error: any) => error?.getResponse?.()?.code;

async function testComputed() {
  await inWorld(async (w) => {
    const sap = await w.app('SAP', ['A', 'B', 'C']);
    const salesforce = await w.app('Salesforce', ['A', 'B']);
    const ofA = await w.app('Of A', ['A']);
    const ofB = await w.app('Of B', ['B']);
    const none = await w.app('None', []);
    const none2 = await w.app('None 2', []);
    assert.deepEqual(await w.effective(await w.intf('SAP to Salesforce', sap, salesforce)), ['A', 'B'], 'the companies in common');
    assert.deepEqual(await w.effective(await w.intf('A to B', ofA, ofB)), ['A', 'B'], 'none in common: those of both');
    assert.deepEqual(await w.effective(await w.intf('None to Salesforce', none, salesforce)), ['A', 'B'], 'one side without a company: the other\'s');
    assert.deepEqual(await w.effective(await w.intf('None to none', none, none2)), [], 'no company on either side: none');
    const restricted = await w.intf('Restricted', sap, salesforce);
    await w.restrict(restricted, ['C']);
    assert.deepEqual(await w.effective(restricted), ['C'], 'the restriction gives them');
    // A company added to an application changes its interfaces without a restriction: wanted.
    const unrestricted = await w.intf('Of A to B again', ofA, ofB);
    await w.runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [w.tenantId, ofB, w.company.A]);
    assert.deepEqual(await w.effective(unrestricted), ['A'], 'A now in common');
  });
}

async function testRuleI2() {
  await inWorld(async (w) => {
    const sap = await w.app('SAP', ['A', 'B']);
    const salesforce = await w.app('Salesforce', ['A']);
    const other = await w.app('Other', ['C']);
    const id = await w.intf('SAP to Salesforce', sap, salesforce);
    const logged: any[] = [];
    const bindings = new InterfaceBindingsManagementService(...repos(w.runner.manager), { log: async (entry: any) => { logged.push(entry); } } as any);
    await assert.rejects(() => bindings.bulkReplaceCompanies(id, [w.company.C], null, { manager: w.runner.manager }),
      (error: any) => codeOf(error) === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS' && error.getResponse().params.name === 'Company C',
      'a company of neither application is refused');
    const written = await bindings.bulkReplaceCompanies(id, [w.company.B], null, { manager: w.runner.manager, audit: { source: 'ai_chat', sourceRef: 'preview-1' } });
    assert.deepEqual(written.map((link: any) => [link.name, link.out_of_rule]), [['Company B', false]], 'B, of the source, is allowed');
    assert.equal(logged.at(-1)?.source, 'ai_chat', 'the audit row carries the caller\'s source');

    // A link stored before the rule: flagged, kept by a write that keeps it, removable.
    await w.restrict(id, ['C']);
    const crud = new InterfacesCrudService(...repos(w.runner.manager), { log: async () => {} } as any, {} as any, {} as any, {} as any);
    const read = await crud.get(id, { include: 'companies' }, { manager: w.runner.manager });
    assert.deepEqual(read.companies.map((link: any) => [link.name, link.out_of_rule]).sort(), [['Company B', false], ['Company C', true]], 'the read flags the link out of rule');
    assert.deepEqual(read.effective_companies.map((company: any) => company.name), ['Company B', 'Company C'], 'the effective companies');
    await bindings.bulkReplaceCompanies(id, [w.company.B, w.company.C], null, { manager: w.runner.manager });
    assert.deepEqual((await bindings.bulkReplaceCompanies(id, [w.company.B], null, { manager: w.runner.manager })).map((link: any) => link.name), ['Company B'], 'removing it is allowed');
    assert.deepEqual(await bindings.bulkReplaceCompanies(id, [], null, { manager: w.runner.manager }), [], 'emptying the restriction is allowed');

    // A change invalidating the current binding needs a route preview. Without the binding, only the restriction applies.
    await assert.rejects(() => crud.update(id, { target_application_id: sap }, w.tenantId, null, { manager: w.runner.manager }),
      (error: any) => codeOf(error) === 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED');
    await w.runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [w.tenantId, id]);
    await w.runner.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', [w.tenantId, id]);
    await w.restrict(id, ['B']);
    await assert.rejects(() => crud.update(id, { source_application_id: other }, w.tenantId, null, { manager: w.runner.manager }),
      (error: any) => codeOf(error) === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', 'B would be a company of neither application');
    await crud.update(id, { target_application_id: sap }, w.tenantId, null, { manager: w.runner.manager });
  });
}

/** With several inputs the header names no source: the companies of each source and target are in rule. */
async function testSeveralEnds() {
  await inWorld(async (w) => {
    const first = await w.app('First source', ['A']), second = await w.app('Second source', ['B']), target = await w.app('Target', []);
    const hub = await w.app('Hub', ['C']);
    const query = (sql: string, ...values: unknown[]) => w.runner.query(sql, [w.tenantId, ...values]);
    const [{ id }] = await query(`INSERT INTO interfaces (tenant_id, name, business_purpose, data_category, integration_route_type, lifecycle)
      VALUES ($1, 'Two sources', 'Test', 'master_data', 'via_middleware', 'active') RETURNING id::text`);
    await query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2', hub);
    await query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', id, hub);
    const leg = async (type: string, ends: Record<string, string>, order: number) => {
      const load = type === 'load', columns = Object.keys(ends);
      const [row] = await query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern,
          data_format, order_index, sources_confirmed, ${columns.join(', ')})
        VALUES ($1, $2, $3, $4, $5, 'schedule', 'batch', 'csv', $6, $7, ${columns.map((_, i) => '$' + (i + 8)).join(', ')}) RETURNING id`,
      id, type, load ? 'middleware' : 'source', load ? 'target' : 'middleware', order, load ? false : null, ...Object.values(ends));
      return row.id as string;
    };
    const inputs = [await leg('extract', { source_application_id: first, to_relay_id: hub }, 0), await leg('extract', { source_application_id: second, to_relay_id: hub }, 1)];
    const output = await leg('load', { target_application_id: target, from_relay_id: hub }, 2);
    for (const input of inputs) await query('INSERT INTO interface_leg_contributions (tenant_id, interface_id, input_leg_id, output_leg_id) VALUES ($1, $2, $3, $4)', id, input, output);
    const bindings = new InterfaceBindingsManagementService(...repos(w.runner.manager), { log: async () => {} } as any);
    const written = await bindings.bulkReplaceCompanies(id, [w.company.B], null, { manager: w.runner.manager });
    assert.deepEqual(written.map((link: any) => [link.name, link.out_of_rule]), [['Company B', false]], 'a company of the second source is in rule');
    await assert.rejects(() => bindings.bulkReplaceCompanies(id, [w.company.C], null, { manager: w.runner.manager }),
      (error: any) => codeOf(error) === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', 'the middleware\'s own company is not');
  });
}

async function testListAndMap() {
  await inWorld(async (w) => {
    const sap = await w.app('SAP', ['A', 'B', 'C']);
    const salesforce = await w.app('Salesforce', ['A', 'B']);
    const none = await w.app('None', []);
    const none2 = await w.app('None 2', []);
    const common = await w.intf('Common', sap, salesforce);
    const onlyC = await w.intf('Only C', sap, salesforce);
    await w.restrict(onlyC, ['C']);
    const empty = await w.intf('Empty', none, none2);
    const legacy = await w.intf('Legacy', none, salesforce);
    await w.restrict(legacy, ['C']);
    const list = new InterfacesListService(...repos(w.runner.manager));
    const opts = { manager: w.runner.manager };
    const names = async (filters: Record<string, unknown>) =>
      (await list.list({ filters: JSON.stringify(filters), limit: 50 }, opts)).items.map((row: any) => row.name).sort();
    const set = (...values: Array<string | boolean | null>) => ({ filterType: 'set', values });

    const rows = new Map((await list.list({ limit: 50 }, opts)).items.map((row: any) => [row.name, row]));
    assert.deepEqual(rows.get('Common').companies, ['Company A', 'Company B'], 'the column: the companies served');
    // Out of rule: neither deployment serves the company Legacy is restricted to, so its instance runs for none.
    assert.deepEqual(rows.get('Legacy').companies, []);
    assert.ok([...rows.values()].every((row: any) => row.whole_group === false), 'no interface serves all three');
    // One company closed: those that serve the two others serve the whole group.
    await w.runner.query('SAVEPOINT closed');
    await w.runner.query(`UPDATE companies SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.company.C]);
    const now = new Map((await list.list({ limit: 50 }, opts)).items.map((row: any) => [row.name, row.whole_group]));
    assert.deepEqual([now.get('Common'), now.get('Only C')], [true, false]);
    await w.runner.query('ROLLBACK TO SAVEPOINT closed');
    assert.deepEqual(rows.get('Only C').restricted_companies, ['Company C'], 'the restriction');
    assert.equal(rows.get('Legacy').companies_out_of_rule, true, 'the I2 flag');
    assert.equal(rows.get('Only C').companies_out_of_rule, false);

    assert.deepEqual(await names({ companies: set('Company A') }), ['Common'], 'by a company served');
    assert.deepEqual(await names({ companies: set('Company C', 'Company B') }), ['Common', 'Only C'], 'several: any of them');
    assert.deepEqual(await names({ companies: set(null) }), ['Empty', 'Legacy'], 'none');
    assert.deepEqual(await names({ companies: { filterType: 'text', type: 'contains', filter: 'company c' } }), ['Only C'], 'the text model reads the names');
    assert.deepEqual(await names({ restricted_companies: set(null) }), ['Common', 'Empty'], 'without a restriction');
    assert.deepEqual(await names({ companies_out_of_rule: set(true) }), ['Legacy'], 'out of rule');
    await assert.rejects(() => names({ companies: { filterType: 'set', mode: 'exclude', values: ['Company A'] } }), (error: any) => error.getStatus?.() === 400);
    const values = await list.companyFilterValues(opts);
    assert.deepEqual(values.map((value) => value.value), ['Company A', 'Company B', 'Company C', null], 'one value per company named, then none');

    // The historical map (without view) reads the companies each interface could serve, and their applications.
    const map = await list.getMap({ environment: 'prod', companies: w.company.C }, w.tenantId, opts);
    assert.deepEqual(map.interfaces.map((row: any) => row.name).sort(), ['Legacy', 'Only C']);
    assert.deepEqual(map.nodes.map((node: any) => node.name).sort(), ['None', 'SAP', 'Salesforce']);
    const all = await list.getMap({ environment: 'prod' }, w.tenantId, opts);
    assert.equal(all.interfaces.length, 4, 'no company chosen: every interface');
    await assert.rejects(() => list.getMap({ environment: 'prod', companies: 'nope' }, w.tenantId, opts), (error: any) => error.getStatus?.() === 400);
    assert.ok(common && empty);
  });
}

/** Applications of the whole group: their interface serves every company, those created later included; choosing one narrows it. */
async function testWholeGroup() {
  await inWorld(async (w) => {
    const app = async (name: string) => {
      const [{ id }] = await w.runner.query(`INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, $2, true) RETURNING id::text AS id`, [w.tenantId, name]);
      const [deployment] = await w.runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id::text AS id`, [w.tenantId, id]);
      return { id: id as string, deployment: deployment.id as string };
    };
    const source = await app('Source'), target = await app('Target');
    await seedInterface(w.runner, w.tenantId, { source: source.id, target: target.id, sourceInstance: source.deployment, targetInstance: target.deployment }, { name: 'Group' });
    const list = new InterfacesListService(...repos(w.runner.manager));
    const row = async () => {
      const [item] = (await list.list({ limit: 50 }, { manager: w.runner.manager })).items as any[];
      return [item.companies, item.whole_group];
    };
    assert.deepEqual(await row(), [['Company A', 'Company B', 'Company C'], true]);
    await w.runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company D', 'FR', 'Brest')`, [w.tenantId]);
    assert.deepEqual(await row(), [['Company A', 'Company B', 'Company C', 'Company D'], true], 'a company created later is served too');
    await w.runner.query('UPDATE applications SET all_companies = false WHERE tenant_id = $1 AND id = $2', [w.tenantId, target.id]);
    await w.runner.query('DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id <> $3', [w.tenantId, target.id, w.company.B]);
    assert.deepEqual(await row(), [['Company B'], false], 'the target used by one company');
  });
}

/** The list follows the companies the deployments serve, every environment together, as the map does; without a usage, the applications. */
async function testListServed() {
  await inWorld(async (w) => {
    const query = (sql: string, ...values: unknown[]) => w.runner.query(sql, [w.tenantId, ...values]);
    const sap = await w.app('SAP', ['A', 'B', 'C']);
    const salesforce = await w.app('Salesforce', ['A', 'B', 'C']);
    const served = await w.intf('Served', sap, salesforce);
    const unused = await w.intf('Unused', sap, salesforce);
    await query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', unused);
    // The production deployment of SAP serves A alone.
    await query(`INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id)
      SELECT $1, d.id, d.application_id, $3 FROM app_instances d WHERE d.tenant_id = $1 AND d.application_id = $2`, sap, w.company.A);
    const list = new InterfacesListService(...repos(w.runner.manager));
    const opts = { manager: w.runner.manager };
    const names = async (filter: unknown) => {
      const params = { filters: JSON.stringify({ companies: filter }), sort: 'name:ASC', limit: 50 };
      const rows = await list.list(params, opts);
      assert.deepEqual((await list.listIds(params, opts)).ids, rows.items.map((row: any) => row.id), 'the ids follow the rows');
      return rows.items.map((row: any) => row.name);
    };
    const set = (...values: Array<string | null>) => ({ filterType: 'set', values });
    const column = async () => Object.fromEntries((await list.list({ limit: 50 }, opts)).items.map((row: any) => [row.name, row.companies.join(', ')]));
    const mapped = async (company: string) => (await list.getMap({ environment: 'all', companies: company }, w.tenantId, { ...opts,
      usageReader: { tenantId: w.tenantId, userId: randomUUID(), isAdmin: true, permissions: {} } as any,
      interfaceInstanceSelection: parseInterfaceInstanceSelection({ environment: 'all', companies: company }) }) as any).interfaces.map((row: any) => row.name).sort();

    assert.deepEqual(await column(), { Served: 'Company A', Unused: 'Company A, Company B, Company C' });
    assert.deepEqual(await names(set('Company A')), ['Served', 'Unused']);
    assert.deepEqual(await names(set('Company B')), ['Unused'], 'no deployment serves B');
    assert.deepEqual([await mapped(w.company.A), await mapped(w.company.B)], [['Served'], []], 'as the map, which draws the instances alone');
    assert.deepEqual(await names({ filterType: 'text', type: 'contains', filter: 'company b' }), ['Unused'], 'the text model reads the column');
    assert.deepEqual(await names({ filterType: 'text', type: 'notContains', filter: 'company b' }), ['Served']);

    // A QA instance on a deployment for B: the interface serves both, one environment or the other.
    const [qa] = await query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id`, sap);
    const [target] = await query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id`, salesforce);
    await query('INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id) VALUES ($1, $2, $3, $4)', qa.id, sap, w.company.B);
    const [instance] = await query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'qa', 'active') RETURNING id`, served);
    assert.deepEqual((await column()).Served, 'Company A', 'an instance without a usage changes nothing');
    await query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
      SELECT $1, $2, $3, l.id, 'qa', $4, $5 FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2`, served, instance.id, qa.id, target.id);
    assert.deepEqual((await column()).Served, 'Company A, Company B');
    assert.deepEqual(await names(set('Company B')), ['Served', 'Unused']);
    assert.deepEqual((await list.companyFilterValues(opts)).map((value) => value.value), ['Company A', 'Company B', 'Company C']);
  });
}

async function main() {
  await dataSource.initialize();
  const failures: string[] = [];
  for (const [label, test] of [['computed', testComputed], ['rule I2', testRuleI2], ['several ends', testSeveralEnds], ['list and map', testListAndMap], ['list by companies served', testListServed], ['whole group', testWholeGroup]] as const) {
    try {
      await test();
    } catch (error) {
      failures.push(`${label}: ${(error as Error).stack}`);
    }
  }
  await dataSource.destroy();
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('interface-companies.integration.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
