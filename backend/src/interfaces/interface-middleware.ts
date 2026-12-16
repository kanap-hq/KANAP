import type { EntityManager } from 'typeorm';

/** Keep a blank value for a direct route (even with a stale link) or a route still missing its EAI. */
export function middlewareJoins(alias: string): string[] {
  return [
    `LEFT JOIN interface_middleware_applications im ON im.tenant_id = ${alias}.tenant_id
      AND im.interface_id = ${alias}.id AND ${alias}.integration_route_type = 'via_middleware'`,
    'LEFT JOIN applications ma ON ma.tenant_id = im.tenant_id AND ma.id = im.application_id',
  ];
}

type MiddlewareApplication = { name: string; reference: string };

/** No position is stored on the link. Show the applications by name, with the reference breaking ties. */
export async function readMiddleware(manager: EntityManager, tenantId: string, ids: string[]) {
  const result = new Map<string, MiddlewareApplication[]>();
  if (!ids.length) return result;
  // One table at a time by ids: joined, a planner with stale statistics reads the workspace's links for each interface (IF-I50).
  const routed: string[] = (await manager.query(
    "SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND i.integration_route_type = 'via_middleware'",
    [tenantId, ids])).map((row: { id: string }) => row.id);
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
