import { writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { readEffectiveLegs } from './interface-usage-read';
import { ConflictException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { assertMiddlewareEligible } from './middleware-eligibility';
import { businessEnds, only } from './interface-business';
import { groupBy, readDeliveryRoutes, type LocalLeg } from './interface-deliveries';
import { requiredId } from './interface-mapping-fields';
import { InterfaceLeg } from './interface-leg.entity';
import type { InterfaceEntity } from './interface.entity';

export const copyChanged = () => new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED',
  message: 'The interface changed. Review the copy again.' });

/** Bind each selection to the local graph, including rows without an updated_at, and to
 * the actual owners and deployments. Keep PostgreSQL timestamp precision. */
export async function copyVersions(mg: EntityManager, tenant: string, ids: string[]) {
  const versions = new Map(ids.map(id => [id, createHash('sha256').update(tenant).update(id)]));
  if (!ids.length) return new Map<string, string>();
  const children = ['owners', 'links', 'key_identifiers', 'dependencies', 'data_residency', 'legs', 'middleware_applications', 'companies', 'instances', 'bindings', 'instance_exclusions',
    'binding_sources', 'leg_contributions', 'delivery_steps', 'message_links', 'mapping_sets', 'mapping_groups', 'mapping_rules', 'mapping_fields'];
  const rows = await mg.query<{ owner: string; state: string }[]>(`
    WITH b AS (SELECT * FROM interface_bindings WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])),
      c AS (SELECT * FROM interface_shared_configs WHERE tenant_id=$1 AND id IN (SELECT shared_config_id FROM b)),
      deployments AS (
        SELECT b.interface_id AS owner, d.* FROM b LEFT JOIN c ON c.id=b.shared_config_id
          JOIN app_instances d ON d.tenant_id=b.tenant_id AND d.id IN
            (b.source_instance_id,b.target_instance_id,b.job_runner_instance_id,c.job_runner_instance_id)
      ), apps AS (
        SELECT id AS owner, unnest(ARRAY[source_application_id,target_application_id]) AS app FROM interfaces
          WHERE tenant_id=$1 AND id=ANY($2::uuid[])
        UNION SELECT interface_id, unnest(ARRAY[source_application_id,target_application_id,from_relay_id,to_relay_id])
          FROM interface_legs WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])
        UNION SELECT owner, application_id FROM deployments
      )
    SELECT owner, state FROM (
      SELECT i.id AS owner, to_jsonb(i)::text AS state FROM interfaces i WHERE tenant_id=$1 AND id=ANY($2::uuid[])
      ${children.map(table => `UNION ALL SELECT interface_id, '${table}' || to_jsonb(x)::text FROM interface_${table} x
         WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])`).join('\n')}
      UNION ALL SELECT p.interface_id, to_jsonb(x)::text FROM interface_instances p
        JOIN interface_instance_companies x ON x.tenant_id=p.tenant_id AND x.interface_instance_id=p.id
        WHERE p.tenant_id=$1 AND p.interface_id=ANY($2::uuid[])
      UNION ALL SELECT l.interface_id, to_jsonb(d)::text FROM interface_legs l
        JOIN interface_shared_legs d ON d.tenant_id=l.tenant_id AND d.id=l.shared_leg_id
        WHERE l.tenant_id=$1 AND l.interface_id=ANY($2::uuid[])
      UNION ALL SELECT b.interface_id, to_jsonb(c)::text FROM b JOIN c ON c.id=b.shared_config_id
      UNION ALL SELECT b.interface_id, to_jsonb(x)::text FROM b JOIN interface_connection_links x
        ON x.tenant_id=b.tenant_id AND (x.interface_binding_id=b.id OR x.shared_config_id=b.shared_config_id)
      UNION ALL SELECT owner, to_jsonb(d)::text FROM deployments d
      UNION ALL SELECT d.owner, to_jsonb(x)::text FROM deployments d JOIN app_instance_companies x
        ON x.tenant_id=d.tenant_id AND x.app_instance_id=d.id
      UNION ALL SELECT a.owner, jsonb_build_array(x.id,x.name)::text FROM apps a JOIN applications x
        ON x.tenant_id=$1 AND x.id=a.app
      UNION ALL SELECT a.owner, to_jsonb(x)::text FROM apps a JOIN application_companies x
        ON x.tenant_id=$1 AND x.application_id=a.app
    ) v ORDER BY state COLLATE "C"`, [tenant, ids]);
  for (const { owner, state } of rows) versions.get(owner)!.update(state).update('\0');
  return new Map([...versions].map(([id, hash]) => [id, hash.digest('hex')]));
}

export function endpointIds(header: InterfaceEntity, legs: LocalLeg[]) {
  if (!legs.length) return [header.source_application_id, header.target_application_id].filter((id): id is string => !!id);
  const ends = businessEnds(header, legs);
  return [...new Set([...ends.sources.values(), ...ends.targets.values()].filter((id): id is string => !!id))];
}

/** A copy adds new declarations even if the old interface was grandfathered. */
export async function checkCopyRelays(mg: EntityManager, tenant: string, ids: string[], bindings: boolean) {
  const relays = await mg.query<{ id: string }[]>(`
    SELECT application_id AS id FROM interface_middleware_applications WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])
    UNION SELECT unnest(ARRAY[from_relay_id,to_relay_id]) FROM interface_legs WHERE tenant_id=$1 AND interface_id=ANY($2::uuid[])
    UNION SELECT d.application_id FROM interface_bindings b
      JOIN interface_legs l ON l.tenant_id=b.tenant_id AND l.id=b.interface_leg_id AND l.interface_id=b.interface_id
      JOIN app_instances d ON d.tenant_id=b.tenant_id AND
        ((l.from_role='middleware' AND d.id=b.source_instance_id) OR (l.to_role='middleware' AND d.id=b.target_instance_id))
      WHERE $3 AND b.tenant_id=$1 AND b.interface_id=ANY($2::uuid[])`, [tenant, ids, bindings]);
  await assertMiddlewareEligible(mg, tenant, relays.map(r => r.id).filter(Boolean));
}

export type Replacement = { from: string; to: string; deployments: Map<string, string>; leg?: string; side?: 'sources' | 'targets' };
export function replaceApp(id: string | null, change?: Replacement) {
  return change && id === change.from ? change.to : id;
}

export async function copyLegs(
  mg: EntityManager, tenant: string, target: string, legs: LocalLeg[],
  routes: Awaited<ReturnType<typeof readDeliveryRoutes>>, change?: Replacement,
) {
  const map = new Map(legs.map(l => [l.id, randomUUID()]));
  if (!legs.length) return map;
  const source = legs[0].interface_id;
  if (legs.some(l => l.tenant_id !== tenant || l.interface_id !== source || (l.shared_leg_id && !l.shared_leg_name))) throw copyChanged();
  await mg.getRepository(InterfaceLeg).insert(legs.map(l => ({
    id: map.get(l.id), tenant_id: tenant, interface_id: target, leg_type: l.leg_type, from_role: l.from_role,
    to_role: l.to_role, trigger_type: l.trigger_type, integration_pattern: l.integration_pattern,
    data_format: l.data_format, job_name: l.job_name, order_index: l.order_index,
  })));
  const ends = legs.map(l => {
    const move = !change?.leg || change.leg === l.id ? change : undefined;
    return [
      move?.side === 'targets' ? l.source_application_id : replaceApp(l.source_application_id ?? null, move),
      move?.side === 'sources' ? l.target_application_id : replaceApp(l.target_application_id ?? null, move),
      replaceApp(l.from_relay_id ?? null, move?.leg ? undefined : move),
      replaceApp(l.to_relay_id ?? null, move?.leg ? undefined : move),
    ];
  });
  await mg.query(`UPDATE interface_legs l SET flow_label=x.label, source_application_id=x.source, target_application_id=x.target,
    from_relay_id=x.relay_in, to_relay_id=x.relay_out, sources_confirmed=x.confirmed
    FROM unnest($3::uuid[],$4::text[],$5::uuid[],$6::uuid[],$7::uuid[],$8::uuid[],$9::boolean[])
      AS x(id,label,source,target,relay_in,relay_out,confirmed)
    WHERE l.tenant_id=$1 AND l.interface_id=$2 AND l.id=x.id`,
  [tenant, target, [...map.values()], legs.map(l => l.flow_label), ...[0,1,2,3].map(i => ends.map(e => e[i])), legs.map(l => l.sources_confirmed)]);
  const declarations = routes.declarations.filter(r => r.interface_id === source);
  const steps = routes.steps.filter(r => r.interface_id === source);
  if (declarations.length) await mg.query(`INSERT INTO interface_leg_contributions
    (tenant_id,interface_id,input_leg_id,output_leg_id,historical)
    SELECT $1,$2,* FROM unnest($3::uuid[],$4::uuid[],$5::boolean[])`, [tenant,target,
    declarations.map(r => requiredId(map,r.input_leg_id)), declarations.map(r => requiredId(map,r.output_leg_id)), declarations.map(r => r.historical)]);
  if (steps.length) await mg.query(`INSERT INTO interface_delivery_steps(tenant_id,interface_id,output_leg_id,step_leg_id,position)
    SELECT $1,$2,* FROM unnest($3::uuid[],$4::uuid[],$5::int[])`, [tenant,target,
    steps.map(r => requiredId(map,r.output_leg_id)), steps.map(r => requiredId(map,r.step_leg_id)), steps.map(r => r.position)]);
  return map;
}

/**
 * After lockInterfaceWriteScope, hold the inputs in the sharing writers' order. Unlike an edit
 * to a shared resource this read never changes the other users, so only lock the selection.
 */
export async function lockCopyOwners(mg: EntityManager, tenantId: string, ids: string[]) {
  const params = [tenantId, ids];
  await mg.query(`SELECT id FROM interface_instances
    WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND id IN (
    SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
  ) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND id IN (
    SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
  ) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_bindings
    WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, params);

  await mg.query(`SELECT l.id FROM interface_connection_links l WHERE l.tenant_id=$1 AND EXISTS (
    SELECT 1 FROM interface_bindings b WHERE b.tenant_id=$1 AND b.interface_id=ANY($2::uuid[])
      AND (b.id=l.interface_binding_id OR b.shared_config_id=l.shared_config_id)) ORDER BY l.id FOR SHARE`, params);
}

/** Mixed interfaces still have non-null compatibility columns. Their history must name
 * the actual applications, even after a later edit to the copied routes. */
export async function copiedRoutes(
  mg: EntityManager, tenant: string, rows: InterfaceEntity[], userId: string | null, sourceRef: string,
) {
  const ids = rows.map(r => r.id);
  const legs = groupBy(await readEffectiveLegs(mg, tenant, ids, true), l => l.interface_id);
  const { declarations, steps } = await readDeliveryRoutes(mg, tenant, ids);
  const inputs = groupBy(declarations, r => r.output_leg_id);
  const via = groupBy(steps, r => r.output_leg_id);
  const entries: AuditEntry[] = [];
  for (const row of rows) {
    const local = legs.get(row.id);
    if (!local?.length) continue;
    const ends = businessEnds(row, local);
    const routes = local.map(l => l.leg_type === 'direct' ? 'direct' : 'via_middleware');
    // Only the returned projection and audit payload change. The compatibility keys stay in storage.
    Object.assign(row, {
      source_application_id: only(ends.sources.values()), target_application_id: only(ends.targets.values()),
      integration_route_type: only(routes),
    });
    const after = local.map(l => ({ ...l,
      flow_inputs: inputs.get(l.id)?.map(d => d.input_leg_id) ?? [],
      flow_steps: via.get(l.id)?.sort((a,b) => a.position - b.position).map(d => d.step_leg_id) ?? [],
    }));
    entries.push({ table: 'interface_legs', recordId: row.id, action: 'create', before: [], after, userId, sourceRef,
      parent: { table: 'interfaces', id: row.id } });
  }
  await writeAuditLogs(mg, entries);
}
