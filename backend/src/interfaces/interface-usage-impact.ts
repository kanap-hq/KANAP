import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { isScopeUserId, resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { moduleRightRequired } from '../auth/module-right-required';
import type { TenantRequest } from '../common/decorators/tenant.decorator';
import { hasLevel } from '../common/relations/relations-access';

export type InterfaceUsageSubject = {
  kind: 'deployment' | 'connection' | 'mapping_rule';
  id: string;
};

export type InterfaceUsageImpact = {
  binding_ids: string[];
  interface_instance_ids: string[];
  interface_ids: string[];
  interface_leg_ids: string[];
  unused_interface_leg_ids: string[];
  connection_link_ids: string[];
};

export type InterfaceImpactAccess = Pick<TenantRequest, 'tenantId' | 'userId' | 'permissions' | 'isAdmin'> & {
  requiredLevel?: 'reader' | 'member' | 'admin';
};

// Direct references only. In particular, keep an empty local leg
// without picking up the other cells of its path.
const impactQuery: Record<InterfaceUsageSubject['kind'], string> = {
  deployment: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, NULL::uuid
      FROM interface_bindings b
     WHERE b.tenant_id = $1 AND ($2 IN (b.source_instance_id, b.target_instance_id) OR b.id IN (
       SELECT c.binding_id FROM interface_jobs j JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
        WHERE j.tenant_id = $1 AND j.runner_instance_id = $2))`,
  connection: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, x.id
      FROM connections c
      JOIN interface_connection_links x ON x.tenant_id = c.tenant_id AND x.connection_id = c.id
      JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.id = x.interface_binding_id
     WHERE c.tenant_id = $1 AND c.id = $2`,
  mapping_rule: `
    SELECT b.id, b.interface_instance_id, r.interface_id, coalesce(f.leg_id, b.interface_leg_id, r.applies_to_leg_id), NULL::uuid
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
  deployment: 'app_instances',
  connection: 'connections', mapping_rule: 'interface_mapping_rules',
};

const referenceKinds = ['binding', 'interface_instance', 'interface', 'interface_leg', 'connection_link'];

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
  // A leg can be empty in one path and used in another. Only absence from every usage makes it unused.
  const [impact]: InterfaceUsageImpact[] = await mg.query(
    `WITH refs(${referenceKinds.join(', ')}) AS (
       ${impactQuery[subject.kind]}
     )
     SELECT ${referenceKinds.map((key) => `COALESCE(array_agg(DISTINCT ${key} ORDER BY ${key})
                FILTER (WHERE ${key} IS NOT NULL), '{}'::uuid[]) AS ${key}_ids`).join(', ')},
            ARRAY(SELECT interface_leg FROM refs WHERE interface_leg IS NOT NULL AND binding IS NULL
                  EXCEPT SELECT interface_leg FROM refs WHERE binding IS NOT NULL ORDER BY 1) AS unused_interface_leg_ids
       FROM refs`,
    [tenantId, subject.id],
  );
  return impact;
}
