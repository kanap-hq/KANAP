import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { MAX_LIST_LIMIT } from '../../common/pagination';
import { listSharedLegs, readSharedLeg, type SharedLegDefinition } from '../../interface-shared-legs/interface-shared-legs-read';
import {
  readMiddlewareLegInventory, type InventoryDeployment, type InventoryUsage,
} from '../../interfaces/interface-application-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, AI_SHARED_DEPLOYMENT, aiDeploymentLabel } from '../ai-deployment-read';
import { entityNotFound } from '../ai-entity-reference.util';
import type { AiPolicyService } from '../ai-policy.service';
import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiWithheldField } from './ai-filter.types';
import { compareText, dateMatch, numberMatch, paged, setMatch, subjectMatch, textMatch } from './ai-support.query';

/**
 * The half-interfaces (shared legs) of the middlewares for Kad and the MCP server, the family
 * `interface_shared_legs`, read through the services of their routes (`listSharedLegs`, `readSharedLeg`, and
 * `readMiddlewareLegInventory` for one definition, as its configurations and usages routes) with the person's
 * reader, never a second query on their tables. A workspace holds a few hundred definitions: listed,
 * filtered, grouped, sorted and paged in memory. Applications are named with their APP-n; nothing carries an id
 * but the record's own. The companies a deployment serves are read with the right on companies, as on the
 * application's page (`ai-deployment-read.ts`).
 */

export const AI_SHARED_LEG_NOTE = 'A half-interface is a leg (extract or load) that several interfaces share through a middleware. '
  + 'Its counts are those of the usages that run through it; an interface whose leg uses it without any usage yet is in `unbound_interfaces` '
  + 'of its detail, not in the counts. The detail lists its shared configurations (a source and a target deployment each, `unused` when '
  + 'nobody uses it) and its usages by interface and instance (`shared_configuration` false: the interface runs its own configuration). '
  + 'The network links of its configurations are not read by this family for now: never say a configuration has none. '
  + 'No modification date is shown (`updated_at` null): get_record_history reads its changes.';

/** The rows of a detail's list past which it is cut, said in the answer: a detail stays within the MCP server's 64,000 characters. */
export const DETAIL_ROWS = 50;

export type AiSharedLegRow = {
  id: string;
  name: string;
  leg_type: 'extract' | 'load';
  middleware: string;
  middleware_reference: string | null;
  business_application: string;
  business_application_reference: string | null;
  trigger_type: string;
  integration_pattern: string;
  data_format: string;
  job_name: string | null;
  interface_count: number;
  interface_instance_count: number;
  usage_count: number;
  configuration_count: number;
  created_at: string;
};

export type AiSharedLegOpts = { manager: EntityManager; reader: InterfaceUsageReader };

/**
 * The reader of the half-interfaces' routes (`interface-shared-legs.controller.ts`, Applications reader, a restricted
 * Business Contributor refused): the family's right checked again here, the database not guarding it, then the
 * person's rights as the services check them (`assertInterfaceUsageReader`).
 */
export async function aiSharedLegOpts(context: AiExecutionContextWithManager, policy: AiPolicyService | undefined): Promise<AiSharedLegOpts> {
  if (!policy) throw new BadRequestException('The half-interfaces are not available.');
  await policy.assertEntityTypeReadRight(context, 'interface_shared_legs', context.manager);
  const access = await policy.effectiveAccess(context, context.manager);
  return { manager: context.manager, reader: { tenantId: context.tenantId, userId: context.userId, ...access } };
}

const iso = (value: Date | string) => new Date(value).toISOString();

/** Every definition of the tenant, pages of the route's maximum. */
export async function readAiSharedLegs(opts: AiSharedLegOpts): Promise<AiSharedLegRow[]> {
  const definitions: SharedLegDefinition[] = [];
  for (let page = 1; ; page += 1) {
    const result = await listSharedLegs(opts.manager, opts.reader, { page: String(page), limit: String(MAX_LIST_LIMIT) });
    definitions.push(...result.items);
    if (!result.items.length || definitions.length >= result.total) break;
  }
  return toRows(opts, definitions);
}

/** The definitions as rows, their applications with their APP-n (one statement). */
async function toRows(opts: AiSharedLegOpts, definitions: SharedLegDefinition[]): Promise<AiSharedLegRow[]> {
  const ids = [...new Set(definitions.flatMap((row) => [row.business_application.id, row.middleware_application.id]))];
  const references = new Map<string, string | null>(ids.length ? (await opts.manager.query(
    'SELECT id::text AS id, sequential_id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
    [opts.reader.tenantId, ids],
  )).map((row: { id: string; sequential_id: string | null }) => [row.id, row.sequential_id]) : []);
  return definitions.map((row) => ({
    id: row.id,
    name: row.name,
    leg_type: row.leg_type,
    middleware: row.middleware_application.name,
    middleware_reference: references.get(row.middleware_application.id) ?? null,
    business_application: row.business_application.name,
    business_application_reference: references.get(row.business_application.id) ?? null,
    trigger_type: row.trigger_type,
    integration_pattern: row.integration_pattern,
    data_format: row.data_format,
    job_name: row.job_name,
    interface_count: row.interface_count,
    interface_instance_count: row.interface_instance_count,
    usage_count: row.usage_count,
    configuration_count: row.configuration_count,
    created_at: iso(row.created_at),
  }));
}

function filtered(rows: AiSharedLegRow[], query: Record<string, any>): AiSharedLegRow[] {
  const filters = query.filters;
  const needle = String(query.q ?? '').trim().toLowerCase();
  return rows.filter((row) => textMatch(row.name, filters?.name)
    && setMatch(row.leg_type, filters?.leg_type)
    && subjectMatch(row.middleware_reference, row.middleware, filters?.middleware)
    && subjectMatch(row.business_application_reference, row.business_application, filters?.business_application)
    && (['interface_count', 'interface_instance_count', 'usage_count', 'configuration_count'] as const)
      .every((key) => numberMatch(row[key], filters?.[key]))
    && dateMatch(row.created_at, filters?.created_at)
    // A word searches the name, the middleware and the business application, by name or APP-n.
    && (!needle || [row.name, row.middleware, row.middleware_reference, row.business_application, row.business_application_reference]
      .some((value) => value != null && value.toLowerCase().includes(needle))));
}

const SORTS = new Set(['name', 'leg_type', 'middleware', 'business_application', 'interface_count', 'interface_instance_count',
  'usage_count', 'configuration_count', 'created_at']);

function sorted(rows: AiSharedLegRow[], sort: unknown): AiSharedLegRow[] {
  const [field, direction] = String(sort ?? '').split(':');
  // Without a sort, the route's order (the name).
  if (!SORTS.has(field)) return rows;
  const sign = String(direction ?? 'asc').toLowerCase() === 'desc' ? -1 : 1;
  const value = (row: AiSharedLegRow) => row[field as keyof AiSharedLegRow];
  return rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const [x, y] = [value(a.row), value(b.row)];
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : compareText(x == null ? null : String(x), y == null ? null : String(y));
    return order === 0 ? a.index - b.index : sign * order;
  }).map((entry) => entry.row);
}

export async function listAiSharedLegs(opts: AiSharedLegOpts, query: Record<string, any>, readAll = false) {
  return paged(sorted(filtered(await readAiSharedLegs(opts), query), query.sort), query, readAll);
}

/** The definitions of each group of the filtered rows, most first. */
export function aggregateSharedLegRows(rows: AiSharedLegRow[], groupBy: 'leg_type' | 'middleware' | 'business_application') {
  const groups = new Map<string, { key: string; count: number }>();
  for (const row of rows) {
    const key = row[groupBy];
    groups.set(key, { key, count: (groups.get(key)?.count ?? 0) + 1 });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || compareText(a.key, b.key));
}

/** The rows of a list, cut at `DETAIL_ROWS` with the total and a sentence when there are more. */
function bounded<T>(key: string, rows: T[]): Record<string, unknown> {
  if (rows.length <= DETAIL_ROWS) return { [key]: rows };
  return { [key]: rows.slice(0, DETAIL_ROWS), [`${key}_total`]: rows.length,
    [`${key}_note`]: `The first ${DETAIL_ROWS} of ${rows.length}: the others exist and are not listed here.` };
}

/**
 * One definition by its id, with its configurations, its usages and the interfaces attached without usage, as the
 * configurations and usages routes read them. Another tenant's id is not found, as an unknown one.
 */
export async function aiSharedLegDetail(opts: AiSharedLegOpts, id: string, readsCompanies: boolean) {
  const notFound = () => entityNotFound('interface_shared_legs', id);
  const definition = await readSharedLeg(opts.manager, opts.reader, id).catch((error) => {
    throw error instanceof NotFoundException ? notFound() : error;
  });
  const [line] = (await readMiddlewareLegInventory(opts.manager, opts.reader.tenantId, opts.reader, definition.middleware_application.id,
    { limit: 1, offset: 0 }, { definitionId: definition.id })).items;
  if (!line) throw notFound();
  const [row] = await toRows(opts, [definition]);

  const end = (side: 'source' | 'target', deployment: InventoryDeployment | null) => ({
    [`${side}_application`]: deployment?.application_name ?? null,
    [`${side}_application_reference`]: deployment?.application_reference ?? null,
    [`${side}_environment`]: deployment?.environment ?? null,
    [`${side}_deployment`]: deployment ? aiDeploymentLabel(deployment, readsCompanies) : null,
    [`${side}_companies`]: deployment && readsCompanies
      ? (deployment.shared ? AI_SHARED_DEPLOYMENT : deployment.companies.map((company) => company.name).join(', ')) : null,
  });
  const path = (ends: { source_deployment: InventoryDeployment | null; target_deployment: InventoryDeployment | null }) =>
    [ends.source_deployment, ends.target_deployment]
      .map((deployment) => (deployment ? `${deployment.application_name} (${aiDeploymentLabel(deployment, readsCompanies)})` : '?')).join(' → ');
  const usage = (entry: InventoryUsage, shared: boolean, status: string | null, configurationPath: string) => ({
    interface_reference: entry.interface.interface_reference,
    interface: entry.interface.name,
    interface_instance: entry.interface_instance_name,
    environment: entry.environment,
    shared_configuration: shared,
    path: configurationPath,
    status,
  });
  const rank = (environment: string) => (ENVIRONMENTS as readonly string[]).indexOf(environment) >>> 0;
  const configurations = line.configurations.map((configuration) => ({
    path: path(configuration),
    ...end('source', configuration.source_deployment),
    ...end('target', configuration.target_deployment),
    status: configuration.status,
    unused: configuration.usages.length === 0,
    usage_count: configuration.usage_count,
    interface_count: configuration.interface_count,
    interface_instance_count: configuration.interface_instance_count,
    environments: [...new Set(configuration.usages.map((entry) => entry.environment))].sort((a, b) => rank(a) - rank(b)).join(', ') || null,
  }));
  const usages = [
    ...line.configurations.flatMap((configuration) => configuration.usages.map((entry) => usage(entry, true, configuration.status, path(configuration)))),
    ...line.private_cells.map((cell) => usage(cell, false, cell.status, path(cell))),
  ];
  const { id: _id, ...fields } = row;
  const withheld: AiWithheldField[] = !readsCompanies && line.configurations.length + line.private_cells.length > 0
    ? ['configurations.source_companies', 'configurations.target_companies'].map((field) => ({ ...AI_DEPLOYMENT_COMPANIES_WITHHELD, field }))
    : [];
  return {
    row,
    withheld,
    data: {
      ...fields,
      ...bounded('configurations', configurations),
      ...bounded('usages', usages),
      ...bounded('unbound_interfaces', line.unbound_interfaces.map((entry) => ({ interface_reference: entry.interface_reference, interface: entry.name }))),
      shared_leg_note: AI_SHARED_LEG_NOTE,
    },
  };
}
