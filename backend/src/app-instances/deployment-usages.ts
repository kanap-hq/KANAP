import type { EntityManager } from 'typeorm';

/**
 * The interface flows that use each deployment, as their source, as their target or as the place where one of their jobs
 * runs: what refuses its removal besides its servers. A deployment no flow uses is absent.
 */
export async function interfaceFlowsByDeployment(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows: Array<{ id: string; n: number }> = await mg.query(
    `SELECT u.id::text AS id, count(DISTINCT u.binding_id)::int AS n FROM (
       SELECT b.source_instance_id AS id, b.id AS binding_id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.source_instance_id = ANY($2::uuid[])
       UNION ALL
       SELECT b.target_instance_id, b.id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.target_instance_id = ANY($2::uuid[])
       UNION ALL
       SELECT j.runner_instance_id, c.binding_id FROM interface_jobs j JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
        WHERE j.tenant_id = $1 AND j.runner_instance_id = ANY($2::uuid[])
     ) u GROUP BY u.id`, [tenantId, ids],
  );
  return new Map(rows.map((row) => [row.id, row.n]));
}
