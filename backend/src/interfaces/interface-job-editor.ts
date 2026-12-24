import { createHash, randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { touchUpdatedAt } from '../common/updated-at-trigger';
import { invalid, interfaceNotFound, stable } from '../interface-bindings/interface-instance-commands.service';
import {
  assertJobPlaces, cellOf, findJobTwins, insertJobs, jobEntries, jobGone, jobRefs, jobsLost, jobTaken, jobTwice, lockJobs, messageEntry,
  normalizeJobFields, resolveJobCodes, watchJobs, writeFlowJobs, type JobFields,
} from '../interface-bindings/interface-job-writes';
import { nameJobs, requireNetworkAccess, treatmentAccess, treatmentChanged } from '../interface-bindings/interface-treatments';
import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { lockInterfaceWriteScope } from './interface-companies';
import type { JobEdit } from './interface-editor-command';
import { lockInterfaceInstances } from './interface-instance-write';
import { JOB_VALUES, jobPlace, readFlowJobs, type InterfaceJob } from './interface-jobs';
import { messageCatalog } from './interface-messages';
import type { InterfaceImpactAccess } from './interface-usage-impact';
import { readEffectiveLegs } from './interface-usage-read';

const WRITTEN = ['name', 'runner_instance_id', 'runner_asset_id', 'roles', ...JOB_VALUES] as const;
const same = (a: InterfaceJob, b: InterfaceJob) => WRITTEN.every((field) => stable(a[field] ?? null) === stable(b[field] ?? null));

/** The interfaces with a flow that has the job, in one order. */
const readUsers = async (mg: EntityManager, tenant: string, job: string): Promise<string[]> => (await mg.query<Array<{ id: string }>>(
  'SELECT DISTINCT interface_id AS id FROM interface_binding_jobs WHERE tenant_id = $1 AND job_id = $2 ORDER BY interface_id', [tenant, job])).map((row) => row.id);

/**
 * A change of one job, seen from an interface that uses it.
 * - `update` writes its settings, name and place for every interface that has it. A name another job has at that place is refused.
 * - `rename` gives the flows of this interface the job of another name or place: the one that already has them; else this job,
 *   changed in place when no other interface has it; else a job of its own, with the same settings and message links.
 * - `link` and `unlink` say which messages of this interface the job handles. Nothing is ever linked by itself.
 */
export async function editJob(mg: EntityManager, actor: InterfaceImpactAccess, settingsService: ItOpsSettingsService, command: JobEdit, fingerprint?: string,
  /** `duplicateBatch`: the caller compares the instances itself, once all its commands are written. */
  opts: { duplicateBatch?: boolean; audit?: AuditSourceOptions } = {}) {
  const { interface_id: id, job_id: jobId, change } = command;
  const { tenantId: tenant, userId } = actor;
  await treatmentAccess(mg, actor, true);
  const settings = await settingsService.getSettingsForWrite(tenant, mg);
  const fields: JobFields = 'fields' in change ? normalizeJobFields(change.fields, 'fields') : {};
  if ('fields' in change && !Object.keys(fields).length) throw invalid('fields');
  // Every interface the change reaches is locked first, then the job: the order of every other write.
  const users = await readUsers(mg, tenant, jobId);
  if (!users.includes(id)) throw jobGone();
  const reached = change.action === 'update' ? users : [id];
  if (!await lockInterfaceWriteScope(mg, tenant, reached, { deploymentIds: fields.runner_instance_id ? [fields.runner_instance_id] : [] })) throw interfaceNotFound();
  const parents = await lockInterfaceInstances(mg, tenant, reached, { occurrences: true, checkDuplicates: 'fields' in change && !opts.duplicateBatch });
  const network = await treatmentAccess(mg, actor, true);
  // Before the server is looked for: without the right, an unknown one is not told from a known one.
  requireNetworkAccess(network, !!fields.runner_asset_id);
  await assertJobPlaces(mg, tenant, [fields]);
  const [held] = [...(await lockJobs(mg, tenant, [jobId])).values()];
  if (!held) throw jobGone();
  if (stable(await readUsers(mg, tenant, jobId)) !== stable(users)) {
    throw new ConflictException({ code: 'retry', message: 'Another interface took or left this job meanwhile. Try again.' });
  }
  const placed = 'runner_instance_id' in fields || 'runner_asset_id' in fields;
  const next: InterfaceJob = { ...held, ...resolveJobCodes(fields, settings, held) };
  // One place at a time: a server given replaces the deployment, and the other way round (`normalizeJobFields`).
  requireNetworkAccess(network, placed && jobPlace(next) !== jobPlace(held) && !!(next.runner_asset_id || held.runner_asset_id));
  const others = users.filter((user) => user !== id);
  const base = { userId, ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() };
  const hash = (state: unknown) => createHash('sha256').update(stable({ tenant, userId, command, held, users, state })).digest('hex');
  const check = (expected: string) => { if (fingerprint !== expected) throw treatmentChanged(); };
  const finish = async (interfaces: readonly string[], entries: AuditEntry[]) => {
    if (!opts.duplicateBatch) await parents.checkDuplicates();
    for (const each of interfaces) await touchUpdatedAt(mg, 'interfaces', each);
    await writeAuditLogs(mg, entries);
  };

  if (change.action === 'link' || change.action === 'unlink') {
    const { items } = await messageCatalog(mg, tenant, id);
    const message = items.find((item) => item.id === change.message_id);
    if (!message) throw invalid('message_id');
    const preview = { effect: change.action, job_id: jobId, fingerprint: hash(message.id) };
    if (fingerprint === undefined) return preview;
    check(preview.fingerprint);
    const rows: unknown[] = change.action === 'link'
      ? await mg.query(`INSERT INTO interface_job_messages (tenant_id, interface_id, job_id, mapping_set_id) VALUES ($1, $2, $3, $4)
          ON CONFLICT DO NOTHING RETURNING job_id`, [tenant, id, jobId, message.id])
      : await mg.query(`WITH gone AS (DELETE FROM interface_job_messages WHERE tenant_id = $1 AND interface_id = $2 AND job_id = $3 AND mapping_set_id = $4
          RETURNING job_id) SELECT * FROM gone`, [tenant, id, jobId, message.id]);
    if (rows.length) {
      await finish([id], [messageEntry(base, change.action === 'link' ? 'create' : 'delete', held, { interface_id: id, mapping_set_id: message.id, name: message.name })]);
    }
    return preview;
  }

  const update = async () => {
    const [row]: InterfaceJob[] = await mg.query(
      `WITH changed AS (UPDATE interface_jobs SET ${WRITTEN.map((field, i) => `${field} = $${i + 3}`).join(', ')}, updated_at = clock_timestamp()
          WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`, [tenant, jobId, ...WRITTEN.map((field) => next[field] ?? null)],
    ).catch((error) => { throw error?.code === '23505' ? jobTaken(next.name) : error; });
    await finish(reached, jobEntries(base, 'update', jobId, held, row, reached));
  };
  const twin = cellOf(next) === cellOf(held) ? undefined : (await findJobTwins(mg, tenant, [next])).get(cellOf(next));
  // The name only changes case at a place other interfaces share: it is the same job, and its name is theirs too.
  const unchanged = same(held, next) || (change.action === 'rename' && others.length > 0 && !!jobPlace(next) && cellOf(next) === cellOf(held));
  if (change.action === 'update' || unchanged || (!twin && !others.length)) {
    if (change.action === 'update' && twin) throw jobTaken(next.name);
    const preview = { effect: unchanged ? 'none' as const : 'update' as const, job_id: jobId, fingerprint: hash(next) };
    if (fingerprint === undefined) return { ...preview, used_by: (await nameJobs(mg, tenant, [held], network))[0].used_by };
    check(preview.fingerprint);
    if (!unchanged) await update();
    return preview;
  }

  // The flows of this interface leave the job, for the one that has the name and place asked for or for one of their own.
  const lists = await readFlowJobs(mg, tenant, [id]);
  const flows = [...lists].filter(([, jobs]) => jobs.some((job) => job.id === jobId));
  if (twin) {
    const locked = await lockJobs(mg, tenant, [twin]);
    if (!locked.has(twin)) throw treatmentChanged();
    if (flows.some(([, jobs]) => jobs.some((job) => job.id === twin))) throw jobTwice(next.name);
  }
  const bindings = await mg.query<Array<{ id: string; interface_leg_id: string }>>(
    'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id', [tenant, flows.map(([key]) => key)]);
  const legs = new Map((await readEffectiveLegs(mg, tenant, [id], true)).map((leg) => [leg.id, leg]));
  // Its own copy keeps the settings and the message links: only a job left for another one can lose them.
  const lost = twin ? await jobsLost(mg, tenant, bindings.map((row) => ({ id: row.id, leg: legs.get(row.interface_leg_id), dropped: [held] })), new Set()) : [];
  const preview = {
    effect: twin ? 'recall' as const : 'own' as const, job_id: twin ?? null, ...(lost.length ? { lost_jobs: jobRefs(lost) } : {}),
    fingerprint: hash({ next, twin, flows: flows.map(([key, jobs]) => [key, jobs.map((job) => job.id)]), lost: lost.length }),
  };
  if (fingerprint === undefined) return preview;
  check(preview.fingerprint);
  const released = await watchJobs(mg, tenant, { bindingIds: flows.map(([key]) => key) });
  const entries: AuditEntry[] = [];
  let taken = twin;
  if (!taken) {
    const job = [...(await insertJobs(mg, tenant, [{ ...next, id: 'new:job:0' }])).values()][0];
    taken = job.id;
    entries.push(...jobEntries(base, 'create', job.id, null, job, [id]));
  }
  const after = new Map(flows.map(([key, jobs]) => [key, jobs.map((job) => (job.id === jobId ? { ...next, id: taken! } : job))]));
  const messages: Array<{ mapping_set_id: string; name: string }> = twin ? [] : await mg.query(
    `SELECT m.mapping_set_id, s.name FROM interface_job_messages m JOIN interface_mapping_sets s ON s.tenant_id = m.tenant_id AND s.id = m.mapping_set_id
      WHERE m.tenant_id = $1 AND m.interface_id = $2 AND m.job_id = $3 ORDER BY s.name, s.id`, [tenant, id, jobId]);
  if (messages.length) {
    await mg.query('INSERT INTO interface_job_messages (tenant_id, interface_id, job_id, mapping_set_id) SELECT $1, $2, $3, unnest($4::uuid[])',
      [tenant, id, taken, messages.map((row) => row.mapping_set_id)]);
    entries.push(...messages.map((row) => messageEntry(base, 'create', { id: taken!, name: next.name }, { ...row, interface_id: id })));
  }
  await writeFlowJobs(mg, tenant, [...after].map(([key, jobs]) => ({ id: key, interface_id: id, jobs: jobs.map((job) => job.id) })));
  const rows = await mg.query<Array<{ id: string }>>(`WITH changed AS (UPDATE interface_bindings SET updated_at = now()
      WHERE tenant_id = $1 AND id = ANY($2::uuid[]) RETURNING *) SELECT * FROM changed ORDER BY id`, [tenant, [...after.keys()]]);
  entries.push(...rows.map((row): AuditEntry => ({ ...base, table: 'interface_bindings', recordId: row.id, action: 'update',
    before: { ...bindings.find((binding) => binding.id === row.id), jobs: jobRefs(lists.get(row.id)) }, after: { ...row, jobs: jobRefs(after.get(row.id)) } })),
  ...await released(base));
  await finish([id], entries);
  return { ...preview, job_id: taken };
}
