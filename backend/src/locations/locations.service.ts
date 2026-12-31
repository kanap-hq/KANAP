import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOperator, ILike, In, Raw, Repository, SelectQueryBuilder } from 'typeorm';
import { Location } from './location.entity';
import { LocationUserContact } from './location-user-contact.entity';
import { LocationContactLink } from './location-contact.entity';
import { LocationLink } from './location-link.entity';
import { LocationSubItem } from './location-sub-item.entity';
import { buildWhereFromAgFilters, parsePagination } from '../common/pagination';
import { andCondition, compileAgFilterCondition, createParamNameGenerator, assertSetFilterModes, escapeLikePattern, normalizeAgFilterModel, setFilterMode } from '../common/ag-grid-filtering';
import { AuditService, AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { ItOpsSettings, ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import { Company } from '../companies/company.entity';
import { User } from '../users/user.entity';
import { ExternalContact } from '../contacts/external-contact.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { ShareItemDto } from '../notifications/dto/share-item.dto';
import { shareRecipientsOf } from '../notifications/share-recipients';
import { displayName } from '../common/display-name';
import { compareText, isTextColumn, textSortKey } from '../common/list-sort';
import { assertWebLinkUrl } from '../common/web-link-url';
import { duplicateNameException } from '../common/duplicate-name';
import { normalizeMarkdownRichText } from '../common/markdown-worker';
import { englishList, RecordInUseException } from '../common/record-in-use';
import { catalogLanguage, displayedCatalogLabels } from '../it-ops-settings/catalog-shipped-labels';
import { countryName, holidayLanguage } from '../working-day-profiles/public-holidays';
import {
  readLocationRelationCounts,
  readLocationRelations,
  type LocationRelationsContext,
} from './location-relations';

type HostingCategory = 'on_prem' | 'cloud';

/** Identity an inventory synchronisation gives a sub-location it manages. */
export type SubItemExternal = { source: string; id: string; url: string | null };

export type SubItemOpts = {
  manager?: EntityManager;
  /** Written to the three external columns; never read from a request body. */
  external?: SubItemExternal;
  audit?: AuditSourceOptions;
};

/**
 * The Created column's filter: a date model, by day (a text model answers 400).
 * buildWhereFromAgFilters cannot take this column (ILIKE does not apply to a timestamp).
 */
function createdAtFilter(filters: any): FindOperator<Date> | undefined {
  const model = filters && typeof filters === 'object' ? filters.created_at : undefined;
  if (!model) return undefined;
  const column = '__created_at__';
  const condition = compileAgFilterCondition(model, { expression: column, dataType: 'date' }, createParamNameGenerator('locCreated'));
  if (!condition) return undefined;
  return Raw((alias) => condition.sql.split(column).join(alias), condition.params);
}

/** The name of a site's operating company, for a query on `location`. */
const OPERATING_COMPANY_NAME_SQL = '(SELECT c.name FROM companies c WHERE c.id = location.operating_company_id AND c.tenant_id = location.tenant_id)';

@Injectable()
export class LocationsService {
  constructor(
    @InjectRepository(Location) private readonly repo: Repository<Location>,
    private readonly audit: AuditService,
    private readonly itOpsSettings: ItOpsSettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(Location) : this.repo;
  }

  private requireTenantId(tenantId?: string): string {
    const normalized = String(tenantId || '').trim();
    if (!normalized) {
      throw new BadRequestException('Tenant context is required');
    }
    return normalized;
  }

  private normalizeNullable(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text.length === 0 ? null : text;
  }

  private normalizeRequired(value: unknown, fieldLabel: string): string {
    const text = String(value ?? '').trim();
    if (!text) {
      throw new BadRequestException(`${fieldLabel} is required`);
    }
    return text;
  }

  private async resolveLocationIdentifier(
    identifier: string,
    opts?: { manager?: EntityManager; tenantId?: string },
  ): Promise<string> {
    const normalized = String(identifier || '').trim();
    if (!normalized) throw new NotFoundException('Location not found');

    const uuidMatch = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized);
    const referenceMatch = normalized.match(/^(LOC-\d+)(?:-.+)?$/i);
    if (!uuidMatch && !referenceMatch) {
      throw new NotFoundException('Location not found');
    }

    const mg = opts?.manager ?? this.repo.manager;
    const tenantId = String(opts?.tenantId || '').trim();
    const whereTenant = tenantId ? 'tenant_id = $2' : 'tenant_id = app_current_tenant()';
    const lookupValue = uuidMatch ? normalized : referenceMatch?.[1] || normalized;
    const rows: Array<{ id: string }> = await mg.query(
      `SELECT id::text AS id
       FROM locations
       WHERE ${uuidMatch ? 'id = $1' : 'upper(location_reference) = upper($1)'}
         AND ${whereTenant}
       LIMIT 1`,
      tenantId ? [lookupValue, tenantId] : [lookupValue],
    );
    const id = rows[0]?.id;
    if (!id) throw new NotFoundException('Location not found');
    return id;
  }

  private normalizeCountryIso(value: unknown): string | null {
    const normalized = this.normalizeNullable(value);
    if (!normalized) return null;
    if (normalized.length !== 2) {
      throw new BadRequestException('country_iso must be a 2-letter code');
    }
    return normalized.toUpperCase();
  }

  private async ensureUniqueName(
    value: string,
    tenantId: string,
    excludeId: string | null,
    manager?: EntityManager,
  ) {
    const mg = manager ?? this.repo.manager;
    const rows = await mg.query(
      `SELECT id FROM locations WHERE tenant_id = $3 AND lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2) LIMIT 1`,
      [value, excludeId, tenantId],
    );
    if (rows && rows.length > 0) throw duplicateNameException('Another location already has this name.');
  }

  /**
   * The hosting type and the provider of a site follow rule P7 (`resolveOfferedCatalogCode`): a code or
   * a name of the catalog; a retired value only on the site that already holds it (`held`).
   */
  private async resolveHostingType(
    value: unknown,
    tenantId: string,
    opts?: { manager?: EntityManager; settings?: ItOpsSettings; held?: string | null },
  ): Promise<string> {
    const normalized = String(value ?? '').trim();
    if (!normalized) {
      throw new BadRequestException('hosting_type is required');
    }
    const settings =
      opts?.settings ?? (await this.itOpsSettings.getSettingsForWrite(tenantId, opts?.manager));
    return resolveOfferedCatalogCode(normalized, settings.hostingTypes || [], {
      held: opts?.held,
      what: 'hosting type',
      list: 'hostingTypes',
    });
  }

  private async getHostingCategory(
    hostingType: string,
    tenantId: string,
    opts?: { manager?: EntityManager; settings?: ItOpsSettings },
  ): Promise<HostingCategory> {
    const settings =
      opts?.settings ?? (await this.itOpsSettings.getSettingsForWrite(tenantId, opts?.manager));
    const option = (settings.hostingTypes || []).find((item) => item.code === hostingType);
    return option?.category === 'on_prem' ? 'on_prem' : 'cloud';
  }

  private async resolveProvider(
    value: unknown,
    tenantId: string,
    opts?: { manager?: EntityManager; settings?: ItOpsSettings; held?: string | null },
  ): Promise<string | null> {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    if (!text) return null;
    const settings =
      opts?.settings ?? (await this.itOpsSettings.getSettingsForWrite(tenantId, opts?.manager));
    return resolveOfferedCatalogCode(text, settings.serverProviders || [], {
      held: opts?.held,
      what: 'provider',
      list: 'serverProviders',
    });
  }

  private async resolveOperatingCompany(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
  ): Promise<{ id: string; company: Company } | null> {
    const normalized = this.normalizeNullable(value);
    if (!normalized) return null;
    const mg = manager ?? this.repo.manager;
    const company = await mg.getRepository(Company).findOne({ where: { id: normalized, tenant_id: tenantId } as any });
    if (!company) {
      throw new BadRequestException('Operating company not found');
    }
    return { id: normalized, company };
  }

  private async loadLocationOrThrow(id: string, manager?: EntityManager): Promise<Location> {
    const repo = this.getRepo(manager);
    const location = await repo.findOne({ where: { id } });
    if (!location) throw new NotFoundException('Location not found');
    return location;
  }

  /**
   * Orders a list query built from find options, shared by `list` and `listIds`: the reference
   * sorts by its number (LOC-2 before LOC-10), the asset count by its count, the hosting type and the
   * provider by the label their column shows (the operating company of an internal site), the country
   * by its name, both in `lang` (the language of the screen), text columns alphabetically, and the id
   * breaks ties. Called after any `select`, which would
   * replace the sort key.
   */
  private async applyLocationSort(
    qb: SelectQueryBuilder<Location>,
    repo: Repository<Location>,
    sort: { field: string; direction: string },
    lang: unknown,
    tenantId?: string,
  ) {
    const allowedSortFields = ['location_reference', 'name', 'hosting_type', 'provider', 'country_iso', 'city', 'servers_count', 'created_at', 'updated_at'];
    const sortField = allowedSortFields.includes(sort.field) ? sort.field : 'created_at';
    const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC';
    let expression: string;
    if (sortField === 'location_reference') {
      expression = `CAST(NULLIF(substring(location.location_reference FROM '([0-9]+)$'), '') AS integer)`;
    } else if (sortField === 'servers_count') {
      expression = `(SELECT COUNT(*) FROM assets a WHERE a.location_id = location.id AND a.tenant_id = location.tenant_id)`;
    } else if (sortField === 'provider' || sortField === 'hosting_type') {
      const list = sortField === 'provider' ? 'serverProviders' : 'hostingTypes';
      const settings = tenantId ? await this.itOpsSettings?.getSettings(tenantId, { manager: repo.manager }) : null;
      qb.setParameter('sortLabels', JSON.stringify(displayedCatalogLabels(list, settings?.[list] ?? [], catalogLanguage(lang))));
      const label = `COALESCE(CAST(:sortLabels AS jsonb) ->> location.${sortField}, location.${sortField})`;
      expression = (await textSortKey(repo.manager))(sortField === 'provider' ? `COALESCE(${label}, ${OPERATING_COMPANY_NAME_SQL})` : label);
    } else if (sortField === 'country_iso') {
      // The database holds codes only: the names are put in order here, and the rows follow the
      // rank of their code.
      const used: Array<{ code: string }> = await repo.manager.query(
        `SELECT DISTINCT country_iso::text AS code FROM locations
         WHERE tenant_id = COALESCE($1::uuid, app_current_tenant()) AND country_iso IS NOT NULL`,
        [tenantId ?? null],
      );
      const language = holidayLanguage(lang);
      const collator = new Intl.Collator(language, { sensitivity: 'base' });
      const codes = used.map((row) => row.code)
        .sort((a, b) => collator.compare(countryName(a, language), countryName(b, language)));
      expression = `array_position(CAST(:countryOrder AS text[]), location.country_iso::text)`;
      qb.setParameter('countryOrder', codes);
    } else {
      const column = repo.metadata.findColumnWithPropertyName(sortField)!;
      const target = `location.${column.databaseName}`;
      expression = isTextColumn(column) ? (await textSortKey(repo.manager))(target) : target;
    }
    qb.addSelect(`(${expression})`, 'list_sort_key').orderBy('list_sort_key', direction, 'NULLS LAST').addOrderBy('location.id', 'ASC');
  }

  /**
   * The where clause of the list, its filters and its search, shared by `list`, `listIds` and
   * `listFilterValues`. The provider filters on the value the column displays: the catalog code of a hosted site, the
   * operating company of an internal one (see `providerFilter`); the other columns
   * filter on their own value.
   */
  private buildLocationWhere(filters: any, q: string | undefined, tenantId: string | undefined): Record<string, any> | Array<Record<string, any>> {
    const rest = { ...(filters ?? {}) };
    const providerModel = rest.provider;
    delete rest.provider;
    const where: Record<string, any> = buildWhereFromAgFilters(rest, ['location_reference', 'name', 'hosting_type', 'country_iso', 'city']);
    const created = createdAtFilter(filters);
    if (created) where.created_at = created;
    if (providerModel) {
      const condition = this.providerFilter(providerModel);
      if (condition) {
        where.provider = condition;
      } else if (normalizeAgFilterModel(providerModel)?.filterType === 'date') {
        // A date model on the provider column, as `buildWhereFromAgFilters` reads it.
        const fallback = buildWhereFromAgFilters({ provider: providerModel }, ['provider']);
        if (fallback.provider) where.provider = fallback.provider;
      }
    }
    // Explicit tenant_id filtering (defense-in-depth alongside RLS)
    if (tenantId) where.tenant_id = tenantId;
    if (!q) return where;
    // The typed value is read as it is: `\`, `%` and `_` are characters of it.
    const like = ILike(`%${escapeLikePattern(q)}%`);
    // A column the search reads keeps the filter the grid set on it (`andCondition`), so the two
    // hold together on every branch, and the list answers their intersection.
    return ['location_reference', 'name', 'city', 'region'].map((column) => ({ ...where, [column]: andCondition(where[column], like) }));
  }

  /**
   * A filter on the provider, read on the displayed value: the `provider` code of a
   * hosted site, the operating company's name of an internal one. A set keeps the
   * rows whose displayed value is ticked (the blank value keeps the rows showing
   * neither); a text model matches either source. Returns `undefined` when the
   * model carries no condition (an empty text filter), like `buildWhereFromAgFilters`.
   */
  private providerFilter(modelRaw: any): FindOperator<any> | undefined {
    const model = normalizeAgFilterModel(modelRaw);
    if (!model || typeof model !== 'object' || model.filterType === 'date') return undefined;
    if (model.filterType === 'set' || model.type === 'set') {
      if (!Array.isArray(model.values)) return undefined;
      if (setFilterMode(model) === 'exclude') {
        throw new BadRequestException(`The filter on "provider" cannot exclude values on this list: send the values to keep instead.`);
      }
      if (model.values.length === 0) return Raw(() => '1=0');
      const nonNull = model.values.filter((value: any) => value !== null && value !== undefined);
      const hasNull = model.values.some((value: any) => value === null || value === undefined);
      const parts: string[] = [];
      const params: Record<string, any> = {};
      if (nonNull.length > 0) {
        params.locProviderCodes = nonNull;
        params.locProviderNames = nonNull;
        parts.push('(location.provider IN (:...locProviderCodes) OR location.operating_company_id IN (SELECT id FROM companies WHERE tenant_id = location.tenant_id AND name IN (:...locProviderNames)))');
      }
      if (hasNull) parts.push('(location.provider IS NULL AND location.operating_company_id IS NULL)');
      return Raw(() => parts.join(' OR '), params);
    }
    const nextParam = createParamNameGenerator('locProvider');
    const onProvider = compileAgFilterCondition(model, { expression: 'location.provider', dataType: 'string' }, nextParam);
    if (!onProvider) return undefined;
    const onCompany = compileAgFilterCondition(
      model,
      { expression: OPERATING_COMPANY_NAME_SQL, dataType: 'string' },
      nextParam,
    );
    if (!onCompany) return Raw(() => onProvider.sql, onProvider.params);
    return Raw(() => `(${onProvider.sql} OR ${onCompany.sql})`, { ...onProvider.params, ...onCompany.params });
  }

  async list(query: any, opts?: { manager?: EntityManager; tenantId?: string }) {
    const repo = this.getRepo(opts?.manager);
    const { page, limit, skip, sort, q, filters } = parsePagination(query, {
      field: 'created_at',
      direction: 'DESC',
    });
    assertSetFilterModes(filters, ['created_at']);
    const where = this.buildLocationWhere(filters, q, opts?.tenantId);
    const qb = repo.createQueryBuilder('location').setFindOptions({ where });
    const total = await qb.clone().getCount();
    await this.applyLocationSort(qb, repo, sort, query?.lang, opts?.tenantId);
    const rows = await qb.offset(skip).limit(limit).getMany();
    const mg = opts?.manager ?? repo.manager;
    const companyIds = Array.from(new Set(rows.map((row) => row.operating_company_id).filter(Boolean))) as string[];
    let companyMap: Record<string, string> = {};
    if (companyIds.length) {
      const companies = await mg.getRepository(Company).find({ where: { id: In(companyIds) } as any });
      companyMap = Object.fromEntries(companies.map((c) => [c.id, c.name]));
    }
    const ids = rows.map((row) => row.id);
    let assetCounts: Record<string, number> = {};
    if (ids.length) {
      const tenantFilter = opts?.tenantId ? ` AND tenant_id = $2` : '';
      const countParams: any[] = [ids];
      if (opts?.tenantId) countParams.push(opts.tenantId);
      const rawCounts: Array<{ location_id: string; c: string }> = await mg.query(
        `SELECT location_id, COUNT(*)::text as c FROM assets WHERE location_id = ANY($1)${tenantFilter} GROUP BY location_id`,
        countParams,
      );
      assetCounts = Object.fromEntries(rawCounts.map((r) => [r.location_id, Number(r.c)]));
    }
    // Fetch sub-location names per location
    let subLocationMap: Record<string, string[]> = {};
    if (ids.length) {
      const tenantSubFilter = opts?.tenantId ? ` AND tenant_id = $2` : '';
      const subParams: any[] = [ids];
      if (opts?.tenantId) subParams.push(opts.tenantId);
      const subRows: Array<{ location_id: string; name: string }> = await mg.query(
        `SELECT location_id, name FROM location_sub_items WHERE location_id = ANY($1)${tenantSubFilter} ORDER BY name ASC`,
        subParams,
      );
      for (const r of subRows) {
        (subLocationMap[r.location_id] ??= []).push(r.name);
      }
    }
    const items = rows.map((row) => ({
      ...row,
      operating_company_name: row.operating_company_id ? companyMap[row.operating_company_id] ?? null : null,
      servers_count: assetCounts[row.id] ?? 0,
      sub_locations: subLocationMap[row.id] ?? [],
    }));
    return { items, total, page, limit };
  }

  async listIds(query: any, opts?: { manager?: EntityManager; tenantId?: string }): Promise<{ ids: string[]; refs: string[]; total: number }> {
    const repo = this.getRepo(opts?.manager);
    const { sort, q, filters } = parsePagination(query, {
      field: 'created_at',
      direction: 'DESC',
    });
    assertSetFilterModes(filters, ['created_at']);
    const where = this.buildLocationWhere(filters, q, opts?.tenantId);

    const limit = Math.min(Math.max(Number(query?.limit) || 10000, 1), 10000);
    const qb = repo.createQueryBuilder('location').setFindOptions({ where });
    const total = await qb.clone().getCount();
    qb.select('location.id', 'id').addSelect('location.location_reference', 'location_reference');
    await this.applyLocationSort(qb, repo, sort, query?.lang, opts?.tenantId);
    const rows = await qb.limit(limit).getRawMany();
    const ids = rows.map((row: any) => row.id);
    const refs = rows.map((row: any) => row.location_reference || row.id);
    return { ids, refs, total };
  }

  /** The values each asked column still shows with the filters of the other columns and the search. */
  async listFilterValues(query: any, opts?: { manager?: EntityManager; tenantId?: string }): Promise<Record<string, Array<string | null>>> {
    const tenantId = this.requireTenantId(opts?.tenantId);
    const repo = this.getRepo(opts?.manager);
    const allowed = new Set(['hosting_type', 'provider', 'country_iso', 'city']);
    const fields = String(query.fields || query.field || '').split(',').map((f: string) => f.trim()).filter((f) => allowed.has(f));
    if (fields.length === 0) return {};
    const { q, filters } = parsePagination(query, { field: 'created_at', direction: 'DESC' });
    assertSetFilterModes(filters, ['created_at']);

    const results: Record<string, Array<string | null>> = {};
    for (const field of fields) {
      const others = { ...(filters ?? {}) };
      delete others[field];
      const qb = repo.createQueryBuilder('location')
        .setFindOptions({ where: this.buildLocationWhere(others, q, tenantId) })
        .select(`location.${field}`, 'value')
        .distinct(true);
      // The provider column displays the provider code of a hosted site, the operating company's
      // name of an internal one, and nothing when a site has neither.
      if (field === 'provider') qb.addSelect(OPERATING_COMPANY_NAME_SQL, 'company');
      const rows = await qb.getRawMany<{ value: string | null; company?: string | null }>();
      const values = new Set<string | null>();
      for (const { value, company } of rows) {
        if (value !== null) values.add(value);
        if (company) values.add(company);
        if (value === null && !company) values.add(null);
      }
      results[field] = Array.from(values).sort(compareText);
    }
    return results;
  }

  async get(id: string, opts?: { manager?: EntityManager; include?: string[]; tenantId?: string }) {
    const resolvedId = await this.resolveLocationIdentifier(id, opts);
    const repo = this.getRepo(opts?.manager);
    const where: Record<string, any> = { id: resolvedId };
    if (opts?.tenantId) {
      where.tenant_id = opts.tenantId;
    }
    const location = await repo.findOne({ where: where as any });
    if (!location) throw new NotFoundException('Location not found');
    const includeSet = new Set(
      (opts?.include ?? []).map((v) => String(v || '').trim()).filter((v) => !!v),
    );
    const result: any = { ...location };
    // The assets here: a location that holds any refuses its delete, and the page says so before asking.
    const [usage] = await (opts?.manager ?? repo.manager).query(
      `SELECT count(*)::int AS total FROM assets WHERE tenant_id = $1 AND location_id = $2`,
      [location.tenant_id, location.id],
    );
    result.usage_count = Number(usage?.total ?? 0);
    if (includeSet.has('internal_contacts')) {
      result.internal_contacts = await this.fetchInternalContacts(resolvedId, opts?.manager);
    }
    if (includeSet.has('external_contacts')) {
      result.external_contacts = await this.fetchExternalContacts(resolvedId, opts?.manager);
    }
    if (includeSet.has('links')) {
      result.links = await this.listLinks(resolvedId, { manager: opts?.manager });
    }
    return result;
  }

  async create(body: any, tenantId: string, userId: string | null, opts?: { manager?: EntityManager; audit?: AuditSourceOptions }) {
    const tenant = this.requireTenantId(tenantId);
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const name = this.normalizeRequired(body.name, 'name');
    await this.ensureUniqueName(name, tenant, null, mg);
    const settings = await this.itOpsSettings.getSettingsForWrite(tenant, mg);
    const hostingType = await this.resolveHostingType(body.hosting_type, tenant, { manager: mg, settings });
    const category = await this.getHostingCategory(hostingType, tenant, { manager: mg, settings });
    const operatingCompany = category === 'on_prem' ? await this.resolveOperatingCompany(body.operating_company_id, tenant, mg) : null;
    let countryIso = this.normalizeCountryIso(body.country_iso);
    let city = this.normalizeNullable(body.city);
    if (category === 'on_prem' && operatingCompany?.company) {
      countryIso = countryIso ?? this.normalizeCountryIso(operatingCompany.company.country_iso);
      city = city ?? this.normalizeNullable(operatingCompany.company.city);
    }
    const provider = category === 'cloud' ? await this.resolveProvider(body.provider, tenant, { manager: mg, settings }) : null;
    const region = category === 'cloud' ? this.normalizeNullable(body.region) : null;
    // The additional information is rich text.
    const additionalInfo = await normalizeMarkdownRichText(this.normalizeNullable(body.additional_info), {
      fieldName: 'additional_info',
    });
    const entity = repo.create({
      name,
      hosting_type: hostingType,
      operating_company_id: operatingCompany?.id ?? null,
      country_iso: countryIso,
      city,
      provider,
      region,
      additional_info: additionalInfo,
    });
    const inserted = await repo.save(entity);
    // The reference (`LOC-n`) is given by a trigger after the insert: read the stored row.
    const saved = await repo.findOneOrFail({ where: { id: inserted.id } });
    await this.audit.log(
      {
        table: 'locations',
        recordId: saved.id,
        action: 'create',
        before: null,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return saved;
  }

  async update(
    id: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager; audit?: AuditSourceOptions },
  ) {
    const tenant = this.requireTenantId(tenantId);
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const existing = await repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Location not found');
    const before = { ...existing };
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    if (has('name')) {
      const name = this.normalizeRequired(body.name, 'name');
      await this.ensureUniqueName(name, tenant, existing.id, mg);
      existing.name = name;
    }
    const settings = await this.itOpsSettings.getSettingsForWrite(tenant, mg);
    let category = await this.getHostingCategory(existing.hosting_type, tenant, { manager: mg, settings });
    if (has('hosting_type')) {
      const nextType = await this.resolveHostingType(body.hosting_type, tenant, { manager: mg, settings, held: existing.hosting_type });
      if (nextType !== existing.hosting_type) {
        existing.hosting_type = nextType;
        const nextCategory = await this.getHostingCategory(nextType, tenant, { manager: mg, settings });
        if (nextCategory !== category) {
          if (nextCategory === 'on_prem') {
            existing.provider = null;
            existing.region = null;
          } else {
            existing.operating_company_id = null;
          }
        }
        category = nextCategory;
      }
    }
    if (category === 'on_prem') {
      if (has('operating_company_id')) {
        const resolved = await this.resolveOperatingCompany(body.operating_company_id, tenant, mg);
        const prevCompany = existing.operating_company_id;
        existing.operating_company_id = resolved?.id ?? null;
        if (resolved?.company && resolved.id !== prevCompany) {
          if (!has('country_iso') && !existing.country_iso) {
            existing.country_iso = resolved.company.country_iso ?? null;
          }
          if (!has('city') && !existing.city) {
            existing.city = resolved.company.city ?? null;
          }
        }
      }
    } else {
      existing.operating_company_id = null;
    }

    if (category === 'cloud') {
      if (has('provider')) {
        existing.provider = await this.resolveProvider(body.provider, tenant, { manager: mg, settings, held: existing.provider });
      }
      if (has('region')) {
        existing.region = this.normalizeNullable(body.region);
      }
    } else {
      existing.provider = null;
      existing.region = null;
    }

    if (has('additional_info')) {
      // Rich text: a changed text is checked as a write, the stored one is kept as it is.
      existing.additional_info = await normalizeMarkdownRichText(this.normalizeNullable(body.additional_info), {
        fieldName: 'additional_info',
        storedValue: existing.additional_info,
      });
    }

    if (has('country_iso')) {
      existing.country_iso = this.normalizeCountryIso(body.country_iso);
    }
    if (has('city')) {
      existing.city = this.normalizeNullable(body.city);
    }

    const saved = await repo.save(existing);
    await this.audit.log(
      {
        table: 'locations',
        recordId: saved.id,
        action: 'update',
        before,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return saved;
  }

  async shareLocation(
    locationId: string,
    dto: ShareItemDto,
    tenantId: string,
    userId: string,
    opts?: { manager?: EntityManager },
  ) {
    const tenant = this.requireTenantId(tenantId);
    const { userIds, rawEmails } = shareRecipientsOf(dto);
    const mg = opts?.manager ?? this.repo.manager;
    const location = await this.loadLocationOrThrow(locationId, opts?.manager);
    const senderRows = await mg.query('SELECT first_name, last_name, email FROM users WHERE id = $1', [userId]);
    const senderName = displayName(senderRows[0], 'Someone');

    const recipientRows = userIds.length > 0
      ? await mg.query(
          `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.locale
           FROM users u
           JOIN roles ro ON ro.id = u.role_id
           WHERE u.id = ANY($1) AND u.status = 'enabled'
             AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [userIds],
        )
      : [];

    if (recipientRows.length > 0 || rawEmails.length > 0) {
      this.notifications.notifyShare({
        itemType: 'location',
        itemId: location.id,
        itemName: location.name,
        senderName,
        senderEmail: senderRows[0]?.email ?? null,
        message: dto.message,
        recipients: recipientRows,
        rawEmails,
        tenantId: tenant,
        itemRef: location.location_reference ?? undefined,
      });
    }

    // The record and the number of people the mail went to: the route's audit row (share-events.interceptor.ts).
    return { ok: true, record_id: location.id, mailed_to: recipientRows.length + rawEmails.length };
  }

  /**
   * The refusal of a location's delete (`LOCATION_IN_USE`, with its assets counted), or null when
   * no asset is there. Every asset has a location: the assets move to another location first.
   */
  async deleteRefusal(location: Pick<Location, 'id' | 'name' | 'tenant_id'>, manager: EntityManager): Promise<RecordInUseException | null> {
    const [row] = await manager.query(
      `SELECT count(*)::int AS total FROM assets WHERE tenant_id = $1 AND location_id = $2`,
      [location.tenant_id, location.id],
    );
    const total = Number(row?.total ?? 0);
    if (total === 0) return null;
    return new RecordInUseException(
      'LOCATION_IN_USE',
      'location',
      location.name,
      [{ type: 'assets', total }],
      `Cannot delete location "${location.name}": it still holds ${englishList([{ type: 'assets', total }])}. Move ${total === 1 ? 'it' : 'them'} to another location first.`,
    );
  }

  async delete(id: string, userId: string | null, opts?: { manager?: EntityManager; audit?: AuditSourceOptions }) {
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    const existing = await repo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Location not found');
    const refusal = await this.deleteRefusal(existing, mg);
    if (refusal) throw refusal;
    await repo.delete({ id } as any);
    await this.audit.log(
      {
        table: 'locations',
        recordId: id,
        action: 'delete',
        before: existing,
        after: null,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return { ok: true };
  }

  async listInternalContacts(locationId: string, opts?: { manager?: EntityManager }) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    return this.fetchInternalContacts(locationId, opts?.manager);
  }

  private async fetchInternalContacts(locationId: string, manager?: EntityManager) {
    const mg = manager ?? this.repo.manager;
    const rows = await mg
      .getRepository(LocationUserContact)
      .find({ where: { location_id: locationId } as any, order: { created_at: 'DESC' as any } });
    const userIds = Array.from(new Set(rows.map((row) => row.user_id)));
    let usersMap: Record<string, ReturnType<typeof this.serializeUser>> = {};
    if (userIds.length) {
      const users = await mg.getRepository(User).find({ where: { id: In(userIds) } as any });
      usersMap = Object.fromEntries(users.map((u) => [u.id, this.serializeUser(u)]));
    }
    return rows.map((row) => ({
      ...row,
      user: usersMap[row.user_id] ?? null,
    }));
  }

  async addInternalContact(
    locationId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const tenant = this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const contactUserId = this.normalizeRequired(body.user_id, 'user_id');
    const role = this.normalizeNullable(body.role);
    const mg = opts?.manager ?? this.repo.manager;
    const user = await mg.getRepository(User).findOne({ where: { id: contactUserId, tenant_id: tenant } as any });
    if (!user) throw new BadRequestException('User not found');
    const repo = mg.getRepository(LocationUserContact);
    const existing = await repo.findOne({ where: { location_id: locationId, user_id: contactUserId } as any });
    if (existing) {
      throw new BadRequestException('User already linked to this location');
    }
    const entity = repo.create({ location_id: locationId, user_id: contactUserId, role });
    const saved = await repo.save(entity);
    await this.audit.log(
      { table: 'location_user_contacts', recordId: saved.id, action: 'create', before: null, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async updateInternalContact(
    locationId: string,
    contactId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const tenant = this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationUserContact);
    const existing = await repo.findOne({ where: { id: contactId } });
    if (!existing || existing.location_id !== locationId) {
      throw new NotFoundException('Contact link not found');
    }
    const before = { ...existing };
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body ?? {}, key);
    if (has('role')) {
      existing.role = this.normalizeNullable(body.role);
    }
    if (has('user_id')) {
      const contactUserId = this.normalizeRequired(body.user_id, 'user_id');
      const user = await mg.getRepository(User).findOne({ where: { id: contactUserId, tenant_id: tenant } as any });
      if (!user) throw new BadRequestException('User not found');
      if (contactUserId !== existing.user_id) {
        const duplicate = await repo.findOne({ where: { location_id: locationId, user_id: contactUserId } as any });
        if (duplicate) {
          throw new BadRequestException('User already linked to this location');
        }
        existing.user_id = contactUserId;
      }
    }
    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await this.audit.log(
      { table: 'location_user_contacts', recordId: saved.id, action: 'update', before, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async removeInternalContact(
    locationId: string,
    contactId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationUserContact);
    const existing = await repo.findOne({ where: { id: contactId } });
    if (!existing || existing.location_id !== locationId) {
      return { ok: true };
    }
    await repo.delete({ id: contactId } as any);
    await this.audit.log(
      { table: 'location_user_contacts', recordId: contactId, action: 'delete', before: existing, after: null, userId },
      { manager: mg },
    );
    return { ok: true };
  }

  async listExternalContacts(locationId: string, opts?: { manager?: EntityManager }) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    return this.fetchExternalContacts(locationId, opts?.manager);
  }

  private async fetchExternalContacts(locationId: string, manager?: EntityManager) {
    const mg = manager ?? this.repo.manager;
    const rows = await mg
      .getRepository(LocationContactLink)
      .find({ where: { location_id: locationId } as any, order: { created_at: 'DESC' as any } });
    const contactIds = Array.from(new Set(rows.map((row) => row.contact_id)));
    let contactsMap: Record<string, ReturnType<typeof this.serializeExternalContact>> = {};
    if (contactIds.length) {
      const contacts = await mg.getRepository(ExternalContact).find({ where: { id: In(contactIds) } as any });
      contactsMap = Object.fromEntries(contacts.map((c) => [c.id, this.serializeExternalContact(c)]));
    }
    return rows.map((row) => ({
      ...row,
      contact: contactsMap[row.contact_id] ?? null,
    }));
  }

  async addExternalContact(
    locationId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const tenant = this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const contactId = this.normalizeRequired(body.contact_id, 'contact_id');
    const role = this.normalizeNullable(body.role);
    const mg = opts?.manager ?? this.repo.manager;
    const contact = await mg
      .getRepository(ExternalContact)
      .findOne({ where: { id: contactId, tenant_id: tenant } as any });
    if (!contact) throw new BadRequestException('External contact not found');
    const repo = mg.getRepository(LocationContactLink);
    const existing = await repo.findOne({ where: { location_id: locationId, contact_id: contactId } as any });
    if (existing) {
      throw new BadRequestException('External contact already linked to this location');
    }
    const entity = repo.create({ location_id: locationId, contact_id: contactId, role });
    const saved = await repo.save(entity);
    await this.audit.log(
      { table: 'location_contacts', recordId: saved.id, action: 'create', before: null, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async updateExternalContact(
    locationId: string,
    linkId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const tenant = this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationContactLink);
    const existing = await repo.findOne({ where: { id: linkId } });
    if (!existing || existing.location_id !== locationId) {
      throw new NotFoundException('External contact link not found');
    }
    const before = { ...existing };
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body ?? {}, key);
    if (has('role')) {
      existing.role = this.normalizeNullable(body.role);
    }
    if (has('contact_id')) {
      const contactId = this.normalizeRequired(body.contact_id, 'contact_id');
      const contact = await mg
        .getRepository(ExternalContact)
        .findOne({ where: { id: contactId, tenant_id: tenant } as any });
      if (!contact) throw new BadRequestException('External contact not found');
      if (contactId !== existing.contact_id) {
        const duplicate = await repo.findOne({ where: { location_id: locationId, contact_id: contactId } as any });
        if (duplicate) {
          throw new BadRequestException('External contact already linked to this location');
        }
        existing.contact_id = contactId;
      }
    }
    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await this.audit.log(
      { table: 'location_contacts', recordId: saved.id, action: 'update', before, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async removeExternalContact(
    locationId: string,
    linkId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationContactLink);
    const existing = await repo.findOne({ where: { id: linkId } });
    if (!existing || existing.location_id !== locationId) {
      return { ok: true };
    }
    await repo.delete({ id: linkId } as any);
    await this.audit.log(
      { table: 'location_contacts', recordId: linkId, action: 'delete', before: existing, after: null, userId },
      { manager: mg },
    );
    return { ok: true };
  }

  async listLinks(locationId: string, opts?: { manager?: EntityManager }) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    return mg
      .getRepository(LocationLink)
      .find({ where: { location_id: locationId } as any, order: { created_at: 'DESC' as any } });
  }

  async createLink(
    locationId: string,
    body: any,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const url = assertWebLinkUrl(this.normalizeRequired(body.url, 'url'));
    const description = this.normalizeNullable(body.description);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationLink);
    const entity = repo.create({ location_id: locationId, url, description });
    const saved = await repo.save(entity);
    await this.audit.log(
      { table: 'location_links', recordId: saved.id, action: 'create', before: null, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async updateLink(
    locationId: string,
    linkId: string,
    body: any,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationLink);
    const existing = await repo.findOne({ where: { id: linkId } });
    if (!existing || existing.location_id !== locationId) {
      throw new NotFoundException('Location link not found');
    }
    const before = { ...existing };
    if (Object.prototype.hasOwnProperty.call(body ?? {}, 'description')) {
      existing.description = this.normalizeNullable(body.description);
    }
    if (Object.prototype.hasOwnProperty.call(body ?? {}, 'url')) {
      existing.url = assertWebLinkUrl(this.normalizeRequired(body.url, 'url'));
    }
    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await this.audit.log(
      { table: 'location_links', recordId: saved.id, action: 'update', before, after: saved, userId },
      { manager: mg },
    );
    return saved;
  }

  async deleteLink(locationId: string, linkId: string, userId: string | null, opts?: { manager?: EntityManager }) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationLink);
    const existing = await repo.findOne({ where: { id: linkId } });
    if (!existing || existing.location_id !== locationId) {
      return { ok: true };
    }
    await repo.delete({ id: linkId } as any);
    await this.audit.log(
      { table: 'location_links', recordId: linkId, action: 'delete', before: existing, after: null, userId },
      { manager: mg },
    );
    return { ok: true };
  }

  /** The Relations tab (`location-relations.ts`). `id` is a uuid or a `LOC-n` reference. */
  async relations(id: string, ctx: LocationRelationsContext, opts: { manager: EntityManager; tenantId?: string }) {
    const resolved = await this.resolveLocationIdentifier(id, opts);
    return readLocationRelations(opts.manager, resolved, ctx);
  }

  /** The Relations tab badge. */
  async relationCounts(id: string, ctx: LocationRelationsContext, opts: { manager: EntityManager; tenantId?: string }) {
    const resolved = await this.resolveLocationIdentifier(id, opts);
    return readLocationRelationCounts(opts.manager, resolved, ctx);
  }

  // ── Sub-item CRUD ──────────────────────────────────────────────────

  /**
   * External identity of a sub-location, as an inventory synchronisation knows
   * it. It is passed through `opts` and NEVER read from the request body: the
   * controller hands the raw HTTP body straight to these methods, so reading it
   * from there would let anyone with the locations permission forge the link
   * between a Netbox object and a KANAP sub-location.
   */
  private subItemExternal(
    external: SubItemExternal | undefined,
  ): Pick<LocationSubItem, 'external_source' | 'external_id' | 'external_url'> | null {
    if (!external) return null;
    const source = String(external.source || '').trim();
    const id = String(external.id || '').trim();
    if (!source || !id) return null;
    return {
      external_source: source,
      external_id: id,
      external_url: this.normalizeNullable(external.url),
    };
  }

  async listSubItems(locationId: string, opts?: { manager?: EntityManager }) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const rows: Array<{
      id: string;
      tenant_id: string;
      location_id: string;
      name: string;
      description: string | null;
      display_order: number;
      external_source: string | null;
      external_url: string | null;
      created_at: Date;
      updated_at: Date;
      usage_count: string | number;
    }> = await mg.query(
      `SELECT sl.id, sl.tenant_id, sl.location_id, sl.name, sl.description,
              sl.display_order, sl.external_source, sl.external_url,
              sl.created_at, sl.updated_at,
              (SELECT COUNT(*)::int FROM assets a WHERE a.sub_location_id = sl.id) AS usage_count
       FROM location_sub_items sl
       WHERE sl.location_id = $1
       ORDER BY sl.name ASC`,
      [locationId],
    );
    return rows.map((row) => ({
      ...row,
      usage_count: Number(row.usage_count) || 0,
    }));
  }

  async createSubItem(
    locationId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: SubItemOpts,
  ) {
    this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const name = this.normalizeRequired(body.name, 'name');
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationSubItem);

    // Case-insensitive uniqueness within the location
    const duplicate = await repo
      .createQueryBuilder('si')
      .where('si.location_id = :locationId', { locationId })
      .andWhere('si.tenant_id = :tenantId', { tenantId })
      .andWhere('lower(si.name) = lower(:name)', { name })
      .getOne();
    if (duplicate) throw duplicateNameException(`Sub-location "${name}" already exists at this location`);

    // Assign display_order = MAX + 1
    const maxResult = await repo
      .createQueryBuilder('si')
      .select('COALESCE(MAX(si.display_order), -1)', 'max_order')
      .where('si.location_id = :locationId', { locationId })
      .andWhere('si.tenant_id = :tenantId', { tenantId })
      .getRawOne();
    const displayOrder = (maxResult?.max_order ?? -1) + 1;

    const description = this.normalizeNullable(body.description);
    const external = this.subItemExternal(opts?.external);
    const entity = repo.create({
      location_id: locationId,
      name,
      description,
      display_order: displayOrder,
      ...(external ?? {}),
    });
    const saved = await repo.save(entity);
    await this.audit.log(
      {
        table: 'location_sub_items',
        recordId: saved.id,
        action: 'create',
        before: null,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return saved;
  }

  async updateSubItem(
    locationId: string,
    subItemId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: SubItemOpts,
  ) {
    this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationSubItem);
    const existing = await repo.findOne({ where: { id: subItemId } });
    if (!existing || existing.location_id !== locationId) {
      throw new NotFoundException('Sub-location not found');
    }
    const before = { ...existing };

    if (Object.prototype.hasOwnProperty.call(body ?? {}, 'name')) {
      const name = this.normalizeRequired(body.name, 'name');
      // Case-insensitive uniqueness check (exclude self)
      const duplicate = await repo
        .createQueryBuilder('si')
        .where('si.location_id = :locationId', { locationId })
        .andWhere('si.tenant_id = :tenantId', { tenantId })
        .andWhere('lower(si.name) = lower(:name)', { name })
        .andWhere('si.id != :id', { id: subItemId })
        .getOne();
      if (duplicate) throw duplicateNameException(`Sub-location "${name}" already exists at this location`);
      existing.name = name;
    }

    if (Object.prototype.hasOwnProperty.call(body ?? {}, 'description')) {
      existing.description = this.normalizeNullable(body.description);
    }

    // Identity travels through opts only. An adoption (a hand-made
    // sub-location Netbox takes over) sets it for the first time; every later
    // run refreshes the deep link.
    const external = this.subItemExternal(opts?.external);
    if (external) {
      existing.external_source = external.external_source;
      existing.external_id = external.external_id;
      existing.external_url = external.external_url;
    }

    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await this.audit.log(
      {
        table: 'location_sub_items',
        recordId: saved.id,
        action: 'update',
        before,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return saved;
  }

  /**
   * Deletes a sub-location; the assets in it are kept and left without a sub-location (the
   * Sub-locations table confirms it first). `opts.audit` carries the source of a write made for the
   * assistant's card.
   */
  async deleteSubItem(
    locationId: string,
    subItemId: string,
    userId: string | null,
    opts?: { manager?: EntityManager; audit?: AuditSourceOptions },
  ) {
    await this.loadLocationOrThrow(locationId, opts?.manager);
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationSubItem);
    const existing = await repo.findOne({ where: { id: subItemId } });
    if (!existing || existing.location_id !== locationId) {
      return { ok: true };
    }
    // The assets in it, locked and read as they are: each gets the History entry its page writes
    // when the sub-location is emptied by hand (`AssetsCrudService.update`), written below in one
    // statement for all of them, by the author of the gesture and its source.
    const detached: Array<Record<string, unknown>> = await mg.query(
      `SELECT * FROM assets WHERE tenant_id = $2 AND sub_location_id = $1 ORDER BY id FOR UPDATE`,
      [subItemId, existing.tenant_id],
    );

    // Clear sub_location_id on affected assets before deleting
    await mg.query(
      `UPDATE assets SET sub_location_id = NULL WHERE sub_location_id = $1`,
      [subItemId],
    );
    await writeAuditLogs(mg, detached.map((before) => ({
      table: 'assets',
      recordId: String(before.id),
      action: 'update',
      before,
      after: { ...before, sub_location_id: null },
      userId,
      source: opts?.audit?.source,
      sourceRef: opts?.audit?.sourceRef ?? null,
    })));

    await repo.delete({ id: subItemId } as any);
    await this.audit.log(
      {
        table: 'location_sub_items',
        recordId: subItemId,
        action: 'delete',
        before: existing,
        after: null,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: mg },
    );
    return { ok: true };
  }

  async reorderSubItems(
    locationId: string,
    orderedIds: string[],
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    this.requireTenantId(tenantId);
    await this.loadLocationOrThrow(locationId, opts?.manager);
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      throw new BadRequestException('ordered_ids must be a non-empty array');
    }
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(LocationSubItem);

    const currentItems = await repo.find({
      where: { location_id: locationId } as any,
      select: ['id'],
    });
    const currentIds = new Set(currentItems.map((i) => i.id));

    // Validate orderedIds is an exact permutation
    if (orderedIds.length !== currentIds.size || !orderedIds.every((id) => currentIds.has(id))) {
      throw new BadRequestException('ordered_ids must be an exact permutation of current sub-location IDs');
    }

    // Batch update display_order
    for (let i = 0; i < orderedIds.length; i++) {
      await mg.query(
        `UPDATE location_sub_items SET display_order = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`,
        [i, orderedIds[i], tenantId],
      );
    }

    await this.audit.log(
      {
        table: 'location_sub_items',
        recordId: locationId,
        action: 'update',
        before: null,
        after: { ordered_ids: orderedIds },
        userId,
        // The reorder names the site in `record_id` and has no `location_id` key: hand the parent.
        parent: { table: 'locations', id: locationId },
      },
      { manager: mg },
    );
    return { ok: true };
  }

  private serializeUser(user: User | undefined) {
    if (!user) return null;
    return {
      id: user.id,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
    };
  }

  private serializeExternalContact(contact: ExternalContact | undefined) {
    if (!contact) return null;
    return {
      id: contact.id,
      first_name: contact.first_name,
      last_name: contact.last_name,
      job_title: contact.job_title,
      email: contact.email,
      phone: contact.phone,
    };
  }
}
