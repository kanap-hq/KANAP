// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { readInterfaceFileState } from '../../interface-files/interface-file-import';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { readSeriesModel } from '../../interface-series/series-proposals';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { reference } from '../../interfaces/__tests__/interface-usage-reference';
import { readInterfaceExchanges } from '../../interfaces/interface-exchange-read';
import { InterfaceBindingSources1856640000000 } from '../../migrations/1856640000000-interface-binding-sources';
import { reject, setTenant } from '../../migrations/__tests__/interface-instances.fixtures';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { interfaceInstanceCompaniesSql } from '../interface-instance-companies';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../interface-sharing-commands.service';

const pair = (upstream_binding_id: string, output_binding_id: string) => ({ upstream_binding_id, output_binding_id });
const endpoints = { source_endpoint: '/exports/accounts.csv', target_endpoint: '/in/accounts.csv' };
const migration = new InterfaceBindingSources1856640000000();

async function fixture(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'occurrences');
  const { tenantId, add, app, deploy, definition, route, flush } = await reference(runner, 'occurrences');
  const source = app('Directory'), hub = app('Relay'), target = app('Access');
  const sharedLeg = definition('extract', source, hub, 'Common');
  const flow = route(1, 'Accounts', source, target, hub, sharedLeg);
  const origin = deploy(source), relay = deploy(hub);
  const alternate = add('app_instances', { application_id: hub, environment: 'prod', name: 'Other' });
  const targets = Array.from({ length: 4 }, (_, i) =>
    add('app_instances', { application_id: target, environment: 'prod', name: `Site ${i + 1}` }));
  const common = add('interface_shared_configs', {
    shared_leg_id: sharedLeg, source_instance_id: origin, target_instance_id: relay, status: 'active', env_job_name: 'Accounts', ...endpoints,
  });
  await flush();
  await initializeInterfaceRoutes(runner.manager, tenantId, [flow.id]);
  await runner.query('SET CONSTRAINTS uq_app_instances_env_companies_name IMMEDIATE');
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Test' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const } };
  const manager = runner.manager;
  const { settings, bindings, crud } = services(manager);
  const service = new InterfaceInstanceCommandsService(settings);
  const opts = { manager, occurrences: { sources: [] } };
  const read = async () => (await readInterfaceExchanges(manager, actor, [flow.id], settings))[0];
  const create = (...rows: unknown[]) => ({ operation: 'create_instance', interface_id: flow.id, environment: 'prod', bindings: rows });
  const input = (job: string) => ({ interface_leg_id: flow.extract, source_instance_id: origin, target_instance_id: relay, env_job_name: job, ...endpoints });
  const load = (i: number) => ({ interface_leg_id: flow.load, source_instance_id: relay, target_instance_id: targets[i] });
  const step = (from: string, to: string) => ({ interface_leg_id: flow.transform, source_instance_id: from, target_instance_id: to });
  return { source, hub, target, tenantId, flow, settings, actor, manager, bindings, crud, service, opts, read, create, input, load, step, relay, alternate, targets, common };
}


async function independentReleases(runner: QueryRunner) {
  const { tenantId, flow, actor, service, opts, read, create, load, targets, common, source, hub, target, relay } = await fixture(runner);
  const companies = targets.map(() => randomUUID());
  const unrelated = randomUUID();
  await runner.query(`INSERT INTO companies (tenant_id, id, name, country_iso, city)
    SELECT $1, id, 'Site ' || n, 'FR', 'Lyon' FROM unnest($2::uuid[]) WITH ORDINALITY c(id,n)`, [tenantId, [...companies, unrelated]]);
  await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id)
    SELECT $1::uuid, app, company FROM unnest($2::uuid[]) app CROSS JOIN unnest($3::uuid[]) company
    UNION ALL SELECT $1, $4, $5`, [tenantId, [source, target], companies, hub, unrelated]);
  await runner.query(`INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id)
    SELECT $1::uuid, unnest($2::uuid[]), $3::uuid, unnest($4::uuid[]) UNION ALL SELECT $1, $5, $6, $7`,
  [tenantId, targets, target, companies, relay, hub, unrelated]);
  const input = { interface_leg_id: flow.extract, shared_config_id: common };
  const outputs = targets.map((_, i) => ({ ...load(i), status: 'proposed' }));
  const single = (await service.apply(create(input, ...outputs), actor, opts))!;
  const [one] = (await read()).instances;
  assert.deepEqual(one.effective_company_ids, [...companies].sort());
  assert.deepEqual([one.provisional, one.usages.length, one.delivery_coverage?.length], [false, 5, 4]);
  for (const d of one.delivery_coverage!) {
    const targetId = one.usages.find((u) => u.id === d.output_binding_id)!.target_instance_id;
    assert.deepEqual(d.effective_company_ids, [companies[targets.indexOf(targetId)]]);
  }
  const again = await service.preview(create(...[...outputs].reverse(), input), actor, opts);
  assert.deepEqual(again.blockers.map((b) => b.code), ['INTERFACE_INSTANCE_DUPLICATE_PATH']);
  await service.apply({ operation: 'delete_instance', interface_instance_id: single.id }, actor, opts);
  for (const [i, output] of outputs.entries()) {
    await service.apply(create({ ...input, status: i ? 'proposed' : 'active' }, output), actor, opts);
  }
  const many = (await read()).instances;
  assert.equal(many.length, 4);
  assert.equal(many.flatMap((p) => p.usages).length, 8);
  assert.deepEqual(many.map((p) => p.computed_lifecycle).sort(), ['active', 'proposed', 'proposed', 'proposed']);
  assert.ok(many.every((p) => p.delivery_coverage?.length === 1 && !p.provisional && p.usages.some((u) => u.shared_config_id === common)));
  assert.deepEqual(many.flatMap((p) => p.effective_company_ids!).sort(), [...companies].sort());
}

async function duplicateChoices(runner: QueryRunner) {
  const { actor, manager, service, opts, read, create, input, load } = await fixture(runner);
  const choices = (a: string, b: string) => ({ manager, occurrences: { sources: [pair(a, 'new:1'), pair(b, 'new:3')] } });
  const first = create(input('A'), load(0), input('B'), load(1));
  await service.apply(first, actor, choices('new:0', 'new:2'));
  const check = async (command: object, options: typeof opts | ReturnType<typeof choices>) =>
    assert.deepEqual((await service.preview(command, actor, options)).blockers.map((b) => b.code), ['INTERFACE_INSTANCE_DUPLICATE_PATH']);
  await check(create(input('B'), load(1), input('A'), load(0)), choices('new:0', 'new:2'));
  await check(first, opts);
  const swapped = (await service.apply(first, actor, choices('new:2', 'new:0')))!;
  assert.equal((await read()).instances.length, 2);
  const ids = swapped.usages.map((b) => b.id);
  const job = (name: string) => swapped.usages.find((b) => b.env_job_name === name)!.id;
  const output = (i: number) => swapped.usages.find((b) => b.target_instance_id === load(i).target_instance_id)!.id;
  await check({ operation: 'update_binding', interface_binding_id: ids[0], env_notes: 'Changed' },
    { manager, occurrences: { sources: [pair(job('A'), output(0)), pair(job('B'), output(1))] } });
}

async function fanOut(runner: QueryRunner) {
  const { tenantId, flow, actor, manager, bindings, crud, service, settings, opts, read, create, input, load, targets, common } = await fixture(runner);
  const make = create({ interface_leg_id: flow.extract, shared_config_id: common },
    load(0), ...[1, 2, 3].map((i) => ({ ...load(i), status: 'proposed' })));
  const simple = (await service.apply(create(input('Old'), load(0)), actor, { manager }))!;
  const old = await read();
  await runner.query('DROP TABLE interface_binding_sources; DROP INDEX uq_binding_occurrence');
  await migration.up(runner);
  assert.deepEqual(await read(), old);
  await assert.rejects(migration.down(), /lose delivery paths/);
  assert.deepEqual(await read(), old);
  await service.apply({ operation: 'update_binding', interface_binding_id: simple.usages[0].id, env_job_name: 'Edited' }, actor, { manager });
  await service.apply({ operation: 'delete_instance', interface_instance_id: simple.id }, actor, { manager });
  const link = await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Shared'), { shared_config_id: common });
  await assert.rejects(service.apply(make, actor, { manager }), BadRequestException);
  await assert.rejects(service.apply({ ...make, occurrences: {} }, actor, { manager }), BadRequestException);
  const preview = await service.preview(make, actor, opts);
  assert.deepEqual(preview.blockers, []);
  assert.equal(preview.branches?.length, 4);
  assert.equal((await read()).instances.length, 0);
  const path = (await service.apply(make, actor, { ...opts, fingerprint: preview.fingerprint }))!;
  const flowRead = await read();
  assert.equal(flowRead.instances.length, 1);
  assert.equal(flowRead.deliveries.length, 1);
  assert.equal(flowRead.contributions.length, 1);
  const p = flowRead.instances.find((row) => row.id === path.id)!;
  assert.equal(p.computed_lifecycle, 'active');
  assert.equal(p.usages.length, 5);
  assert.equal(p.branches.length, 4);
  assert.equal(p.continuity, 'continuous');
  assert.equal(path.continuity, p.continuity);
  const [upstream] = p.usages_by_leg.get(flow.extract)!;
  assert.equal(upstream.shared_config_id, common);
  assert.equal(upstream.source_endpoint, endpoints.source_endpoint);
  assert.equal(upstream.target_endpoint, endpoints.target_endpoint);
  assert.deepEqual(upstream.links?.map((row) => row.id), [link]);
  assert.ok(p.branches.every((b) => b.input_binding_id === upstream.id && b.continuity === 'continuous'));
  const outputs = p.usages_by_leg.get(flow.load)!;
  assert.deepEqual(outputs.map((row) => row.target_instance_id).sort(), [...targets].sort());
  assert.deepEqual(outputs.map((row) => row.status).sort(), ['active', 'proposed', 'proposed', 'proposed']);
  const id = outputs[0].id;
  const files = new InterfaceFileExportService({ listIds: async () => ({ ids: [flow.id], total: 1 }) } as any);
  const sharing = new InterfaceSharingCommandsService(settings);
  // A plain command names its rows by id: it takes the instance with each repeated usage. One that names a cell is refused below.
  const removal = await service.preview({ operation: 'delete_instance', interface_instance_id: path.id }, actor, { manager });
  assert.deepEqual([removal.blockers, removal.removes.filter((row) => row.table === 'interface_bindings').length], [[], 5]);
  assert.equal((await bindings.list(flow.id, { manager, usageReader: actor })).items.length, 5);
  await assert.rejects(bindings.deploymentChoices(flow.id, { manager }), ConflictException);
  const detail = await crud.get(flow.id, { include: 'instances' }, { manager, usageReader: actor });
  assert.equal(detail.instances[0].branches.length, 4);
  assert.equal(detail.instances[0].computed_lifecycle, 'active');
  await runner.query('SAVEPOINT one_usage');
  await bindings.delete(id, actor.userId, { manager });
  const [others] = (await read()).instances;
  assert.deepEqual(others.usages.map((row) => row.id).sort(), p.usages.map((row) => row.id).filter((row) => row !== id).sort());
  assert.ok(others.branches.every((b) => b.input_binding_id === upstream.id), 'the other deliveries keep their source');
  await runner.query('ROLLBACK TO SAVEPOINT one_usage');
  await assert.rejects(crud.update(flow.id, { integration_route_type: 'direct' }, tenantId, actor.userId, { manager }), ConflictException);
  await assert.rejects(crud.duplicate(flow.id, tenantId, actor.userId, { manager }), ConflictException);
  // The configuration's network links would be copied to the usage: only the right to read them is missing.
  await assert.rejects(sharing.preview({ operation: 'detach_binding', interface_binding_id: upstream.id }, actor, { manager }), ForbiddenException);
  await assert.rejects(files.exportInterfaceFile(manager, actor, {}, 'en', 'csv'), ConflictException);
  await assert.rejects(readInterfaceFileState(manager, actor, [{
    line: 2, cells: { instance: path.id, row_type: 'usage' }, dates: {}, amounts: {}, errors: [],
  }]), ConflictException);
  await assert.rejects(readSeriesModel(manager, tenantId, flow.id), ConflictException);
  assert.deepEqual(await read(), flowRead);
}

async function independent(runner: QueryRunner) {
  const { tenantId, flow, actor, manager, service, opts, read, create, input, load, alternate, targets } = await fixture(runner);
  const make = create(input('A'), load(1), input('B'), load(0));
  const sources = [pair('new:0', 'new:3'), pair('new:2', 'new:1')];
  const chosen = { manager, occurrences: { sources } };
  const unresolved = await service.preview(make, actor, opts);
  assert.equal(unresolved.branches?.length, 2);
  assert.ok(unresolved.branches?.every((b) => !b.input_binding_id && b.continuity === 'incomplete'));
  assert.equal(unresolved.signals.filter((s) => s.code === 'INTERFACE_PATH_SOURCE_UNRESOLVED').length, 2);
  for (const extra of [pair('new:2', 'new:3'), pair('new:1', 'new:2'), pair('new:5', 'new:1')]) {
    await assert.rejects(service.apply(make, actor, { manager, occurrences: { sources: [...sources, extra] } }), BadRequestException);
  }
  await assert.rejects(service.apply(make, actor, { ...chosen, fingerprint: unresolved.fingerprint }), ConflictException);
  const preview = await service.preview(make, actor, chosen);
  assert.equal(preview.branches?.length, 2);
  assert.deepEqual(preview.blockers, []);
  assert.equal((await read()).instances.length, 0);
  await runner.query('ALTER TABLE interface_binding_sources ADD CONSTRAINT spec_fail CHECK (false) NOT VALID');
  await assert.rejects(underSavepoint(runner, () => service.apply(make, actor, chosen)), { code: '23514', constraint: 'spec_fail' });
  assert.equal((await read()).instances.length, 0);
  await runner.query('ALTER TABLE interface_binding_sources DROP CONSTRAINT spec_fail');
  const path = (await service.apply(make, actor, { ...chosen, fingerprint: preview.fingerprint }))!;
  const upstream = (job: string) => path.usages.find((u) => u.env_job_name === job)!.id;
  const [a, b] = [upstream('A'), upstream('B')];
  const [x, y] = targets.slice(0, 2).map((id) => path.usages.find((u) => u.target_instance_id === id)!.id);
  const link = await seedConnectionLink(runner, tenantId, await seedConnection(runner, tenantId, 'Private'), { interface_binding_id: y });
  const current = async () => (await read()).instances.find((row) => row.id === path.id)!;
  const check = async (left: string | null, right: string | null) => {
    const p = await current();
    assert.equal(p.branches.length, 2);
    assert.deepEqual(new Map(p.branches.map((v) => [v.output_binding_id, v.input_binding_id])), new Map([[x, left], [y, right]]));
    assert.deepEqual(p.usages.find((u) => u.id === y)?.links?.map((row) => row.id), [link]);
    return p;
  };
  const stored = await check(a, b);
  assert.equal(stored.usages.length, 4);
  assert.equal(stored.computed_lifecycle, 'active');
  assert.ok(stored.usages_by_leg.get(flow.extract)!.every((u) =>
    u.source_endpoint === endpoints.source_endpoint && u.target_endpoint === endpoints.target_endpoint));
  const batch = { operation: 'update_bindings', interface_instance_id: path.id, bindings: [
    { interface_binding_id: y, env_job_name: 'West' }, { interface_binding_id: x, env_job_name: 'East' },
  ] };
  await assert.rejects(service.apply({ ...batch, bindings: [...batch.bindings, batch.bindings[0]] }, actor, opts), BadRequestException);
  await service.apply(batch, actor, opts);
  const updated = await check(a, b);
  assert.equal(updated.usages.find((u) => u.id === x)?.env_job_name, 'East');
  assert.equal(updated.usages.find((u) => u.id === y)?.env_job_name, 'West');
  await migration.up(runner);
  await check(a, b);
  const command = { operation: 'update_binding', interface_binding_id: x, source_instance_id: alternate };
  const stale = await service.preview(command, actor, opts);
  assert.deepEqual(stale.signals.filter((s) => s.code === 'INTERFACE_PATH_MISSING_RELAY'),
    [{ code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: [a, x] }]);
  const change = { operation: 'update_instance', interface_instance_id: path.id };
  const sourceRef = randomUUID();
  await service.apply(change, actor, { manager, occurrences: { sources: [pair(b, x)] }, audit: { sourceRef } });
  await check(b, b);
  assert.deepEqual(await manager.query('SELECT record_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [tenantId, sourceRef]), [{ record_id: x }]);
  await assert.rejects(service.apply(command, actor, { ...opts, fingerprint: stale.fingerprint }), ConflictException);
  await assert.rejects(service.apply(change, { ...actor, permissions: { applications: 'reader' } }, opts), ForbiddenException);
  await service.apply(command, actor, { manager, occurrences: { sources: [pair(a, x)] } });
  const broken = await check(a, b);
  assert.equal(broken.branches.find((v) => v.output_binding_id === x)?.continuity, 'discontinuous');
  assert.equal(broken.branches.find((v) => v.output_binding_id === y)?.continuity, 'continuous');
  const sibling = (await service.apply(create(input('C'), load(2)), actor, opts))!;
  const foreign = sibling.usages.find((u) => u.env_job_name === 'C')!.id;
  await assert.rejects(service.apply(change, actor, { manager, occurrences: { sources: [pair(foreign, y)] } }), BadRequestException);
  await reject(runner, 'UPDATE interface_binding_sources SET upstream_binding_id = $3 WHERE tenant_id = $1 AND output_binding_id = $2', [tenantId, y, foreign]);
  const other = (await reference(runner, 'foreign')).tenantId;
  assert.deepEqual(await manager.query('SELECT * FROM interface_binding_sources WHERE tenant_id = $1', [tenantId]), []);
  await reject(runner, 'INSERT INTO interface_binding_sources (tenant_id, interface_id, interface_instance_id, output_leg_id, output_binding_id, upstream_leg_id, upstream_binding_id) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [tenantId, flow.id, path.id, flow.load, y, flow.extract, a], '42501');
  await setTenant(runner, tenantId);
  await reject(runner, 'UPDATE interface_binding_sources SET tenant_id = $2 WHERE tenant_id = $1', [tenantId, other], '42501');
  await service.apply({ operation: 'delete_binding', interface_binding_id: a }, actor, opts);
  assert.equal((await check(null, b)).branches.find((v) => v.output_binding_id === x)?.continuity, 'incomplete');
}

async function relays(runner: QueryRunner) {
  const { actor, manager, service, opts, read, create, input, load, step, relay, alternate } = await fixture(runner);
  const command = create(input('Only'), step(relay, alternate), step(relay, relay),
    load(0), { ...load(1), source_instance_id: alternate });
  const choose = (a: number, b: number) => ({
    manager, occurrences: { sources: [pair('new:' + a, 'new:3'), pair('new:' + b, 'new:4')] },
  });
  const wrong = await service.preview(command, actor, choose(1, 1));
  assert.deepEqual(wrong.blockers.map((row) => [row.code, row.params.binding, row.params.with_binding]),
    [['INTERFACE_PATH_CONTRADICTS_STEP', 'new:3', 'new:1']]);
  await assert.rejects(service.apply(command, actor, choose(1, 1)), BadRequestException);
  assert.equal((await read()).instances.length, 0);
  const path = (await service.apply(command, actor, choose(2, 1)))!;
  const [first] = (await read()).instances;
  assert.equal(first.branches.length, 2);
  assert.ok(first.branches.every((b) => b.continuity === 'continuous' && b.step_binding_ids.length === 1));
  const upstream = first.usages.find((u) => u.env_job_name === 'Only')!.id;
  await service.apply({ ...input('Another'), operation: 'create_binding', interface_instance_id: path.id }, actor, opts);
  const [second] = (await read()).instances;
  assert.deepEqual(second.branches, first.branches);
  assert.ok(second.branches.every((b) => b.input_binding_id === upstream));
  const remove = { operation: 'delete_binding', interface_binding_id: first.branches[0].step_binding_ids[0] };
  await service.apply(remove, actor, opts);
  const [third] = (await read()).instances;
  assert.deepEqual(third.branches[1], first.branches[1]);
  assert.equal(third.branches[0].continuity, 'incomplete');
  assert.deepEqual(third.branches[0].step_binding_ids, [null]);
  await service.apply({ ...remove, interface_binding_id: first.branches[1].step_binding_ids[0] }, actor, opts);
  const [last] = (await read()).instances;
  assert.ok(last.branches.every((b) => b.continuity === 'incomplete' && b.step_binding_ids[0] === null));
}

async function unresolved(runner: QueryRunner) {
  const { actor, manager, service, opts, read, create, input, load, tenantId, source, target, flow } = await fixture(runner);
  const [{ id: site }] = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city)
    VALUES ($1, 'Shared', 'FR', 'Lyon') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id)
    SELECT $1, unnest($2::uuid[]), $3`, [tenantId, [source, target], site]);
  const path = (await service.apply(create(input('A'), load(1), input('B')), actor, opts))!;
  const check = async (instance: { provisional?: boolean; effective_company_ids?: string[] }, provisional: boolean) => {
    const expected = { provisional, effective_company_ids: provisional ? [] : [site] };
    const [scope] = await runner.query(`SELECT provisional, effective_company_ids FROM
      (${interfaceInstanceCompaniesSql('$1', '$2')}) c WHERE c.interface_instance_id = $3`, [tenantId, [flow.id], path.id]);
    assert.deepEqual(scope, expected);
    assert.deepEqual({ provisional: instance.provisional, effective_company_ids: instance.effective_company_ids }, expected);
  };
  const [first] = (await read()).instances;
  await check(first, true);
  assert.equal(first.branches.length, 1);
  assert.equal(first.branches[0].input_binding_id, null);
  const output = first.branches[0].output_binding_id!;
  const [a, b] = first.usages.filter((u) => u.leg_type === 'extract');
  await service.apply({ operation: 'delete_binding', interface_binding_id: a.id }, actor, opts);
  const [second] = (await read()).instances;
  await check(second, true);
  assert.equal(second.branches[0].input_binding_id, null);
  const change = { operation: 'update_instance', interface_instance_id: path.id };
  await service.apply(change, actor, { manager });
  const [kept] = (await read()).instances;
  await check(kept, true);
  assert.equal(kept.branches[0].input_binding_id, null, 'a command that says nothing of the source answers nothing');
  await service.apply(change, actor, { manager, occurrences: { sources: [pair(b.id, output)] } });
  const [last] = (await read()).instances;
  await check(last, false);
  assert.equal(last.branches[0].input_binding_id, b.id);
  assert.equal(last.continuity, 'continuous');
}

async function mixedOwners(runner: QueryRunner) {
  const { actor, service, settings, opts, read, create, input, load, flow, common, manager } = await fixture(runner);
  const shared = { interface_leg_id: flow.extract, shared_config_id: common };
  const existing = (await service.apply(create(shared, load(0)), actor, opts))!;
  const local = (await service.apply(create(input('Other'), load(1)), actor, opts))!;
  const source = local.usages.find(u => u.interface_leg_id === flow.extract)!;
  const draft = create(shared, load(2), { interface_leg_id: flow.extract, source_binding_id: source.id }, load(3));
  const options = { manager, treatments: true, occurrences: { sources: [pair('new:0', 'new:1'), pair('new:2', 'new:3')] } };
  const preview = await service.preview(draft, actor, options);
  assert.equal(preview.reuses?.length, 2);
  assert.deepEqual(preview.blockers, []);
  const added = (await service.apply(draft, actor, { ...options, fingerprint: preview.fingerprint }))!;
  const path = (await read()).instances.find(instance => instance.id === added.id)!;
  assert.equal(path.branches.length, 2);
  assert.equal(path.usages.length, 4);
  assert.ok(path.branches.every(branch => branch.continuity === 'continuous'));
  const sharing = new InterfaceSharingCommandsService(settings);
  const edit = { operation: 'update_shared_config', shared_config_id: common, target_endpoint: '/new' };
  const changes = await sharing.preview(edit, actor, { manager, treatments: true });
  assert.deepEqual(changes.scope.interface_instances.map(row => row.id).sort(), [existing.id, added.id].sort());
  await sharing.apply(edit, actor, { manager, treatments: true, fingerprint: changes.fingerprint });
  const result = (await read()).instances.find(instance => instance.id === added.id)!;
  assert.deepEqual(result.branches, path.branches);
  assert.equal(result.usages.filter(row => row.target_endpoint === '/new').length, 1);
  assert.equal(result.usages.find(row => row.env_job_name === 'Other')!.target_endpoint, endpoints.target_endpoint);
}

assertThrowawayDatabase('occurrences');
void runSpecs('Interface occurrences', [
  ['two input occurrences, private promotion and common reuse in one creation', () => inRolledBackTransaction(mixedOwners)],
  ['C02 and C03: one release and four autonomous releases', () => inRolledBackTransaction(independentReleases)],
  ['C09: compare pairings across a permutation and a later edit', () => inRolledBackTransaction(duplicateChoices)],
  ['C02: four deliveries of one output', () => inRolledBackTransaction(fanOut)],
  ['C09: explicit independent pairs', () => inRolledBackTransaction(independent)],
  ['one relay choice per delivery, local and transferred', () => inRolledBackTransaction(relays)],
  ['no inference after removal of another candidate', () => inRolledBackTransaction(unresolved)],
]);
