import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { ISO_CURRENCIES } from './iso-currencies';
import { AuditService } from '../audit/audit.service';

/** A 3-letter currency code, upper case, or the fallback. */
export function normalizeCurrencyCode(code?: string | null, fallback = 'EUR'): string {
  if (!code || typeof code !== 'string') return fallback;
  const trimmed = code.trim().toUpperCase();
  return trimmed.length === 3 ? trimmed : fallback;
}

function isIsoCurrency(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(ISO_CURRENCIES, code);
}

/** The tenant's reporting currency, as `getSettings` reads it, in one query. */
export async function readReportingCurrency(manager: EntityManager, tenantId: string): Promise<string> {
  const [row] = await manager.query(`SELECT metadata->>'reporting_currency' AS code FROM tenants WHERE id = $1`, [tenantId]);
  return normalizeCurrencyCode(row?.code);
}

export interface CurrencySettings {
  reportingCurrency: string;
  defaultSpendCurrency: string;
  defaultCapexCurrency: string;
  allowedCurrencies: string[] | null;
}

/**
 * Which rates a settings save has to fetch: every year in use when the reporting currency changes,
 * the current year when a currency enters the set {reporting, defaults, allowed}, otherwise none.
 * A currency that leaves the set, or a list cleared to allow every currency, needs no rate.
 */
export function settingsRefreshScope(before: CurrencySettings, after: CurrencySettings): 'all-years' | 'current-year' | 'none' {
  if (after.reportingCurrency !== before.reportingCurrency) return 'all-years';
  const named = (settings: CurrencySettings) => new Set([
    settings.reportingCurrency,
    settings.defaultSpendCurrency,
    settings.defaultCapexCurrency,
    ...(settings.allowedCurrencies ?? []),
  ]);
  const known = named(before);
  for (const code of named(after)) if (!known.has(code)) return 'current-year';
  return 'none';
}

type MetadataShape = {
  reporting_currency?: string;
  default_spend_currency?: string;
  default_capex_currency?: string;
  allowed_currencies?: string[];
};

@Injectable()
export class CurrencySettingsService {
  private readonly logger = new Logger(CurrencySettingsService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly audit: AuditService,
  ) {}

  async ensureCurrencyRecords(
    codes: Iterable<string>,
    opts?: { manager?: EntityManager },
  ): Promise<void> {
    const set = new Set(
      Array.from(codes)
        .map((code) => (typeof code === 'string' ? code.trim().toUpperCase() : ''))
        .filter((code) => code.length === 3),
    );
    if (set.size === 0) return;
    const manager = opts?.manager ?? this.tenants.manager;
    for (const code of set) {
      const name = ISO_CURRENCIES[code] ?? code;
      await manager.query(
        `INSERT INTO currencies(code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`,
        [code, name],
      );
    }
  }

  private normalizeCode(code?: string | null, fallback = 'EUR'): string {
    return normalizeCurrencyCode(code, fallback);
  }

  /**
   * Codes outside the ISO list are left out. The settings save refuses them since the
   * exchange-rate quality pass, but an installation may have stored some before (XTS):
   * reading them back would make every later save fail until someone removed them by hand.
   */
  private normalizeList(list?: string[] | null, tenantId?: string): string[] | null {
    if (!Array.isArray(list)) return null;
    const codes = list
      .map((code) => (typeof code === 'string' ? code.trim().toUpperCase() : ''))
      .filter((code) => code.length === 3);
    const unknown = codes.filter((code) => !isIsoCurrency(code));
    if (unknown.length && tenantId) {
      this.logger.warn(`Allowed currencies outside the ISO list ignored for tenant ${tenantId}: ${Array.from(new Set(unknown)).join(', ')}`);
    }
    const normalized = Array.from(new Set(codes.filter(isIsoCurrency)));
    return normalized.length ? normalized : null;
  }

  /** A stored default outside the ISO list falls back to the reporting currency, for the same reason. */
  private normalizeDefault(code: string | undefined | null, reportingCurrency: string, tenantId: string): string {
    const normalized = this.normalizeCode(code, reportingCurrency);
    if (isIsoCurrency(normalized)) return normalized;
    this.logger.warn(`Default currency ${normalized} outside the ISO list replaced by ${reportingCurrency} for tenant ${tenantId}`);
    return reportingCurrency;
  }

  private repo(manager?: EntityManager) {
    return manager ? manager.getRepository(Tenant) : this.tenants;
  }

  async getSettings(tenantId: string, opts?: { manager?: EntityManager }): Promise<CurrencySettings> {
    const repo = this.repo(opts?.manager);
    const tenant = await repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }
    const metadata = (tenant.metadata as MetadataShape | undefined) ?? {};
    const reportingCurrency = this.normalizeCode(metadata.reporting_currency);
    const defaultSpendCurrency = this.normalizeDefault(metadata.default_spend_currency, reportingCurrency, tenantId);
    const defaultCapexCurrency = this.normalizeDefault(metadata.default_capex_currency, reportingCurrency, tenantId);
    const allowedCurrencies = this.normalizeList(metadata.allowed_currencies, tenantId);
    // A read writes nothing: the currency rows are ensured where these settings are saved
    // (updateSettings, the only writer of this metadata) and by the FX refresh.
    return { reportingCurrency, defaultSpendCurrency, defaultCapexCurrency, allowedCurrencies };
  }

  async updateSettings(
    tenantId: string,
    patch: Partial<CurrencySettings>,
    userId?: string | null,
    opts?: { manager?: EntityManager },
  ): Promise<CurrencySettings> {
    const repo = this.repo(opts?.manager);
    // The whole metadata object is saved below: lock the row first so a
    // concurrent writer of another key is not erased by a stale copy.
    await repo.manager.query('SELECT id FROM tenants WHERE id = $1 FOR NO KEY UPDATE', [tenantId]);
    const tenant = await repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }
    const beforeSettings = await this.getSettings(tenantId, opts);

    const existing = (tenant.metadata as MetadataShape | undefined) ?? {};
    const merged: MetadataShape = { ...existing };

    if (patch.reportingCurrency) {
      merged.reporting_currency = this.normalizeCode(patch.reportingCurrency);
    }

    if (patch.defaultSpendCurrency) {
      const normalized = this.normalizeCode(patch.defaultSpendCurrency, merged.reporting_currency);
      merged.default_spend_currency = normalized;
    }

    if (patch.defaultCapexCurrency) {
      const normalized = this.normalizeCode(patch.defaultCapexCurrency, merged.reporting_currency);
      merged.default_capex_currency = normalized;
    }

    if (patch.allowedCurrencies !== undefined) {
      const normalized = this.normalizeList(patch.allowedCurrencies);
      if (normalized && normalized.length) {
        merged.allowed_currencies = normalized;
      } else {
        delete merged.allowed_currencies;
      }
    }

    const finalReporting = this.normalizeCode(merged.reporting_currency, 'EUR');
    const finalDefaultSpend = this.normalizeCode(merged.default_spend_currency, finalReporting);
    const finalDefaultCapex = this.normalizeCode(merged.default_capex_currency, finalReporting);
    if (merged.allowed_currencies && merged.allowed_currencies.length) {
      const allowedSet = new Set(
        merged.allowed_currencies.map((code) => this.normalizeCode(code, finalReporting)),
      );
      allowedSet.add(finalReporting);
      allowedSet.add(finalDefaultSpend);
      allowedSet.add(finalDefaultCapex);
      merged.allowed_currencies = Array.from(allowedSet);
    }

    tenant.metadata = merged;
    await this.ensureCurrencyRecords(
      [
        finalReporting,
        finalDefaultSpend,
        finalDefaultCapex,
        ...((merged.allowed_currencies ?? []).map((code) => code.trim().toUpperCase())),
      ],
      { manager: repo.manager },
    );

    await repo.save(tenant);

    const nextSettings = await this.getSettings(tenantId, opts);
    if (JSON.stringify(beforeSettings) !== JSON.stringify(nextSettings)) {
      await this.audit.log(
        {
          table: 'tenants',
          recordId: tenantId,
          action: 'update',
          before: beforeSettings,
          after: nextSettings,
          userId: userId ?? null,
        },
        { manager: opts?.manager ?? repo.manager },
      );
    }

    return nextSettings;
  }
}
