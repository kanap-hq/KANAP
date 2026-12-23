import type { EntityManager } from 'typeorm';

/** The trigger, the pattern or the format nobody chose on a leg of its own: these columns refuse null there. */
export const LEG_VALUE_NOT_SET = '';

/** Two formats go together when they are the same, or when one of them is not set. */
export const formatsAgree = (a?: string | null, b?: string | null) => !a || !b || a === b;

export const treatmentFields = ['produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id'] as const;

// A private usage can still inherit defaults. A snapshot owns even an explicitly absent job.
export function treatmentOutput(owner: Record<string, unknown>, leg?: { job_name?: string | null; data_format?: string | null }) {
  const snapshot = owner.shared_config_id != null || owner.produced_format != null;
  return {
    effective_job_name: (owner.env_job_name as string | null) ?? (snapshot ? null : leg?.job_name ?? null),
    data_format: (owner.produced_format as string | null) ?? (snapshot ? null : leg?.data_format ?? null),
  };
}

/**
 * The interfaces of the current tenant with a job whose name matches the LIKE `pattern`, each job named as `treatmentOutput`
 * names it; a leg set up in no instance keeps its own name. Each table is read once: as one condition per interface, a planner
 * with stale statistics would read a whole table for each of them.
 */
export async function interfacesWithJob(mg: EntityManager, pattern: string): Promise<string[]> {
  const ids = async (sql: string, ...params: unknown[]) => (await mg.query<Array<{ id: string }>>(sql, params)).map((row) => row.id);
  const definitions = await ids('SELECT id FROM interface_shared_legs WHERE tenant_id = app_current_tenant() AND job_name ILIKE $1', pattern);
  const configs = await ids('SELECT id FROM interface_shared_configs WHERE tenant_id = app_current_tenant() AND env_job_name ILIKE $1', pattern);
  const legs = await mg.query<Array<{ id: string; interface_id: string }>>(`SELECT id, interface_id FROM interface_legs
    WHERE tenant_id = app_current_tenant() AND ((shared_leg_id IS NULL AND job_name ILIKE $1) OR shared_leg_id = ANY($2::uuid[]))`, [pattern, definitions]);
  const legIds = legs.map((leg) => leg.id);
  const owners = await ids(`SELECT DISTINCT interface_id AS id FROM interface_bindings WHERE tenant_id = app_current_tenant() AND (
      shared_config_id = ANY($2::uuid[]) OR (shared_config_id IS NULL AND (env_job_name ILIKE $1
        OR (env_job_name IS NULL AND produced_format IS NULL AND interface_leg_id = ANY($3::uuid[])))))`, pattern, configs, legIds);
  if (!legs.length) return owners;
  const used = new Set(await ids(`SELECT DISTINCT interface_leg_id AS id FROM interface_bindings
    WHERE tenant_id = app_current_tenant() AND interface_leg_id = ANY($1::uuid[])`, legIds));
  return [...new Set([...owners, ...legs.filter((leg) => !used.has(leg.id)).map((leg) => leg.interface_id)])];
}

/** A server names an asset: without the right to read the infrastructure, only its presence is said. */
export function withholdServer<T extends { job_runner_asset_id?: string | null }>(row: T, network: boolean): T & { job_runner_withheld?: true } {
  if (network || !row.job_runner_asset_id) return row;
  const { job_runner_asset_id: _server, ...rest } = row;
  return { ...rest, job_runner_withheld: true } as T & { job_runner_withheld?: true };
}

type Ends = { source_instance_id: string; target_instance_id: string };

/** A legacy edit cannot decide whether to move the job with the replaced endpoint. */
export function runnerWouldLoseEndpoint(before: Ends & { job_runner_instance_id?: unknown }, after: Ends) {
  const runner = before.job_runner_instance_id;
  return !!runner && (runner === before.source_instance_id || runner === before.target_instance_id)
    && runner !== after.source_instance_id && runner !== after.target_instance_id;
}

export const runnerBlocker = {
  code: 'INTERFACE_JOB_RUNNER_MOVED',
  message: 'Check where the job runs before replacing this deployment.',
  params: {},
};
