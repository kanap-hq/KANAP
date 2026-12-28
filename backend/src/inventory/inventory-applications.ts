import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition } from '../auth/business-contributor-scope';
import type { ApplicationsAccess } from '../vulnerabilities/vulnerabilities.service';

export type NamedApplication = { id: string; reference: string | null; name: string };

/**
 * What a person may do with the applications an inventory names: `write`, put a server on one of their
 * deployments (`applications:member`), and `named`, the ones they read. The others are never named.
 */
export type ApplicationRights = { write: boolean; named: (ids: readonly string[]) => Promise<ReadonlyMap<string, NamedApplication>> };

/** The oldest application of each of these names the person reads, by its name in small letters. */
export async function applicationsNamed(mg: EntityManager, tenantId: string, names: readonly string[], rights: ApplicationRights): Promise<Map<string, string>> {
  if (names.length === 0) return new Map();
  const rows: Array<{ id: string; key: string }> = await mg.query(
    `SELECT id, lower(btrim(name)) AS key FROM applications WHERE tenant_id = $1 AND lower(btrim(name)) IN (SELECT lower(btrim(n)) FROM unnest($2::text[]) AS n) ORDER BY created_at DESC, id`, [tenantId, names],
  );
  const read = await rights.named(rows.map(({ id }) => id));
  return new Map(rows.filter(({ id }) => read.has(id)).map(({ id, key }) => [key, id]));
}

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
