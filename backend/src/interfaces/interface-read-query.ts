import { BadRequestException } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { Features } from '../config/features';
import type { LegDeploymentContext } from '../interface-bindings/leg-deployment-choices';
import { interfaceBadRequest } from './interface-companies';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelection } from './interface-instance-selection';
import { ENVIRONMENTS, type InterfaceUsageReader } from './services/interfaces-base.service';

type Query = Record<string, unknown> | undefined;

/** 400 `INTERFACE_QUERY_INVALID`: a query parameter a read cannot take, named in `params.field`. */
export function interfaceQueryInvalid(field: string, message: string) {
  return interfaceBadRequest('INTERFACE_QUERY_INVALID', message, { field });
}

/** The reader of a controller that reads the request itself, as `@Tenant()` composes it. */
export function requestReader(req: any): InterfaceUsageReader {
  return {
    tenantId: req?.tenant?.id ?? '', userId: req?.user?.sub ?? '', isAdmin: req?.isAdmin === true,
    permissions: req?.permissions && typeof req.permissions === 'object' ? req.permissions : {},
  };
}

/**
 * `view=usages` asks a read for its usage projection (interface instances, usages, real environments),
 * with that projection's own rights. Absent, or while the interface model is closed, the read answers
 * as before and the parameter is ignored.
 */
export function usageView(query: Query, reader: InterfaceUsageReader): InterfaceUsageReader | undefined {
  if (!Features.INTERFACE_TARGET_MODEL || query?.view === undefined) return undefined;
  if (query.view !== 'usages') throw interfaceQueryInvalid('view', 'view takes the value usages.');
  return reader;
}

/**
 * `app_instance_id` of a usage read that bounds its servers to deployments (a list, or comma separated);
 * undefined when absent or blank. A malformed id is `INTERFACE_QUERY_INVALID`.
 */
export function deploymentIds(query: Query): string[] | undefined {
  const raw = query?.app_instance_id;
  const values = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map((value) => String(value).trim().toLowerCase()).filter(Boolean);
  if (values.some((value) => !isUuid(value))) throw interfaceQueryInvalid('app_instance_id', 'app_instance_id must be a list of deployment ids.');
  return values.length ? [...new Set(values)] : undefined;
}

/** A whole number of `field` from `min` (`fallback` when absent). */
export function wholeNumber(query: Query, field: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = query?.[field];
  if (raw === undefined || raw === '') return fallback;
  const value = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw interfaceQueryInvalid(field, `${field} takes a whole number from ${min}${max < Number.MAX_SAFE_INTEGER ? ` to ${max}` : ''}.`);
  }
  return value;
}

/** The half-interfaces a list keeps: the interfaces a leg of which uses one of these, or (`none`) those no leg of which uses any. */
export type SharedLegFilter = string[] | 'none';

/**
 * `shared_leg_id` of the list, its ids and its file: a half-interface's id, or `none`; undefined when absent or blank.
 * A malformed value is `INTERFACE_QUERY_INVALID`; the id of no half-interface of the workspace keeps no interface.
 */
export function sharedLegFilter(query: Query): SharedLegFilter | undefined {
  const raw = query?.shared_leg_id;
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return undefined;
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'none') return 'none';
  if (!isUuid(value)) throw interfaceQueryInvalid('shared_leg_id', 'shared_leg_id takes the id of a half-interface, or none.');
  return [value];
}

const USAGE_INCLUDES = ['instances', 'legs', 'environment_coverage'];

/**
 * The reader of `GET /interfaces/:id`. With the model open, the usage values of `include` only add to the
 * response; any other value is read as before (an unknown one is ignored).
 */
export function detailReader(query: Query, reader: InterfaceUsageReader): InterfaceUsageReader | undefined {
  if (!Features.INTERFACE_TARGET_MODEL) return undefined;
  const raw = query?.include;
  const values = (Array.isArray(raw) ? raw.join(',') : String(raw ?? '')).split(',').map((value) => value.trim());
  return values.some((value) => USAGE_INCLUDES.includes(value)) ? reader : undefined;
}

/**
 * `interface_instance_ids` of a duplicate and its preview: the instances a copy for a company starts
 * from. While the interface model is closed it is ignored, as the other parameters of the model are.
 */
export function copyInstanceSelection(body: { interface_instance_ids?: unknown } | undefined): unknown {
  return Features.INTERFACE_TARGET_MODEL ? body?.interface_instance_ids : undefined;
}

const SELECTION_FIELDS = ['environment', 'used_environment', 'exclude_environment', 'outside_interface_instance_environment',
  'cross_environment', 'cross_source_environment', 'cross_target_environment', 'companies', 'app_instance_id',
  'app_instance_role', 'application_id', 'application_role'];

/**
 * The instances a usage read keeps; the map keeps Prod when `environment` is absent or blank, as it always did.
 * A refused selection is `INTERFACE_QUERY_INVALID` with the parser's message, and the field its message starts with.
 */
export function instanceSelection(query: Query, defaultEnvironment?: 'prod'): InterfaceInstanceSelection {
  const raw = query?.environment;
  const environment = raw === undefined || (typeof raw === 'string' && raw.trim() === '') ? defaultEnvironment : raw;
  try {
    return parseInterfaceInstanceSelection({ ...query, environment });
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    const body = error.getResponse();
    if (typeof body === 'object' && body !== null && 'code' in body) throw error;
    const message = error.message;
    const field = /^(?:Invalid )?([a-z_]+)\b/.exec(message)?.[1];
    if (field && SELECTION_FIELDS.includes(field)) throw interfaceQueryInvalid(field, message);
    throw interfaceBadRequest('INTERFACE_QUERY_INVALID', message);
  }
}

const CONTEXT_FIELDS = ['interface_leg_id', 'environment', 'interface_instance_id', 'company_id', 'source_environment', 'target_environment'] as const;

/**
 * The context of `GET /interfaces/:id/binding-deployments` (a cell of an interface instance): null without
 * any of its parameters, or while the model is closed. A leg and an environment are required.
 */
export function deploymentContext(query: Query): LegDeploymentContext | null {
  if (!Features.INTERFACE_TARGET_MODEL || !CONTEXT_FIELDS.some((field) => query?.[field] !== undefined)) return null;
  const value = (field: (typeof CONTEXT_FIELDS)[number]) => {
    const raw = query?.[field];
    if (raw !== undefined && typeof raw !== 'string') throw interfaceQueryInvalid(field, `${field} takes one value.`);
    return raw?.trim() || undefined;
  };
  const context = Object.fromEntries(CONTEXT_FIELDS.map((field) => [field, value(field)]));
  for (const field of ['interface_leg_id', 'environment'] as const) {
    if (!context[field]) throw interfaceQueryInvalid(field, `${field} is required with a binding context.`);
  }
  for (const field of ['interface_leg_id', 'interface_instance_id', 'company_id'] as const) {
    if (context[field] && !isUuid(context[field])) throw interfaceQueryInvalid(field, `${field} must be an id.`);
  }
  const known = (value: string | undefined) => ENVIRONMENTS.some((code) => code === value);
  if (!known(context.environment)) throw interfaceQueryInvalid('environment', 'Invalid environment');
  for (const field of ['source_environment', 'target_environment'] as const) {
    if (context[field] && context[field] !== 'all' && !known(context[field])) throw interfaceQueryInvalid(field, 'Invalid environment');
  }
  return context as LegDeploymentContext;
}
