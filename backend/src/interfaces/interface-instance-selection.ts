import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { interfaceInstanceCompaniesSql } from '../interface-bindings/interface-instance-companies';
import { ENVIRONMENTS, type EnvironmentValue } from './services/interfaces-base.service';

/** The role of a usage end, as its local leg states it. */
export type InterfaceEndRole = 'source' | 'target' | 'middleware';
const END_ROLES: readonly InterfaceEndRole[] = ['source', 'target', 'middleware'];

/**
 * Which interface instances a list, the map or an application page keeps. Every condition holds on the same
 * instance, and a condition on one usage (crossing couple, end role) holds on the same usage.
 */
export type InterfaceInstanceSelection = {
  /** Attachment of the instance. Null keeps every attachment (absent or `all`). */
  environment: EnvironmentValue | null;
  /** One known deployment of a usage, relays included, is in this environment. */
  usedEnvironment: EnvironmentValue | null;
  excludeEnvironment: EnvironmentValue | null;
  /** One known deployment of a usage is outside the attachment. */
  outsideInterfaceInstanceEnvironment: boolean;
  /** One usage joins two different known environments, oriented when a side is given. */
  crossEnvironment: { sourceEnvironment: EnvironmentValue | null; targetEnvironment: EnvironmentValue | null } | null;
  /** One of these companies is among the instance's effective companies. */
  companyIds: string[];
  /** One usage end is this deployment, with this role when given. */
  deployment: { appInstanceId: string; role: InterfaceEndRole | null } | null;
  /** One usage end is a deployment of this application, with this role when given. */
  application: { applicationId: string; role: InterfaceEndRole | null } | null;
};

/** Raw values, as a query string or a tool call gives them. */
export type InterfaceInstanceSelectionInput = Partial<Record<
  | 'environment' | 'used_environment' | 'exclude_environment'
  | 'outside_interface_instance_environment' | 'cross_environment'
  | 'cross_source_environment' | 'cross_target_environment'
  | 'companies' | 'app_instance_id' | 'app_instance_role' | 'application_id' | 'application_role',
  unknown>>;

export type SelectedInterfaceInstance = { interface_id: string; interface_instance_id: string };

function text(value: unknown): string | null {
  if (value == null) return null;
  return String(value).trim().toLowerCase() || null;
}

function environmentValue(value: unknown, field: string): EnvironmentValue | null {
  const raw = text(value);
  if (raw == null) return null;
  if (!ENVIRONMENTS.includes(raw as EnvironmentValue)) throw new BadRequestException(`Invalid ${field} "${value}"`);
  return raw as EnvironmentValue;
}

function flag(value: unknown, field: string): boolean {
  const raw = typeof value === 'boolean' ? String(value) : text(value);
  if (raw == null || raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  throw new BadRequestException(`Invalid ${field} "${value}"`);
}

function uuid(value: unknown, field: string): string | null {
  const raw = text(value);
  if (raw == null) return null;
  if (!isUuid(raw)) throw new BadRequestException(`${field} must be an id.`);
  return raw;
}

function endRole(value: unknown, field: string, subject: string | null): InterfaceEndRole | null {
  const raw = text(value);
  if (raw == null) return null;
  if (!END_ROLES.includes(raw as InterfaceEndRole)) throw new BadRequestException(`Invalid ${field} "${value}"`);
  if (subject == null) throw new BadRequestException(`${field} needs the end it qualifies.`);
  return raw as InterfaceEndRole;
}

/** Validate raw values. `environment` absent or `all` keeps every attachment: the map caller passes `prod` itself. */
export function parseInterfaceInstanceSelection(input: InterfaceInstanceSelectionInput): InterfaceInstanceSelection {
  const environment = text(input.environment) === 'all' ? null : environmentValue(input.environment, 'environment');
  const excludeEnvironment = environmentValue(input.exclude_environment, 'exclude_environment');
  if (environment != null && environment === excludeEnvironment) {
    throw new BadRequestException('exclude_environment cannot exclude the only environment requested.');
  }
  const sourceEnvironment = environmentValue(input.cross_source_environment, 'cross_source_environment');
  const targetEnvironment = environmentValue(input.cross_target_environment, 'cross_target_environment');
  if (sourceEnvironment != null && sourceEnvironment === targetEnvironment) {
    throw new BadRequestException('A crossing joins two different environments.');
  }
  const crossing = flag(input.cross_environment, 'cross_environment') || sourceEnvironment != null || targetEnvironment != null;
  const companies = Array.isArray(input.companies) ? input.companies : String(input.companies ?? '').split(',');
  const companyIds = [...new Set(companies.map((id) => text(id)).filter((id): id is string => id != null))];
  if (companyIds.some((id) => !isUuid(id))) throw new BadRequestException('companies must be a list of company ids.');
  const appInstanceId = uuid(input.app_instance_id, 'app_instance_id');
  const deploymentRole = endRole(input.app_instance_role, 'app_instance_role', appInstanceId);
  const applicationId = uuid(input.application_id, 'application_id');
  const applicationRole = endRole(input.application_role, 'application_role', applicationId);
  return {
    environment,
    usedEnvironment: environmentValue(input.used_environment, 'used_environment'),
    excludeEnvironment,
    outsideInterfaceInstanceEnvironment: flag(input.outside_interface_instance_environment, 'outside_interface_instance_environment'),
    crossEnvironment: crossing ? { sourceEnvironment, targetEnvironment } : null,
    companyIds,
    deployment: appInstanceId ? { appInstanceId, role: deploymentRole } : null,
    application: applicationId ? { applicationId, role: applicationRole } : null,
  };
}

/** Without an instance filter, a list keeps the interfaces that have no instance. */
export function hasInterfaceInstanceFilter(selection: InterfaceInstanceSelection): boolean {
  return selection.environment != null || selection.usedEnvironment != null || selection.excludeEnvironment != null
    || selection.outsideInterfaceInstanceEnvironment || selection.crossEnvironment != null
    || selection.companyIds.length > 0 || selection.deployment != null || selection.application != null;
}

// An unknown environment is no environment: it never satisfies a use, a gap or a crossing.
const KNOWN = `(${ENVIRONMENTS.map((environment) => `'${environment}'`).join(', ')})`;

/**
 * One usage of the instance `p` meets `condition` (`b` the binding, `l` its leg, `s` and `t` its deployments). A
 * deployment that does not resolve in the tenant leaves its columns null: the known end still counts.
 */
function usage(condition: string): string {
  return `EXISTS (SELECT 1 FROM interface_bindings b
      LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
      LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
      LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
     WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id AND b.interface_id = p.interface_id
       AND b.environment = p.environment AND ${condition})`;
}

/** The end of one usage, with its role when given, is `value` (`source` and `target` name the end's column). */
function end(role: InterfaceEndRole | null, source: string, target: string, value: string, bind: (value: unknown) => string): string {
  if (role == null) return `${value} IN (${source}, ${target})`;
  const bound = bind(role);
  return `((l.from_role = ${bound} AND ${source} = ${value}) OR (l.to_role = ${bound} AND ${target} = ${value}))`;
}

/**
 * The selected instances (`interface_id`, `interface_instance_id`) of the tenant `tenantSql`, as one SELECT to use
 * as a subquery. `bind` registers a value and returns its placeholder (`$n` or a named parameter).
 * `interfaceIdsSql`, a uuid[] expression, narrows it to these interfaces.
 */
export function interfaceInstanceSelectionSql(
  tenantSql: string, selection: InterfaceInstanceSelection, bind: (value: unknown) => string, interfaceIdsSql?: string,
): string {
  const where = [`p.tenant_id = ${tenantSql}`];
  if (interfaceIdsSql) where.push(`p.interface_id = ANY(${interfaceIdsSql}::uuid[])`);
  if (selection.environment) where.push(`p.environment = ${bind(selection.environment)}`);
  if (selection.excludeEnvironment) where.push(`p.environment <> ${bind(selection.excludeEnvironment)}`);
  if (selection.usedEnvironment) {
    const used = bind(selection.usedEnvironment);
    where.push(usage(`(s.environment = ${used} OR t.environment = ${used})`));
  }
  if (selection.outsideInterfaceInstanceEnvironment) {
    where.push(`p.environment IN ${KNOWN}`, usage(`((s.environment IN ${KNOWN} AND s.environment <> p.environment)
      OR (t.environment IN ${KNOWN} AND t.environment <> p.environment))`));
  }
  if (selection.crossEnvironment) {
    const { sourceEnvironment, targetEnvironment } = selection.crossEnvironment;
    where.push(usage([`s.environment IN ${KNOWN} AND t.environment IN ${KNOWN} AND s.environment <> t.environment`,
      ...(sourceEnvironment ? [`s.environment = ${bind(sourceEnvironment)}`] : []),
      ...(targetEnvironment ? [`t.environment = ${bind(targetEnvironment)}`] : [])].join(' AND ')));
  }
  if (selection.deployment) {
    const { appInstanceId, role } = selection.deployment;
    where.push(usage(end(role, 's.id', 't.id', `${bind(appInstanceId)}::uuid`, bind)));
  }
  if (selection.application) {
    const { applicationId, role } = selection.application;
    where.push(usage(end(role, 's.application_id', 't.application_id', `${bind(applicationId)}::uuid`, bind)));
  }
  if (selection.companyIds.length) {
    // An uncorrelated IN: the companies of the tenant's instances are computed once, not per instance.
    const scope = interfaceIdsSql ?? `ARRAY(SELECT x.id FROM interfaces x WHERE x.tenant_id = ${tenantSql})`;
    where.push(`p.id IN (SELECT c.interface_instance_id FROM (${interfaceInstanceCompaniesSql(tenantSql, scope)}) c
      WHERE c.effective_company_ids && ${bind(selection.companyIds)}::uuid[])`);
  }
  return `SELECT p.interface_id, p.id AS interface_instance_id FROM interface_instances p WHERE ${where.join('\n    AND ')}`;
}

/** The selected instances among `interfaceIds` (every interface of the tenant when omitted), in one query. */
export async function readInterfaceInstanceSelection(
  mg: EntityManager, tenantId: string, selection: InterfaceInstanceSelection, interfaceIds?: string[],
): Promise<SelectedInterfaceInstance[]> {
  if (interfaceIds && !interfaceIds.length) return [];
  const params: unknown[] = [tenantId];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const idsSql = interfaceIds ? bind(interfaceIds) : undefined;
  return mg.query(
    `${interfaceInstanceSelectionSql('$1', selection, bind, idsSql)} ORDER BY p.interface_id, p.id`, params,
  );
}
