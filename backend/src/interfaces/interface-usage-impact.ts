import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { isScopeUserId, resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { moduleRightRequired } from '../auth/module-right-required';
import type { TenantRequest } from '../common/decorators/tenant.decorator';
import { hasLevel } from '../common/relations/relations-access';

export type InterfaceUsageSubject = {
  kind: 'definition' | 'configuration' | 'deployment' | 'connection' | 'mapping_rule';
  id: string;
};

export type InterfaceUsageImpact = {
  binding_ids: string[];
  interface_instance_ids: string[];
  interface_ids: string[];
  interface_leg_ids: string[];
  unused_interface_leg_ids: string[];
  shared_config_ids: string[];
  unused_shared_config_ids: string[];
  connection_link_ids: string[];
};

export type InterfaceImpactAccess = Pick<TenantRequest, 'tenantId' | 'userId' | 'permissions' | 'isAdmin'> & {
  requiredLevel?: 'reader' | 'member' | 'admin';
  /** Additional server-side scope, checked on the whole result before disclosing any of it. */
  covers?: (impact: InterfaceUsageImpact) => boolean;
};

// Direct references only. In particular, keep an empty local leg or an unused configuration
// without picking up the other cells of its path or another configuration of its definition.
// A definition is read by `readDefinitionImpact`.
const impactQuery: Record<Exclude<InterfaceUsageSubject['kind'], 'definition'>, string> = {
  configuration: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, c.id, NULL::uuid
      FROM interface_shared_configs c
      LEFT JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.shared_config_id = c.id
     WHERE c.tenant_id = $1 AND c.id = $2`,
  deployment: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, b.shared_config_id, NULL::uuid
      FROM app_instances d
      JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id
        OR b.job_runner_instance_id = d.id OR EXISTS (SELECT 1 FROM interface_shared_configs c
          WHERE c.tenant_id = b.tenant_id AND c.id = b.shared_config_id AND c.job_runner_instance_id = d.id))
     WHERE d.tenant_id = $1 AND d.id = $2
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, c.id, NULL
      FROM interface_shared_configs c
     WHERE c.tenant_id = $1 AND (c.source_instance_id = $2 OR c.target_instance_id = $2 OR c.job_runner_instance_id = $2)`,
  connection: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, x.shared_config_id, x.id
      FROM connections c
      JOIN interface_connection_links x ON x.tenant_id = c.tenant_id AND x.connection_id = c.id
      LEFT JOIN interface_bindings b ON b.tenant_id = x.tenant_id
        AND (b.id = x.interface_binding_id OR b.shared_config_id = x.shared_config_id)
     WHERE c.tenant_id = $1 AND c.id = $2`,
  mapping_rule: `
    SELECT b.id, b.interface_instance_id, r.interface_id, coalesce(f.leg_id, b.interface_leg_id, r.applies_to_leg_id),
           b.shared_config_id, NULL::uuid
      FROM interface_mapping_rules r
      LEFT JOIN interface_mapping_fields f ON f.tenant_id = r.tenant_id AND f.interface_id = r.interface_id AND f.rule_id = r.id
      LEFT JOIN interface_bindings b ON b.tenant_id = r.tenant_id AND b.interface_id = r.interface_id
       AND (coalesce(f.leg_id, r.applies_to_leg_id) IS NULL OR coalesce(f.leg_id, r.applies_to_leg_id) = b.interface_leg_id)
       AND NOT EXISTS (SELECT 1 FROM interface_instance_exclusions e
          WHERE e.tenant_id = r.tenant_id AND e.interface_id = r.interface_id AND e.interface_instance_id = b.interface_instance_id
            AND (e.interface_leg_id IN (r.applies_to_leg_id, b.interface_leg_id) OR EXISTS (
              SELECT 1 FROM interface_mapping_fields ref WHERE ref.tenant_id = r.tenant_id AND ref.interface_id = r.interface_id
               AND ref.rule_id = r.id AND ref.leg_id = e.interface_leg_id)))
       AND EXISTS (
         SELECT 1 FROM interface_message_links m
          WHERE m.tenant_id = r.tenant_id AND m.interface_id = r.interface_id AND m.mapping_set_id = r.mapping_set_id
            AND (m.interface_instance_id = b.interface_instance_id OR (m.interface_instance_id IS NULL AND NOT EXISTS (
              SELECT 1 FROM interface_message_links o WHERE o.tenant_id = m.tenant_id AND o.interface_id = m.interface_id
                AND o.output_leg_id = m.output_leg_id AND o.interface_instance_id = b.interface_instance_id)))
            AND NOT EXISTS (SELECT 1 FROM interface_instance_exclusions e WHERE e.tenant_id = m.tenant_id
              AND e.interface_id = m.interface_id AND e.interface_instance_id = b.interface_instance_id
              AND e.interface_leg_id = m.output_leg_id))
       AND (r.environment_scope IS NULL OR b.environment = ANY(r.environment_scope))
       AND (r.applies_to_leg_id IS NULL OR EXISTS (SELECT 1 FROM interface_bindings scope
             WHERE scope.tenant_id = r.tenant_id AND scope.interface_instance_id = b.interface_instance_id
               AND scope.interface_leg_id = r.applies_to_leg_id))
     WHERE r.tenant_id = $1 AND r.id = $2`,
};

const subjectTable: Record<InterfaceUsageSubject['kind'], string> = {
  definition: 'interface_shared_legs', configuration: 'interface_shared_configs', deployment: 'app_instances',
  connection: 'connections', mapping_rule: 'interface_mapping_rules',
};

const referenceKinds = ['binding', 'interface_instance', 'interface', 'interface_leg', 'shared_config', 'connection_link'];

/** A leg can be empty in one path and used in another. Only absence from every usage makes it unused. */
function unused(key: 'interface_leg' | 'shared_config') {
  return `ARRAY(SELECT ${key} FROM refs WHERE ${key} IS NOT NULL AND binding IS NULL
                EXCEPT SELECT ${key} FROM refs WHERE binding IS NOT NULL ORDER BY 1) AS unused_${key}_ids`;
}

const sorted = (ids: Array<string | null>) => [...new Set(ids.filter((id): id is string => !!id))].sort();

/**
 * The references of a definition: its legs and their usages, the instances with a usage of the interfaces of those legs,
 * its configurations; unused, a leg without usage and a configuration none of them uses. One table at a time by ids:
 * joined, a planner with stale statistics scans a whole table for each leg.
 */
async function readDefinitionImpact(mg: EntityManager, tenantId: string, id: string): Promise<InterfaceUsageImpact> {
  const legs: Array<{ id: string; interface_id: string }> = await mg.query(
    'SELECT l.id, l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = $2', [tenantId, id]);
  const interfaceOf = new Map(legs.map((leg) => [leg.id, leg.interface_id]));
  const bindings: Array<{ id: string; interface_instance_id: string; interface_leg_id: string; interface_id: string;
    shared_config_id: string | null }> = legs.length ? (await mg.query(
    `SELECT b.id, b.interface_instance_id, b.interface_leg_id, b.interface_id, b.shared_config_id
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_leg_id = ANY($2::uuid[])`, [tenantId, [...interfaceOf.keys()]],
  )).filter((row: { interface_leg_id: string; interface_id: string }) => interfaceOf.get(row.interface_leg_id) === row.interface_id) : [];
  const interfaceIds = sorted(legs.map((leg) => leg.interface_id));
  const instances: string[] = interfaceIds.length ? (await mg.query(
    `SELECT p.id FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])
       AND EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id=p.tenant_id AND l.interface_id=p.interface_id AND l.shared_leg_id=$3
         AND NOT EXISTS (SELECT 1 FROM interface_instance_exclusions e WHERE e.tenant_id=p.tenant_id
           AND e.interface_instance_id=p.id AND e.interface_leg_id=l.id))`, [tenantId, interfaceIds, id],
  )).map((row: { id: string }) => row.id) : [];
  const used: string[] = instances.length ? (await mg.query(
    'SELECT DISTINCT b.interface_instance_id AS id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = ANY($2::uuid[])',
    [tenantId, instances])).map((row: { id: string }) => row.id) : [];
  const configs: string[] = (await mg.query(`SELECT c.id FROM interface_shared_configs c WHERE c.tenant_id = $1 AND c.shared_leg_id = $2
      AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = c.tenant_id AND b.shared_config_id = c.id)`,
    [tenantId, id])).map((row: { id: string }) => row.id);
  const bound = new Set(bindings.map((row) => row.interface_leg_id));
  return {
    binding_ids: sorted(bindings.map((row) => row.id)),
    interface_instance_ids: sorted([...bindings.map((row) => row.interface_instance_id), ...used]),
    interface_ids: interfaceIds,
    interface_leg_ids: sorted(legs.map((leg) => leg.id)),
    shared_config_ids: sorted([...bindings.map((row) => row.shared_config_id), ...configs]),
    connection_link_ids: [],
    unused_interface_leg_ids: sorted(legs.filter((leg) => !bound.has(leg.id)).map((leg) => leg.id)),
    unused_shared_config_ids: sorted(configs),
  };
}

/** The same unfiltered scope can be read again under the writer's locks. */
export async function readInterfaceUsageImpact(
  mg: EntityManager, tenantId: string, subject: InterfaceUsageSubject, access: InterfaceImpactAccess,
): Promise<InterfaceUsageImpact> {
  if (!Object.hasOwn(subjectTable, subject.kind)) throw new BadRequestException('Invalid usage subject');
  const level = access.requiredLevel ?? 'reader';
  const caller = { manager: mg, tenantId, userId: access.userId, isAdmin: access.isAdmin };
  const [scope] = await mg.query('SELECT app_current_tenant() AS tenant_id');
  if (access.tenantId !== tenantId || scope.tenant_id !== tenantId || !isScopeUserId(access.userId) || !hasLevel(access, 'applications', level)
      || await resolveBusinessContributorScopeForUser(caller, 'applications', level)) {
    throw moduleRightRequired('applications', level);
  }
  if (subject.kind === 'connection' && (!hasLevel(access, 'infrastructure', 'reader')
      || await resolveBusinessContributorScopeForUser(caller, 'infrastructure', 'reader'))) {
    throw moduleRightRequired('infrastructure', 'reader');
  }
  const [found] = await mg.query(`SELECT 1 FROM ${subjectTable[subject.kind]} WHERE tenant_id = $1 AND id = $2`, [tenantId, subject.id]);
  if (!found) throw new NotFoundException('Interface usage subject not found');
  const [impact]: InterfaceUsageImpact[] = subject.kind === 'definition' ? [await readDefinitionImpact(mg, tenantId, subject.id)] : await mg.query(
    `WITH refs(${referenceKinds.join(', ')}) AS (
       ${impactQuery[subject.kind]}
     )
     SELECT ${referenceKinds.map((key) => `COALESCE(array_agg(DISTINCT ${key} ORDER BY ${key})
                FILTER (WHERE ${key} IS NOT NULL), '{}'::uuid[]) AS ${key}_ids`).join(', ')},
            ${unused('interface_leg')}, ${unused('shared_config')}
       FROM refs`,
    [tenantId, subject.id],
  );
  if (access.covers && access.covers(impact) !== true) throw moduleRightRequired('applications', level);
  return impact;
}
