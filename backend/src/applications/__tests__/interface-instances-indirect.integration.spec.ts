// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { AppInstancesService } from '../../app-instances/app-instances.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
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
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import { ApplicationsDeleteService } from '../applications-delete.service';
import { ApplicationsLifecycleService } from '../services/applications-lifecycle.service';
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
  const add = (ends: typeof route.load) => bindings.create(route.id, { ...ends, env_notes: 'Source notes' }, tenantId, null, opts);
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
  return { route, opts, query, audit, settings, applications, deployments, owners, deletion, bindings, add, source, hub, target, apps, groups, company };
}

const coded = (code: string) => (error: any) => error?.getResponse?.()?.code === code;

async function moveOnlyAffectedLegs() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, deployments, add, apps, hub, groups } = await seed(runner);
    // Two relay steps of the production flow, each with both ends on one hub deployment: a move carries its own step only.
    const [{ id: relay }] = await query("INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Relay') RETURNING id", apps.hub);
    const steps: Array<{ id: string }> = await query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'transform', 'middleware', 'middleware', 'schedule', 'batch', 'json', 3), ($1, $2, 'transform', 'middleware', 'middleware', 'schedule', 'batch', 'json', 4)
       RETURNING id`, route.id);
    const first = await add({ interface_leg_id: steps[0].id, source_instance_id: hub, target_instance_id: hub });
    const second = await add({ interface_leg_id: steps[1].id, source_instance_id: relay, target_instance_id: relay });
    const [old] = await groups();
    await deployments.update(hub, { environment: 'test' }, null, opts);
    const [prod, test] = await groups();
    assert.deepEqual(prod, { ...old, n: 1 });
    assert.deepEqual(test, { id: test.id, environment: 'test', lifecycle: 'deprecated', n: 1 });
    const check = () => query('SELECT id, interface_instance_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY environment', route.id);
    assert.deepEqual(await check(), [{ id: second.id, interface_instance_id: old.id }, { id: first.id, interface_instance_id: test.id }]);
    const removeLast = () => deployments.update(relay, { environment: 'test' }, null, opts);
    await assert.rejects(underSavepoint(runner, async () => {
      await removeLast();
      throw new Error('Cancel');
    }), /Cancel/);
    assert.deepEqual(await groups(), [prod, test], 'rollback restores both groups');
    await removeLast();
    assert.deepEqual(await groups(), [{ ...test, n: 2 }]);
    const removed = await query(
      `SELECT record_id, parent_id, before_json->>'cause' AS cause FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'interface_instances' AND action = 'delete'`);
    assert.deepEqual(removed, [{ record_id: old.id, parent_id: route.id, cause: 'deployment_environment' }]);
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
    const body = { company_ids: [keep], environment: 'test' };
    const preview = async () => (await deployments.previewUpdate(source, body, null, opts)).removal;
    const run = (removal_fingerprint: string | null) => deployments.update(source, { ...body, removal_fingerprint }, null, opts);
    await query('UPDATE interface_bindings SET interface_instance_id = NULL WHERE tenant_id = $1 AND id = $2', extract.id);
    const legacy = await preview();
    await query('UPDATE interface_bindings SET interface_instance_id = $3 WHERE tenant_id = $1 AND id = $2', extract.id, prod.id);
    assert.equal((await preview()).fingerprint, legacy.fingerprint, 'filling the reference alone is stable');
    await bindings.update(extract.id, { env_notes: 'Changed privately' }, opts.tenantId, null, opts);
    await assert.rejects(run(legacy.fingerprint), coded('DEPLOYMENT_COMPANY_REMOVAL_CHANGED'));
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
    await run(current.fingerprint);
    assert.deepEqual(await groups(), [qa], 'combined removal and move leaves no empty destination');
    assert.deepEqual(await query('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', source), [{ environment: 'test' }]);
  });
}

async function undeclaredMiddleware() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, deployments, owners, deletion, add, apps, hub, company, groups } = await seed(runner);
    // A declared middleware is protected even before any binding uses it.
    await assert.rejects(deletion.delete(apps.hub, opts), coded('APPLICATION_HAS_INTERFACES'));
    await company(apps.hub, hub, 'Armor');
    const extract = await add(route.extract);
    const [{ id: tool }] = await query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Tool') RETURNING id");
    await query('UPDATE interface_bindings SET integration_tool_application_id = $3 WHERE tenant_id = $1 AND id = $2', extract.id, tool);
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
    const { removal } = await owners.previewCompaniesAndDepartments(apps.hub, { company_ids: [] }, null, opts);
    await owners.replaceCompaniesAndDepartments(apps.hub, { company_ids: [], removal_fingerprint: removal.fingerprint }, null, opts);
    assert.deepEqual(await groups(), [qa]);
    assert.deepEqual(await query(
      `SELECT record_id, parent_id, source FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances' AND action = 'delete'`),
      [{ record_id: prod.id, parent_id: route.id, source: 'company_removal' }]);
  });
}

async function applicationVersion() {
  await inRolledBackTransaction(async (runner) => {
    const { route, opts, query, applications, audit, settings, add, apps, groups } = await seed(runner);
    await add(route.extract);
    await add(route.load);
    await add(route.qaLoad);
    const original = await groups();
    const mg = opts.manager;
    const mappings = new InterfaceMappingsService(mg.getRepository(InterfaceEntity), mg.getRepository(InterfaceLeg),
      mg.getRepository(InterfaceMappingSet), mg.getRepository(InterfaceMappingGroup), mg.getRepository(InterfaceMappingRule), audit);
    const lifecycle = new ApplicationsLifecycleService(applications, audit, mappings, settings);
    const copy = async (name: string, copyBindings: boolean) => {
      const version = await lifecycle.createVersion(apps.hub, { name, copyInstances: true, copyBindings, interfaceIds: [route.id] }, null, opts);
      const [{ interface_id }] = await query('SELECT interface_id FROM interface_middleware_applications WHERE tenant_id = $1 AND application_id = $2', version.id);
      return interface_id;
    };
    const copied = await copy('Hub 2', true);
    const [prod, qa] = await groups(copied);
    assert.deepEqual([prod, qa], [
      { id: prod.id, environment: 'prod', lifecycle: 'proposed', n: 2 },
      { id: qa.id, environment: 'qa', lifecycle: 'proposed', n: 1 },
    ]);
    assert.deepEqual(await query('SELECT DISTINCT status, env_notes FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', copied),
      [{ status: 'proposed', env_notes: null }]);
    assert.deepEqual(await groups(await copy('Hub 3', false)), []);
    assert.deepEqual(await groups(), original);
  });
}

async function unusedConfiguration() {
  await inRolledBackTransaction(async (runner) => {
    const { opts, query, deployments, owners, deletion, route, apps, source, hub, company } = await seed(runner);
    await company(apps.hub, hub, 'Armor');
    await query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', route.id);
    const [{ id }] = await query(
      `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
       VALUES ($1, 'Orders', 'extract', $2, $3, 'old_trigger', 'batch', 'json') RETURNING id`, apps.source, apps.hub);
    await query(
      `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status, authentication_mode)
       VALUES ($1, $2, $3, $4, 'old_state', 'old_auth')`, id, source, hub);
    await assert.rejects(deployments.delete(hub, null, opts), coded('DEPLOYMENT_IN_USE'));
    await assert.rejects(deletion.delete(apps.hub, opts), coded('APPLICATION_HAS_INTERFACES'));
    await assert.rejects(owners.previewCompaniesAndDepartments(apps.hub, { company_ids: [] }, null, opts), coded('DEPLOYMENT_IN_USE'));
    for (const [list, code] of [['lifecycleStates', 'old_state'], ['interfaceAuthModes', 'old_auth'], ['interfaceTriggerTypes', 'old_trigger']]) {
      assert.ok((await usedCatalogCodes(opts.manager, opts.tenantId, list)).has(code));
      assert.equal((await countCatalogUsage(opts.manager, opts.tenantId, list, { code }))[0].count, 1);
    }
  });
}

void runSpecs('indirect interface instance writes', [
  ['a deployment moves only its legs, reuses the destination and rolls back its audit', moveOnlyAffectedLegs],
  ['a sibling disappeared after the deployment preview', staleLastBinding],
  ['undeclared middleware, ordinary refusals and guided removal', undeclaredMiddleware],
  ['version copies only the retained groups', applicationVersion],
  ['an unused shared configuration retains deployments and catalog values', unusedConfiguration],
]);
