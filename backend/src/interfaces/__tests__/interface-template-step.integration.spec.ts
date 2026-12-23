// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { editFlow, readFlow } from '../interface-flow-editor';
import type { FlowEdit } from '../interface-editor-command';
import { services } from './interface-instance.fixtures';
import { reference } from './interface-usage-reference';

/** A simple interface through a middleware as earlier versions wrote it: an extraction, an unused transformation, a load. */
async function template(runner: QueryRunner, tag: string) {
  const { tenantId, app, add, flush, route, path, deploy } = await reference(runner, tag);
  const person = await seedPerson(runner, tenantId, { first: 'Alex', last: 'Editor' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const records = app('Records'), lab = app('Laboratory'), pharmacy = app('Pharmacy');
  const hub = add('applications', { name: 'Hub', etl_enabled: true });
  const local = route(71, 'Orders', records, pharmacy, hub);
  const deployed = { records: deploy(records), hub: deploy(hub), pharmacy: deploy(pharmacy) };
  const instance = path(local, 'prod', deployed.records, deployed.hub, deployed.pharmacy);
  await flush();
  const manager = runner.manager;
  const { settings } = services(manager);
  const save = async (edit: FlowEdit) => editFlow(manager, actor, edit, settings, (await editFlow(manager, actor, edit, settings)).fingerprint);
  const base = { operation: 'edit_flow' as const, interface_id: local.id, flow_label: null, input_ids: [] };
  const input = (leg_id: string | null, source: string, output_ids: string[]): FlowEdit => ({ ...base, leg_id, leg_type: 'extract',
    source_application_id: source, target_application_id: null, from_relay_id: null, to_relay_id: hub, output_ids });
  const output = (input_ids: string[]): FlowEdit => ({ ...base, leg_id: local.load, leg_type: 'load',
    source_application_id: null, target_application_id: pharmacy, from_relay_id: hub, to_relay_id: null, input_ids });
  const delivery = async () => (await readFlow(manager, actor, local.id)).deliveries.find(d => d.output_leg_id === local.load)!;
  const added = async () => (await readFlow(manager, actor, local.id)).legs.find(l => l.leg_type === 'extract' && l.id !== local.extract)!.id;
  return { tenantId, manager, local, instance, deployed, records, lab, save, input, output, delivery, added };
}

/** The Flow tab, output side: the middleware dialog ticks a second input on the original output. */
async function declaredFromOutput(runner: QueryRunner) {
  const { local, lab, save, input, output, delivery, added } = await template(runner, 'template-output');
  assert.deepEqual(await delivery(), { output_leg_id: local.load, route: 'via_middleware', input_leg_ids: [local.extract],
    step_leg_ids: [], historical: true });
  await save(input(null, lab, []));
  await save(output([local.extract, await added()]));
  const after = await delivery();
  assert.equal(after.historical, false, 'the inputs are now declared');
  assert.equal(after.input_leg_ids.length, 2);
  assert.deepEqual(after.step_leg_ids, [], 'the unused transformation of the template is not a step to complete');
}

/** The Flow tab, input side: a second input feeds the output, then the original input stops feeding it. */
async function declaredFromInput(runner: QueryRunner) {
  const { local, records, lab, save, input, delivery, added } = await template(runner, 'template-input');
  await save(input(null, lab, [local.load]));
  assert.equal((await delivery()).historical, true, 'the original pair is still there');
  await save(input(local.extract, records, []));
  const after = await delivery();
  assert.deepEqual([after.historical, after.input_leg_ids, after.step_leg_ids], [false, [await added()], []]);
}

/** A transformation somebody named, or that an instance runs, is a step: it stays when the inputs are declared. */
async function documentedStays(runner: QueryRunner, proof: 'job' | 'binding') {
  const { tenantId, manager, local, instance, deployed, lab, save, input, output, delivery, added } = await template(runner, 'template-' + proof);
  if (proof === 'job') await manager.query("UPDATE interface_legs SET job_name = 'Nightly' WHERE tenant_id = $1 AND id = $2", [tenantId, local.transform]);
  else await manager.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
      environment, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'prod', $5, $5, 'active')`,
  [tenantId, local.id, instance.id, local.transform, deployed.hub]);
  assert.deepEqual((await delivery()).step_leg_ids, [local.transform]);
  await save(input(null, lab, []));
  await save(output([local.extract, await added()]));
  const after = await delivery();
  assert.deepEqual([after.historical, after.step_leg_ids], [false, [local.transform]]);
}

void runSpecs('The unused transformation of an old template', [
  ['stays out when the output declares its inputs', () => inRolledBackTransaction(declaredFromOutput)],
  ['stays out when the original input is unlinked', () => inRolledBackTransaction(declaredFromInput)],
  ['stays a step once it has a job', () => inRolledBackTransaction(runner => documentedStays(runner, 'job'))],
  ['stays a step once an instance runs it', () => inRolledBackTransaction(runner => documentedStays(runner, 'binding'))],
]);
