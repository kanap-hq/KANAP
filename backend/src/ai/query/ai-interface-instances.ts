import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Features } from '../../config/features';
import {
  interfaceInstanceSelectionSql,
  parseInterfaceInstanceSelection,
  type InterfaceInstanceSelection,
  type InterfaceInstanceSelectionInput,
} from '../../interfaces/interface-instance-selection';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiPolicyService } from '../ai-policy.service';
import { INTERFACE_INSTANCE_SELECTION_FIELDS } from './registries/interfaces.registry';

/** What a list of interfaces says of its counters, with the target model on. */
export const AI_INTERFACE_LIST_NOTE = 'Per interface, interface_instance_count counts the instances the filters keep, '
  + 'environment_count their distinct attachments (interface_instance_environments) and usage_count their links; '
  + 'shared_leg_count counts the half-interfaces its legs use. An interface without instance has 0 and stays listed '
  + 'unless an instance filter is given.';

/** What a group by attachment or used environment counts. */
export const AI_INTERFACE_GROUP_NOTE = 'count is the interfaces of each group, interface_instance_count their instances the filters keep: '
  + 'an interface with two Prod instances counts once in count and twice in interface_instance_count. An interface in several groups '
  + 'counts in each, and total counts it once. The null group holds the interfaces without a kept instance, and by used_environment '
  + 'the instances without a known deployment.';

export type AiInterfaceTargetRead = {
  /** The list's filters without the instance selection, which is no column. */
  filters: Record<string, any>;
  options: { manager: EntityManager; usageReader: InterfaceUsageReader; interfaceInstanceSelection: InterfaceInstanceSelection };
};

/**
 * The target projection's read of a list of interfaces: the person's rights as the service checks them, and the
 * instance selection taken out of the adapted filters (one value each). Null with the target model off: the list
 * reads today's projection.
 */
export async function aiInterfaceTargetRead(
  context: AiExecutionContextWithManager,
  policy: AiPolicyService | undefined,
  filters: Record<string, any> | undefined,
): Promise<AiInterfaceTargetRead | null> {
  if (!Features.INTERFACE_TARGET_MODEL) return null;
  if (!policy) throw new Error('AiPolicyService is needed to read the interface instances.');
  const { rest, selection } = aiInterfaceInstanceSelection(filters);
  const access = await policy.effectiveAccess(context, context.manager);
  return {
    filters: rest,
    options: {
      manager: context.manager,
      usageReader: { tenantId: context.tenantId, userId: context.userId, ...access },
      interfaceInstanceSelection: selection,
    },
  };
}

/** The instance selection of adapted filters (one value per field), and the filters left for the list's columns. */
export function aiInterfaceInstanceSelection(filters: Record<string, any> | undefined): { rest: Record<string, any>; selection: InterfaceInstanceSelection } {
  const rest: Record<string, any> = { ...(filters ?? {}) };
  const input: InterfaceInstanceSelectionInput = {};
  for (const key of INTERFACE_INSTANCE_SELECTION_FIELDS) {
    if (rest[key] === undefined) continue;
    const values = Array.isArray(rest[key]?.values) ? rest[key].values : [];
    delete rest[key];
    if (values.length !== 1) {
      throw new BadRequestException(`${key} takes one value: ask once per value, or group by environment or used_environment.`);
    }
    input[key as keyof InterfaceInstanceSelectionInput] = values[0];
  }
  return { rest, selection: parseInterfaceInstanceSelection(input) };
}

const byCatalog = (a: string, b: string) =>
  ((ENVIRONMENTS as readonly string[]).indexOf(a) >>> 0) - ((ENVIRONMENTS as readonly string[]).indexOf(b) >>> 0);

/** The attachments of the kept instances of `interfaceIds`, in the catalog's order: one statement for a page. */
export async function readKeptInstanceEnvironments(
  manager: EntityManager, tenantId: string, selection: InterfaceInstanceSelection, interfaceIds: string[],
): Promise<Map<string, string[]>> {
  if (!interfaceIds.length) return new Map();
  const params: unknown[] = [tenantId, interfaceIds];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const rows: Array<{ interface_id: string; environments: string[] }> = await manager.query(
    `SELECT kept.interface_id, array_agg(DISTINCT p.environment) AS environments
       FROM (${interfaceInstanceSelectionSql('$1', selection, bind, '$2')}) kept
       JOIN interface_instances p ON p.tenant_id = $1 AND p.id = kept.interface_instance_id
      GROUP BY kept.interface_id`,
    params,
  );
  return new Map(rows.map((row) => [row.interface_id, [...row.environments].sort(byCatalog)]));
}

/**
 * The interfaces `interfaceIds` grouped by the attachment of their kept instances (`environment`) or by the
 * environments those instances really use (`used_environment`, relays included, an unknown environment left out),
 * counting the distinct interfaces and instances of each group, in one statement.
 */
export async function aggregateInterfaceInstances(
  manager: EntityManager,
  tenantId: string,
  selection: InterfaceInstanceSelection,
  interfaceIds: string[],
  groupBy: 'environment' | 'used_environment',
): Promise<Array<{ key: string | null; count: number; interface_instance_count: number }>> {
  const params: unknown[] = [tenantId, interfaceIds];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const kept = interfaceInstanceSelectionSql('$1', selection, bind, '$2');
  const used = groupBy === 'used_environment'
    ? `LEFT JOIN LATERAL (SELECT DISTINCT e.environment
           FROM interface_bindings b
           LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
           LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
           CROSS JOIN LATERAL (VALUES (s.environment), (t.environment)) e(environment)
          WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id AND b.interface_id = p.interface_id
            AND b.environment = p.environment AND e.environment = ANY(${bind([...ENVIRONMENTS])}::text[])) u ON true`
    : '';
  const rows: Array<{ key: string | null; count: number; interface_instance_count: number }> = await manager.query(
    `SELECT ${groupBy === 'environment' ? 'p.environment' : 'u.environment'} AS key,
            count(DISTINCT i.id)::int AS count, count(DISTINCT p.id)::int AS interface_instance_count
       FROM interfaces i
       LEFT JOIN (${kept}) kept ON kept.interface_id = i.id
       LEFT JOIN interface_instances p ON p.tenant_id = i.tenant_id AND p.id = kept.interface_instance_id
       ${used}
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])
      GROUP BY 1
      ORDER BY count DESC, key ASC NULLS LAST`,
    params,
  );
  return rows.map((row) => ({ key: row.key, count: Number(row.count), interface_instance_count: Number(row.interface_instance_count) }));
}
