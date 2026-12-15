import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  bindingEnvironments, environmentGaps, type EnvironmentGap, type PathBinding, type PathBindingEnvironments, type PathDeployment,
} from '../interface-bindings/interface-path-rule';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import type { InterfaceSharedConfig } from '../interfaces/interface-shared-config.entity';

/**
 * Whether a deployment's environment change meets a form of the interface model that the public write
 * cannot carry by moving bindings: a binding of the deployment attached elsewhere than the deployment's
 * environment and than the destination (a deployment that joins its binding's attachment leaves the
 * binding as it is), a binding whose other end is outside its attachment (whatever the destination), a
 * binding on a shared configuration, a shared configuration that names the deployment (used or not), an
 * interface with several flows in the destination, or a binding that would move while its flow, or the
 * destination's flow of its interface, is named or restricted to companies. Read under the caller's lock
 * of the deployment.
 */
export async function deploymentEnvironmentNeedsPreview(mg: EntityManager, tenantId: string, deploymentId: string, environment: string): Promise<boolean> {
  const [row] = await mg.query(
    `SELECT EXISTS (
       SELECT 1 FROM interface_bindings b
         JOIN app_instances d ON d.tenant_id = b.tenant_id AND d.id = $2
         JOIN app_instances o ON o.tenant_id = b.tenant_id
                             AND o.id = CASE WHEN b.source_instance_id = $2 THEN b.target_instance_id ELSE b.source_instance_id END
        WHERE b.tenant_id = $1 AND (b.source_instance_id = $2 OR b.target_instance_id = $2)
          AND (b.shared_config_id IS NOT NULL OR (d.environment <> b.environment AND b.environment <> $3)
               OR (o.id <> $2 AND o.environment <> b.environment)
               OR (SELECT count(*) FROM interface_instances p
                    WHERE p.tenant_id = b.tenant_id AND p.interface_id = b.interface_id AND p.environment = $3) > 1
               OR (b.environment <> $3 AND EXISTS (
                    SELECT 1 FROM interface_instances p
                     WHERE p.tenant_id = b.tenant_id
                       AND (p.id = b.interface_instance_id OR (p.interface_id = b.interface_id AND p.environment = $3))
                       AND (p.name IS NOT NULL OR EXISTS (SELECT 1 FROM interface_instance_companies r
                                                           WHERE r.tenant_id = p.tenant_id AND r.interface_instance_id = p.id)))))
     ) OR EXISTS (
       SELECT 1 FROM interface_shared_configs c WHERE c.tenant_id = $1 AND (c.source_instance_id = $2 OR c.target_instance_id = $2)
     ) AS needed`,
    [tenantId, deploymentId, environment],
  );
  return row.needed === true;
}

/** A binding that uses the deployment (private or on a shared configuration), with its ends' environments before and after the change. */
export type DeploymentEnvironmentUsage = {
  interface_binding_id: string;
  interface_id: string;
  interface_instance_id: string | null;
  /** The attachment of the binding's flow: it does not change. */
  environment: string;
  shared_config_id: string | null;
  before: PathBindingEnvironments;
  after: PathBindingEnvironments;
  /** The gap between environments the change creates, changes or removes on this binding. */
  gap: EnvironmentGap['change'] | null;
};
export type DeploymentEnvironmentConfiguration = {
  id: string; shared_leg_id: string; source_instance_id: string; target_instance_id: string;
  /** The environments of its source and target, before and after. */
  environments: { before: Array<string | null>; after: Array<string | null> };
  usage_count: number;
};
type BindingRow = { id: string; interface_id: string; interface_instance_id: string | null; environment: string; interface_leg_id: string;
  shared_config_id: string | null; source_instance_id: string; target_instance_id: string; updated_at: Date };
export type DeploymentRow = Record<string, unknown> & { id: string; application_id: string; environment: string; name: string | null };

const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });

/**
 * The locks of a deployment's environment change, in the order of every interface write (tenant, the
 * deployment's application, the deployment, then the INTs of its usages, their flows, the shared
 * configurations that name it, their bindings), and the state read under them. Null: no such deployment.
 * No writer adds a usage of the deployment without locking it, so the usages read after its lock are settled.
 */
export async function lockDeploymentEnvironmentChange(mg: EntityManager, tenantId: string, deploymentId: string) {
  await mg.query('SELECT id FROM tenants WHERE id = $1 FOR SHARE', [tenantId]);
  const [found] = await mg.query('SELECT application_id FROM app_instances WHERE tenant_id = $1 AND id = $2', [tenantId, deploymentId]);
  if (!found) return null;
  await mg.query('SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE', [tenantId, found.application_id]);
  const [deployment]: DeploymentRow[] = await mg.query('SELECT * FROM app_instances WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, deploymentId]);
  if (!deployment) return null;
  if (deployment.application_id !== found.application_id) throw retry();
  const [named] = await mg.query(
    `SELECT ARRAY(SELECT DISTINCT interface_id FROM interface_bindings
                   WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY 1)::text[] AS interface_ids,
            ARRAY(SELECT id FROM interface_shared_configs
                   WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY 1)::text[] AS config_ids`,
    [tenantId, deploymentId],
  );
  // A user of these configurations outside the INTs read here answers 409 `retry`.
  const parents = await lockInterfaceInstances(mg, tenantId, named.interface_ids, { lockLinks: false, sharing: { sharedLegIds: [], sharedConfigIds: named.config_ids } });
  const configurations: InterfaceSharedConfig[] = parents.sharing?.configurations ?? [];
  const bindings: BindingRow[] = await mg.query(
    `SELECT id, interface_id, interface_instance_id, environment, interface_leg_id, shared_config_id, source_instance_id, target_instance_id, updated_at
       FROM interface_bindings WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY id`,
    [tenantId, deploymentId],
  );
  if (bindings.some((row) => !parents.interfaceIds.has(row.interface_id)) || configurations.length !== named.config_ids.length) throw retry();
  const ends = [...new Set([...bindings, ...configurations].flatMap((row) => [row.source_instance_id, row.target_instance_id]))];
  const deployments: PathDeployment[] = await mg.query(
    'SELECT id, application_id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ends],
  );
  const links: Array<{ id: string }> = bindings.length || configurations.length ? await mg.query(
    `SELECT id FROM interface_connection_links WHERE tenant_id = $1
        AND (interface_binding_id = ANY($2::uuid[]) OR shared_config_id = ANY($3::uuid[])) ORDER BY id`,
    [tenantId, bindings.map((row) => row.id), configurations.map((row) => row.id)],
  ) : [];
  return { deployment, bindings, configurations, deployments: new Map(deployments.map((row) => [row.id, row])), links };
}
export type DeploymentEnvironmentState = NonNullable<Awaited<ReturnType<typeof lockDeploymentEnvironmentChange>>>;

/** The usages and configurations of the deployment, before and after it moves to `environment`; nothing else changes. */
export function deploymentEnvironmentEffect(state: DeploymentEnvironmentState, environment: string) {
  const at = (id: string, moved: boolean): PathDeployment => {
    const row = state.deployments.get(id) ?? { id, application_id: null, environment: null };
    return moved && id === state.deployment.id ? { ...row, environment } : row;
  };
  const path = (row: BindingRow, moved: boolean): PathBinding => ({
    id: row.id, interface_leg_id: row.interface_leg_id, source: at(row.source_instance_id, moved), target: at(row.target_instance_id, moved),
  });
  const usages: DeploymentEnvironmentUsage[] = state.bindings.map((row) => {
    const gaps = environmentGaps({ environment: row.environment, bindings: [path(row, false)] }, { environment: row.environment, bindings: [path(row, true)] });
    return {
      interface_binding_id: row.id, interface_id: row.interface_id, interface_instance_id: row.interface_instance_id,
      environment: row.environment, shared_config_id: row.shared_config_id,
      before: bindingEnvironments(row.environment, path(row, false)), after: bindingEnvironments(row.environment, path(row, true)),
      gap: gaps.gaps[0]?.change ?? null,
    };
  });
  const configurations: DeploymentEnvironmentConfiguration[] = state.configurations.map((row) => ({
    id: row.id, shared_leg_id: row.shared_leg_id, source_instance_id: row.source_instance_id, target_instance_id: row.target_instance_id,
    environments: {
      before: [at(row.source_instance_id, false).environment, at(row.target_instance_id, false).environment],
      after: [at(row.source_instance_id, true).environment, at(row.target_instance_id, true).environment],
    },
    usage_count: state.bindings.filter((binding) => binding.shared_config_id === row.id).length,
  }));
  return { usages, configurations };
}
