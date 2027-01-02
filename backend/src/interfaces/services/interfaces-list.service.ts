import { assertLegacyStructure } from '../interface-legacy-route';
import {
  END_COLUMNS, interfacesAtApplication, only, readBusinessRoutes, readBusinessSides, readEndColumns, type EndColumns, type Header,
} from '../interface-business';
import { BadRequestException, Injectable } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { textSortKey } from '../../common/list-sort';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { effectiveCompanyIdsSql, readGroupCompanyIds, readInterfaceRestrictions, readRestrictionNames } from '../interface-companies';
import { readServedCompanyIds, readServedCompanyNames } from '../interface-served-companies';
import { flowGroup, FlowField, readFlowCodes } from '../interface-flow-values';
import { middlewareJoins, readDeclaredMiddleware, readMiddleware } from '../interface-middleware';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { Application } from '../../applications/application.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { classificationRankSql } from '../../it-ops-settings/classification-catalog';
import { parsePagination } from '../../common/pagination';
import {
  compileAgFilterCondition,
  isExcludeSetModel,
  createParamNameGenerator,
  escapeLikePattern,
  FilterTargetConfig,
  assertSetFilterModes,
  normalizeAgFilterModel,
} from '../../common/ag-grid-filtering';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import { deploymentRefs, readDeploymentDesignations } from '../../app-instances/deployment-designation';
import {
  hasInterfaceInstanceFilter,
  parseInterfaceInstanceSelection,
  readKeptInterfaceInstances,
  type InterfaceInstanceSelection,
  type KeptInterfaceInstance,
} from '../interface-instance-selection';
import { readApplicationInterfaces } from '../interface-application-read';
import { interfaceQueryInvalid } from '../interface-read-query';
import { interfacesWithJob, readFlowJobs, withholdServer } from '../interface-jobs';
import { readInterfaceFlowMap, type InterfaceFlowMap } from '../interface-flow-map';
import { readInterfaceMap, type InterfaceMap } from '../interface-map-read';
import {
  assertInterfaceUsageReader,
  ENVIRONMENTS,
  InterfacesBaseService,
  readsBusinessProcesses,
  ServiceOpts,
  withReadableProcess,
  RouteType,
  type InterfaceDetailOptions,
  type InterfaceUsageReader,
} from './interfaces-base.service';

/** Server-side only: the target projection of the list, and the interface instances it keeps. */
export type InterfaceListOptions = InterfaceDetailOptions & {
  historicalReader?: InterfaceUsageReader;
  interfaceInstanceSelection?: InterfaceInstanceSelection;
  /** `listIds` only: these interfaces at most, before the filters, the total and the limit. */
  interfaceIds?: string[];
};
/** Options that ask for the target projection, and those that cannot. */
export type TargetListOptions = InterfaceListOptions & { usageReader: InterfaceUsageReader };
export type HistoricalListOptions = ServiceOpts & { usageReader?: undefined; historicalReader?: undefined; interfaceInstanceSelection?: undefined };
export type HistoricalInterfaceMap = ReturnType<InterfacesListService['historicalMap']>;
export type HistoricalApplicationInterfaces = ReturnType<InterfacesListService['historicalByApplication']>;

/** The target projection's counters, in the order of a row; the list sorts on them too. */
const INTERFACE_TARGET_COUNTS = ['environment_count', 'interface_instance_count', 'usage_count'] as const;
type TargetCount = (typeof INTERFACE_TARGET_COUNTS)[number];
/** The counters, and the attachments of the kept instances in the order of the known environments. */
type TargetCounts = Record<TargetCount, number> & { interface_instance_environments: string[] };
const environmentRank = (code: string) => {
  const rank = (ENVIRONMENTS as readonly string[]).indexOf(code);
  return rank < 0 ? ENVIRONMENTS.length : rank;
};
/** The columns of the business process, for its readers only. */
const isProcessField = (field: string) => field === 'business_process_id' || field === 'business_process_name';
const isTargetCount = (field: string): field is TargetCount => (INTERFACE_TARGET_COUNTS as readonly string[]).includes(field);

/**
 * The counters of `interfaceIds` over the kept instances `kept`: their attachments (counted and listed), their number and their usages
 * (bindings of an instance in its attachment). Each read is of one table by ids: no aggregate joined to the list, whose cost would
 * depend on the order a planner with stale statistics joins it in.
 */
async function readTargetCounts(
  mg: EntityManager, tenantId: string, kept: KeptInterfaceInstance[], interfaceIds: string[],
): Promise<Map<string, TargetCounts>> {
  const wanted = new Set(interfaceIds);
  const instances = new Map(kept.filter((row) => wanted.has(row.interface_id)).map((row) => [row.id, row]));
  const usages: Array<{ interface_instance_id: string; interface_id: string; environment: string }> = instances.size ? await mg.query(
    `SELECT b.interface_instance_id, b.interface_id, b.environment FROM interface_bindings b
      WHERE b.tenant_id = $1 AND b.interface_instance_id = ANY($2::uuid[])`, [tenantId, [...instances.keys()]]) : [];
  const tally = new Map<string, { environments: Set<string>; instances: number; usages: number }>();
  const of = (id: string) => tally.get(id)
    ?? tally.set(id, { environments: new Set(), instances: 0, usages: 0 }).get(id)!;
  for (const row of instances.values()) {
    of(row.interface_id).environments.add(row.environment);
    of(row.interface_id).instances += 1;
  }
  for (const row of usages) {
    const instance = instances.get(row.interface_instance_id);
    if (instance?.interface_id === row.interface_id && instance.environment === row.environment) of(row.interface_id).usages += 1;
  }
  return new Map([...tally].map(([id, t]) => [id, { environment_count: t.environments.size, interface_instance_count: t.instances,
    usage_count: t.usages,
    interface_instance_environments: [...t.environments].sort((a, b) => environmentRank(a) - environmentRank(b) || a.localeCompare(b)) }]));
}

/**
 * The map's bindings of `environment` whose interface has one of `lifecycles` and, when `companyIds` are given, one of
 * them among its effective companies: each with its leg, the applications of its deployments and its interface, ordered
 * by creation then id. A binding whose leg or a deployment is missing is left out. One table at a time by ids, put
 * together here: joined, a planner with stale statistics reads the legs and the interfaces of the workspace for each binding.
 */
export async function readHistoricalMapRows(
  mg: EntityManager, tenantId: string, environment: string, lifecycles: string[], companyIds: string[],
): Promise<Array<Record<string, any>>> {
  const bindings: Array<Record<string, any>> = await mg.query(
    `SELECT b.id AS binding_id, b.interface_id, b.interface_leg_id, b.environment, b.source_instance_id, b.target_instance_id,
            b.status AS binding_status
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.environment = $2 ORDER BY b.created_at, b.id`, [tenantId, environment]);
  const byId = async (sql: string, ids: unknown[], ...params: unknown[]) => {
    const wanted = [...new Set(ids.filter(Boolean))];
    return new Map<string, Record<string, any>>((wanted.length ? await mg.query(sql, [tenantId, wanted, ...params]) : [])
      .map((row: Record<string, any>) => [row.id, row]));
  };
  const interfaces = await byId(`SELECT i.id, i.interface_id AS interface_code, i.interface_reference, i.name AS interface_name,
      i.lifecycle AS interface_lifecycle, i.criticality AS interface_criticality, i.classification_incomplete, i.data_category, i.contains_pii,
      i.integration_route_type, i.source_application_id AS logical_source_application_id, i.target_application_id AS logical_target_application_id
     FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND i.lifecycle = ANY($3::text[])${companyIds.length
  ? ` AND ${effectiveCompanyIdsSql('i')} && $4::uuid[]` : ''}`, bindings.map((b) => b.interface_id), lifecycles, ...(companyIds.length ? [companyIds] : []));
  const legs = await byId('SELECT l.id, l.leg_type, l.from_role, l.to_role FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    bindings.map((b) => b.interface_leg_id));
  const deployments = await byId('SELECT d.id, d.application_id FROM app_instances d WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])',
    bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id]));
  return bindings.flatMap(({ binding_id, interface_id, interface_leg_id, environment: env, source_instance_id, target_instance_id, ...technical }) => {
    const [found, l, s, t] = [interfaces.get(interface_id), legs.get(interface_leg_id), deployments.get(source_instance_id), deployments.get(target_instance_id)];
    if (!found || !l || !s || !t) return [];
    const { id: _id, ...intf } = found;
    return [{ binding_id, interface_id, interface_leg_id, leg_type: l.leg_type, from_role: l.from_role, to_role: l.to_role, environment: env,
      source_instance_id, target_instance_id, binding_source_application_id: s.application_id, binding_target_application_id: t.application_id,
      ...technical, ...intf }];
  });
}

/** `ids` by a counter in `direction` (0 for an interface without one), then by id, as the list's SQL order breaks ties. */
function byCounter(ids: string[], counts: Map<string, TargetCounts>, field: TargetCount, direction: string): string[] {
  const sign = direction === 'ASC' ? 1 : -1;
  const value = (id: string) => counts.get(id)?.[field] ?? 0;
  return [...ids].sort((a, b) => sign * (value(a) - value(b)) || (a < b ? -1 : a > b ? 1 : 0));
}

/** Whether the restriction of `i` names a company out of rule, on the ids read before the list (`computedFilterIds`). */
const OUT_OF_RULE = '(i.id = ANY(CAST(:outOfRuleIds AS uuid[])))';

/** Grid columns the interfaces list filters on, by the SQL each one reads. */
const INTERFACE_FILTER_TARGETS: Record<string, FilterTargetConfig> = {
  interface_reference: { expression: 'i.interface_reference' },
  interface_id: { expression: 'i.interface_id' },
  name: { expression: 'i.name' },
  business_process_id: { expression: 'i.business_process_id', textExpression: 'CAST(i.business_process_id AS TEXT)' },
  business_process_name: { expression: 'bp.name' },
  lifecycle: { expression: 'i.lifecycle' },
  criticality: { expression: 'i.criticality' },
  interface_type: { expression: 'i.interface_type' },
  data_category: { expression: 'i.data_category' },
  data_class: { expression: 'i.data_class' },
  contains_pii: { expression: 'i.contains_pii', dataType: 'boolean' },
  created_at: { expression: 'i.created_at', dataType: 'date' },
  companies_out_of_rule: { expression: OUT_OF_RULE, numericExpression: OUT_OF_RULE, dataType: 'boolean' },
};

/** What the quick search looks for: a LIKE pattern, and the interfaces whose other tables hold it (`quickSearch`). */
type QuickSearch = { pattern: string; found: string[] };

/** The columns filtered on values read by ids before the list (`computedFilterIds`). */
const COMPUTED_FILTER_FIELDS = [...END_COLUMNS, 'middleware', 'environment', 'binding_environments', 'integration_pattern', 'data_format',
  'companies', 'restricted_companies'] as const;
type ComputedFilterField = (typeof COMPUTED_FILTER_FIELDS)[number];
/** The interfaces each of these filters keeps, and those whose restriction is out of rule (`OUT_OF_RULE`). */
type ComputedFilterIds = Partial<Record<ComputedFilterField | 'companies_out_of_rule', string[]>>;
const isComputedFilter = (field: string): field is ComputedFilterField => (COMPUTED_FILTER_FIELDS as readonly string[]).includes(field);
const isEndColumn = (field: string): field is (typeof END_COLUMNS)[number] => (END_COLUMNS as readonly string[]).includes(field);

/** The columns whose set filter may exclude values (the others take the values to keep). */
const SUPPORTS_EXCLUDE = (field: string) => isEndColumn(field) || !isComputedFilter(field);

/** The values of a filter of the map: a list or comma-separated, each once. */
function mapCodes(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(',');
  return Array.from(new Set(raw.map((code) => String(code ?? '').trim().toLowerCase()).filter(Boolean)));
}

/** The ids of the companies the map keeps (`companies`: a list or a comma-separated text of ids); a malformed id is a 400. */
function mapCompanyIds(value: unknown): string[] {
  const ids = mapCodes(value);
  if (ids.some((id) => !isUuid(id))) throw new BadRequestException('companies must be a list of company ids.');
  return ids;
}

/**
 * Sort keys. The reference sorts by its number (INT-2 before INT-10). Criticality sorts by its rank in the tenant catalog, from the least severe up,
 * as the connections list does; a value outside the catalog has no rank and sorts last.
 * The business process column sorts by the process name; interface type and data category by their stored code.
 * The columns of the ends (`END_COLUMNS`) sort on values read by ids (`orderByEnds`).
 */
const INTERFACE_SORT_EXPRESSIONS: Record<string, string> = {
  interface_reference: `CAST(NULLIF(substring(i.interface_reference FROM '([0-9]+)$'), '') AS integer)`,
  interface_id: 'i.interface_id',
  name: 'i.name',
  business_process_id: 'bp.name',
  lifecycle: 'i.lifecycle',
  criticality: classificationRankSql('i.criticality', 'sortCritCodes', 'sortCritRanks'),
  interface_type: 'i.interface_type',
  data_category: 'i.data_category',
  contains_pii: 'i.contains_pii',
  created_at: 'i.created_at',
  updated_at: 'i.updated_at',
};

/** The interface list columns that sort alphabetically. */
const INTERFACE_TEXT_SORTS = new Set([
  'interface_id',
  'name',
  'business_process_id',
]);

/**
 * Service for listing, filtering, and querying interfaces.
 */
@Injectable()
export class InterfacesListService extends InterfacesBaseService {
  constructor(
    @InjectRepository(InterfaceEntity) repo: Repository<InterfaceEntity>,
    @InjectRepository(InterfaceLeg) legs: Repository<InterfaceLeg>,
    @InjectRepository(InterfaceMiddlewareApplication) middlewareApps: Repository<InterfaceMiddlewareApplication>,
    @InjectRepository(Application) apps: Repository<Application>,
    @InjectRepository(InterfaceBinding) bindings: Repository<InterfaceBinding>,
    itOpsSettings: ItOpsSettingsService,
  ) {
    super(repo, legs, middlewareApps, apps, bindings, itOpsSettings);
  }

  /**
   * The typed value is read as it is (`\`, `%` and `_` are characters of it), and the interfaces with a job, a flow, a
   * mapping, a middleware, a source or a target of this name. Each table is read once: as one condition per interface, a
   * planner with stale statistics reads a whole table for each of them.
   */
  private async quickSearch(mg: EntityManager, q: string | undefined): Promise<QuickSearch | undefined> {
    if (!q) return undefined;
    const pattern = `%${escapeLikePattern(q)}%`;
    const ids = async (sql: string, ...params: unknown[]) => (await mg.query<Array<{ id: string }>>(sql, params)).map((row) => row.id);
    const found = await interfacesWithJob(mg, pattern);
    found.push(...await ids('SELECT fl.interface_id AS id FROM interface_legs fl WHERE fl.tenant_id = app_current_tenant() AND fl.flow_label ILIKE $1', pattern));
    found.push(...await ids('SELECT ms.interface_id AS id FROM interface_mapping_sets ms WHERE ms.tenant_id = app_current_tenant() AND ms.name ILIKE $1', pattern));
    found.push(...await ids(`SELECT mr.interface_id AS id FROM interface_mapping_rules mr WHERE mr.tenant_id = app_current_tenant()
      AND (mr.title ILIKE $1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(mr.source_bindings)='array' THEN mr.source_bindings ELSE '[]'::jsonb END ||
        CASE WHEN jsonb_typeof(mr.target_bindings)='array' THEN mr.target_bindings ELSE '[]'::jsonb END) f WHERE f->>'path' ILIKE $1))`, pattern));
    const middleware = await ids('SELECT ma.id FROM applications ma WHERE ma.tenant_id = app_current_tenant() AND ma.name ILIKE $1', pattern);
    found.push(...await ids(`SELECT im.interface_id AS id FROM interface_middleware_applications im
      WHERE im.tenant_id = app_current_tenant() AND im.application_id = ANY($1::uuid[])`, middleware));
    // The names as their column shows them: several, the text may run over two of them.
    const ends = [...await this.endColumns(mg)].flatMap(([id, { source_application_name: source, target_application_name: target }]) =>
      [source.text, target.text].flatMap((text) => (text ? [{ id, text }] : [])));
    const named = new Set((await mg.query<Array<{ text: string }>>('SELECT v.text FROM unnest($1::text[]) AS v(text) WHERE v.text ILIKE $2',
      [[...new Set(ends.map((end) => end.text))], pattern])).map((row) => row.text));
    found.push(...ends.filter((end) => named.has(end.text)).map((end) => end.id));
    return { pattern, found: [...new Set(found)] };
  }

  /** The names of the ends and the routes of the workspace's interfaces, or of `interfaceIds`. */
  private async endColumns(mg: EntityManager, interfaceIds?: string[]): Promise<Map<string, EndColumns>> {
    const { tenantId, rows } = await this.workspaceInterfaces(mg, interfaceIds);
    return readEndColumns(mg, tenantId, await readBusinessSides(mg, tenantId, rows));
  }

  /** `ids` by a column of the ends, then by id, as `applySort` orders the other columns. */
  private async orderByEnds(mg: EntityManager, ids: string[], sort: { field: string; direction: string }): Promise<string[]> {
    const field = sort.field as (typeof END_COLUMNS)[number];
    const columns = await this.endColumns(mg, ids);
    const key = field === 'integration_route_type' ? 'r.value' : (await textSortKey(mg))('r.value');
    return (await mg.query<Array<{ id: string }>>(`SELECT r.id::text AS id FROM unnest($1::uuid[], $2::text[]) AS r(id, value)
      ORDER BY ${key} ${sort.direction === 'ASC' ? 'ASC' : 'DESC'} NULLS LAST, r.id ASC`, [ids, ids.map((id) => columns.get(id)?.[field].text ?? null)]))
      .map((row) => row.id);
  }

  /**
   * The interfaces of the current tenant matching the quick search and the grid's filter model.
   * `list` and `listIds` both start from it, so the rows and the prev/next ids always agree.
   * `computedIds` are the interfaces the filters on computed values keep (`computedFilterIds`, always read: they have no SQL here).
   * `keptInterfaceIds` (target projection with an instance filter, `targetRows`) keeps only these interfaces, by id.
   * Without `readsProcesses`, a filter on the business process sees no value.
   */
  private buildFilteredQuery(
    repo: Repository<InterfaceEntity>, search: QuickSearch | undefined, filters: any, computedIds: ComputedFilterIds,
    readsProcesses: boolean, keptInterfaceIds?: string[],
  ): SelectQueryBuilder<InterfaceEntity> {
    const qb = repo.createQueryBuilder('i');
    qb.leftJoin('business_processes', 'bp', 'bp.id = i.business_process_id AND bp.tenant_id = i.tenant_id');
    qb.where('i.tenant_id = app_current_tenant()');
    if (keptInterfaceIds) qb.andWhere('i.id = ANY(CAST(:keptInterfaceIds AS uuid[]))', { keptInterfaceIds });

    if (search) {
      qb.andWhere(
        new Brackets((expr) => {
          expr.where(`i.name ILIKE :q OR i.interface_reference ILIKE :q OR i.interface_id ILIKE :q OR i.business_purpose ILIKE :q
            OR i.id = ANY(CAST(:found AS uuid[]))`, {
            q: search.pattern, found: search.found,
          });
        }),
      );
    }

    if (!filters || typeof filters !== 'object') return qb;
    assertSetFilterModes(filters, SUPPORTS_EXCLUDE);
    const nextParam = createParamNameGenerator('ifl');
    for (const [field, model] of Object.entries(filters)) {
      if (isComputedFilter(field)) {
        // Each column matches independently, even when the matching legs differ: the interfaces it keeps (`computedFilterIds`).
        const kept = computedIds[field];
        const param = nextParam();
        if (kept) qb.andWhere(`i.id = ANY(CAST(:${param} AS uuid[]))`, { [param]: kept });
        continue;
      }
      const target = !readsProcesses && isProcessField(field) ? { expression: 'CAST(NULL AS TEXT)' } : INTERFACE_FILTER_TARGETS[field];
      if (!target) continue;
      const condition = compileAgFilterCondition(model, target, nextParam);
      // Parenthesized, so no condition can widen the tenant predicate above.
      if (condition) {
        qb.andWhere(`(${condition.sql})`, { ...condition.params, ...(field === 'companies_out_of_rule' ? { outOfRuleIds: computedIds[field] ?? [] } : {}) });
      }
    }
    return qb;
  }

  /**
   * The interfaces each filter on computed values keeps: those one of whose values, or the blank value when there is
   * none, meets its condition. The values are the codes of the flows, the environments of the usages, the names of the
   * sources, targets and companies (`interface-served-companies.ts`, or those of the restriction), the references of the
   * middlewares. The condition runs on the values of the workspace's interfaces read by ids: joined for each interface, a
   * planner with stale statistics reads the legs of the workspace each time.
   */
  private async computedFilterIds(mg: EntityManager, filters: any): Promise<ComputedFilterIds> {
    const out: ComputedFilterIds = {};
    const fields = COMPUTED_FILTER_FIELDS.filter((field) => filters && typeof filters === 'object' && field in filters);
    const outOfRule = !!filters && typeof filters === 'object' && 'companies_out_of_rule' in filters;
    if (!fields.length && !outOfRule) return out;
    assertSetFilterModes(filters, SUPPORTS_EXCLUDE);
    // A value is text: a date or number model would convert every value of the workspace.
    for (const field of fields) {
      const models = [filters[field], ...(Array.isArray(filters[field]?.conditions) ? filters[field].conditions : [])];
      if (models.some((model) => ['date', 'number'].includes(model?.filterType))) {
        throw interfaceQueryInvalid(field, `The ${field} column takes a text or set filter.`);
      }
    }
    const { tenantId, rows } = await this.workspaceInterfaces(mg);
    const ids = rows.map((row) => row.id);
    if (outOfRule) {
      out.companies_out_of_rule = [...await readInterfaceRestrictions(mg, tenantId, ids)].filter(([, links]) => links.some((link) => link.out_of_rule)).map(([id]) => id);
    }
    const wants = (...some: ComputedFilterField[]) => some.some((field) => fields.includes(field));
    const ends = wants(...END_COLUMNS) ? await readEndColumns(mg, tenantId, await readBusinessSides(mg, tenantId, rows)) : null;
    const codes = wants('integration_pattern', 'data_format') ? await readFlowCodes(mg, tenantId, ids) : null;
    const middleware = wants('middleware') ? await readMiddleware(mg, tenantId, ids) : null;
    const companies = wants('companies') ? await readServedCompanyNames(mg, tenantId, ids) : null;
    const restricted = wants('restricted_companies') ? await readRestrictionNames(mg, tenantId, ids) : null;
    const usages: Array<{ interface_id: string; environment: string }> = wants('environment', 'binding_environments') ? await mg.query(
      'SELECT DISTINCT b.interface_id::text AS interface_id, b.environment FROM interface_bindings b WHERE b.tenant_id = $1', [tenantId]) : [];
    for (const field of fields) {
      // A negated model on an end keeps the interfaces none of whose values meets the positive one.
      const given = filters[field];
      // The blank value of the restriction is also written ''.
      const model = field === 'restricted_companies' && Array.isArray(given?.values)
        ? { ...given, values: given.values.map((value: unknown) => (value === '' ? null : value)) } : given;
      const positive = !isEndColumn(field) ? null : isExcludeSetModel(model) ? { ...model, mode: 'include' }
        : model?.type === 'notEqual' ? { ...model, type: 'equals' } : model?.type === 'notContains' ? { ...model, type: 'contains' } : null;
      const condition = compileAgFilterCondition(positive ?? model, { expression: 'v.value' }, createParamNameGenerator('cmp'));
      if (!condition) continue;
      const named = (names: string[]) => (normalizeAgFilterModel(model)?.filterType === 'set' ? names : [names.join(', ')]);
      const valuesOf = (id: string): Array<string | null> => {
        if (isEndColumn(field)) return ends!.get(id)![field].values;
        if (field === 'middleware') return (middleware!.get(id) ?? []).map((application) => application.reference);
        if (field === 'companies') return named(companies!.get(id)!);
        if (field === 'restricted_companies') return named(restricted!.get(id) ?? []);
        return codes!.get(id)![field as FlowField];
      };
      // An interface without a usage has no environment, not a blank one.
      const pairs = field === 'environment' || field === 'binding_environments'
        ? usages.map((usage): [string, string | null] => [usage.interface_id, usage.environment])
        : ids.flatMap((id): Array<[string, string | null]> => {
          const values = valuesOf(id);
          return values.length ? values.map((value) => [id, value]) : [[id, null]];
        });
      const [sql, params] = mg.connection.driver.escapeQueryWithParameters(
        `SELECT DISTINCT v.interface_id::text AS id FROM unnest(CAST(:valueInterfaceIds AS uuid[]), CAST(:computedValues AS text[])) AS v(interface_id, value)
          WHERE (${condition.sql})`, { ...condition.params, valueInterfaceIds: pairs.map(([id]) => id), computedValues: pairs.map(([, value]) => value) }, {});
      const met = (await mg.query(sql, params)).map((row: { id: string }) => row.id);
      const refused = positive && new Set(met);
      out[field] = refused ? ids.filter((id) => !refused.has(id)) : met;
    }
    return out;
  }

  /** The session's workspace and its interfaces, or those of `ids`. Without a workspace, a null id: the reads find nothing. */
  private async workspaceInterfaces(mg: EntityManager, ids?: string[]): Promise<{ tenantId: string; rows: Header[] }> {
    const [{ tenant_id: tenantId }] = await mg.query('SELECT app_current_tenant() AS tenant_id');
    const rows: Header[] = await mg.query(`SELECT i.id::text AS id, i.source_application_id, i.target_application_id, i.integration_route_type
      FROM interfaces i WHERE i.tenant_id = $1 AND ($2::uuid[] IS NULL OR i.id = ANY($2::uuid[]))`, [tenantId, ids ?? null]);
    return { tenantId, rows };
  }

  /** The target projection's instance selection, once its reader is checked; null for the historical projection. */
  private async targetSelection(mg: EntityManager, opts?: InterfaceListOptions): Promise<InterfaceInstanceSelection | null> {
    if (!opts?.usageReader) {
      if (opts?.interfaceInstanceSelection) throw new Error('An interface instance selection needs its usage reader.');
      return null;
    }
    await assertInterfaceUsageReader(mg, opts.usageReader);
    return opts.interfaceInstanceSelection ?? parseInterfaceInstanceSelection({});
  }

  /**
   * What the target projection reads of its selection before the list: the kept instances, once, when an instance
   * filter or a sort on a counter needs them all, and the interfaces an instance filter keeps (`interfaceIds`).
   */
  private async targetRows(mg: EntityManager, tenantId: string, selection: InterfaceInstanceSelection, sortField: string) {
    const filtered = hasInterfaceInstanceFilter(selection);
    const counterSort = isTargetCount(sortField) ? sortField : null;
    const kept = filtered || counterSort ? await readKeptInterfaceInstances(mg, tenantId, selection) : null;
    const interfaceIds = filtered ? [...new Set(kept!.map((row) => row.interface_id))] : undefined;
    return { kept, counterSort, interfaceIds };
  }

  /**
   * Orders a query built by buildFilteredQuery; the id breaks ties so pages never overlap. A sort on a counter of the
   * target projection, or on a column of the ends, is made in `list` and `listIds`, on the values read by id.
   */
  private async applySort(
    qb: SelectQueryBuilder<InterfaceEntity>, sort: { field: string; direction: string }, mg: EntityManager, readsProcesses: boolean,
  ): Promise<void> {
    const expressions = INTERFACE_SORT_EXPRESSIONS;
    const field = expressions[sort.field] && (readsProcesses || !isProcessField(sort.field)) ? sort.field : 'interface_reference';
    const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC';
    if (field === 'criticality') {
      // The rows all belong to the session tenant (see buildFilteredQuery): rank with its catalog.
      const rows: Array<{ tenant_id: string | null }> = await mg.query(`SELECT app_current_tenant() AS tenant_id`);
      const tenantId = rows[0]?.tenant_id;
      const levels = tenantId ? (await this.itOpsSettings.getClassificationCatalog(tenantId, { manager: mg })).businessCriticalityLevels : [];
      qb.setParameters({ sortCritCodes: levels.map((level) => level.code), sortCritRanks: levels.map((level) => level.rank) });
    }
    // Parenthesized: TypeORM would take a bare `i.name` for the entity column and rename it.
    // Text alphabetically, case and accents ignored (`textSortKey`).
    const expression = `(${expressions[field]})`;
    qb.addSelect(INTERFACE_TEXT_SORTS.has(field) ? (await textSortKey(mg))(expression) : expression, 'list_sort_key');
    qb.orderBy('list_sort_key', direction, 'NULLS LAST').addOrderBy('i.id', 'ASC');
  }

  /**
   * List interfaces with filtering, sorting, and pagination.
   */
  async list(query: any, opts?: InterfaceListOptions) {
    const repo = this.getRepo(opts?.manager);
    const selection = await this.targetSelection(opts?.manager ?? repo.manager, opts);
    const { page, limit, skip, sort, q, filters } = parsePagination(query);
    const mg = opts?.manager ?? repo.manager;
    const tenantId = opts?.usageReader?.tenantId ?? '';
    const target = selection ? await this.targetRows(mg, tenantId, selection, sort.field) : null;
    if (target?.interfaceIds?.length === 0) return { items: [], total: 0, page, limit };
    const qb = this.buildFilteredQuery(repo, await this.quickSearch(mg, q), filters, await this.computedFilterIds(mg, filters), readsBusinessProcesses(opts), target?.interfaceIds);
    qb.addSelect('bp.name', 'business_process_name');

    let total: number;
    let counts = new Map<string, TargetCounts>();
    let order: string[] | null = null;
    if (target?.counterSort) {
      // A sort on a counter: the counters of every interface kept, then the page in that order.
      const ids = (await qb.clone().select('i.id', 'id').getRawMany<{ id: string }>()).map((row) => row.id);
      counts = await readTargetCounts(mg, tenantId, target.kept!, ids);
      order = byCounter(ids, counts, target.counterSort, sort.direction).slice(skip, skip + limit);
      total = ids.length;
      qb.andWhere('i.id = ANY(CAST(:pageIds AS uuid[]))', { pageIds: order });
    } else if (isEndColumn(sort.field)) {
      const ids = (await qb.clone().select('i.id', 'id').getRawMany<{ id: string }>()).map((row) => row.id);
      order = (await this.orderByEnds(mg, ids, sort)).slice(skip, skip + limit);
      total = ids.length;
      qb.andWhere('i.id = ANY(CAST(:pageIds AS uuid[]))', { pageIds: order });
    } else {
      total = await qb.clone().getCount();
      await this.applySort(qb, sort, mg, readsBusinessProcesses(opts));
      qb.skip(skip).take(limit);
    }

    const read = order?.length === 0 ? { raw: [], entities: [] } : await qb.getRawAndEntities();
    const rank = new Map((order ?? []).map((id, i) => [id, i]));
    const rows = read.entities.map((entity, idx) => ({ entity, raw: read.raw[idx] }))
      .sort((a, b) => (order ? rank.get(a.entity.id)! - rank.get(b.entity.id)! : 0));
    const entities = rows.map((row) => row.entity);
    const raw = rows.map((row) => row.raw);
    const pageIds = entities.map((e) => e.id);
    if (target && !target.counterSort) {
      // The counters of the page's interfaces only, over all the kept instances an instance filter already read.
      counts = await readTargetCounts(mg, tenantId, target.kept ?? await readKeptInterfaceInstances(mg, tenantId, selection!, pageIds), pageIds);
    }
    const business = await readBusinessRoutes(mg, entities[0]?.tenant_id ?? '', entities);
    let bindingsAgg: Record<string, { total: number; environments: number; envs: string[] }> = {};
    let deploymentIdsByInterface = new Map<string, string[]>();
    if (pageIds.length > 0) {
      const manager = opts?.manager ?? repo.manager;
      const rows: Array<{ interface_id: string; total: string; environments: string; envs: string | null }> = await manager.query(
        `SELECT b.interface_id,
                COUNT(*)::text as total,
                COUNT(DISTINCT b.environment)::text as environments,
                STRING_AGG(DISTINCT b.environment, ',') as envs
         FROM interface_bindings b
         WHERE b.tenant_id = app_current_tenant()
           AND b.interface_id = ANY($1)
         GROUP BY b.interface_id`,
        [pageIds],
      );
      // The deployments of the source and the target its bindings name (the middleware's aside), one table at a time by ids:
      // joined, a planner with stale statistics reads the workspace's bindings for each interface.
      const named: Array<{ interface_id: string; source_instance_id: string | null; target_instance_id: string | null }> = await manager.query(
        `SELECT b.interface_id, b.source_instance_id, b.target_instance_id FROM interface_bindings b
          WHERE b.tenant_id = app_current_tenant() AND b.interface_id = ANY($1)`, [pageIds]);
      const endIds = [...new Set(named.flatMap((b) => [b.source_instance_id, b.target_instance_id]).filter((id): id is string => !!id))];
      const applicationOf = new Map<string, string>((endIds.length ? await manager.query(
        'SELECT d.id::text AS id, d.application_id FROM app_instances d WHERE d.tenant_id = app_current_tenant() AND d.id = ANY($1::uuid[])', [endIds],
      ) : []).map((d: { id: string; application_id: string }) => [d.id, d.application_id]));
      const deployments = new Map<string, Set<string>>();
      for (const binding of named) {
        const route = business.get(binding.interface_id)!;
        const ids = deployments.get(binding.interface_id) ?? new Set<string>();
        for (const id of [binding.source_instance_id, binding.target_instance_id]) {
          const app = id && applicationOf.get(id);
          if (id && app && (route.sources.includes(app) || route.targets.includes(app))) ids.add(id);
        }
        deployments.set(binding.interface_id, ids);
      }
      deploymentIdsByInterface = new Map([...deployments].map(([id, ids]) => [id, [...ids].sort()]));
      bindingsAgg = Object.fromEntries(
        rows.map((r) => {
          const envList =
            (r.envs || '')
              .split(',')
              .map((e) => e.trim())
              .filter((e) => e.length > 0) || [];
          return [
            r.interface_id,
            {
              total: Number(r.total),
              environments: Number(r.environments),
              envs: envList,
            },
          ];
        }),
      );
    }

    // The Companies column (those really served), the restriction and its I2 flag, one batch for the page.
    const served = await readServedCompanyIds(mg, entities[0]?.tenant_id ?? '', pageIds);
    const servedNames = await readServedCompanyNames(mg, entities[0]?.tenant_id ?? '', pageIds, served);
    const group = entities.length ? await readGroupCompanyIds(mg, entities[0].tenant_id) : [];
    const restrictions = await readInterfaceRestrictions(mg, entities[0]?.tenant_id ?? '', pageIds);

    // The deployments its bindings name, each with the pieces of its label: one environment may hold several.
    const designations = entities.length > 0
      ? await readDeploymentDesignations(opts?.manager ?? repo.manager, entities[0].tenant_id, [...deploymentIdsByInterface.values()].flat())
      : new Map();

    const applicationIds = [...new Set([...business.values()].flatMap(r => [...r.sources, ...r.targets]))];
    const names = new Map<string, string>(applicationIds.length ? (await mg.query<Array<{id: string; name: string}>>(
      'SELECT id, name FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY name, id',
      [entities[0].tenant_id, applicationIds])).map(a => [a.id, a.name]) : []);
    const label = (ids: string[]) => ids.map(id => names.get(id)).filter(Boolean).sort().join(', ') || null;
    const middleware = entities.length
      ? await readMiddleware(opts?.manager ?? repo.manager, entities[0].tenant_id, pageIds)
      : new Map();
    const flows = await readFlowCodes(opts?.manager ?? repo.manager, entities[0]?.tenant_id ?? '', pageIds);

    const items = entities.map((entity, idx) => {
      const base: any = { ...entity };
      const r = business.get(entity.id)!;
      base.source_application_id = only<string>(r.sources);
      base.target_application_id = only<string>(r.targets);
      base.integration_route_type = only<string>(r.routes);
      if (r.routes.length > 1) base.integration_routes = r.routes;
      base.source_application_name = label(r.sources);
      base.target_application_name = label(r.targets);
      base.business_process_name = raw[idx]?.business_process_name || null;
      base.integration_pattern = flows.get(entity.id)!.integration_pattern;
      base.data_format = flows.get(entity.id)!.data_format;
      base.middleware = middleware.get(entity.id) ?? [];
      const agg = bindingsAgg[entity.id];
      base.bindings_count = agg?.total ?? 0;
      base.environment_coverage = agg?.environments ?? 0;
      base.binding_environments = agg?.envs ?? [];
      base.binding_deployments = deploymentRefs(designations, deploymentIdsByInterface.get(entity.id) ?? []);
      const restriction = restrictions.get(entity.id) ?? [];
      base.companies = servedNames.get(entity.id) ?? [];
      const own = new Set(served.get(entity.id));
      base.whole_group = group.length > 0 && group.every((id) => own.has(id));
      base.restricted_companies = restriction.map((link) => link.name);
      base.companies_out_of_rule = restriction.some((link) => link.out_of_rule);
      if (selection) {
        for (const field of INTERFACE_TARGET_COUNTS) base[field] = counts.get(entity.id)?.[field] ?? 0;
        base.interface_instance_environments = counts.get(entity.id)?.interface_instance_environments ?? [];
      }
      return withReadableProcess(base, opts);
    });

    return { items, total, page, limit };
  }

  async listIds(query: any, opts?: InterfaceListOptions): Promise<{ ids: string[]; refs: string[]; total: number }> {
    const repo = this.getRepo(opts?.manager);
    const selection = await this.targetSelection(opts?.manager ?? repo.manager, opts);
    const { sort, q, filters } = parsePagination(query);
    if (opts?.interfaceIds && !opts.interfaceIds.length) return { ids: [], refs: [], total: 0 };
    const mg = opts?.manager ?? repo.manager;
    const tenantId = opts?.usageReader?.tenantId ?? '';
    // The kept instances only for an instance filter or a sort on a counter (no column filter reads them).
    const target = selection ? await this.targetRows(mg, tenantId, selection, sort.field) : null;
    if (target?.interfaceIds?.length === 0) return { ids: [], refs: [], total: 0 };
    const qb = this.buildFilteredQuery(repo, await this.quickSearch(mg, q), filters, await this.computedFilterIds(mg, filters), readsBusinessProcesses(opts), target?.interfaceIds)
      .select('i.id', 'id').addSelect('i.interface_reference', 'ref');
    if (opts?.interfaceIds) qb.andWhere('i.id = ANY(CAST(:restrictedIds AS uuid[]))', { restrictedIds: opts.interfaceIds });
    const total = await qb.clone().getCount();
    const limit = Math.min(Math.max(Number(query?.limit) || 10000, 1), 10000);
    let rows: Array<{ id: string; ref: string | null }>;
    if (target?.counterSort) {
      const all = await qb.getRawMany<{ id: string; ref: string | null }>();
      const counts = await readTargetCounts(mg, tenantId, target.kept!, all.map((row) => row.id));
      const refOf = new Map(all.map((row) => [row.id, row.ref]));
      rows = byCounter([...refOf.keys()], counts, target.counterSort, sort.direction).slice(0, limit)
        .map((id) => ({ id, ref: refOf.get(id) ?? null }));
    } else if (isEndColumn(sort.field)) {
      const refOf = new Map((await qb.getRawMany<{ id: string; ref: string | null }>()).map((row) => [row.id, row.ref]));
      rows = (await this.orderByEnds(mg, [...refOf.keys()], sort)).slice(0, limit).map((id) => ({ id, ref: refOf.get(id) ?? null }));
    } else {
      await this.applySort(qb, sort, mg, readsBusinessProcesses(opts));
      // limit, not take: with joins TypeORM only applies take through its entity paging.
      rows = await qb.limit(limit).getRawMany<{ id: string; ref: string | null }>();
    }
    const navRows = rows.filter((row) => Boolean(row.id));
    const ids = navRows.map((row) => row.id);
    const refs = navRows.map((row) => row.ref || row.id);
    return { ids, refs, total };
  }

  /**
   * Values of the business process filter: the processes the tenant's interfaces use, by name,
   * and null when some interface has none. Empty for a person who does not read the business processes.
   */
  async businessProcessFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
    if (!readsBusinessProcesses(opts)) return [];
    const mg = opts?.manager ?? this.repo.manager;
    const rows: Array<{ id: string | null; name: string | null }> = await mg.query(
      `SELECT DISTINCT i.business_process_id AS id, bp.name
       FROM interfaces i
       LEFT JOIN business_processes bp ON bp.id = i.business_process_id AND bp.tenant_id = i.tenant_id
       WHERE i.tenant_id = app_current_tenant()
         AND (i.business_process_id IS NULL OR bp.id IS NOT NULL)
       ORDER BY bp.name NULLS FIRST`,
    );
    return rows.map((row) => ({ value: row.id, label: row.id ? row.name : null }));
  }

  async flowFilterValues(field: FlowField, opts?: ServiceOpts): Promise<Array<string | null>> {
    const group = flowGroup(field);
    const rows: Array<{ code: string | null }> = await (opts?.manager ?? this.repo.manager).query(
      `SELECT DISTINCT ${group.expression} AS code FROM interfaces i ${group.joins[0]}
       WHERE i.tenant_id = app_current_tenant() ORDER BY code`,
    );
    return rows.map(({ code }) => code);
  }

  /** The reference keeps equally named applications distinct in saved views, even after a rename. */
  async middlewareFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
    return (opts?.manager ?? this.repo.manager).query(
      `SELECT DISTINCT ma.sequential_id AS value, ma.name AS label
         FROM interfaces i ${middlewareJoins('i').join(' ')}
        WHERE i.tenant_id = app_current_tenant()
        ORDER BY label, value`,
    );
  }

  /**
   * Values of the Companies filter: the names of the companies the tenant's interfaces serve, as the
   * column shows them, and null when some interface has none. Read with the interfaces permission.
   */
  async companyFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
    const mg = opts?.manager ?? this.repo.manager;
    const { tenantId, rows: interfaces } = await this.workspaceInterfaces(mg);
    const ids = interfaces.map((row) => row.id);
    const served = [...(await readServedCompanyIds(mg, tenantId, ids)).values()];
    const rows: Array<{ name: string }> = await mg.query(
      'SELECT DISTINCT c.name FROM companies c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[]) ORDER BY c.name', [tenantId, [...new Set(served.flat())]]);
    const values = rows.map((row) => ({ value: row.name as string | null, label: row.name as string | null }));
    return served.some((companies) => !companies.length) ? [...values, { value: null, label: null }] : values;
  }

  /** The interfaces of an application; with a usage reader, one entry per interface instance and deployment. */
  listByApplication(applicationId: string, tenantId: string, opts: TargetListOptions): ReturnType<typeof readApplicationInterfaces>;
  listByApplication(applicationId: string, tenantId: string, opts?: HistoricalListOptions): HistoricalApplicationInterfaces;
  listByApplication(applicationId: string, tenantId: string, opts?: InterfaceListOptions):
    Promise<Awaited<ReturnType<typeof readApplicationInterfaces> | HistoricalApplicationInterfaces>>;
  async listByApplication(applicationId: string, tenantId: string, opts?: InterfaceListOptions) {
    if (opts?.usageReader) {
      return readApplicationInterfaces(opts.manager ?? this.repo.manager, tenantId, opts.usageReader, applicationId,
        opts.interfaceInstanceSelection);
    }
    if (opts?.interfaceInstanceSelection) throw new Error('An interface instance selection needs its usage reader.');
    return this.historicalByApplication(applicationId, tenantId, opts);
  }

  /**
   * The interfaces of an application: one row per interface and environment it is bound in, and
   * one row with `environment: null` for an interface the application is the source or target of
   * that has no binding yet. Count interfaces by distinct `id`.
   */
  private async historicalByApplication(applicationId: string, tenantId: string, opts?: ServiceOpts) {
    if (!tenantId) throw new Error('Tenant context is required');
    const appId = this.normalizeRequiredText(applicationId, 'applicationId');
    const mg = opts?.manager ?? this.repo.manager;

    // Ensure the application exists (re-uses existing helper)
    await this.ensureApplication(appId, mg);
    // One table at a time by ids, the rows chosen here: joined, a planner with stale statistics reads the legs and the
    // usages of the workspace for each interface. The ids are compared in SQL (`= $n`), as the joined read did.
    const idsOf = async (sql: string, params: unknown[]) => (await mg.query(sql, params)).map((row: { id: string }) => row.id) as string[];
    const declaring = new Set(await idsOf('SELECT m.interface_id::text AS id FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.application_id = $2',
      [tenantId, appId]));
    const ends = await idsOf(interfacesAtApplication, [tenantId, appId]);
    const candidates = [...new Set([...ends, ...declaring])];
    if (!candidates.length) return { items: [] };
    await assertLegacyStructure(mg, tenantId, candidates);
    const interfaces: Array<{ id: string; interface_reference: string; interface_code: string; name: string; integration_route_type: string;
      source_application_id: string | null; target_application_id: string | null; at_end: boolean }> = await mg.query(
      `SELECT i.id, i.interface_reference, i.interface_id AS interface_code, i.name, i.integration_route_type, i.source_application_id,
              i.target_application_id, (i.source_application_id = $3 OR i.target_application_id = $3) IS TRUE AS at_end
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY i.id`, [tenantId, candidates, appId]);
    // Ordered by environment (the database's collation), then creation, then id.
    const bindings: Array<{ interface_id: string; environment: string; interface_leg_id: string | null; source_instance_id: string;
      target_instance_id: string }> = await mg.query(
      `SELECT b.interface_id, b.environment, b.interface_leg_id, b.source_instance_id, b.target_instance_id
         FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])
        ORDER BY b.environment, b.created_at, b.id`, [tenantId, candidates]);
    const legs = new Set(await idsOf('SELECT l.id FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
      [tenantId, [...new Set(bindings.map((b) => b.interface_leg_id).filter(Boolean))]]));
    const deployments = new Map<string, boolean>((await mg.query(
      'SELECT d.id, (d.application_id = $3) IS TRUE AS ours FROM app_instances d WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])',
      [tenantId, [...new Set(bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id]))], appId]))
      .map((row: { id: string; ours: boolean }) => [row.id, row.ours]));
    const applications = new Map<string, { id: string; name: string; sequential_id: string }>((await mg.query(
      'SELECT a.id, a.name, a.sequential_id FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
      [tenantId, [...new Set(interfaces.flatMap((i) => [i.source_application_id, i.target_application_id]).filter(Boolean))]]))
      .map((row: { id: string; name: string; sequential_id: string }) => [row.id, row]));

    // A usage counts when its leg and both deployments exist. In each environment of an interface, the first usage that
    // names a deployment of the application, else the first one: through a middleware, the step that does not reach it
    // must not hide the one that does. An interface without any usage: listed for its source and target applications.
    const interfaceOf = new Map(interfaces.map((row) => [row.id, row]));
    const environments = new Map<string, number>();
    const bound = new Set<string>();
    const chosen = new Map<string, Map<string, { deployment: string | null; reaches: boolean }>>();
    for (const b of bindings) {
      if (!environments.has(b.environment)) environments.set(b.environment, environments.size);
      const [source, target] = [deployments.get(b.source_instance_id), deployments.get(b.target_instance_id)];
      if (!b.interface_leg_id || !legs.has(b.interface_leg_id) || source == null || target == null) continue;
      bound.add(b.interface_id);
      if (!interfaceOf.get(b.interface_id)?.at_end && !declaring.has(b.interface_id)) continue;
      const reaches = source || target;
      const held = chosen.get(b.interface_id) ?? chosen.set(b.interface_id, new Map()).get(b.interface_id)!;
      if (held.has(b.environment) && (held.get(b.environment)!.reaches || !reaches)) continue;
      held.set(b.environment, { reaches, deployment: source ? b.source_instance_id : target ? b.target_instance_id : null });
    }
    const rows = interfaces.flatMap((row) => (bound.has(row.id)
      ? [...(chosen.get(row.id) ?? [])].sort(([a], [b]) => environments.get(a)! - environments.get(b)!)
        .map(([environment, { deployment }]) => ({ row, environment: environment as string | null, deployment }))
      : row.at_end ? [{ row, environment: null, deployment: null }] : []));

    // The declared middlewares by name, the id breaking ties.
    const rowIds = [...new Set(rows.map(({ row }) => row.id))];
    const middleware = await readDeclaredMiddleware(mg, tenantId, rowIds, 'a.name, a.id');
    const designations = await readDeploymentDesignations(mg, tenantId, rows.map(({ deployment }) => deployment));
    const items = rows.map(({ row, environment, deployment }) => {
      const [source, target] = [applications.get(row.source_application_id!), applications.get(row.target_application_id!)];
      return {
        id: row.id,
        interface_reference: row.interface_reference,
        interface_id: row.interface_code,
        name: row.name,
        environment,
        source_application_id: source?.id ?? null,
        source_application_name: source?.name ?? null,
        source_application_reference: source?.sequential_id ?? null,
        target_application_id: target?.id ?? null,
        target_application_name: target?.name ?? null,
        target_application_reference: target?.sequential_id ?? null,
        middleware_application_ids: (middleware.get(row.id) ?? []).map((application) => application.id),
        middleware_application_names: (middleware.get(row.id) ?? []).map((application) => application.name),
        via_middleware: row.integration_route_type === 'via_middleware' || declaring.has(row.id),
        // The application's deployment this row's usage names: an environment may hold several.
        deployment: deployment ? designations.get(deployment.toLowerCase()) ?? null : null,
      };
    });

    return { items };
  }

  /** The interface map; with a usage reader, the target projection, whose selection comes from the options only (Prod by default). */
  getMap(query: any, tenantId: string, opts: TargetListOptions): Promise<InterfaceMap>;
  getMap(query: any, tenantId: string, opts?: HistoricalListOptions): HistoricalInterfaceMap;
  getMap(query: any, tenantId: string, opts?: InterfaceListOptions): Promise<InterfaceMap | Awaited<HistoricalInterfaceMap>>;
  async getMap(query: any, tenantId: string, opts?: InterfaceListOptions) {
    if (opts?.usageReader) {
      const manager = opts.manager ?? this.repo.manager;
      const settings = await this.itOpsSettings.getSettings(tenantId, { manager });
      const lifecycles = this.normalizeLifecycleFilters(query?.lifecycles, (settings.lifecycleStates || []).map((item) => item.code));
      const selection = opts.interfaceInstanceSelection ?? parseInterfaceInstanceSelection({ environment: 'prod' });
      const interfaceTypes = mapCodes(query?.interface_types);
      return readInterfaceMap(manager, tenantId, opts.usageReader, { selection, lifecycles, interfaceTypes });
    }
    if (opts?.interfaceInstanceSelection) throw new Error('An interface instance selection needs its usage reader.');
    return this.historicalMap(query, tenantId, opts);
  }

  /** The interface map by flow, whether the flows are deployed or not. */
  async getFlowMap(query: any, tenantId: string, opts: TargetListOptions): Promise<InterfaceFlowMap> {
    const manager = opts.manager ?? this.repo.manager;
    const settings = await this.itOpsSettings.getSettings(tenantId, { manager });
    return readInterfaceFlowMap(manager, tenantId, opts.usageReader, {
      lifecycles: this.normalizeLifecycleFilters(query?.lifecycles, (settings.lifecycleStates || []).map((item) => item.code)),
      interfaceTypes: mapCodes(query?.interface_types), companyIds: mapCompanyIds(query?.companies),
    });
  }

  /**
   * Get map data for interface visualization.
   */
  private async historicalMap(query: any, tenantId: string, opts?: ServiceOpts) {
    if (!tenantId) {
      throw new Error('Tenant context is required');
    }
    const manager = opts?.manager ?? this.repo.manager;
    const environment = this.normalizeEnvironment(query?.environment);
    const settings = await this.itOpsSettings.getSettings(tenantId, { manager });
    const allowedLifecycles = (settings.lifecycleStates || []).map((item) => item.code);
    const lifecycleFilters = this.normalizeLifecycleFilters(query?.lifecycles, allowedLifecycles);
    const includeBindings = String(query?.includeBindings ?? 'true').toLowerCase() !== 'false';
    // The companies chosen: the interfaces one of whose effective companies is chosen, and their applications.
    const companyIds = mapCompanyIds(query?.companies);
    const bindingRows = await readHistoricalMapRows(manager, tenantId, environment, lifecycleFilters, companyIds);

    await assertLegacyStructure(manager, tenantId, [...new Set<string>(bindingRows.map(r => r.interface_id))]);
    if (bindingRows.length === 0) {
      return {
        environment,
        lifecycles: lifecycleFilters,
        companies: companyIds,
        nodes: [],
        interfaces: [],
        bindings: includeBindings ? [] : undefined,
      };
    }

    type InterfaceAccumulator = {
      id: string;
      interface_code: string;
      interface_reference: string;
      name: string;
      lifecycle: string;
      criticality: string | null;
      classification_incomplete: boolean;
      data_category: string | null;
      contains_pii: boolean;
      integration_route_type: RouteType;
      source_application_id: string;
      target_application_id: string;
      bindingsCount: number;
      middlewareIds: Set<string>;
    };

    const interfacesById = new Map<string, InterfaceAccumulator>();
    const bindingsForResponse: any[] = [];
    const applicationIds = new Set<string>();

    const jobs = await readFlowJobs(manager, tenantId, includeBindings ? bindingRows.map((row) => row.binding_id) : [], 'binding_id');
    for (const row of bindingRows) {
      const existing = interfacesById.get(row.interface_id);
      if (!existing) {
        interfacesById.set(row.interface_id, {
          id: row.interface_id,
          interface_code: row.interface_code,
          interface_reference: row.interface_reference,
          name: row.interface_name,
          lifecycle: row.interface_lifecycle,
          criticality: row.interface_criticality,
          classification_incomplete: !!row.classification_incomplete,
          data_category: row.data_category,
          contains_pii: !!row.contains_pii,
          integration_route_type: row.integration_route_type as RouteType,
          source_application_id: row.logical_source_application_id,
          target_application_id: row.logical_target_application_id,
          bindingsCount: 0,
          middlewareIds: new Set<string>(),
        });
      }
      const acc = interfacesById.get(row.interface_id)!;
      acc.bindingsCount += 1;

      if (row.logical_source_application_id) {
        applicationIds.add(row.logical_source_application_id);
      }
      if (row.logical_target_application_id) {
        applicationIds.add(row.logical_target_application_id);
      }

      if (includeBindings) {
        bindingsForResponse.push({
          id: row.binding_id,
          interface_id: row.interface_id,
          leg_id: row.interface_leg_id,
          leg_type: row.leg_type,
          from_role: row.from_role,
          to_role: row.to_role,
          environment: row.environment,
          source_instance_id: row.source_instance_id,
          target_instance_id: row.target_instance_id,
          source_application_id: row.binding_source_application_id,
          target_application_id: row.binding_target_application_id,
          status: normalizeBindingLifecycle(row.binding_status),
          // This answer does not know the reader's right on the infrastructure: a server stays unnamed.
          jobs: (jobs.get(row.binding_id) ?? []).map((job) => withholdServer(job, false)),
        });
      }
    }

    // Each binding names its deployments, with the pieces of their labels: one environment may hold several.
    if (includeBindings) {
      const designations = await readDeploymentDesignations(manager, tenantId, bindingsForResponse.flatMap((b) => [b.source_instance_id, b.target_instance_id]));
      for (const binding of bindingsForResponse) {
        binding.source_deployment = designations.get(String(binding.source_instance_id).toLowerCase()) ?? null;
        binding.target_deployment = designations.get(String(binding.target_instance_id).toLowerCase()) ?? null;
      }
    }

    const interfaceIds = Array.from(interfacesById.keys());
    if (interfaceIds.length > 0) {
      const middlewareRows: Array<{ interface_id: string; application_id: string }> = await manager.query(
        `SELECT interface_id, application_id
         FROM interface_middleware_applications
         WHERE tenant_id = $1
           AND interface_id = ANY($2::uuid[])`,
        [tenantId, interfaceIds],
      );
      for (const mw of middlewareRows) {
        const acc = interfacesById.get(mw.interface_id);
        if (!acc) continue;
        if (mw.application_id) {
          acc.middlewareIds.add(mw.application_id);
          applicationIds.add(mw.application_id);
        }
      }
    }

    const middlewareNodeIds = new Set<string>();
    for (const acc of interfacesById.values()) {
      for (const mid of acc.middlewareIds) {
        middlewareNodeIds.add(mid);
      }
    }

    const interfacePayload = Array.from(interfacesById.values()).map((acc) => ({
      id: acc.id,
      interface_id: acc.interface_code,
      interface_reference: acc.interface_reference,
      name: acc.name,
      source_application_id: acc.source_application_id,
      target_application_id: acc.target_application_id,
      lifecycle: acc.lifecycle,
      criticality: acc.criticality,
      classification_incomplete: acc.classification_incomplete,
      data_category: acc.data_category,
      contains_pii: acc.contains_pii,
      integration_route_type: acc.integration_route_type,
      bindings_count: acc.bindingsCount,
      has_middleware: acc.middlewareIds.size > 0,
      middleware_application_ids: Array.from(acc.middlewareIds),
    }));

    const degreeByApp = new Map<string, { in: number; out: number }>();
    for (const acc of interfacePayload) {
      const sourceStats = degreeByApp.get(acc.source_application_id) ?? { in: 0, out: 0 };
      sourceStats.out += 1;
      degreeByApp.set(acc.source_application_id, sourceStats);
      const targetStats = degreeByApp.get(acc.target_application_id) ?? { in: 0, out: 0 };
      targetStats.in += 1;
      degreeByApp.set(acc.target_application_id, targetStats);
    }

    type MapNodeResponse = {
      id: string;
      name: string;
      lifecycle: string;
      criticality: string | null;
      external_facing: boolean;
      is_middleware: boolean;
      in_degree: number;
      out_degree: number;
      total_interfaces: number;
    };

    const appIds = Array.from(applicationIds).filter(Boolean);
    const nodes: MapNodeResponse[] = [];
    if (appIds.length > 0) {
      const appRepo = this.getAppRepo(manager);
      const apps = await appRepo.findBy({ id: In(appIds) });
      const appsById = new Map(apps.map((app) => [app.id, app]));
      for (const id of appIds) {
        const app = appsById.get(id);
        if (!app) continue;
        const degree = degreeByApp.get(id) ?? { in: 0, out: 0 };
        nodes.push({
          id: app.id,
          name: app.name,
          lifecycle: app.lifecycle,
          criticality: app.criticality,
          external_facing: !!app.external_facing,
          is_middleware: middlewareNodeIds.has(app.id),
          in_degree: degree.in,
          out_degree: degree.out,
          total_interfaces: degree.in + degree.out,
        });
      }
    }

    return {
      environment,
      lifecycles: lifecycleFilters,
      companies: companyIds,
      nodes,
      interfaces: interfacePayload,
      bindings: includeBindings ? bindingsForResponse : undefined,
    };
  }
}
