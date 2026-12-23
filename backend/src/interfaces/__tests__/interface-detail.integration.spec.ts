// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { InterfaceBindingsController } from '../../interface-bindings/interface-bindings.controller';
import { insert, prepareSharing, reject, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesService } from '../services/interfaces.service';
import { services } from './interface-instance.fixtures';
import { seedFork, seedMixedEnvironments, seedParallelRelays, seedSelectiveRoutes, seedTwoSites } from './interface-usage-reference';

const query = { include: 'instances,legs,environment_coverage,relations' };
const ids = (rows: { id: string }[]) => rows.map((row) => row.id).sort();

function readers(runner: QueryRunner, tenantId: string) {
  const { manager } = runner;
  const { crud, management, bindings } = services(manager);
  const interfaces = new InterfacesService(undefined!, crud, management, undefined!);
  const usageReader = { tenantId, userId: randomUUID(), permissions: { applications: 'reader' } };
  const opts = { manager, usageReader };
  return {
    opts, interfaces, bindings,
    detail: (id: string) => interfaces.get(id, query, opts),
    controller: new InterfacesController(interfaces, undefined!, undefined!, undefined!, runner.connection),
    bindingController: new InterfaceBindingsController(bindings),
  };
}

/** Where a job runs is said by the instances of an interface, not by the public list of its bindings. */
// The detail alone gives the job of a usage: its place, and its name and format as the Instances tab reads them.
const withoutJob = ({ job_runner_instance_id, job_runner_asset_id, effective_job_name, data_format, result_name, ...usage }: Record<string, unknown>) => usage;

async function historicalContract() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const { opts, detail, controller, bindingController, interfaces, bindings } = readers(runner, w.tenantId);
    const { id } = w.labRoute;
    await runner.query("UPDATE interface_shared_configs SET status = 'technical', env_notes = 'Shared' WHERE tenant_id = $1 AND id = $2",
      [w.tenantId, w.common]);
    const ctx = { ...opts.usageReader, manager: runner.manager, userRoles: [] };
    const external = { ...query, usageReader: ctx, context: { environment: 'qa', interface_leg_id: w.labRoute.extract } };
    const req = { queryRunner: runner, user: { sub: ctx.userId }, tenant: { id: w.tenantId },
      query: external, body: external, headers: { 'x-usage-reader': 'true' } };
    const legacy = await interfaces.get(id, { include: 'legs,environment_coverage,relations' }, { manager: runner.manager });
    const base = await controller.get('int-31-lab', { include: 'relations' }, ctx);
    assert.deepEqual(base, await interfaces.get(id, { include: 'relations' }, { manager: runner.manager }));
    assert.ok(!('instances' in base || 'usage_count' in base || 'application_company_ids' in base));
    assert.deepEqual(legacy.environment_coverage, { total_legs: 3, environments: [
      { environment: 'prod', linked_legs: 2 }, { environment: 'qa', linked_legs: 2 },
    ] });
    assert.ok(!('instances' in legacy || 'usage_count' in legacy));
    assert.deepEqual((await controller.listLegs(id, ctx)).items, legacy.legs);
    assert.deepEqual(Object.keys(legacy.legs[0]).sort(), [
      'id', 'tenant_id', 'interface_id', 'leg_type', 'from_role', 'to_role', 'order_index', 'trigger_type',
      'data_format', 'integration_pattern', 'job_name', 'created_at', 'updated_at',
    ].sort());
    assert.equal(legacy.legs[0].data_format, 'csv');
    const listed = await bindingController.list(id, req);
    assert.equal(listed.items.length, 4);
    const first = listed.items[0];
    assert.deepEqual([first.status, first.env_notes, first.source_endpoint], ['technical', 'Shared', null]);
    assert.deepEqual(Object.keys(first).sort(), [
      'id', 'interface_id', 'interface_leg_id', 'leg_type', 'order_index', 'environment', 'source_instance_id', 'target_instance_id',
      'status', 'source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'authentication_mode', 'monitoring_url',
      'env_notes', 'integration_tool_application_id', 'created_at', 'updated_at', 'source_application_id', 'target_application_id',
      'source_deployment', 'target_deployment', 'out_of_rule', 'out_of_rule_sides',
    ].sort());
    const publicChoices = await bindingController.deploymentChoices(id, req);
    if (!('items' in publicChoices)) assert.fail('without a context, the historical choices');
    assert.deepEqual(publicChoices.items.map((row) => row.environment), ['prod', 'qa']);
    assert.deepEqual(Object.keys(publicChoices.items[0]).sort(), ['environment', 'middleware', 'source', 'target']);

    const full = await controller.get('int-31-lab', external, ctx);
    assert.deepEqual(full, await detail('INT-31'));
    assert.deepEqual(full.environment_coverage.environments, legacy.environment_coverage.environments);
    assert.deepEqual([full.interface_instance_count, full.usage_count, full.configuration_count, full.shared_leg_count], [2, 4, 3, 1]);
    // The detail with a reader carries the local route of each leg; the list of legs leaves it out.
    const route = ['flow_label', 'source_application_id', 'target_application_id', 'from_relay_id', 'to_relay_id', 'sources_confirmed'];
    assert.ok(full.legs.every((leg: object) => route.every((field) => field in leg)));
    // The record page asks for the legs without the instances, and reads the applications of each input and output there.
    assert.deepEqual((await controller.get(id, { include: 'relations,legs' }, ctx)).legs, full.legs);
    const withoutRoute = (leg: object) => Object.fromEntries(Object.entries(leg).filter(([field]) => !route.includes(field)));
    assert.deepEqual((await interfaces.listLegs(id, opts)).items, full.legs.map(withoutRoute));
    const qa = full.instances[1];
    assert.deepEqual([qa.id, qa.used_environments, qa.cross_environment, qa.outside_interface_instance_environment],
      [w.labQa.id, ['prod', 'qa'], true, true]);
    const [extraction, load] = qa.usages;
    assert.deepEqual([extraction.provenance, extraction.status, extraction.source_application_name,
      extraction.target_application_name, extraction.target_deployment.id, extraction.cross_environment,
      extraction.outside_interface_instance_environment], ['shared', 'technical', 'Patient records', 'Hub', w.hubProd, false, true]);
    assert.deepEqual([load.provenance, load.source_environment, load.target_environment], ['private', 'prod', 'qa']);
    assert.deepEqual((await bindings.list(id, opts)).items, [...full.instances[0].usages, ...qa.usages].map(withoutJob));
  });
}

async function twoSites() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedTwoSites(runner);
    const { opts, detail, bindings } = readers(runner, w.tenantId);
    {
      await w.addSouth();
      // A company of the source only is outside this interface's common scope.
      await runner.query(`WITH extra AS (
        INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'West', 'FR', 'Brest') RETURNING tenant_id, id
      ) INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT tenant_id, $2, id FROM extra`,
      [w.tenantId, w.records]);
      const lab = await detail(w.labRoute.id);
      const pharmacy = await detail(w.pharmacyRoute.id);
      assert.deepEqual(lab.application_company_ids, { source: [w.north, w.south], target: [w.north, w.south] });
      assert.deepEqual([lab.environment_count, lab.interface_instance_count, lab.usage_count, lab.configuration_count],
        [2, 3, 6, 6]);
      assert.deepEqual([pharmacy.environment_count, pharmacy.interface_instance_count, pharmacy.usage_count,
        pharmacy.configuration_count, pharmacy.shared_leg_count], [1, 2, 4, 3, 2]);
      for (const path of lab.instances) {
        assert.deepEqual([path.covered_legs, path.total_legs, path.continuity], [2, 2, 'continuous']);
      }
      const qa = lab.instances[2].usages[0];
      assert.deepEqual([qa.leg_shared_leg_id, qa.provenance, qa.shared_config_id], [w.extract, 'private', null]);
      const context = { interface_leg_id: w.labRoute.extract, environment: 'prod', interface_instance_id: w.labNorth.id };
      const choices = await bindings.deploymentChoices(w.labRoute.id, { ...opts, context });
      assert.deepEqual(ids(choices.configurations), [w.northExtract]);
      assert.deepEqual([choices.configurations[0].usage_count, choices.configurations[0].interface_count], [2, 2]);
      assert.deepEqual(choices.source[0].companies.map((c) => c.name), ['North']);
      assert.deepEqual([choices.source.length, choices.suggested_source_deployment_id], [1, choices.source[0].id]);
      assert.deepEqual(choices.target.map((d) => d.application_name), ['Hub']);
      await assert.rejects(bindings.deploymentChoices(w.labRoute.id, { ...opts, context: { ...context, company_id: w.south } }),
        NotFoundException);
      await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
        [w.tenantId, [w.labNorth.load, w.labSouth.extract]]);
      // The readers check the partial paths. Here only the shape of the service response.
      const partial = await detail(w.labRoute.id);
      const [north, south] = partial.instances;
      assert.deepEqual([north.effective_company_ids, south.effective_company_ids], [[w.north], [w.south]]);
      assert.deepEqual(partial.environment_coverage.instances, partial.instances.map((p: typeof north) => ({
        interface_instance_id: p.id, environment: p.environment, covered_legs: p.covered_legs, total_legs: p.total_legs,
        continuity: p.continuity })));
    }
  });
}

async function mixedChoices() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedMixedEnvironments(runner);
    const { bindings, detail, opts } = readers(runner, w.tenantId);
    const context = { environment: 'qa', interface_instance_id: w.labQa.id, interface_leg_id: w.labRoute.extract };
    const choices = await bindings.deploymentChoices(w.labRoute.id, { ...opts, context });
    assert.deepEqual(choices.conflicts, [{ side: 'target', code: 'path_conflict' }]);
    assert.deepEqual(choices.configurations, []);
    const all = await bindings.deploymentChoices(w.labRoute.id, { ...opts, context: {
      ...context, source_environment: 'all', target_environment: 'all',
    } });
    assert.deepEqual(ids(all.target), [w.hubProd]);
    assert.deepEqual([all.suggested_source_deployment_id, all.suggested_target_deployment_id], [null, null]);
    assert.deepEqual(all.configurations.map((c) => [c.id, c.usage_count, c.interface_instance_count, c.environments]),
      [[w.common, 2, 2, ['prod', 'qa']]]);
    const direct = await detail(w.direct);
    const dev = { environment: 'dev', interface_leg_id: direct.legs[0].id, interface_instance_id: w.dev };
    const local = await bindings.deploymentChoices(w.direct, { ...opts, context: dev });
    assert.deepEqual(local.source, []);
    const mixed = await bindings.deploymentChoices(w.direct, { ...opts, context: { ...dev, source_environment: 'all' } });
    assert.deepEqual([mixed.source[0].environment, mixed.target[0].environment, mixed.suggested_source_deployment_id],
      ['prod', 'dev', null]);
    await assert.rejects(bindings.deploymentChoices(w.direct, { ...opts, context: { ...dev, environment: 'all' } }), BadRequestException);
  });
}

async function privateAndUnused() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const { opts, bindings } = readers(runner, w.tenantId);
    const context = { environment: 'prod', interface_leg_id: w.extract, target_environment: 'qa' };
    const choices = async () => (await bindings.deploymentChoices(w.via, { ...opts, context })).configurations;
    assert.deepEqual(await choices(), [], 'unused configurations stay in inventory only');
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, interface_instance_id,
      environment, source_instance_id, target_instance_id, shared_config_id, status)
      VALUES ($1,$2,$3,$4,'qa',$5,$6,$7,'active')`,
    [w.tenantId, w.via, w.extract, w.qa, w.sourceDeployment, w.hubDeployment, w.shared]);
    assert.deepEqual(ids(await choices()), [w.shared]);
    const current = await bindings.deploymentChoices(w.via, { ...opts,
      context: { ...context, environment: 'qa', source_environment: 'prod', interface_instance_id: w.qa } });
    assert.deepEqual(current.configurations, [], 'the only usage is the instance being edited');
    await runner.query(`UPDATE interface_legs SET shared_leg_id = NULL, trigger_type = 'schedule',
      integration_pattern = 'batch', data_format = 'csv' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.extract]);
    assert.deepEqual(await choices(), [], 'the treatment does not produce the format expected by this leg');
    await runner.query("UPDATE interface_legs SET data_format = 'json' WHERE tenant_id = $1 AND id = $2", [w.tenantId, w.extract]);
    const privateLeg = await choices();
    assert.deepEqual(ids(privateLeg), [w.shared]);
    assert.ok(privateLeg.every((c) => c.requires_definition));
    const relay = await insert(runner, "INSERT INTO applications (tenant_id, name) VALUES ($1, 'Second relay')", [w.tenantId]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1,$2,$3)',
      [w.tenantId, w.via, relay]);
    await runner.query(`WITH d AS (INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1,$3,'qa') RETURNING id)
      UPDATE interface_bindings SET target_instance_id = (SELECT id FROM d) WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.first, relay]);
    assert.deepEqual(await choices(), [], 'an incompatible private cell blocks attachment of the whole definition');
    const replacing = await bindings.deploymentChoices(w.via, { ...opts, context: { ...context, interface_instance_id: w.prod } });
    assert.deepEqual(ids(replacing.configurations), ids(privateLeg), 'the cell being replaced does not block its replacement');
  });
}

async function relays() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedParallelRelays(runner, true);
    const { bindings, opts, detail } = readers(runner, w.tenantId);
    const context = { interface_leg_id: w.movements.transform, environment: 'prod' };
    const free = await bindings.deploymentChoices(w.movements.id, { ...opts, context });
    assert.deepEqual(ids(free.source), [w.relayA, w.relayB].sort());
    assert.deepEqual([free.suggested_source_deployment_id, free.suggested_target_deployment_id], [null, null]);
    const forced = await bindings.deploymentChoices(w.movements.id, { ...opts,
      context: { ...context, interface_instance_id: w.movement.id } });
    assert.deepEqual([ids(forced.source), ids(forced.target)], [[w.relayA], [w.relayB]]);
    assert.deepEqual([forced.suggested_source_deployment_id, forced.suggested_target_deployment_id], [w.relayA, w.relayB]);
    const [movement] = (await detail(w.movements.id)).instances;
    assert.deepEqual([movement.usages[1].source_application_name, movement.usages[1].target_application_name,
      movement.usages[1].integration_tool_application_name], ['Hub A', 'Hub B', 'Scheduler']);
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.movement.transform]);
    assert.equal((await detail(w.movements.id)).instances[0].continuity, 'discontinuous');
    const repair = await bindings.deploymentChoices(w.movements.id, { ...opts,
      context: { ...context, interface_instance_id: w.movement.id, interface_leg_id: w.movements.load } });
    assert.deepEqual(ids(repair.source), [w.relayA]);
  });
}

async function routes() {
  await inRolledBackTransaction(async (runner) => {
    const w = await seedSelectiveRoutes(runner);
    const { detail } = readers(runner, w.tenantId);
    const selected = await detail(w.bPharmacy.id);
    assert.deepEqual([selected.interface_instance_count, selected.instances[0].environment], [1, 'qa']);
    for (const side of ['extract', 'load'] as const) {
      const fork = await seedFork(runner, side);
      const { bindings, opts } = readers(runner, fork.tenantId);
      const options = await bindings.deploymentChoices(fork.second.id, { ...opts,
        context: { interface_leg_id: fork.second[side], environment: 'prod', interface_instance_id: fork.right.id } });
      assert.deepEqual(options.configurations.map((c) => [c.id, c.usage_count, c.environments]), [[fork.common, 2, ['prod']]]);
    }
  });
}

async function access() {
  await inRolledBackTransaction(async (runner) => {
    const foreign = await seedMixedEnvironments(runner);
    const w = await seedTwoSites(runner);
    const { opts, controller, bindingController, bindings, interfaces } = readers(runner, w.tenantId);
    const { id } = w.labRoute;
    const context = { interface_leg_id: w.labRoute.extract, environment: 'prod' };
    const { tenantId } = w;
    const contributor = await seedPerson(runner, tenantId, { first: 'Evan', last: 'Lee' },
      { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
    const ctx = { ...opts.usageReader, userId: contributor.id, userRoles: [], manager: runner.manager };
    const req = { queryRunner: runner, user: { sub: ctx.userId }, tenant: { id: tenantId } };
    await assert.rejects(controller.get(id, query, ctx), ForbiddenException);
    await assert.rejects(controller.listLegs(id, ctx), ForbiddenException);
    await assert.rejects(bindingController.list(id, req), ForbiddenException);
    await assert.rejects(bindingController.deploymentChoices(id, req), ForbiddenException);
    for (const usageReader of [ctx, { ...ctx, isAdmin: true, tenantId: foreign.tenantId },
      { ...opts.usageReader, permissions: { infrastructure: 'admin' } }]) {
      const accessOpts = { manager: runner.manager, usageReader };
      await assert.rejects(interfaces.get(id, query, accessOpts), ForbiddenException);
      await assert.rejects(interfaces.listLegs(id, accessOpts), ForbiddenException);
      await assert.rejects(bindings.list(id, accessOpts), ForbiddenException);
      await assert.rejects(bindings.deploymentChoices(id, { ...accessOpts, context }), ForbiddenException);
    }
    await assert.rejects(interfaces.get(foreign.labRoute.id, query, opts), NotFoundException);
    // A leg or an instance of another interface is a malformed context; a company outside it is not found.
    for (const wrong of [{ interface_leg_id: foreign.labRoute.extract }, { interface_leg_id: w.pharmacyRoute.extract },
      { interface_instance_id: foreign.labProd.id }, { interface_instance_id: w.pharmacyNorth.id }]) {
      await assert.rejects(bindings.deploymentChoices(id, { ...opts, context: { ...context, ...wrong } }), BadRequestException);
    }
    await assert.rejects(bindings.deploymentChoices(id, { ...opts, context: { ...context, company_id: randomUUID() } }), NotFoundException);
    await assert.rejects(bindings.deploymentChoices(id, { ...opts,
      context: { ...context, interface_instance_id: w.labQa.id } }), BadRequestException);
  });
}

async function historicalOrphans() {
  await inRolledBackTransaction(async (runner) => {
    const w = await prepareSharing(runner);
    const other = await prepareSharing(runner);
    await setTenant(runner, w.tenantId);
    const { bindings, interfaces, opts } = readers(runner, w.tenantId);
    const admin = { manager: runner.manager, usageReader: { ...opts.usageReader, isAdmin: true } };
    const sql = 'UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2';
    const args = [w.tenantId, w.first, other.sourceDeployment];
    await runner.query('SAVEPOINT missing_deployment');
    try {
      await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_source');
      await runner.query(sql, args);
      assert.deepEqual(ids((await bindings.list(w.via, { manager: runner.manager })).items), [w.last]);
      const full = await interfaces.get(w.via, query, admin);
      const listed = await bindings.list(w.via, admin);
      assert.deepEqual(listed.items, full.instances[0].usages.map(withoutJob));
      assert.ok(full.instances[0].usages.some((u: any) => u.env_job_name === null && u.effective_job_name === 'Night' && u.data_format === 'old_format'),
        'the job of the leg by default');
      assert.ok(!JSON.stringify(full).includes(other.sourceDeployment));
      const first = full.instances[0].usages[0];
      assert.equal(first.source_instance_id, null);
      assert.ok(first.anomalies.includes('missing_source_deployment'));
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT missing_deployment');
      await runner.query('RELEASE SAVEPOINT missing_deployment');
    }
    await reject(runner, sql, args);
    await runner.query('SAVEPOINT missing_application');
    try {
      await runner.query('ALTER TABLE app_instances DROP CONSTRAINT fk_app_instances_application');
      await runner.query('UPDATE app_instances SET application_id = $3 WHERE tenant_id = $1 AND id = $2',
        [w.tenantId, w.sourceDeployment, other.source]);
      const [row] = (await bindings.list(w.via, { manager: runner.manager })).items;
      assert.deepEqual([row.id, row.source_instance_id, row.source_deployment?.id, row.source_application_id],
        [w.first, w.sourceDeployment, w.sourceDeployment, null], 'the deployment stays, its unknown application does not');
      assert.ok(!JSON.stringify(row).includes(other.source));
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT missing_application');
      await runner.query('RELEASE SAVEPOINT missing_application');
    }
    const full = await interfaces.get(w.via, query, admin);
    assert.deepEqual(ids(full.instances[0].usages).sort(), [w.first, w.last].sort());
    const listed = await bindings.list(w.via, { manager: runner.manager });
    assert.equal(listed.items[0].id, w.first);
    assert.equal(listed.items[0].status, 'old_status');
  });
}

void runSpecs('Interface details', [
  ['controllers keep the historical projection and effective values', historicalContract],
  ['separate coverage, local companies and suggestions on two production paths', twoSites],
  ['widen either deployment search without selecting an outside deployment', mixedChoices],
  ['unused configurations and whole-leg compatibility', privateAndUnused],
  ['a documented transfer constrains both relays independently of its tool', relays],
  ['selective paths and sharing at either end', routes],
  ['scopes, contributors and tenant isolation', access],
  ['an orphan is diagnosed without exposing the foreign key or inventing a parent', historicalOrphans],
]);
