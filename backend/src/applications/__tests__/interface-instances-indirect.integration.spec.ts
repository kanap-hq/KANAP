// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assertCreatorAloneSinceCreation } from '../../common/creation/creation-changes';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMappingGroup } from '../../interfaces/interface-mapping-group.entity';
import { InterfaceMappingRule } from '../../interfaces/interface-mapping-rule.entity';
import { InterfaceMappingSet } from '../../interfaces/interface-mapping-set.entity';
import { InterfaceMappingsService } from '../../interfaces/services/interface-mappings.service';
import { countCatalogUsage, usedCatalogCodes } from '../../it-ops-settings/catalog-usage';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import { ApplicationsDeleteService } from '../applications-delete.service';
import { ApplicationsLifecycleService } from '../services/applications-lifecycle.service';
import { giveJob } from '../../interfaces/__tests__/interface-jobs.fixtures';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

async function seed(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'interface-deployments');
  const route = await seedRoute(runner, tenantId);
  const manager = runner.manager;
  const opts = { manager, tenantId };
  const query = (sql: string, ...args: unknown[]) => manager.query(sql, [tenantId, ...args]);
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const applications = manager.getRepository(Application);
  const { bindings, crud } = services(manager);
  const deployments = new AppInstancesService(null!, null!, null!, null!, audit, settings);
  const owners = new ApplicationsOwnersService(applications, audit, crud as any);
  const deletion = new ApplicationsDeleteService(applications, audit, null!, { deleteForEntity: async () => {} } as any);
  const add = async (ends: typeof route.load) => {
    const flow = await bindings.create(route.id, { ...ends, status: 'active' }, tenantId, null, opts);
    return { ...flow, job: await giveJob(runner, tenantId, flow.id, { notes: 'Source notes' }) };
  };
  const source = route.extract.source_instance_id;
  const hub = route.load.source_instance_id;
  const target = route.load.target_instance_id;
  const [apps] = await query(
    `SELECT i.source_application_id AS source, d.application_id AS hub, i.target_application_id AS target
       FROM interfaces i JOIN app_instances d ON d.tenant_id = i.tenant_id AND d.id = $2
      WHERE i.tenant_id = $1 AND i.id = $3`, hub, route.id,
  );
  const groups = (interfaceId = route.id) => query(
    `SELECT p.id, p.environment, p.lifecycle, count(b.id)::int AS n FROM interface_instances p
       LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
      WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id ORDER BY p.environment`, interfaceId);
  const company = async (app: string, deployment: string, name: string) => {
    const [{ id }] = await query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id", name);
    await query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', app, id);
    await query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', app, deployment, id);
    return id;
  };
  /** The body that replaces an application's companies by a new one: an application keeps one at least. */
  const replaced = async () => {
    const [{ id }] = await query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Breizh', 'FR', 'Brest') RETURNING id");
    return { company_ids: [id as string] };
  };
  return { replaced, route, opts, query, audit, settings, applications, deployments, owners, deletion, bindings, add, source, hub, target, apps, groups, company };
}

const coded = (code: string) => (error: any) => error?.getResponse?.()?.code === code;

async function moveRequiresPreview() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, deployments, add, hub, groups } = await seed(runner);
    // Even when both ends use the same deployment, a relay keeps its attachment.
    const [{ id: leg }] = await query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'transform', 'middleware', 'middleware', 'schedule', 'batch', 'json', 3) RETURNING id`, route.id);
    await add({ interface_leg_id: leg, source_instance_id: hub, target_instance_id: hub });
    const before = await groups();
    await assert.rejects(deployments.update(hub, { environment: 'test' }, null, opts), coded('deployment_environment_preview_required'));
    assert.deepEqual(await groups(), before);
    // A binding left across two environments (its hub moved first): moving its source next to the hub needs a preview, nothing moves.
    const across = await add(route.qaExtract);
    await query("UPDATE app_instances SET environment = 'dev' WHERE tenant_id = $1 AND id = $2", route.qaExtract.target_instance_id);
    const held = await groups();
    await assert.rejects(deployments.update(route.qaExtract.source_instance_id, { environment: 'dev' }, null, opts), coded('deployment_environment_preview_required'));
    assert.deepEqual(await groups(), held);
    assert.deepEqual(await query('SELECT environment FROM interface_bindings WHERE tenant_id = $1 AND id = $2', across.id), [{ environment: 'qa' }]);
  });
}

async function staleLastBinding() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, deployments, add, apps, source, company, groups, bindings } = await seed(runner);
    const keep = await company(apps.source, source, 'Armor');
    const drop = await company(apps.source, source, 'Breizh');
    await query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', route.id, drop);
    const extract = await add(route.extract);
    const load = await add(route.load);
    await add(route.qaLoad);
    const [prod, qa] = await groups();
    const body = { company_ids: [keep] };
    const preview = async () => (await deployments.previewUpdate(source, body, null, opts)).removal;
    const run = (removal_fingerprint: string | null) => deployments.update(source, { ...body, removal_fingerprint }, null, opts);
    const initial = await preview();
    assert.equal((await preview()).fingerprint, initial.fingerprint, 'a second reading is stable');
    await query("UPDATE interface_jobs SET notes = 'Changed privately', updated_at = clock_timestamp() + interval '1 second' WHERE tenant_id = $1 AND id = $2", extract.job);
    await assert.rejects(run(initial.fingerprint), coded('DEPLOYMENT_COMPANY_REMOVAL_CHANGED'));
    const [{ id: connection_id }] = await query(
      "INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Orders', 'server_to_server') RETURNING id");
    const addLink = (notes: string) => bindings.createConnectionLink(extract.id, { connection_id, notes }, opts.tenantId, null, opts);
    const link = await addLink('First');
    const linked = await preview();
    await query("UPDATE interface_connection_links SET notes = 'Second' WHERE tenant_id = $1 AND id = $2", link.id);
    await assert.rejects(run(linked.fingerprint), coded('DEPLOYMENT_COMPANY_REMOVAL_CHANGED'));
    const edited = await preview();
    await bindings.deleteConnectionLink(extract.id, link.id, null, opts);
    await addLink('Second');
    await assert.rejects(run(edited.fingerprint), coded('DEPLOYMENT_COMPANY_REMOVAL_CHANGED'));
    const previous = await preview();
    assert.doesNotMatch(JSON.stringify(previous), /Changed privately|Second/);
    await bindings.delete(load.id, null, opts);
    const current = await preview();
    assert.deepEqual(current.items, previous.items, 'same deleted binding, now the last of its group');
    assert.notEqual(current.fingerprint, previous.fingerprint);
    await assert.rejects(run(previous.fingerprint), coded('DEPLOYMENT_COMPANY_REMOVAL_CHANGED'));
    assert.deepEqual(await groups(), [{ ...prod, n: 1 }, qa]);
    await assert.rejects(deployments.update(source, { ...body, environment: 'test', removal_fingerprint: current.fingerprint }, null, opts),
      coded('deployment_environment_preview_required'));
    assert.deepEqual(await groups(), [{ ...prod, n: 1 }, qa], 'a combined removal and move writes nothing');
    await run(current.fingerprint);
    assert.deepEqual(await groups(), [qa], 'the removal leaves no empty attachment');
    assert.deepEqual(await query('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', source), [{ environment: 'prod' }]);
  });
}

async function undeclaredMiddleware() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, deployments, owners, deletion, add, apps, hub, company, groups, replaced } = await seed(runner);
    // A declared middleware is protected even before any binding uses it.
    await assert.rejects(deletion.delete(apps.hub, opts), coded('APPLICATION_HAS_INTERFACES'));
    await company(apps.hub, hub, 'Armor');
    const extract = await add(route.extract);
    const [{ id: tool }] = await query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Tool') RETURNING id");
    const [{ id: place }] = await query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", tool);
    await query('UPDATE interface_jobs SET runner_instance_id = $3 WHERE tenant_id = $1 AND id = $2', extract.job, place);
    await assert.rejects(deletion.delete(tool, opts), coded('APPLICATION_HAS_INTERFACES'));
    await add(route.load);
    await add(route.qaExtract);
    await query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', route.id);
    const [prod, qa] = await groups();
    const check = await deletion.deleteCheck([apps.hub], opts);
    assert.deepEqual(check.refused[0].usages, [{ type: 'interfaces', total: 1 }], 'two bindings on the same undeclared middleware');
    await assert.rejects(deletion.delete(apps.hub, opts), coded('APPLICATION_HAS_INTERFACES'));
    assert.equal((await deletion.bulkDelete([apps.hub], null, opts)).failed[0].code, 'APPLICATION_HAS_INTERFACES');
    await assert.rejects(deployments.delete(hub, null, opts), coded('DEPLOYMENT_IN_USE'));
    await assert.rejects(assertCreatorAloneSinceCreation(opts.manager, opts.tenantId, 'applications', apps.hub, apps.source, { lock: true }),
      coded('CREATION_CANCEL_EXPIRED'));
    assert.deepEqual(await groups(), [prod, qa]);
    const body = await replaced();
    const { removal } = await owners.previewCompaniesAndDepartments(apps.hub, body, null, opts);
    await owners.replaceCompaniesAndDepartments(apps.hub, { ...body, removal_fingerprint: removal.fingerprint }, null, opts);
    assert.deepEqual(await groups(), [qa]);
    assert.deepEqual(await query(
      `SELECT record_id, parent_id, source FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances' AND action = 'delete'`),
      [{ record_id: prod.id, parent_id: route.id, source: 'company_removal' }]);
  });
}

async function applicationVersion() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, applications, audit, settings, add, apps, groups } = await seed(runner);
    const permissions = { applications: 'member', infrastructure: 'reader' } as const;
    const person = await seedPerson(runner, opts.tenantId, { first: 'Ada', last: 'Version' }, permissions);
    const actor = { tenantId: opts.tenantId, userId: person.id, permissions, isAdmin: false };
    await add(route.extract);
    await add(route.load);
    await add(route.qaLoad);
    const original = await groups();
    const mg = opts.manager;
    const mappings = new InterfaceMappingsService(mg.getRepository(InterfaceEntity), mg.getRepository(InterfaceLeg),
      mg.getRepository(InterfaceMappingSet), mg.getRepository(InterfaceMappingGroup), mg.getRepository(InterfaceMappingRule), audit);
    const lifecycle = new ApplicationsLifecycleService(applications, audit, mappings, settings);
    const copy = async (name: string, copyBindings: boolean) => {
      const editing = { ...opts, usageReader: actor };
      const shown = await lifecycle.getInterfacesForMigration(apps.hub, editing);
      const interfaceVersions = Object.fromEntries(shown.map((row) => [row.id, row.fingerprint]));
      const version = await lifecycle.createVersion(apps.hub,
        { name, copyInstances: true, copyBindings, interfaceIds: [route.id], interfaceVersions }, person.id, editing);
      const [{ interface_id }] = await query('SELECT interface_id FROM interface_middleware_applications WHERE tenant_id = $1 AND application_id = $2', version.id);
      return interface_id;
    };
    const copied = await copy('Hub 2', true);
    const [prod, qa] = await groups(copied);
    // Each instance starts as proposed and its bindings keep their environment details.
    assert.deepEqual([prod, qa], original.map((group: any, i: number) => ({ ...group, id: [prod, qa][i].id, lifecycle: 'proposed' })));
    assert.deepEqual([prod.n, qa.n], [2, 1]);
    const details = (id: string) => query(`SELECT DISTINCT b.status, j.notes FROM interface_bindings b JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id
      JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id WHERE b.tenant_id = $1 AND b.interface_id = $2`, id);
    assert.deepEqual(await details(copied), [{ status: 'proposed', notes: 'Source notes' }]);
    assert.deepEqual(await groups(await copy('Hub 3', false)), []);
    assert.deepEqual(await groups(), original);
  });
}

void runSpecs('indirect interface instance writes', [
  ['a deployment PATCH cannot move any relay or create another attachment', moveRequiresPreview],
  ['a sibling disappeared after the deployment preview', staleLastBinding],
  ['undeclared middleware, ordinary refusals and guided removal', undeclaredMiddleware],
  ['version copies only the retained groups', applicationVersion],
]);
