// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMappingGroup } from '../../interfaces/interface-mapping-group.entity';
import { InterfaceMappingRule } from '../../interfaces/interface-mapping-rule.entity';
import { InterfaceMappingSet } from '../../interfaces/interface-mapping-set.entity';
import { InterfaceMappingsService } from '../../interfaces/services/interface-mappings.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import { ApplicationsLifecycleService } from '../services/applications-lifecycle.service';

type Ends = { interface_leg_id: string; source_instance_id: string; target_instance_id: string };

/** The interface of `seedRoute` (Source → Hub → Target, Hub in prod and QA) and the writers of its flows. */
async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const route = await seedRoute(runner, tenantId);
  const manager = runner.manager;
  const opts = { manager, tenantId };
  const query = (sql: string, ...args: unknown[]) => manager.query(sql, [tenantId, ...args]);
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const mappings = new InterfaceMappingsService(manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMappingSet), manager.getRepository(InterfaceMappingGroup), manager.getRepository(InterfaceMappingRule), audit);
  const lifecycle = new ApplicationsLifecycleService(manager.getRepository(Application), audit, mappings, settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const sharing = new InterfaceSharingCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'member', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const [apps] = await query(
    `SELECT i.source_application_id AS source, i.target_application_id AS target, d.application_id AS hub
       FROM interfaces i JOIN app_instances d ON d.tenant_id = i.tenant_id AND d.id = $3 WHERE i.tenant_id = $1 AND i.id = $2`,
    route.id, route.load.source_instance_id);
  const { bindings, crud } = services(manager);
  /** A binding through the route that predates the flows: one flow per attachment. */
  const legacy = (ends: Ends, values: object = {}) => bindings.create(route.id, { ...ends, ...values }, tenantId, null, opts);
  /** A flow through the instance command, confirmed with its own preview. */
  const flow = async (environment: string, name: string, cells: Ends[], company_ids?: string[]) => {
    const command = { operation: 'create_instance', interface_id: route.id, environment, name, bindings: cells, ...(company_ids ? { company_ids } : {}) };
    const preview = await instances.preview(command, actor, { manager });
    assert.deepEqual(preview.blockers, [], name);
    return (await instances.apply(command, actor, { manager, fingerprint: preview.fingerprint }))!;
  };
  const share = async (command: object) =>
    sharing.apply(command, actor, { manager, fingerprint: (await sharing.preview(command, actor, { manager })).fingerprint });
  /** A new version of `app` with its deployments and the route's bindings; returns the copied interface (`ids`: every copy). */
  const version = async (app: string, name: string, extra: object = {}) => {
    const created = await lifecycle.createVersion(app, { name, copyInstances: true, copyBindings: true, interfaceIds: [route.id], ...extra }, null, opts);
    const copies: Array<{ id: string }> = await query(
      `SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND i.id <> $3 AND (i.source_application_id = $2 OR i.target_application_id = $2
          OR EXISTS (SELECT 1 FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND m.application_id = $2))`,
      created.id, route.id);
    const deployments: Array<{ id: string; environment: string }> = await query(
      'SELECT id, environment FROM app_instances WHERE tenant_id = $1 AND application_id = $2', created.id);
    return {
      app: created.id, id: copies[0]?.id, ids: copies.map((row) => row.id),
      deployment: (environment: string) => deployments.find((row) => row.environment === environment)!.id,
    };
  };
  /** Each flow of an interface: attachment, name, lifecycle, own companies and cells (`leg source target`). */
  const flows = (interfaceId: string) => query(
    `SELECT p.environment, p.name, p.lifecycle,
            ARRAY(SELECT c.company_id::text FROM interface_instance_companies c
                   WHERE c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id ORDER BY 1) AS companies,
            ARRAY(SELECT l.leg_type || ' ' || b.source_instance_id || ' ' || b.target_instance_id
                    FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
                   WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id ORDER BY 1) AS cells
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2
      ORDER BY p.environment, p.name`, interfaceId);
  const cell = (leg: string, ends: Ends) => `${leg} ${ends.source_instance_id} ${ends.target_instance_id}`;
  const shared = async () => (await query(
    `SELECT (SELECT count(*) FROM interface_shared_legs WHERE tenant_id = $1)::int AS definitions,
            (SELECT count(*) FROM interface_shared_configs WHERE tenant_id = $1)::int AS configurations`))[0];
  return { tenantId, route, manager, opts, query, apps, legacy, flow, share, version, flows, cell, shared, crud, lifecycle };
}

/** Today's shape (one flow per attachment, nothing shared): the rows and values the version wrote before. */
async function todayShape() {
  await inRolledBackTransaction(async (runner) => {
    const { route, query, apps, legacy, version, flows, cell } = await setup(runner, 'today');
    await legacy(route.extract, { env_notes: 'Prod notes', integration_tool_application_id: apps.hub });
    await legacy(route.load, { source_endpoint: 'sftp://hub' });
    await legacy(route.qaLoad);
    const history = () => query(
      `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name IN ('interface_legs', 'interface_bindings', 'interface_instances')`);
    const held = await history();
    const copy = await version(apps.hub, 'Hub 2');
    const prod = copy.deployment('prod'), qa = copy.deployment('qa');
    assert.deepEqual(await flows(copy.id), [
      { environment: 'prod', name: null, lifecycle: 'proposed', companies: [], cells: [
        cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
      { environment: 'qa', name: null, lifecycle: 'proposed', companies: [], cells: [cell('load', { ...route.qaLoad, source_instance_id: qa })] },
    ]);
    const legs = (id: string) => query(
      `SELECT leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, job_name, order_index, shared_leg_id
         FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index`, id);
    assert.deepEqual(await legs(copy.id), await legs(route.id));
    assert.deepEqual(await query(
      `SELECT DISTINCT status, source_endpoint, target_endpoint, trigger_details, env_job_name, authentication_mode, monitoring_url, env_notes,
              is_private, shared_config_id, shared_leg_id, integration_tool_application_id IS NOT DISTINCT FROM $3 AS tool_follows
         FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND interface_leg_id IN (SELECT id FROM interface_legs WHERE tenant_id = $1 AND leg_type = 'extract')`,
      copy.id, copy.app), [{
      status: 'proposed', source_endpoint: null, target_endpoint: null, trigger_details: null, env_job_name: null, authentication_mode: null,
      monitoring_url: null, env_notes: null, is_private: true, shared_config_id: null, shared_leg_id: null, tool_follows: true,
    }]);
    // As before, the version writes no history entry for the interface's legs, bindings or flows.
    assert.deepEqual(await history(), held);
  });
}

/** A shared leg and a shared binding are copied private, with the definition's and the configuration's values. */
async function sharedLegAndBinding() {
  await inRolledBackTransaction(async (runner) => {
    const { route, query, apps, legacy, share, version, flows, cell, shared } = await setup(runner, 'shared');
    const extract = await legacy(route.extract, { env_notes: 'Prod notes', integration_tool_application_id: apps.hub });
    await legacy(route.load);
    await share({ operation: 'promote_leg', interface_leg_id: route.extract.interface_leg_id, name: 'Orders out', binding_ids: [extract.id] });
    const [{ shared_leg_id }] = await query('SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', route.extract.interface_leg_id);
    await share({ operation: 'update_shared_leg', shared_leg_id, job_name: 'Nightly' });
    const [{ id: set }] = await query(
      "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, 'Default', true) RETURNING id", route.id);
    await query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, order_index, applies_to_leg_id)
       VALUES ($1, $2, $3, 'Extract only', 0, $4), ($1, $2, $3, 'Every leg', 1, NULL)`, route.id, set, route.extract.interface_leg_id);
    const before = await shared();
    assert.deepEqual(before, { definitions: 1, configurations: 1 });

    const copy = await version(apps.hub, 'Hub 2');
    assert.deepEqual(await shared(), before, 'nothing shared is created');
    const [leg] = await query(
      `SELECT id, shared_leg_id, trigger_type, integration_pattern, data_format, job_name FROM interface_legs
        WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, copy.id);
    assert.deepEqual({ ...leg, id: undefined }, {
      id: undefined, shared_leg_id: null, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json', job_name: 'Nightly',
    });
    const [binding] = await query(
      `SELECT shared_config_id, shared_leg_id, is_private, status, env_notes, integration_tool_application_id AS tool
         FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2`, leg.id);
    assert.deepEqual(binding, { shared_config_id: null, shared_leg_id: null, is_private: true, status: 'proposed', env_notes: null, tool: copy.app },
      'the configuration\'s tool, which is the versioned application');
    const prod = copy.deployment('prod');
    assert.deepEqual((await flows(copy.id)).map((row: any) => row.cells), [
      [cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort()]);
    // The mapping rules follow the copied legs: the private copy of the shared leg.
    assert.deepEqual(await query(
      'SELECT title, applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index', copy.id),
    [{ title: 'Extract only', applies_to_leg_id: leg.id }, { title: 'Every leg', applies_to_leg_id: null }]);
    assert.deepEqual(await query('SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', route.extract.interface_leg_id),
      [{ shared_leg_id }], 'the source keeps its shared leg');
  });
}

/** Two flows of one attachment stay two flows, with their names; another space is left alone. */
async function twoFlowsOneAttachment() {
  await inRolledBackTransaction(async (runner) => {
    await withMultipleProductions(runner, async () => {
      const other = await setup(runner, 'other');
      await other.flow('prod', 'Elsewhere', [other.route.extract]);
      const otherRows = () => other.query(
        `SELECT (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces,
                (SELECT count(*) FROM interface_instances WHERE tenant_id = $1)::int AS flows,
                (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1)::int AS bindings`);
      const held = await otherRows();

      const { route, apps, flow, version, flows, cell } = await setup(runner, 'two');
      await flow('prod', 'North', [route.extract, route.load]);
      await flow('prod', 'South', [route.extract]);
      await flow('qa', 'Group', [route.qaExtract]);
      const copy = await version(apps.hub, 'Hub 2');
      const prod = copy.deployment('prod'), qa = copy.deployment('qa');
      assert.deepEqual(await flows(copy.id), [
        { environment: 'prod', name: 'North', lifecycle: 'proposed', companies: [], cells: [
          cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
        { environment: 'prod', name: 'South', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...route.extract, target_instance_id: prod })] },
        { environment: 'qa', name: 'Group', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...route.qaExtract, target_instance_id: qa })] },
      ]);
      await setCurrentTenant(runner, other.tenantId);
      assert.deepEqual(await otherRows(), held, 'the other space is untouched');
    });
  });
}

/** A flow attached to QA that reads its source in Prod: each side keeps its own deployment, mapped by id. */
async function betweenEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const { route, apps, flow, version, flows, cell } = await setup(runner, 'cross');
    const across = { ...route.qaExtract, source_instance_id: route.extract.source_instance_id };
    await flow('qa', 'Lab', [across]);
    const hub = await version(apps.hub, 'Hub 2');
    assert.deepEqual(await flows(hub.id), [
      { environment: 'qa', name: 'Lab', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...across, target_instance_id: hub.deployment('qa') })] }]);
    const source = await version(apps.source, 'Source 2');
    assert.deepEqual(await flows(source.id), [
      { environment: 'qa', name: 'Lab', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...across, source_instance_id: source.deployment('prod') })] }],
    'the source side is found in Prod, the flow stays attached to QA');
  });
}

/** A flow's own companies follow the companies the copied interface keeps; a flow left with none is not copied. */
async function flowCompanies() {
  await inRolledBackTransaction(async (runner) => {
    await withMultipleProductions(runner, async () => {
      const { route, query, apps, flow, version, flows, cell } = await setup(runner, 'companies');
      const company = async (name: string) => (await query(
        "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id::text", name))[0].id as string;
      const a = await company('Armor'), b = await company('Breizh');
      const serve = async (app: string, deployment: string, companies: string[]) => {
        for (const id of companies) {
          await query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', app, id);
          await query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', app, deployment, id);
        }
      };
      await serve(apps.source, route.extract.source_instance_id, [a, b]);
      await serve(apps.target, route.load.target_instance_id, [b]);
      await query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) SELECT $1, $2, unnest($3::uuid[])', route.id, [a, b]);
      await flow('prod', 'North', [route.extract], [a]);
      await flow('prod', 'South', [route.extract, route.load], [a, b].sort());

      const kept = await version(apps.source, 'Source 2');
      const extract = cell('extract', { ...route.extract, source_instance_id: kept.deployment('prod') });
      assert.deepEqual((await flows(kept.id)).map((row: any) => [row.name, row.companies, row.cells]), [
        ['North', [a], [extract]], ['South', [a, b].sort(), [extract]]]);

      const narrowed = await version(apps.source, 'Source 3', { copyCompanies: false, copyDepartments: false });
      assert.deepEqual((await flows(narrowed.id)).map((row: any) => [row.name, row.companies, row.cells]), [
        ['South', [b], [cell('extract', { ...route.extract, source_instance_id: narrowed.deployment('prod') })]]],
      'Armor is no company of the copy: North would serve Breizh, it is not copied');
    });
  });
}

/** The number of statements does not grow with the number of flows. */
async function statementsPerFlow() {
  const statements = async (count: number) => {
    let n = 0;
    await inRolledBackTransaction(async (runner) => {
      await withMultipleProductions(runner, async () => {
        const { route, apps, flow, version, flows } = await setup(runner, `count-${count}`);
        for (let i = 0; i < count; i++) await flow('prod', `Flow ${i}`, [route.extract]);
        const query = runner.query.bind(runner);
        runner.query = ((...args: Parameters<QueryRunner['query']>) => { n++; return query(...args); }) as QueryRunner['query'];
        try {
          const copy = await version(apps.hub, 'Hub 2');
          runner.query = query;
          assert.equal((await flows(copy.id)).length, count);
        } finally {
          runner.query = query;
        }
      });
    });
    return n;
  };
  assert.equal(await statements(30), await statements(1));
}

/** The flows the version wrote before for the route's Prod extract and load and QA load (`todayShape`). */
function todayFlows(route: Awaited<ReturnType<typeof setup>>['route'], copy: { deployment: (environment: string) => string }, cell: (leg: string, ends: Ends) => string, qa = true) {
  const prod = copy.deployment('prod');
  return [
    { environment: 'prod', name: null, lifecycle: 'proposed', companies: [], cells: [
      cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
    ...(qa ? [{ environment: 'qa', name: null, lifecycle: 'proposed', companies: [], cells: [cell('load', { ...route.qaLoad, source_instance_id: copy.deployment('qa') })] }] : []),
  ];
}

/** An interface named twice, then twice in two cases: two copies each time, as before, each with its own flows. */
async function sameInterfaceTwice() {
  await inRolledBackTransaction(async (runner) => {
    const { route, apps, legacy, version, flows, cell } = await setup(runner, 'twice');
    await legacy(route.extract);
    await legacy(route.load);
    for (const [name, interfaceIds] of [['Hub 2', [route.id, route.id]], ['Hub 3', [route.id, route.id.toUpperCase()]]] as const) {
      const copy = await version(apps.hub, name, { interfaceIds });
      assert.equal(copy.ids.length, 2, name);
      for (const id of copy.ids) assert.deepEqual(await flows(id), todayFlows(route, copy, cell, false), name);
    }
  });
}

/** Bindings an earlier writer left without a flow: the rows the version wrote before, beside the source's flows or without them. */
async function bindingsWithoutFlow() {
  await inRolledBackTransaction(async (runner) => {
    const { route, query, apps, legacy, version, flows, cell } = await setup(runner, 'no-flow');
    await legacy(route.extract);
    await legacy(route.load);
    await legacy(route.qaLoad);
    await query('UPDATE interface_bindings SET interface_instance_id = NULL WHERE tenant_id = $1 AND interface_id = $2', route.id);
    const beside = await version(apps.hub, 'Hub 2');
    assert.deepEqual(await flows(beside.id), todayFlows(route, beside, cell), 'the single flow of each attachment');
    await query('DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', route.id);
    const bare = await version(apps.hub, 'Hub 3');
    assert.deepEqual(await flows(bare.id), todayFlows(route, bare, cell), 'no flow in the source');
  });
}

/** The legs, bindings and flows of the copied interfaces are read once for all of them. */
async function readsPerInterface() {
  const reads = async (count: number) => {
    let n = 0;
    await inRolledBackTransaction(async (runner) => {
      const { tenantId, route, manager, apps, legacy, version, crud } = await setup(runner, `reads-${count}`);
      await legacy(route.extract);
      await legacy(route.load);
      const interfaceIds = [route.id];
      for (let i = 1; i < count; i++) interfaceIds.push((await crud.duplicate(route.id, tenantId, null, { manager, copyBindings: true })).id);
      const query = runner.query.bind(runner);
      runner.query = ((sql: string, ...rest: unknown[]) => {
        if (/\bFROM interface_(legs|bindings|instances)\b/.test(sql) && !/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) n++;
        return (query as (...args: unknown[]) => Promise<unknown>)(sql, ...rest);
      }) as QueryRunner['query'];
      try {
        assert.equal((await version(apps.hub, 'Hub 2', { interfaceIds })).ids.length, count);
      } finally {
        runner.query = query;
      }
    });
    return n;
  };
  const one = await reads(1);
  assert.ok(one > 0, 'the reads are counted');
  assert.equal(await reads(5), one);
}

/** A version asked from another space reads and writes nothing of this one. */
async function anotherSpace() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, route, query, apps, legacy, lifecycle, manager } = await setup(runner, 'space');
    await legacy(route.extract);
    const rows = () => query(
      `SELECT (SELECT count(*) FROM applications WHERE tenant_id = $1)::int AS applications,
              (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces,
              (SELECT count(*) FROM interface_instances WHERE tenant_id = $1)::int AS flows,
              (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1)::int AS bindings`);
    const held = await rows();
    const other = await seedTenant(runner, 'space-other');
    await assert.rejects(
      () => lifecycle.createVersion(apps.hub, { name: 'Hub 2', copyInstances: true, copyBindings: true, interfaceIds: [route.id] }, null, { manager, tenantId: other }),
      (error: any) => error.getStatus?.() === 404,
    );
    assert.deepEqual(await manager.query(
      `SELECT (SELECT count(*) FROM applications WHERE tenant_id = $1)::int AS applications,
              (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces`, [other]), [{ applications: 0, interfaces: 0 }]);
    await setCurrentTenant(runner, tenantId);
    assert.deepEqual(await rows(), held);
  });
}

void runSpecs('interface copies of an application version', [
  ['today: same rows and values as before', todayShape],
  ['a shared leg and a shared binding are copied private with their values', sharedLegAndBinding],
  ['two flows of one attachment stay apart; another space is untouched', twoFlowsOneAttachment],
  ['a flow between environments keeps each side by deployment', betweenEnvironments],
  ['a flow keeps the companies the copy keeps', flowCompanies],
  ['statements do not grow with the flows', statementsPerFlow],
  ['an interface named twice is copied twice', sameInterfaceTwice],
  ['bindings without a flow: the rows of before', bindingsWithoutFlow],
  ['legs, bindings and flows are read once for all the interfaces', readsPerInterface],
  ['another space reads and writes nothing', anotherSpace],
]);
