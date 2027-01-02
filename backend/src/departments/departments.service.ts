import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { Department } from './department.entity';
import { sameStoredLifecycle, sameStoredValues } from '../common/csv-sheet/unchanged';
import { parseExportPagination, parsePagination, type Sort } from '../common/pagination';
import { orderListQuery } from '../common/list-sort';
import { parseReferenceNumber, parseReferenceSearch } from '../common/parse-item-number';
import { parseFilters } from '../common/parse-filters';

const DEPARTMENT_SORT_COLUMNS = new Set(['id', 'item_number', 'company_id', 'name', 'description', 'status', 'created_at', 'updated_at']);
const DEPARTMENT_TEXT_SORTS = new Set(['name', 'description']);
import { AuditService, AuditSourceOptions } from '../audit/audit.service';
import { Company } from '../companies/company.entity';
import { companyYearPeriod, parseCompanyYear } from '../companies/company-year';
import {
  buildQuickSearchConditions,
  compileAgFilterCondition,
  compileReferenceFilter,
  createParamNameGenerator,
  FilterTargetConfig,
  CompiledCondition,
} from '../common/ag-grid-filtering';
import { applyStatusFilter, extractStatusFilterFromAgModel } from '../common/status-filter';
import { StatusState, STATUS_STATES, deriveStatusFromDisabledAt, resolveLifecycleState } from '../common/status';
import { csvItemLifecycle, csvLifecycleConflict } from '../spend/item-write.util';
import { DepartmentUpsertDto } from './dto/department.dto';
import { duplicateNameException } from '../common/duplicate-name';
import type { CsvCallerAccess } from '../common/csv/csv-field.types';
import { hasLevel } from '../common/relations/relations-access';
import { FiledNames, ImportTargets, matchedNameWarning, recordsById, sameSpelling, sharedTargetError } from '../common/import-targets';
import { namedSql } from '../common/name-matching';
import { assertMemberMoveAllowed, memberMoveRefusal, memberMoveUsages } from '../common/record-membership-moves';
import {
  cellOf,
  cellText,
  clearedValueCount,
  clearRefusals,
  clearsEndOfValidity,
  endOfValidityToCheck,
  lifecycleConflictError,
  withClearedEndOfValidity,
  CsvDataRow,
  CsvDateOrder,
  CsvImportMode,
  CsvLanguage,
  DecimalMark,
  endOfValidityOf,
  keepStoredEndOfValidity,
  ImportReportError,
  keepsStoredValue,
  MasterDataImportResult,
  referenceMoveWarning,
  referenceRenameWarning,
  readMasterDataFile,
  rowError,
  rowProblemErrors,
  storedRecordValues,
  listedUpdates,
  numberedReference,
  rowChanges,
  type ImportUpdate,
} from '../common/csv-sheet';
import { uploadedBytes } from '../common/upload';
import { endOfValidityDay, ListExportCell, ListExportFile, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import { assertNameGiven } from '../common/required-name';

type DepartmentLookupItem = { id: string; name: string; company_id: string };

/**
 * The quick search's condition for a typed reference, added to the text search: every department
 * whose reference starts with it (`DEPT-1` finds DEPT-1, DEPT-10 to DEPT-19 and DEPT-100), or, when
 * the text is no start (`DEPT 12`, `DEPT12`), the one department it names. Digits alone, `DEPT`
 * without its dash, and `DEPT-013` (a leading zero) stay a text search.
 */
function referenceQuickSearch(q: string | null | undefined, nextParam: () => string): CompiledCondition | null {
  const typed = parseReferenceSearch(q, 'DEPT');
  if (typed === null) return null;
  const param = nextParam();
  return typed.digits !== null
    ? { sql: `d.item_number::text LIKE :${param} || '%'`, params: { [param]: typed.digits } }
    : { sql: `d.item_number = :${param}`, params: { [param]: typed.number } };
}

@Injectable()
export class DepartmentsService {
  constructor(
    @InjectRepository(Department) private readonly repo: Repository<Department>,
    @InjectRepository(Company) private readonly companies: Repository<Company>,
    private readonly audit: AuditService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(Department) : this.repo;
  }
  private getCompanyRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(Company) : this.companies;
  }

  async list(query: any, opts?: { manager?: EntityManager; exportAll?: boolean }) {
    // A partial year is a 400 before any date is built. `Number("2")` is finite,
    // and the end of that year is an invalid date.
    const year = parseCompanyYear(query?.year);
    const repo = this.getRepo(opts?.manager);
    const { page, limit, skip, sort, status, q, filters } = opts?.exportAll
      ? parseExportPagination(query)
      : parsePagination(query);
    const { status: statusFromAg, matchNone, sanitizedFilters } = extractStatusFilterFromAgModel(filters);
    const filtersToApply = sanitizedFilters ?? filters;
    const effectiveStatus = status ?? statusFromAg;
    const includeDisabled =
      String(query.includeDisabled ?? '').toLowerCase() === '1' ||
      String(query.includeDisabled ?? '').toLowerCase() === 'true';

    type DepartmentFilterTarget = FilterTargetConfig & { requiresMetrics?: boolean };
    const filterTargets: Record<string, DepartmentFilterTarget> = {
      id: { expression: 'd.id', dataType: 'string' },
      company_id: { expression: 'd.company_id', dataType: 'string' },
      name: { expression: 'd.name', dataType: 'string' },
      description: { expression: 'd.description', dataType: 'string' },
      status: { expression: 'd.status', textExpression: 'CAST(d.status AS TEXT)', dataType: 'string' },
      company_name: { expression: 'c.name', dataType: 'string' },
      created_at: { expression: 'd.created_at', dataType: 'date' },
      updated_at: {
        expression: 'd.updated_at',
        textExpression: 'CAST(d.updated_at AS TEXT)',
        dataType: 'string',
      },
      headcount_year: {
        expression: 'm.headcount',
        numericExpression: 'COALESCE(m.headcount, 0)',
        textExpression: 'CAST(COALESCE(m.headcount, 0) AS TEXT)',
        dataType: 'number',
        requiresMetrics: true,
      },
      metrics_frozen: {
        expression: 'm.is_frozen',
        dataType: 'boolean',
        requiresMetrics: true,
      },
    };

    const nextParam = createParamNameGenerator('f');
    const compiledFilters: CompiledCondition[] = [];
    if (filtersToApply && typeof filtersToApply === 'object') {
      for (const [field, model] of Object.entries(filtersToApply)) {
        if (field === 'item_number') {
          // The reference column shows `DEPT-12`.
          const reference = compileReferenceFilter(model, 'd.item_number', 'DEPT', nextParam);
          if (reference) compiledFilters.push(reference);
          continue;
        }
        const target = filterTargets[field];
        if (!target) continue;
        if (target.requiresMetrics && !year) continue;
        const condition = compileAgFilterCondition(model, target, nextParam);
        if (condition) compiledFilters.push(condition);
      }
    }

    const quickSearchConditions = q
      ? buildQuickSearchConditions(
          q,
          [
            'd.name',
            'd.description',
            'c.name',
            'CAST(d.status AS TEXT)',
            ...(year ? ['CAST(COALESCE(m.headcount, 0) AS TEXT)'] : []),
          ],
          nextParam,
        )
      : [];
    // `DEPT-12`, and every reference that starts with `DEPT-1`, find their departments.
    const byReference = referenceQuickSearch(q, nextParam);
    if (byReference) quickSearchConditions.push(byReference);

    const applyQuickSearch = (builder: ReturnType<typeof repo.createQueryBuilder>) => {
      if (quickSearchConditions.length === 0) return;
      builder.andWhere(
        new Brackets((sub) => {
          quickSearchConditions.forEach((cond, idx) => {
            if (idx === 0) sub.where(cond.sql, cond.params);
            else sub.orWhere(cond.sql, cond.params);
          });
        }),
      );
    };

    const applyCompiledFilters = (builder: ReturnType<typeof repo.createQueryBuilder>) => {
      compiledFilters.forEach((cond) => builder.andWhere(cond.sql, cond.params));
    };

    const qbBase = repo.createQueryBuilder('d');
    const period = year ? companyYearPeriod(year) : undefined;
    if (effectiveStatus) {
      applyStatusFilter(qbBase, { alias: 'd', explicitStatus: effectiveStatus, period, includeDisabled, matchNone });
    } else {
      applyStatusFilter(qbBase, { alias: 'd', period, includeDisabled, matchNone });
    }
    qbBase.leftJoin(Company, 'c', 'c.id = d.company_id');
    if (year) {
      qbBase.leftJoin(
        (sub) => sub.from('department_metrics', 'm').where('m.fiscal_year = :year', { year }),
        'm',
        'm.department_id = d.id',
      );
    }
    applyQuickSearch(qbBase);
    applyCompiledFilters(qbBase);
    const total = await qbBase.getCount();

    const qb = repo.createQueryBuilder('d');
    if (effectiveStatus) {
      applyStatusFilter(qb, { alias: 'd', explicitStatus: effectiveStatus, period, includeDisabled, matchNone });
    } else {
      applyStatusFilter(qb, { alias: 'd', period, includeDisabled, matchNone });
    }
    qb.leftJoin(Company, 'c', 'c.id = d.company_id');
    qb.addSelect('c.name', 'company_name');
    if (year) {
      qb.leftJoin(
        (sub) => sub.from('department_metrics', 'm').where('m.fiscal_year = :year', { year }),
        'm',
        'm.department_id = d.id',
      );
      qb.addSelect('m.headcount', 'metrics_headcount');
      qb.addSelect('m.is_frozen', 'metrics_is_frozen');
    }
    applyQuickSearch(qb);
    applyCompiledFilters(qb);

    await this.orderList(qb, sort, !!year, { company_name: 'c.name', headcount_year: '(m.headcount)', metrics_frozen: '(m.is_frozen)' });
    qb.skip(skip).take(limit);

    if (year) {
      const { raw, entities } = await qb.getRawAndEntities();
      const items = entities.map((ent, idx) => {
        const r = (raw[idx] || {}) as any;
        return {
          ...ent,
          company_name: r.company_name || null,
          headcount_year: (r.metrics_headcount != null ? Number(r.metrics_headcount) : 0),
          metrics_frozen: r.metrics_is_frozen ?? false,
        } as any;
      });
      return { items, total, page, limit };
    } else {
      const { raw, entities } = await qb.getRawAndEntities();
      const items = entities.map((ent, idx) => {
        const r = (raw[idx] || {}) as any;
        return {
          ...ent,
          company_name: r.company_name || null,
        } as any;
      });
      return { items: items as any, total, page, limit };
    }
  }

  async get(id: string, opts?: { manager?: EntityManager }) {
    const repo = this.getRepo(opts?.manager);
    const found = await repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Department not found');
    return found;
  }

  async lookupById(id: string, opts?: { manager?: EntityManager }): Promise<DepartmentLookupItem> {
    const repo = this.getRepo(opts?.manager);
    const found = await repo
      .createQueryBuilder('d')
      .select(['d.id', 'd.name', 'd.company_id'])
      .where('d.id = :id', { id })
      .getOne();
    if (!found) throw new NotFoundException('Department not found');
    return { id: found.id, name: found.name, company_id: found.company_id };
  }

  /**
   * Department names are unique in their company whatever their case and their runs of inner spaces
   * ("FINANCE" when "Finance" exists): refused with the same answer as the database's unique key (409
   * `duplicate`). An import checked the names of its file already (`namesChecked`).
   */
  private async assertNameFree(manager: EntityManager, companyId: string, name: string, exceptId?: string) {
    const rows: Array<{ id: string }> = await manager.query(
      `SELECT id FROM departments
        WHERE tenant_id = app_current_tenant() AND company_id = $1 AND ${namedSql('name', '$2')} AND ($3::uuid IS NULL OR id <> $3)
        LIMIT 1`,
      [companyId, [name], exceptId ?? null],
    );
    if (rows.length > 0) throw duplicateNameException('Another department of this company already has this name.');
  }

  async create(body: DepartmentUpsertDto, userId?: string, opts?: { manager?: EntityManager; audit?: AuditSourceOptions; namesChecked?: boolean }) {
    const repo = this.getRepo(opts?.manager);
    const compRepo = this.getCompanyRepo(opts?.manager);
    if (!body.company_id) throw new BadRequestException('company_id is required');
    assertNameGiven(body.name, 'create');
    const comp = await compRepo.findOne({ where: { id: body.company_id as string } });
    if (!comp) throw new BadRequestException('company_id is invalid');
    if (!opts?.namesChecked) await this.assertNameFree(repo.manager, body.company_id as string, body.name as string);
    const { status: statusInput, disabled_at, ...rest } = body ?? {};
    const lifecycle = resolveLifecycleState({ nextStatus: statusInput, nextDisabledAt: disabled_at });
    const entity = repo.create({
      ...rest,
      // These columns are NOT NULL on the entity while the DTO allows null
      company_id: rest.company_id ?? undefined,
      name: rest.name ?? undefined,
      status: lifecycle.status,
      disabled_at: lifecycle.disabled_at,
    });
    const saved = await repo.save(entity);
    await this.audit.log(
      {
        table: 'departments',
        recordId: saved.id,
        action: 'create',
        before: null,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: opts?.manager ?? repo.manager },
    );
    return saved;
  }

  async update(id: string, body: DepartmentUpsertDto, userId?: string, opts?: { manager?: EntityManager; audit?: AuditSourceOptions; namesChecked?: boolean }) {
    const repo = this.getRepo(opts?.manager);
    const compRepo = this.getCompanyRepo(opts?.manager);
    const existing = await this.get(id, { manager: opts?.manager });
    assertNameGiven(body?.name, 'update');
    if (body.company_id && String(body.company_id).toLowerCase() !== existing.company_id.toLowerCase()) {
      const comp = await compRepo.findOne({ where: { id: body.company_id as string } });
      if (!comp) throw new BadRequestException('company_id is invalid');
      // A department that records carry stays in its company (`record-membership-moves.ts`).
      await assertMemberMoveAllowed(repo.manager, 'department', id, comp.id, { lock: true });
    }
    const before = { ...existing };
    const { status: statusInput, disabled_at, ...rest } = body ?? {};
    const nextCompany = (rest.company_id ?? existing.company_id) as string;
    const nextName = (rest.name ?? existing.name) as string;
    if (!opts?.namesChecked && (nextCompany !== before.company_id || !sameSpelling(nextName, before.name))) {
      await this.assertNameFree(repo.manager, nextCompany, nextName, id);
    }
    Object.assign(existing, rest);
    const lifecycle = resolveLifecycleState({
      currentDisabledAt: before.disabled_at,
      nextStatus: statusInput,
      nextDisabledAt: disabled_at,
    });
    existing.status = lifecycle.status;
    existing.disabled_at = lifecycle.disabled_at;
    const saved = await repo.save(existing);
    await this.audit.log(
      {
        table: 'departments',
        recordId: saved.id,
        action: 'update',
        before,
        after: saved,
        userId,
        source: opts?.audit?.source,
        sourceRef: opts?.audit?.sourceRef ?? null,
      },
      { manager: opts?.manager ?? repo.manager },
    );
    return saved;
  }

  /**
   * The list order: a department column, the company name, or a metric of the year (blanks
   * first ascending); text columns alphabetically; the name by default; then the id. The metrics
   * come from a joined subquery: in parentheses, they sort through a selected alias.
   */
  private async orderList(qb: SelectQueryBuilder<Department>, sort: Sort, withYear: boolean, derived: Record<'company_name' | 'headcount_year' | 'metrics_frozen', string>) {
    const field = String(sort.field);
    const direction = String(sort.direction).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    if (DEPARTMENT_SORT_COLUMNS.has(field)) {
      await orderListQuery(qb, `d.${field}`, direction, { text: DEPARTMENT_TEXT_SORTS.has(field), idExpr: 'd.id' });
    } else if (field === 'company_name') {
      await orderListQuery(qb, derived.company_name, direction, { text: true, idExpr: 'd.id' });
    } else if (withYear && (field === 'headcount_year' || field === 'metrics_frozen')) {
      await orderListQuery(qb, derived[field], direction, { text: false, idExpr: 'd.id', nulls: direction === 'DESC' ? 'NULLS LAST' : 'NULLS FIRST' });
    } else {
      await orderListQuery(qb, 'd.name', 'ASC', { text: true, idExpr: 'd.id' });
    }
  }

  /** The ids and references of the whole list (up to 10 000), in the grid's order: the record's previous / next band. */
  async listIds(query: any, opts?: { manager?: EntityManager }): Promise<{ ids: string[]; refs: string[]; total: number }> {
    const year = parseCompanyYear(query?.year);
    const repo = this.getRepo(opts?.manager);
    const parsed = parsePagination({ ...query, page: 1, limit: query?.limit ?? 10000 });
    const { sort, status, q, filters } = parsed;
    const { status: statusFromAg, matchNone, sanitizedFilters } = extractStatusFilterFromAgModel(filters);
    const filtersToApply = sanitizedFilters ?? filters;
    const effectiveStatus = status ?? statusFromAg;
    const includeDisabled =
      String(query.includeDisabled ?? '').toLowerCase() === '1' ||
      String(query.includeDisabled ?? '').toLowerCase() === 'true';

    type DepartmentFilterTarget = FilterTargetConfig & { requiresMetrics?: boolean };
    const filterTargets: Record<string, DepartmentFilterTarget> = {
      id: { expression: 'd.id', dataType: 'string' },
      company_id: { expression: 'd.company_id', dataType: 'string' },
      name: { expression: 'd.name', dataType: 'string' },
      description: { expression: 'd.description', dataType: 'string' },
      status: { expression: 'd.status', textExpression: 'CAST(d.status AS TEXT)', dataType: 'string' },
      company_name: { expression: 'c.name', dataType: 'string' },
      created_at: { expression: 'd.created_at', dataType: 'date' },
      updated_at: {
        expression: 'd.updated_at',
        textExpression: 'CAST(d.updated_at AS TEXT)',
        dataType: 'string',
      },
      headcount_year: {
        expression: 'm.headcount',
        numericExpression: 'COALESCE(m.headcount, 0)',
        textExpression: 'CAST(COALESCE(m.headcount, 0) AS TEXT)',
        dataType: 'number',
        requiresMetrics: true,
      },
      metrics_frozen: {
        expression: 'm.is_frozen',
        dataType: 'boolean',
        requiresMetrics: true,
      },
    };

    const nextParam = createParamNameGenerator('f');
    const compiledFilters: CompiledCondition[] = [];
    if (filtersToApply && typeof filtersToApply === 'object') {
      for (const [field, model] of Object.entries(filtersToApply)) {
        if (field === 'item_number') {
          // The reference column shows `DEPT-12`.
          const reference = compileReferenceFilter(model, 'd.item_number', 'DEPT', nextParam);
          if (reference) compiledFilters.push(reference);
          continue;
        }
        const target = filterTargets[field];
        if (!target) continue;
        if (target.requiresMetrics && !year) continue;
        const condition = compileAgFilterCondition(model, target, nextParam);
        if (condition) compiledFilters.push(condition);
      }
    }

    const quickSearchConditions = q
      ? buildQuickSearchConditions(
          q,
          [
            'd.name',
            'd.description',
            'c.name',
            'CAST(d.status AS TEXT)',
            ...(year ? ['CAST(COALESCE(m.headcount, 0) AS TEXT)'] : []),
          ],
          nextParam,
        )
      : [];
    // `DEPT-12`, and every reference that starts with `DEPT-1`, find their departments.
    const byReference = referenceQuickSearch(q, nextParam);
    if (byReference) quickSearchConditions.push(byReference);

    const qb = repo.createQueryBuilder('d').select('d.id', 'id').addSelect('d.item_number', 'item_number');
    qb.leftJoin(Company, 'c', 'c.id = d.company_id');
    const period = year ? companyYearPeriod(year) : undefined;
    if (effectiveStatus) {
      applyStatusFilter(qb, { alias: 'd', explicitStatus: effectiveStatus, period, includeDisabled, matchNone });
    } else {
      applyStatusFilter(qb, { alias: 'd', period, includeDisabled, matchNone });
    }
    if (year) {
      qb.leftJoin(
        (sub) => sub.from('department_metrics', 'm').where('m.fiscal_year = :year', { year }),
        'm',
        'm.department_id = d.id',
      );
      qb.addSelect('COALESCE(m.headcount, 0)', 'headcount_sort');
      qb.addSelect('COALESCE(m.is_frozen, false)', 'is_frozen_sort');
    }

    if (quickSearchConditions.length > 0) {
      qb.andWhere(new Brackets((sub) => {
        quickSearchConditions.forEach((cond, idx) => {
          if (idx === 0) sub.where(cond.sql, cond.params);
          else sub.orWhere(cond.sql, cond.params);
        });
      }));
    }
    compiledFilters.forEach((cond) => qb.andWhere(cond.sql, cond.params));

    await this.orderList(qb, sort, !!year, { company_name: 'c.name', headcount_year: '(m.headcount)', metrics_frozen: '(m.is_frozen)' });

    const total = await qb.clone().getCount();
    const limit = Math.min(Number(query?.limit) || 10000, 10000);
    const rows = await qb.take(limit).getRawMany();
    const ids = rows.map((r: any) => String(r.id ?? r.d_id ?? r["d_id"])) as string[];
    const refs = rows.map((r: any, idx) => (r.item_number != null ? `DEPT-${r.item_number}` : ids[idx]));
    return { ids, refs, total };
  }

  async listFilterValues(query: any, opts?: { manager?: EntityManager }): Promise<Record<string, Array<string | null>>> {
    const rawFields = String(query?.fields || query?.field || '')
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean);
    const allowed = new Set(['company_name']);
    const fields = rawFields.filter((field) => allowed.has(field));
    if (fields.length === 0) return {};

    const baseFilters = parseFilters(query?.filters);
    const results: Record<string, Array<string | null>> = {};

    for (const field of fields) {
      const filtersForField = { ...baseFilters };
      delete filtersForField[field];
      const result = await this.list(
        { ...query, page: 1, limit: 10000, filters: filtersForField, sort: 'name:ASC' },
        { ...opts, exportAll: true },
      );
      const values = new Set<string | null>();
      for (const item of result.items || []) {
        const rawValue = (item as any)?.[field];
        values.add(rawValue == null || rawValue === '' ? null : String(rawValue));
      }
      results[field] = Array.from(values).sort((a, b) => {
        if (a == null) return 1;
        if (b == null) return -1;
        return a.localeCompare(b);
      });
    }

    return results;
  }

  /** `reference` (`DEPT-12`) leads: filled, it names the department a row updates; an older file without it still imports. */
  private csvHeaders(): string[] {
    return ['reference', 'company_name', 'name', 'description', 'status', 'disabled_at'];
  }

  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'template' | 'data' = 'data',
    opts?: { manager?: EntityManager; language?: CsvLanguage; listQuery?: Record<string, unknown>; format?: F },
  ): Promise<ListExportFile<F>> {
    const language = opts?.language ?? 'en';
    const headers = this.csvHeaders();
    const rows: ListExportCell[][] = [];
    if (scope === 'data' && opts?.listQuery) {
      // What the list shows: its search, filters, scope and sort.
      const { items } = await this.list(opts.listQuery, { manager: opts.manager, exportAll: true });
      for (const d of items as Array<Department & { company_name?: string | null }>) {
        rows.push([
          d.item_number != null ? `DEPT-${d.item_number}` : '',
          d.company_name ?? '',
          d.name ?? '',
          d.description ?? '',
          String(deriveStatusFromDisabledAt(d.disabled_at ?? null)),
          endOfValidityDay(d.disabled_at ?? null),
        ]);
      }
    } else if (scope === 'data') {
      const repo = this.getRepo(opts?.manager);
      const items = await repo.createQueryBuilder('d')
        .leftJoin(Company, 'c', 'c.id = d.company_id')
        .select(['d.id', 'd.item_number', 'd.name', 'd.description', 'd.status', 'd.disabled_at', 'c.name AS company_name'])
        .orderBy('d.created_at', 'DESC')
        .getRawMany();
      for (const r of items) {
        rows.push([
          r.d_item_number != null ? `DEPT-${r.d_item_number}` : '',
          r.company_name ?? '',
          r.d_name ?? r.name ?? '',
          r.d_description ?? r.description ?? '',
          // Read from the end of validity: a stored status left stale by a passed date never contradicts its own row.
          String(deriveStatusFromDisabledAt(r.d_disabled_at ?? null)),
          endOfValidityDay(r.d_disabled_at ?? null),
        ]);
      }
    }
    const filename = scope === 'template' ? 'departments_template.csv' : 'departments.csv';
    const sheetNames = { en: 'Departments', fr: 'Départements', de: 'Abteilungen', es: 'Departamentos' };
    return writeListExport({ format: opts?.format ?? ('csv' as F), language, filename, sheetNames, headers, rows });
  }

  async importCsv(
    {
      file,
      dryRun,
      userId,
      language,
      dateOrder,
      decimalMark,
      access,
      mode = 'replace',
    }: {
      file: Express.Multer.File;
      dryRun: boolean;
      userId?: string | null;
      language?: CsvLanguage;
      dateOrder?: CsvDateOrder;
      decimalMark?: DecimalMark;
      /** The person's rights: several companies of a name are named to a reader of the companies. */
      access?: CsvCallerAccess;
      /** What a row does to a department it updates (`CsvImportMode`); without it, `replace`. */
      mode?: CsvImportMode;
    },
    opts?: { manager?: EntityManager; audit?: AuditSourceOptions },
  ): Promise<MasterDataImportResult> {
    if (!file) throw new BadRequestException('No file uploaded');
    const readLanguage = language ?? 'en';
    const expectedHeaders = this.csvHeaders();
    const buf = uploadedBytes(file);
    const read = await readMasterDataFile({
      file: buf as Buffer,
      fields: expectedHeaders,
      // A row finds its department by its reference, else its company and name: any other column may be absent.
      keys: [['reference'], ['company_name', 'name']],
      dateFields: ['disabled_at'],
      language: readLanguage,
      dateOrder,
      decimalMark,
    });
    const errors: ImportReportError[] = [];
    if (read.headerError) {
      return {
        ok: false, dryRun, total: 0, inserted: 0, updated: 0,
        errors: [read.headerError],
        ignoredColumns: read.ignoredColumns, notices: read.notices,
      };
    }
    // Lookup companies by name once
    const repo = this.getRepo(opts?.manager);
    const companyRepo = this.getCompanyRepo(opts?.manager);
    // Companies are read once and found by their name: written exactly so, else the only one of that name, case and spaces aside.
    type StoredCompany = { id: string; name: string; item_number: number };
    const companies = new ImportTargets<StoredCompany>(
      await repo.manager.query(`SELECT id, name, item_number FROM companies WHERE tenant_id = app_current_tenant()`), (company) => company.name,
    );
    // The name of a company by id, for the warning of a department that moves.
    const companyNames = new Map<string, string>();
    const companyNameOf = async (id: string): Promise<string> => {
      if (!companyNames.has(id)) companyNames.set(id, (await companyRepo.findOne({ where: { id } }))?.name ?? '');
      return companyNames.get(id)!;
    };
    // Validate and normalize rows
    // `clearsEnd`: `-` in `disabled_at` clears a stored end of validity (`clearsEndOfValidity`).
    const normalized: Array<DepartmentUpsertDto & { company_id: string; name: string; lifecycle: { status: StatusState | null; disabled_at: string | null; clearsEnd: boolean } }> = [];
    const lineOf = new Map<object, number>();
    // The number of the department a row names in the reference column (`DEPT-12` or `12`).
    const referenceOf = new Map<object, number>();
    const rowOf = new Map<object, CsvDataRow>();
    const firstLineByReference = new Map<number, number>();
    for (const row of read.rows) {
      const line = row.line;
      const problems = rowProblemErrors(row, ['disabled_at']);
      if (problems.length > 0) {
        errors.push(...problems);
        continue;
      }
      // `-` cannot clear the keys or the status (D21 of 26.11.9): only the description and the end
      // of validity (the department is active again).
      const refusals = clearRefusals(row, ['reference', 'company_name', 'name', 'status'], mode);
      if (refusals.length > 0) {
        errors.push(...refusals);
        continue;
      }
      const referenceRaw = cellOf(row, 'reference');
      const reference = referenceRaw ? parseReferenceNumber(referenceRaw, 'DEPT') : null;
      if (referenceRaw && reference === null) {
        errors.push(rowError(line, 'reference', 'CSV_RECORD_REFERENCE_NOT_FOUND', `"${referenceRaw}" is no reference in this workspace.`, { value: referenceRaw }));
        continue;
      }
      if (reference !== null) {
        const firstRow = firstLineByReference.get(reference);
        if (firstRow !== undefined) {
          errors.push(rowError(line, 'reference', 'CSV_DUPLICATE_KEY', `Same reference as row ${firstRow}.`, { columns: 'reference', firstRow }));
          continue;
        }
        firstLineByReference.set(reference, line);
      }
      const company_name = cellOf(row, 'company_name');
      const name = cellOf(row, 'name');
      // Blank: enabled for a new department, the stored status on an update (`csvItemLifecycle`).
      const statusRaw = cellOf(row, 'status').toLowerCase();
      const statusValue: StatusState | null = statusRaw
        ? (STATUS_STATES.find((s) => s === statusRaw) ?? null)
        : null;
      const disabledAtRaw = cellOf(row, 'disabled_at');
      const clearsEnd = clearsEndOfValidity(row, mode);
      let disabled_at_iso: string | null = null;
      // A row with a reference may leave its company and name to the stored ones (`enrich`): decided once matched.
      const writes = (column: string) => reference === null || !keepsStoredValue(row, read.present, column, mode);
      if (!company_name && writes('company_name')) errors.push(rowError(line, 'company_name', 'CSV_VALUE_REQUIRED', 'company_name is required'));
      if (!name && writes('name')) errors.push(rowError(line, 'name', 'CSV_VALUE_REQUIRED', 'name is required'));
      if (statusRaw && !statusValue) {
        errors.push(rowError(line, 'status', 'CSV_ENUM_INVALID', `Invalid status '${statusRaw}'. Use 'enabled' or 'disabled'.`, { value: statusRaw, allowed: 'enabled, disabled' }));
        continue;
      }
      if (disabledAtRaw && !clearsEnd) {
        const end = endOfValidityOf(row, 'disabled_at');
        if (end.error) {
          errors.push(rowError(line, 'disabled_at', 'CSV_DATE_INVALID', end.error, { value: disabledAtRaw }));
          continue;
        }
        disabled_at_iso = end.value ? end.value.toISOString() : null;
      }
      const lifecycleConflict = lifecycleConflictError(line, statusValue, csvLifecycleConflict(statusValue, endOfValidityToCheck(disabled_at_iso, clearsEnd)), clearsEnd);
      if (lifecycleConflict) {
        errors.push(lifecycleConflict);
        continue;
      }
      // '': the company of the department the reference names.
      let companyId = '';
      if (company_name) {
        const comp = companies.find(company_name);
        if (comp.kind === 'many') {
          const names = comp.rows.map((row) => `COMP-${row.item_number}`).join(', ');
          errors.push(access && hasLevel(access, 'companies', 'reader')
            ? rowError(line, 'company_name', 'CSV_NAME_AMBIGUOUS_AMONG', `Company '${company_name}' may designate several records: ${names}`, { value: company_name, names })
            : rowError(line, 'company_name', 'CSV_NAME_AMBIGUOUS', `Company '${company_name}' may designate several records.`, { value: company_name }));
          continue;
        }
        if (comp.kind === 'none') {
          errors.push(rowError(line, 'company_name', 'CSV_REFERENCE_NOT_FOUND', `Unknown company '${company_name}'`, { value: company_name }));
          continue;
        }
        companyId = comp.row.id;
      } else if (reference === null) continue;
      const item = {
        company_id: companyId,
        name,
        description: cellText(row, 'description', mode) || null,
        lifecycle: { status: statusValue, disabled_at: disabled_at_iso, clearsEnd },
      };
      normalized.push(item);
      lineOf.set(item, line);
      rowOf.set(item, row);
      if (reference !== null) referenceOf.set(item, reference);
    }
    if (errors.length > 0) {
      return { ok: false, dryRun, total: read.rows.length, inserted: 0, updated: 0, errors, ignoredColumns: read.ignoredColumns, notices: read.notices };
    }
    // One row per department: a second row naming the same department, by its reference or by its
    // company and name, is refused on its line below.
    const unique = normalized;
    // A filled reference names the department the row updates, whatever company the row writes:
    // its company and name are values of the row (a move, a rename), refused when another
    // department of that company has the name. An unknown reference refuses the row.
    const references = Array.from(referenceOf.values());
    const byReference = new Map<number, Department>();
    if (references.length > 0) {
      const found = await repo.createQueryBuilder('d')
        .where('d.tenant_id = app_current_tenant() AND d.item_number IN (:...references)', { references })
        .getMany();
      found.forEach((department) => byReference.set(department.item_number, department));
    }
    // Count inserts, updates and the departments whose every value is already stored (not written).
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    const updates: ImportUpdate[] = [];
    // The stored descriptions the rows clear with `-` (a `-` on an empty one is not counted).
    let cleared = 0;
    const toWrite: Array<{ item: Partial<(typeof unique)[number]> & Pick<(typeof unique)[number], 'lifecycle'>; existing: Department | null }> = [];
    // Otherwise a row matches the company's department of its name: written exactly so, else the only one
    // of that name, case and spaces aside ("FINANCE" updates "Finance"). The stored spelling stays, and
    // the report says which department the row matched; a name several may be refuses the row.
    const targets = new ImportTargets<{ id: string; name: string; company_id: string; item_number: number }>(
      await repo.manager.query(`SELECT id, name, company_id, item_number FROM departments WHERE tenant_id = app_current_tenant()`),
      (department) => department.name,
      (department) => department.company_id,
    );
    const departmentById = await recordsById(repo, unique.flatMap((item) => (
      referenceOf.has(item) ? [] : targets.named(item.name, item.company_id).map(({ id }) => id))));
    const warnings: ImportReportError[] = [];
    const firstLineOfDepartment = new Map<string, number>();
    const filedNames = new FiledNames();
    // The departments the rows move to another company: refused below while records carry them.
    const moves: Array<{ id: string; parentId: string; line: number; name: string }> = [];
    for (const fileItem of unique) {
      const line = lineOf.get(fileItem) ?? 0;
      const reference = referenceOf.get(fileItem);
      const row = rowOf.get(fileItem)!;
      const byRef = reference !== undefined ? byReference.get(reference) ?? null : null;
      if (reference !== undefined && !byRef) {
        errors.push(rowError(line, 'reference', 'CSV_RECORD_REFERENCE_NOT_FOUND', `"DEPT-${reference}" is no reference in this workspace.`, { value: `DEPT-${reference}` }));
        continue;
      }
      // A blank company or name of a row with a reference keeps the stored one only when the row completes.
      const blanks = ([['company_name', fileItem.company_id], ['name', fileItem.name]] as const)
        .filter(([column, value]) => !value && !keepsStoredValue(row, read.present, column, mode));
      if (blanks.length > 0) {
        for (const [column] of blanks) errors.push(rowError(line, column, 'CSV_VALUE_REQUIRED', `${column} is required`));
        continue;
      }
      const companyId = fileItem.company_id || byRef!.company_id;
      const fileName = fileItem.name || byRef!.name;
      let existing: Department | null = null;
      // Whether the row leaves the department's own name: its duplicates in the file are then its own rows only.
      let keepsName = false;
      if (byRef) {
        existing = byRef;
        keepsName = existing.company_id === companyId && sameSpelling(fileName, existing.name);
        const holder = targets.takenBy(fileName, existing, companyId);
        if (holder) {
          errors.push(rowError(line, 'name', 'CSV_VALUE_TAKEN', `"${fileName}" already belongs to DEPT-${holder.item_number}.`, { value: fileName, reference: `DEPT-${holder.item_number}` }));
          continue;
        }
        const ref = `DEPT-${existing.item_number}`;
        const renamed = referenceRenameWarning(line, { family: 'department', reference: ref, stored: existing.name, next: fileName });
        if (renamed) warnings.push(renamed);
        if (existing.company_id !== companyId) {
          const moved = referenceMoveWarning(line, {
            parent: 'company',
            reference: ref,
            name: existing.name,
            storedParentId: existing.company_id,
            nextParentId: companyId,
            from: await companyNameOf(existing.company_id),
            to: await companyNameOf(companyId),
          });
          if (moved) warnings.push(moved);
        }
      } else {
        const target = targets.find(fileName, companyId);
        if (target.kind === 'many') {
          errors.push(sharedTargetError(line, 'name', fileName, target.rows.map((row) => numberedReference('DEPT', row.item_number)), 'reference'));
          continue;
        }
        existing = target.kind === 'one' ? departmentById.get(target.row.id) ?? null : null;
        keepsName = target.kind === 'one' && target.exact;
        const warning = existing ? matchedNameWarning(line, 'name', fileName, existing.name) : null;
        if (warning) warnings.push(warning);
      }
      if (existing) {
        const firstRow = firstLineOfDepartment.get(existing.id);
        if (firstRow !== undefined) {
          errors.push(rowError(line, reference !== undefined ? 'reference' : 'name', 'CSV_SAME_RECORD', `This row updates DEPT-${existing.item_number}, as row ${firstRow} does.`, { firstRow, reference: `DEPT-${existing.item_number}` }));
          continue;
        }
        firstLineOfDepartment.set(existing.id, line);
      }
      // Each company and name the file writes, case and runs of spaces aside, takes one row: a new department, a
      // rename or a move by reference onto the company and name of another row are refused.
      const firstNameRow = filedNames.repeats(fileName, line, keepsName ? existing!.id : null, companyId);
      if (firstNameRow !== undefined) {
        errors.push(rowError(line, 'name', 'CSV_DUPLICATE_KEY', `Same company and name as row ${firstNameRow}.`, { columns: 'company_name, name', firstRow: firstNameRow }));
        continue;
      }
      // A stored department takes only the values the row writes: an absent column, or a blank cell
      // when completing, keeps the stored value. The stored end of validity's day keeps its time
      // of day: the export writes the day only.
      const item = existing
        ? {
          ...storedRecordValues(
            { company_id: fileItem.company_id, name: reference !== undefined ? fileItem.name : existing.name, description: fileItem.description },
            row,
            read.present,
            mode,
            { company_id: 'company_name' },
          ),
          lifecycle: { ...fileItem.lifecycle, disabled_at: keepStoredEndOfValidity(existing.disabled_at, fileItem.lifecycle.disabled_at) },
        }
        : fileItem;
      const { lifecycle, ...values } = item;
      cleared += clearedValueCount(existing, row, mode, ['description', 'disabled_at']);
      if (!existing) inserted += 1;
      else if (
        sameStoredValues(existing as any, values)
        && sameStoredLifecycle(existing, withClearedEndOfValidity(csvItemLifecycle(lifecycle.status, lifecycle.disabled_at, true), lifecycle.clearsEnd))
      ) {
        unchanged += 1;
        continue;
      } else {
        updated += 1;
        updates.push({ row: row.line, ref: numberedReference('DEPT', existing.item_number), name: existing.name,
          changes: rowChanges(row, existing, { ...values, ...lifecycle }, readLanguage, { columnOf: { company_id: 'company_name' }, untold: ['company_id', 'status'] }) });
      }
      if (existing && existing.company_id.toLowerCase() !== companyId.toLowerCase()) {
        moves.push({ id: existing.id, parentId: companyId, line, name: existing.name });
      }
      toWrite.push({ item, existing });
    }
    // A department that records carry stays in its company (`record-membership-moves.ts`): its row is
    // refused, with the records counted, at the check as at the load.
    const moveUsages = await memberMoveUsages(repo.manager, 'department', moves);
    for (const move of moves) {
      const usages = moveUsages.get(move.id.toLowerCase());
      if (!usages) continue;
      const refusal = memberMoveRefusal('department', move.name, usages);
      errors.push({ ...rowError(move.line, 'company_name', refusal.code, refusal.message, refusal.params), usages });
    }
    if (errors.length > 0) {
      return { ok: false, dryRun, total: read.rows.length, inserted: 0, updated: 0, errors, ignoredColumns: read.ignoredColumns, notices: read.notices };
    }
    if (dryRun) {
      return { ok: true, dryRun: true, total: read.rows.length, inserted, updated, unchanged, cleared, errors: [], warnings, ...listedUpdates(updates), ignoredColumns: read.ignoredColumns, notices: read.notices };
    }
    // Commit
    let processed = 0;
    for (const { item, existing } of toWrite) {
      // A blank status or date keeps the stored value on an update; `update`/`create` resolve the rest.
      const { lifecycle, ...values } = item;
      const { clearsEnd, ...written } = lifecycle;
      const body: DepartmentUpsertDto = {
        ...values,
        ...withClearedEndOfValidity(csvItemLifecycle(written.status, written.disabled_at, !!existing), !!existing && clearsEnd),
      };
      if (existing) {
        const saved = await this.update(existing.id, body, userId ?? undefined, { manager: opts?.manager, audit: opts?.audit, namesChecked: true });
        if (saved) processed += 1;
      } else {
        const saved = await this.create(body, userId ?? undefined, { manager: opts?.manager, audit: opts?.audit, namesChecked: true });
        if (saved) processed += 1;
      }
    }
    return { ok: true, dryRun: false, total: read.rows.length, inserted, updated, unchanged, cleared, processed, errors: [], warnings, ...listedUpdates(updates), ignoredColumns: read.ignoredColumns, notices: read.notices };
  }
}
