import type { EntityManager } from 'typeorm';
import { effectiveAssignmentsSql } from '../app-asset-assignments/effective-assignments';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { kindAnd } from './software-kind';

/** An application, as the software it is names it: on the lines of a server and of the vulnerabilities. */
export type SoftwareApplication = { id: string; reference: string | null; name: string };

/** A line about a software: the servers it is about, and the applications it is about without a server. */
export type SoftwareLine = { software: string; servers: Iterable<string>; applications?: Iterable<string> };

/**
 * The applications the software of each line is (`kind = 'application'`: it has no record of its own), in
 * the order of `lines`: those deployed on its servers, clusters included, and those it names itself. One
 * that has the same software elsewhere is left out. Among those the caller reads, and none for a caller
 * who reads no application (`access` null): the line then keeps the name of the software alone.
 */
export async function applicationsOfSoftware(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  lines: readonly SoftwareLine[],
  access: { scope?: ParticipationAccessScope } | null,
): Promise<SoftwareApplication[][]> {
  if (!access || lines.length === 0) return lines.map(() => []);
  const asked = lines.map((line) => ({ software: line.software, servers: Array.from(line.servers), applications: new Set(line.applications) }));
  const params: unknown[] = [tenantId, Array.from(new Set(asked.map(({ software }) => software))), Array.from(new Set(asked.flatMap(({ servers }) => servers)))];
  const scope = access.scope ? (params.push(access.scope.userId), ` AND ${applicationParticipantCondition('a', `$${params.length}`)}`) : '';
  const rows: Array<SoftwareApplication & { software_id: string; servers: string[] | null }> = await mg.query(
    `WITH followers AS MATERIALIZED (
       SELECT DISTINCT l.technology_id AS software_id, a.id, a.sequential_id AS reference, a.name
         FROM application_technologies l
         JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
         JOIN applications a ON a.tenant_id = l.tenant_id AND a.id = l.application_id
        WHERE l.tenant_id = $1 AND l.technology_id = ANY($2::uuid[])${scope}
     ), deployed AS (
       SELECT i.application_id, array_agg(DISTINCT e.asset_id) AS servers
         FROM (${effectiveAssignmentsSql({ tenant: '$1', assets: '$3', applications: 'ARRAY(SELECT id FROM followers)' })}) e
         JOIN app_instances i ON i.tenant_id = $1 AND i.id = e.app_instance_id
        GROUP BY i.application_id)
     SELECT f.software_id, f.id, f.reference, f.name, d.servers FROM followers f LEFT JOIN deployed d ON d.application_id = f.id
      ORDER BY lower(f.name), f.id`,
    params,
  );
  const followers = new Map<string, Array<{ application: SoftwareApplication; servers: Set<string> }>>();
  for (const { software_id, servers, id, reference, name } of rows) {
    followers.set(software_id, [...(followers.get(software_id) ?? []), { application: { id, reference, name }, servers: new Set(servers) }]);
  }
  return asked.map(({ software, servers, applications }) => (followers.get(software) ?? [])
    .filter((one) => applications.has(one.application.id) || servers.some((id) => one.servers.has(id)))
    .map(({ application }) => application));
}
