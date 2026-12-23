import { assertLegacyStructure } from '../interface-legacy-route';
import { businessEndSql, endNamesSql, interfacesAtApplication, only, readBusinessRoutes, routeTypesSql } from '../interface-business';
import { BadRequestException, Injectable } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { textSortKey } from '../../common/list-sort';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { effectiveCompanyIdsSql, hasOutOfRuleSql, readGroupCompanyIds, readInterfaceRestrictions } from '../interface-companies';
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
  type CompiledCondition,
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
import { interfaceQueryInvalid, type SharedLegFilter } from '../interface-read-query';
import { interfacesWithJob } from '../interface-treatment';
import { readInterfaceMap, type InterfaceMap } from '../interface-map-read';
import {
  assertInterfaceUsageReader,
  ENVIRONMENTS,
  InterfacesBaseService,
  ServiceOpts,
  RouteType,
  type InterfaceDetailOptions,
  type InterfaceUsageReader,
} from './interfaces-base.service';

/** Server-side only: the target projection of the list, and the interface instances it keeps. */
export type InterfaceListOptions = InterfaceDetailOptions & {
  historicalReader?: InterfaceUsageReader;
  interfaceInstanceSelection?: InterfaceInstanceSelection;
  /** Target projection only: the half-interfaces the interfaces kept use (`sharedLegFilter`). */
  sharedLeg?: SharedLegFilter;
  /** `listIds` only: these interfaces at most, before the filters, the total and the limit. */
  interfaceIds?: string[];
};
/** Options that ask for the target projection, and those that cannot. */
export type TargetListOptions = InterfaceListOptions & { usageReader: InterfaceUsageReader };
export type HistoricalListOptions = ServiceOpts & { usageReader?: undefined; historicalReader?: undefined; interfaceInstanceSelection?: undefined };
export type HistoricalInterfaceMap = ReturnType<InterfacesListService['historicalMap']>;
export type HistoricalApplicationInterfaces = ReturnType<InterfacesListService['historicalByApplication']>;

/** The target projection's counters, in the order of a row; the list sorts on them too. */
const INTERFACE_TARGET_COUNTS = ['environment_count', 'interface_instance_count', 'usage_count', 'shared_leg_count'] as const;
type TargetCount = (typeof INTERFACE_TARGET_COUNTS)[number];
/** The counters, and the attachments of the kept instances in the order of the known environments. */
type TargetCounts = Record<TargetCount, number> & { interface_instance_environments: string[] };
const environmentRank = (code: string) => {
  const rank = (ENVIRONMENTS as readonly string[]).indexOf(code);
  return rank < 0 ? ENVIRONMENTS.length : rank;
};
const isTargetCount = (field: string): field is TargetCount => (INTERFACE_TARGET_COUNTS as readonly string[]).includes(field);

/**
 * The counters of `interfaceIds` over the kept instances `kept`: their attachments (counted and listed), their number and their usages
 * (bindings of an instance in its attachment), and the distinct definitions (half-interfaces) their legs use, even
 * when their cells are private. Each read is of one table by ids: no aggregate joined to the list, whose cost would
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
  const legs: Array<{ interface_id: string; shared_leg_id: string }> = wanted.size ? await mg.query(
    `SELECT l.interface_id, l.shared_leg_id FROM interface_legs l
      WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[]) AND l.shared_leg_id IS NOT NULL`, [tenantId, [...wanted]]) : [];
  const definitions = new Set<string>(legs.length ? (await mg.query(
    'SELECT sl.id FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])',
    [tenantId, [...new Set(legs.map((row) => row.shared_leg_id))]])).map((row: { id: string }) => row.id) : []);
  const tally = new Map<string, { environments: Set<string>; instances: number; usages: number; definitions: Set<string> }>();
  const of = (id: string) => tally.get(id)
    ?? tally.set(id, { environments: new Set(), instances: 0, usages: 0, definitions: new Set() }).get(id)!;
  for (const row of instances.values()) {
    of(row.interface_id).environments.add(row.environment);
    of(row.interface_id).instances += 1;
  }
  for (const row of usages) {
    const instance = instances.get(row.interface_instance_id);
    if (instance?.interface_id === row.interface_id && instance.environment === row.environment) of(row.interface_id).usages += 1;
  }
  for (const row of legs) if (definitions.has(row.shared_leg_id)) of(row.interface_id).definitions.add(row.shared_leg_id);
  return new Map([...tally].map(([id, t]) => [id, { environment_count: t.environments.size, interface_instance_count: t.instances,
    usage_count: t.usages, shared_leg_count: t.definitions.size,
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
    `SELECT b.id AS binding_id, b.interface_id, b.interface_leg_id, b.environment, b.source_instance_id, b.target_instance_id, b.shared_config_id,
            b.integration_tool_application_id, b.status AS binding_status, b.source_endpoint, b.target_endpoint, b.trigger_details,
            b.env_job_name, b.authentication_mode, b.monitoring_url, b.env_notes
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
  const configurations = await byId(`SELECT id, integration_tool_application_id, source_endpoint, target_endpoint,
      trigger_details, env_job_name, authentication_mode, monitoring_url, env_notes
    FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, bindings.map((b) => b.shared_config_id));
  return bindings.flatMap(({ binding_id, interface_id, interface_leg_id, environment: env, source_instance_id, target_instance_id, shared_config_id, ...technical }) => {
    const owner = configurations.get(shared_config_id);
    if (owner) {
      const { id: _configId, ...values } = owner;
      Object.assign(technical, values);
    }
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

/** The restriction of the row `i`, as uuid[]. */
const RESTRICTED_COMPANY_IDS = `ARRAY(SELECT ic_l.company_id FROM interface_companies ic_l WHERE ic_l.tenant_id = i.tenant_id AND ic_l.interface_id = i.id)`;

/** The names of the companies `idsSql` names, sorted, as the Companies column shows them. */
function companyNamesSql(idsSql: string): string {
  return `COALESCE((SELECT string_agg(c_n.name, ', ' ORDER BY lower(c_n.name), c_n.name) FROM companies c_n
    WHERE c_n.tenant_id = i.tenant_id AND c_n.id = ANY(${idsSql})), '')`;
}

/** Grid columns the interfaces list filters on, by the SQL each one reads. */
const INTERFACE_FILTER_TARGETS: Record<string, FilterTargetConfig> = {
  interface_reference: { expression: 'i.interface_reference' },
  interface_id: { expression: 'i.interface_id' },
  name: { expression: 'i.name' },
  source_application_name: { expression: endNamesSql('source') },
  target_application_name: { expression: endNamesSql('target') },
  business_process_id: { expression: 'i.business_process_id', textExpression: 'CAST(i.business_process_id AS TEXT)' },
  business_process_name: { expression: 'bp.name' },
  lifecycle: { expression: 'i.lifecycle' },
  criticality: { expression: 'i.criticality' },
  interface_type: { expression: 'i.interface_type' },
  data_category: { expression: 'i.data_category' },
  data_class: { expression: 'i.data_class' },
  integration_route_type: { expression: 'i.integration_route_type' },
  contains_pii: { expression: 'i.contains_pii', dataType: 'boolean' },
  created_at: { expression: 'i.created_at', dataType: 'date' },
  // The text model of a saved view reads the names, as the column shows them; the set model is read below.
  restricted_companies: { expression: 'i.id', textExpression: companyNamesSql(RESTRICTED_COMPANY_IDS), dataType: 'string' },
  companies_out_of_rule: { expression: `(${hasOutOfRuleSql('i')})`, numericExpression: `(${hasOutOfRuleSql('i')})`, dataType: 'boolean' },
};

/** What the quick search looks for: a LIKE pattern, and the interfaces with a job of this name. */
type QuickSearch = { pattern: string; jobOwners: string[] };

/** The columns filtered on values read by ids before the list (`computedFilterIds`). */
const COMPUTED_FILTER_FIELDS = ['integration_pattern', 'data_format', 'companies'] as const;
type ComputedFilterField = (typeof COMPUTED_FILTER_FIELDS)[number];
const isComputedFilter = (field: string): field is ComputedFilterField => (COMPUTED_FILTER_FIELDS as readonly string[]).includes(field);

/** The columns whose set filter may exclude values (the others take the values to keep). */
const SUPPORTS_EXCLUDE = (field: string) => field !== 'middleware' && !isComputedFilter(field)
  && !ENVIRONMENT_FILTER_FIELDS.has(field) && !(field in COMPANY_SET_FIELDS);

/** Columns filtering on the environments of the interface's bindings. */
const ENVIRONMENT_FILTER_FIELDS = new Set(['environment', 'binding_environments']);

/**
 * The restriction's set filter (`compileCompanySetFilter`): the companies by name, the blank
 * value (null) for none. Its set model takes the ticked values only (an exclude model is a 400).
 */
const COMPANY_SET_FIELDS: Record<string, string> = {
  restricted_companies: RESTRICTED_COMPANY_IDS,
};

/**
 * A set filter on company names: the interfaces whose companies (`idsSql`, a uuid[]) name one of the
 * ticked values, and, for the blank value, those that have none. Null for another model.
 */
function compileCompanySetFilter(model: any, idsSql: string, nextParam: () => string): CompiledCondition | null {
  const normalized = normalizeAgFilterModel(model);
  if (!normalized || normalized.filterType !== 'set' || !Array.isArray(normalized.values)) return null;
  const values = normalized.values.filter((v: unknown) => v !== null && v !== undefined && v !== '').map(String);
  const blank = normalized.values.some((v: unknown) => v === null || v === undefined || v === '');
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};
  if (values.length > 0) {
    const param = nextParam();
    clauses.push(`EXISTS (SELECT 1 FROM companies c_f WHERE c_f.tenant_id = i.tenant_id AND c_f.id = ANY(${idsSql}) AND c_f.name IN (:...${param}))`);
    params[param] = values;
  }
  if (blank) clauses.push(`cardinality(${idsSql}) = 0`);
  if (clauses.length === 0) return { sql: '1=0', params: {} };
  return { sql: clauses.length === 1 ? clauses[0] : `(${clauses.join(' OR ')})`, params };
}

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
 * Sort keys. Criticality sorts by its rank in the tenant catalog, from the least severe up,
 * as the connections list does; a value outside the catalog has no rank and sorts last.
 * The business process column sorts by the process name; interface type and data category by their stored code.
 */
const INTERFACE_SORT_EXPRESSIONS: Record<string, string> = {
  interface_reference: 'i.interface_reference',
  interface_id: 'i.interface_id',
  name: 'i.name',
  source_application_name: endNamesSql('source'),
  target_application_name: endNamesSql('target'),
  business_process_id: 'bp.name',
  integration_route_type: `array_to_string(${routeTypesSql}, ',')`,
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
  'interface_reference',
  'interface_id',
  'name',
  'source_application_name',
  'target_application_name',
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

  /** The typed value is read as it is (`\`, `%` and `_` are characters of it), and the interfaces with a job of this name. */
  private async quickSearch(mg: EntityManager, q: string | undefined): Promise<QuickSearch | undefined> {
    if (!q) return undefined;
    const pattern = `%${escapeLikePattern(q)}%`;
    return { pattern, jobOwners: await interfacesWithJob(mg, pattern) };
  }

  /**
   * The interfaces of the current tenant matching the quick search and the grid's filter model.
   * `list` and `listIds` both start from it, so the rows and the prev/next ids always agree.
   * `computedIds` are the interfaces the filters on computed values keep (`computedFilterIds`, always read: they have no SQL here).
   * `keptInterfaceIds` (target projection with an instance or a half-interface filter, `targetRows`) keeps only these
   * interfaces, by id, and `leftOutIds` (the half-interface filter `none`) leaves these out.
   */
  private buildFilteredQuery(
    repo: Repository<InterfaceEntity>, search: QuickSearch | undefined, filters: any, computedIds: Partial<Record<ComputedFilterField, string[]>>,
    keptInterfaceIds?: string[], leftOutIds?: string[],
  ): SelectQueryBuilder<InterfaceEntity> {
    const qb = repo.createQueryBuilder('i');
    qb.leftJoin('business_processes', 'bp', 'bp.id = i.business_process_id AND bp.tenant_id = i.tenant_id');
    qb.where('i.tenant_id = app_current_tenant()');
    if (keptInterfaceIds) qb.andWhere('i.id = ANY(CAST(:keptInterfaceIds AS uuid[]))', { keptInterfaceIds });
    if (leftOutIds?.length) qb.andWhere('NOT (i.id = ANY(CAST(:leftOutIds AS uuid[])))', { leftOutIds });

    if (search) {
      qb.andWhere(
        new Brackets((expr) => {
          expr.where(`i.name ILIKE :q OR i.interface_reference ILIKE :q OR i.interface_id ILIKE :q OR i.business_purpose ILIKE :q
            OR ${endNamesSql('source')} ILIKE :q OR ${endNamesSql('target')} ILIKE :q
            OR EXISTS (SELECT 1 FROM interface_legs fl WHERE fl.tenant_id=i.tenant_id AND fl.interface_id=i.id AND fl.flow_label ILIKE :q)
            OR i.id = ANY(CAST(:jobOwners AS uuid[]))
            OR EXISTS (SELECT 1 FROM interface_mapping_rules mr WHERE mr.tenant_id=i.tenant_id AND mr.interface_id=i.id
              AND (mr.title ILIKE :q OR EXISTS (SELECT 1 FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(mr.source_bindings)='array' THEN mr.source_bindings ELSE '[]'::jsonb END ||
                CASE WHEN jsonb_typeof(mr.target_bindings)='array' THEN mr.target_bindings ELSE '[]'::jsonb END) f WHERE f->>'path' ILIKE :q)))`, {
            q: search.pattern, jobOwners: search.jobOwners,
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
      if (field === 'source_application_name' || field === 'target_application_name' || field === 'integration_route_type') {
        const route = field === 'integration_route_type';
        const filter = model as { type?: string; mode?: string };
        const positive = filter?.type === 'notEqual' ? 'equals' : filter?.type === 'notContains' ? 'contains' : null;
        const exclude = isExcludeSetModel(model);
        const condition = compileAgFilterCondition(positive ? { ...filter, type: positive } : exclude
          ? { ...filter, mode: 'include' } : model, { expression: 'opt.name' }, nextParam);
        if (condition) {
          const options = route ? `unnest(${routeTypesSql}) opt(name)` :
            `unnest(${businessEndSql(field === 'source_application_name' ? 'source' : 'target')}) ids(id)
             LEFT JOIN applications opt ON opt.tenant_id = i.tenant_id AND opt.id = ids.id`;
          qb.andWhere(`${exclude || positive ? 'NOT ' : ''}EXISTS (SELECT 1 FROM ${options} WHERE (${condition.sql}))`, condition.params);
        }
        continue;
      }
      if (field === 'middleware') {
        // Match any application of the route, without multiplying the list rows or their count.
        const condition = compileAgFilterCondition(model, { expression: 'ma.sequential_id' }, nextParam);
        if (condition) {
          qb.andWhere(
            `i.id IN (SELECT route.id FROM interfaces route ${middlewareJoins('route').join(' ')}
                       WHERE route.tenant_id = app_current_tenant() AND (${condition.sql}))`,
            condition.params,
          );
        }
        continue;
      }
      if (field in COMPANY_SET_FIELDS) {
        const condition = compileCompanySetFilter(model, COMPANY_SET_FIELDS[field], nextParam);
        if (condition) {
          qb.andWhere(`(${condition.sql})`, condition.params);
          continue;
        }
      }
      if (ENVIRONMENT_FILTER_FIELDS.has(field)) {
        // An interface matches when one of its bindings matches.
        const condition = compileAgFilterCondition(model, { expression: 'b.environment' }, nextParam);
        if (condition) {
          qb.andWhere(
            `EXISTS (
              SELECT 1
              FROM interface_bindings b
              WHERE b.tenant_id = i.tenant_id
                AND b.interface_id = i.id
                AND (${condition.sql})
            )`,
            condition.params,
          );
        }
        continue;
      }
      const target = INTERFACE_FILTER_TARGETS[field];
      if (!target) continue;
      const condition = compileAgFilterCondition(model, target, nextParam);
      // Parenthesized, so no condition can widen the tenant predicate above.
      if (condition) qb.andWhere(`(${condition.sql})`, condition.params);
    }
    return qb;
  }

  /**
   * The interfaces each filter on computed values keeps: a flow column those one of whose codes, or the blank value for a
   * route without any, meets its condition; the Companies column those one of whose companies served does
   * (`interface-served-companies.ts`), or whose names as the column shows them for a text model. The condition runs on
   * the values of the workspace's interfaces read by ids: joined for each interface, a planner with stale statistics
   * reads the legs of the workspace each time.
   */
  private async computedFilterIds(mg: EntityManager, filters: any): Promise<Partial<Record<ComputedFilterField, string[]>>> {
    const out: Partial<Record<ComputedFilterField, string[]>> = {};
    const fields = COMPUTED_FILTER_FIELDS.filter((field) => filters && typeof filters === 'object' && field in filters);
    if (!fields.length) return out;
    assertSetFilterModes(filters, SUPPORTS_EXCLUDE);
    // A value is text: a date or number model would convert every value of the workspace.
    for (const field of fields) {
      const models = [filters[field], ...(Array.isArray(filters[field]?.conditions) ? filters[field].conditions : [])];
      if (models.some((model) => ['date', 'number'].includes(model?.filterType))) {
        throw interfaceQueryInvalid(field, `The ${field} column takes a text or set filter.`);
      }
    }
    const { tenantId, ids } = await this.workspaceInterfaces(mg);
    const codes = fields.some((field) => field !== 'companies') ? await readFlowCodes(mg, tenantId, ids) : null;
    const companies = fields.includes('companies') ? await readServedCompanyNames(mg, tenantId, ids) : null;
    for (const field of fields) {
      const condition = compileAgFilterCondition(filters[field], { expression: 'v.value' }, createParamNameGenerator('cmp'));
      if (!condition) continue;
      const valuesOf = (id: string) => {
        if (field !== 'companies') return codes!.get(id)![field];
        return normalizeAgFilterModel(filters.companies)?.filterType === 'set' ? companies!.get(id)! : [companies!.get(id)!.join(', ')];
      };
      const pairs = ids.flatMap((id): Array<[string, string | null]> => {
        const values = valuesOf(id);
        return values.length ? values.map((value) => [id, value]) : [[id, null]];
      });
      const [sql, params] = mg.connection.driver.escapeQueryWithParameters(
        `SELECT DISTINCT v.interface_id::text AS id FROM unnest(CAST(:valueInterfaceIds AS uuid[]), CAST(:computedValues AS text[])) AS v(interface_id, value)
          WHERE (${condition.sql})`, { ...condition.params, valueInterfaceIds: pairs.map(([id]) => id), computedValues: pairs.map(([, value]) => value) }, {});
      out[field] = (await mg.query(sql, params)).map((row: { id: string }) => row.id);
    }
    return out;
  }

  /** The session's workspace and the ids of its interfaces. */
  private async workspaceInterfaces(mg: EntityManager): Promise<{ tenantId: string; ids: string[] }> {
    const [{ tenant_id: tenantId }] = await mg.query('SELECT app_current_tenant() AS tenant_id');
    const rows: Array<{ id: string }> = await mg.query('SELECT i.id::text AS id FROM interfaces i WHERE i.tenant_id = $1', [tenantId]);
    return { tenantId: tenantId ?? '', ids: rows.map((row) => row.id) };
  }

  /** The target projection's instance selection, once its reader is checked; null for the historical projection. */
  private async targetSelection(mg: EntityManager, opts?: InterfaceListOptions): Promise<InterfaceInstanceSelection | null> {
    if (!opts?.usageReader) {
      if (opts?.interfaceInstanceSelection || opts?.sharedLeg) throw new Error('An interface instance selection needs its usage reader.');
      return null;
    }
    await assertInterfaceUsageReader(mg, opts.usageReader);
    return opts.interfaceInstanceSelection ?? parseInterfaceInstanceSelection({});
  }

  /**
   * What the target projection reads of its selection before the list: the kept instances, once, when an instance
   * filter or a sort on a counter needs them all, and the interfaces an instance filter and a half-interface keep
   * (`interfaceIds`, both read by ids then crossed), or those `none` leaves out (`leftOutIds`).
   */
  private async targetRows(mg: EntityManager, tenantId: string, selection: InterfaceInstanceSelection, sortField: string, sharedLeg?: SharedLegFilter) {
    const filtered = hasInterfaceInstanceFilter(selection);
    const counterSort = isTargetCount(sortField) ? sortField : null;
    const kept = filtered || counterSort ? await readKeptInterfaceInstances(mg, tenantId, selection) : null;
    let interfaceIds = filtered ? [...new Set(kept!.map((row) => row.interface_id))] : undefined;
    // The interfaces a leg of which uses the half-interfaces asked, or any of them for `none`: one read of the legs' index.
    const legged = sharedLeg ? new Set<string>((await mg.query(sharedLeg === 'none'
      ? 'SELECT DISTINCT l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id IS NOT NULL'
      : 'SELECT DISTINCT l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])',
    sharedLeg === 'none' ? [tenantId] : [tenantId, sharedLeg])).map((row: { interface_id: string }) => row.interface_id)) : null;
    if (legged && sharedLeg !== 'none') interfaceIds = interfaceIds ? interfaceIds.filter((id) => legged.has(id)) : [...legged];
    return { kept, counterSort, interfaceIds, leftOutIds: legged && sharedLeg === 'none' ? [...legged] : undefined };
  }

  /**
   * The ids of every interface the list keeps under `query` and `opts` (target projection), unordered and without the
   * 10,000 of `listIds`: the groups by half-interface count them all and name none.
   */
  private async keptIds(query: any, opts: TargetListOptions): Promise<string[]> {
    const repo = this.getRepo(opts.manager);
    const mg = opts.manager ?? repo.manager;
    const selection = (await this.targetSelection(mg, opts))!;
    const { q, filters } = parsePagination(query);
    const target = await this.targetRows(mg, opts.usageReader.tenantId, selection, '', opts.sharedLeg);
    if (target.interfaceIds?.length === 0) return [];
    const rows = await this.buildFilteredQuery(repo, await this.quickSearch(mg, q), filters, await this.computedFilterIds(mg, filters), target.interfaceIds, target.leftOutIds).select('i.id', 'id').getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  /**
   * The half-interfaces the interfaces of the list use (`keptIds`), by name then id, a page at a time, each with the number
   * of those interfaces whose legs use it: one interface counts in each of its half-interfaces. Also the number of
   * interfaces none of whose legs uses one, and of all of them. A half-interface no kept interface uses has no row.
   * Read one table at a time by ids: the legs, the definitions, the applications of the page.
   */
  async halfInterfaces(query: any, opts: TargetListOptions & { limit: number; offset: number }) {
    const mg = opts.manager ?? this.repo.manager;
    const { tenantId } = opts.usageReader;
    const ids = await this.keptIds(query, opts);
    const legs: Array<{ interface_id: string; shared_leg_id: string }> = ids.length ? await mg.query(
      `SELECT l.interface_id, l.shared_leg_id FROM interface_legs l
        WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[]) AND l.shared_leg_id IS NOT NULL`, [tenantId, ids]) : [];
    const users = new Map<string, Set<string>>();
    for (const leg of legs) (users.get(leg.shared_leg_id) ?? users.set(leg.shared_leg_id, new Set()).get(leg.shared_leg_id)!).add(leg.interface_id);
    const definitions: Array<{ id: string; name: string; leg_type: string; business_application_id: string; middleware_application_id: string }> =
      users.size ? await mg.query(`SELECT sl.id, sl.name, sl.leg_type, sl.business_application_id, sl.middleware_application_id
        FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[]) ORDER BY lower(sl.name), sl.id`, [tenantId, [...users.keys()]]) : [];
    const page = definitions.slice(opts.offset, opts.offset + opts.limit);
    const applications = new Map<string, { id: string; reference: string | null; name: string }>((page.length ? await mg.query(
      'SELECT a.id::text AS id, a.sequential_id AS reference, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
      [tenantId, [...new Set(page.flatMap((row) => [row.business_application_id, row.middleware_application_id]))]]) : [])
      .map((row: { id: string; reference: string | null; name: string }) => [row.id, row]));
    const items = page.map((row) => ({
      id: row.id, name: row.name, leg_type: row.leg_type,
      business_application: applications.get(row.business_application_id) ?? null,
      middleware_application: applications.get(row.middleware_application_id) ?? null,
      interface_count: users.get(row.id)!.size,
    }));
    const shared = new Set(legs.map((leg) => leg.interface_id));
    return { items, total: definitions.length, without_half_interface_count: ids.length - shared.size, interface_count: ids.length,
      limit: opts.limit, offset: opts.offset };
  }

  /**
   * Orders a query built by buildFilteredQuery; the id breaks ties so pages never overlap. A sort on a counter of the
   * target projection is made in `list` and `listIds`, on the counters read by id.
   */
  private async applySort(
    qb: SelectQueryBuilder<InterfaceEntity>, sort: { field: string; direction: string }, mg: EntityManager,
  ): Promise<void> {
    const expressions = INTERFACE_SORT_EXPRESSIONS;
    const field = expressions[sort.field] ? sort.field : 'interface_reference';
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
    const target = selection ? await this.targetRows(mg, tenantId, selection, sort.field, opts?.sharedLeg) : null;
    if (target?.interfaceIds?.length === 0) return { items: [], total: 0, page, limit };
    const qb = this.buildFilteredQuery(repo, await this.quickSearch(mg, q), filters, await this.computedFilterIds(mg, filters), target?.interfaceIds, target?.leftOutIds);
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
    } else {
      total = await qb.clone().getCount();
      await this.applySort(qb, sort, mg);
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
      return base;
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
    const target = selection ? await this.targetRows(mg, tenantId, selection, sort.field, opts?.sharedLeg) : null;
    if (target?.interfaceIds?.length === 0) return { ids: [], refs: [], total: 0 };
    const qb = this.buildFilteredQuery(repo, await this.quickSearch(mg, q), filters, await this.computedFilterIds(mg, filters), target?.interfaceIds, target?.leftOutIds)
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
    } else {
      await this.applySort(qb, sort, mg);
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
   * and null when some interface has none. Read with the interfaces permission, so a reader
   * of interfaces needs no access to the business processes list.
   */
  async businessProcessFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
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
   * column shows them, and null when some interface has none. Read with the interfaces permission,
   * as the business processes.
   */
  async companyFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
    const mg = opts?.manager ?? this.repo.manager;
    const { tenantId, ids } = await this.workspaceInterfaces(mg);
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
    const tooled = new Set(await idsOf('SELECT DISTINCT b.interface_id::text AS id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.integration_tool_application_id = $2',
      [tenantId, appId]));
    const ends = await idsOf(interfacesAtApplication, [tenantId, appId]);
    const candidates = [...new Set([...ends, ...declaring, ...tooled])];
    if (!candidates.length) return { items: [] };
    await assertLegacyStructure(mg, tenantId, candidates);
    const interfaces: Array<{ id: string; interface_reference: string; interface_code: string; name: string; integration_route_type: string;
      source_application_id: string | null; target_application_id: string | null; at_end: boolean }> = await mg.query(
      `SELECT i.id, i.interface_reference, i.interface_id AS interface_code, i.name, i.integration_route_type, i.source_application_id,
              i.target_application_id, (i.source_application_id = $3 OR i.target_application_id = $3) IS TRUE AS at_end
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY i.id`, [tenantId, candidates, appId]);
    // Ordered by environment (the database's collation), then creation, then id.
    const bindings: Array<{ interface_id: string; environment: string; interface_leg_id: string | null; source_instance_id: string;
      target_instance_id: string; by_tool: boolean }> = await mg.query(
      `SELECT b.interface_id, b.environment, b.interface_leg_id, b.source_instance_id, b.target_instance_id,
              (b.integration_tool_application_id = $3) IS TRUE AS by_tool
         FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])
        ORDER BY b.environment, b.created_at, b.id`, [tenantId, candidates, appId]);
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
      if (!interfaceOf.get(b.interface_id)?.at_end && !declaring.has(b.interface_id) && !b.by_tool) continue;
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
        // A series needs the declared route even when this application also acts as a tool.
        integration_route_type: row.integration_route_type,
        via_middleware: row.integration_route_type === 'via_middleware' || declaring.has(row.id) || tooled.has(row.id),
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
      const includeBindings = String(query?.includeBindings ?? 'true').toLowerCase() !== 'false';
      const selection = opts.interfaceInstanceSelection ?? parseInterfaceInstanceSelection({ environment: 'prod' });
      const interfaceTypes = mapCodes(query?.interface_types);
      return readInterfaceMap(manager, tenantId, opts.usageReader, { selection, lifecycles, interfaceTypes, includeBindings });
    }
    if (opts?.interfaceInstanceSelection) throw new Error('An interface instance selection needs its usage reader.');
    return this.historicalMap(query, tenantId, opts);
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
      if (row.integration_tool_application_id) {
        acc.middlewareIds.add(row.integration_tool_application_id);
      }

      if (row.logical_source_application_id) {
        applicationIds.add(row.logical_source_application_id);
      }
      if (row.logical_target_application_id) {
        applicationIds.add(row.logical_target_application_id);
      }
      if (row.integration_tool_application_id) {
        applicationIds.add(row.integration_tool_application_id);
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
          integration_tool_application_id: row.integration_tool_application_id,
          status: normalizeBindingLifecycle(row.binding_status),
          source_endpoint: row.source_endpoint,
          target_endpoint: row.target_endpoint,
          trigger_details: row.trigger_details,
          env_job_name: row.env_job_name,
          authentication_mode: row.authentication_mode,
          monitoring_url: row.monitoring_url,
          env_notes: row.env_notes,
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
