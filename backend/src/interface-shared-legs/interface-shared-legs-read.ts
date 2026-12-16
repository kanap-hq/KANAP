import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { parsePagination } from '../common/pagination';
import { readMiddlewareLegInventory, type MiddlewareLegLine } from '../interfaces/interface-application-read';
import { instanceSelection, interfaceQueryInvalid } from '../interfaces/interface-read-query';
import { readInterfaceUsageImpact } from '../interfaces/interface-usage-impact';
import { assertInterfaceUsageReader, ENVIRONMENTS, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';

type Query = Record<string, unknown> | undefined;
type Named = { id: string; name: string };

/** A shared leg definition: its four shared properties, its applications and how much it is used. */
export type SharedLegDefinition = {
  id: string;
  name: string;
  leg_type: 'extract' | 'load';
  /** The side of its business application: the source of an extract, the target of a load. */
  side: 'source' | 'target';
  business_application: Named;
  middleware_application: Named;
  trigger_type: string;
  integration_pattern: string;
  data_format: string;
  job_name: string | null;
  /** Local legs of interfaces that use it: 0 for a definition no interface uses. */
  leg_count: number;
  configuration_count: number;
  usage_count: number;
  interface_count: number;
  interface_instance_count: number;
  created_at: Date;
  updated_at: Date;
};

const SIDE_LEG_TYPES = { source: 'extract', target: 'load' } as const;

function idFilter(query: Query, field: string): string | null {
  const raw = query?.[field];
  if (raw === undefined || raw === '') return null;
  if (typeof raw !== 'string' || !isUuid(raw.trim())) throw interfaceQueryInvalid(field, `${field} must be an id.`);
  return raw.trim().toLowerCase();
}

type Filters = { id: string | null; middleware: string | null; legType: string | null; business: string | null };

async function readDefinitions(mg: EntityManager, tenantId: string, filters: Filters, page: { limit: number; skip: number }) {
  const params = [tenantId, filters.id, filters.middleware, filters.legType, filters.business];
  const where = `sl.tenant_id = $1 AND ($2::uuid IS NULL OR sl.id = $2) AND ($3::uuid IS NULL OR sl.middleware_application_id = $3)
    AND ($4::text IS NULL OR sl.leg_type = $4) AND ($5::uuid IS NULL OR sl.business_application_id = $5)`;
  const [{ total }] = await mg.query(`SELECT count(*)::int AS total FROM interface_shared_legs sl WHERE ${where}`, params);
  const rows: Array<{ id: string; name: string; leg_type: 'extract' | 'load'; business_application_id: string; business_application_name: string;
    middleware_application_id: string; middleware_application_name: string; trigger_type: string; integration_pattern: string;
    data_format: string; job_name: string | null; created_at: Date; updated_at: Date }> = total ? await mg.query(
    `SELECT sl.id, sl.name, sl.leg_type, sl.business_application_id, ba.name AS business_application_name,
            sl.middleware_application_id, ma.name AS middleware_application_name,
            sl.trigger_type, sl.integration_pattern, sl.data_format, sl.job_name, sl.created_at, sl.updated_at
       FROM interface_shared_legs sl
       JOIN applications ba ON ba.tenant_id = sl.tenant_id AND ba.id = sl.business_application_id
       JOIN applications ma ON ma.tenant_id = sl.tenant_id AND ma.id = sl.middleware_application_id
      WHERE ${where}
      ORDER BY lower(sl.name), sl.id LIMIT $6 OFFSET $7`,
    [...params, page.limit, page.skip],
  ) : [];
  // The counts of the page, one table at a time by ids: joined, a planner with stale statistics reads every usage of the
  // workspace for each definition (IF-I50). Counted as the inventory of /usages counts: an instance only when it is the
  // usage's own, in its attachment.
  const ids = rows.map((row) => row.id);
  const legs: Array<{ id: string; interface_id: string; shared_leg_id: string }> = ids.length ? await mg.query(
    'SELECT l.id, l.interface_id, l.shared_leg_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])', [tenantId, ids]) : [];
  const configurations = new Map<string, number>((ids.length ? await mg.query(`SELECT c.shared_leg_id, count(*)::int AS n FROM interface_shared_configs c
    WHERE c.tenant_id = $1 AND c.shared_leg_id = ANY($2::uuid[]) GROUP BY c.shared_leg_id`, [tenantId, ids]) : [])
    .map((row: { shared_leg_id: string; n: number }) => [row.shared_leg_id, row.n]));
  const legOf = new Map(legs.map((leg) => [leg.id, leg]));
  const bindings: Array<{ id: string; interface_id: string; interface_leg_id: string; interface_instance_id: string | null; environment: string }> =
    (legs.length ? await mg.query(`SELECT b.id, b.interface_id, b.interface_leg_id, b.interface_instance_id, b.environment FROM interface_bindings b
      WHERE b.tenant_id = $1 AND b.interface_leg_id = ANY($2::uuid[])`, [tenantId, [...legOf.keys()]]) : [])
      .filter((row: { interface_leg_id: string; interface_id: string }) => legOf.get(row.interface_leg_id)!.interface_id === row.interface_id);
  const wanted = [...new Set(bindings.flatMap((row) => row.interface_instance_id ?? []))];
  const instances = new Map<string, { interface_id: string; environment: string }>((wanted.length ? await mg.query(
    'SELECT p.id, p.interface_id, p.environment FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])', [tenantId, wanted],
  ) : []).map((row: { id: string; interface_id: string; environment: string }) => [row.id, row]));
  const items = rows.map(({ business_application_id, business_application_name, middleware_application_id, middleware_application_name,
    created_at, updated_at, ...row }): SharedLegDefinition => {
    const used = bindings.filter((b) => legOf.get(b.interface_leg_id)!.shared_leg_id === row.id);
    const own = used.flatMap((b) => {
      const p = b.interface_instance_id ? instances.get(b.interface_instance_id) : undefined;
      return p && p.interface_id === b.interface_id && p.environment === b.environment ? [b.interface_instance_id!] : [];
    });
    return {
      ...row,
      leg_count: legs.filter((leg) => leg.shared_leg_id === row.id).length,
      configuration_count: configurations.get(row.id) ?? 0,
      usage_count: new Set(used.map((b) => b.id)).size,
      interface_count: new Set(used.map((b) => b.interface_id)).size,
      interface_instance_count: new Set(own).size,
      created_at, updated_at,
      side: row.leg_type === 'extract' ? 'source' : 'target',
      business_application: { id: business_application_id, name: business_application_name },
      middleware_application: { id: middleware_application_id, name: middleware_application_name },
    };
  });
  return { items, total: total as number };
}

/**
 * The definitions of the tenant, those no interface uses included, filtered by middleware, side and
 * business application, a page at a time (`page`, `limit`).
 */
export async function listSharedLegs(mg: EntityManager, reader: InterfaceUsageReader, query: Query) {
  await assertInterfaceUsageReader(mg, reader);
  const side = query?.side;
  if (side !== undefined && side !== '' && side !== 'source' && side !== 'target') {
    throw interfaceQueryInvalid('side', 'side takes source or target.');
  }
  const { page, limit, skip } = parsePagination(query ?? {});
  const { items, total } = await readDefinitions(mg, reader.tenantId, {
    id: null, middleware: idFilter(query, 'middleware_application_id'), business: idFilter(query, 'application_id'),
    legType: side === 'source' || side === 'target' ? SIDE_LEG_TYPES[side] : null,
  }, { limit, skip });
  return { items, total, page, limit };
}

const INVENTORY_LIMIT = 50;

/** A whole number of `field` from `min` (`fallback` when absent). */
function wholeNumber(query: Query, field: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = query?.[field];
  if (raw === undefined || raw === '') return fallback;
  const value = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw interfaceQueryInvalid(field, `${field} takes a whole number from ${min}${max < Number.MAX_SAFE_INTEGER ? ` to ${max}` : ''}.`);
  }
  return value;
}

/**
 * The "Legs" inventory of a middleware application (`middleware_application_id`, required), a page at a time
 * (`limit` up to 500, 50 by default; `offset`), with its total. It reads the instance selection of the list and the
 * map (`environment`, `used_environment`, ..., `application_id`: every attachment by default), `side`, the line's
 * business application (`business_application_id`) and `q`. An application of another tenant is not found.
 * The reader is checked once, by the inventory, after the parameters.
 */
export async function readLegInventory(mg: EntityManager, reader: InterfaceUsageReader, query: Query) {
  const middleware = idFilter(query, 'middleware_application_id');
  if (!middleware) throw interfaceQueryInvalid('middleware_application_id', 'middleware_application_id is required.');
  const side = query?.side;
  if (side !== undefined && side !== '' && side !== 'source' && side !== 'target') {
    throw interfaceQueryInvalid('side', 'side takes source or target.');
  }
  const q = query?.q;
  if (q !== undefined && typeof q !== 'string') throw interfaceQueryInvalid('q', 'q takes one value.');
  if (typeof q === 'string' && q.includes('\u0000')) throw interfaceQueryInvalid('q', 'q cannot hold a null character.');
  const limit = wholeNumber(query, 'limit', INVENTORY_LIMIT, 1, 500);
  const offset = wholeNumber(query, 'offset', 0, 0);
  const { items, total } = await readMiddlewareLegInventory(mg, reader.tenantId, reader, middleware, { limit, offset }, {
    selection: instanceSelection(query), side: side === 'source' || side === 'target' ? side : null,
    businessApplicationId: idFilter(query, 'business_application_id'), q: q ?? null,
  });
  return { items, total, limit, offset };
}

/** One definition of the reader's tenant; another tenant's, or a malformed id, is not found. */
export async function readSharedLeg(mg: EntityManager, reader: InterfaceUsageReader, id: string): Promise<SharedLegDefinition> {
  await assertInterfaceUsageReader(mg, reader);
  const key = String(id ?? '').trim().toLowerCase();
  const [definition] = isUuid(key)
    ? (await readDefinitions(mg, reader.tenantId, { id: key, middleware: null, legType: null, business: null }, { limit: 1, skip: 0 })).items
    : [];
  if (!definition) throw new NotFoundException('Shared leg not found');
  return definition;
}

/**
 * The definition's line of its middleware's inventory: its configurations, their usages, its private cells.
 * A definition removed since it was read is not found.
 */
async function inventoryLine(mg: EntityManager, reader: InterfaceUsageReader, definition: SharedLegDefinition): Promise<MiddlewareLegLine> {
  const { items } = await readMiddlewareLegInventory(mg, reader.tenantId, reader, definition.middleware_application.id,
    { limit: 1, offset: 0 }, { definitionId: definition.id });
  if (!items[0]) throw new NotFoundException('Shared leg not found');
  return items[0];
}

const rank = (environment: string) => {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};

/**
 * The configurations of a definition, each with its real pair of deployments, the usages it serves and the
 * distinct attachments of their interface instances (`environments`, `environment_count`). A configuration
 * nobody uses has its deployments and no attachment.
 */
export async function readSharedLegConfigurations(mg: EntityManager, reader: InterfaceUsageReader, id: string) {
  const line = await inventoryLine(mg, reader, await readSharedLeg(mg, reader, id));
  return {
    items: line.configurations.map((configuration) => {
      const environments = [...new Set(configuration.usages.map((usage) => usage.environment))].sort((a, b) => rank(a) - rank(b));
      return { ...configuration, environments, environment_count: environments.length };
    }),
  };
}

/**
 * The usages of a definition: through a configuration (`shared_config_id`) or private on a leg that uses it,
 * the interfaces whose leg uses it without any usage yet, the distinct counts, and the identifiers a change of
 * the definition would reach (`impact`).
 */
export async function readSharedLegUsages(mg: EntityManager, reader: InterfaceUsageReader, id: string) {
  const definition = await readSharedLeg(mg, reader, id);
  const impact = await readInterfaceUsageImpact(mg, reader.tenantId, { kind: 'definition', id: definition.id }, reader);
  const line = await inventoryLine(mg, reader, definition);
  return {
    items: [
      ...line.configurations.flatMap((configuration) => configuration.usages.map((usage) => ({
        ...usage, scope: configuration.scope, shared_config_id: configuration.id, status: configuration.status,
        source_deployment: configuration.source_deployment, target_deployment: configuration.target_deployment,
      }))),
      ...line.private_cells.map((cell) => ({ ...cell, shared_config_id: null })),
    ],
    unbound_interfaces: line.unbound_interfaces,
    usage_count: line.usage_count,
    interface_count: line.interface_count,
    interface_instance_count: line.interface_instance_count,
    impact,
  };
}
