import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  bindingEnvironments, environmentGaps, type EnvironmentGap, type PathBinding, type PathBindingEnvironments, type PathDeployment,
} from '../interface-bindings/interface-path-rule';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';

/** A binding that uses the deployment, with its ends' environments before and after the change. */
export type DeploymentEnvironmentUsage = {
  interface_binding_id: string;
  interface_id: string;
  interface_instance_id: string;
  /** The attachment of the binding's flow: it does not change. */
  environment: string;
  before: PathBindingEnvironments;
  after: PathBindingEnvironments;
  /** The gap between environments the change creates, changes or removes on this binding. */
  gap: EnvironmentGap['change'] | null;
};
type BindingRow = { id: string; interface_id: string; interface_instance_id: string; environment: string; interface_leg_id: string;
  source_instance_id: string; target_instance_id: string; updated_at: Date };
export type DeploymentRow = Record<string, unknown> & { id: string; application_id: string; environment: string; name: string | null };

const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });

/**
 * The locks of a deployment's environment change, in the order of every interface write (tenant, the
 * deployment's application, the deployment, then the INTs of its usages, their flows,
 * their bindings), and the state read under them. Null: no such deployment.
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
                   WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY 1)::text[] AS interface_ids`,
    [tenantId, deploymentId],
  );
  const parents = await lockInterfaceInstances(mg, tenantId, named.interface_ids, { lockLinks: false, occurrences: true });
  const bindings: BindingRow[] = await mg.query(
    `SELECT id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, updated_at
       FROM interface_bindings WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY id`,
    [tenantId, deploymentId],
  );
  if (bindings.some((row) => !parents.interfaceIds.has(row.interface_id))) throw retry();
  const ends = [...new Set(bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id]))];
  const deployments: PathDeployment[] = await mg.query(
    'SELECT id, application_id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ends],
  );
  const links: Array<{ id: string }> = bindings.length ? await mg.query(
    'SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[]) ORDER BY id',
    [tenantId, bindings.map((row) => row.id)],
  ) : [];
  return { deployment, bindings, deployments: new Map(deployments.map((row) => [row.id, row])), links };
}
export type DeploymentEnvironmentState = NonNullable<Awaited<ReturnType<typeof lockDeploymentEnvironmentChange>>>;

/** The usages of the deployment, before and after it moves to `environment`; nothing else changes. */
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
      environment: row.environment,
      before: bindingEnvironments(row.environment, path(row, false)), after: bindingEnvironments(row.environment, path(row, true)),
      gap: gaps.gaps[0]?.change ?? null,
    };
  });
  return { usages };
}
