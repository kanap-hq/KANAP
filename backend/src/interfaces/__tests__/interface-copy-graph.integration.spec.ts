// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { versionServices } from '../../applications/__tests__/application-version.fixtures';
import { InterfaceSeriesService } from '../../interface-series/interface-series.service';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readBindingSources } from '../../interface-bindings/interface-delivery-paths';
import { readExclusions } from '../../interface-bindings/interface-instance-scope';
import { readDeliveryRoutes } from '../interface-deliveries';
import { readEffectiveBindings, readEffectiveLegs } from '../interface-usage-read';
import { readFieldReferences } from '../interface-mapping-fields';
import { IsolatedInterfaceEditor } from '../isolated-interface-editor';
import { InterfacesService } from '../services/interfaces.service';
import { services } from './interface-instance.fixtures';
import { copyModel } from './interface-copy.fixtures';

async function copies(runner: QueryRunner) {
  const manager = runner.manager;
  const fixture = await copyModel(runner);
  const { tenantId, id, other, next, direct, c, d, owner, rule } = fixture;
  const permissions = { applications: 'member' as const, infrastructure: 'reader' as const };
  const person = await seedPerson(runner,tenantId,{ first: 'Ada', last: 'Example' },permissions);
  const actor = { tenantId, userId: person.id, permissions, isAdmin: false };
  const opts = { manager, usageReader: actor, copyBindings: true };
  const plain = services(manager);
  const editor = new IsolatedInterfaceEditor(plain.settings);
  const { crud, settings } = services(manager, editor);
  const { lifecycle, sharing, instances } = versionServices(manager, editor);
  const series = new InterfaceSeriesService(new InterfacesService(plain.list,crud,plain.management,{} as any), instances,sharing,settings,editor);
  const count = async () => (await runner.query(`SELECT
    (SELECT count(*) FROM applications WHERE tenant_id=$1) AS apps,
    (SELECT count(*) FROM interfaces WHERE tenant_id=$1) AS copies,
    (SELECT count(*) FROM interface_bindings WHERE tenant_id=$1) AS usages,
    (SELECT count(*) FROM audit_log WHERE tenant_id=$1) AS events`,[tenantId]))[0];
  const verify = async (target: string, application: string) => {
    const legs = await readEffectiveLegs(manager,tenantId,[target],true);
    assert.equal(legs.length,4);
    assert.equal(legs.find(l => l.flow_label === 'Courses')?.target_application_id,application);
    const local = new Map(legs.map(l => [l.id,l]));
    const rows = await readEffectiveBindings(manager,tenantId,[target],local);
    assert.equal(rows.length,5);
    assert.deepEqual(rows.flatMap(r => r.anomalies),[]);
    const placed = rows.find(r => r.leg_type === 'direct')!;
    assert.equal(placed.job_runner_instance_id,placed.target_instance_id);
    assert.equal(rows.find(r => r.leg_type === 'transform')?.job_runner_label,'Batch server');
    const held = rows.find(r => r.shared_config_id)!;
    assert.notEqual(held.shared_config_id,owner);
    assert.deepEqual([held.status,held.result_name,held.source_endpoint,held.target_endpoint],['active','People','/people','/in']);
    const links = await manager.query('SELECT id FROM interface_connection_links WHERE tenant_id=$1 AND (shared_config_id=$2 OR interface_binding_id=$3)',
      [tenantId,held.shared_config_id,placed.id]);
    assert.equal(links.length,2);
    const history = await manager.query(`SELECT record_id FROM audit_log WHERE tenant_id=$1 AND table_name='interface_connection_links'
      AND action='create' AND record_id=ANY($2::uuid[])`, [tenantId,links.map((l: { id: string }) => l.id)]);
    assert.equal(history.length,2);
    const [snapshot] = await manager.query(`SELECT after_json FROM audit_log
      WHERE tenant_id=$1 AND table_name='interface_legs' AND record_id=$2 AND action='create'`, [tenantId,target]);
    assert.deepEqual(snapshot.after_json.filter((l: { flow_label: string }) => l.flow_label === 'Courses')
      .map((l: { target_application_id: string }) => l.target_application_id),[application]);
    const [choice] = await readBindingSources(manager,tenantId,[target]);
    assert.equal(choice.upstream_binding_id,rows.find(r => r.result_name === 'Contractors')!.id);
    const [excluded] = await readExclusions(manager,tenantId,[target]);
    assert.deepEqual(excluded.leg_ids,[placed.interface_leg_id]);
    const graph = await readDeliveryRoutes(manager,tenantId,[target]);
    assert.equal(graph.steps.length,1);
    assert.equal(graph.declarations.length,1);
    assert.equal(graph.proofs.length,1);
    const [set] = await manager.query('SELECT id FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2 AND name=$3',
      [tenantId,target,'Fields']);
    assert.equal(graph.messageLinks.length, 2);
    assert.ok(graph.messageLinks.every(l => l.mapping_set_id === set.id && l.interface_id === target));
    assert.equal(graph.messageLinks.find(l => !l.interface_instance_id)?.output_leg_id,graph.proofs[0].output_leg_id);
    assert.equal(graph.messageLinks.find(l => l.interface_instance_id === placed.interface_instance_id)?.output_leg_id,
      placed.interface_leg_id);
    assert.equal(graph.proofs[0].output_leg_id,rows.find(b => b.id === choice.output_binding_id)!.interface_leg_id);
    const refs = await readFieldReferences(manager,tenantId,[target]);
    assert.equal(refs.length,3);
    assert.ok(refs.every(r => local.has(r.leg_id) && r.rule_id !== rule));
  };
  const before = await count();
  await assert.rejects(plain.crud.duplicate(id,tenantId,person.id,opts),{status:409});
  const restricted = { ...actor, permissions: { applications: 'member' } };
  await assert.rejects(crud.previewCopy(id,{...opts,usageReader:restricted}),{status:403});
  const preview = await crud.previewCopy(id,opts);
  await assert.rejects(crud.duplicate(id,tenantId,person.id,{...opts,companyId:false,fingerprint:preview.fingerprint}),{status:400});
  await runner.query('UPDATE interface_mapping_rules SET remarks=$3 WHERE tenant_id=$1 AND id=$2',[tenantId,rule,'Changed']);
  await assert.rejects(crud.duplicate(id,tenantId,person.id,{...opts,fingerprint:preview.fingerprint}),{status:409});
  assert.deepEqual(await count(),before);
  const copy = await crud.duplicate(id,tenantId,person.id,{...opts,...await crud.previewCopy(id,opts)});
  await verify(copy.id,other);

  const [selected] = (await lifecycle.getInterfacesForMigration(other,opts)).filter(r => r.id === id);
  const beforeVersion = await count();
  const versionInput = { name:'Training 2', copyInstances:true,copyBindings:true, interfaceIds:[id],interfaceVersions:{[id]:selected.fingerprint} };
  await assert.rejects(lifecycle.createVersion(other,{ ...versionInput, interfaceVersions:{} },person.id,opts),{status:409});
  await assert.rejects(lifecycle.createVersion(other, versionInput,person.id,{...opts,usageReader:restricted}),{status:403});
  await assert.rejects(versionServices(manager).lifecycle.createVersion(other,versionInput,person.id,opts),{status:409});
  assert.deepEqual(await count(),beforeVersion);
  assert.equal(selected.app_role,'target');
  const app = await lifecycle.createVersion(other,versionInput,person.id,opts);
  const [version] = await lifecycle.getInterfacesForMigration(app.id,opts);
  await verify(version.id,app.id);

  const command = { operation:'create_interface_series', interface_id:id, model_leg_id:direct, side:'targets',
    rows:[{name:'Learning',application_id:next,deployments:[{from:c,to:d}]}] };
  const held = await count();
  const ordinary = new InterfaceSeriesService(new InterfacesService(plain.list,plain.crud,plain.management,{} as any),instances,sharing,settings);
  await assert.rejects(ordinary.preview(command,actor,opts),{status:400});
  await assert.rejects(series.preview({ ...command, model_leg_id: randomUUID() },actor,opts),{status:400});
  await assert.rejects(series.preview({ ...command, rows: [{...command.rows[0],deployments:[{from:c,to:c}]}] },actor,opts),{status:400});
  const shown = await series.preview(command,actor,opts);
  assert.deepEqual(shown.rows[0].instances.find(x => x.environment === 'qa')?.excluded,['Courses']);
  assert.equal(shown.rows[0].instances.flatMap(x => x.bindings).length,5);
  await assert.rejects(series.apply(command,actor,{ manager, fingerprint:'stale', idempotencyKey:randomUUID() }),{status:409});
  assert.deepEqual(await count(),held);
  assert.equal(shown.rows[0].interface.id,null);
  const confirmation = { manager, fingerprint:shown.fingerprint, idempotencyKey:randomUUID() };
  await runner.query('SAVEPOINT without_network');
  await runner.query("DELETE FROM role_permissions WHERE tenant_id=$1 AND resource='infrastructure'",[tenantId]);
  await assert.rejects(series.apply(command,actor,confirmation),{status:403});
  assert.deepEqual(await count(),held);
  await runner.query('ROLLBACK TO SAVEPOINT without_network');
  const result = await series.apply(command,actor,confirmation);
  await verify(result.rows[0].interface.id!,next);
  assert.deepEqual(await series.apply(command,actor,confirmation),result);
  await assert.rejects(series.apply(command,restricted,confirmation),{status:403});
}
void runSpecs('Complete interface copies', [['copy, version and series', () => inRolledBackTransaction(copies)]]);
