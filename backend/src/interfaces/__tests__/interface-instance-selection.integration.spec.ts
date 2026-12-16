// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import {
  hasInterfaceInstanceFilter, interfaceInstanceSelectionSql, parseInterfaceInstanceSelection, readInterfaceInstanceSelection,
  type InterfaceInstanceSelection, type InterfaceInstanceSelectionInput, type SelectedInterfaceInstance,
} from '../interface-instance-selection';
import { readEffectiveBindings } from '../interface-usage-read';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { seedMixedEnvironments, seedParallelRelays, seedTwoSites, withMultipleProductions } from './interface-usage-reference';

function sameIds(actual: string[], expected: string[]) {
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

/** A consumer that pages interfaces and keeps those with a selected instance. */
async function pagedInterfaces(mg: EntityManager, tenantId: string, selection: InterfaceInstanceSelection): Promise<string[]> {
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT i.id FROM interfaces i
      WHERE i.tenant_id = $1
        AND i.id IN (SELECT sel.interface_id FROM (${interfaceInstanceSelectionSql('$1', selection, bind)}) sel)
      ORDER BY i.name, i.id LIMIT ${bind(50)} OFFSET ${bind(0)}`,
    params,
  );
  return rows.map((row) => row.id);
}

/** The instances the SQL of the rule keeps: the writing the joined readers use, next to the one applied in code. */
async function sqlInstances(mg: EntityManager, tenantId: string, selection: InterfaceInstanceSelection): Promise<string[]> {
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const rows: Array<{ interface_instance_id: string }> = await mg.query(
    `SELECT sel.interface_instance_id FROM (${interfaceInstanceSelectionSql('$1', selection, bind)}) sel`, params);
  return rows.map((row) => row.interface_instance_id);
}

/** Both writings of the rule, in code and in SQL, give the same instances and interfaces. */
function checker(runner: QueryRunner, tenantId: string) {
  return async (input: InterfaceInstanceSelectionInput, paths: string[], interfaces?: string[]) => {
    const selection = parseInterfaceInstanceSelection(input);
    const rows = await readInterfaceInstanceSelection(runner.manager, tenantId, selection);
    sameIds(rows.map((row) => row.interface_instance_id), paths);
    sameIds(await sqlInstances(runner.manager, tenantId, selection), paths);
    sameIds(await pagedInterfaces(runner.manager, tenantId, selection),
      interfaces ?? [...new Set(rows.map((row) => row.interface_id))]);
    return rows;
  };
}

async function deploy(runner: QueryRunner, tenantId: string, applicationId: string, environment: string): Promise<string> {
  const [row] = await runner.query(
    `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id`,
    [tenantId, applicationId, environment]);
  return row.id;
}

async function addPath(runner: QueryRunner, tenantId: string, interfaceId: string, environment: string,
  usages: Array<[leg: string, source: string, target: string]>): Promise<string> {
  const [{ id }] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1, $2, $3, 'active') RETURNING id`, [tenantId, interfaceId, environment]);
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
      environment, source_instance_id, target_instance_id, status)
    SELECT $1, $2, $3, u.leg, $4, u.source, u.target, 'active'
      FROM unnest($5::uuid[], $6::uuid[], $7::uuid[]) u(leg, source, target)`,
  [tenantId, interfaceId, id, environment, ...[0, 1, 2].map((at) => usages.map((u) => u[at]))]);
  return id;
}

function rejects(input: InterfaceInstanceSelectionInput) {
  assert.throws(() => parseInterfaceInstanceSelection(input), BadRequestException, JSON.stringify(input));
}

async function validation() {
  rejects({ environment: 'production' });
  rejects({ used_environment: 'all' });
  rejects({ environment: 'prod', exclude_environment: 'PROD' });
  rejects({ cross_source_environment: 'qa', cross_target_environment: 'qa' });
  rejects({ app_instance_role: 'source' });
  rejects({ application_id: 'APP-4' });
  rejects({ cross_environment: 'yes' });
  assert.equal(parseInterfaceInstanceSelection({}).environment, null);
  assert.equal(parseInterfaceInstanceSelection({ environment: 'all', exclude_environment: 'prod' }).excludeEnvironment, 'prod');
  assert.equal(hasInterfaceInstanceFilter(parseInterfaceInstanceSelection({ environment: 'all' })), false);
  assert.equal(hasInterfaceInstanceFilter(parseInterfaceInstanceSelection({ environment: ' QA ' })), true);
}

/** § 2.4: the six selections, production used outside production, then the witnesses. */
async function mixedEnvironments(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const check = checker(runner, w.tenantId);
  const routes = [w.labRoute.id, w.pharmacyRoute.id, w.direct];
  const bindings = await readEffectiveBindings(runner.manager, w.tenantId, routes);
  const table = async (input: InterfaceInstanceSelectionInput, paths: string[], counts: number[]) => {
    const rows = await check(input, paths);
    const kept = new Set(rows.map((row) => row.interface_instance_id));
    const usages = bindings.filter((b) => kept.has(b.interface_instance_id!));
    assert.deepEqual([kept.size, new Set(rows.map((row) => row.interface_id)).size, usages.length,
      new Set(usages.map((b) => b.configuration_key)).size], counts, JSON.stringify(input));
  };
  const qa = [w.labQa.id, w.pharmacyQa.id];
  await table({ environment: 'prod' }, [w.labProd.id], [1, 1, 2, 2]);
  await table({ environment: 'qa' }, qa, [2, 2, 4, 4]);
  await table({ environment: 'qa', used_environment: 'prod' }, qa, [2, 2, 4, 4]);
  await table({ environment: 'all', used_environment: 'prod' }, [w.labProd.id, ...qa, w.dev], [4, 3, 7, 6]);
  await table({ app_instance_id: w.hubProd }, [w.labProd.id, ...qa], [3, 2, 6, 5]);
  await table({ outside_interface_instance_environment: true }, [...qa, w.dev], [3, 3, 5, 5]);
  await check({ environment: 'all', used_environment: 'prod', exclude_environment: 'prod' }, [...qa, w.dev]);

  // Witnesses: a homogeneous QA path, and a test path whose two crossings, qa → prod then prod → test, are distinct usages.
  const [direct] = await runner.query(`SELECT i.source_application_id AS erp, i.target_application_id AS warehouse, l.id AS leg
    FROM interfaces i JOIN interface_legs l ON l.tenant_id = i.tenant_id AND l.interface_id = i.id
    WHERE i.tenant_id = $1 AND i.id = $2`, [w.tenantId, w.direct]);
  const homogeneous = await addPath(runner, w.tenantId, w.direct, 'qa', [[direct.leg,
    await deploy(runner, w.tenantId, direct.erp, 'qa'), await deploy(runner, w.tenantId, direct.warehouse, 'qa')]]);
  const test = await addPath(runner, w.tenantId, w.pharmacyRoute.id, 'test', [[w.pharmacyRoute.extract, w.sourceQa, w.hubProd],
    [w.pharmacyRoute.load, w.hubProd, await deploy(runner, w.tenantId, w.pharmacy, 'test')]]);
  await check({ environment: 'qa' }, [...qa, homogeneous]);
  await check({ environment: 'qa', used_environment: 'prod' }, qa);
  await check({ cross_environment: 'true' }, [w.labQa.id, w.pharmacyQa.id, w.dev, test]);
  await check({ cross_source_environment: 'qa', cross_target_environment: 'prod' }, [w.pharmacyQa.id, test]);
  await check({ cross_source_environment: 'prod', cross_target_environment: 'test' }, [test]);
  await check({ cross_source_environment: 'qa', cross_target_environment: 'test' }, []);

  // A historical usage whose target deployment no longer resolves keeps its known end, and only that one.
  const [{ source_instance_id: erpProd }] = await runner.query(
    `SELECT source_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.inventory]);
  const missing = randomUUID();
  await runner.query('SAVEPOINT missing_deployment');
  try {
    await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_target');
    await runner.query('UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.inventory, missing]);
    await check({ environment: 'all', used_environment: 'prod' }, [w.labProd.id, ...qa, w.dev, test]);
    await check({ app_instance_id: erpProd, app_instance_role: 'source' }, [w.dev]);
    await check({ app_instance_id: missing }, []);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT missing_deployment');
    await runner.query('RELEASE SAVEPOINT missing_deployment');
  }

  // An unknown environment is neither production nor a crossing nor a gap.
  await underSavepoint(runner, async () => {
    await runner.query(`UPDATE app_instances SET environment = 'legacy' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, erpProd]);
    await check({ environment: 'all', used_environment: 'prod' }, [w.labProd.id, ...qa, test]);
    await check({ cross_environment: true }, [...qa, test]);
    await check({ environment: 'dev', outside_interface_instance_environment: true }, []);
  });
}

/** § 2.1: companies, deployments and roles hold on the same instance. */
async function twoSites(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  await withMultipleProductions(runner, async () => {
    await w.addSouth();
    const check = checker(runner, w.tenantId);
    const [{ source_instance_id: northSource }] = await runner.query(
      `SELECT source_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labNorth.extract]);
    const north = [w.labNorth.id, w.pharmacyNorth.id], south = [w.labSouth.id, w.pharmacySouth.id];
    await check({ companies: [w.north] }, [...north, w.labQa.id]);
    await check({ companies: w.north, environment: 'prod' }, north);
    await check({ companies: [w.south], app_instance_id: northSource }, []);
    await check({ app_instance_id: northSource }, north);
    await check({ app_instance_id: northSource, app_instance_role: 'source' }, north);
    await check({ app_instance_id: northSource, app_instance_role: 'middleware' }, []);
    await check({ app_instance_id: w.central, app_instance_role: 'middleware' }, [...north, ...south]);
    await check({ app_instance_id: w.central, app_instance_role: 'target' }, []);
    await check({ application_id: w.lab, application_role: 'target' }, [w.labNorth.id, w.labSouth.id, w.labQa.id]);
    await check({ application_id: w.records, application_role: 'target' }, []);
    await check({ application_id: w.hub }, [...north, ...south, w.labQa.id]);
  });
}

/** § 2.5: a relay finds its only instance. */
async function parallelRelays(runner: QueryRunner) {
  const w = await seedParallelRelays(runner, false);
  const check = checker(runner, w.tenantId);
  await check({ app_instance_id: w.relayB }, [w.invoice.id], [w.invoices.id]);
  await check({ application_id: w.b, application_role: 'middleware' }, [w.invoice.id], [w.invoices.id]);
}

async function tenantIsolation(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  const both = [a, b].flatMap((w) => [w.labRoute.id, w.pharmacyRoute.id, w.direct]);
  for (const [own, other] of [[a, b], [b, a]]) {
    await setCurrentTenant(runner, own.tenantId);
    const check = checker(runner, own.tenantId);
    const used = parseInterfaceInstanceSelection({ environment: 'all', used_environment: 'prod' });
    const mine = [own.labProd.id, own.labQa.id, own.pharmacyQa.id, own.dev];
    await check({ environment: 'all', used_environment: 'prod' }, mine);
    sameIds((await readInterfaceInstanceSelection(runner.manager, own.tenantId, used, both))
      .map((row) => row.interface_instance_id), mine);
    await check({ app_instance_id: other.hubProd }, []);
    await check({ application_id: other.hub }, []);
  }
}

/** As many queries for the selection, one table each, whatever the number of instances. */
async function plan(runner: QueryRunner) {
  const counts: number[] = [];
  for (const n of [1, 200]) {
    const tenantId = await seedTenant(runner, `plan-${n}`);
    const [{ id: company }] = await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Plan', 'FR', 'Lyon') RETURNING id`, [tenantId]);
    const [source, target]: Array<{ id: string }> = await runner.query(
      `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Plan source'), ($1, 'Plan target') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id)
      SELECT $1, unnest($2::uuid[]), $3`, [tenantId, [source.id, target.id], company]);
    const origin = await deploy(runner, tenantId, source.id, 'prod'), destination = await deploy(runner, tenantId, target.id, 'prod');
    await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle)
      SELECT $1, 'Plan ' || n, 'Plan', $2, $3, 'master_data', 'direct', 'active' FROM generate_series(1, $4::int) n`,
    [tenantId, source.id, target.id, n]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
        integration_pattern, data_format, order_index)
      SELECT $1, id, 'direct', 'source', 'target', 'event_based', 'rest_api_sync', 'json', 0 FROM interfaces WHERE tenant_id = $1`,
    [tenantId]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      SELECT $1, id, 'prod', 'active' FROM interfaces WHERE tenant_id = $1`, [tenantId]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
        environment, source_instance_id, target_instance_id, status)
      SELECT $1, p.interface_id, p.id, l.id, 'prod', $2, $3, 'active'
        FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
       WHERE p.tenant_id = $1`, [tenantId, origin, destination]);
    const selection = parseInterfaceInstanceSelection({
      environment: 'prod', exclude_environment: 'qa', used_environment: 'prod', companies: [company],
      app_instance_id: origin, app_instance_role: 'source', application_id: target.id, application_role: 'target',
    });
    let queries = 0;
    const counted = Object.create(runner.manager) as EntityManager;
    counted.query = ((sql: string, parameters?: unknown[]) => {
      queries += 1;
      return runner.manager.query(sql, parameters);
    }) as EntityManager['query'];
    const rows: SelectedInterfaceInstance[] = await readInterfaceInstanceSelection(counted, tenantId, selection);
    assert.equal(rows.length, n);
    counts.push(queries);
  }
  // Instances, their usages, the deployments and legs these name, and the companies of the instances left, read one table
  // at a time (`readInterfaceInstanceCompanies`: interfaces, their restriction, instances, theirs, usages, legs, deployments,
  // their companies, application companies, companies).
  assert.deepEqual(counts, [14, 14], 'queries for 1 and 200 instances');
}

void runSpecs('interface-instance-selection', [
  ['validation and instance filter', validation],
  ['§ 2.4 selections, witnesses and crossings on one usage', () => inRolledBackTransaction(mixedEnvironments)],
  ['§ 2.1 companies, deployments and roles on one instance', () => inRolledBackTransaction(twoSites)],
  ['§ 2.5 a relay finds its only instance', () => inRolledBackTransaction(parallelRelays)],
  ['two tenants', () => inRolledBackTransaction(tenantIsolation)],
  ['one query for 1 and 200 instances', () => inRolledBackTransaction(plan)],
]);
