// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { readLinkRows } from '../../connections/services/connections-list.service';
import { seedConnection, seedConnectionLink } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { InterfaceFileExportService } from '../../interface-files/interface-file-export';
import { services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { reference } from '../../interfaces/__tests__/interface-usage-reference';
import { readInterfaceExchanges } from '../../interfaces/interface-exchange-read';
import { readInterfacePaths, type InterfacePath } from '../../interfaces/interface-usage-read';
import { countCatalogUsage } from '../../it-ops-settings/catalog-usage';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';

async function localStatuses(runner: QueryRunner) {
  const { tenantId, add, app, deploy, route, flush } = await reference(runner, 'local');
  const source = app('Source'), hub = app('Hub'), target = app('Target');
  const flow = route(20, 'Orders', source, target, hub);
  const origin = deploy(source), relay = deploy(hub);
  const destinations = Array.from({ length: 4 }, (_, i) =>
    add('app_instances', { application_id: target, environment: 'prod', name: `Site ${i + 1}` }));
  await flush();
  await runner.query('SET CONSTRAINTS uq_app_instances_env_companies_name IMMEDIATE');
  const link = await seedConnection(runner, tenantId, 'Connection');
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Local' }, { applications: 'member', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const } };
  const manager = runner.manager;
  const { settings } = services(manager);
  const instances = new InterfaceInstanceCommandsService(settings);
  const opts = { manager, localStatuses: true };
  const compare = async () => (await readInterfaceExchanges(manager, actor, [flow.id], settings))[0].instances;
  const count = async (code: string) => (await countCatalogUsage(manager, tenantId, 'lifecycleStates', { code }))
    .find((item) => item.record === 'interface_bindings')?.count ?? 0;
  const create = (i: number) => ({
    operation: 'create_instance', interface_id: flow.id, environment: 'prod', lifecycle: 'proposed',
    bindings: [
      { interface_leg_id: flow.extract, source_instance_id: origin, target_instance_id: relay, ...(i ? {} : { status: 'active' }) },
      { interface_leg_id: flow.load, source_instance_id: relay, target_instance_id: destinations[i] },
    ],
  });
  const paths: InterfacePath[] = [];
  for (const i of destinations.keys()) paths.push((await instances.apply(create(i), actor, opts))!);
  assert.deepEqual(paths.map(p => p.lifecycle), ['active', 'proposed', 'proposed', 'proposed']);
  const [first, second] = paths;
  const active = first.usages.find((u) => u.interface_leg_id === flow.extract)!.id;
  const other = second.usages.find((u) => u.interface_leg_id === flow.extract)!.id;
  for (const path of paths) await seedConnectionLink(runner, tenantId, link, { interface_binding_id: path.usages.find((u) => u.interface_leg_id === flow.extract)!.id });
  const linked = await readLinkRows(manager, tenantId, link);
  assert.equal(linked.length, 4);
  assert.ok(linked.every((u) => u.binding_status === (u.binding_id === active ? 'active' : 'proposed')));
  assert.equal(await count('proposed'), 7);
  assert.equal(await count('active'), 1);
  const compared = await compare();
  assert.deepEqual(compared.filter((p) => p.lifecycle_differs).map((p) => p.id), [first.id]);
  assert.equal(compared.find((p) => p.id === first.id)!.computed_lifecycle, 'active');
  assert.ok(compared.every((p) => p.legacy_lifecycle === 'proposed'));
  const files = new InterfaceFileExportService({ listIds: async () => ({ ids: [flow.id], total: 1 }) } as any);
  assert.ok((await files.exportInterfaceFile(manager, actor, {}, 'en', 'csv')).rows > 0, 'each usage writes its own status');

  const update = { operation: 'update_binding', interface_binding_id: other, status: 'active' };
  const preview = await instances.preview(update, actor, opts);
  await assert.rejects(instances.apply({ ...update, status: 'obsolete' }, actor, opts), BadRequestException);
  await assert.rejects(instances.apply(update, { ...actor, permissions: { applications: 'reader' } },
    { ...opts, fingerprint: preview.fingerprint }), ForbiddenException);
  await assert.rejects(instances.apply(update, { ...actor, tenantId: randomUUID() }, opts), ForbiddenException);

  await manager.query("UPDATE interface_bindings SET updated_at = '2001-01-01' WHERE tenant_id = $1 AND interface_id = $2", [tenantId, flow.id]);
  const changed = () => manager.query("SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND updated_at > '2002-01-01'", [tenantId, flow.id]);
  const fresh = await instances.preview(update, actor, opts);
  const sourceRef = randomUUID();
  await instances.apply(update, actor, { ...opts, fingerprint: fresh.fingerprint, audit: { sourceRef } });
  assert.deepEqual(await manager.query(`SELECT record_id, before_json->>'status' AS previous, after_json->>'status' AS current
    FROM audit_log WHERE tenant_id = $1 AND source_ref = $2`, [tenantId, sourceRef]),
  [{ record_id: other, previous: 'proposed', current: 'active' }]);
  await assert.rejects(instances.apply(update, actor, { ...opts, fingerprint: fresh.fingerprint }), ConflictException);
  assert.deepEqual(await changed(), [{ id: other }]);
  assert.equal((await compare()).filter((p) => p.lifecycle_differs).length, 2);
  assert.deepEqual((await readInterfacePaths(manager, tenantId, [flow.id])).map(p => p.lifecycle).sort(), ['active', 'active', 'proposed', 'proposed']);
  const edits = { operation: 'update_bindings', interface_instance_id: second.id,
    bindings: second.usages.map((u) => ({ interface_binding_id: u.id, status: 'proposed' })) };
  await instances.apply(edits, actor, opts);
  assert.deepEqual(await changed(), [{ id: other }]);

  const remove = async (interface_binding_id: string) => {
    const command = { operation: 'delete_binding', interface_binding_id };
    const { fingerprint } = await instances.preview(command, actor, opts);
    await instances.apply(command, actor, { ...opts, fingerprint });
  };
  await remove(active);
  assert.ok((await compare()).every((p) => !p.lifecycle_differs));
  await remove(first.usages.find((u) => u.id !== active)!.id);
  assert.equal((await compare()).length, 3);
  assert.equal(await count('active'), 0);
  const simple = { ...create(1), lifecycle: undefined };
  const path = await instances.apply({ ...simple, bindings: [
    { interface_leg_id: flow.extract, source_instance_id: origin, target_instance_id: relay },
    { interface_leg_id: flow.load, source_instance_id: relay, target_instance_id: destinations[0] },
  ] }, actor, opts);
  assert.deepEqual(path!.usages.map((u) => u.status), ['active', 'active']);
}

void runSpecs('Interface usage status', [
  ['four production instances on the same deployments, one active usage', () => inRolledBackTransaction(localStatuses)],
]);
