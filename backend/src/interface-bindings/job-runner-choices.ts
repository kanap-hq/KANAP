import type { EntityManager } from 'typeorm';
import { readDeploymentDesignations } from '../app-instances/deployment-designation';
import { escapeLikePattern } from '../common/ag-grid-filtering';
import { hasLevel } from '../common/relations/relations-access';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { JOB_COLUMNS, type InterfaceJob } from '../interfaces/interface-jobs';
import { nameJobs, treatmentAccess } from './interface-treatments';

const LIMIT = 50;
/** In service, as the application and asset pickers offer them. */
const active = (alias: string) => `${alias}.lifecycle <> 'retired' AND (${alias}.disabled_at IS NULL OR ${alias}.disabled_at > now())`;

/**
 * Where a job may run: the deployments of the workspace's applications, and its servers (clusters
 * included) for a person who reads the infrastructure. Those of `environment` come first, then by name.
 */
export async function readJobRunnerChoices(mg: EntityManager, actor: InterfaceUsageReader, query: Record<string, unknown> = {}) {
  const network = await treatmentAccess(mg, actor, false);
  const { q = '', environment = '' } = query;
  if (typeof q !== 'string') throw interfaceQueryInvalid('q', 'q takes a text.');
  if (environment !== '' && !ENVIRONMENTS.some((code) => code === environment)) throw interfaceQueryInvalid('environment', 'Invalid environment');
  const params = [actor.tenantId, q.trim() ? `%${escapeLikePattern(q.trim())}%` : null, environment, LIMIT];
  const matches = (...columns: string[]) => `($2::text IS NULL OR ${columns.map((column) => `${column} ILIKE $2`).join(' OR ')})`;
  const found: Array<{ id: string; application_name: string; application_reference: string }> = await mg.query(
    `SELECT d.id, a.name AS application_name, a.sequential_id AS application_reference
       FROM app_instances d JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE d.tenant_id = $1 AND ${active('a')} AND ${active('d')} AND ${matches('a.name', 'a.sequential_id', 'd.name')}
      ORDER BY (d.environment = $3) DESC, lower(a.name), lower(d.name) NULLS FIRST, d.environment, d.id LIMIT $4`, params);
  const labels = await readDeploymentDesignations(mg, actor.tenantId, found.map((d) => d.id));
  const companies = hasLevel(actor, 'companies', 'reader');
  const deployments = found.map(({ id, ...application }) => ({
    ...labels.get(id)!, ...(companies ? {} : { companies: null, shared: false }), ...application,
  }));
  if (!network) return { deployments, servers: [], withheld: 'infrastructure' as const };
  const servers: Array<{ id: string; name: string; asset_reference: string | null; environment: string }> = await mg.query(
    `SELECT s.id, s.name, s.asset_reference, s.environment FROM assets s
      WHERE s.tenant_id = $1 AND s.status <> 'retired' AND ${matches('s.name', 's.asset_reference', 's.hostname')}
      ORDER BY (s.environment = $3) DESC, lower(s.name), s.id LIMIT $4`, params);
  return { deployments, servers };
}

/** The jobs a flow may take, by name, with their place and the interfaces that use them. Those that run in `environment` come first. */
export async function readJobChoices(mg: EntityManager, actor: InterfaceUsageReader, query: Record<string, unknown> = {}) {
  const network = await treatmentAccess(mg, actor, false);
  const { q = '', environment = '' } = query;
  if (typeof q !== 'string') throw interfaceQueryInvalid('q', 'q takes a text.');
  if (environment !== '' && !ENVIRONMENTS.some((code) => code === environment)) throw interfaceQueryInvalid('environment', 'Invalid environment');
  const text = q.trim();
  const jobs: InterfaceJob[] = await mg.query(
    `SELECT ${JOB_COLUMNS.map((column) => `j.${column}`).join(', ')} FROM interface_jobs j
       LEFT JOIN app_instances d ON d.tenant_id = j.tenant_id AND d.id = j.runner_instance_id
       LEFT JOIN assets s ON s.tenant_id = j.tenant_id AND s.id = j.runner_asset_id
      WHERE j.tenant_id = $1 AND j.name ILIKE $2
      ORDER BY (lower(j.name) = lower($3)) DESC, (coalesce(d.environment, CASE WHEN $6 THEN s.environment END) = $4) IS TRUE DESC, lower(j.name), j.id LIMIT $5`,
    [actor.tenantId, `%${escapeLikePattern(text)}%`, text, environment, LIMIT, network]);
  // Only what tells them apart: their settings are read in their own window.
  return { items: (await nameJobs(mg, actor.tenantId, jobs, network)).map(({ id, name, roles, runner_instance_id, runner_asset_id, runner_withheld, runner, used_by }) =>
    ({ id, name, roles, runner_instance_id, runner_asset_id, runner_withheld, runner, used_by })) };
}
