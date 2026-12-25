import { randomUUID } from 'node:crypto';

type Run = { query(sql: string, params?: unknown[]): Promise<any> };
export type JobSeed = { id?: string; name?: string; roles?: string[]; runner_instance_id?: string | null; runner_asset_id?: string | null;
  trigger_type?: string | null; trigger_details?: string | null; integration_pattern?: string | null; data_format?: string | null; authentication_mode?: string | null;
  monitoring_url?: string | null; source_addresses?: string | null; target_addresses?: string | null; notes?: string | null };

/** A job written as it is stored, after the jobs these flows already have. The same job for every flow given. */
export async function giveJob(run: Run, tenant: string, bindings: string | readonly string[], seed: JobSeed = {}): Promise<string> {
  const job = { id: randomUUID(), name: 'Job', roles: [] as string[], ...seed };
  const columns = Object.keys(job);
  await run.query(`INSERT INTO interface_jobs (tenant_id, ${columns.join(', ')}) VALUES ($1, ${columns.map((_, i) => `$${i + 2}`).join(', ')})`,
    [tenant, ...Object.values(job)]);
  await useJob(run, tenant, bindings, job.id);
  return job.id;
}

/** Another flow has a stored job, after those it already has. */
export async function useJob(run: Run, tenant: string, bindings: string | readonly string[], job: string) {
  await run.query(`INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position)
    SELECT b.tenant_id, b.interface_id, b.id, $3, (SELECT count(*) FROM interface_binding_jobs c WHERE c.tenant_id = b.tenant_id AND c.binding_id = b.id)
      FROM interface_bindings b WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[])`, [tenant, [bindings].flat(), job]);
}
