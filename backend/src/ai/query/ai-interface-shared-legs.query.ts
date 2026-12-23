import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { MAX_LIST_LIMIT } from '../../common/pagination';
import { listSharedLegs, readSharedLeg, type SharedLegDefinition } from '../../interface-shared-legs/interface-shared-legs-read';
import {
  readMiddlewareLegInventory, type InventoryDeployment, type InventoryUsage,
} from '../../interfaces/interface-application-read';
import { withholdServer } from '../../interfaces/interface-treatment';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { readCrossReadAccess } from '../../interface-connection-links/connection-link-usages';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, aiDeploymentLabel } from '../ai-deployment-read';
import { entityNotFound } from '../ai-entity-reference.util';
import type { AiPolicyService } from '../ai-policy.service';
import type { AiEntitySummaryDto, AiExecutionContextWithManager } from '../ai.types';
import type { AiWithheldField } from './ai-filter.types';
import { AI_JOB_FIELDS_NOTE, AI_TEXT_CUT, aiJobFields, cutText, runnerNames, runsOn, type JobFields, type JobRunner } from './ai-interface-treatment';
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
  + 'of its detail, not in the counts. The detail lists its shared configurations (`configuration` C1, C2...: a source and a target '
  + 'deployment each, `unused` when nobody uses it) and its usages by interface and instance, each with the `configuration` it runs '
  + 'through, or null and its own `path` when the interface runs its own configuration. '
  + 'In each configuration, runs_on is the deployment or the server that runs its job (absent: not said), and ' + AI_JOB_FIELDS_NOTE
  + 'Each configuration names its network links by their connection (`network_links`, the first five; `network_link_count`, all of them); '
  + 'without the right on infrastructure they are withheld (`fields_withheld`): never say a configuration has none. '
  + 'No modification date is shown (`updated_at` null): get_record_history reads its changes.';

/** The rows of a detail's list past which it is cut, said in the answer. */
export const DETAIL_ROWS = 50;
/**
 * The characters each list of a detail may take, with an allowance per row for the names the tools add to its codes:
 * the whole detail stays under 58,000 characters, within the MCP server's 64,000, whatever the length of the names.
 */
const DETAIL_BUDGET = { configurations: 25_000, usages: 15_000, unbound_interfaces: 6_000 } as const;
const NAMES_PER_ROW = { configurations: 200, usages: 120, unbound_interfaces: 120 } as const;
/** The network links listed per configuration; `network_link_count` counts them all. */
const LINKS_PER_CONFIGURATION = 5;
/** The characters a connection's name keeps in a link: five links leave room for the configurations. */
const LINK_NAME_CUT = 80;

/** The network links of the configurations, withheld without the right on infrastructure, as on the screen. */
export const AI_SHARED_LEG_LINKS_WITHHELD: AiWithheldField = {
  field: 'configurations.network_links',
  reason: 'The network links of the shared configurations are read with the right on infrastructure (Infrastructure, reader level), as on '
    + 'the screen, and this person does not have it. Tell them the network links are not available to them, and never say a configuration has none.',
};

const AI_SHARED_LEG_JOB_SERVER_WITHHELD: AiWithheldField = {
  field: 'configurations.runs_on',
  reason: 'Where runs_on is null, the job runs on a server: servers are read with the right on infrastructure (reader level), and this person does not have it. '
    + 'Tell them the job runs on a server that is not available to them, and never say that where it runs is not recorded.',
};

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

const APP_REFERENCE = /^APP-\d+$/i;

function filtered(rows: AiSharedLegRow[], query: Record<string, any>): AiSharedLegRow[] {
  const filters = query.filters;
  const needle = String(query.q ?? '').trim().toLowerCase();
  // An APP-n names one application exactly: APP-1 never keeps APP-12.
  const reference = APP_REFERENCE.test(needle);
  return rows.filter((row) => textMatch(row.name, filters?.name)
    && setMatch(row.leg_type, filters?.leg_type)
    && subjectMatch(row.middleware_reference, row.middleware, filters?.middleware)
    && subjectMatch(row.business_application_reference, row.business_application, filters?.business_application)
    && (['interface_count', 'interface_instance_count', 'usage_count', 'configuration_count'] as const)
      .every((key) => numberMatch(row[key], filters?.[key]))
    && dateMatch(row.created_at, filters?.created_at)
    // A word searches the name, the middleware and the business application, by name or APP-n.
    && (!needle || (reference
      ? [row.middleware_reference, row.business_application_reference].some((value) => value?.toLowerCase() === needle)
      : [row.name, row.middleware, row.business_application].some((value) => value.toLowerCase().includes(needle)))));
}

/** The APP-n of the application filters that name no application of the tenant, said rather than an empty list. */
async function unmatchedReferences(opts: AiSharedLegOpts, query: Record<string, any>): Promise<string | null> {
  const given = (['middleware', 'business_application'] as const)
    .map((field) => [field, String(query.filters?.[field]?.filter ?? '').trim()] as const)
    .filter(([, value]) => APP_REFERENCE.test(value));
  if (!given.length) return null;
  const known = new Set((await opts.manager.query(
    'SELECT upper(sequential_id) AS reference FROM applications WHERE tenant_id = $1 AND upper(sequential_id) = ANY($2::text[])',
    [opts.reader.tenantId, given.map(([, value]) => value.toUpperCase())],
  )).map((row: { reference: string }) => row.reference));
  const unknown = given.filter(([, value]) => !known.has(value.toUpperCase()));
  return unknown.length
    ? `No application has the reference given in ${unknown.map(([field, value]) => `${field} (${value})`).join(' and ')}: the filter keeps no half-interface.`
    : null;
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
  const rows = filtered(await readAiSharedLegs(opts), query);
  const unmatched = rows.length ? null : await unmatchedReferences(opts, query);
  return { ...paged(sorted(rows, query.sort), query, readAll), ...(unmatched ? { unmatched_note: unmatched } : {}) };
}

/** The definitions of each group of the filtered rows, most first; an application's group by its APP-n, homonyms apart. */
export function aggregateSharedLegRows(rows: AiSharedLegRow[], groupBy: 'leg_type' | 'middleware' | 'business_application') {
  const groups = new Map<string, { key: string; reference?: string | null; count: number }>();
  for (const row of rows) {
    const reference = groupBy === 'leg_type' ? undefined : row[`${groupBy}_reference`];
    const id = reference ?? row[groupBy];
    groups.set(id, { key: row[groupBy], ...(reference !== undefined ? { reference } : {}), count: (groups.get(id)?.count ?? 0) + 1 });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || compareText(a.key, b.key));
}

/** Two half-interfaces of the name given: refused with their middlewares, as `AnalyticsDimensionAmbiguity`. */
export class SharedLegNameAmbiguity extends BadRequestException {}
/** A private leg's designation, or an INT-n, given as a half-interface: its interface is named, kept by every read. */
export class PrivateLegReference extends NotFoundException {}

/**
 * The id of the half-interface a name designates, compared without case, else the one name that holds it. Two of the same
 * name are refused with their middlewares: the list, filtered on name and middleware, gives the id of the one meant.
 */
export async function aiSharedLegIdByName(opts: AiSharedLegOpts, name: string): Promise<string> {
  const wanted = name.trim().toLowerCase();
  const rows = await readAiSharedLegs(opts);
  const exact = rows.filter((row) => row.name.toLowerCase() === wanted);
  const found = exact.length ? exact : rows.filter((row) => row.name.toLowerCase().includes(wanted));
  if (found.length === 1) return found[0].id;
  if (exact.length > 1) {
    const which = [...exact].sort((a, b) => compareText(a.middleware, b.middleware)).map((row) => `through ${row.middleware}${row.middleware_reference ? ` (${row.middleware_reference})` : ''}, `
      + `${row.leg_type} of ${row.business_application}`);
    throw new SharedLegNameAmbiguity(`"${name}" names ${exact.length} half-interfaces: ${which.join('; ')}. Ask the person which one, then `
      + 'query_entities on interface_shared_legs filtered on name and middleware gives its id, which get_entity_detail and get_record_history take.');
  }
  // A private leg of an inventory is designated by its interface (`INT-12 → middleware`): its interface reads it.
  const reference = /\bINT-\d+\b/i.exec(name)?.[0].toUpperCase();
  if (reference) {
    throw new PrivateLegReference(`${reference} is an interface, not a half-interface: a private leg of an inventory has no record of its own. `
      + `get_entity_detail on interfaces with ${reference} reads it, its legs included, and get_record_history on interfaces its history.`);
  }
  throw entityNotFound('interface_shared_legs', name);
}

/**
 * The half-interfaces whose name holds every word of a search (`search_all`, `referenceSearchWords`): one statement on
 * their table and their two applications, an exact name first, at most `limit`, with the count of every match. No count.
 */
export async function searchAiSharedLegs(opts: AiSharedLegOpts, words: string[], rest: string, limit: number) {
  if (!words.length) return { items: [], total: 0 };
  const params: unknown[] = [opts.reader.tenantId, rest, limit];
  // The name and the words normalized alike (`cœur` finds `Cœur feed`, as `coeur` does).
  const holds = words.map((word) => `strpos(lower(public.unaccent(sl.name)), lower(public.unaccent($${params.push(word)}))) > 0`).join(' AND ');
  const rows: Array<{ id: string; name: string; leg_type: string; middleware: string; middleware_reference: string | null;
    business_application: string; business_application_reference: string | null; exact: boolean; total: number }> = await opts.manager.query(
    `SELECT sl.id::text AS id, sl.name, sl.leg_type, ma.name AS middleware, ma.sequential_id AS middleware_reference,
            ba.name AS business_application, ba.sequential_id AS business_application_reference,
            lower(public.unaccent(sl.name)) = lower(public.unaccent($2)) AS exact, count(*) OVER ()::int AS total
       FROM interface_shared_legs sl
       JOIN applications ma ON ma.tenant_id = sl.tenant_id AND ma.id = sl.middleware_application_id
       JOIN applications ba ON ba.tenant_id = sl.tenant_id AND ba.id = sl.business_application_id
      WHERE sl.tenant_id = $1 AND ${holds}
      ORDER BY exact DESC, lower(sl.name), sl.id LIMIT $3`,
    params,
  );
  const items = rows.map((row): { item: AiEntitySummaryDto; exact: boolean } => ({
    exact: row.exact,
    item: { type: 'interface_shared_legs', id: row.id, ref: null, label: cutText(row.name).text ?? '', status: null, summary: null, updated_at: null,
      metadata: { leg_type: row.leg_type, middleware: cutText(row.middleware).text, middleware_reference: row.middleware_reference,
        business_application: cutText(row.business_application).text, business_application_reference: row.business_application_reference } },
  }));
  return { items, total: rows[0]?.total ?? 0 };
}

/** The rows of a list within `DETAIL_ROWS` and its character budget, with the total and a sentence when some are left out. */
function bounded<T>(key: keyof typeof DETAIL_BUDGET, rows: T[]): { cut: boolean; fields: Record<string, unknown> } {
  let size = 0;
  let kept = 0;
  while (kept < rows.length && kept < DETAIL_ROWS) {
    size += JSON.stringify(rows[kept]).length + NAMES_PER_ROW[key];
    if (size > DETAIL_BUDGET[key]) break;
    kept += 1;
  }
  if (kept === rows.length) return { cut: false, fields: { [key]: rows } };
  return { cut: true, fields: { [key]: rows.slice(0, kept), [`${key}_total`]: rows.length,
    [`${key}_note`]: `The first ${kept} of ${rows.length}: the others exist and are not listed here.` } };
}

/**
 * One definition by its id, with its configurations, its usages and the interfaces attached without usage, as the
 * configurations and usages routes read them, and the network links of its configurations with the rule of the screen's
 * read (`readConnectionLinksByOwner`: withheld without Infrastructure, `readCrossReadAccess`), their connections by
 * reference and name only. The names nothing bounds are cut (`names_cut`). Another tenant's id is not found, as an unknown one.
 */
export async function aiSharedLegDetail(opts: AiSharedLegOpts, id: string, readsCompanies: boolean) {
  const notFound = () => entityNotFound('interface_shared_legs', id);
  const definition = await readSharedLeg(opts.manager, opts.reader, id).catch((error) => {
    throw error instanceof NotFoundException ? notFound() : error;
  });
  const [line] = (await readMiddlewareLegInventory(opts.manager, opts.reader.tenantId, opts.reader, definition.middleware_application.id,
    { limit: 1, offset: 0 }, { definitionId: definition.id })).items;
  if (!line) throw notFound();
  const [whole] = await toRows(opts, [definition]);
  const names = (['name', 'job_name', 'middleware', 'business_application'] as const).map((key) => [key, cutText(whole[key])] as const);
  const row: AiSharedLegRow = { ...whole, ...Object.fromEntries(names.map(([key, value]) => [key, value.text])) };
  const namesCut = names.filter(([, value]) => value.cut).map(([key]) => key);

  // Each end written once: its application, its APP-n and the deployment's label (the companies with their right).
  const end = (deployment: InventoryDeployment | null) => (deployment
    ? `${deployment.application_name}${deployment.application_reference ? ` (${deployment.application_reference})` : ''} · `
      + aiDeploymentLabel(deployment, readsCompanies)
    : null);
  const rank = (environment: string) => (ENVIRONMENTS as readonly string[]).indexOf(environment) >>> 0;
  // A configuration is designated by its position (C1, C2...), stable in the service's order, which its usages repeat.
  const marks = new Map(line.configurations.map((configuration, index) => [configuration.id, `C${index + 1}`]));
  // The network links of the configurations a detail can show, in one read whatever their number (at most DETAIL_ROWS).
  const shown = line.configurations.slice(0, DETAIL_ROWS).map((configuration) => configuration.id);
  const withheldLinks = shown.length > 0 && !(await readCrossReadAccess(opts.manager, opts.reader)).infrastructure;
  const links: Array<{ shared_config_id: string; connection_reference: string; connection: string }> = shown.length && !withheldLinks
    ? await opts.manager.query(
      `SELECT x.shared_config_id::text AS shared_config_id, c.connection_reference, c.name AS connection
         FROM interface_connection_links x
         JOIN connections c ON c.tenant_id = x.tenant_id AND c.id = x.connection_id
        WHERE x.tenant_id = $1 AND x.shared_config_id = ANY($2::uuid[])
        ORDER BY c.name, c.connection_reference, x.id`,
      [opts.reader.tenantId, shown])
    : [];
  // The job of each configuration: a shared one holds its own, named or not, and never its leg's.
  const jobs = new Map((shown.length ? await opts.manager.query<Array<{ id: string } & JobFields & JobRunner>>(
    `SELECT sc.id::text AS id, sc.env_job_name AS effective_job_name, sc.result_name, sc.produced_format AS data_format, sc.trigger_details,
            sc.authentication_mode, sc.env_notes, a.name AS integration_tool_application_name, sc.job_runner_instance_id, sc.job_runner_asset_id
       FROM interface_shared_configs sc
       LEFT JOIN applications a ON a.tenant_id = sc.tenant_id AND a.id = sc.integration_tool_application_id
      WHERE sc.tenant_id = $1 AND sc.id = ANY($2::uuid[])`, [opts.reader.tenantId, shown]) : [])
    .map((row) => [row.id, withholdServer(row, !withheldLinks)]));
  const runners = await runnerNames(opts.manager, opts.reader.tenantId, [...jobs.values()], (code) => code);
  const jobOf = (id: string) => {
    const job = jobs.get(id);
    return job ? { ...runsOn(job, runners), ...aiJobFields(job) } : {};
  };
  const linksOf = (id: string) => {
    if (withheldLinks || !shown.includes(id)) return {};
    const own = links.filter((link) => link.shared_config_id === id)
      .map((link) => ({ connection_reference: link.connection_reference, connection: cutText(link.connection, LINK_NAME_CUT).text }));
    return { network_link_count: own.length, network_links: own.slice(0, LINKS_PER_CONFIGURATION) };
  };
  const configurations = line.configurations.map((configuration) => ({
    configuration: marks.get(configuration.id),
    source: end(configuration.source_deployment),
    source_environment: configuration.source_deployment?.environment ?? null,
    target: end(configuration.target_deployment),
    target_environment: configuration.target_deployment?.environment ?? null,
    status: configuration.status,
    ...jobOf(configuration.id),
    unused: configuration.usages.length === 0,
    usage_count: configuration.usage_count,
    interface_count: configuration.interface_count,
    interface_instance_count: configuration.interface_instance_count,
    environments: [...new Set(configuration.usages.map((entry) => entry.environment))].sort((a, b) => rank(a) - rank(b)).join(', ') || null,
    ...linksOf(configuration.id),
  }));
  const usage = (entry: InventoryUsage, configuration: string | null, path: string | null) => ({
    interface_reference: entry.interface.interface_reference,
    interface: entry.interface.name,
    interface_instance: entry.interface_instance_name,
    environment: entry.environment,
    configuration,
    ...(path ? { path } : {}),
    status: entry.status,
  });
  const usages = [
    ...line.configurations.flatMap((configuration) => configuration.usages.map((entry) =>
      usage(entry, marks.get(configuration.id) ?? null, null))),
    ...line.private_cells.map((cell) => usage(cell, null, `${end(cell.source_deployment) ?? '?'} → ${end(cell.target_deployment) ?? '?'}`)),
  ];
  const lists = [
    bounded('configurations', configurations),
    bounded('usages', usages),
    bounded('unbound_interfaces', line.unbound_interfaces.map((entry) => ({ interface_reference: entry.interface_reference, interface: entry.name }))),
  ];
  const { id: _id, ...fields } = row;
  const withheld: AiWithheldField[] = [
    ...(!readsCompanies && line.configurations.length + line.private_cells.length > 0 ? [AI_DEPLOYMENT_COMPANIES_WITHHELD] : []),
    ...(withheldLinks ? [AI_SHARED_LEG_LINKS_WITHHELD] : []),
    ...([...jobs.values()].some((job) => job.job_runner_withheld) ? [AI_SHARED_LEG_JOB_SERVER_WITHHELD] : []),
  ];
  return {
    row,
    withheld,
    cut: lists.some((list) => list.cut),
    data: { ...fields, ...Object.assign({}, ...lists.map((list) => list.fields)), shared_leg_note: AI_SHARED_LEG_NOTE,
      ...(namesCut.length ? { names_cut: `${namesCut.join(', ')} cut to their first ${AI_TEXT_CUT} characters: the full text is on the screen.` } : {}) },
  };
}
