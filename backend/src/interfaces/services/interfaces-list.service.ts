import { BadRequestException, Injectable } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { textSortKey } from '../../common/list-sort';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { effectiveCompanyIdsSql, hasOutOfRuleSql, readInterfaceCompanies } from '../interface-companies';
import { flowCodes, flowGroup, FlowField } from '../interface-flow-values';
import { middlewareJoins, readMiddleware } from '../interface-middleware';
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
  interfaceInstanceSelectionSql,
  parseInterfaceInstanceSelection,
  type InterfaceInstanceSelection,
} from '../interface-instance-selection';
import { readApplicationInterfaces } from '../interface-application-read';
import { readInterfaceMap, type InterfaceMap } from '../interface-map-read';
import {
  assertInterfaceUsageReader,
  InterfacesBaseService,
  ServiceOpts,
  RouteType,
  type InterfaceDetailOptions,
  type InterfaceUsageReader,
} from './interfaces-base.service';

/** Server-side only: the target projection of the list, and the interface instances it keeps. */
export type InterfaceListOptions = InterfaceDetailOptions & {
  interfaceInstanceSelection?: InterfaceInstanceSelection;
  /** `listIds` only: these interfaces at most, before the filters, the total and the limit. */
  interfaceIds?: string[];
};
/** Options that ask for the target projection, and those that cannot. */
export type TargetListOptions = InterfaceListOptions & { usageReader: InterfaceUsageReader };
export type HistoricalListOptions = ServiceOpts & { usageReader?: undefined; interfaceInstanceSelection?: undefined };
export type HistoricalInterfaceMap = ReturnType<InterfacesListService['historicalMap']>;
export type HistoricalApplicationInterfaces = ReturnType<InterfacesListService['historicalByApplication']>;

/**
 * Per interface, its kept instances (`selectionSql`): their attachments, their number and their usages,
 * counted before sorting and paging, so the list keeps one row per interface.
 */
function keptInterfaceInstancesSql(selectionSql: string): string {
  return `(SELECT p.tenant_id, p.interface_id, count(DISTINCT p.environment)::int AS environment_count,
      count(DISTINCT p.id)::int AS interface_instance_count, count(b.id)::int AS usage_count
    FROM (${selectionSql}) kept
    JOIN interface_instances p ON p.tenant_id = app_current_tenant() AND p.id = kept.interface_instance_id
    LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_id = p.interface_id
     AND b.interface_instance_id = p.id AND b.environment = p.environment
   GROUP BY p.tenant_id, p.interface_id)`;
}

/** Per interface, the distinct definitions (half-interfaces) its local legs use, even when their cells are private. */
const SHARED_LEG_COUNTS = `(SELECT l.tenant_id, l.interface_id, count(DISTINCT sl.id)::int AS shared_leg_count
    FROM interface_legs l JOIN interface_shared_legs sl ON sl.tenant_id = l.tenant_id AND sl.id = l.shared_leg_id
   WHERE l.tenant_id = app_current_tenant()
   GROUP BY l.tenant_id, l.interface_id)`;

/** The target projection's counters (`ii` and `hl`, joined by buildFilteredQuery), which it sorts on too. */
const INTERFACE_TARGET_COUNTS: Record<string, string> = {
  environment_count: 'COALESCE(ii.environment_count, 0)',
  interface_instance_count: 'COALESCE(ii.interface_instance_count, 0)',
  usage_count: 'COALESCE(ii.usage_count, 0)',
  shared_leg_count: 'COALESCE(hl.shared_leg_count, 0)',
};

/** The effective companies of the row `i` (`interface-companies.ts`), and its restriction, as uuid[]. */
const EFFECTIVE_COMPANY_IDS = effectiveCompanyIdsSql('i');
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
  source_application_name: { expression: 'sa.name' },
  target_application_name: { expression: 'ta.name' },
  business_process_id: { expression: 'i.business_process_id', textExpression: 'CAST(i.business_process_id AS TEXT)' },
  business_process_name: { expression: 'bp.name' },
  lifecycle: { expression: 'i.lifecycle' },
  criticality: { expression: 'i.criticality' },
  data_category: { expression: 'i.data_category' },
  data_class: { expression: 'i.data_class' },
  integration_route_type: { expression: 'i.integration_route_type' },
  contains_pii: { expression: 'i.contains_pii', dataType: 'boolean' },
  created_at: { expression: 'i.created_at', dataType: 'date' },
  // The text model of a saved view reads the names, as the column shows them; the set model is read below.
  companies: { expression: 'i.id', textExpression: companyNamesSql(EFFECTIVE_COMPANY_IDS), dataType: 'string' },
  restricted_companies: { expression: 'i.id', textExpression: companyNamesSql(RESTRICTED_COMPANY_IDS), dataType: 'string' },
  companies_out_of_rule: { expression: `(${hasOutOfRuleSql('i')})`, numericExpression: `(${hasOutOfRuleSql('i')})`, dataType: 'boolean' },
};

/** Columns filtering on the environments of the interface's bindings. */
const ENVIRONMENT_FILTER_FIELDS = new Set(['environment', 'binding_environments']);

/**
 * The company columns' set filters (`compileCompanySetFilter`): the companies by name, the blank
 * value (null) for none. Their set model takes the ticked values only (an exclude model is a 400).
 */
const COMPANY_SET_FIELDS: Record<string, string> = {
  companies: EFFECTIVE_COMPANY_IDS,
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

/** The ids of the companies the map keeps (`companies`: a list or a comma-separated text of ids); a malformed id is a 400. */
function mapCompanyIds(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(',');
  const ids = raw.map((id) => String(id ?? '').trim().toLowerCase()).filter(Boolean);
  if (ids.some((id) => !isUuid(id))) throw new BadRequestException('companies must be a list of company ids.');
  return Array.from(new Set(ids));
}

/**
 * Sort keys. Criticality sorts by its rank in the tenant catalog, from the least severe up,
 * as the connections list does; a value outside the catalog has no rank and sorts last.
 * The business process column sorts by the process name; data category by its stored code.
 */
const INTERFACE_SORT_EXPRESSIONS: Record<string, string> = {
  interface_reference: 'i.interface_reference',
  interface_id: 'i.interface_id',
  name: 'i.name',
  source_application_name: 'sa.name',
  target_application_name: 'ta.name',
  business_process_id: 'bp.name',
  integration_route_type: 'i.integration_route_type',
  lifecycle: 'i.lifecycle',
  criticality: classificationRankSql('i.criticality', 'sortCritCodes', 'sortCritRanks'),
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

  /**
   * The interfaces of the current tenant matching the quick search and the grid's filter model.
   * `list` and `listIds` both start from it, so the rows and the prev/next ids always agree.
   * With a `selection` (target projection) and `counts`, it joins the counters of the kept instances, one row per
   * interface; an instance filter keeps only the interfaces with a kept instance. Without `counts`, the counters are
   * joined only for that filter: a read that shows and sorts on none of them does not pay for them.
   */
  private buildFilteredQuery(
    repo: Repository<InterfaceEntity>, q: string | undefined, filters: any, selection: InterfaceInstanceSelection | null,
    counts = true,
  ): SelectQueryBuilder<InterfaceEntity> {
    const qb = repo.createQueryBuilder('i');
    qb.leftJoin('applications', 'sa', 'sa.id = i.source_application_id AND sa.tenant_id = i.tenant_id');
    qb.leftJoin('applications', 'ta', 'ta.id = i.target_application_id AND ta.tenant_id = i.tenant_id');
    qb.leftJoin('business_processes', 'bp', 'bp.id = i.business_process_id AND bp.tenant_id = i.tenant_id');
    qb.where('i.tenant_id = app_current_tenant()');

    if (selection) {
      const nextSelectionParam = createParamNameGenerator('ifs');
      const bind = (value: unknown) => {
        const name = nextSelectionParam();
        qb.setParameter(name, value);
        return `:${name}`;
      };
      const filtered = hasInterfaceInstanceFilter(selection);
      if (counts || filtered) {
        const kept = keptInterfaceInstancesSql(interfaceInstanceSelectionSql('app_current_tenant()', selection, bind));
        qb.leftJoin(kept, 'ii', 'ii.tenant_id = i.tenant_id AND ii.interface_id = i.id');
      }
      if (counts) qb.leftJoin(SHARED_LEG_COUNTS, 'hl', 'hl.tenant_id = i.tenant_id AND hl.interface_id = i.id');
      // Without an instance filter, an interface without instance stays.
      if (filtered) qb.andWhere('ii.interface_id IS NOT NULL');
    }

    if (q) {
      // The typed value is read as it is: `\`, `%` and `_` are characters of it.
      qb.andWhere(
        new Brackets((expr) => {
          expr.where('i.name ILIKE :q OR i.interface_reference ILIKE :q OR i.interface_id ILIKE :q OR i.business_purpose ILIKE :q', {
            q: `%${escapeLikePattern(q)}%`,
          });
        }),
      );
    }

    if (!filters || typeof filters !== 'object') return qb;
    assertSetFilterModes(filters, (field) => !['middleware', 'integration_pattern', 'data_format'].includes(field)
      && !ENVIRONMENT_FILTER_FIELDS.has(field) && !(field in COMPANY_SET_FIELDS));
    const nextParam = createParamNameGenerator('ifl');
    for (const [field, model] of Object.entries(filters)) {
      if (field === 'integration_pattern' || field === 'data_format') {
        // Each column matches independently, even when the matching legs differ.
        const group = flowGroup(field);
        const condition = compileAgFilterCondition(model, { expression: group.expression }, nextParam);
        if (condition) {
          qb.andWhere(
            `i.id IN (SELECT i.id FROM interfaces i ${group.joins[0]}
                       WHERE i.tenant_id = app_current_tenant() AND (${condition.sql}))`,
            condition.params,
          );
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
   * Orders a query built by buildFilteredQuery; the id breaks ties so pages never overlap. The target
   * projection (`target`) also sorts on its counters.
   */
  private async applySort(
    qb: SelectQueryBuilder<InterfaceEntity>, sort: { field: string; direction: string }, mg: EntityManager, target: boolean,
  ): Promise<void> {
    const expressions = target ? { ...INTERFACE_SORT_EXPRESSIONS, ...INTERFACE_TARGET_COUNTS } : INTERFACE_SORT_EXPRESSIONS;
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
    const qb = this.buildFilteredQuery(repo, q, filters, selection);
    qb.addSelect('sa.name', 'source_name');
    qb.addSelect('ta.name', 'target_name');
    qb.addSelect('bp.name', 'business_process_name');
    qb.addSelect(flowCodes('integration_pattern'), 'integration_pattern');
    qb.addSelect(flowCodes('data_format'), 'data_format');
    if (selection) {
      for (const [field, expression] of Object.entries(INTERFACE_TARGET_COUNTS)) qb.addSelect(expression, field);
    }

    // Each counter is joined on one row per interface at most: the total does not need them.
    const total = await this.buildFilteredQuery(repo, q, filters, selection, false).getCount();
    await this.applySort(qb, sort, opts?.manager ?? repo.manager, selection != null);
    qb.skip(skip).take(limit);

    const { raw, entities } = await qb.getRawAndEntities();
    const pageIds = entities.map((e) => e.id);
    let bindingsAgg: Record<string, { total: number; environments: number; envs: string[] }> = {};
    let deploymentIdsByInterface = new Map<string, string[]>();
    if (pageIds.length > 0) {
      const rows: Array<{ interface_id: string; total: string; environments: string; envs: string | null; deployments: string[] | null }> =
        await (opts?.manager ?? repo.manager).query(
          `SELECT b.interface_id,
                  COUNT(*)::text as total,
                  COUNT(DISTINCT b.environment)::text as environments,
                  STRING_AGG(DISTINCT b.environment, ',') as envs,
                  -- The deployments of the source and the target its bindings name (the middleware's aside).
                  ARRAY(SELECT DISTINCT d.id::text
                          FROM interface_bindings b2
                          JOIN interfaces i2 ON i2.tenant_id = b2.tenant_id AND i2.id = b2.interface_id
                          JOIN app_instances d ON d.tenant_id = b2.tenant_id AND d.id IN (b2.source_instance_id, b2.target_instance_id)
                         WHERE b2.tenant_id = app_current_tenant() AND b2.interface_id = b.interface_id
                           AND d.application_id IN (i2.source_application_id, i2.target_application_id)) AS deployments
           FROM interface_bindings b
           WHERE b.tenant_id = app_current_tenant()
             AND b.interface_id = ANY($1)
           GROUP BY b.interface_id`,
          [pageIds],
        );
      deploymentIdsByInterface = new Map(rows.map((r) => [r.interface_id, r.deployments ?? []]));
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

    // The Companies column (the effective ones), the restriction and its I2 flag, one batch for the page.
    const companies = entities.length > 0
      ? await readInterfaceCompanies(opts?.manager ?? repo.manager, entities[0].tenant_id, pageIds)
      : new Map();

    // The deployments its bindings name, each with the pieces of its label: one environment may hold several.
    const designations = entities.length > 0
      ? await readDeploymentDesignations(opts?.manager ?? repo.manager, entities[0].tenant_id, [...deploymentIdsByInterface.values()].flat())
      : new Map();

    const middleware = entities.length
      ? await readMiddleware(opts?.manager ?? repo.manager, entities[0].tenant_id, pageIds)
      : new Map();

    const items = entities.map((entity, idx) => {
      const base: any = { ...entity };
      const r = (raw[idx] || {}) as any;
      base.source_application_name = r.source_name || null;
      base.target_application_name = r.target_name || null;
      base.business_process_name = r.business_process_name || null;
      base.integration_pattern = r.integration_pattern;
      base.data_format = r.data_format;
      base.middleware = middleware.get(entity.id) ?? [];
      const agg = bindingsAgg[entity.id];
      base.bindings_count = agg?.total ?? 0;
      base.environment_coverage = agg?.environments ?? 0;
      base.binding_environments = agg?.envs ?? [];
      base.binding_deployments = deploymentRefs(designations, deploymentIdsByInterface.get(entity.id) ?? []);
      const read = companies.get(entity.id);
      base.companies = (read?.effective ?? []).map((company: { name: string }) => company.name);
      base.restricted_companies = (read?.restriction ?? []).map((link: { name: string }) => link.name);
      base.companies_out_of_rule = (read?.restriction ?? []).some((link: { out_of_rule: boolean }) => link.out_of_rule);
      if (selection) {
        for (const field of Object.keys(INTERFACE_TARGET_COUNTS)) base[field] = Number(r[field] ?? 0);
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
    // The counters only for a sort on one of them (no column filter reads them).
    const qb = this.buildFilteredQuery(repo, q, filters, selection, selection != null && sort.field in INTERFACE_TARGET_COUNTS)
      .select('i.id', 'id').addSelect('i.interface_reference', 'ref');
    if (opts?.interfaceIds) qb.andWhere('i.id IN (:...restrictedIds)', { restrictedIds: opts.interfaceIds });
    const total = await qb.clone().getCount();
    const limit = Math.min(Math.max(Number(query?.limit) || 10000, 1), 10000);
    await this.applySort(qb, sort, opts?.manager ?? repo.manager, selection != null);
    const rows = await qb
      // limit, not take: with joins TypeORM only applies take through its entity paging.
      .limit(limit)
      .getRawMany<{ id: string; ref: string | null }>();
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
   * Values of the Companies filter: the names of the companies the tenant's interfaces have (their
   * effective companies), and null when some interface has none. Read with the interfaces
   * permission, as the business processes.
   */
  async companyFilterValues(opts?: ServiceOpts): Promise<Array<{ value: string | null; label: string | null }>> {
    const mg = opts?.manager ?? this.repo.manager;
    const rows: Array<{ name: string }> = await mg.query(
      `SELECT DISTINCT c.name
         FROM interfaces i
         CROSS JOIN LATERAL unnest(${EFFECTIVE_COMPANY_IDS}) AS e(company_id)
         JOIN companies c ON c.tenant_id = i.tenant_id AND c.id = e.company_id
        WHERE i.tenant_id = app_current_tenant()
        ORDER BY c.name`,
    );
    const [{ none }] = await mg.query(
      `SELECT EXISTS (SELECT 1 FROM interfaces i WHERE i.tenant_id = app_current_tenant() AND cardinality(${EFFECTIVE_COMPANY_IDS}) = 0) AS none`,
    );
    const values = rows.map((row) => ({ value: row.name as string | null, label: row.name as string | null }));
    return none ? [...values, { value: null, label: null }] : values;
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

    const rows: Array<{
      interface_id: string;
      interface_reference: string;
      interface_code: string;
      interface_name: string;
      environment: string | null;
      integration_route_type: string;
      source_application_id: string | null;
      source_application_name: string | null;
      source_application_reference: string | null;
      target_application_id: string | null;
      target_application_name: string | null;
      target_application_reference: string | null;
      middleware_application_ids: string[] | null;
      middleware_application_names: string[] | null;
      via_middleware: boolean;
      deployment_id: string | null;
      is_middleware: boolean;
      is_integration_tool: boolean;
    }> = await mg.query(
      `SELECT DISTINCT ON (i.id, b.environment)
         i.id AS interface_id,
         i.interface_reference,
         i.interface_id AS interface_code,
         i.name AS interface_name,
         b.environment,
         i.integration_route_type,
         sa.id AS source_application_id,
         sa.name AS source_application_name,
         sa.sequential_id AS source_application_reference,
         ta.id AS target_application_id,
         ta.name AS target_application_name,
         ta.sequential_id AS target_application_reference,
         ARRAY(
           SELECT mw.application_id::text
           FROM interface_middleware_applications mw
           JOIN applications mwa ON mwa.id = mw.application_id AND mwa.tenant_id = mw.tenant_id
           WHERE mw.interface_id = i.id
             AND mw.tenant_id = i.tenant_id
           ORDER BY mwa.name ASC
         ) AS middleware_application_ids,
         ARRAY(
           SELECT mwa.name
           FROM interface_middleware_applications mw
           JOIN applications mwa ON mwa.id = mw.application_id AND mwa.tenant_id = mw.tenant_id
           WHERE mw.interface_id = i.id
             AND mw.tenant_id = i.tenant_id
           ORDER BY mwa.name ASC
         ) AS middleware_application_names,
         (i.integration_route_type = 'via_middleware') AS via_middleware,
         (CASE WHEN si.application_id = $2 THEN si.id WHEN ti.application_id = $2 THEN ti.id END)::text AS deployment_id,
         EXISTS (
           SELECT 1
           FROM interface_middleware_applications mw
           WHERE mw.interface_id = i.id
             AND mw.tenant_id = i.tenant_id
             AND mw.application_id = $2
         ) AS is_middleware,
         EXISTS (
           SELECT 1
           FROM interface_bindings b2
           WHERE b2.interface_id = i.id
             AND b2.tenant_id = i.tenant_id
             AND b2.integration_tool_application_id = $2
         ) AS is_integration_tool
       FROM interfaces i
       LEFT JOIN (
         interface_bindings b
         JOIN interface_legs l ON l.id = b.interface_leg_id AND l.tenant_id = b.tenant_id
         JOIN app_instances si ON si.id = b.source_instance_id AND si.tenant_id = b.tenant_id
         JOIN app_instances ti ON ti.id = b.target_instance_id AND ti.tenant_id = b.tenant_id
       ) ON b.interface_id = i.id AND b.tenant_id = i.tenant_id
       LEFT JOIN applications sa ON sa.id = i.source_application_id AND sa.tenant_id = i.tenant_id
       LEFT JOIN applications ta ON ta.id = i.target_application_id AND ta.tenant_id = i.tenant_id
       WHERE i.tenant_id = $1
         AND (
           b.id IS NOT NULL
           -- An interface without any binding: listed for its source and target applications.
           OR (i.source_application_id = $2 OR i.target_application_id = $2)
         )
         AND (
           i.source_application_id = $2
           OR i.target_application_id = $2
           OR EXISTS (
             SELECT 1
             FROM interface_middleware_applications mw2
             WHERE mw2.interface_id = i.id
               AND mw2.tenant_id = i.tenant_id
               AND mw2.application_id = $2
           )
           OR b.integration_tool_application_id = $2
         )
       -- In each environment, a binding that names a deployment of the application first: through a
       -- middleware, the step that does not reach it must not hide the one that does.
       ORDER BY i.id, b.environment NULLS LAST,
                (CASE WHEN si.application_id = $2 OR ti.application_id = $2 THEN 0 ELSE 1 END), b.created_at ASC`,
      [tenantId, appId],
    );

    const designations = await readDeploymentDesignations(mg, tenantId, rows.map((row) => row.deployment_id));
    const items = rows.map((row) => ({
      id: row.interface_id,
      interface_reference: row.interface_reference,
      interface_id: row.interface_code,
      name: row.interface_name,
      environment: row.environment,
      source_application_id: row.source_application_id,
      source_application_name: row.source_application_name,
      source_application_reference: row.source_application_reference,
      target_application_id: row.target_application_id,
      target_application_name: row.target_application_name,
      target_application_reference: row.target_application_reference,
      middleware_application_ids: row.middleware_application_ids || [],
      middleware_application_names: row.middleware_application_names || [],
      via_middleware: !!(row.via_middleware || row.is_middleware || row.is_integration_tool),
      // The application's deployment this row's binding names: an environment may hold several.
      deployment: row.deployment_id ? designations.get(row.deployment_id.toLowerCase()) ?? null : null,
    }));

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
      return readInterfaceMap(manager, tenantId, opts.usageReader, { selection, lifecycles, includeBindings });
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
    const companyParams = companyIds.length > 0 ? [companyIds] : [];

    const bindingRows: Array<any> = await manager.query(
      `SELECT
         b.id AS binding_id,
         b.interface_id,
         b.interface_leg_id,
         l.leg_type,
         l.from_role,
         l.to_role,
         b.environment,
         b.source_instance_id,
         b.target_instance_id,
         si.application_id AS binding_source_application_id,
         ti.application_id AS binding_target_application_id,
         b.integration_tool_application_id,
         b.status AS binding_status,
         b.source_endpoint,
         b.target_endpoint,
         b.trigger_details,
         b.env_job_name,
         b.authentication_mode,
         b.monitoring_url,
         b.env_notes,
         i.interface_id AS interface_code,
         i.interface_reference,
         i.name AS interface_name,
         i.lifecycle AS interface_lifecycle,
         i.criticality AS interface_criticality,
         i.classification_incomplete,
         i.data_category,
         i.contains_pii,
         i.integration_route_type,
         i.source_application_id AS logical_source_application_id,
         i.target_application_id AS logical_target_application_id
       FROM interface_bindings b
       JOIN interfaces i ON i.id = b.interface_id
       JOIN interface_legs l ON l.id = b.interface_leg_id
       JOIN app_instances si ON si.id = b.source_instance_id
       JOIN app_instances ti ON ti.id = b.target_instance_id
       WHERE i.tenant_id = $1
         AND b.environment = $2
         AND i.lifecycle = ANY($3::text[])${companyIds.length > 0 ? `
         AND ${effectiveCompanyIdsSql('i')} && $4::uuid[]` : ''}`,
      [tenantId, environment, lifecycleFilters, ...companyParams],
    );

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
      data_category: string;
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
