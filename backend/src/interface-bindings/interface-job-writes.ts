import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditEntry } from '../audit/audit.service';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import type { ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest } from '../interfaces/interface-companies';
import {
  addressLines, jobPlace, JOB_COLUMNS, JOB_ROLES, JOB_VALUES, LEG_JOB_VALUES, readJobs, type InterfaceJob, type JobRole, type JobValue,
} from '../interfaces/interface-jobs';

/** A job as a command names it: an existing one by its id, or a name and a place, with the values of a new one. */
export type JobFields = { name?: string; runner_instance_id?: string | null; runner_asset_id?: string | null; roles?: JobRole[] }
  & Partial<Record<JobValue, string | null>>;
/** `from`: a new job that starts as a copy of that one, message links of the interface included, under another name or place. */
export type JobInput = JobFields & { id?: string; from?: string; key?: string };
/** `new:job:<index>` until it is written. */
export type PlannedJob = Omit<InterfaceJob, 'updated_at'> & { updated_at?: Date; from?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The values of a job that are codes of the workspace's lists, with the list and what to call them. */
export const JOB_CODES = {
  trigger_type: ['interfaceTriggerTypes', 'trigger type'],
  integration_pattern: ['interfacePatterns', 'integration pattern'],
  data_format: ['interfaceFormats', 'data format'],
  authentication_mode: ['interfaceAuthModes', 'authentication mode'],
} as const;

const invalid = (field: string) => interfaceBadRequest('INTERFACE_COMMAND_INVALID', 'This change is not valid.', { field });
export const jobTaken = (name: string) => new ConflictException({
  code: 'INTERFACE_JOB_TAKEN', message: `Another job is already named "${name}" at this place. Choose it, or change its settings in its own window.`, params: { job: name } });
export const jobTwice = (name: string) => new BadRequestException({
  code: 'INTERFACE_JOB_TWICE', message: `The job "${name}" is already in this list.`, params: { job: name } });
export const jobGone = () => new ConflictException({ code: 'INTERFACE_JOB_NOT_FOUND', message: 'This job no longer exists. Reload the page.' });

const text = (value: unknown, at: string): string | null => {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid(at);
  return value.trim() || null;
};

/** The fields of a job, checked one by one: an unknown field or a malformed value is refused. */
export function normalizeJobFields(raw: unknown, at: string): JobFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid(at);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = `${at}.${key}`;
    if (value === undefined) continue;
    if (key === 'name') {
      out.name = text(value, field);
      if (!out.name) throw invalid(field);
    } else if (key === 'runner_instance_id' || key === 'runner_asset_id') {
      if (value !== null && (typeof value !== 'string' || !UUID.test(value))) throw invalid(field);
      out[key] = value === null ? null : (value as string).toLowerCase();
    } else if (key === 'roles') {
      if (!Array.isArray(value) || value.some((role) => !JOB_ROLES.includes(role))) throw invalid(field);
      out.roles = JOB_ROLES.filter((role) => value.includes(role));
    } else if (key === 'source_addresses' || key === 'target_addresses') {
      out[key] = addressLines(text(value, field)).join('\n') || null;
    } else if (JOB_VALUES.includes(key as JobValue)) out[key] = text(value, field);
    else throw invalid(field);
  }
  // One place: naming one leaves the other, naming both is a mistake.
  if (out.runner_instance_id && out.runner_asset_id) throw invalid(`${at}.runner_asset_id`);
  if (out.runner_instance_id) out.runner_asset_id = null;
  if (out.runner_asset_id) out.runner_instance_id = null;
  return out as JobFields;
}

/** The whole list of jobs of a flow, in order: `{ id }` for an existing one, `{ from }` for a copy with what differs, else a name with its place and values.
 * `key`: the same new job, given to several flows by one command. */
export function normalizeJobList(raw: unknown, at: string): JobInput[] {
  if (!Array.isArray(raw)) throw invalid(at);
  return raw.map((item, i) => {
    const key = `${at}.${i}`;
    if (item && typeof item === 'object' && Object.hasOwn(item, 'id')) {
      const { id, ...rest } = item as { id: unknown };
      if (typeof id !== 'string' || !UUID.test(id) || Object.keys(rest).length) throw invalid(`${key}.id`);
      return { id: id.toLowerCase() };
    }
    if (item && typeof item === 'object' && Object.hasOwn(item, 'from')) {
      const { from, ...rest } = item as { from: unknown };
      if (typeof from !== 'string' || !UUID.test(from)) throw invalid(`${key}.from`);
      return { ...normalizeJobFields(rest, key), from: from.toLowerCase() };
    }
    const { key: mark, ...rest } = (item && typeof item === 'object' ? item : {}) as { key?: unknown };
    if (mark !== undefined && (typeof mark !== 'string' || !mark || mark.length > 64)) throw invalid(`${key}.key`);
    const job = normalizeJobFields(rest, key);
    if (!job.name) throw invalid(`${key}.name`);
    return mark === undefined ? job : { ...job, key: mark };
  });
}

/** Rule P7: a code of the workspace's lists, or the one the job already holds. */
export function resolveJobCodes(input: JobFields, settings: ItOpsSettings, held?: InterfaceJob): JobFields {
  const out = { ...input };
  for (const [field, [list, what]] of Object.entries(JOB_CODES) as Array<[keyof typeof JOB_CODES, typeof JOB_CODES[keyof typeof JOB_CODES]]>) {
    if (out[field]) out[field] = resolveOfferedCatalogCode(out[field], settings[list] || [], { what, list, held: held?.[field] });
  }
  return out;
}

/** The deployments and servers a command names as places exist in the workspace. */
export async function assertJobPlaces(mg: EntityManager, tenantId: string, jobs: readonly JobFields[]) {
  for (const [field, table] of [['runner_instance_id', 'app_instances'], ['runner_asset_id', 'assets']] as const) {
    const ids = [...new Set(jobs.map((job) => job[field]).filter((id): id is string => !!id))];
    if (!ids.length) continue;
    const found: unknown[] = await mg.query(`SELECT id FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids]);
    if (found.length !== ids.length) throw invalid(field);
  }
}

/** Locked in one order, for the time of the command: nobody deletes, renames or edits them meanwhile. */
export async function lockJobs(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<Map<string, InterfaceJob>> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  await mg.query('SELECT id FROM interface_jobs WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE', [tenantId, wanted]);
  // Read again: the lock may have waited for another writer.
  return readJobs(mg, tenantId, wanted);
}

const nameKey = (name: string) => name.trim().toLowerCase();
/** What makes two jobs one: their place, and their name whatever its case. */
export const cellOf = (job: { name?: string; runner_instance_id?: string | null; runner_asset_id?: string | null }) => `${jobPlace(job)}|${nameKey(job.name!)}`;

/** The jobs that already have one of these names at its place, by place and name. A name without a place finds none. */
export async function findJobTwins(mg: EntityManager, tenantId: string, jobs: ReadonlyArray<Parameters<typeof cellOf>[0]>): Promise<Map<string, string>> {
  const placed = jobs.filter((job) => job.name && jobPlace(job));
  if (!placed.length) return new Map();
  const rows: Array<{ id: string; name: string; runner_instance_id: string | null; runner_asset_id: string | null }> = await mg.query(
    `SELECT id, name, runner_instance_id, runner_asset_id FROM interface_jobs
      WHERE tenant_id = $1 AND (runner_instance_id = ANY($2::uuid[]) OR runner_asset_id = ANY($3::uuid[])) AND lower(name) = ANY(SELECT lower(x) FROM unnest($4::text[]) x)`,
    [tenantId, placed.flatMap((job) => job.runner_instance_id ?? []), placed.flatMap((job) => job.runner_asset_id ?? []), placed.map((job) => job.name)]);
  return new Map(rows.map((row) => [cellOf(row), row.id]));
}

/** Whether what a command says of a job agrees with what the job holds. What it leaves out says nothing. */
const agrees = (input: JobFields, job: PlannedJob) => JOB_VALUES.every((field) => input[field] === undefined || (input[field] ?? null) === (job[field] ?? null))
  && (input.roles === undefined || input.roles.join() === job.roles.join());

export type FlowJobList = {
  /** The flow: its id, or the key of a proposed one. */
  key: string;
  leg?: { leg_type: string } & Partial<Record<(typeof LEG_JOB_VALUES)[number], string | null>>;
  held: InterfaceJob[];
  wanted: JobInput[];
};

/**
 * The jobs each flow will have. A name and a place already taken are that job; a name without a place is a new job, unless
 * the flow already has it. The same new name at the same place is one job for the whole command; without a place, only what
 * the command says is the same (`key`, or the same model) is. A job created on a source
 * extracts, on a destination it loads; the first job of a flow takes the trigger, the pattern and the format of its leg.
 * `released`: the jobs of the flows the command removes, locked with the others in one order.
 */
export async function planFlowJobs(mg: EntityManager, tenantId: string, settings: ItOpsSettings, flows: readonly FlowJobList[],
  released: readonly string[] = []) {
  const inputs = flows.flatMap((flow) => flow.wanted);
  await assertJobPlaces(mg, tenantId, inputs);
  const models = await readJobs(mg, tenantId, inputs.flatMap((input) => input.from ?? []));
  /** The name and the place asked for: those of the job it copies, unless said otherwise. */
  const cell = (input: JobInput, from = models) => {
    if (!input.from) return input;
    const model = from.get(input.from);
    if (!model) throw jobGone();
    return { name: model.name, runner_instance_id: model.runner_instance_id, runner_asset_id: model.runner_asset_id, ...input };
  };
  const twins = await findJobTwins(mg, tenantId, inputs.filter((input) => !input.id).map((input) => cell(input)));
  const locked = await lockJobs(mg, tenantId, [...inputs.flatMap((input) => input.id ?? input.from ?? []), ...twins.values(), ...flows.flatMap((flow) => flow.held.map((job) => job.id)), ...released]);
  const created = new Map<string, PlannedJob>();
  const lists = new Map<string, PlannedJob[]>();
  for (const flow of flows) {
    const list: PlannedJob[] = [];
    flow.wanted.forEach((asked, i) => {
      const input = cell(asked, locked);
      let job: PlannedJob | undefined;
      if (input.id) {
        job = locked.get(input.id);
        if (!job) throw jobGone();
      } else {
        const key = cellOf(input);
        const found = locked.get(twins.get(key) ?? '');
        // Another person may have renamed it while this command waited for its lock.
        job = found && cellOf(found) === key ? found
          : jobPlace(input) ? undefined : flow.held.find((held) => !jobPlace(held) && nameKey(held.name) === nameKey(input.name!));
        const said = resolveJobCodes(input, settings, job as InterfaceJob | undefined ?? locked.get(input.from ?? ''));
        const own = jobPlace(input) ? key : input.key ? `key:${input.key}` : input.from ? `from:${input.from}|${key}` : `flow:${flow.key}|${key}`;
        job ??= created.get(own);
        if (job) {
          if (!agrees(said, job)) throw jobTaken(job.name);
        } else {
          const first = !flow.held.length && i === 0;
          const model = locked.get(input.from ?? '');
          job = model ? { ...model, ...said, id: `new:job:${created.size}`, from: model.id } as PlannedJob : {
            id: `new:job:${created.size}`, name: input.name!, runner_instance_id: input.runner_instance_id ?? null, runner_asset_id: input.runner_asset_id ?? null,
            roles: said.roles ?? (flow.leg?.leg_type === 'extract' || flow.leg?.leg_type === 'load' ? [flow.leg.leg_type] : []),
            ...Object.fromEntries(JOB_VALUES.map((field) => [field, said[field] !== undefined ? said[field]
              : (first && LEG_JOB_VALUES.includes(field as typeof LEG_JOB_VALUES[number]) && flow.leg?.[field as typeof LEG_JOB_VALUES[number]]) || null])) as Record<JobValue, string | null>,
          };
          created.set(own, job);
        }
      }
      if (list.some((other) => other.id === job!.id)) throw jobTwice(job.name);
      list.push(job);
    });
    lists.set(flow.key, list);
  }
  return { lists, created: [...created.values()] };
}

/** `[{ id, name }]`: what the history of a flow says of its jobs. */
export const jobRefs = (jobs: readonly PlannedJob[] | undefined) => (jobs ?? []).map(({ id, name }) => ({ id, name }));

type AuditBase = Omit<AuditEntry, 'table' | 'recordId' | 'action' | 'before' | 'after' | 'parent'>;
const ofInterface = (id: string) => ({ table: 'interfaces' as const, id });

/** Writes new jobs. A name taken at its place since the preview refuses the write: the preview said another effect. */
export async function insertJobs(mg: EntityManager, tenantId: string, jobs: readonly PlannedJob[]): Promise<Map<string, InterfaceJob>> {
  if (!jobs.length) return new Map();
  const ids = new Map(jobs.map((job) => [job.id, randomUUID()]));
  const columns = JOB_COLUMNS.filter((column) => column !== 'updated_at');
  const type = (column: string) => (column === 'roles' ? 'jsonb' : column === 'id' || column.endsWith('_id') ? 'uuid' : 'text');
  const rows: InterfaceJob[] = await mg.query(
    `INSERT INTO interface_jobs (tenant_id, ${columns.join(', ')})
     SELECT $1, ${columns.map((column) => (column === 'roles' ? 'ARRAY(SELECT jsonb_array_elements_text(x.roles))' : `x.${column}`)).join(', ')}
       FROM jsonb_to_recordset($2::jsonb) AS x(${columns.map((column) => `${column} ${type(column)}`).join(', ')})
     ON CONFLICT DO NOTHING RETURNING ${JOB_COLUMNS.join(', ')}`,
    [tenantId, JSON.stringify(jobs.map((job) => ({ ...job, id: ids.get(job.id) })))]);
  if (rows.length !== jobs.length) {
    throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'A job took this name and place meanwhile. Check the change again.' });
  }
  const written = new Map(rows.map((row) => [row.id, row]));
  return new Map([...ids].map(([key, id]) => [key, written.get(id)!]));
}

/** Replaces the list of each flow by `jobs`, in order. The new links first: a job that only changes flow is never without one. */
export async function writeFlowJobs(mg: EntityManager, tenantId: string, flows: ReadonlyArray<{ id: string; interface_id: string; jobs: readonly string[] }>) {
  if (!flows.length) return;
  const rows = flows.flatMap((flow) => flow.jobs.map((job_id, position) => ({ binding_id: flow.id, interface_id: flow.interface_id, job_id, position })));
  if (rows.length) {
    await mg.query(
      `INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position)
       SELECT $1, x.interface_id, x.binding_id, x.job_id, x.position
         FROM jsonb_to_recordset($2::jsonb) AS x(interface_id uuid, binding_id uuid, job_id uuid, position int)
       ON CONFLICT (tenant_id, binding_id, job_id) DO UPDATE SET position = excluded.position`, [tenantId, JSON.stringify(rows)]);
  }
  await mg.query(
    `DELETE FROM interface_binding_jobs c WHERE c.tenant_id = $1 AND c.binding_id = ANY($2::uuid[])
        AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($3::jsonb) AS x(binding_id uuid, job_id uuid) WHERE x.binding_id = c.binding_id AND x.job_id = c.job_id)`,
    [tenantId, flows.map((flow) => flow.id), JSON.stringify(rows)]);
}

/** The history of a job in each interface that uses it. */
export const jobEntries = (base: AuditBase, action: string, id: string, before: unknown, after: unknown, interfaceIds: Iterable<string>): AuditEntry[] =>
  [...interfaceIds].map((interfaceId) => ({ ...base, table: 'interface_jobs', recordId: id, action, before, after, parent: ofInterface(interfaceId) }));

type JobMessage = { interface_id: string; job_id: string; mapping_set_id: string; name: string };
export const readJobMessages = (mg: EntityManager, tenantId: string, interfaceIds: readonly string[]): Promise<JobMessage[]> => mg.query(
  `SELECT m.interface_id, m.job_id, m.mapping_set_id, s.name FROM interface_job_messages m
     JOIN interface_mapping_sets s ON s.tenant_id = m.tenant_id AND s.id = m.mapping_set_id
    WHERE m.tenant_id = $1 AND m.interface_id = ANY($2::uuid[]) ORDER BY m.job_id, lower(s.name), s.id`, [tenantId, [...interfaceIds]]);
/** The history of a message linked to a job, or no longer, in its interface. */
export const messageEntry = (base: AuditBase, action: 'create' | 'delete', job: { id: string; name: string }, link: Pick<JobMessage, 'interface_id' | 'mapping_set_id' | 'name'>): AuditEntry => {
  const row = { interface_id: link.interface_id, job_id: job.id, job_name: job.name, mapping_set_id: link.mapping_set_id, message_name: link.name };
  return { ...base, table: 'interface_job_messages', recordId: link.mapping_set_id, action, parent: ofInterface(link.interface_id),
    before: action === 'delete' ? row : null, after: action === 'create' ? row : null };
};

/** Links the copy of a job to the messages of the interface that the first one handles there; answers their history. */
export async function copyJobMessages(mg: EntityManager, tenantId: string, base: AuditBase, interfaceId: string, from: string, job: { id: string; name: string }): Promise<AuditEntry[]> {
  const rows: Array<{ mapping_set_id: string; name: string }> = await mg.query(
    `WITH copied AS (INSERT INTO interface_job_messages (tenant_id, interface_id, job_id, mapping_set_id)
       SELECT tenant_id, interface_id, $4, mapping_set_id FROM interface_job_messages WHERE tenant_id = $1 AND interface_id = $2 AND job_id = $3 RETURNING mapping_set_id)
     SELECT c.mapping_set_id, s.name FROM copied c JOIN interface_mapping_sets s ON s.tenant_id = $1 AND s.id = c.mapping_set_id ORDER BY s.name, s.id`,
    [tenantId, interfaceId, from, job.id]);
  return rows.map((row) => messageEntry(base, 'create', job, { ...row, interface_id: interfaceId }));
}

/**
 * What goes with the flows a write removes, or takes jobs from: the jobs no flow has any more, and the message links of an
 * interface that no longer uses the job. The database deletes them; called after the write, the answer is their history.
 */
export async function watchJobs(mg: EntityManager, tenantId: string, scope: { interfaceIds: readonly string[] } | { bindingIds: readonly string[] }) {
  const [column, ids] = 'interfaceIds' in scope ? ['interface_id', scope.interfaceIds] : ['binding_id', scope.bindingIds];
  const used: Array<{ interface_id: string; job_id: string }> = ids.length ? await mg.query(
    `SELECT DISTINCT interface_id, job_id FROM interface_binding_jobs WHERE tenant_id = $1 AND ${column} = ANY($2::uuid[]) ORDER BY job_id, interface_id`, [tenantId, [...ids]]) : [];
  if (!used.length) return async (): Promise<AuditEntry[]> => [];
  const jobIds = [...new Set(used.map((row) => row.job_id))];
  const interfaceIds = [...new Set(used.map((row) => row.interface_id))];
  const jobs = await lockJobs(mg, tenantId, jobIds);
  const messages = (await readJobMessages(mg, tenantId, interfaceIds)).filter((link) => jobs.has(link.job_id));
  return async (base: AuditBase): Promise<AuditEntry[]> => {
    const left = await readJobs(mg, tenantId, jobIds);
    const kept = new Set((messages.length ? await readJobMessages(mg, tenantId, interfaceIds) : []).map((link) => `${link.job_id}|${link.mapping_set_id}`));
    return [
      ...messages.filter((link) => !kept.has(`${link.job_id}|${link.mapping_set_id}`)).map((link) => messageEntry(base, 'delete', jobs.get(link.job_id)!, link)),
      ...[...jobs.values()].filter((job) => !left.has(job.id)).flatMap((job) =>
        jobEntries(base, 'delete', job.id, job, null, used.filter((row) => row.job_id === job.id).map((row) => row.interface_id))),
    ];
  };
}

/** A job a write takes something from for good. `stays`: another interface has it, only its message links in this one go. */
export type LostJob = { id: string; name: string; stays?: true };
type Dropped = ReadonlyArray<{ id: string; dropped: ReadonlyArray<{ id: string; runner_asset_id?: string | null }> }>;
/** Where these jobs still are once the flows have dropped them. */
async function usesLeft(mg: EntityManager, tenantId: string, flows: Dropped, ids: readonly string[]) {
  const gone = new Map(flows.map((flow) => [flow.id, new Set(flow.dropped.map((job) => job.id))]));
  const uses: Array<{ binding_id: string; job_id: string; interface_id: string }> = await mg.query(
    'SELECT binding_id, job_id, interface_id FROM interface_binding_jobs WHERE tenant_id = $1 AND job_id = ANY($2::uuid[])', [tenantId, [...ids]]);
  return uses.filter((use) => !gone.get(use.binding_id)?.has(use.job_id));
}

/** Whether a job that runs on a server goes for good with these flows: that needs the right to read the infrastructure. Leaving it to others does not, as recalling it. */
export async function serverJobsGone(mg: EntityManager, tenantId: string, flows: Dropped, kept: ReadonlySet<string> = new Set()): Promise<boolean> {
  const ids = [...new Set(flows.flatMap((flow) => flow.dropped).filter((job) => job.runner_asset_id && !kept.has(job.id)).map((job) => job.id))];
  if (!ids.length) return false;
  const used = new Set((await usesLeft(mg, tenantId, flows, ids)).map((use) => use.job_id));
  return ids.some((id) => !used.has(id));
}

/** Deletes the links of a message to the jobs of its interface; answers their history. */
export async function dropMessageJobs(mg: EntityManager, tenantId: string, base: AuditBase, message: { id: string; interface_id: string; name: string }): Promise<AuditEntry[]> {
  const jobs: Array<{ id: string; name: string }> = await mg.query(
    `WITH gone AS (DELETE FROM interface_job_messages WHERE tenant_id = $1 AND interface_id = $2 AND mapping_set_id = $3 RETURNING job_id)
     SELECT j.id, j.name FROM gone JOIN interface_jobs j ON j.tenant_id = $1 AND j.id = gone.job_id ORDER BY lower(j.name), j.id`, [tenantId, message.interface_id, message.id]);
  return jobs.map((job) => messageEntry(base, 'delete', job, { interface_id: message.interface_id, mapping_set_id: message.id, name: message.name }));
}

/**
 * Among the jobs these flows lose, those whose removal deletes something nobody could guess: the job itself, no other flow
 * having it, with a value or a role other than what a leg lends its first job; or the messages an interface linked to it, once none of
 * its flows has the job. Removing them asks for a confirmation.
 */
export async function jobsLost(
  mg: EntityManager, tenantId: string, flows: ReadonlyArray<{ id: string; leg?: FlowJobList['leg']; dropped: readonly InterfaceJob[] }>,
  /** The jobs that the flows written by the same command have at the end. */
  kept: ReadonlySet<string>,
): Promise<LostJob[]> {
  const dropped = new Map(flows.flatMap((flow) => flow.dropped.filter((job) => !kept.has(job.id)).map((job) => [job.id, { job, leg: flow.leg }] as const)));
  if (!dropped.size) return [];
  const left = await usesLeft(mg, tenantId, flows, [...dropped.keys()]);
  const used = new Set(left.map((use) => use.job_id));
  const usedBy = new Set(left.map((use) => `${use.job_id}|${use.interface_id}`));
  const messages: Array<{ job_id: string; interface_id: string }> = await mg.query(
    'SELECT DISTINCT job_id, interface_id FROM interface_job_messages WHERE tenant_id = $1 AND job_id = ANY($2::uuid[])', [tenantId, [...dropped.keys()]]);
  const unlinked = new Set(messages.filter((link) => !usedBy.has(`${link.job_id}|${link.interface_id}`)).map((link) => link.job_id));
  return [...dropped.values()].filter(({ job, leg }) => unlinked.has(job.id) || (!used.has(job.id) && (job.roles.some((role) => role !== leg?.leg_type)
    || JOB_VALUES.some((field) => job[field] && job[field] !== leg?.[field as typeof LEG_JOB_VALUES[number]]))))
    .map(({ job: { id, name } }) => ({ id, name, ...(used.has(id) ? { stays: true as const } : {}) }));
}

/** Whether any of these jobs runs on a server. */
export const onServer = (jobs: Iterable<JobFields | PlannedJob>) => [...jobs].some((job) => !!job.runner_asset_id);
