import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { groupBy, readDeliveryRoutes } from '../interfaces/interface-deliveries';
import { readExclusions } from './interface-instance-scope';
import { readMappingRuleScopes } from '../interfaces/interface-mapping-scope';
import { readFlowJobs, withholdServer, type InterfaceJob } from '../interfaces/interface-jobs';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { readJobMessages, serverJobsGone } from './interface-job-writes';
import { readBindingSources } from './interface-delivery-paths';

export const treatmentChanged = () => new ConflictException({
  code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The treatment changed. Check the preview again.',
});
/** The request can narrow a user's rights. Re-read grants too, including after any wait for locks.
 * Applications access covers all INTs or none. Infrastructure is an independent read permission. */
export async function treatmentAccess(mg: EntityManager, actor: InterfaceUsageReader, write: boolean, admin = false) {
  if (write && !mg.queryRunner?.isTransactionActive) throw new Error('Treatment commands require a transaction.');
  await assertInterfaceUsageReader(mg, actor);
  const [rights] = await mg.query(`
    SELECT bool_or(lower(r.role_name) = 'administrator') AS admin,
      bool_or(p.resource = 'applications' AND lower(trim(r.role_name)) <> 'business contributor' AND p.level = ANY($3::text[])) AS applications,
      bool_or(p.resource = 'infrastructure' AND lower(trim(r.role_name)) <> 'business contributor' AND p.level IN ('reader','contributor','member','admin')) AS infrastructure
    FROM users u JOIN roles r ON r.tenant_id = u.tenant_id AND (r.id = u.role_id OR EXISTS (
      SELECT 1 FROM user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_id = r.id))
    LEFT JOIN role_permissions p ON p.tenant_id = r.tenant_id AND p.role_id = r.id
    WHERE u.tenant_id = $1 AND u.id = $2 AND u.status = 'enabled'`,
  [actor.tenantId, actor.userId, admin ? ['admin'] : write ? ['member', 'admin'] : ['reader', 'contributor', 'member', 'admin']]);
  const level = admin ? 'admin' : write ? 'member' : 'reader';
  if (!(rights.admin || rights.applications) || !hasLevel(actor, 'applications', level)) throw moduleRightRequired('applications', level);
  return !!(rights.admin || rights.infrastructure) && (await readCrossReadAccess(mg, actor)).infrastructure;
}

/** Where a job runs, named for the screens. A server is only named to a person who reads the infrastructure. */
export type JobRunner =
  | { kind: 'deployment'; application_name: string; name: string | null; environment: string }
  | { kind: 'server'; name: string; asset_reference: string | null }
  | { kind: 'server'; withheld: true };
/** The interfaces of a job, with a flow each. Reading the interfaces is one right for all of them: none is left out. */
export type JobUse = { id: string; interface_reference: string | null; name: string; flows: number };
export type NamedJob = InterfaceJob & { runner: JobRunner | null; used_by: JobUse[] };

/** Where these jobs run, in words, and the interfaces that use them. */
export async function nameJobs(mg: EntityManager, tenant: string, jobs: readonly InterfaceJob[], network: boolean): Promise<NamedJob[]> {
  const read = async <T extends { id: string }>(sql: string, ids: Array<string | null | undefined>) => {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    return new Map((wanted.length ? await mg.query<T[]>(sql, [tenant, wanted]) : []).map((row) => [row.id, row]));
  };
  const places = await read<{ id: string; application_name: string; name: string | null; environment: string }>(
    `SELECT d.id, a.name AS application_name, d.name, d.environment FROM app_instances d
       JOIN applications a ON a.tenant_id = d.tenant_id AND a.id = d.application_id
      WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])`, jobs.map((job) => job.runner_instance_id));
  const servers = await read<{ id: string; name: string; asset_reference: string | null }>(
    'SELECT id, name, asset_reference FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])', network ? jobs.map((job) => job.runner_asset_id) : []);
  const uses = jobs.length ? await mg.query<Array<{ job_id: string; interface_id: string; flows: number }>>(
    `SELECT job_id, interface_id, count(*)::int AS flows FROM interface_binding_jobs
      WHERE tenant_id = $1 AND job_id = ANY($2::uuid[]) GROUP BY job_id, interface_id`, [tenant, [...new Set(jobs.map((job) => job.id))]]) : [];
  const interfaces = await read<{ id: string; interface_reference: string | null; name: string }>(
    'SELECT id, interface_reference, name FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])', uses.map((use) => use.interface_id));
  const byJob = groupBy(uses, (use) => use.job_id);
  const runnerOf = (job: InterfaceJob): JobRunner | null => {
    if (job.runner_withheld) return { kind: 'server', withheld: true };
    if (job.runner_asset_id) {
      const server = servers.get(job.runner_asset_id);
      return server ? { kind: 'server', name: server.name, asset_reference: server.asset_reference } : { kind: 'server', withheld: true };
    }
    const place = places.get(job.runner_instance_id ?? '');
    return place ? { kind: 'deployment', application_name: place.application_name, name: place.name, environment: place.environment } : null;
  };
  return jobs.map((job) => ({
    ...withholdServer(job, network), runner: runnerOf(job),
    used_by: (byJob.get(job.id) ?? []).flatMap((use) => {
      const intf = interfaces.get(use.interface_id);
      return intf ? [{ ...intf, flows: use.flows }] : [];
    }).sort((a, b) => (a.interface_reference ?? '').localeCompare(b.interface_reference ?? '', undefined, { numeric: true }) || a.id.localeCompare(b.id)),
  }));
}

export type NetworkLink = { id: string; interface_binding_id: string; connection_id: string; notes: string | null; connection_reference: string | null; name: string };
/** The network links of these flows, for a person who reads the infrastructure. */
export const readNetworkLinks = async (mg: EntityManager, tenant: string, bindings: readonly string[]): Promise<NetworkLink[]> => (bindings.length ? mg.query(
  `SELECT l.id, l.interface_binding_id, l.connection_id, l.notes, c.name, c.connection_reference
     FROM interface_connection_links l JOIN connections c ON c.tenant_id = l.tenant_id AND c.id = l.connection_id
    WHERE l.tenant_id = $1 AND l.interface_binding_id = ANY($2::uuid[]) ORDER BY l.id`, [tenant, [...bindings]]) : []);

/** Never put hidden names, link ids or counts in an effect, even on a failed confirmation. */
export function requireNetworkAccess(network: boolean, linked: boolean) {
  if (!network && linked) throw moduleRightRequired('infrastructure', 'reader');
}

/** Deleting a usage deletes its network links. A server is held to the same right. */
export async function requireLinkScope(
  mg: EntityManager, reader: InterfaceUsageReader, ids: string[], scope: 'interface_id' | 'id', admin = false,
) {
  const network = await treatmentAccess(mg, reader, true, admin);
  if (!network) requireNetworkAccess(false, await usesNetwork(mg, reader.tenantId, ids, scope));
}

/** Whether deleting these flows deletes a network link, or a job that runs on a server. */
export async function usesNetwork(mg: EntityManager, tenant: string, ids: string[], scope: 'interface_id' | 'id'): Promise<boolean> {
  const rows = await mg.query(`SELECT 1 FROM interface_bindings b
    WHERE b.tenant_id=$1 AND b.${scope}=ANY($2::uuid[]) AND EXISTS (SELECT 1 FROM interface_connection_links l
      WHERE l.tenant_id=b.tenant_id AND l.interface_binding_id=b.id) LIMIT 1`, [tenant, ids]);
  if (rows.length) return true;
  const jobs = await readFlowJobs(mg, tenant, ids, scope === 'id' ? 'binding_id' : 'interface_id');
  return serverJobsGone(mg, tenant, [...jobs].map(([id, dropped]) => ({ id, dropped })));
}

export async function treatmentScope(mg: EntityManager, tenant: string, ids: string[]) {
  const routes = await readDeliveryRoutes(mg, tenant, ids);
  return {
    proofs: routes.proofs, messageLinks: routes.messageLinks,
    declarations: routes.declarations.sort((a, b) => a.output_leg_id.localeCompare(b.output_leg_id) || a.input_leg_id.localeCompare(b.input_leg_id)),
    steps: routes.steps.sort((a, b) => a.output_leg_id.localeCompare(b.output_leg_id) || a.position - b.position),
    exclusions: await readExclusions(mg, tenant, ids),
    choices: await readBindingSources(mg, tenant, ids),
    rules: await readMappingRuleScopes(mg, tenant, ids),
    // Keep PostgreSQL precision. A Date alone can miss two edits in the same millisecond.
    versions: await mg.query(`
      SELECT b.id, b.updated_at::text AS usage, p.updated_at::text AS instance, l.updated_at::text AS leg,
             s.updated_at::text AS source, t.updated_at::text AS target
        FROM interface_bindings b
        JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
        JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
        JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
       WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) ORDER BY b.id`, [tenant, ids]),
    jobs: await mg.query(`
      SELECT c.binding_id, c.position, c.job_id, j.updated_at::text AS job, coalesce(place.updated_at, server.updated_at)::text AS place
        FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
        LEFT JOIN app_instances place ON place.tenant_id = j.tenant_id AND place.id = j.runner_instance_id
        LEFT JOIN assets server ON server.tenant_id = j.tenant_id AND server.id = j.runner_asset_id
       WHERE c.tenant_id = $1 AND c.interface_id = ANY($2::uuid[]) ORDER BY c.binding_id, c.position, c.job_id`, [tenant, ids]),
    job_messages: await readJobMessages(mg, tenant, ids),
  };
}
