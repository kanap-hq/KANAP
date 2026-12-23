import type { QueryRunner } from 'typeorm';
import { reference } from './interface-usage-reference';
import { seedConnection, seedConnectionLink } from './interface-seed-helpers';

export async function copyModel(runner: QueryRunner) {
  const { tenantId, add, flush, app, deploy, intf, leg } = await reference(runner, 'copy');
  const source = app('Directory'), target = app('Access'), other = app('Training'), next = app('Learning');
  const hub = add('applications', { name: 'Relay', etl_enabled: true });
  const a = deploy(source), b = deploy(target), c = deploy(other), d = deploy(next), relay = deploy(hub);
  const server = add('assets', { name: 'Batch server', kind: 'vm', environment: 'prod' });
  const id = intf(49, 'People', source, target, 'via_middleware');
  const base = { interface_id: id };
  add('interface_middleware_applications', { ...base, application_id: hub });
  const input = leg(id, 'extract', 'source', 'middleware', 0);
  const step = leg(id, 'transform', 'middleware', 'middleware', 1);
  const output = leg(id, 'load', 'middleware', 'target', 2);
  const direct = leg(id, 'direct', 'source', 'target', 3);
  const owner = add('interface_shared_configs', { leg_type: 'extract', produced_format: 'json', result_name: 'People',
    job_runner_instance_id: relay, source_instance_id: a, target_instance_id: relay, env_job_name: 'Read',
    source_endpoint: '/people', target_endpoint: '/in', status: 'proposed' });
  const prod = add('interface_instances', { ...base, environment: 'prod', lifecycle: 'active' });
  const qa = add('interface_instances', { ...base, environment: 'qa', lifecycle: 'proposed' });
  const bind = (interface_leg_id: string, source_instance_id: string, target_instance_id: string, values: object = {}) =>
    add('interface_bindings', { ...base, interface_instance_id: prod, environment: 'prod', interface_leg_id,
      source_instance_id, target_instance_id, status: 'proposed', ...values });
  const shared = bind(input,a,relay,{ shared_config_id: owner, status: 'active' });
  const extra = bind(input,a,relay,{ result_name: 'Contractors', env_job_name: 'External' });
  bind(step,relay,relay,{ job_runner_asset_id: server });
  const load = bind(output,relay,b);
  const delivery = bind(direct,a,c,{ job_runner_instance_id: c, env_job_name: 'Publish' });
  const set = add('interface_mapping_sets', { ...base, name: 'Fields', is_default: true });
  add('interface_message_links', { ...base, output_leg_id: output, output_type: 'load', mapping_set_id: set });
  add('interface_message_links', { ...base, output_leg_id: direct, output_type: 'direct', mapping_set_id: set, interface_instance_id: prod });
  const rule = add('interface_mapping_rules', { ...base, mapping_set_id: set, title: 'Identifier', environment_scope: ['prod'],
    lifecycle: 'active', applies_to_leg_id: output, source_bindings: '[{"path":"code"}]', target_bindings: '[{"path":"id"}]' });
  await flush();
  const q = (sql: string, ...args: unknown[]) => runner.query(sql,[tenantId,id,...args]);
  await q(`UPDATE interface_legs SET source_application_id=CASE WHEN from_role='source' THEN $3::uuid END,
    target_application_id=CASE WHEN leg_type='direct' THEN $4::uuid WHEN leg_type='load' THEN $5::uuid END,
    from_relay_id=CASE WHEN from_role='middleware' THEN $6::uuid END, to_relay_id=CASE WHEN to_role='middleware' THEN $6::uuid END,
    sources_confirmed=CASE WHEN leg_type='load' THEN true END, flow_label=CASE WHEN leg_type='direct' THEN 'Courses' END
    WHERE tenant_id=$1 AND interface_id=$2`, source,other,target,hub);
  await q('INSERT INTO interface_instance_exclusions(tenant_id,interface_id,interface_instance_id,interface_leg_id) VALUES ($1,$2,$3,$4)',qa,direct);
  await q('INSERT INTO interface_leg_contributions(tenant_id,interface_id,input_leg_id,output_leg_id) VALUES ($1,$2,$3,$4)', input,output);
  await q('INSERT INTO interface_delivery_steps(tenant_id,interface_id,output_leg_id,step_leg_id,position) VALUES ($1,$2,$3,$4,0)',output,step);
  await q(`INSERT INTO interface_binding_sources(tenant_id,interface_id,interface_instance_id,output_leg_id,output_binding_id,upstream_leg_id,upstream_binding_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,prod,output,load,input,extra);
  await q(`INSERT INTO interface_mapping_fields(tenant_id,interface_id,rule_id,side,position,leg_id,leg_type)
    VALUES ($1,$2,$3,'source',0,$4,'extract'), ($1,$2,$3,'target',0,$5,'load'), ($1,$2,$3,'place',0,$6,'transform')`,rule,input,output,step);
  const connection = await seedConnection(runner, tenantId, 'Directory service');
  await seedConnectionLink(runner,tenantId,connection,{ shared_config_id: owner });
  await seedConnectionLink(runner,tenantId,connection,{ interface_binding_id: delivery });
  return { tenantId,server,id,other,next,c,d,direct,extra,owner,shared,rule,qa,prod };
}
