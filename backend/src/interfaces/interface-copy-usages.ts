import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs } from '../audit/audit.service';
import { InterfaceBinding } from '../interface-bindings/interface-binding.entity';
import { keepSources, readBindingSources } from '../interface-bindings/interface-delivery-paths';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { ownerValues } from '../interface-bindings/interface-treatment-reuse';
import { copyChanged, replaceApp, type Replacement } from './interface-copy';
import { insertCopiedFlows, readCopyFlows, type CopyForCompanyPlan } from './interface-copy-for-company';
import type { LocalLeg } from './interface-deliveries';
import { requiredId } from './interface-mapping-fields';
import { InterfaceSharedConfig } from './interface-shared-config.entity';
import { InterfaceSharedLeg } from './interface-shared-leg.entity';
import { readEffectiveBindings } from './interface-usage-read';

export type GraphCopy = {
  source: string; target: string; legs: Map<string, string>; change?: Replacement; plan?: CopyForCompanyPlan | null;
};

/** A selection of copies owns its definitions and treatments. Two usages of one configuration
 * still share one technical owner unless the chosen deployments now differ. Statuses are kept,
 * unless `status` gives the one every copied instance, binding and configuration starts with.
 * `outside`: the refusal when an instance serves a company its copy does not have. */
export async function copyUsages(
  mg: EntityManager, tenant: string, copies: GraphCopy[], legs: LocalLeg[], userId: string, sourceRef: string,
  { status, outside = copyChanged }: { status?: string; outside?: () => Error } = {},
) {
  const ids = [...new Set(copies.map(c => c.source))];
  const byLeg = new Map(legs.map(l => [l.id, l]));
  const flows = await readCopyFlows(mg, tenant, ids);
  const usages = await readEffectiveBindings(mg, tenant, ids, byLeg);
  const sources = await readBindingSources(mg, tenant, ids);
  const excluded = new Map((await readExclusions(mg, tenant, ids)).map(x => [x.instance_id, x.leg_ids]));
  const definitions = new Map<string, InterfaceSharedLeg>();
  const configs = new Map<string, InterfaceSharedConfig>();
  const attachments = new Map<string, string>();
  const bindings: InterfaceBinding[] = [];
  const owners: { old: string; id: string; shared: boolean }[] = [];
  const outputs: string[][] = [], selections: string[][] = [];
  const exclusions: string[][] = [];
  const choices: (string | null)[][] = [];
  const instances: typeof flows = [];
  const defs = mg.getRepository(InterfaceSharedLeg);
  const treatments = mg.getRepository(InterfaceSharedConfig);
  const repo = mg.getRepository(InterfaceBinding);
  const originals = new Map((await mg.query<Array<{ id: string; shared_leg_id: string | null; status: string }>>(
    'SELECT id, shared_leg_id, status FROM interface_shared_configs WHERE tenant_id=$1 AND id=ANY($2::uuid[])',
    [tenant, usages.flatMap(b => b.shared_config_id ?? [])])).map(row => [row.id, row]));
  for (const { source, target, legs: mapped, change, plan } of copies) {
    for (const [old, id] of mapped) {
      const leg = byLeg.get(old)!;
      if (!leg.shared_leg_id) continue;
      const business = replaceApp(leg.business_application_id, change?.leg && change.leg !== old ? undefined : change);
      const relay = replaceApp(leg.middleware_application_id, change?.leg ? undefined : change);
      if (!business || !relay || !leg.shared_leg_name || (leg.leg_type !== 'extract' && leg.leg_type !== 'load')) throw copyChanged();
      const key = [leg.shared_leg_id,business,relay].join(':');
      if (!definitions.has(key)) {
        const definition = defs.create({
          id: randomUUID(), tenant_id: tenant, name: leg.shared_leg_name, leg_type: leg.leg_type,
          business_application_id: business, middleware_application_id: relay, trigger_type: leg.trigger_type!,
          integration_pattern: leg.integration_pattern!, data_format: leg.data_format!, job_name: leg.job_name,
        });
        definitions.set(key, definition);
      }
      attachments.set(id, definitions.get(key)!.id);
    }

    for (const [old, id] of mapped) {
      if (byLeg.get(old)?.to_role === 'target') outputs.push([target, old, id]);
    }
    const parents = new Map<string, string>();
    const selected = plan && new Set(plan.interface_instances.filter(p => p.copied).map(p => p.id));
    const planned = plan && new Map(plan.bindings.map(b => [b.binding_id, b]));
    for (const flow of flows.filter(p => p.interface_id === source)) {
      if (selected && !selected.has(flow.id)) continue;
      const id = randomUUID();
      parents.set(flow.id, id);
      selections.push([target, flow.id, id]);
      instances.push({ ...flow, id, interface_id: target, company_ids: plan ? [] : flow.company_ids, lifecycle: status ?? flow.lifecycle });
      for (const leg of excluded.get(flow.id) ?? []) exclusions.push([target, id, requiredId(mapped, leg)]);
    }
    const local = new Map<string, InterfaceBinding>();
    for (const b of usages.filter(row => row.interface_id === source)) {
      const entry = planned?.get(b.id);
      if (planned && entry && !entry.copied) continue;
      if ((planned && (!entry?.source || !entry.target)) || b.anomalies.some(a => a !== 'unknown_environment')) throw copyChanged();
      const move = change?.leg && change.leg !== b.interface_leg_id ? undefined : change;
      const deployment = (id: string, app: string | null) => move && move.from === app ? requiredId(move.deployments, id) : id;
      const ends = {
        source_instance_id: entry?.source?.id ?? (move?.side === 'targets' ? b.source_instance_id : deployment(b.source_instance_id, b.source_application_id)),
        target_instance_id: entry?.target?.id ?? (move?.side === 'sources' ? b.target_instance_id : deployment(b.target_instance_id, b.target_application_id)),
      };
      const values = ownerValues(b);
      if (!move?.leg) values.integration_tool_application_id = replaceApp(values.integration_tool_application_id, move);
      const runner = b.job_runner_instance_id;
      if (runner && runner === b.source_instance_id && runner === b.target_instance_id && ends.source_instance_id !== ends.target_instance_id) {
        throw copyChanged();
      }
      if (runner) values.job_runner_instance_id = runner === b.source_instance_id ? ends.source_instance_id
        : runner === b.target_instance_id ? ends.target_instance_id : move?.deployments.get(runner) ?? runner;
      const copy = repo.create({
        id: randomUUID(), tenant_id: tenant, interface_id: target, interface_leg_id: requiredId(mapped,b.interface_leg_id),
        interface_instance_id: requiredId(parents,b.interface_instance_id), environment: b.environment, status: status ?? b.status, ...ends,
        trigger_type: b.trigger_type, integration_pattern: b.integration_pattern,
      });
      if (b.shared_config_id) {
        const old = originals.get(b.shared_config_id);
        if (!old) throw copyChanged();
        const definition = old.shared_leg_id && old.shared_leg_id === b.leg_shared_leg_id
          ? requiredId(attachments, copy.interface_leg_id) : null;
        const key = [b.shared_config_id,ends.source_instance_id,ends.target_instance_id,values.job_runner_instance_id].join(':');
        if (!configs.has(key)) {
          if (!values.produced_format || !b.leg_type) throw copyChanged();
          const config = treatments.create({ ...values, ...ends, produced_format: values.produced_format, tenant_id: tenant,
            leg_type: b.leg_type, id: randomUUID(), shared_leg_id: definition, status: status ?? old.status });
          configs.set(key, config);
          owners.push({ old: b.shared_config_id, id: config.id, shared: true });
        }
        const owner = configs.get(key)!;
        // A treatment can have several origins. Its legacy definition is optional and
        // meaningful only if all usages agree. Ownership stays with the same configuration.
        if (owner.shared_leg_id !== definition) owner.shared_leg_id = null;
        copy.shared_config_id = owner.id;
      } else {
        Object.assign(copy, values);
        owners.push({ old: b.id, id: copy.id, shared: false });
      }
      local.set(b.id, copy);
      bindings.push(copy);
    }
    // A copy for a company leaves some usages out: an output keeps the sources that follow it.
    const follows = (id: string) => local.has(id) || !planned || !!planned.get(id)?.copied;
    for (const row of keepSources(sources.filter(s => s.interface_id === source && follows(s.output_binding_id)), follows)) {
      const output = local.get(row.output_binding_id);
      const upstream = row.upstream_binding_id && local.get(row.upstream_binding_id);
      if (!output || (row.upstream_binding_id && !upstream)) throw copyChanged();
      choices.push([target, requiredId(parents,row.interface_instance_id), output.id, output.interface_leg_id,
        requiredId(mapped,row.upstream_leg_id), upstream ? upstream.id : null]);
    }
  }

  if (definitions.size) {
    const names: { name: string }[] = await mg.query('SELECT name FROM interface_shared_legs WHERE tenant_id=$1', [tenant]);
    const used = new Set(names.map(d => d.name.trim().toLowerCase()));
    for (const def of definitions.values()) {
      const base = def.name;
      for (let n = 2; used.has(def.name.trim().toLowerCase()); n++) def.name = base + ' (' + n + ')';
      used.add(def.name.trim().toLowerCase());
    }
    await defs.insert([...definitions.values()]);
    await mg.query(`UPDATE interface_legs l SET shared_leg_id=x.definition, trigger_type=NULL, integration_pattern=NULL,
      data_format=NULL, job_name=NULL FROM unnest($2::uuid[],$3::uuid[]) x(id,definition)
      WHERE l.tenant_id=$1 AND l.id=x.id`, [tenant,[...attachments.keys()],[...attachments.values()]]);
  }
  const byConfig = new Map([...configs.values()].map(row => [row.id, row]));
  for (const binding of bindings) {
    if (binding.shared_config_id) binding.shared_leg_id = byConfig.get(binding.shared_config_id)!.shared_leg_id;
  }
  if (configs.size) await treatments.insert([...configs.values()]);
  const written = await insertCopiedFlows(mg, tenant, instances, outside);
  if (written.size !== instances.length) throw copyChanged();
  // A set name is unique within its interface. Both sides are locked and the
  // target sets were cloned unchanged before copying the instances.
  if (selections.length && outputs.length) await mg.query(`
    INSERT INTO interface_message_links (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id)
    SELECT $1, p.target, o.new_id, a.output_type, p.new_id, copy.id
      FROM interface_message_links a
      JOIN unnest($2::uuid[],$3::uuid[],$4::uuid[]) p(target,old_id,new_id) ON p.old_id=a.interface_instance_id
      JOIN unnest($5::uuid[],$6::uuid[],$7::uuid[]) o(target,old_id,new_id) ON o.old_id=a.output_leg_id AND o.target=p.target
      LEFT JOIN interface_mapping_sets s ON s.tenant_id=$1 AND s.id=a.mapping_set_id
      LEFT JOIN interface_mapping_sets copy ON copy.tenant_id=$1 AND copy.interface_id=p.target AND copy.name=s.name
     WHERE a.tenant_id=$1 AND a.interface_id=ANY($8::uuid[])`,
  [tenant, ...[selections,outputs].flatMap(rows => [0,1,2].map(i => rows.map(row => row[i]))), ids]);
  for (let i=0; i<bindings.length; i+=500) await repo.insert(bindings.slice(i,i+500));
  const columns = (rows: (string | null)[][]) => rows[0].map((_, i) => rows.map(row => row[i]));
  if (exclusions.length) await mg.query(`INSERT INTO interface_instance_exclusions(tenant_id,interface_id,interface_instance_id,interface_leg_id)
    SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::uuid[])`, [tenant,...columns(exclusions)]);
  if (choices.length) await mg.query(`INSERT INTO interface_binding_sources(tenant_id,interface_id,interface_instance_id,
    output_binding_id,output_leg_id,upstream_leg_id,upstream_binding_id)
    SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::uuid[],$5::uuid[],$6::uuid[],$7::uuid[])`, [tenant,...columns(choices)]);
  const links = owners.length ? await mg.query<Array<{ id: string; shared_config_id: string; interface_binding_id: string }>>(
    `INSERT INTO interface_connection_links(tenant_id,interface_binding_id,shared_config_id,connection_id,notes)
    SELECT $1, CASE WHEN NOT x.shared THEN x.id END, CASE WHEN x.shared THEN x.id END, l.connection_id, l.notes
      FROM unnest($2::uuid[],$3::uuid[],$4::boolean[]) x(original,id,shared)
      JOIN interface_connection_links l ON l.tenant_id=$1 AND
        ((x.shared AND l.shared_config_id=x.original) OR (NOT x.shared AND l.interface_binding_id=x.original)) RETURNING *`,
  [tenant, owners.map(o => o.old),owners.map(o => o.id),owners.map(o => o.shared)]) : [];
  const parents = new Map(bindings.map(b => [b.id, b.interface_id]));
  const origin = (id: string | null) => id ? { table: 'interface_shared_legs' as const, id } : undefined;
  const event = { action: 'create', before: null, userId, sourceRef };
  await writeAuditLogs(mg, [
    ...[...definitions.values()].map(d => ({ ...event, table: 'interface_shared_legs', recordId: d.id, after: d })),
    ...[...configs.values()].map(c => ({ ...event, table: 'interface_shared_configs', recordId: c.id, after: c, parent: origin(c.shared_leg_id) })),
    ...links.map(l => ({ ...event, table: 'interface_connection_links', recordId: l.id, after: l,
      parent: l.shared_config_id ? origin(byConfig.get(l.shared_config_id)!.shared_leg_id)
        : { table: 'interfaces' as const, id: requiredId(parents, l.interface_binding_id) } })),
  ]);
}
