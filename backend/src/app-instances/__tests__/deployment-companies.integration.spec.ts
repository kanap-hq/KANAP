import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager, QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { seedPerson, type Level } from '../../audit/__tests__/record-history.fixtures';
import { Application } from '../../applications/application.entity';
import { ApplicationsLifecycleService } from '../../applications/services/applications-lifecycle.service';
import { ApplicationsOwnersService } from '../../applications/services/applications-owners.service';
import { Company } from '../../companies/company.entity';
import { CompaniesDeleteService } from '../../companies/companies-delete.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { AppInstancesService, companySetKey, DEPLOYMENT_NAME_MAX, type DeploymentRead } from '../app-instances.service';
import { interfaceInstanceOf } from '../../interfaces/__tests__/interface-seed-helpers';

// The companies and the name of a deployment, through `AppInstancesService` and the writers around
// it: one deployment per environment, set of companies and name; companies among the application's;
// a deployment never shared by accident; its bindings follow its environment, never apart from their
// other end; its companies and name
// in the application's history; a company it names leaves the application only through the guided
// removal (a write without its preview is refused) and is a usage of the company; a new version keeps them, or makes them shared.

function services(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  return {
    audit,
    instances: new AppInstancesService(null as any, null as any, null as any, null as any, audit, settings),
    owners: new ApplicationsOwnersService(manager.getRepository(Application), audit),
    lifecycle: new ApplicationsLifecycleService(manager.getRepository(Application), audit, null as any, settings),
    companies: new CompaniesDeleteService(manager.getRepository(Company), audit),
  };
}

type World = { tenantId: string; app: string; other: string; A: string; B: string; C: string; svc: ReturnType<typeof services>; opts: { manager: EntityManager; tenantId: string } };

async function seed(runner: QueryRunner, tag: string): Promise<World> {
  const tenantId = await seedTenant(runner, tag);
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const A = await company('Armor SA');
  const B = await company('Bretagne SAS');
  const C = await company('Cornouaille SARL');
  const app = await one(`INSERT INTO applications (tenant_id, name, status) VALUES ($1, 'Ledger', 'enabled') RETURNING id`, [tenantId]);
  const other = await one(`INSERT INTO applications (tenant_id, name, status) VALUES ($1, 'Warehouse', 'enabled') RETURNING id`, [tenantId]);
  for (const id of [A, B]) {
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, app, id]);
  }
  return { tenantId, app, other, A, B, C, svc: services(runner.manager), opts: { manager: runner.manager, tenantId } };
}

const codeOf = (error: any) => error?.getResponse?.()?.code;
const statusOf = (error: any) => error?.getStatus?.();

async function refused(runner: QueryRunner, work: () => Promise<unknown>, status: number, code: string) {
  let caught: unknown = null;
  try {
    await underSavepoint(runner, work);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, `expected ${status} ${code}, it passed`);
  assert.equal(statusOf(caught), status, `status of ${code}: ${(caught as Error).message}`);
  assert.equal(codeOf(caught), code, (caught as Error).message);
}

async function testCreateReadAndUniqueness() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-unique');
    const created = await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.B.toUpperCase(), w.A], name: '  Europe ' }, null, w.opts);
    assert.equal(created.name, 'Europe');
    assert.deepEqual(created.companies.map((c) => c.name), ['Armor SA', 'Bretagne SAS'], 'companies with their names, sorted');
    const [{ key, name_key }] = await runner.query(`SELECT company_set_key AS key, name_key FROM app_instances WHERE id = $1`, [created.id]);
    assert.equal(key, companySetKey([w.A, w.B]), 'the md5 of the sorted ids, as the trigger computes it');
    assert.equal(key.length, 32);
    assert.equal(name_key, 'europe');

    // Same environment, companies and name (case and spaces aside): refused.
    await refused(runner, () => w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A, w.B], name: 'EUROPE' }, null, w.opts), 409, 'deployment_environment_taken');
    // Another name, another set, the shared one: accepted.
    await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A, w.B], name: 'Europe 2' }, null, w.opts);
    await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A] }, null, w.opts);
    await w.svc.instances.create(w.app, { environment: 'prod' }, null, w.opts);
    await refused(runner, () => w.svc.instances.create(w.app, { environment: 'prod', shared: true }, null, w.opts), 409, 'deployment_environment_taken');
    // A company of the tenant that the application does not hold.
    await refused(runner, () => w.svc.instances.create(w.app, { environment: 'qa', company_ids: [w.C] }, null, w.opts), 400, 'deployment_company_outside_application');
    await refused(runner, () => w.svc.instances.create(w.app, { environment: 'qa', company_ids: ['nope'] }, null, w.opts), 400, 'deployment_companies_invalid');

    const listed = await w.svc.instances.list(w.app, w.opts);
    assert.equal(listed.filter((d) => d.environment === 'prod').length, 4);
    assert.deepEqual(listed.find((d) => d.id === created.id)?.companies.map((c) => c.id), [w.A, w.B]);
    assert.deepEqual(listed.find((d) => d.name === null && d.companies.length === 0)?.companies, [], 'the shared one names no company');
  });
}

/**
 * A group of a hundred companies: one production for a subsidiary, another for the 99 others. The key
 * of a set has a fixed length whatever its size (a list of ids went past an index entry at 72
 * companies). A name beyond the bound is refused with its code.
 */
async function testHundredCompaniesAndLongNames() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-hundred');
    const ids: string[] = (await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city)
       SELECT $1, 'Filiale ' || g, 'FR', 'Brest' FROM generate_series(1, 100) g RETURNING id::text AS id`,
      [w.tenantId],
    )).map((row: { id: string }) => row.id);
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, $2, unnest($3::uuid[])`, [w.tenantId, w.other, ids]);
    const subsidiary = await w.svc.instances.create(w.other, { environment: 'prod', company_ids: [ids[0]] }, null, w.opts);
    const others = await w.svc.instances.create(w.other, { environment: 'prod', company_ids: ids.slice(1) }, null, w.opts);
    assert.equal(others.companies.length, 99);
    const all = await w.svc.instances.update(subsidiary.id, { company_ids: ids, name: 'Groupe' }, null, w.opts) as DeploymentRead;
    assert.equal(all.companies.length, 100);
    const keys: Array<{ id: string; key: string }> = await runner.query(
      `SELECT id::text AS id, company_set_key AS key FROM app_instances WHERE tenant_id = $1 AND application_id = $2`,
      [w.tenantId, w.other],
    );
    assert.deepEqual(keys.map((row) => row.key.length), [32, 32]);
    assert.equal(keys.find((row) => row.id === others.id)?.key, companySetKey(ids.slice(1)));
    // The same 99 under the same name: the service's check and the key agree.
    await refused(runner, () => w.svc.instances.create(w.other, { environment: 'prod', company_ids: [...ids.slice(1)].reverse() }, null, w.opts), 409, 'deployment_environment_taken');
    await refused(runner, () => w.svc.instances.create(w.other, { environment: 'qa', name: 'x'.repeat(DEPLOYMENT_NAME_MAX + 1) }, null, w.opts), 400, 'deployment_name_too_long');
    await refused(runner, () => w.svc.instances.update(others.id, { name: 'é'.repeat(DEPLOYMENT_NAME_MAX + 1) }, null, w.opts), 400, 'deployment_name_too_long');
    await w.svc.instances.create(w.other, { environment: 'qa', name: 'é'.repeat(DEPLOYMENT_NAME_MAX) }, null, w.opts);
  });
}

async function testUpdateCompaniesAndShared() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-update');
    const a = await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A] }, null, w.opts);
    const b = await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.B] }, null, w.opts);
    // B's deployment cannot take A's set.
    await refused(runner, () => w.svc.instances.update(b.id, { company_ids: [w.A] }, null, w.opts), 409, 'deployment_environment_taken');
    const both = await w.svc.instances.update(b.id, { company_ids: [w.A, w.B] }, null, w.opts) as DeploymentRead;
    assert.deepEqual(both.companies.map((c) => c.id), [w.A, w.B]);
    // Its last company never leaves by a list: shared is asked for explicitly.
    await refused(runner, () => w.svc.instances.update(a.id, { company_ids: [] }, null, w.opts), 409, 'deployment_last_company');
    await refused(runner, () => w.svc.instances.update(a.id, { shared: true, company_ids: [w.A] }, null, w.opts), 400, 'deployment_companies_invalid');
    const shared = await w.svc.instances.update(a.id, { shared: true }, null, w.opts) as DeploymentRead;
    assert.deepEqual(shared.companies, []);
    const [{ key }] = await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [a.id]);
    assert.equal(key, '', 'the key follows the companies');
    // A name alone: the uniqueness is read again (the shared one has no name).
    await w.svc.instances.update(a.id, { name: 'Groupe' }, null, w.opts);
    await w.svc.instances.create(w.app, { environment: 'prod' }, null, w.opts);
    await refused(runner, () => w.svc.instances.update(a.id, { name: null }, null, w.opts), 409, 'deployment_environment_taken');
  });
}

async function testEnvironmentChangeMovesBindings() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-env');
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const prod = await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A] }, null, w.opts);
    await w.svc.instances.create(w.app, { environment: 'qa', company_ids: [w.A] }, null, w.opts);
    const target = await w.svc.instances.create(w.other, { environment: 'prod' }, null, w.opts);
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, interface_reference, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Orders', 'INT-1', 'Purpose', $2, $3, 'master_data', 'direct', 'active') RETURNING id`,
      [w.tenantId, w.app, w.other],
    );
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, order_index, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format)
       VALUES ($1, $2, 0, 'direct', 'source', 'target', 'event', 'api', 'json') RETURNING id`,
      [w.tenantId, intf],
    );
    const binding = await one(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6) RETURNING id`,
      [w.tenantId, intf, leg, prod.id, target.id, await interfaceInstanceOf(runner, w.tenantId, intf, 'prod')],
    );
    // qa already holds the same set: the move is refused before anything moves.
    await refused(runner, () => w.svc.instances.update(prod.id, { environment: 'qa' }, null, w.opts), 409, 'deployment_environment_taken');
    // Its binding's other end stays in production: refused, as the writers of a binding refuse two environments.
    await refused(runner, () => w.svc.instances.update(prod.id, { environment: 'test' }, null, w.opts), 409, 'deployment_binding_environment_mismatch');
    const [unmoved] = await runner.query(`SELECT environment FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, binding]);
    assert.equal(unmoved.environment, 'prod', 'nothing moved');
    // The other end moved first (a binding left across two environments): the move needs a preview, the binding stays.
    await runner.query(`UPDATE app_instances SET environment = 'test' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, target.id]);
    await refused(runner, () => w.svc.instances.update(prod.id, { environment: 'test' }, null, w.opts), 409, 'deployment_environment_preview_required');
    const [row] = await runner.query(`SELECT environment FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, binding]);
    assert.equal(row.environment, 'prod', 'the binding stays in its attachment');
    const [{ n }] = await runner.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_bindings' AND record_id = $2`,
      [w.tenantId, binding],
    );
    assert.equal(n, 0, 'no audit row of the binding');
    // Another binding of the leg already in the next environment: refused. A relay step (both ends on one deployment) is what a move carries.
    const relay = await one(
      `INSERT INTO interfaces (tenant_id, name, interface_reference, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Relay', 'INT-2', 'Purpose', $2, $3, 'master_data', 'via_middleware', 'active') RETURNING id`,
      [w.tenantId, w.app, w.other],
    );
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`, [w.tenantId, relay, w.other]);
    const step = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, order_index, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format)
       VALUES ($1, $2, 0, 'transform', 'middleware', 'middleware', 'event', 'api', 'json') RETURNING id`,
      [w.tenantId, relay],
    );
    const hubProd = await w.svc.instances.create(w.other, { environment: 'prod', name: 'Hub' }, null, w.opts);
    const hubDev = await w.svc.instances.create(w.other, { environment: 'dev', name: 'Second' }, null, w.opts);
    await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id)
       VALUES ($1, $2, $3, 'prod', $4, $4, $6), ($1, $2, $3, 'dev', $5, $5, $7)`,
      [w.tenantId, relay, step, hubProd.id, hubDev.id,
        await interfaceInstanceOf(runner, w.tenantId, relay, 'prod'), await interfaceInstanceOf(runner, w.tenantId, relay, 'dev')],
    );
    await refused(runner, () => w.svc.instances.update(hubProd.id, { environment: 'dev' }, null, w.opts), 409, 'deployment_binding_environment_taken');
  });
}

async function testHistoryReadsCompaniesAndName() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-history');
    const reads: Record<string, Level> = { applications: 'reader', companies: 'reader' };
    const person = await seedPerson(runner, w.tenantId, { first: 'Deploy', last: 'Reader' }, reads);
    const created = await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A], name: 'Europe' }, person.id, w.opts);
    await w.svc.instances.update(created.id, { company_ids: [w.A, w.B], name: 'Europe et Bretagne' }, person.id, w.opts);
    const [parent] = await runner.query(
      `SELECT parent_table, parent_id::text AS parent_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'app_instance_companies' ORDER BY created_at LIMIT 1`,
      [w.tenantId],
    );
    assert.deepEqual(parent, { parent_table: 'applications', parent_id: w.app }, 'the set names the application as its parent');
    const page = await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions: reads, manager: runner.manager }, 'applications', w.app,
    );
    const subjects = JSON.stringify(page.items.map((item) => item.subject));
    assert.ok(page.items.every((item) => item.subject.kind === 'instance'), `every entry is on the deployment: ${subjects}`);
    // Its companies: an entry on the deployment, titled by its environment, one company added each.
    const sets = page.items.filter((item) => item.changes.some((change: any) => change.field === 'company'));
    assert.equal(sets.length, 2, subjects);
    assert.ok(sets.every((item) => item.action === 'update' && item.subject.label === 'prod'), 'titled by the deployment');
    // Alone in its environment, its name entered is read, its companies left out of the title.
    assert.ok(page.items.every((item) => item.subject.deployment?.name === 'Europe et Bretagne' && item.subject.deployment?.companies === null), subjects);
    const added = sets.flatMap((item) => item.changes).filter((change: any) => change.field === 'company' && change.event === 'added').map((change: any) => change.after?.label).sort();
    assert.deepEqual(added, ['Armor SA', 'Bretagne SAS']);
    const renamed = page.items.flatMap((item) => item.changes).find((change: any) => change.field === 'name') as any;
    assert.deepEqual([renamed?.before, renamed?.after], ['Europe', 'Europe et Bretagne']);
    // Its creation names its environment in its event line.
    const creations = page.items.filter((item) => item.action === 'create');
    assert.equal(creations.length, 1, subjects);
    assert.deepEqual(creations[0].changes.map((change: any) => [change.field, change.event, change.after]), [['instance', 'added', 'prod']]);
  });
}

async function testCompanyNamedByADeploymentStays() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-removal');
    await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A], name: 'Nord' }, null, w.opts);
    await refused(runner, () => w.svc.owners.replaceCompaniesAndDepartments(w.app, { company_ids: [w.B] }, null, { manager: runner.manager }), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS');
    await refused(runner, () => w.svc.owners.bulkReplaceCompanies(w.app, [w.B], null, { manager: runner.manager }), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS');
    // The whole group unticked, the company named left out: the same refusal.
    await w.svc.owners.replaceCompaniesAndDepartments(w.app, { all_companies: true }, null, { manager: runner.manager });
    await refused(runner, () => w.svc.owners.replaceCompaniesAndDepartments(w.app, { all_companies: false, company_ids: [w.B, w.C] }, null, { manager: runner.manager }), 409, 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS');
    // A company no deployment names still leaves.
    await w.svc.owners.replaceCompaniesAndDepartments(w.app, { all_companies: false, company_ids: [w.A, w.B] }, null, { manager: runner.manager });
    // The company's usages name the deployment, the application used by the whole group included.
    const check = await w.svc.companies.deleteCheck([w.A], { manager: runner.manager });
    const usages = check.refused[0]?.usages?.map((usage: any) => usage.type) ?? [];
    assert.ok(usages.includes('app_instances'), JSON.stringify(check));
  });
}

async function testNewVersionKeepsOrSharesDeployments() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner, 'dep-version');
    await w.svc.instances.create(w.app, { environment: 'prod', company_ids: [w.A], name: 'Nord' }, null, w.opts);
    await w.svc.instances.create(w.app, { environment: 'qa', company_ids: [w.B] }, null, w.opts);
    const kept = await w.svc.lifecycle.createVersion(w.app, { name: 'Ledger 2', copyInstances: true } as any, null, { manager: runner.manager });
    const keptDeployments = await w.svc.instances.list(kept.id, w.opts);
    assert.deepEqual(keptDeployments.map((d) => [d.environment, d.name, d.companies.map((c) => c.id)]), [['prod', 'Nord', [w.A]], ['qa', null, [w.B]]]);
    const shared = await w.svc.lifecycle.createVersion(w.app, { name: 'Ledger 3', copyInstances: true, copyCompanies: false } as any, null, { manager: runner.manager });
    const sharedDeployments = await w.svc.instances.list(shared.id, w.opts);
    assert.deepEqual(sharedDeployments.map((d) => [d.environment, d.name, d.companies.length]), [['prod', 'Nord', 0], ['qa', null, 0]]);
    // Two productions told apart by their companies only would be one shared production.
    await w.svc.instances.create(w.app, { environment: 'qa', company_ids: [w.A] }, null, w.opts);
    await refused(runner, () => w.svc.lifecycle.createVersion(w.app, { name: 'Ledger 4', copyInstances: true, copyCompanies: false } as any, null, { manager: runner.manager }), 409, 'deployment_copy_needs_companies');
  });
}

runSpecs('deployment-companies.integration.spec', [
  ['create, read and one deployment per environment, companies and name', testCreateReadAndUniqueness],
  ['a hundred companies, and the bound of a name', testHundredCompaniesAndLongNames],
  ['update of the companies, never shared by accident', testUpdateCompaniesAndShared],
  ['a change of environment moves the bindings, never apart from their other end', testEnvironmentChangeMovesBindings],
  ['companies and name in the application history', testHistoryReadsCompaniesAndName],
  ['a company named by a deployment leaves only through the guided removal', testCompanyNamedByADeploymentStays],
  ['a new version keeps the companies or shares the deployments', testNewVersionKeepsOrSharesDeployments],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
