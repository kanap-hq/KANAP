import type { InterfaceImpactAccess } from '../interfaces/interface-usage-impact';
import { readTreatments, treatmentAccess } from './interface-treatment-reuse';
import { checkInterfacePath } from './interface-path-rule';
import { definitionCellBlockers } from './interface-sharing-rule';
import { planOccurrences } from './interface-occurrence-plan';
import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { InterfaceEntity } from '../interfaces/interface.entity';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { interfaceLegRoles, readEffectiveLegs, type EffectiveLeg } from '../interfaces/interface-usage-read';
import { ENVIRONMENTS } from '../interfaces/services/interfaces-base.service';
import {
  bindingBreaks, readRuleWorld, worldInterfaceCompanies, bindingDeploymentChoices, type BindingDeploymentContext, type BindingSide, type DeploymentOption,
  type RuleInterface, type RuleWorld,
} from './binding-rule';
import { formatsAgree } from '../interfaces/interface-treatment';

export type LegDeploymentContext = Omit<BindingDeploymentContext, 'from_role' | 'to_role'> & {
  interface_leg_id: string;
};

type ConfigurationChoice = {
  id: string;
  shared_leg_id: string;
  shared_leg_name: string;
  requires_definition: boolean;
  status: string;
  source_instance_id: string;
  target_instance_id: string;
  source_environment: string;
  target_environment: string;
  usage_count: number;
  interface_instance_count: number;
  interface_count: number;
  environments: string[];
};

/** A definition must fit the whole local leg, including private cells under other parents, except the cell the choice replaces. */
async function configurations(
  mg: EntityManager, intf: InterfaceEntity, leg: EffectiveLeg, world: RuleWorld,
  source: DeploymentOption[], target: DeploymentOption[], environment: string, interfaceInstanceId?: string,
): Promise<ConfigurationChoice[]> {
  if (!source.length || !target.length || (leg.leg_type !== 'extract' && leg.leg_type !== 'load')) return [];
  const extract = leg.leg_type === 'extract';
  const business = extract ? intf.source_application_id : intf.target_application_id;
  let middleware = leg.middleware_application_id;
  if (!leg.shared_leg_id) {
    for (const cell of world.bindings) {
      if (cell.interface_leg_id !== leg.id || (interfaceInstanceId && cell.interface_instance_id === interfaceInstanceId)) continue;
      const from = world.deployments.get(cell.source_instance_id);
      const to = world.deployments.get(cell.target_instance_id);
      const relay = (extract ? to : from)?.application_id;
      if (!relay || (middleware && middleware !== relay) || (extract ? from : to)?.application_id !== business) return [];
      middleware = relay;
    }
  }
  const rows: ConfigurationChoice[] = await mg.query(
    `SELECT c.id, d.id AS shared_leg_id, d.name AS shared_leg_name, $2::uuid IS NULL AS requires_definition,
            c.status, c.source_instance_id, c.target_instance_id,
            s.environment AS source_environment, t.environment AS target_environment,
            count(b.id)::int AS usage_count,
            count(DISTINCT b.interface_instance_id)::int AS interface_instance_count,
            count(DISTINCT b.interface_id)::int AS interface_count,
            COALESCE(array_agg(DISTINCT b.environment ORDER BY b.environment) FILTER (WHERE b.id IS NOT NULL),
                     '{}'::text[]) AS environments
       FROM interface_shared_legs d
       JOIN interface_shared_configs c ON c.tenant_id = d.tenant_id AND c.shared_leg_id = d.id
       JOIN app_instances s ON s.tenant_id = c.tenant_id AND s.id = c.source_instance_id
       JOIN app_instances t ON t.tenant_id = c.tenant_id AND t.id = c.target_instance_id
       JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.shared_config_id = c.id
      WHERE d.tenant_id = $1 AND ($2::uuid IS NULL OR d.id = $2) AND d.leg_type = $3
        AND d.business_application_id = $4 AND ($5::uuid IS NULL OR d.middleware_application_id = $5)
        AND d.middleware_application_id = ${extract ? 't' : 's'}.application_id
        AND s.id = ANY($6::uuid[]) AND t.id = ANY($7::uuid[])
        AND ('' IN (c.produced_format, d.data_format) OR c.produced_format = d.data_format)
        AND ($10 IN ('', c.produced_format) OR c.produced_format = '')
      GROUP BY c.id, d.id, s.id, t.id
      HAVING bool_or(b.interface_instance_id IS DISTINCT FROM $9::uuid)
      ORDER BY (s.environment = $8 AND t.environment = $8) DESC, d.name, c.id`,
    [intf.tenant_id, leg.shared_leg_id, leg.leg_type, business, middleware,
      source.map((d) => d.id), target.map((d) => d.id), environment, interfaceInstanceId ?? null, leg.data_format],
  );
  const order: readonly string[] = ENVIRONMENTS;
  const rank = (value: string) => order.includes(value) ? order.indexOf(value) : order.length;
  for (const row of rows) row.environments.sort((a, b) => rank(a) - rank(b));
  return rows;
}

export async function readLegDeploymentChoices(
  mg: EntityManager, intf: InterfaceEntity, world: RuleWorld, ruled: RuleInterface,
  middlewareIds: string[], context: LegDeploymentContext,
) {
  const { environment, source_environment, target_environment } = context;
  const known = (value: string) => ENVIRONMENTS.some((code) => code === value);
  if (!known(environment) || [source_environment, target_environment].some(
    (value) => value !== undefined && value !== 'all' && !known(value),
  )) throw new BadRequestException('Invalid environment');
  const legs = await readEffectiveLegs(mg, intf.tenant_id, [intf.id]);
  const leg = legs.find((row) => row.id === context.interface_leg_id?.toLowerCase());
  // The context names this interface's own leg and instance: another interface's is a malformed query.
  if (!leg) throw interfaceQueryInvalid('interface_leg_id', 'The leg is not a leg of this interface.');
  const instanceId = context.interface_instance_id?.toLowerCase();
  if (instanceId != null && world.interfaceInstances.get(instanceId)?.interface_id !== intf.id) {
    throw interfaceQueryInvalid('interface_instance_id', 'The interface instance is not an instance of this interface.');
  }
  const roles = interfaceLegRoles[leg.leg_type];
  if (!roles || roles[0] !== leg.from_role || roles[1] !== leg.to_role
      || intf.integration_route_type !== (leg.leg_type === 'direct' ? 'direct' : 'via_middleware')) {
    throw new BadRequestException('Invalid interface leg roles');
  }
  if (leg.shared_leg_id) {
    const business = leg.leg_type === 'extract' ? intf.source_application_id : intf.target_application_id;
    if (leg.business_application_id !== business) throw new BadRequestException('Incompatible shared leg');
    middlewareIds = middlewareIds.filter((id) => id === leg.middleware_application_id);
  }
  const choices = bindingDeploymentChoices(world, ruled, middlewareIds, {
    ...context, from_role: leg.from_role, to_role: leg.to_role,
  });

  // Only siblings of this cell constrain the relay. Without a transformation, the two ends meet directly.
  const interfaceInstanceId = context.interface_instance_id?.toLowerCase();
  const path = world.bindings.filter((b) => b.interface_instance_id === interfaceInstanceId);
  const step = (type: string) => path.find((b) => b.leg_type === type);
  const transform = step('transform');
  const previous = leg.leg_type === 'load' && transform ? transform : step('extract');
  const next = leg.leg_type === 'extract' && transform ? transform : step('load');
  const conflicts: Array<{ side: BindingSide; code: 'path_conflict' | 'no_deployment' }> = [];
  const applications: Array<{ id: string; name: string; sequential_id: string }> = await mg.query(
    `SELECT id, name, sequential_id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [intf.tenant_id, [intf.source_application_id, intf.target_application_id, ...middlewareIds]],
  );
  const names = new Map(applications.map((app) => [app.id, app]));
  function candidates(side: BindingSide, required?: string) {
    const options = choices[side].filter((d) => (!required || d.id === required) && names.has(d.application_id));
    if (!options.length) conflicts.push({ side, code: required ? 'path_conflict' : 'no_deployment' });
    return options.map((d) => ({
      ...d, application_name: names.get(d.application_id)!.name, application_reference: names.get(d.application_id)!.sequential_id,
    }));
  }
  const requiredSource = leg.from_role === 'middleware' ? previous?.target_instance_id : undefined;
  const requiredTarget = leg.to_role === 'middleware' ? next?.source_instance_id : undefined;
  const source = candidates('source', requiredSource);
  const target = candidates('target', requiredTarget);
  function suggestion(options: DeploymentOption[], suggested: string | null, filter?: string, required?: string) {
    const match = options.find((d) => d.id === (required ?? suggested));
    return match && (match.environment === environment || match.environment === filter) ? match.id : null;
  }
  return {
    environment, interface_leg_id: leg.id, from_role: leg.from_role, to_role: leg.to_role, source, target,
    suggested_source_deployment_id: suggestion(source, choices.suggested_source_deployment_id, source_environment, requiredSource),
    suggested_target_deployment_id: suggestion(target, choices.suggested_target_deployment_id, target_environment, requiredTarget),
    conflicts, configurations: await configurations(mg, intf, leg, world, source, target, environment, interfaceInstanceId),
  };
}

/** Isolated command clients choose the exact pair first. A private choice promotes only
 * that usage. A shared choice keeps all origins, regardless of the current filter. */
export async function readTreatmentChoices(
  mg: EntityManager, actor: InterfaceImpactAccess, input: {
    interface_id: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string;
    interface_instance_id?: string; company_ids?: string[];
  },
) {
  const network = await treatmentAccess(mg, actor, false);
  const { tenantId } = actor;
  const ids = [input.interface_id];
  const legs = await readEffectiveLegs(mg, tenantId, ids, true);
  const leg = legs.find(l => l.id === input.interface_leg_id);
  if (!leg) throw interfaceQueryInvalid('interface_leg_id', 'The leg is not a leg of this interface.');
  const [{ route, middleware_application_ids }] = await mg.query<Array<{ route: string; middleware_application_ids: string[] }>>(
    `SELECT i.integration_route_type AS route, ARRAY(SELECT m.application_id FROM interface_middleware_applications m
       WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY m.application_id) AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, input.interface_id]);
  const world = await readRuleWorld(mg, tenantId, ids, middleware_application_ids);
  const intf = world.interfaces.get(input.interface_id)!;
  const source = world.deployments.get(input.source_instance_id), target = world.deployments.get(input.target_instance_id);
  if (!source || !target) return [];
  const id = input.interface_instance_id ?? 'new';
  if (!input.interface_instance_id) {
    const restriction = input.company_ids ?? [];
    if (restriction.some(company => !worldInterfaceCompanies(world, intf).includes(company))) return [];
    world.interfaceInstances.set(id, { id, interface_id: intf.id, environment: source.environment, restriction });
  }
  const instance = world.interfaceInstances.get(id);
  if (!instance) throw interfaceQueryInvalid('interface_instance_id', 'The instance is not an instance of this interface.');
  const cell = { id: 'new', interface_leg_id: leg.id, source, target };
  const before = {
    intf: { ...intf, route, middleware_application_ids }, legs, environment: instance.environment,
    bindings: world.bindings.filter(b => b.interface_instance_id === id).map(b => ({
      id: b.id, interface_leg_id: b.interface_leg_id,
      source: world.deployments.get(b.source_instance_id)!, target: world.deployments.get(b.target_instance_id)!,
    })),
  };
  const after = { ...before, bindings: [...before.bindings, cell] };
  const occurrences = await planOccurrences(mg, tenantId, input.interface_instance_id, before, after, { sources: [] });
  const checked = checkInterfacePath({ ...after, occurrences: occurrences.after });
  if (checked.refusals.some(r => r.binding_id === cell.id || r.with_binding_id === cell.id)
    || definitionCellBlockers(after.intf, [leg], [cell]).length
    || bindingBreaks(world, { ...leg, ...input, id: 'new', environment: instance.environment, interface_instance_id: id }).length) return [];
  const owners = await readTreatments(mg, tenantId, { source: source.id, target: target.id, role: leg.leg_type }, network);
  return owners.filter(owner => formatsAgree(owner.produced_format, leg.data_format) && !owner.usages.some(u => u.interface_instance_id === id));
}
