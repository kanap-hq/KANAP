import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { groupBy, readDeliveryRoutes } from '../interfaces/interface-deliveries';
import { readExclusions } from './interface-instance-scope';
import { readMappingRuleScopes } from '../interfaces/interface-mapping-scope';
import { treatmentFields, treatmentOutput, withholdServer } from '../interfaces/interface-treatment';
import { effectiveBindingValue, effectiveLegValue } from '../interfaces/interface-usage-read';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { readBindingSources } from './interface-delivery-paths';

/** What a job is and how it runs, apart from its status. */
const ownerFields = [
  'source_endpoint', 'target_endpoint', 'authentication_mode', 'trigger_details', 'env_job_name', 'monitoring_url', 'env_notes',
  'integration_tool_application_id', ...treatmentFields,
] as const;
type OwnerValues = Record<typeof ownerFields[number], string | null>;
export const ownerValues = (row: Record<string, unknown>) =>
  Object.fromEntries(ownerFields.map(field => [field, row[field] ?? null])) as OwnerValues;

export const treatmentChanged = () => new ConflictException({
  code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The treatment changed. Check the preview again.',
});
/** The request can narrow a user's rights. Re-read grants too, including after any wait for locks.
 * Applications access covers all INTs or none. Infrastructure is an independent read permission. */
export async function treatmentAccess(mg: EntityManager, actor: InterfaceUsageReader, write: boolean, admin = false) {
  if (write && !mg.queryRunner?.isTransactionActive) throw new Error('Treatment commands require a transaction.');
  await assertInterfaceUsageReader(mg, actor);
  const [rights] = await mg.query(`
    SELECT bool_or(lower(r.role_name) = 'administrator') AS admin,
      bool_or(p.resource = 'applications' AND lower(trim(r.role_name)) <> 'business contributor' AND p.level = ANY($3::text[])) AS applications,
      bool_or(p.resource = 'infrastructure' AND lower(trim(r.role_name)) <> 'business contributor' AND p.level IN ('reader','contributor','member','admin')) AS infrastructure
    FROM users u JOIN roles r ON r.tenant_id = u.tenant_id AND (r.id = u.role_id OR EXISTS (
      SELECT 1 FROM user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_id = r.id))
    LEFT JOIN role_permissions p ON p.tenant_id = r.tenant_id AND p.role_id = r.id
    WHERE u.tenant_id = $1 AND u.id = $2 AND u.status = 'enabled'`,
  [actor.tenantId, actor.userId, admin ? ['admin'] : write ? ['member', 'admin'] : ['reader', 'contributor', 'member', 'admin']]);
  const level = admin ? 'admin' : write ? 'member' : 'reader';
  if (!(rights.admin || rights.applications) || !hasLevel(actor, 'applications', level)) throw moduleRightRequired('applications', level);
  return !!(rights.admin || rights.infrastructure) && (await readCrossReadAccess(mg, actor)).infrastructure;
}

type Origin = {
  id: string; interface_id: string; interface_leg_id: string; interface_instance_id: string;
  interface_name: string; interface_reference: string | null; instance_name: string | null;
  environment: string; status: string | null; leg_label: string | null;
};
/** Where a job runs, named for the screens. A server is only named to a person who reads the infrastructure. */
export type JobRunner =
  | { kind: 'deployment'; application_name: string; name: string | null; environment: string }
  | { kind: 'server'; name: string; asset_reference: string | null }
  | { kind: 'server'; withheld: true };
type Owner = Omit<OwnerValues, 'job_runner_asset_id'> & {
  job_runner_asset_id?: string | null; job_runner_withheld?: true;
  source_instance_id: string; target_instance_id: string; leg_type: string;
  runner: JobRunner | null;
  source_binding_id: string;
};
type NetworkLink = { id: string; interface_binding_id: string; connection_id: string; notes: string | null; connection_reference: string | null; name: string };
export type Treatment = Owner & { usages: Origin[]; connections: NetworkLink[] | null };

/** The jobs of these usages, one per usage, each with the usage it serves. */
export async function readTreatments(mg: EntityManager, tenant: string, bindings: readonly string[], network: boolean): Promise<Treatment[]> {
  const rows = await mg.query<Array<Owner & Origin & { data_format: string; job_name: string | null }>>(`
    SELECT b.id, b.interface_id, b.interface_instance_id, b.interface_leg_id, b.environment, b.status,
           b.source_instance_id, b.target_instance_id, l.leg_type, l.flow_label AS leg_label,
           i.interface_reference, i.name AS interface_name, inst.name AS instance_name,
           CASE WHEN runner.id IS NOT NULL THEN jsonb_build_object('kind', 'deployment', 'application_name', app.name,
             'name', runner.name, 'environment', runner.environment)
             WHEN server.id IS NOT NULL THEN jsonb_build_object('kind', 'server', 'name', server.name,
             'asset_reference', server.asset_reference) END AS runner,
           ${effectiveLegValue('job_name')} AS job_name, ${effectiveLegValue('data_format')} AS data_format,
           ${ownerFields.map(field => effectiveBindingValue(field) + ' AS ' + field).join(', ')}
      FROM interface_bindings b
      JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
      JOIN interface_instances inst ON inst.tenant_id = b.tenant_id AND inst.id = b.interface_instance_id
      JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      LEFT JOIN app_instances runner ON runner.tenant_id = b.tenant_id AND runner.id = ${effectiveBindingValue('job_runner_instance_id')}
      LEFT JOIN applications app ON app.tenant_id = b.tenant_id AND app.id = runner.application_id
      LEFT JOIN assets server ON server.tenant_id = b.tenant_id AND server.id = ${effectiveBindingValue('job_runner_asset_id')}
     WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[])
     ORDER BY i.interface_reference, inst.environment, inst.id, b.id`, [tenant, bindings]);
  const result = rows.map((row): Treatment => {
    const { id, interface_id, interface_instance_id, interface_leg_id, interface_reference, interface_name, instance_name, leg_label, environment, status } = row;
    const output = treatmentOutput(row, row);
    return {
      ...ownerValues(row), runner: row.runner, produced_format: output.data_format, env_job_name: output.effective_job_name,
      source_instance_id: row.source_instance_id, target_instance_id: row.target_instance_id, leg_type: row.leg_type, source_binding_id: id,
      usages: [{ id, interface_id, interface_instance_id, interface_leg_id, interface_reference, interface_name, instance_name, leg_label, environment, status }],
      connections: [],
    };
  });
  if (!network) return result.map(withheldTreatment);
  if (result.length) {
    const links = await mg.query<NetworkLink[]>(`
      SELECT l.id, l.interface_binding_id, l.connection_id, l.notes, c.name, c.connection_reference
        FROM interface_connection_links l JOIN connections c ON c.tenant_id = l.tenant_id AND c.id = l.connection_id
       WHERE l.tenant_id = $1 AND l.interface_binding_id = ANY($2::uuid[])
       ORDER BY l.id`, [tenant, result.map(r => r.source_binding_id)]);
    const index = groupBy(links, l => l.interface_binding_id);
    for (const item of result) item.connections = index.get(item.source_binding_id) ?? [];
  }
  return result;
}

/** A treatment as a person without the right to read the infrastructure sees it. */
export function withheldTreatment(owner: Treatment): Treatment {
  return { ...withholdServer(owner, false), runner: owner.job_runner_asset_id ? { kind: 'server', withheld: true } : owner.runner, connections: null };
}

/** Never put hidden names, link ids or counts in an effect, even on a failed confirmation. */
export function requireNetworkAccess(network: boolean, linked: boolean) {
  if (!network && linked) throw moduleRightRequired('infrastructure', 'reader');
}

/** Deleting a usage deletes its network links. A server is held to the same right. */
export async function requireLinkScope(
  mg: EntityManager, reader: InterfaceUsageReader, ids: string[], scope: 'interface_id' | 'id', admin = false,
) {
  const network = await treatmentAccess(mg, reader, true, admin);
  if (!network) requireNetworkAccess(false, await usesNetwork(mg, reader.tenantId, ids, scope));
}

/** Whether these usages name a network link or a server. */
export async function usesNetwork(mg: EntityManager, tenant: string, ids: string[], scope: 'interface_id' | 'id'): Promise<boolean> {
  const rows = await mg.query(`SELECT 1 FROM interface_bindings b
    WHERE b.tenant_id=$1 AND b.${scope}=ANY($2::uuid[]) AND (b.job_runner_asset_id IS NOT NULL
      OR EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id=b.tenant_id
        AND l.interface_binding_id=b.id)) LIMIT 1`, [tenant, ids]);
  return rows.length > 0;
}

export async function treatmentScope(mg: EntityManager, tenant: string, ids: string[]) {
  const routes = await readDeliveryRoutes(mg, tenant, ids);
  return {
    proofs: routes.proofs, messageLinks: routes.messageLinks,
    declarations: routes.declarations.sort((a, b) => a.output_leg_id.localeCompare(b.output_leg_id) || a.input_leg_id.localeCompare(b.input_leg_id)),
    steps: routes.steps.sort((a, b) => a.output_leg_id.localeCompare(b.output_leg_id) || a.position - b.position),
    exclusions: await readExclusions(mg, tenant, ids),
    choices: await readBindingSources(mg, tenant, ids),
    rules: await readMappingRuleScopes(mg, tenant, ids),
    // Keep PostgreSQL precision. A Date alone can miss two edits in the same millisecond.
    versions: await mg.query(`
      SELECT b.id, b.updated_at::text AS usage, p.updated_at::text AS instance, l.updated_at::text AS leg,
             s.updated_at::text AS source, t.updated_at::text AS target, coalesce(runner.updated_at, server.updated_at)::text AS executor
        FROM interface_bindings b
        JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
        JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
        JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
        LEFT JOIN app_instances runner ON runner.tenant_id = b.tenant_id AND runner.id = ${effectiveBindingValue('job_runner_instance_id')}
        LEFT JOIN assets server ON server.tenant_id = b.tenant_id AND server.id = ${effectiveBindingValue('job_runner_asset_id')}
       WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) ORDER BY b.id`, [tenant, ids]),
  };
}
