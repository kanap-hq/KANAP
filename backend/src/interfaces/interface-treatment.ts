export const treatmentFields = ['produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_asset_id'] as const;

// A private usage can still inherit defaults. A snapshot owns even an explicitly absent job.
export function treatmentOutput(owner: Record<string, unknown>, leg?: { job_name?: string | null; data_format?: string | null }) {
  const snapshot = owner.shared_config_id != null || owner.produced_format != null;
  return {
    effective_job_name: (owner.env_job_name as string | null) ?? (snapshot ? null : leg?.job_name ?? null),
    data_format: (owner.produced_format as string | null) ?? (snapshot ? null : leg?.data_format ?? null),
  };
}

const legJob = (leg: string) => `CASE WHEN ${leg}.shared_leg_id IS NULL THEN ${leg}.job_name ELSE (
  SELECT js.job_name FROM interface_shared_legs js WHERE js.tenant_id = ${leg}.tenant_id AND js.id = ${leg}.shared_leg_id) END`;

/**
 * SQL condition: the interface `i` has a job whose name matches `pattern`, each named as `treatmentOutput` names it; a leg
 * set up in no instance keeps its own name. Each table is read by its key, without a join: with stale statistics, a planner
 * would read the half-interfaces of the workspace for each leg.
 */
export const jobNameMatches = (pattern: string) => `(EXISTS (SELECT 1 FROM interface_bindings jb
  WHERE jb.tenant_id = i.tenant_id AND jb.interface_id = i.id AND CASE
    WHEN jb.shared_config_id IS NOT NULL THEN (
      SELECT jc.env_job_name FROM interface_shared_configs jc WHERE jc.tenant_id = jb.tenant_id AND jc.id = jb.shared_config_id)
    WHEN jb.env_job_name IS NOT NULL OR jb.produced_format IS NOT NULL THEN jb.env_job_name
    ELSE (SELECT ${legJob('jl')} FROM interface_legs jl WHERE jl.tenant_id = jb.tenant_id AND jl.id = jb.interface_leg_id) END ILIKE ${pattern})
  OR EXISTS (SELECT 1 FROM interface_legs jl WHERE jl.tenant_id = i.tenant_id AND jl.interface_id = i.id AND ${legJob('jl')} ILIKE ${pattern}
    AND NOT EXISTS (SELECT 1 FROM interface_bindings jb WHERE jb.tenant_id = jl.tenant_id AND jb.interface_leg_id = jl.id)))`;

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
