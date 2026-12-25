import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs } from '../audit/audit.service';
import { InterfaceBinding } from '../interface-bindings/interface-binding.entity';
import { keepSources, readBindingSources } from '../interface-bindings/interface-delivery-paths';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { cellOf, findJobTwins, insertJobs, jobEntries, lockJobs, writeFlowJobs, type PlannedJob } from '../interface-bindings/interface-job-writes';
import { jobPlace, type InterfaceJob } from './interface-jobs';
import { copyChanged, type Replacement } from './interface-copy';
import { insertCopiedFlows, readCopyFlows, type CopyForCompanyPlan } from './interface-copy-for-company';
import type { LocalLeg } from './interface-deliveries';
import { requiredId } from './interface-mapping-fields';
import { readEffectiveBindings } from './interface-usage-read';

export type GraphCopy = {
  source: string; target: string; legs: Map<string, string>; change?: Replacement; plan?: CopyForCompanyPlan | null;
};

/** Each copied flow has the jobs of its source and its own network links. A job that runs on a deployment the copy replaces
 * becomes the job of that name at the new place, created with the same settings when there is none. Statuses are kept,
 * unless `status` gives the one every copied instance and binding starts with.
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
  const bindings: InterfaceBinding[] = [];
  const owners: { old: string; id: string }[] = [];
  const outputs: string[][] = [], selections: string[][] = [];
  const exclusions: string[][] = [];
  const choices: (string | null)[][] = [];
  const instances: typeof flows = [];
  const placed: Array<{ id: string; source: string; target: string; job: InterfaceJob; runner_instance_id: string | null }> = [];
  const repo = mg.getRepository(InterfaceBinding);
  for (const { source, target, legs: mapped, change, plan } of copies) {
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
      const deployment = (id: string, app: string | null) => change && change.from === app ? requiredId(change.deployments, id) : id;
      const ends = {
        source_instance_id: entry?.source?.id ?? deployment(b.source_instance_id, b.source_application_id),
        target_instance_id: entry?.target?.id ?? deployment(b.target_instance_id, b.target_application_id),
      };
      const place = (runner: string | null) => {
        if (runner && runner === b.source_instance_id && runner === b.target_instance_id && ends.source_instance_id !== ends.target_instance_id) throw copyChanged();
        return runner && (runner === b.source_instance_id ? ends.source_instance_id
          : runner === b.target_instance_id ? ends.target_instance_id : change?.deployments.get(runner) ?? runner);
      };
      const copy = repo.create({
        id: randomUUID(), tenant_id: tenant, interface_id: target, interface_leg_id: requiredId(mapped,b.interface_leg_id),
        interface_instance_id: requiredId(parents,b.interface_instance_id), environment: b.environment, status: status ?? b.status, ...ends,
      });
      for (const job of b.jobs) placed.push({ id: copy.id, source, target, job, runner_instance_id: place(job.runner_instance_id) });
      owners.push({ old: b.id, id: copy.id });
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
  await copyJobs(mg, tenant, placed, userId, sourceRef);
  const columns = (rows: (string | null)[][]) => rows[0].map((_, i) => rows.map(row => row[i]));
  if (exclusions.length) await mg.query(`INSERT INTO interface_instance_exclusions(tenant_id,interface_id,interface_instance_id,interface_leg_id)
    SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::uuid[])`, [tenant,...columns(exclusions)]);
  if (choices.length) await mg.query(`INSERT INTO interface_binding_sources(tenant_id,interface_id,interface_instance_id,
    output_binding_id,output_leg_id,upstream_leg_id,upstream_binding_id)
    SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::uuid[],$5::uuid[],$6::uuid[],$7::uuid[])`, [tenant,...columns(choices)]);
  const links = owners.length ? await mg.query<Array<{ id: string; interface_binding_id: string }>>(
    `INSERT INTO interface_connection_links(tenant_id,interface_binding_id,connection_id,notes)
    SELECT $1, x.id, l.connection_id, l.notes FROM unnest($2::uuid[],$3::uuid[]) x(original,id)
      JOIN interface_connection_links l ON l.tenant_id=$1 AND l.interface_binding_id=x.original RETURNING *`,
  [tenant, owners.map(o => o.old), owners.map(o => o.id)]) : [];
  const parents = new Map(bindings.map(b => [b.id, b.interface_id]));
  const event = { action: 'create', before: null, userId, sourceRef };
  await writeAuditLogs(mg, links.map(l => ({ ...event, table: 'interface_connection_links', recordId: l.id, after: l,
    parent: { table: 'interfaces' as const, id: requiredId(parents, l.interface_binding_id) } })));
}

/** The jobs of the copied flows, in order, and their links to the messages of the copy (a set name is unique within its interface). */
async function copyJobs(
  mg: EntityManager, tenant: string, placed: Array<{ id: string; source: string; target: string; job: InterfaceJob; runner_instance_id: string | null }>,
  userId: string, sourceRef: string,
) {
  if (!placed.length) return;
  const at = placed.map((row) => ({ ...row, job: { ...row.job, runner_instance_id: row.runner_instance_id } as PlannedJob, moved: row.runner_instance_id !== row.job.runner_instance_id }));
  const moved = at.filter((row) => row.moved);
  const twins = await findJobTwins(mg, tenant, moved.map((row) => row.job));
  const locked = await lockJobs(mg, tenant, [...placed.map((row) => row.job.id), ...twins.values()]);
  if (placed.some((row) => !locked.has(row.job.id) || jobPlace(locked.get(row.job.id)!) !== jobPlace(row.job))) throw copyChanged();
  const created = new Map<string, PlannedJob>();
  const jobOf = new Map(moved.map(({ job }) => {
    const key = cellOf(job);
    const twin = locked.get(twins.get(key) ?? '');
    if (twin && cellOf(twin) === key) return [`${job.id}|${job.runner_instance_id}`, twin.id] as const;
    if (!created.has(key)) created.set(key, { ...job, id: `new:job:${created.size}` });
    return [`${job.id}|${job.runner_instance_id}`, created.get(key)!.id] as const;
  }));
  const written = await insertJobs(mg, tenant, [...created.values()]);
  const idOf = (row: (typeof at)[number]) => {
    const id = row.moved ? jobOf.get(`${row.job.id}|${row.job.runner_instance_id}`)! : row.job.id;
    return written.get(id)?.id ?? id;
  };
  const flows = new Map<string, { id: string; interface_id: string; jobs: string[] }>();
  const links = new Map<string, { source: string; target: string; job: string; copy: string }>();
  for (const row of at) {
    const copy = idOf(row);
    const flow = flows.get(row.id) ?? flows.set(row.id, { id: row.id, interface_id: row.target, jobs: [] }).get(row.id)!;
    if (!flow.jobs.includes(copy)) flow.jobs.push(copy);
    links.set([row.source, row.target, row.job.id, copy].join(), { source: row.source, target: row.target, job: row.job.id, copy });
  }
  await writeFlowJobs(mg, tenant, [...flows.values()]);
  await mg.query(`INSERT INTO interface_job_messages(tenant_id, interface_id, job_id, mapping_set_id)
    SELECT DISTINCT $1::uuid, x.target, x.copy, copy.id
      FROM jsonb_to_recordset($2::jsonb) AS x(source uuid, target uuid, job uuid, copy uuid)
      JOIN interface_job_messages m ON m.tenant_id = $1 AND m.interface_id = x.source AND m.job_id = x.job
      JOIN interface_mapping_sets s ON s.tenant_id = $1 AND s.id = m.mapping_set_id
      JOIN interface_mapping_sets copy ON copy.tenant_id = $1 AND copy.interface_id = x.target AND copy.name = s.name
    ON CONFLICT DO NOTHING`, [tenant, JSON.stringify([...links.values()])]);
  const targets = (id: string) => new Set([...links.values()].filter((link) => link.copy === id).map((link) => link.target));
  await writeAuditLogs(mg, [...written.values()].flatMap((job) => jobEntries({ userId, sourceRef }, 'create', job.id, null, job, targets(job.id))));
}
