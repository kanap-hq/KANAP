// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { insert, prepareSharing, seed, SHARE } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readEffectiveBindings, readEffectiveLegs, readInterfacePaths, readInterfaceUsage } from '../interface-usage-read';
import { ENVIRONMENTS } from '../services/interfaces-base.service';
import { seedParallelRelays, seedTwoSites, withMultipleProductions } from './interface-usage-reference';

async function testSeparateSites() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    await withMultipleProductions(runner, async () => {
      await w.addSouth();
      await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [w.tenantId, [w.labNorth.load, w.labSouth.extract]]);
      const paths = await readInterfacePaths(runner.manager, w.tenantId, [w.labRoute.id]);
      for (const [site, expected] of [[w.labNorth.id, w.labNorth.extract], [w.labSouth.id, w.labSouth.load]]) {
        const path = paths.find((p) => p.id === site)!;
        assert.deepEqual(path.usages.map((u) => u.id), [expected]);
        assert.deepEqual([path.covered_legs, path.total_legs, path.continuity, path.provisional], [1, 3, 'incomplete', true]);
      }
      const qa = paths.find((p) => p.id === w.labQa.id)!;
      assert.deepEqual([qa.covered_legs, qa.total_legs, qa.continuity], [2, 3, 'continuous']);
      await runner.query("UPDATE interface_instances SET environment = 'dev' WHERE tenant_id = $1 AND id = $2", [w.tenantId, w.labQa.id]);
      const ordered = await readInterfacePaths(runner.manager, w.tenantId, [w.labRoute.id]);
      assert.deepEqual(ordered.map((p) => p.id), [w.labNorth.id, w.labSouth.id, w.labQa.id], 'catalogue order, then name');
    });
  });
}

async function testRelay() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedParallelRelays(runner, true);
    const read = async () => (await readInterfacePaths(runner.manager, w.tenantId, [w.movements.id]))[0];
    const full = await read();
    assert.deepEqual(full.usages.map((u) => u.leg_type), ['extract', 'transform', 'load']);
    assert.equal(full.continuity, 'continuous');
    await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.movement.transform, w.relayA]);
    assert.equal((await read()).continuity, 'discontinuous');
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.movement.transform]);
    const split = await read();
    assert.deepEqual([split.covered_legs, split.total_legs, split.continuity], [2, 3, 'discontinuous']);
    assert.deepEqual(split.usages.map((u) => u.leg_type), ['extract', 'load']);
    await runner.query('UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.movement.load, w.relayA]);
    assert.equal((await read()).continuity, 'continuous');
  });
}

async function testOwnership() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const { manager } = runner;
    const read = () => readInterfaceUsage(manager, w.tenantId, [w.via]);
    const before = await read();
    assert.equal(before.paths.length, 1, 'a parent with no usage does not establish presence');
    assert.deepEqual(before.legs.map((l) => l.id), [w.extract, w.transform, w.load]);
    const leg = before.legs[0];
    assert.deepEqual([leg.provenance, leg.trigger_type, leg.integration_pattern, leg.data_format, leg.job_name],
      ['shared', 'scheduled', 'etl_batch', 'json', null]);
    const privateCell = before.bindings[0];
    assert.deepEqual([privateCell.provenance, privateCell.leg_shared_leg_id, privateCell.shared_leg_id, privateCell.shared_config_id,
      privateCell.status, privateCell.env_notes], ['private', w.leg, null, null, 'old_status', 'Private']);
    await runner.query('UPDATE interface_connection_links SET interface_binding_id = NULL, shared_config_id = $2 WHERE tenant_id = $1',
      [w.tenantId, w.shared]);
    await runner.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
    await runner.query(`UPDATE interface_shared_configs
      SET source_endpoint = 'Queue', target_endpoint = 'Inbox', trigger_details = 'Night', env_job_name = 'Job',
          authentication_mode = 'key', monitoring_url = 'monitor', env_notes = 'Shared', status = 'technical',
          integration_tool_application_id = $3 WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.shared, w.target]);
    const { paths, bindings } = await read();
    assert.equal(bindings.length, 2, 'two links never repeat an extraction');
    const usage = paths[0].usages[0];
    assert.deepEqual([usage.status, paths[0].lifecycle, paths[0].interface_lifecycle], ['technical', 'active', 'old_lifecycle']);
    assert.deepEqual([usage.source_endpoint, usage.target_endpoint, usage.trigger_details, usage.env_job_name,
      usage.authentication_mode, usage.monitoring_url, usage.env_notes], ['Queue', 'Inbox', 'Night', 'Job', 'key', 'monitor', 'Shared']);
    assert.deepEqual([usage.integration_tool_application_id, usage.target_application_id], [w.target, w.hub]);
    assert.deepEqual(paths[0].used_environments, ['prod', 'qa']);
    await runner.query('UPDATE interface_shared_configs SET env_notes = NULL WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.shared]);
    assert.equal((await readEffectiveBindings(manager, w.tenantId, [w.via]))[0].env_notes, null);
    await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.last, w.sourceDeployment]);
    assert.ok((await read()).paths[0].anomalies.includes('invalid_target_application'));
  });
}

async function testHistorical() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner);
    const { manager } = runner;
    assert.deepEqual(await readInterfaceUsage(manager, w.tenantId, []), { bindings: [], legs: [], paths: [] });
    assert.deepEqual(await readEffectiveLegs(manager, w.tenantId, [w.empty]), []);
    const { bindings, paths } = await readInterfaceUsage(manager, w.tenantId, [w.direct]);
    assert.equal(paths.length, 0);
    const [binding] = bindings;
    assert.deepEqual([binding.id, binding.interface_instance_id, binding.environment], [w.directBinding, null, 'old_env']);
    assert.deepEqual([binding.cross_environment, binding.outside_interface_instance_environment], [false, null]);
    assert.ok(binding.anomalies.includes('missing_interface_instance'));
    assert.ok(binding.anomalies.includes('unknown_environment'));
    const parent = await insert(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      VALUES ($1,$2,'qa','active')`, [w.tenantId, w.via]);
    await runner.query(`UPDATE interface_bindings SET environment = 'qa', interface_instance_id = $3
      WHERE tenant_id = $1 AND interface_id = $2`, [w.tenantId, w.via, parent]);
    await runner.query("UPDATE app_instances SET environment = 'old_env' WHERE tenant_id = $1 AND id = $2",
      [w.tenantId, w.sourceDeployment]);
    const [path] = await readInterfacePaths(manager, w.tenantId, [w.via]);
    const [unknown] = path.usages;
    assert.deepEqual([unknown.source_environment, unknown.cross_environment, unknown.outside_interface_instance_environment],
      ['old_env', null, null]);
    assert.deepEqual(path.used_environments, ['prod', 'qa']);
    assert.equal(path.cross_environment, true, 'a known crossing still counts');
    assert.equal(path.outside_interface_instance_environment, true);
  });
}

async function testDefinitionAndRoles() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const relay = await insert(runner, "INSERT INTO applications (tenant_id, name) VALUES ($1, 'Second relay')", [w.tenantId]);
    const deployment = await insert(runner, "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1,$2,'qa')",
      [w.tenantId, relay]);
    await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.first, deployment]);
    const usage = async () => (await readEffectiveBindings(runner.manager, w.tenantId, [w.via]))[0];
    assert.ok((await usage()).anomalies.includes('invalid_target_application'), 'undeclared relay');
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1,$2,$3)',
      [w.tenantId, w.via, relay]);
    assert.deepEqual((await usage()).anomalies, ['invalid_definition'], 'a private cell still needs the declared relay of its shared leg');
    await runner.query("UPDATE interface_legs SET from_role = 'target' WHERE tenant_id = $1 AND id = $2", [w.tenantId, w.extract]);
    assert.ok((await usage()).anomalies.includes('invalid_roles'));
  });
}

/** One direct and one middleware interface per physical pair, each with the six distinct purposes. */
async function testEnvironmentMatrix() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seed(runner);
    const { manager } = runner;
    const tenant_id = w.tenantId;
    const apps = [w.source, w.hub, w.target];
    const deployments = apps.flatMap((application_id) => ENVIRONMENTS.map((environment) =>
      ({ id: randomUUID(), tenant_id, application_id, environment, name: 'Matrix' })));
    await manager.insert('app_instances', deployments);
    const at = (application: string, env: string) => deployments.find((d) => d.application_id === application && d.environment === env)!.id;
    const interfaces = [];
    const middleware = [];
    const legs = [];
    const parents = [];
    const bindings = [];
    for (const source of ENVIRONMENTS) for (const target of ENVIRONMENTS) {
      for (const route of ['direct', 'via_middleware']) {
        const interface_id = randomUUID();
        interfaces.push({ id: interface_id, tenant_id, name: `${route} ${source} ${target}`, integration_route_type: route,
          source_application_id: w.source, target_application_id: w.target, data_category: 'data', business_purpose: 'Exchange' });
        if (route !== 'direct') middleware.push({ tenant_id, interface_id, application_id: w.hub });
        const paths = ENVIRONMENTS.map((environment) => ({ id: randomUUID(), tenant_id, interface_id, environment, lifecycle: 'active' }));
        parents.push(...paths);
        const steps = route === 'direct' ? [['direct', 'source', 'target', w.source, w.target]] : [
          ['extract', 'source', 'middleware', w.source, w.hub], ['transform', 'middleware', 'middleware', w.hub, w.hub],
          ['load', 'middleware', 'target', w.hub, w.target],
        ];
        for (const [order_index, [leg_type, from_role, to_role, from, to]] of steps.entries()) {
          const interface_leg_id = randomUUID();
          legs.push({ tenant_id, interface_id, id: interface_leg_id, order_index, leg_type, from_role, to_role,
            trigger_type: 'schedule', data_format: 'csv', integration_pattern: 'batch' });
          for (const path of paths) bindings.push({ tenant_id, interface_id, interface_leg_id,
            interface_instance_id: path.id, environment: path.environment, source_instance_id: at(from, source), target_instance_id: at(to, target) });
        }
      }
    }
    await manager.insert('interfaces', interfaces);
    await manager.insert('interface_middleware_applications', middleware);
    await manager.insert('interface_legs', legs);
    await manager.insert('interface_instances', parents);
    await manager.insert('interface_bindings', bindings);
    const all = await readEffectiveBindings(manager, tenant_id, interfaces.map((i) => i.id));
    for (const type of ['direct', 'extract', 'transform', 'load']) {
      const usages = all.filter((u) => u.leg_type === type);
      assert.equal(usages.length, 216);
      assert.equal(usages.filter((u) => u.cross_environment).length, 180);
      assert.equal(usages.filter((u) => u.outside_interface_instance_environment).length, 210);
      assert.equal(usages.filter((u) => !u.cross_environment && u.outside_interface_instance_environment).length, 30);
      for (const usage of usages) {
        assert.equal(usage.cross_environment, usage.source_environment !== usage.target_environment);
        assert.equal(usage.outside_interface_instance_environment,
          usage.source_environment !== usage.environment || usage.target_environment !== usage.environment);
      }
    }
  });
}

void runSpecs('Effective interface usages', [
  ['two production sites never complete each other', testSeparateSites],
  ['a documented transformation alone connects distinct relays', testRelay],
  ['definitions and technical configuration have independent ownership', testOwnership],
  ['historical rows keep their unknown environments and their missing parents', testHistorical],
  ['business sides, declared relays and the definition all constrain a private cell', testDefinitionAndRoles],
  ['the six environments in each position give 216 triples per leg type', testEnvironmentMatrix],
]);
