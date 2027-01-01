import type { EntityManager } from 'typeorm';

/** Keep a blank value for a direct route (even with a stale link) or a route still missing its EAI. */
export function middlewareJoins(alias: string): string[] {
  return [
    `LEFT JOIN interface_middleware_applications im ON im.tenant_id = ${alias}.tenant_id
      AND im.interface_id = ${alias}.id AND (${alias}.integration_route_type = 'via_middleware'
      OR EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id = ${alias}.tenant_id AND l.interface_id = ${alias}.id AND l.leg_type = 'load' AND l.target_application_id IS NOT NULL))`,
    'LEFT JOIN applications ma ON ma.tenant_id = im.tenant_id AND ma.id = im.application_id',
  ];
}

type MiddlewareApplication = { name: string; reference: string };

/** No position is stored on the link. Show the applications by name, with the reference breaking ties. */
export async function readMiddleware(manager: EntityManager, tenantId: string, ids: string[]) {
  const result = new Map<string, MiddlewareApplication[]>();
  if (!ids.length) return result;
  // One table at a time by ids: joined, a planner with stale statistics reads the workspace's links for each interface.
  const loading = new Set((await manager.query(`SELECT l.interface_id AS id FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])
    AND l.leg_type = 'load' AND l.target_application_id IS NOT NULL`, [tenantId, ids])).map((row: { id: string }) => row.id));
  const routed: string[] = (await manager.query(`SELECT i.id, i.integration_route_type = 'via_middleware' AS header FROM interfaces i
    WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, ids]))
    .flatMap((row: { id: string; header: boolean | null }) => (row.header || loading.has(row.id) ? [row.id] : []));
  const links: Array<{ interface_id: string; application_id: string }> = routed.length ? await manager.query(
    'SELECT im.interface_id, im.application_id FROM interface_middleware_applications im WHERE im.tenant_id = $1 AND im.interface_id = ANY($2::uuid[])',
    [tenantId, routed]) : [];
  const applications: Array<MiddlewareApplication & { id: string }> = links.length ? await manager.query(
    `SELECT ma.id, ma.name, ma.sequential_id AS reference FROM applications ma
      WHERE ma.tenant_id = $1 AND ma.id = ANY($2::uuid[]) ORDER BY ma.name, ma.sequential_id`,
    [tenantId, [...new Set(links.map((link) => link.application_id))]]) : [];
  const at = new Map(applications.map((application, i) => [application.id, i]));
  const ordered = links.filter((link) => at.has(link.application_id)).sort((a, b) =>
    (a.interface_id === b.interface_id ? at.get(a.application_id)! - at.get(b.application_id)! : a.interface_id < b.interface_id ? -1 : 1));
  for (const link of ordered) {
    const { name, reference } = applications[at.get(link.application_id)!];
    const group = result.get(link.interface_id) ?? [];
    group.push({ name, reference });
    result.set(link.interface_id, group);
  }
  return result;
}

/**
 * The middleware applications each interface of `ids` declares, as ids in the order of `order` (an ORDER BY on the
 * applications `a`): one read of the links and one of their applications for all the interfaces. Read for each interface,
 * a planner with stale statistics scans the links of the workspace each time.
 */
export async function readDeclaredMiddleware(manager: EntityManager, tenantId: string, ids: string[], order: string)
  : Promise<Map<string, Array<{ id: string; name: string }>>> {
  const result = new Map<string, Array<{ id: string; name: string }>>();
  if (!ids.length) return result;
  const links: Array<{ interface_id: string; application_id: string }> = await manager.query(
    'SELECT m.interface_id::text AS interface_id, m.application_id::text AS application_id FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.interface_id = ANY($2::uuid[])',
    [tenantId, ids]);
  const applications: Array<{ id: string; name: string }> = links.length ? await manager.query(
    `SELECT a.id::text AS id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) ORDER BY ${order}`,
    [tenantId, [...new Set(links.map((link) => link.application_id))]]) : [];
  const at = new Map(applications.map((application, i) => [application.id, i]));
  for (const link of links) {
    if (!at.has(link.application_id)) continue;
    if (!result.has(link.interface_id)) result.set(link.interface_id, []);
    result.get(link.interface_id)!.push(applications[at.get(link.application_id)!]);
  }
  for (const list of result.values()) list.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return result;
}
