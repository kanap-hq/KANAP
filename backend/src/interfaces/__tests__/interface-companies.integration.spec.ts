import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { Application } from '../../applications/application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfaceBindingsManagementService } from '../services/interface-bindings.service';
import { InterfacesCrudService } from '../services/interfaces-crud.service';
import { readInterfaceCompanies } from '../interface-companies';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ApplicationsLifecycleService } from '../../applications/services/applications-lifecycle.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { seedInterface, seedTenant } from './interface-seed-helpers';

// The companies of an interface (`interface-companies.ts`): computed from its applications (the
// companies common to both, else those of both), or given by its restriction; rule I2 at the
// restriction's write and at a change of source or target; the list's column and filters, and the
// map's filter, all read the one SQL function.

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
    assert.deepEqual(rows.get('Common').companies, ['Company A', 'Company B'], 'the column: the effective companies');
    assert.deepEqual(rows.get('Only C').restricted_companies, ['Company C'], 'the restriction');
    assert.equal(rows.get('Legacy').companies_out_of_rule, true, 'the I2 flag');
    assert.equal(rows.get('Only C').companies_out_of_rule, false);

    assert.deepEqual(await names({ companies: set('Company A') }), ['Common'], 'by an effective company');
    assert.deepEqual(await names({ companies: set('Company C', 'Company B') }), ['Common', 'Legacy', 'Only C'], 'several: any of them');
    assert.deepEqual(await names({ companies: set(null) }), ['Empty'], 'none');
    assert.deepEqual(await names({ companies: { filterType: 'text', type: 'contains', filter: 'company c' } }), ['Legacy', 'Only C'], 'the text model reads the names');
    assert.deepEqual(await names({ restricted_companies: set(null) }), ['Common', 'Empty'], 'without a restriction');
    assert.deepEqual(await names({ companies_out_of_rule: set(true) }), ['Legacy'], 'out of rule');
    await assert.rejects(() => names({ companies: { filterType: 'set', mode: 'exclude', values: ['Company A'] } }), (error: any) => error.getStatus?.() === 400);
    const values = await list.companyFilterValues(opts);
    assert.deepEqual(values.map((value) => value.value), ['Company A', 'Company B', 'Company C', null], 'one value per company named, then none');

    // The map: the interfaces one of whose effective companies is chosen, and their applications.
    const map = await list.getMap({ environment: 'prod', companies: w.company.C }, w.tenantId, opts);
    assert.deepEqual(map.interfaces.map((row: any) => row.name).sort(), ['Legacy', 'Only C']);
    assert.deepEqual(map.nodes.map((node: any) => node.name).sort(), ['None', 'SAP', 'Salesforce']);
    const all = await list.getMap({ environment: 'prod' }, w.tenantId, opts);
    assert.equal(all.interfaces.length, 4, 'no company chosen: every interface');
    await assert.rejects(() => list.getMap({ environment: 'prod', companies: 'nope' }, w.tenantId, opts), (error: any) => error.getStatus?.() === 400);
    assert.ok(common && empty);
  });
}

/**
 * The copies keep the companies of the restriction that belong to their applications: a new version
 * without the source's companies does not copy an interface whose restriction would be left empty
 * (it would widen to its computed companies); the duplicate of an interface keeps the links in rule.
 */
async function testCopies() {
  await inWorld(async (w) => {
    const manager = w.runner.manager;
    const source = await w.app('Source', ['A', 'B']);
    const target = await w.app('Target', ['A']);
    const ofB = await w.intf('Restricted to B', source, target);
    await w.restrict(ofB, ['B']);
    const ofA = await w.intf('Restricted to A', source, target);
    await w.restrict(ofA, ['A']);
    const mixed = await w.intf('B and C', source, target);
    await w.restrict(mixed, ['B', 'C']);

    // Without the companies, the version is used by those of the departments copied: A alone.
    await w.runner.query(`WITH d AS (INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $3, 'Sales') RETURNING id)
      INSERT INTO application_departments (tenant_id, application_id, department_id) SELECT $1, $2, id FROM d`, [w.tenantId, source, w.company.A]);
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const lifecycle = new ApplicationsLifecycleService(manager.getRepository(Application), audit, { cloneInterfaceMappings: async () => undefined } as any, settings);
    const version = await lifecycle.createVersion(source, {
      name: 'Source 2', copyCompanies: false, copyDepartments: true, interfaceIds: [ofB, ofA, mixed],
    } as any, null, { manager });
    const copies: Array<{ name: string; companies: string[] }> = await w.runner.query(
      `SELECT i.name, coalesce(array_agg(c.name ORDER BY c.name) FILTER (WHERE c.id IS NOT NULL), '{}') AS companies
         FROM interfaces i
         LEFT JOIN interface_companies r ON r.tenant_id = i.tenant_id AND r.interface_id = i.id
         LEFT JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
        WHERE i.tenant_id = $1 AND i.source_application_id = $2
        GROUP BY i.name ORDER BY i.name`,
      [w.tenantId, version.id],
    );
    assert.deepEqual(copies.map((row) => [row.name.replace(/ \(new version\)$/, ''), row.companies]), [['Restricted to A', ['Company A']]],
      'B is a company of neither application of the copy: the interfaces restricted to it are not copied');

    const crud = new InterfacesCrudService(...repos(manager), audit, { copyInterfaceSpecification: async () => undefined } as any,
      { cloneInterfaceMappings: async () => undefined } as any, {} as any);
    await w.restrict(ofA, ['C']);
    const duplicate = await crud.duplicate(ofA, w.tenantId, null, { manager });
    const links = (await readInterfaceCompanies(manager, w.tenantId, [duplicate.id])).get(duplicate.id)?.restriction ?? [];
    assert.deepEqual(links.map((link) => link.name), ['Company A'], 'the duplicate keeps the links in rule only');
  });
}

async function main() {
  await dataSource.initialize();
  const failures: string[] = [];
  for (const [label, test] of [['computed', testComputed], ['rule I2', testRuleI2], ['list and map', testListAndMap], ['copies', testCopies]] as const) {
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
