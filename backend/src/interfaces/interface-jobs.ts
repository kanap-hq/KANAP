import type { EntityManager } from 'typeorm';

export const JOB_ROLES = ['extract', 'transform', 'load'] as const;
export type JobRole = (typeof JOB_ROLES)[number];
/** What a job carries besides its name, its place and its roles. Addresses hold one per line. */
export const JOB_VALUES = ['trigger_type', 'trigger_details', 'integration_pattern', 'data_format', 'authentication_mode', 'monitoring_url',
  'source_addresses', 'target_addresses', 'notes'] as const;
export type JobValue = (typeof JOB_VALUES)[number];
/** The values a flow without a job reads on its leg, and lends to its first job. */
export const LEG_JOB_VALUES = ['trigger_type', 'integration_pattern', 'data_format'] as const;

/**
 * A job of the interface flows: a name and a place where it runs (a deployment, a server, or none), with its
 * technical values. It belongs to any number of flows; the status, the deployments and the network links stay on each flow.
 */
export type InterfaceJob = Record<JobValue, string | null> & {
  id: string;
  name: string;
  roles: JobRole[];
  runner_instance_id: string | null;
  /** Left out, with `runner_withheld`, for a person who does not read the infrastructure (`withholdServer`). */
  runner_asset_id?: string | null;
  runner_withheld?: true;
  updated_at: Date;
};

/** Where a job runs, as one key; empty when nobody said. */
export const jobPlace = (job: { runner_instance_id?: string | null; runner_asset_id?: string | null }): string =>
  (job.runner_instance_id ? `deployment:${job.runner_instance_id}` : job.runner_asset_id ? `server:${job.runner_asset_id}` : '');

export const JOB_COLUMNS = ['id', 'name', 'roles', 'runner_instance_id', 'runner_asset_id', ...JOB_VALUES, 'updated_at'] as const;

/** One query per table, by ids: joined, a planner with stale statistics scans a whole table for each flow. */
export async function readJobs(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<Map<string, InterfaceJob>> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  const rows: InterfaceJob[] = await mg.query(
    `SELECT ${JOB_COLUMNS.map((column) => `j.${column}`).join(', ')} FROM interface_jobs j WHERE j.tenant_id = $1 AND j.id = ANY($2::uuid[])`, [tenantId, wanted]);
  return new Map(rows.map((row) => [row.id, row]));
}

/** The jobs of each flow of these interfaces, or of these flows, in their order. A flow without any is absent. */
export async function readFlowJobs(
  mg: EntityManager, tenantId: string, ids: readonly string[], scope: 'interface_id' | 'binding_id' = 'interface_id',
): Promise<Map<string, InterfaceJob[]>> {
  const result = new Map<string, InterfaceJob[]>();
  if (!ids.length) return result;
  const links: Array<{ binding_id: string; job_id: string }> = await mg.query(
    `SELECT c.binding_id, c.job_id FROM interface_binding_jobs c WHERE c.tenant_id = $1 AND c.${scope} = ANY($2::uuid[])
      ORDER BY c.binding_id, c.position, c.job_id`, [tenantId, [...ids]]);
  const jobs = await readJobs(mg, tenantId, links.map((link) => link.job_id));
  for (const { binding_id, job_id } of links) {
    const job = jobs.get(job_id);
    if (!job) continue;
    const list = result.get(binding_id);
    if (list) list.push(job);
    else result.set(binding_id, [job]);
  }
  return result;
}

type LegValues = { trigger_type?: string | null; integration_pattern?: string | null; data_format?: string | null };

/** The distinct values of a flow's jobs for one field, in order; those of its leg while it has no job. */
export function flowValues(field: (typeof LEG_JOB_VALUES)[number], jobs: readonly InterfaceJob[], leg?: LegValues | null): string[] {
  const values = jobs.length ? jobs.map((job) => job[field]) : [leg?.[field] ?? null];
  return [...new Set(values.filter((value): value is string => !!value))];
}

/** The lines of an address field: one address each. */
export const addressLines = (value: string | null | undefined): string[] =>
  [...new Set((value ?? '').split('\n').map((line) => line.trim()).filter(Boolean))];

/** Every address of a flow's jobs, each once, one per line: what a reader of the flow shows. */
export const flowAddresses = (jobs: readonly InterfaceJob[], side: 'source_addresses' | 'target_addresses'): string | null =>
  addressLines(jobs.map((job) => job[side] ?? '').join('\n')).join('\n') || null;

/** A server names an asset: without the right to read the infrastructure, only its presence is said. */
export function withholdServer<T extends { runner_asset_id?: string | null }>(job: T, network: boolean): T & { runner_withheld?: true } {
  if (network || !job.runner_asset_id) return job;
  const { runner_asset_id: _server, ...rest } = job;
  return { ...rest, runner_withheld: true } as T & { runner_withheld?: true };
}

/**
 * The interfaces of the current tenant with a job whose name matches the LIKE `pattern`. A leg set up in no
 * instance keeps the name it holds. Each table is read once: as one condition per interface, a planner with
 * stale statistics would read a whole table for each of them.
 */
export async function interfacesWithJob(mg: EntityManager, pattern: string): Promise<string[]> {
  const ids = async (sql: string, ...params: unknown[]) => (await mg.query<Array<{ id: string }>>(sql, params)).map((row) => row.id);
  const jobs = await ids('SELECT id FROM interface_jobs WHERE tenant_id = app_current_tenant() AND name ILIKE $1', pattern);
  const owners = jobs.length ? await ids(`SELECT DISTINCT interface_id AS id FROM interface_binding_jobs
    WHERE tenant_id = app_current_tenant() AND job_id = ANY($1::uuid[])`, jobs) : [];
  const legs = await mg.query<Array<{ id: string; interface_id: string }>>(`SELECT id, interface_id FROM interface_legs
    WHERE tenant_id = app_current_tenant() AND job_name ILIKE $1`, [pattern]);
  if (!legs.length) return owners;
  const used = new Set(await ids(`SELECT DISTINCT interface_leg_id AS id FROM interface_bindings
    WHERE tenant_id = app_current_tenant() AND interface_leg_id = ANY($1::uuid[])`, legs.map((leg) => leg.id)));
  return [...new Set([...owners, ...legs.filter((leg) => !used.has(leg.id)).map((leg) => leg.interface_id)])];
}
