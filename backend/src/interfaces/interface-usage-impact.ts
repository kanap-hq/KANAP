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
const impactQuery: Record<InterfaceUsageSubject['kind'], string> = {
  definition: `
    SELECT b.id, b.interface_instance_id, l.interface_id, l.id, b.shared_config_id, NULL::uuid
      FROM interface_legs l
      LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id
                                    AND b.interface_id = l.interface_id
     WHERE l.tenant_id = $1 AND l.shared_leg_id = $2
    UNION ALL
    SELECT NULL, p.id, l.interface_id, l.id, NULL, NULL
      FROM interface_legs l
      JOIN interface_instances p ON p.tenant_id = l.tenant_id AND p.interface_id = l.interface_id
     WHERE l.tenant_id = $1 AND l.shared_leg_id = $2
       AND EXISTS (SELECT 1 FROM interface_bindings b
                    WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id)
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, c.id, NULL
      FROM interface_shared_configs c WHERE c.tenant_id = $1 AND c.shared_leg_id = $2`,
  configuration: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, c.id, NULL::uuid
      FROM interface_shared_configs c
      LEFT JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.shared_config_id = c.id
     WHERE c.tenant_id = $1 AND c.id = $2`,
  deployment: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, b.shared_config_id, NULL::uuid
      FROM app_instances d
      JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id)
     WHERE d.tenant_id = $1 AND d.id = $2
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, c.id, NULL
      FROM interface_shared_configs c
     WHERE c.tenant_id = $1 AND (c.source_instance_id = $2 OR c.target_instance_id = $2)`,
  connection: `
    SELECT b.id, b.interface_instance_id, b.interface_id, b.interface_leg_id, x.shared_config_id, x.id
      FROM connections c
      JOIN interface_connection_links x ON x.tenant_id = c.tenant_id AND x.connection_id = c.id
      LEFT JOIN interface_bindings b ON b.tenant_id = x.tenant_id
        AND (b.id = x.interface_binding_id OR b.shared_config_id = x.shared_config_id)
     WHERE c.tenant_id = $1 AND c.id = $2`,
  mapping_rule: `
    SELECT b.id, b.interface_instance_id, r.interface_id, COALESCE(b.interface_leg_id, r.applies_to_leg_id), b.shared_config_id, NULL::uuid
      FROM interface_mapping_rules r
      LEFT JOIN interface_bindings b ON b.tenant_id = r.tenant_id AND b.interface_id = r.interface_id
       AND (r.applies_to_leg_id IS NULL OR r.applies_to_leg_id = b.interface_leg_id)
       AND (COALESCE(cardinality(r.environment_scope), 0) = 0 OR b.environment = ANY(r.environment_scope))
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
  const [impact]: InterfaceUsageImpact[] = await mg.query(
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
