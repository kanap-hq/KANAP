import { validate as isUuid } from 'uuid';
import { Features } from '../config/features';
import type { LegDeploymentContext } from '../interface-bindings/leg-deployment-choices';
import { interfaceBadRequest } from './interface-companies';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelection } from './interface-instance-selection';
import type { InterfaceUsageReader } from './services/interfaces-base.service';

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

/** The instances a usage read keeps; the map keeps Prod when `environment` is absent, as it always did. */
export function instanceSelection(query: Query, defaultEnvironment?: 'prod'): InterfaceInstanceSelection {
  const environment = query?.environment === undefined || query.environment === '' ? defaultEnvironment : query.environment;
  return parseInterfaceInstanceSelection({ ...query, environment });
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
  return context as LegDeploymentContext;
}
