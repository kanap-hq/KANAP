export const treatmentFields = ['produced_format', 'result_name', 'job_runner_instance_id', 'job_runner_label'] as const;

// A private usage can still inherit defaults. A snapshot owns even an explicitly absent job.
export function treatmentOutput(owner: Record<string, unknown>, leg?: { job_name?: string | null; data_format?: string | null }) {
  const snapshot = owner.shared_config_id != null || owner.produced_format != null;
  return {
    effective_job_name: (owner.env_job_name as string | null) ?? (snapshot ? null : leg?.job_name ?? null),
    data_format: (owner.produced_format as string | null) ?? (snapshot ? null : leg?.data_format ?? null),
  };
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
