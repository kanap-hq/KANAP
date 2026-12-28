import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { kindAnd } from './software-kind';

/** An application, as the software it is names it: on the lines of a server and of the vulnerabilities. */
export type SoftwareApplication = { id: string; reference: string | null; name: string };

/**
 * The applications each software of `softwareIds` is (`kind = 'application'`: it has no record of its
 * own), among those the caller reads. None for a caller who reads no application (`applications` null):
 * the line then keeps the name of the software alone.
 */
export async function applicationsOfSoftware(
  mg: Pick<EntityManager, 'query'>,
  tenantId: string,
  softwareIds: readonly string[],
  applications: { scope?: ParticipationAccessScope } | null,
): Promise<Map<string, SoftwareApplication[]>> {
  const out = new Map<string, SoftwareApplication[]>();
  const ids = Array.from(new Set(softwareIds));
  if (!applications || ids.length === 0) return out;
  const params: unknown[] = [tenantId, ids];
  const scope = applications.scope ? (params.push(applications.scope.userId), ` AND ${applicationParticipantCondition('a', `$${params.length}`)}`) : '';
  const rows: Array<SoftwareApplication & { software_id: string }> = await mg.query(
    `SELECT DISTINCT l.technology_id AS software_id, a.id, a.sequential_id AS reference, a.name, lower(a.name) AS sorted
       FROM application_technologies l
       JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
       JOIN applications a ON a.tenant_id = l.tenant_id AND a.id = l.application_id
      WHERE l.tenant_id = $1 AND l.technology_id = ANY($2::uuid[])${scope}
      ORDER BY sorted, a.id`,
    params,
  );
  for (const { software_id, id, reference, name } of rows) out.set(software_id, [...(out.get(software_id) ?? []), { id, reference, name }]);
  return out;
}
