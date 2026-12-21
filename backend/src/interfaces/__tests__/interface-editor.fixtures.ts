import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { applyMappingChange, previewMappingChange } from '../interface-mapping-change';
import { reference } from './interface-usage-reference';

export async function editorFixture(runner: QueryRunner) {
  const { add, flush, tenantId, intf, deploy, app } = await reference(runner, 'editor');
  const person = await seedPerson(runner, tenantId, { first: 'Alex', last: 'Editor' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const ad = app('Directory'), hr = app('HR'), access = app('Access'), training = app('Training'), time = app('Time');
  const hub = add('applications', { name: 'Relay', etl_enabled: true });
  const interface_id = intf(49, 'Employees', hr, training, 'via_middleware');
  const common = { interface_id };
  add('interface_middleware_applications', { ...common, application_id: hub });
  const instance = add('interface_instances', { ...common, environment: 'prod', lifecycle: 'active' });
  const deployments = new Map([ad, hr, access, training, time, hub].map(a => [a, deploy(a)]));
  const path = (leg_type: string, flow_label: string, from: string, to: string) => {
    const interface_leg_id = add('interface_legs', { ...common, flow_label, leg_type, order_index: order++,
      trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json',
      from_role: from === hub ? 'middleware' : 'source', to_role: to === hub ? 'middleware' : 'target',
      source_application_id: from === hub ? null : from, target_application_id: to === hub ? null : to,
      from_relay_id: from === hub ? hub : null, to_relay_id: to === hub ? hub : null,
      sources_confirmed: leg_type === 'load' ? true : null });
    add('interface_bindings', { ...common, interface_instance_id: instance, interface_leg_id,
      source_instance_id: deployments.get(from), target_instance_id: deployments.get(to), environment: 'prod', status: 'active' });
    return interface_leg_id;
  };
  let order = 1;
  const accounts = path('extract', 'Accounts', ad, hub);
  const people = path('extract', 'People', hr, hub);
  const step = path('transform', 'Badge', hub, hub);
  const badge = path('load', 'Badges', hub, access);
  const course = path('load', 'Jobs', hub, training);
  const direct = path('direct', 'Absences', hr, time);
  const mapping_set_id = add('interface_mapping_sets', { ...common, name: 'Employees', is_default: true });
  for (const output_leg_id of [badge, course]) add('interface_message_links', {
    ...common, output_leg_id, output_type: 'load', mapping_set_id,
  });
  const group_id = add('interface_mapping_groups', { ...common, mapping_set_id, title: 'Head', order_index: 1 });
  const rule = (title: string, paths: string[], key: string) => add('interface_mapping_rules', {
    ...common, mapping_set_id, group_id, title, source_bindings: JSON.stringify(paths.map(path => ({ path }))),
    target_bindings: JSON.stringify([{ path: key }]), condition_text: 'Active', remarks: 'Example',
  });
  const card = rule('Badge', ['account.active', 'contract.current'], 'badge');
  const job = rule('Job', ['job'], 'job');
  await flush();
  await runner.query(`INSERT INTO interface_leg_contributions(tenant_id,interface_id,input_leg_id,output_leg_id)
    VALUES ($1,$2,$3,$5),($1,$2,$4,$5),($1,$2,$4,$6)`, [tenantId, interface_id, accounts, people, badge, course]);
  await runner.query(`INSERT INTO interface_delivery_steps(tenant_id,interface_id,output_leg_id,step_leg_id,position)
    VALUES ($1,$2,$3,$4,0)`, [tenantId, interface_id, badge, step]);
  // Adding a potential source clears old confirmations, even during a bulk insert.
  await runner.query(`UPDATE interface_legs SET sources_confirmed = true
    WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'load'`, [tenantId, interface_id]);
  const change = { interface_id, decisions: [
    { rule_id: card, field_legs: { source: [accounts, people], target: [badge], place: step } },
    { rule_id: job, field_legs: { source: [people], target: [course], place: null } },
  ] };
  const { fingerprint } = await previewMappingChange(runner.manager, actor, change);
  await applyMappingChange(runner.manager, actor, change, fingerprint);
  return { actor, person, interface_id, mapping_set_id, badge, step, card, job, course, people, accounts, direct, hr, training, hub };
}
