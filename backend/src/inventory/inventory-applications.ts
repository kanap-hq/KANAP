import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition } from '../auth/business-contributor-scope';
import { exactFirst, foldKey, namedSql } from '../common/name-matching';
import type { ApplicationsAccess } from '../vulnerabilities/vulnerabilities.service';

export type NamedApplication = { id: string; reference: string | null; name: string };

/**
 * What a person may do with the applications an inventory names: `write`, put a server on one of their
 * deployments (`applications:member`), and `named`, the ones they read. The others are never named. `companies`: whether the
 * companies a deployment serves may be named to them.
 */
export type ApplicationRights = { write: boolean; companies: boolean; named: (ids: readonly string[]) => Promise<ReadonlyMap<string, NamedApplication>> };

/** The application the person reads that each of these names designates: written exactly so, else the only one of that name, case and spaces aside (`foldKey`). None for several. */
export async function applicationsNamed(mg: EntityManager, tenantId: string, names: readonly string[], rights: ApplicationRights): Promise<Map<string, string>> {
  if (names.length === 0) return new Map();
  const rows: Array<{ id: string; name: string }> = await mg.query(
    `SELECT id, name FROM applications WHERE tenant_id = $1 AND ${namedSql('name', '$2')}`, [tenantId, names],
  );
  const read = await rights.named(rows.map(({ id }) => id));
  const byKey = new Map<string, typeof rows>();
  for (const row of rows) if (read.has(row.id)) byKey.set(foldKey(row.name), [...(byKey.get(foldKey(row.name)) ?? []), row]);
  return new Map(names.flatMap((name): Array<[string, string]> => {
    const found = exactFirst(byKey.get(foldKey(name)) ?? [], name, (row) => row.name);
    return found.length === 1 ? [[name, found[0].id]] : [];
  }));
}

/** The applications in service that have one of these names, whoever reads them, by folded name (`foldKey`). */
export async function applicationsBearing(mg: EntityManager, tenantId: string, names: readonly string[]): Promise<Map<string, string>> {
  if (names.length === 0) return new Map();
  const rows: Array<{ id: string; name: string }> = await mg.query(
    `SELECT id, name FROM applications WHERE tenant_id = $1 AND lifecycle IS DISTINCT FROM 'retired' AND ${namedSql('name', '$2')} ORDER BY created_at DESC, id`, [tenantId, names],
  );
  return new Map(rows.map(({ id, name }) => [foldKey(name), id]));
}

export function applicationRights(mg: EntityManager, tenantId: string, access: ApplicationsAccess, write: boolean, companies = false): ApplicationRights {
  return {
    companies,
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
