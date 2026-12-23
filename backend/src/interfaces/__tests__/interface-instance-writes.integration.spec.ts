// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { RecordHistoryService } from '../../audit/record-history.service';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { lockInterfaceInstances } from '../interface-instance-write';
import { seedRoute, services } from './interface-instance.fixtures';
import { interfaceInstanceOf, seedTenant, setCurrentTenant } from './interface-seed-helpers';

function groups(mg: EntityManager, tenantId: string, id: string) {
  return mg.query(
    `SELECT p.id, p.environment, p.lifecycle, count(b.id)::int AS n
       FROM interface_instances p
       LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
      WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id ORDER BY p.environment`,
    [tenantId, id],
  );
}

async function localPatches() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'move');
    const route = await seedRoute(runner, tenantId);
    const manager = runner.manager;
    const { bindings } = services(manager);
    const actor = await seedPerson(runner, tenantId, { first: 'Eve', last: 'Lee' }, { applications: 'member' });
    const opts = { manager, audit: { source: 'ai_chat', sourceRef: randomUUID() } };
    const extract = await bindings.create(route.id, {
      ...route.extract, status: 'proposed', interface_instance_id: randomUUID(), shared_leg_id: randomUUID(), shared_config_id: randomUUID(),
    }, tenantId, actor.id, opts);
    assert.ok(!('interface_instance_id' in extract || 'shared_config_id' in extract));
    const [prod] = await groups(manager, tenantId, route.id);
    assert.deepEqual(prod, { id: prod.id, environment: 'prod', lifecycle: 'deprecated', n: 1 });
    const load = await bindings.create(route.id, route.load, tenantId, actor.id, opts);
    await assert.rejects(() => bindings.create(route.id, route.load, tenantId, actor.id, opts),
      (error: any) => error.getResponse().code === 'INTERFACE_BINDING_TAKEN');
    const previewRequired = (error: any) => error.getStatus() === 409 && error.getResponse().code === 'INTERFACE_BINDING_PREVIEW_REQUIRED';
    await assert.rejects(bindings.update(extract.id, route.qaExtract, tenantId, actor.id, opts), previewRequired);
    await assert.rejects(bindings.update(load.id, route.qaLoad, tenantId, actor.id, opts), previewRequired);
    assert.deepEqual(await groups(manager, tenantId, route.id), [{ ...prod, n: 2 }]);
    const qaExtract = await bindings.create(route.id, route.qaExtract, tenantId, actor.id, opts);
    const qaLoad = await bindings.create(route.id, route.qaLoad, tenantId, actor.id, opts);
    const [, qa] = await groups(manager, tenantId, route.id);
    await runner.query("UPDATE interfaces SET updated_at = '2020-01-01' WHERE tenant_id = $1 AND id = $2", [tenantId, route.id]);
    await bindings.delete(extract.id, actor.id, opts);
    await bindings.delete(load.id, actor.id, opts);
    assert.deepEqual(await groups(manager, tenantId, route.id), [qa]);
    const removed = await runner.query(
      `SELECT a.record_id, a.parent_id, a.before_json, a.user_id, a.source, a.source_ref, i.updated_at = now() AS dated
         FROM audit_log a JOIN interfaces i ON i.tenant_id = a.tenant_id AND i.id = a.parent_id
        WHERE a.tenant_id = $1 AND a.table_name = 'interface_instances' AND a.action = 'delete'
          AND a.parent_table = 'interfaces' AND a.parent_id = $2`, [tenantId, route.id],
    );
    assert.equal(removed.length, 1);
    const [{ before_json: before, ...entry }] = removed;
    assert.deepEqual(entry, { record_id: prod.id, parent_id: route.id, user_id: actor.id,
      source: 'ai_chat', source_ref: opts.audit.sourceRef, dated: true });
    assert.equal(before.environment, 'prod');
    assert.equal(before.lifecycle, 'deprecated');
    assert.equal(before.cause, 'binding_deleted');
    const page = await new RecordHistoryService().list({
      tenantId, manager, userId: actor.id, isAdmin: false, permissions: { applications: 'member' },
    }, 'interfaces', route.id, {});
    const event = page.items.find((row) => row.subject.kind === 'interface_instance');
    assert.equal(event?.actor.kind, 'assistant');
    assert.deepEqual([event?.action, event?.subject.environment, event?.changes], ['delete', 'prod', []]);
    assert.ok(!JSON.stringify(page).includes(prod.id));
    await assert.rejects(() => underSavepoint(runner, async () => {
      await bindings.delete(qaExtract.id, actor.id, opts);
      await bindings.delete(qaLoad.id, actor.id, opts);
      assert.deepEqual(await groups(manager, tenantId, route.id), []);
      throw new Error('cancelled');
    }), /cancelled/);
    assert.deepEqual(await groups(manager, tenantId, route.id), [{ ...qa, n: 2 }]);
  });
}

async function historicalRows() {
  await inRolledBackTransaction(async (runner) => {
    const manager = runner.manager;
    const tenantId = await seedTenant(runner, 'prior');
    const route = await seedRoute(runner, tenantId);
    const { bindings } = services(manager);
    const { interface_leg_id, source_instance_id, target_instance_id } = route.extract;
    const [legacy] = await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
       VALUES ($1, $2, $3, $4, 'prod', $5, $6) RETURNING id`,
      [tenantId, route.id, await interfaceInstanceOf(runner, tenantId, route.id, 'prod'), interface_leg_id, source_instance_id, target_instance_id],
    );
    const load = await bindings.create(route.id, route.load, tenantId, null, { manager });
    const [prod] = await groups(manager, tenantId, route.id);
    assert.equal(prod.n, 2, 'an older command joins the single instance of its attachment');
    await bindings.delete(load.id, null, { manager });
    assert.deepEqual(await groups(manager, tenantId, route.id), [{ ...prod, n: 1 }], 'the remaining binding keeps its instance');

    const other = await seedTenant(runner, 'foreign');
    await assert.rejects(() => bindings.delete(legacy.id, null, { manager }), (error: any) => error.getStatus() === 404);
    assert.deepEqual(await groups(manager, other, route.id), []);
    await setCurrentTenant(runner, tenantId);
    await runner.query("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active')", [tenantId, route.id]);
    await assert.rejects(() => bindings.create(route.id, route.load, tenantId, null, { manager }), (error: any) => error.getStatus() === 409);
    assert.deepEqual((await bindings.list(route.id, { manager })).items.map((row) => row.id), [legacy.id]);
  });
}

async function copiesAndCascades() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'duplicate');
    const route = await seedRoute(runner, tenantId);
    const manager = runner.manager;
    const { bindings, crud } = services(manager);
    const opts = { manager };
    const first = await bindings.create(route.id, { ...route.extract, env_notes: 'Production only' }, tenantId, null, opts);
    await bindings.create(route.id, route.load, tenantId, null, opts);
    await bindings.create(route.id, route.qaLoad, tenantId, null, opts);
    const original = await groups(manager, tenantId, route.id);
    const [connection] = await runner.query(
      "INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Cable', 'server_to_server') RETURNING id", [tenantId],
    );
    const link = () => bindings.createConnectionLink(first.id, {
      connection_id: connection.id, shared_config_id: randomUUID(),
    }, tenantId, null, opts);
    const created = await link();
    const reused = await link();
    assert.equal(created.id, reused.id);
    for (const result of [created, reused]) {
      assert.ok(!('shared_config_id' in result || 'private_binding' in result));
    }
    assert.equal((await bindings.listConnectionLinks(first.id, tenantId, opts)).items.length, 1);
    await bindings.deleteConnectionLink(first.id, created.id, null, opts);
    assert.deepEqual((await bindings.listConnectionLinks(first.id, tenantId, opts)).items, []);
    await link();
    const [mapping] = await runner.query(
      "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, 'Map', true) RETURNING id",
      [tenantId, route.id],
    );
    await runner.query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, rule_key, order_index,
                                             operation_kind, lifecycle, environment_scope, applies_to_leg_id)
       VALUES ($1, $2, $3, 'Amount', 'amount', 1, 'direct', 'active', ARRAY['prod'], $4)`,
      [tenantId, route.id, mapping.id, route.extract.interface_leg_id],
    );
    // Copies as the dialog sends them: a reader and the fingerprint of the copy options.
    const permissions = { applications: 'member', infrastructure: 'reader' } as const;
    const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Copy' }, permissions);
    const usage = { manager, usageReader: { tenantId, userId: person.id, permissions, isAdmin: false } };
    const duplicate = async (copyBindings: boolean) =>
      crud.duplicate(route.id, tenantId, null, { ...usage, copyBindings, fingerprint: (await crud.previewCopy(route.id, usage)).fingerprint });
    const copy = await duplicate(true);
    const blank = await duplicate(false);
    assert.deepEqual(await groups(manager, tenantId, blank.id), []);
    const cloned = await groups(manager, tenantId, copy.id);
    assert.deepEqual(cloned.map((row: any) => [row.environment, row.n]), [['prod', 2], ['qa', 1]]);
    assert.notEqual(cloned[0].id, original[0].id);
    const selected = await runner.query(
      `SELECT l.leg_type FROM interface_mapping_rules m JOIN interface_legs l
         ON l.tenant_id = m.tenant_id AND l.interface_id = m.interface_id AND l.id = m.applies_to_leg_id
        WHERE m.tenant_id = $1 AND m.interface_id = $2`, [tenantId, copy.id],
    );
    assert.deepEqual(selected, [{ leg_type: 'extract' }]);
    const details = async (id: string) => (await bindings.list(id, opts)).items.map((row: any) => [row.environment, row.status, row.env_notes]).sort();
    assert.deepEqual(await details(copy.id), await details(route.id), 'statuses and environment details are kept');
    const deleted = await crud.bulkDelete([copy.id, blank.id], null, { manager, deleteRelatedBindings: true });
    assert.deepEqual(deleted, { deleted: [copy.id, blank.id], failed: [] });
    assert.deepEqual(await groups(manager, tenantId, copy.id), []);
    assert.deepEqual(await runner.query(
      "SELECT table_name FROM audit_log WHERE tenant_id = $1 AND action = 'delete' ORDER BY table_name", [tenantId],
    ), [{ table_name: 'interface_connection_links' }, { table_name: 'interfaces' }, { table_name: 'interfaces' }], 'the link its route removed above, then the copies');

    const replace = () => crud.update(route.id, { integration_route_type: 'direct' }, tenantId, null, opts);
    const needsPreview = (error: any) => error.getStatus() === 409 && error.getResponse().code === 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED';
    await assert.rejects(replace, needsPreview);
    assert.deepEqual(await groups(manager, tenantId, route.id), original);
    await runner.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2', [tenantId, route.id]);
    await assert.rejects(replace, needsPreview);
    assert.deepEqual(await groups(manager, tenantId, route.id), original);
    assert.equal((await bindings.list(route.id, opts)).items.length, 3);
    assert.equal((await bindings.listConnectionLinks(first.id, tenantId, opts)).items.length, 1);
    assert.deepEqual(await runner.query('SELECT id FROM connections WHERE tenant_id = $1', [tenantId]), [connection]);
  });
}

async function groupedResolution() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'batch');
    const route = await seedRoute(runner, tenantId);
    const parents = await lockInterfaceInstances(runner.manager, tenantId, [route.id, route.id]);
    const requested = ['qa', 'prod', 'qa'].map((environment) => ({ interface_id: route.id, environment }));
    const ids = await parents.resolve(requested);
    assert.equal(ids[0], ids[2]);
    assert.notEqual(ids[0], ids[1]);
    assert.deepEqual(await parents.resolve(requested), ids);
    await parents.cleanup(null, 'route_changed');
    await parents.cleanup(null, 'route_changed');
    assert.deepEqual(await groups(runner.manager, tenantId, route.id), []);
    const [row] = await runner.query(
      "SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances'", [tenantId],
    );
    assert.equal(row.n, 2, 'a repeated cleanup does not write another entry');
  });
}

void runSpecs('interface-instance-writes', [
  ['local patches, dates and history', localPatches],
  ['older writes, isolation and ambiguity', historicalRows],
  ['copies and cascades', copiesAndCascades],
  ['grouped resolution and cleanup', groupedResolution],
]);
