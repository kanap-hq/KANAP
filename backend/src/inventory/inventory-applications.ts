import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition } from '../auth/business-contributor-scope';
import type { ApplicationsAccess } from '../vulnerabilities/vulnerabilities.service';

export type NamedApplication = { id: string; reference: string | null; name: string };

/**
 * What a person may do with the applications an inventory names: `write`, put a server on one of their
 * deployments (`applications:member`), and `named`, the ones they read. The others are never named.
 */
export type ApplicationRights = { write: boolean; named: (ids: readonly string[]) => Promise<ReadonlyMap<string, NamedApplication>> };

export function applicationRights(mg: EntityManager, tenantId: string, access: ApplicationsAccess, write: boolean): ApplicationRights {
  return {
    write: write && access !== null,
    named: async (ids) => {
      const wanted = Array.from(new Set(ids));
      if (!access || wanted.length === 0) return new Map();
      const rows: NamedApplication[] = await mg.query(
        `SELECT a.id, a.sequential_id AS reference, a.name FROM applications a
          WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) ${access.scope ? `AND ${applicationParticipantCondition('a', '$3')}` : ''}`,
        access.scope ? [tenantId, wanted, access.scope.userId] : [tenantId, wanted],
      );
      return new Map(rows.map((row) => [row.id, row]));
    },
  };
}
