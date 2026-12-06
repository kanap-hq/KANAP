import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Raw, Repository } from 'typeorm';
import { SpendAllocation } from './spend-allocation.entity';
import { SpendVersion } from './spend-version.entity';
import { AllocationRule } from './allocation-rule.entity';
import {
  DefaultResolution,
  STANDARD_DEFAULT,
  buildDefaultLookup,
  defaultMethodKey,
} from './allocation-rule-resolver';
import {
  AllocationDriver,
  CompanySharesResult,
  AllocationSplitError,
  TurnoverConversion,
  TurnoverFxMissingWarning,
  computeCompanySharesWithFx,
  convertTurnovers,
  memoizeTurnoverRates,
  normalizeWeights,
  turnoverFxMissingWarning,
  turnoverMissingItems,
} from './allocation-distribution';
import { FxRateService } from '../currency/fx-rate.service';
import { Company } from '../companies/company.entity';
import { CompanyMetric } from '../companies/company-metric.entity';
import { Department } from '../departments/department.entity';
import { DepartmentMetric } from '../departments/department-metric.entity';

export type AllocationSource = 'manual' | 'auto';

export type AllocationShare = {
  allocation_id?: string;
  company_id: string;
  department_id: string | null;
  allocation_pct: number;
  source: AllocationSource;
};

export type AllocationComputation = {
  versionId: string;
  resolvedMethod: 'headcount' | 'it_users' | 'turnover' | 'manual_company' | 'manual_department' | 'manual_pct';
  shares: AllocationShare[];
  error?: string | null;
  /**
   * Turnovers left out of the split: their currency has no rate for the year
   * (`convertTurnovers`). The other companies share 100 %.
   */
  warning?: TurnoverFxMissingWarning | null;
};

@Injectable()
export class AllocationCalculatorService {
  private readonly logger = new Logger(AllocationCalculatorService.name);
  constructor(
    @InjectRepository(SpendAllocation) private readonly allocations: Repository<SpendAllocation>,
    @InjectRepository(AllocationRule) private readonly rules: Repository<AllocationRule>,
    @InjectRepository(Company) private readonly companies: Repository<Company>,
    @InjectRepository(CompanyMetric) private readonly metrics: Repository<CompanyMetric>,
    /** Converts the turnovers into the reporting currency (also read by the save path, `allocation-save.ts`). */
    readonly fxRates?: FxRateService,
  ) {}

  /**
   * Shares of the given versions. One call works on one tenant: `opts.tenantId`
   * is the request's tenant, every version must belong to it (a version of
   * another tenant throws), and every read is scoped to it.
   */
  async computeForVersions(
    versions: SpendVersion[],
    opts: { manager?: EntityManager; tenantId: string; suppressErrors?: boolean },
  ): Promise<Map<string, AllocationComputation>> {
    const result = new Map<string, AllocationComputation>();
    if (!versions || versions.length === 0) {
      return result;
    }

    const tenantId = opts?.tenantId;
    if (!tenantId) throw new InternalServerErrorException('Allocations need a tenant.');
    if (versions.some((v) => v.tenant_id !== tenantId)) {
      throw new InternalServerErrorException('Allocations are computed for versions of one tenant only.');
    }
    const manager = opts.manager ?? this.allocations.manager;
    const suppressErrors = opts.suppressErrors ?? false;
    const versionIds = versions.map((v) => v.id);

    const rawAllocations = await manager.getRepository(SpendAllocation).find({
      where: { tenant_id: tenantId, version_id: In(versionIds) as any } as any,
    });
    const manualRowsByVersion = new Map<string, SpendAllocation[]>();
    const persistedRowsByVersion = new Map<string, SpendAllocation[]>();
    for (const row of rawAllocations) {
      const allArr = persistedRowsByVersion.get(row.version_id) ?? [];
      allArr.push(row);
      persistedRowsByVersion.set(row.version_id, allArr);
      if (row.is_system_generated) continue;
      const manualArr = manualRowsByVersion.get(row.version_id) ?? [];
      manualArr.push(row);
      manualRowsByVersion.set(row.version_id, manualArr);
    }

    const autoVersions = versions.filter((v) => !['manual_company', 'manual_department', 'manual_pct'].includes((v as any).allocation_method ?? 'default'));
    // Consider all versions to build the set of distinct years in scope.
    const years = Array.from(new Set(versions.map((v) => v.budget_year))).sort();

    let defaultLookup = new Map<string, DefaultResolution>();
    // A manual company default is identical for every version of one (tenant, fiscal year):
    // compute it once per key instead of once per version (lists and reports run hundreds).
    // The promise is cached so a rejected selection surfaces the same error on each version.
    // Keyed with the version's rate set too: the turnover driver converts at that set's rates.
    const manualDefaultShares = new Map<string, Promise<CompanySharesResult>>();
    // Same for the versions in manual company mode, keyed by year, driver, rate set and their companies.
    const manualCompanyShares = new Map<string, Promise<CompanySharesResult>>();
    // The turnovers of the enabled companies in the reporting currency, per rate set and year.
    const turnoversByRates = new Map<string, Promise<TurnoverConversion>>();
    if (years.length > 0) {
      // Global defaults (no tenant) and this tenant's overrides.
      const scope: any[] = [
        { fiscal_year: In(years) as any, tenant_id: IsNull() },
        { fiscal_year: In(years) as any, tenant_id: tenantId },
      ];
      const rules = await manager.getRepository(AllocationRule).find({ where: scope } as any);
      defaultLookup = buildDefaultLookup(rules, [tenantId]);
    }

    // Year-aware enabled filters: include companies through their disabled_at year.
    // For each year in scope, build the set of enabled companies using
    // (disabled_at IS NULL OR disabled_at >= :period_start), where period_start = YYYY-01-01.
    const enabledCompaniesByYear = new Map<number, Company[]>();
    if (years.length > 0) {
      // One read for every year in scope, from the earliest year's start; each year keeps its own.
      const yearStart = (y: number) => new Date(`${String(y).padStart(4, '0')}-01-01T00:00:00.000Z`);
      const companies = await manager.getRepository(Company).find({
        where: {
          tenant_id: tenantId,
          disabled_at: Raw((alias) => `${alias} IS NULL OR ${alias} >= :period_start`, { period_start: yearStart(Math.min(...years)) }),
        },
        // The last company of a split takes the rounding remainder, so the read carries a fixed
        // order (the reference, then the id): PostgreSQL sorts nothing on its own, and without it
        // the rest moves to another company from one computation to the next.
        order: { item_number: 'ASC', id: 'ASC' },
      } as any);
      for (const y of years) {
        const periodStart = yearStart(y).getTime();
        enabledCompaniesByYear.set(y, companies.filter((c) => c.disabled_at == null || new Date(c.disabled_at).getTime() >= periodStart));
      }
    }

    const allCompanyIds = new Set<string>();
    enabledCompaniesByYear.forEach((list) => list.forEach((c) => allCompanyIds.add(c.id)));
    const companyIds = Array.from(allCompanyIds);
    const metricsByYear = new Map<number, Map<string, CompanyMetric>>();
    if (years.length > 0 && companyIds.length > 0) {
      const metricRows = await manager.getRepository(CompanyMetric).find({
        where: {
          tenant_id: tenantId,
          fiscal_year: In(years) as any,
          company_id: In(companyIds) as any,
        } as any,
      });
      for (const row of metricRows) {
        let byCompany = metricsByYear.get(row.fiscal_year);
        if (!byCompany) {
          byCompany = new Map<string, CompanyMetric>();
          metricsByYear.set(row.fiscal_year, byCompany);
        }
        byCompany.set(row.company_id, row);
      }
    }

    // Every turnover conversion of this call (automatic splits, manual selections, the default
    // selection) reads the rates once per (rate set, year), for the currencies of the turnovers.
    const currencyByCompany = new Map<string, string | null>();
    enabledCompaniesByYear.forEach((list) => list.forEach((c) => currencyByCompany.set(c.id, c.base_currency ?? null)));
    const turnoverCurrencies: Array<string | null | undefined> = [];
    metricsByYear.forEach((byCompany) => byCompany.forEach((metric, companyId) => {
      if (metric.turnover != null) turnoverCurrencies.push(currencyByCompany.get(companyId));
    }));
    const fxRates = memoizeTurnoverRates(this.fxRates, turnoverCurrencies);

    for (const version of versions) {
      const method = ((version as any).allocation_method ?? 'default') as string;
      if (method === 'manual_pct') {
        // True manual percentages: persisted as entered, no metric-based recompute.
        const rows = manualRowsByVersion.get(version.id) ?? [];
        result.set(version.id, {
          versionId: version.id,
          resolvedMethod: 'manual_pct',
          shares: rows.map((row) => ({
            allocation_id: row.id,
            company_id: row.company_id,
            department_id: row.department_id ?? null,
            allocation_pct: Number(row.allocation_pct || 0),
            source: 'manual' as AllocationSource,
          })),
          error: null,
        });
        continue;
      }
      if (method === 'manual_company' || method === 'manual_department') {
        const rows = manualRowsByVersion.get(version.id) ?? [];
        const fallbackShares = rows.map((row) => ({
          allocation_id: row.id,
          company_id: row.company_id,
          department_id: row.department_id ?? null,
          allocation_pct: Number(row.allocation_pct || 0),
          source: 'manual' as AllocationSource,
        }));

        try {
          if (method === 'manual_company') {
            const companyIds = Array.from(new Set(rows.map((row) => row.company_id).filter((id): id is string => !!id)));
            if (companyIds.length === 0) {
              result.set(version.id, {
                versionId: version.id,
                resolvedMethod: method as any,
                shares: [],
                error: 'Select at least one company for manual allocation.',
              });
              continue;
            }

            // The shares depend on the year, the driver and the companies only: computed once per call for
            // each combination (a list page holds many versions with the same selection).
            const driver = ((version as any).allocation_driver ?? 'headcount') as AllocationDriver;
            const rateSetId = version.fx_rate_set_id ?? null;
            const sharesKey = `${version.budget_year}:${driver}:${rateSetId ?? 'live'}:${companyIds.join(',')}`;
            let pendingShares = manualCompanyShares.get(sharesKey);
            if (!pendingShares) {
              pendingShares = computeCompanySharesWithFx({
                manager, tenantId, fiscalYear: version.budget_year, companyIds, driver, fxRates, rateSetId,
              });
              manualCompanyShares.set(sharesKey, pendingShares);
            }
            const computed = await pendingShares;
            const distribution = computed.shares;

            const shares = rows.map((row) => ({
              allocation_id: row.id,
              company_id: row.company_id,
              department_id: null,
              allocation_pct: distribution.get(row.company_id) ?? 0,
              source: 'manual' as AllocationSource,
            }));

            result.set(version.id, {
              versionId: version.id,
              resolvedMethod: method as any,
              shares,
              error: null,
              warning: this.fxWarning(computed),
            });
            continue;
          }

          if (method === 'manual_department') {
            const deptIds = Array.from(new Set(rows.map((row) => row.department_id).filter((id): id is string => !!id)));
            if (deptIds.length === 0) {
              result.set(version.id, {
                versionId: version.id,
                resolvedMethod: method as any,
                shares: [],
                error: 'Select at least one department for manual allocation.',
              });
              continue;
            }

            const distribution = await this.computeManualDepartmentShares({
              manager,
              tenantId,
              fiscalYear: version.budget_year,
              departmentIds: deptIds,
            });

            const shares = rows.map((row) => {
              const entry = distribution.get(row.department_id ?? '') ?? { company_id: row.company_id, allocation_pct: 0 };
              return {
                allocation_id: row.id,
                company_id: entry.company_id,
                department_id: row.department_id ?? null,
                allocation_pct: entry.allocation_pct,
                source: 'manual' as AllocationSource,
              };
            });

            result.set(version.id, {
              versionId: version.id,
              resolvedMethod: method as any,
              shares,
              error: null,
            });
            continue;
          }
        } catch (err) {
          if (suppressErrors && fallbackShares.length > 0 && err instanceof BadRequestException) {
            this.logger.warn(`Manual allocation computation warning for version ${version.id}: ${err.message}. Using stored allocation.`);
            result.set(version.id, {
              versionId: version.id,
              resolvedMethod: method as any,
              shares: fallbackShares,
              error: err.message,
              warning: err instanceof AllocationSplitError ? err.warning : null,
            });
            continue;
          }
          throw err;
        }
      }

      const resolvedDefault = this.resolveDefault(method, version.budget_year, tenantId, defaultLookup);

      // A tenant-wide manual company selection spreads the driver over the selected
      // companies only. No stored allocation backs it, so an unusable selection surfaces
      // an error instead of silently renormalising the chargeback over other companies.
      if (resolvedDefault.kind === 'manual_company') {
        try {
          const rateSetId = version.fx_rate_set_id ?? null;
          const key = `${defaultMethodKey(tenantId, version.budget_year)}:${rateSetId ?? 'live'}`;
          let pending = manualDefaultShares.get(key);
          if (!pending) {
            pending = computeCompanySharesWithFx({
              manager,
              tenantId,
              fiscalYear: version.budget_year,
              companyIds: resolvedDefault.companyIds,
              driver: resolvedDefault.method,
              fxRates,
              rateSetId,
            });
            manualDefaultShares.set(key, pending);
          }
          const computed = await pending;
          const distribution = computed.shares;
          const shares = Array.from(distribution.entries())
            .map(([company_id, allocation_pct]) => ({
              company_id,
              department_id: null,
              allocation_pct,
              source: 'manual' as AllocationSource,
            }))
            .sort((a, b) => b.allocation_pct - a.allocation_pct || a.company_id.localeCompare(b.company_id));
          result.set(version.id, {
            versionId: version.id,
            resolvedMethod: 'manual_company',
            shares,
            error: null,
            warning: this.fxWarning(computed),
          });
        } catch (err) {
          if (suppressErrors && err instanceof BadRequestException) {
            this.logger.warn(`Manual default allocation failed for version ${version.id}: ${err.message}`);
            result.set(version.id, {
              versionId: version.id,
              resolvedMethod: 'manual_company',
              shares: [],
              error: err.message,
              warning: err instanceof AllocationSplitError ? err.warning : null,
            });
          } else {
            throw err;
          }
        }
        continue;
      }
      const persistedShares = (persistedRowsByVersion.get(version.id) ?? [])
        .map((row) => ({
          allocation_id: row.id,
          company_id: row.company_id,
          department_id: row.department_id ?? null,
          allocation_pct: Number(row.allocation_pct || 0),
          source: 'auto' as AllocationSource,
        }))
        .filter((share) => Number.isFinite(share.allocation_pct) && Math.abs(share.allocation_pct) > 0);
      const persistedFallback = () => persistedShares.length > 0 ? persistedShares : null;

      const companiesForYear = enabledCompaniesByYear.get(version.budget_year) ?? [];
      if (companiesForYear.length === 0) {
        if (!suppressErrors) {
          throw new BadRequestException('No enabled companies for allocation distribution');
        }
        this.logger.warn(`Allocation computation skipped for version ${version.id}: No enabled companies for allocation distribution`);
        const fallback = persistedFallback();
        if (fallback) {
          result.set(version.id, {
            versionId: version.id,
            resolvedMethod: resolvedDefault.method,
            shares: fallback,
            error: 'No enabled companies for allocation distribution. Using last stored allocation.',
          });
        } else {
          result.set(version.id, {
            versionId: version.id,
            resolvedMethod: resolvedDefault.method,
            shares: [],
            error: 'No enabled companies for allocation distribution',
          });
        }
        continue;
      }

      const metricsForYear = metricsByYear.get(version.budget_year) ?? new Map<string, CompanyMetric>();
      try {
        // The turnover driver weighs the turnovers in the reporting currency, at the version's rates.
        let turnovers: TurnoverConversion | null = null;
        if (resolvedDefault.method === 'turnover') {
          const rateSetId = version.fx_rate_set_id ?? null;
          const key = `${rateSetId ?? 'live'}:${version.budget_year}`;
          let pending = turnoversByRates.get(key);
          if (!pending) {
            pending = convertTurnovers({
              fxRates,
              manager,
              tenantId,
              fiscalYear: version.budget_year,
              rateSetId,
              entries: companiesForYear.map((company) => ({
                companyId: company.id,
                currency: company.base_currency,
                turnover: metricsForYear.get(company.id)?.turnover ?? null,
              })),
            });
            turnoversByRates.set(key, pending);
          }
          turnovers = await pending;
        }
        const shares = this.computeAutoShares({
          version,
          companies: companiesForYear,
          metricsForYear,
          method: resolvedDefault.method,
          turnovers: turnovers?.values,
        });
        result.set(version.id, {
          versionId: version.id,
          resolvedMethod: resolvedDefault.method,
          shares,
          error: null,
          warning: turnovers
            ? turnoverFxMissingWarning(
              turnoverMissingItems(turnovers.missing, version.budget_year, companiesForYear),
              turnovers.reportingCurrency,
            )
            : null,
        });
      } catch (err) {
        if (suppressErrors && err instanceof BadRequestException) {
          const fallback = persistedFallback();
          const warning = err instanceof AllocationSplitError ? err.warning : null;
          if (fallback) {
            this.logger.warn(`Allocation computation warning for version ${version.id}: ${err.message}. Falling back to stored allocations.`);
            result.set(version.id, {
              versionId: version.id,
              resolvedMethod: resolvedDefault.method,
              shares: fallback,
              error: `${err.message} (used stored allocation)`,
              warning,
            });
            continue;
          }
          this.logger.warn(`Allocation computation warning for version ${version.id}: ${err.message}. No stored allocation available.`);
          result.set(version.id, {
            versionId: version.id,
            resolvedMethod: resolvedDefault.method,
            shares: [],
            error: err.message,
            warning,
          });
          continue;
        }
        throw err;
      }
    }

    return result;
  }

  private resolveDefault(
    method: string,
    year: number,
    tenantId: string | null,
    defaultLookup: Map<string, DefaultResolution>,
  ): DefaultResolution {
    if (method === 'headcount' || method === 'it_users' || method === 'turnover') {
      return { kind: 'auto', method };
    }
    return defaultLookup.get(defaultMethodKey(tenantId, year)) ?? STANDARD_DEFAULT;
  }

  private fxWarning(computed: CompanySharesResult): TurnoverFxMissingWarning | null {
    return computed.reportingCurrency ? turnoverFxMissingWarning(computed.fxMissing, computed.reportingCurrency) : null;
  }

  private computeAutoShares(args: {
    version: SpendVersion;
    companies: Company[];
    metricsForYear: Map<string, CompanyMetric>;
    method: 'headcount' | 'it_users' | 'turnover';
    /** For the turnover method: each company's turnover in the reporting currency (`convertTurnovers`). */
    turnovers?: Map<string, number | null>;
  }): AllocationShare[] {
    const { companies, metricsForYear, method, turnovers } = args;
    if (method === 'turnover' && !turnovers) {
      throw new InternalServerErrorException('The turnover method needs the turnovers in the reporting currency.');
    }
    if (!companies || companies.length === 0) {
      throw new BadRequestException('No enabled companies for distribution');
    }

    const extracted: Array<{ company: Company; weight: number }> = [];
    for (const company of companies) {
      const metric = metricsForYear.get(company.id);
      let raw: number | null = null;
      if (method === 'headcount') raw = metric != null && metric.headcount != null ? Number(metric.headcount) : null;
      else if (method === 'it_users') raw = metric != null && metric.it_users != null ? Number(metric.it_users) : null;
      else if (method === 'turnover') raw = turnovers?.get(company.id) ?? null;
      if (raw == null || !Number.isFinite(raw) || raw <= 0) {
        continue; // silently exclude companies without usable data
      }
      extracted.push({ company, weight: raw });
    }

    let shares: AllocationShare[] = [];

    const sum = extracted.reduce((acc, it) => acc + Number(it.weight || 0), 0);
    if (sum > 0 && extracted.length > 0) {
      let accumulated = 0;
      for (let i = 0; i < extracted.length; i++) {
        const { company, weight } = extracted[i];
        let pct = (100 * weight) / sum;
        pct = Math.max(0, Math.round(pct * 10000) / 10000);
        if (i === extracted.length - 1) {
          pct = Math.max(0, Math.round((100 - accumulated) * 10000) / 10000);
        } else {
          accumulated += pct;
        }
        if (pct <= 0) continue;
        shares.push({
          company_id: company.id,
          department_id: null,
          allocation_pct: pct,
          source: 'auto',
        });
      }
    } else {
      // No usable metrics -> split evenly across all enabled companies
      const targets = companies.slice();
      if (targets.length === 0) {
        return [];
      }
      let accumulated = 0;
      for (let i = 0; i < targets.length; i++) {
        let pct = 100 / targets.length;
        pct = Math.round(pct * 10000) / 10000;
        if (i === targets.length - 1) {
          pct = Math.max(0, Math.round((100 - accumulated) * 10000) / 10000);
        } else {
          accumulated += pct;
        }
        if (pct <= 0) continue;
        shares.push({
          company_id: targets[i].id,
          department_id: null,
          allocation_pct: pct,
          source: 'auto',
        });
      }
    }

    shares.sort((a, b) => b.allocation_pct - a.allocation_pct || a.company_id.localeCompare(b.company_id));
    return shares;
  }

  private async computeManualDepartmentShares(args: {
    manager: EntityManager;
    tenantId: string;
    fiscalYear: number;
    departmentIds: string[];
  }): Promise<Map<string, { company_id: string; allocation_pct: number }>> {
    const { manager, tenantId, fiscalYear, departmentIds } = args;
    // Year-aware disabled filter: departments are considered enabled for a given fiscalYear
    // if disabled_at is NULL or disabled_at >= Jan 1 of that fiscal year.
    const periodStart = new Date(`${String(fiscalYear).padStart(4, '0')}-01-01T00:00:00.000Z`);
    const departments = await manager.getRepository(Department).find({
      where: {
        tenant_id: tenantId,
        id: In(departmentIds) as any,
        disabled_at: Raw((alias) => `${alias} IS NULL OR ${alias} >= :period_start`, { period_start: periodStart }),
      },
      // The last department of the split takes the rounding remainder (`normalizeWeights`), so the
      // read carries a fixed order (the reference, then the id) and the weights below follow it:
      // without it the rest moves with the order of the version's stored rows.
      order: { item_number: 'ASC', id: 'ASC' },
    } as any);
    if (departments.length !== departmentIds.length) {
      throw new BadRequestException('Some departments could not be found for manual allocation.');
    }

    const metrics = await manager.getRepository(DepartmentMetric).find({
      where: {
        tenant_id: tenantId,
        fiscal_year: fiscalYear,
        department_id: In(departmentIds) as any,
      } as any,
    });

    // The check above holds every selected department, so this read covers `departmentIds` exactly,
    // in the order the split is weighted in.
    const weights = departments.map((department) => {
      const metric = metrics.find((m) => m.department_id === department.id);
      return { id: department.id, weight: Number(metric?.headcount ?? 0) };
    });

    if (weights.some((entry) => !Number.isFinite(entry.weight) || entry.weight <= 0)) {
      throw new BadRequestException('Provide headcount values for the selected departments.');
    }

    const distribution = normalizeWeights(weights);
    const map = new Map<string, { company_id: string; allocation_pct: number }>();
    distribution.forEach(({ id, pct }) => {
      const department = departments.find((d) => d.id === id)!;
      map.set(id, { company_id: department.company_id, allocation_pct: pct });
    });
    return map;
  }
}
