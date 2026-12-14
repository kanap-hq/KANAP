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
  const rows: Array<MiddlewareApplication & { id: string }> = await manager.query(
    `SELECT i.id, ma.name, ma.sequential_id AS reference
       FROM interfaces i ${middlewareJoins('i').join(' ')}
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND ma.id IS NOT NULL
      ORDER BY i.id, ma.name, ma.sequential_id`,
    [tenantId, ids],
  );
  for (const { id, name, reference } of rows) {
    const group = result.get(id) ?? [];
    group.push({ name, reference });
    result.set(id, group);
  }
  return result;
}
