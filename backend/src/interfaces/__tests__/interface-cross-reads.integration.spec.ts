// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readApplicationInterfaces, readMiddlewareLegInventory } from '../interface-application-read';
import { readInterfaceMap } from '../interface-map-read';
import { parseInterfaceInstanceSelection } from '../interface-instance-selection';
import { readInterfaceUsageImpact } from '../interface-usage-impact';
import { editorFixture } from './interface-editor.fixtures';
import { seedConnection, seedConnectionLink } from './interface-seed-helpers';
import { readLinkRows } from '../../connections/services/connections-list.service';
import { services } from './interface-instance.fixtures';

async function mixed() {
  await inRolledBackTransaction(async runner => {
    const { manager } = runner;
    const w = await editorFixture(runner);
    const { actor, interface_id: id } = w;
    const { tenantId } = actor;
    const { list, crud } = services(manager);
    const opts = { manager, usageReader: actor };
    const selection = parseInterfaceInstanceSelection({ environment: 'prod' });
    const map = () => readInterfaceMap(manager, tenantId, actor, { selection, lifecycles: ['active'], includeBindings: true });
    const peers = async (app: string) => (await readApplicationInterfaces(manager, tenantId, actor, app)).items[0].counterparts?.map(a => a.name);
    const impact = () => readInterfaceUsageImpact(manager, tenantId, { kind: 'mapping_rule', id: w.job }, actor);
    const { items: [item] } = await list.list({ q: 'Directory' }, opts);
    assert.equal(item.source_application_id, null);
    assert.equal(item.target_application_id, null);
    assert.equal(item.integration_route_type, null);
    assert.equal(item.target_application_name, 'Access, Time, Training');
    assert.deepEqual(item.integration_routes, ['direct', 'via_middleware']);
    for (const q of ['Absences', 'account.active', 'Directory', 'Access', 'relay']) {
      assert.deepEqual((await list.listIds({ q }, opts)).ids, [id]);
    }
    for (const [field, value] of [['source_application_name', 'Directory'], ['target_application_name', 'Time'],
      ['integration_route_type', 'direct'], ['integration_route_type', 'via_middleware']]) {
      const query = { filters: { [field]: { filterType: 'set', values: [value] } }, sort: field + ':asc' };
      assert.deepEqual((await list.listIds(query, opts)).ids, [id]);
      assert.equal((await list.list(query, opts)).total, 1);
    }
    for (const model of [{ filterType: 'set', mode: 'exclude', values: ['Directory'] },
      { filterType: 'text', type: 'notContains', filter: 'Dir' }]) {
      assert.deepEqual((await list.listIds({ filters: { source_application_name: model } }, opts)).ids, []);
    }
    const graph = await map();
    const pairs = graph.interfaces[0].business_pairs;
    assert.equal(pairs.length, 4);
    assert.deepEqual(pairs.map(p => p.binding_ids.length).sort(), [1, 2, 3, 3]);
    const directory = graph.nodes.find(n => n.name === 'Directory')!;
    assert.equal(pairs.some(p => p.source_application_id === directory.id && p.target_application_id === w.training), false);
    assert.deepEqual(await peers(directory.id), ['Access']);
    assert.deepEqual(await peers(w.hr), ['Access', 'Time', 'Training']);
    assert.deepEqual(await peers(w.training), ['HR']);
    assert.equal((await impact()).binding_ids.length, 2);
    const inventory = await readMiddlewareLegInventory(manager, tenantId, actor, w.hub, { limit: 50, offset: 0 });
    assert.deepEqual(inventory.items.map(row => row.business_application?.name).sort(), ['Access', 'Directory', 'HR', 'Training']);
    await assert.rejects(crud.update(id, { integration_route_type: 'direct' }, tenantId, actor.userId, { manager }), ConflictException);
    await assert.rejects(readInterfaceMap(manager, tenantId, { ...actor, permissions: {} },
      { selection, lifecycles: ['active'], includeBindings: true }), ForbiddenException);

    const network = await seedConnection(runner, tenantId, 'Delivery');
    const [course] = await manager.query('SELECT id FROM interface_bindings WHERE tenant_id=$1 AND interface_leg_id=$2', [tenantId, w.course]);
    await seedConnectionLink(runner, tenantId, network, { interface_binding_id: course.id });
    const [link] = await readLinkRows(manager, tenantId, network);
    assert.deepEqual([link.source_application_id, link.target_application_id], [w.hr, w.training]);
    await manager.query(`INSERT INTO interface_instances(tenant_id,interface_id,environment,name,lifecycle)
      VALUES ($1,$2,'qa','Pending','proposed')`, [tenantId, id]);
    assert.equal((await crud.get(id, { include: 'instances' }, opts)).instances_without_usage, 1);

    const instance = graph.interfaces[0].instances[0].interface_instance_id;
    await manager.query('DELETE FROM interface_bindings WHERE tenant_id=$1 AND interface_instance_id=$2 AND interface_leg_id=$3',
      [tenantId, instance, w.course]);
    const undeployed = await map();
    assert.equal(undeployed.interfaces[0].business_pairs.length, 3, 'a flow deployed nowhere is not drawn');
    assert.equal(undeployed.nodes.some(n => n.id === w.training), false);
    await manager.query(`INSERT INTO interface_instance_exclusions(tenant_id,interface_id,interface_instance_id,interface_leg_id)
      VALUES ($1,$2,$3,$4)`, [tenantId, id, instance, w.course]);
    await manager.query("UPDATE interface_bindings SET status='retired' WHERE tenant_id=$1 AND interface_instance_id=$2", [tenantId, instance]);
    const after = await map();
    assert.equal(after.interfaces[0].business_pairs.length, 3);
    assert.equal(after.interfaces[0].instances[0].computed_lifecycle, 'retired');
    assert.equal(after.interfaces[0].instances[0].lifecycle, 'retired');
    assert.equal(after.nodes.some(n => n.id === w.training), false);
    assert.deepEqual(await peers(w.hr), ['Access', 'Time']);
    const [unbound] = (await readApplicationInterfaces(manager, tenantId, actor, w.training)).items;
    assert.deepEqual(unbound.roles, ['target']);
    assert.deepEqual(unbound.counterparts, []);
    assert.deepEqual((await impact()).binding_ids, []);
    assert.deepEqual((await readApplicationInterfaces(manager, tenantId, actor, w.training, selection)).items, []);
  });
}

void runSpecs('Cross-module interface reads', [['mixed deliveries, scope and local lifecycle', mixed]]);
