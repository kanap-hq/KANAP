import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { InterfaceEntity } from '../interfaces/interface.entity';
import { interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { interfaceLegRoles, readEffectiveLegs } from '../interfaces/interface-usage-read';
import { ENVIRONMENTS } from '../interfaces/services/interfaces-base.service';
import {
  bindingDeploymentChoices, type BindingDeploymentContext, type BindingSide, type DeploymentOption,
  type RuleInterface, type RuleWorld,
} from './binding-rule';

export type LegDeploymentContext = Omit<BindingDeploymentContext, 'from_role' | 'to_role'> & {
  interface_leg_id: string;
};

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
  if (!leg) throw interfaceQueryInvalid('interface_leg_id', 'The flow is not a flow of this interface.');
  const instanceId = context.interface_instance_id?.toLowerCase();
  if (instanceId != null && world.interfaceInstances.get(instanceId)?.interface_id !== intf.id) {
    throw interfaceQueryInvalid('interface_instance_id', 'The interface instance is not an instance of this interface.');
  }
  const roles = interfaceLegRoles[leg.leg_type];
  if (!roles || roles[0] !== leg.from_role || roles[1] !== leg.to_role
      || intf.integration_route_type !== (leg.leg_type === 'direct' ? 'direct' : 'via_middleware')) {
    throw new BadRequestException('Invalid interface flow roles');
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
    conflicts,
  };
}
