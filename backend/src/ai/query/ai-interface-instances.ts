import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Features } from '../../config/features';
import {
  interfaceInstanceSelectionSql,
  parseInterfaceInstanceSelection,
  type InterfaceInstanceSelection,
  type InterfaceInstanceSelectionInput,
} from '../../interfaces/interface-instance-selection';
import type { SharedLegFilter } from '../../interfaces/interface-read-query';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiPolicyService } from '../ai-policy.service';
import type { AiFilterRepairSuggestion, AiInvalidFilterValue } from './ai-filter.types';
import { HALF_INTERFACE_FIELD, INTERFACE_INSTANCE_SELECTION_FIELDS } from './registries/interfaces.registry';

/** What a list of interfaces says of its counters, with the target model on. */
export const AI_INTERFACE_LIST_NOTE = 'Per interface, interface_instance_count counts the instances the filters keep, '
  + 'environment_count their distinct attachments (interface_instance_environments) and usage_count their links; '
  + 'shared_leg_count counts the half-interfaces its legs use. An interface without instance has 0 and stays listed '
  + 'unless an instance filter is given.';

/** What a group by attachment or used environment counts. */
export const AI_INTERFACE_GROUP_NOTE = 'count is the interfaces of each group, interface_instance_count their instances the filters keep: '
  + 'an interface with two Prod instances counts once in count and twice in interface_instance_count. An interface in several groups '
  + 'counts in each, and total counts it once. By used_environment, an instance counts in each environment it uses: '
  + 'filtered on qa, a QA instance through a Prod relay also shows under prod. The null group holds the interfaces without a kept '
  + 'instance, and by used_environment the instances without a known deployment.';

export type AiInterfaceTargetRead = {
  /** The list's filters without the instance selection, which is no column. */
  filters: Record<string, any>;
  options: { manager: EntityManager; usageReader: InterfaceUsageReader; interfaceInstanceSelection: InterfaceInstanceSelection; sharedLeg?: SharedLegFilter };
  /** What the half-interface's name found, when it names none or several. */
  half_interface_note?: string;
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
  const { rest, selection, sharedLeg, note } = await aiInterfaceInstanceSelection(context, filters);
  const access = await policy.effectiveAccess(context, context.manager);
  return {
    filters: rest,
    options: {
      manager: context.manager,
      usageReader: { tenantId: context.tenantId, userId: context.userId, ...access },
      interfaceInstanceSelection: selection,
      ...(sharedLeg ? { sharedLeg } : {}),
    },
    ...(note ? { half_interface_note: note } : {}),
  };
}

/** The single value of a selection field of adapted filters, null when it is absent, given several or blank. */
function single(model: any): string | null {
  const values = Array.isArray(model?.values) ? model.values : [];
  return values.length === 1 && values[0] != null && values[0] !== '' ? String(values[0]) : null;
}

/**
 * The selection filters the server would refuse (`parseInterfaceInstanceSelection`), as a filter refusal of the
 * tools: one value per field, an environment both asked and left out, a crossing between one environment and
 * itself. Null when none: the selection can be read.
 */
export function aiInterfaceSelectionRefusal(filters: Record<string, any> | undefined): {
  status: 'invalid_filter_value'; ignored: string[]; suggested_repairs: AiFilterRepairSuggestion[]; invalid_filter_values?: AiInvalidFilterValue[];
} | null {
  const given = (key: string) => filters?.[key] !== undefined;
  const repairs: AiFilterRepairSuggestion[] = INTERFACE_INSTANCE_SELECTION_FIELDS
    .filter((key) => given(key) && single(filters![key]) == null)
    .map((key) => ({ field: key, reason: `${key} takes one value. Nothing was searched: query once per value, or group_by environment or used_environment.` }));
  // One name, or null for the interfaces without a half-interface: a blank name is no value.
  const half: unknown[] | undefined = filters?.[HALF_INTERFACE_FIELD]?.values;
  if (given(HALF_INTERFACE_FIELD) && (half?.length !== 1 || (half[0] !== null && String(half[0]).trim() === ''))) {
    repairs.push({ field: HALF_INTERFACE_FIELD, reason: `${HALF_INTERFACE_FIELD} takes one value, a name or null for none. `
      + 'Nothing was searched: query once per value.' });
  }
  const same = (a: string, b: string) => given(a) && given(b) && single(filters![a]) != null && single(filters![a]) === single(filters![b]);
  if (same('environment', 'exclude_environment')) {
    repairs.push({ field: 'exclude_environment', reason: 'exclude_environment leaves out the environment asked in environment, so nothing could match. '
      + 'Nothing was searched: drop one of the two.' });
  }
  if (same('cross_source_environment', 'cross_target_environment')) {
    repairs.push({ field: 'cross_target_environment', reason: 'A crossing joins two different environments. '
      + 'Nothing was searched: name two environments, or use used_environment.' });
  }
  return repairs.length ? { status: 'invalid_filter_value', ignored: repairs.map((repair) => repair.field), suggested_repairs: repairs } : null;
}

/** No company: an id that names none, so a company the workspace does not hold matches nothing, as on `companies`. */
const NO_COMPANY = '00000000-0000-0000-0000-000000000000';

/**
 * The instance selection of adapted filters (checked by `aiInterfaceSelectionRefusal`), and the filters left for
 * the list's columns. The instance companies are named by name or COMP reference, read as ids in one statement.
 * The half-interface by its whole name, case ignored (every half-interface of that name, said in `note` with an unknown one), null for none.
 */
export async function aiInterfaceInstanceSelection(
  context: Pick<AiExecutionContextWithManager, 'manager' | 'tenantId'>, filters: Record<string, any> | undefined,
): Promise<{ rest: Record<string, any>; selection: InterfaceInstanceSelection; sharedLeg?: SharedLegFilter; note?: string }> {
  const rest: Record<string, any> = { ...(filters ?? {}) };
  const input: InterfaceInstanceSelectionInput = {};
  for (const key of INTERFACE_INSTANCE_SELECTION_FIELDS) {
    if (rest[key] === undefined) continue;
    const value = single(rest[key]);
    delete rest[key];
    if (value == null) throw new BadRequestException(`${key} takes one value.`);
    if (key !== 'interface_instance_companies') {
      input[key as keyof InterfaceInstanceSelectionInput] = value;
      continue;
    }
    const reference = /^COMP-?(\d+)$/i.exec(value.trim());
    const rows: Array<{ id: string }> = await context.manager.query(
      `SELECT id FROM companies WHERE tenant_id = $1 AND (name = $2 OR item_number = $3)`,
      [context.tenantId, value, reference ? Number(reference[1]) : null],
    );
    input.companies = rows.length ? rows.map((row) => row.id) : [NO_COMPANY];
  }
  const half = rest[HALF_INTERFACE_FIELD];
  delete rest[HALF_INTERFACE_FIELD];
  if (half === undefined) return { rest, selection: parseInterfaceInstanceSelection(input) };
  if (half?.values?.length !== 1 || (half.values[0] !== null && String(half.values[0]).trim() === '')) {
    throw new BadRequestException(`${HALF_INTERFACE_FIELD} takes one value, a name or null for none.`);
  }
  const name = half.values[0] === null ? null : String(half.values[0]);
  const named: Array<{ id: string; middleware: string | null; business: string | null }> = name === null ? [] : await context.manager.query(
    `SELECT sl.id::text AS id, ma.name AS middleware, ba.name AS business FROM interface_shared_legs sl
       LEFT JOIN applications ma ON ma.tenant_id = sl.tenant_id AND ma.id = sl.middleware_application_id
       LEFT JOIN applications ba ON ba.tenant_id = sl.tenant_id AND ba.id = sl.business_application_id
      WHERE sl.tenant_id = $1 AND lower(sl.name) = lower($2) ORDER BY lower(ma.name), lower(ba.name), sl.id`, [context.tenantId, name]);
  const note = name === null || named.length === 1 ? undefined : !named.length
    ? `${HALF_INTERFACE_FIELD} "${name}" names no half-interface: no interface is kept.`
    : `${HALF_INTERFACE_FIELD} "${name}" names ${named.length} half-interfaces (${named.slice(0, 5).map((row) => `through ${row.middleware} for ${row.business}`)
      .join('; ')}${named.length > 5 ? '; ...' : ''}): the interfaces of each are kept.`;
  return { rest, selection: parseInterfaceInstanceSelection(input), sharedLeg: name === null ? 'none' : named.map((row) => row.id), note };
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
