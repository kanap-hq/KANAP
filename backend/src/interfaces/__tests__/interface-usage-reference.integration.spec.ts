// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { readInterfaceUsageImpact, type InterfaceUsageSubject } from '../interface-usage-impact';
import { readInterfaceUsage, type EffectiveBinding } from '../interface-usage-read';
import { setCurrentTenant } from './interface-seed-helpers';
import {
  seedFork, seedMixedEnvironments, seedParallelRelays, seedSelectiveRoutes, seedTwoSites, withMultipleProductions,
} from './interface-usage-reference';

function sameIds(actual: string[], expected: string[]) {
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

function configurations(bindings: EffectiveBinding[]) {
  return new Set(bindings.map(b => b.configuration_key)).size;
}

function checkImpact(runner: QueryRunner, tenantId: string) {
  const access = { tenantId, userId: randomUUID(), isAdmin: true };
  return async (kind: InterfaceUsageSubject['kind'], id: string, bindings: string[], paths: string[], interfaces: string[]) => {
    const result = await readInterfaceUsageImpact(runner.manager, tenantId, { kind, id }, access);
    sameIds(result.binding_ids, bindings);
    sameIds(result.interface_instance_ids, paths);
    sameIds(result.interface_ids, interfaces);
    return result;
  };
}

async function twoSites(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  const lab = [w.labNorth, w.labSouth, w.labQa], pharmacy = [w.pharmacyNorth, w.pharmacySouth];
  const all = [...lab, ...pharmacy], interfaces = [w.labRoute.id, w.pharmacyRoute.id];
  await withMultipleProductions(runner, async () => {
    await w.addSouth();
    const { paths, bindings, legs } = await readInterfaceUsage(runner.manager, w.tenantId, interfaces);
    sameIds(paths.map(p => p.id), all.map(p => p.id));
    sameIds(bindings.map(b => b.id), all.flatMap(p => [p.extract, p.load]));
    assert.equal(configurations(bindings.filter(b => b.environment === 'prod')), 5);
    const qa = bindings.filter(b => b.environment === 'qa');
    sameIds(qa.map(b => b.id), [w.labQa.extract, w.labQa.load]);
    assert.ok(qa.every(b => b.provenance === 'private'));
    assert.equal(qa.find(b => b.id === w.labQa.extract)?.leg_shared_leg_id, w.extract);
    sameIds(legs.filter(l => l.shared_leg_id === w.extract && l.data_format === 'csv').map(l => l.id),
      [w.labRoute.extract, w.pharmacyRoute.extract]);
    for (const [site, companies] of [
      [w.labNorth, [w.north]], [w.pharmacyNorth, [w.north]], [w.labSouth, [w.south]],
      [w.pharmacySouth, [w.south]], [w.labQa, [w.north, w.south]],
    ] as const) {
      const path = paths.find(p => p.id === site.id)!;
      assert.deepEqual(path.usages.map(b => b.id), [site.extract, site.load]);
      sameIds(path.effective_company_ids, [...companies]);
      assert.equal(path.out_of_rule, false);
    }

    const impact = checkImpact(runner, w.tenantId);
    await impact('definition', w.extract, all.map(p => p.extract), all.map(p => p.id), interfaces);
    await impact('configuration', w.northExtract, [w.labNorth.extract, w.pharmacyNorth.extract],
      [w.labNorth.id, w.pharmacyNorth.id], interfaces);
    await impact('configuration', w.pharmacyLoad, pharmacy.map(p => p.load), pharmacy.map(p => p.id), [w.pharmacyRoute.id]);
    await impact('mapping_rule', w.labRule, lab.flatMap(p => [p.extract, p.load]), lab.map(p => p.id), [w.labRoute.id]);
  });
}

async function rollbackAfterCollision(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  await assert.rejects(withMultipleProductions(runner, async () => {
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
        environment, source_instance_id, target_instance_id)
      SELECT tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id
        FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labNorth.load]);
  }), { code: '23505', constraint: 'uq_interface_binding_cell' });
  await assert.rejects(underSavepoint(runner, w.addSouth), { code: '23505', constraint: 'uq_interface_binding_env_leg' });
}

async function selectiveRoutes(runner: QueryRunner) {
  const w = await seedSelectiveRoutes(runner);
  const { paths, bindings } = await readInterfaceUsage(runner.manager, w.tenantId,
    [w.aLab.id, w.aPharmacy.id, w.bPharmacy.id, w.bImaging.id]);
  const routes = (env: string) => paths.filter(p => p.environment === env)
    .map(p => [p.interface_id, p.usages[0].source_application_id, p.usages[1].target_application_id]).sort();
  const production = [[w.aLab.id, w.a, w.lab], [w.aPharmacy.id, w.a, w.pharmacy], [w.bImaging.id, w.b, w.imaging]];
  assert.deepEqual(routes('prod'), production.sort());
  assert.deepEqual(routes('qa'), [...production, [w.bPharmacy.id, w.b, w.pharmacy]].sort());
  assert.equal(configurations(bindings), 14, 'identical endpoints keep their private configurations');
  const impact = checkImpact(runner, w.tenantId);
  await impact('deployment', w.prod.sourceB, [w.prod.bImaging.extract], [w.prod.bImaging.id], [w.bImaging.id]);
  await impact('deployment', w.qa.sourceB, [w.qa.bImaging.extract, w.qa.bPharmacy!.extract],
    [w.qa.bImaging.id, w.qa.bPharmacy!.id], [w.bImaging.id, w.bPharmacy.id]);
}

async function fork(runner: QueryRunner, side: 'extract' | 'load') {
  const w = await seedFork(runner, side);
  const interfaces = [w.first.id, w.second.id], both = [w.left.id, w.right.id];
  const { paths, bindings } = await readInterfaceUsage(runner.manager, w.tenantId, interfaces);
  sameIds(paths.map(p => p.id), both);
  assert.equal(bindings.length, 4);
  assert.equal(configurations(bindings), 3);
  const shared = [w.left[side], w.right[side]];
  sameIds(bindings.filter(b => b.shared_config_id === w.common && b.leg_type === side).map(b => b.id), shared);
  const impact = checkImpact(runner, w.tenantId);
  await impact('configuration', w.common, shared, both, interfaces);
  const local = side === 'extract' ? w.left.load : w.left.extract;
  const branch = bindings.find(b => b.id === local)!;
  assert.equal(branch.provenance, 'private');
  await impact('deployment', side === 'extract' ? branch.target_instance_id : branch.source_instance_id,
    [local], [w.left.id], [w.first.id]);
}

async function mixedEnvironments(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const via = [w.labProd, w.labQa, w.pharmacyQa], interfaces = [w.labRoute.id, w.pharmacyRoute.id];
  const { paths, bindings } = await readInterfaceUsage(runner.manager, w.tenantId, [...interfaces, w.direct]);
  const relayUsages = via.flatMap(p => [p.extract, p.load]);
  sameIds(paths.map(p => p.id), [...via.map(p => p.id), w.dev]);
  sameIds(bindings.map(b => b.id), [...relayUsages, w.inventory]);
  assert.equal(configurations(bindings), 6);
  const crossings = [w.labQa.load, w.pharmacyQa.extract, w.pharmacyQa.load, w.inventory];
  sameIds(bindings.filter(b => b.cross_environment).map(b => b.id), crossings);
  sameIds(bindings.filter(b => b.outside_interface_instance_environment).map(b => b.id), [...crossings, w.labQa.extract]);
  const qa = paths.find(p => p.id === w.labQa.id)!;
  assert.deepEqual(qa.used_environments, ['prod', 'qa']);
  assert.deepEqual(qa.usages.map(b => [b.environment, b.source_environment, b.target_environment]),
    [['qa', 'prod', 'prod'], ['qa', 'prod', 'qa']]);
  for (const p of paths.filter(p => p.interface_id === w.labRoute.id)) {
    assert.deepEqual([p.covered_legs, p.total_legs, p.usage_count, p.configuration_count], [2, 3, 2, 2]);
  }
  const impact = checkImpact(runner, w.tenantId);
  const shared = [w.labProd.extract, w.labQa.extract], labPaths = [w.labProd.id, w.labQa.id];
  await impact('configuration', w.common, shared, labPaths, [w.labRoute.id]);
  await impact('deployment', w.hubProd, relayUsages, via.map(p => p.id), interfaces);
  await impact('deployment', w.sourceQa, [w.pharmacyQa.extract], [w.pharmacyQa.id], [w.pharmacyRoute.id]);
  await impact('mapping_rule', w.qaRule, [w.labQa.extract], [w.labQa.id], [w.labRoute.id]);
  for (const { connection, link } of w.links) {
    const scope = await impact('connection', connection, shared, labPaths, [w.labRoute.id]);
    assert.deepEqual(scope.connection_link_ids, [link]);
    assert.deepEqual(scope.shared_config_ids, [w.common]);
  }
}

async function parallelRelays(runner: QueryRunner, transfer: boolean) {
  const w = await seedParallelRelays(runner, transfer);
  const { paths, bindings } = await readInterfaceUsage(runner.manager, w.tenantId, [w.movements.id, w.invoices.id, w.images.id]);
  sameIds(paths.map(p => p.id), [w.movement.id, w.invoice.id, w.image.id]);
  assert.ok(bindings.every(b => b.integration_tool_application_id === w.tool));
  for (const [route, entry, exit] of [
    [w.movements.id, w.relayA, transfer ? w.relayB : w.relayA],
    [w.invoices.id, w.relayB, w.relayB], [w.images.id, w.relayC, w.relayC],
  ]) {
    const steps = paths.find(p => p.interface_id === route)!.usages;
    assert.deepEqual([steps[0].to_role, steps[0].target_instance_id], ['middleware', entry]);
    assert.deepEqual([steps.at(-1)!.from_role, steps.at(-1)!.source_instance_id], ['middleware', exit]);
  }
  assert.deepEqual(bindings.filter(b => b.leg_type === 'transform').map(b => [b.source_instance_id, b.target_instance_id]),
    transfer ? [[w.relayA, w.relayB]] : []);
  const impact = checkImpact(runner, w.tenantId);
  if (transfer) {
    await impact('deployment', w.relayB, [w.movement.transform!, w.movement.load, w.invoice.extract, w.invoice.load],
      [w.movement.id, w.invoice.id], [w.movements.id, w.invoices.id]);
  } else {
    await impact('deployment', w.relayB, [w.invoice.extract, w.invoice.load], [w.invoice.id], [w.invoices.id]);
  }
}

async function tenantIsolation(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  const both = [a.labRoute.id, b.labRoute.id];
  for (const [own, other] of [[a, b], [b, a]]) {
    await setCurrentTenant(runner, own.tenantId);
    const { paths, bindings, legs } = await readInterfaceUsage(runner.manager, own.tenantId, both);
    sameIds(paths.map(p => p.id), [own.labProd.id, own.labQa.id]);
    sameIds(bindings.map(u => u.id), [own.labProd.extract, own.labProd.load, own.labQa.extract, own.labQa.load]);
    sameIds(legs.map(l => l.id), [own.labRoute.extract, own.labRoute.transform, own.labRoute.load]);
    const access = { tenantId: own.tenantId, userId: randomUUID(), isAdmin: true };
    await assert.rejects(readInterfaceUsageImpact(runner.manager, own.tenantId,
      { kind: 'connection', id: other.links[0].connection }, access), NotFoundException);
    assert.deepEqual(await readInterfaceUsage(runner.manager, other.tenantId, both), { legs: [], bindings: [], paths: [] });
  }
}

void runSpecs('interface-usage-reference', [
  ['shared site configurations and private QA', () => inRolledBackTransaction(twoSites)],
  ['cell collision and rollback', () => inRolledBackTransaction(rollbackAfterCollision)],
  ['selective routing through a common hub', () => inRolledBackTransaction(selectiveRoutes)],
  ['shared extraction', () => inRolledBackTransaction(r => fork(r, 'extract'))],
  ['shared load', () => inRolledBackTransaction(r => fork(r, 'load'))],
  ['physical crossings, purposes and distinct links', () => inRolledBackTransaction(mixedEnvironments)],
  ['three independent relays', () => inRolledBackTransaction(r => parallelRelays(r, false))],
  ['explicit transfer between relays', () => inRolledBackTransaction(r => parallelRelays(r, true))],
  ['isolation of matching references', () => inRolledBackTransaction(tenantIsolation)],
]);
