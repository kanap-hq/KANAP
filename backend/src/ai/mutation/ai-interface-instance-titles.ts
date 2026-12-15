import type { EntityManager } from 'typeorm';
import { ENVIRONMENTS } from '../../interfaces/services/interfaces-base.service';

/** An interface instance as a card names it: its environment (a code), its name, and its rank among the unnamed. */
export type AiInterfaceInstanceTitle = {
  interface_id: string;
  environment: string;
  name: string | null;
  /** Unnamed among several of its environment: 0 for "No name", n for "No name n"; absent otherwise. */
  unnamed?: number;
};

/** The screen's order of environments (prod, pre_prod, qa, test, dev, sandbox), then the others. */
export function environmentRank(environment: string): number {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
}

type Row = { id: string; interface_id: string; environment: string; name: string | null; bound: boolean };

/**
 * The instances of `interfaceIds`, titled as their tab titles them (`readInterfaceUsage`, then
 * `instanceTitle` in `interface-instances/labels.ts`): the instances with a binding, by environment
 * in the screen's order, then name, then id; a name, else nothing when alone in its environment,
 * "No name" for the only unnamed one, "No name n" in that order. An instance without a binding, which
 * the tab does not show, comes after them and never moves their numbers: it takes the next one. One
 * statement under the tenant; the map keeps the order (per interface, as `interfaceIds` holds them).
 */
export async function readInterfaceInstanceTitles(
  mg: EntityManager, tenantId: string, interfaceIds: readonly string[],
): Promise<Map<string, AiInterfaceInstanceTitle>> {
  const titles = new Map<string, AiInterfaceInstanceTitle>();
  if (!interfaceIds.length) return titles;
  const rows: Row[] = await mg.query(
    `SELECT p.id::text AS id, p.interface_id::text AS interface_id, p.environment, p.name,
            EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id) AS bound
       FROM interface_instances p
      WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])`,
    [tenantId, [...new Set(interfaceIds)]],
  );
  const order = (a: Row, b: Row) => environmentRank(a.environment) - environmentRank(b.environment)
    || a.environment.localeCompare(b.environment)
    || (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  const named = (row: Row) => !!row.name?.trim();
  for (const interfaceId of new Set(interfaceIds)) {
    const own = rows.filter((row) => row.interface_id === interfaceId);
    const listed = [...own.filter((row) => row.bound).sort(order), ...own.filter((row) => !row.bound).sort(order)];
    for (const row of listed) {
      const title: AiInterfaceInstanceTitle = { interface_id: interfaceId, environment: row.environment, name: named(row) ? row.name!.trim() : null };
      const peers = listed.filter((other) => other.environment === row.environment);
      const shown = peers.filter((other) => other.bound);
      // The tab's rule on the instances it shows; the others continue after them, without moving a number.
      const pool = (row.bound ? shown : peers).filter((other) => !named(other));
      if (!title.name && (row.bound ? shown.length > 1 : peers.length > 1)) {
        title.unnamed = pool.length === 1 ? 0 : pool.indexOf(row) + 1;
      }
      titles.set(row.id, title);
    }
  }
  return titles;
}
