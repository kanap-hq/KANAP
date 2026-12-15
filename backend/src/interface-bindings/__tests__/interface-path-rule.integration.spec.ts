// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { readEffectiveBindings, readEffectiveLegs } from '../../interfaces/interface-usage-read';
import { seedMixedEnvironments, seedParallelRelays } from '../../interfaces/__tests__/interface-usage-reference';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import {
  checkInterfacePath, environmentGaps, interfaceChangeFingerprint,
  type InterfaceChangeParts, type InterfacePathInput, type PathBinding, type PathDeployment, type PathInterface, type PathLeg,
} from '../interface-path-rule';

/**
 * The path rules of an interface instance, computed in memory (`interface-path-rule.ts`). The reference
 * sets give the stored paths; their variants are built by hand, nothing is written by the rule.
 */

/** The stored path of an instance, as a command would read it under its locks. */
async function storedPath(runner: QueryRunner, tenantId: string, instanceId: string): Promise<InterfacePathInput> {
  const [row] = await runner.query(
    `SELECT p.environment, i.id, i.integration_route_type AS route,
            i.source_application_id::text AS source_application_id, i.target_application_id::text AS target_application_id,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id) AS middleware_application_ids
       FROM interface_instances p JOIN interfaces i ON i.tenant_id = p.tenant_id AND i.id = p.interface_id
      WHERE p.tenant_id = $1 AND p.id = $2`, [tenantId, instanceId]);
  const rows = await runner.query(
    `SELECT b.id, b.interface_leg_id, s.id AS sid, s.application_id AS sapp, s.environment AS senv,
            t.id AS tid, t.application_id AS tapp, t.environment AS tenv
       FROM interface_bindings b
       JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
      WHERE b.tenant_id = $1 AND b.interface_instance_id = $2 ORDER BY b.id`, [tenantId, instanceId]);
  const { environment, ...intf } = row;
  return {
    environment, intf, legs: await readEffectiveLegs(runner.manager, tenantId, [intf.id]),
    bindings: rows.map((b: any) => ({ id: b.id, interface_leg_id: b.interface_leg_id,
      source: { id: b.sid, application_id: b.sapp, environment: b.senv },
      target: { id: b.tid, application_id: b.tapp, environment: b.tenv } })),
  };
}

const flags = (input: InterfacePathInput) => Object.fromEntries(checkInterfacePath(input).bindings
  .map((b) => [b.id, [b.cross_environment, b.outside_interface_instance_environment]]));
const codes = (input: InterfacePathInput) => checkInterfacePath(input).refusals
  .map((r) => [r.code, r.binding_id, r.side ?? null, r.with_binding_id ?? null]);

async function testHomogeneousAndMixedReferences() {
  await inRolledBackTransaction(async (runner) => {
    const mixed = await seedMixedEnvironments(runner);
    const usage = await readEffectiveBindings(runner.manager, mixed.tenantId, [mixed.labRoute.id, mixed.direct]);
    const read = (id: string) => [usage.find((b) => b.id === id)!.cross_environment, usage.find((b) => b.id === id)!.outside_interface_instance_environment];
    for (const instance of [mixed.labProd, mixed.labQa, { id: mixed.dev }]) {
      const input = await storedPath(runner, mixed.tenantId, instance.id);
      assert.deepEqual(checkInterfacePath(input).refusals, []);
      for (const binding of input.bindings) assert.deepEqual(flags(input)[binding.id], read(binding.id), 'the definitions of the usage read');
    }
    const qa = await storedPath(runner, mixed.tenantId, mixed.labQa.id);
    assert.deepEqual(flags(qa), { [mixed.labQa.extract]: [false, true], [mixed.labQa.load]: [true, true] },
      'a QA instance on a production extraction: outside its attachment, no crossing');
    assert.deepEqual(Object.values(flags(await storedPath(runner, mixed.tenantId, mixed.labProd.id))), [[false, false], [false, false]]);
    const dev = await storedPath(runner, mixed.tenantId, mixed.dev);
    assert.deepEqual(flags(dev), { [mixed.inventory]: [true, true] }, 'ERP Prod to warehouse Dev crosses');
    assert.deepEqual(checkInterfacePath(dev).signals, [], 'a direct path is whole');
    const [stored] = dev.bindings;
    const back = { ...stored, source: { ...stored.source, environment: 'dev' }, target: { ...stored.target, environment: 'prod' } };
    assert.deepEqual(checkInterfacePath({ ...dev, bindings: [back] }).refusals, [], 'the other direction too');

    const relays = await seedParallelRelays(runner, true);
    const whole = await storedPath(runner, relays.tenantId, relays.movement.id);
    assert.deepEqual(checkInterfacePath(whole).refusals, []);
    assert.deepEqual(checkInterfacePath(whole).signals, []);
    assert.deepEqual(Object.values(flags(whole)), [[false, false], [false, false], [false, false]]);
    assert.equal(environmentGaps({ environment: 'prod', bindings: [] }, whole).requires_confirmation, false);
  });
}

// One via-middleware INT built by hand: source S, target T, declared relay H, undeclared relay X.
const intf: PathInterface = { id: 'int', route: 'via_middleware', source_application_id: 'S', target_application_id: 'T', middleware_application_ids: ['H'] };
const legs: PathLeg[] = ['extract', 'transform', 'load'].map((leg_type, at) => ({
  id: leg_type, interface_id: 'int', leg_type,
  from_role: at === 0 ? 'source' : 'middleware', to_role: at === 2 ? 'target' : 'middleware',
}));
const at = (id: string, application_id: string, environment: string): PathDeployment => ({ id, application_id, environment });
const source = at('s', 'S', 'prod'), hub = at('h', 'H', 'prod'), hubQa = at('hq', 'H', 'qa'), twinQa = at('hq2', 'H', 'qa');
const otherHub = at('h2', 'H', 'prod'), stranger = at('x', 'X', 'prod'), target = at('t', 'T', 'qa');
const bind = (id: string, leg: string, from: PathDeployment, to: PathDeployment): PathBinding =>
  ({ id, interface_leg_id: leg, source: from, target: to });
const qaPath = (...bindings: PathBinding[]): InterfacePathInput => ({ intf, legs, environment: 'qa', bindings });

async function testPartialPathAndRelay() {
  // T20: the extraction alone, then a transformation EAI Prod to EAI QA and a loading from that EAI QA.
  const extract = bind('e', 'extract', source, hub);
  const first = checkInterfacePath(qaPath(extract));
  assert.deepEqual([first.refusals, first.signals], [[], [{ code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: ['transform', 'load'] }]]);
  assert.deepEqual(flags(qaPath(extract)), { e: [false, true] }, 'outside its attachment from the first usage');
  const transform = bind('m', 'transform', hub, hubQa);
  const whole = qaPath(extract, transform, bind('l', 'load', hubQa, target));
  assert.deepEqual([checkInterfacePath(whole).refusals, checkInterfacePath(whole).signals], [[], []]);
  assert.deepEqual(flags(whole), { e: [false, true], m: [true, true], l: [false, false] });
  // Another QA deployment of the same relay: the same environment is not the same relay.
  assert.deepEqual(codes(qaPath(extract, transform, bind('l', 'load', twinQa, target))),
    [['INTERFACE_PATH_CONTRADICTS_STEP', 'l', 'source', 'm']]);
  assert.deepEqual(codes(qaPath(bind('e', 'extract', source, otherHub), transform)),
    [['INTERFACE_PATH_CONTRADICTS_STEP', 'e', 'target', 'm']], 'the extraction is read alike');
  // A relay deployment may be both ends of the transformation.
  assert.deepEqual(codes(qaPath(extract, bind('m', 'transform', hub, hub), bind('l', 'load', hub, target))), []);
}

async function testMissingRelay() {
  await inRolledBackTransaction(async (runner) => {
    // T03: an extraction and a loading on two relays without a transformation.
    const relays = await seedParallelRelays(runner, true);
    const stored = await storedPath(runner, relays.tenantId, relays.movement.id);
    const input = { ...stored, bindings: stored.bindings.filter((b) => b.id !== relays.movement.transform) };
    const check = checkInterfacePath(input);
    assert.deepEqual(check.refusals, []);
    assert.deepEqual(check.signals, [
      { code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: [relays.movement.extract, relays.movement.load] },
      { code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: [relays.movements.transform] },
    ]);
  });
  const relay = checkInterfacePath(qaPath(bind('e', 'extract', source, hub), bind('l', 'load', hub, target)));
  assert.deepEqual(relay.signals, [{ code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: ['transform'] }], 'one relay is traceable');
}

async function testRefusals() {
  assert.deepEqual(codes(qaPath(bind('e', 'extract', source, stranger))),
    [['INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED', 'e', 'target', null]], 'an undeclared relay');
  assert.deepEqual(codes(qaPath(bind('e', 'extract', hub, source))), [
    ['INTERFACE_PATH_WRONG_APPLICATION', 'e', 'source', null], ['INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED', 'e', 'target', null],
  ], 'reversed roles');
  assert.deepEqual(codes(qaPath(bind('l', 'load', hub, at('t2', 'S', 'qa')))),
    [['INTERFACE_PATH_WRONG_APPLICATION', 'l', 'target', null]], 'the business end of the other side');
  assert.deepEqual(codes(qaPath(bind('e', 'extract', source, hub), bind('e2', 'extract', source, hubQa))), [
    ['INTERFACE_PATH_DUPLICATE_CELL', 'e', null, null], ['INTERFACE_PATH_DUPLICATE_CELL', 'e2', null, null],
  ], 'two bindings of one leg');
  assert.deepEqual(codes(qaPath(bind('d', 'foreign', source, hub))), [['INTERFACE_PATH_FOREIGN_LEG', 'd', null, null]]);
  const direct = { ...qaPath(bind('e', 'extract', source, hub)), intf: { ...intf, route: 'direct' } };
  assert.deepEqual(codes(direct), [['INTERFACE_PATH_LEG_OUT_OF_ROUTE', 'e', null, null]], 'a leg the route does not have');
}

async function testEnvironmentGaps() {
  const qa = (...bindings: PathBinding[]) => ({ environment: 'qa', bindings });
  const local = bind('e', 'extract', at('sq', 'S', 'qa'), hubQa);
  const onProd = bind('e', 'extract', source, hub);
  const created = environmentGaps(qa(), qa(onProd));
  assert.deepEqual(created.gaps.map((g) => [g.binding_id, g.change, g.before, g.after?.outside_interface_instance_environment]), [['e', 'created', null, true]]);
  assert.equal(created.requires_confirmation, true, 'a usage outside the attachment');
  const changed = environmentGaps(qa(onProd), qa(bind('e', 'extract', source, otherHub)));
  assert.deepEqual([changed.gaps.map((g) => g.change), changed.requires_confirmation], [['changed'], true]);
  const crossing = environmentGaps(qa(local), qa(bind('e', 'extract', at('sq', 'S', 'qa'), hub)));
  assert.deepEqual([crossing.gaps.map((g) => [g.change, g.after?.cross_environment]), crossing.requires_confirmation], [[['created', true]], true]);
  const removed = environmentGaps(qa(onProd, bind('l', 'load', hub, target)), qa(bind('l', 'load', hubQa, target)));
  assert.deepEqual(removed.gaps.map((g) => [g.binding_id, g.change]), [['e', 'removed'], ['l', 'removed']]);
  assert.equal(removed.requires_confirmation, false, 'removing a gap asks for nothing');
  const corrected = environmentGaps(qa(onProd), qa({ ...onProd, source: { ...source }, target: { ...hub } }));
  assert.deepEqual([corrected.gaps, corrected.requires_confirmation], [[], false], 'a correction on an unchanged path');
  assert.deepEqual(environmentGaps(qa(), qa(local)), { gaps: [], requires_confirmation: false });
  assert.equal(environmentGaps(qa(local), { environment: 'prod', bindings: [local] }).requires_confirmation, true, 'a used instance moved');
}

async function testFingerprint() {
  const parts = {
    tenant_id: 'tenant', user_id: 'user', operation: 'bind:{"leg":"extract"}',
    usages: [{ id: 'b1', updated_at: new Date('2026-12-01T10:00:00Z') }, { id: 'b2', updated_at: '2026-12-02T10:00:00.000Z' }],
    deployments: [{ id: 'd1', environment: 'prod' }, { id: 'd2', environment: 'qa' }],
    company_ids: ['c1', 'c2'],
    link_ids: ['l1', 'l2'],
  };
  const print = interfaceChangeFingerprint(parts);
  assert.match(print, /^[0-9a-f]{32}$/);
  assert.equal(interfaceChangeFingerprint({ ...parts, usages: [...parts.usages].reverse(), company_ids: ['c2', 'c1'],
    deployments: [parts.deployments[1], parts.deployments[0], parts.deployments[1]], link_ids: ['l2', 'l1', 'l2'] }), print, 'any order, named twice');
  const changes: Partial<InterfaceChangeParts>[] = [
    { deployments: [parts.deployments[0], { id: 'd2', environment: 'dev' }] },
    { usages: [parts.usages[0], { id: 'b2', updated_at: '2026-12-02T10:00:01.000Z' }] },
    { company_ids: ['c1'] }, { link_ids: ['l1'] }, { user_id: 'other' }, { tenant_id: 'other' }, { operation: 'unbind' },
  ];
  for (const change of changes) assert.notEqual(interfaceChangeFingerprint({ ...parts, ...change }), print, JSON.stringify(change));
}

void runSpecs('interface-path-rule', [
  ['homogeneous and mixed reference paths', testHomogeneousAndMixedReferences],
  ['a partial path, then a relay contradicted', testPartialPathAndRelay],
  ['a missing relay is signalled, never refused', testMissingRelay],
  ['refusals by role, relay, cell and leg', testRefusals],
  ['environment gaps and their confirmation', testEnvironmentGaps],
  ['the fingerprint of a change', testFingerprint],
]);
