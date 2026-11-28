import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { lookupUserNames } from './freeze-actor';
import { FreezeScope, FreezeState } from './freeze-state.entity';
import { FxIngestionService } from '../currency/fx-ingestion.service';
import { FxRateService } from '../currency/fx-rate.service';
import { CurrencySettingsService } from '../currency/currency-settings.service';
import { SpendVersion } from '../spend/spend-version.entity';
import { AmountMeasure, AMOUNT_MEASURES, MEASURE_FREEZE_COLUMN } from '../spend/amounts-write.util';
import { budgetColumnName, readBudgetColumns } from '../budget-columns/budget-columns.util';
import { lockBudgetYear, lockTenantBudgetOperations } from '../spend/budget-locks';
import { writeAuditLog } from '../audit/audit.service';

export type FreezeColumn = 'budget' | 'revision' | 'forecast' | 'actual' | 'landing';
export type FreezeTarget = { scope: FreezeScope; columns?: FreezeColumn[] };

const COLUMN_MAP: Record<FreezeColumn, FreezeColumn> = {
  budget: 'budget',
  revision: 'revision',
  forecast: 'forecast',
  actual: 'actual',
  landing: 'landing',
};

const FREEZE_COLUMN_MEASURE = Object.fromEntries(
  AMOUNT_MEASURES.map((measure) => [MEASURE_FREEZE_COLUMN[measure], measure]),
) as Record<FreezeColumn, AmountMeasure>;

export const ALL_KEY = '__all__';

/**
 * The refused actions a freeze names, by their English word (`params.action`): the key the
 * interface translates (`errors:frozenActions.<key>`).
 */
const FROZEN_ACTION_KEYS: Record<string, string> = { Copy: 'copy', Clear: 'clear' };

/** What the audit log keeps of a freeze state: its year, scope and column (none for master data), frozen or not. */
function auditedState(state: Pick<FreezeState, 'budget_year' | 'scope' | 'columnKey'>, frozen: boolean) {
  return {
    budget_year: state.budget_year,
    scope: state.scope,
    column: state.columnKey === ALL_KEY ? null : state.columnKey,
    is_frozen: frozen,
  };
}

function isColumn(value: any): value is FreezeColumn {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COLUMN_MAP, value);
}

@Injectable()
export class FreezeService {
  constructor(
    @InjectRepository(FreezeState)
    private readonly repo: Repository<FreezeState>,
    private readonly fxIngestion: FxIngestionService,
    private readonly fxRates: FxRateService,
    private readonly currencySettings: CurrencySettingsService,
  ) {}

  private manager(opts?: { manager?: EntityManager }) {
    return (opts?.manager ?? this.repo.manager);
  }

  private normalizeScope(raw: string): FreezeScope {
    const val = (raw || '').toLowerCase();
    if (val === 'opex' || val === 'capex' || val === 'companies' || val === 'departments') return val;
    throw new BadRequestException(`Unsupported scope '${raw}'`);
  }

  private normalizeColumn(scope: FreezeScope, column?: FreezeColumn | string | null): string {
    if (scope === 'companies' || scope === 'departments') {
      return ALL_KEY;
    }
    if (!column) {
      throw new BadRequestException(`Columns are required for scope '${scope}'`);
    }
    const normalized = (column || '').toLowerCase();
    if (!isColumn(normalized)) {
      throw new BadRequestException(`Unsupported column '${column}' for scope '${scope}'`);
    }
    return COLUMN_MAP[normalized];
  }

  private async currentTenantId(manager: EntityManager): Promise<string | null> {
    const result = await manager.query(`SELECT current_setting('app.current_tenant', true) AS tenant_id`);
    const tenantId = Array.isArray(result) && result.length > 0 ? result[0]?.tenant_id : null;
    return tenantId && typeof tenantId === 'string' && tenantId.length ? tenantId : null;
  }

  /** Every freeze_states query names the tenant, besides RLS. */
  private async requireTenantId(manager: EntityManager): Promise<string> {
    const tenantId = await this.currentTenantId(manager);
    if (!tenantId) throw new InternalServerErrorException('Freezes need a tenant context.');
    return tenantId;
  }

  /** The column whose freeze pins the year's exchange rates: the tenant's default column. */
  private async fxPinColumn(manager: EntityManager, tenantId: string): Promise<FreezeColumn> {
    const settings = await readBudgetColumns(manager, tenantId);
    return MEASURE_FREEZE_COLUMN[settings.default_column];
  }

  /**
   * Before the FX pin or unpin, an UPDATE of every version of the year: the
   * lock order of a bulk budget operation (`spend/budget-locks.ts`). The
   * tenant's budget-operations lock first (refused at once with a 409 while a
   * column copy, an import or another freeze runs), then the year's lines and
   * versions in id order. Without it the UPDATE locked the versions in the
   * order it scanned them, and deadlocked with an item CSV import or a bulk
   * line delete holding the lines in id order.
   */
  private async lockYearForFx(scope: 'opex' | 'capex', year: number, tenantId: string, manager: EntityManager) {
    await lockTenantBudgetOperations(manager, tenantId);
    await lockBudgetYear(manager, scope, tenantId, year);
  }

  private async attachFxRates(scope: 'opex' | 'capex', year: number, tenantId: string, manager: EntityManager) {
    await this.fxIngestion.refreshTenant(tenantId, year, { manual: true, manager });
    const settings = await this.currencySettings.getSettings(tenantId, { manager });
    const rateSet = await this.fxRates.getLatestRateSet(tenantId, year, settings.reportingCurrency, { manager });
    if (!rateSet) return;

    await this.lockYearForFx(scope, year, tenantId, manager);
    const repo = manager.getRepository(SpendVersion);
    await repo.createQueryBuilder()
      .update()
      .set({
        fx_rate_set_id: rateSet.id,
        reporting_currency: settings.reportingCurrency,
      })
      .where(`tenant_id = :tenantId AND budget_year = :year${this.yearVersionsNature(scope)}`, { tenantId, year })
      .execute();
  }

  /**
   * The versions of the year a freeze of `scope` pins or unpins: those of the scope's lines only.
   * `spend_versions` holds the versions of both natures (lot Z1) and has no nature: its line's
   * (`spend/budget-nature.ts`), as `lockBudgetYear` locks them.
   */
  private yearVersionsNature(scope: 'opex' | 'capex'): string {
    if (scope !== 'opex' && scope !== 'capex') throw new Error(`Unknown budget line nature: ${String(scope)}`);
    return ` AND spend_item_id IN (SELECT i.id FROM spend_items i WHERE i.tenant_id = :tenantId AND i.nature = '${scope}')`;
  }

  private async detachFxRates(scope: 'opex' | 'capex', year: number, tenantId: string, manager: EntityManager) {
    await this.lockYearForFx(scope, year, tenantId, manager);
    const repo = manager.getRepository(SpendVersion);
    await repo.createQueryBuilder()
      .update()
      .set({ fx_rate_set_id: null })
      .where(`tenant_id = :tenantId AND budget_year = :year${this.yearVersionsNature(scope)}`, { tenantId, year })
      .execute();
  }

  /**
   * The states the targets name, each once, in a fixed order: two writers that name the same
   * states lock their rows in the same order.
   */
  private resolveTargets(targets: FreezeTarget[]): Array<{ scope: FreezeScope; columnKey: string }> {
    const items = new Map<string, { scope: FreezeScope; columnKey: string }>();
    for (const target of targets) {
      const scope = this.normalizeScope(target.scope);
      if (scope === 'opex' || scope === 'capex') {
        const cols = Array.from(new Set(target.columns || Object.keys(COLUMN_MAP))) as FreezeColumn[];
        if (cols.length === 0) {
          throw new BadRequestException(`Columns are required for scope '${scope}'`);
        }
        for (const col of cols) {
          const columnKey = this.normalizeColumn(scope, col);
          items.set(`${scope}:${columnKey}`, { scope, columnKey });
        }
      } else {
        const columnKey = this.normalizeColumn(scope);
        items.set(`${scope}:${columnKey}`, { scope, columnKey });
      }
    }
    return [...items.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item);
  }

  /**
   * Freezes or opens one state, only if it is not already so: the row changes in one conditional
   * statement, which waits for a concurrent writer of the same row and then sees its result. A
   * state already as asked is left as it is (author, date). Returns the changed row's id, and
   * whether it was created; null when nothing changed.
   */
  private async setFrozen(
    mg: EntityManager,
    state: { tenantId: string; year: number; scope: FreezeScope; columnKey: string },
    frozen: boolean,
    at: Date,
    userId: string | null,
  ): Promise<{ id: string; created: boolean } | null> {
    const params = [state.tenantId, state.year, state.scope, state.columnKey, at, userId];
    const update = frozen
      ? `WITH changed AS (
           UPDATE freeze_states
              SET is_frozen = true, frozen_at = $5, frozen_by = $6, unfrozen_at = NULL, unfrozen_by = NULL, updated_at = now()
            WHERE tenant_id = $1 AND budget_year = $2 AND scope = $3 AND column_key = $4 AND is_frozen = false
           RETURNING id
         ) SELECT id FROM changed`
      : `WITH changed AS (
           UPDATE freeze_states
              SET is_frozen = false, unfrozen_at = $5, unfrozen_by = $6, updated_at = now()
            WHERE tenant_id = $1 AND budget_year = $2 AND scope = $3 AND column_key = $4 AND is_frozen = true
           RETURNING id
         ) SELECT id FROM changed`;
    const [updated] = await mg.query(update, params);
    if (updated) return { id: updated.id, created: false };
    // An open state may have no row yet: opening it changes nothing.
    if (!frozen) return null;
    // A concurrent first freeze of the same state: the insert waits for it, then does nothing.
    const [inserted] = await mg.query(
      `INSERT INTO freeze_states (tenant_id, budget_year, scope, column_key, is_frozen, frozen_at, frozen_by)
       VALUES ($1, $2, $3, $4, true, $5, $6)
       ON CONFLICT (tenant_id, budget_year, scope, column_key) DO NOTHING
       RETURNING id`,
      params,
    );
    if (inserted) return { id: inserted.id, created: true };
    // The row a concurrent writer inserted, open again by now: freeze it.
    const [again] = await mg.query(update, params);
    return again ? { id: again.id, created: false } : null;
  }

  async freeze(year: number, targets: FreezeTarget[], userId?: string | null, opts?: { manager?: EntityManager }) {
    if (!Number.isInteger(year)) throw new BadRequestException('Year is required');
    if (!Array.isArray(targets) || targets.length === 0) throw new BadRequestException('No targets provided');
    const mg = this.manager(opts);
    const tenantId = await this.requireTenantId(mg);
    const pinColumn = await this.fxPinColumn(mg, tenantId);
    const toProcess = this.resolveTargets(targets);
    let pinOpex = false;
    let pinCapex = false;

    const now = new Date();
    for (const item of toProcess) {
      const changed = await this.setFrozen(mg, { tenantId, year, ...item }, true, now, userId ?? null);
      // A state already frozen keeps its author, date and pinned rates, and writes no entry.
      if (!changed) continue;
      if (item.scope === 'opex' && item.columnKey === pinColumn) pinOpex = true;
      if (item.scope === 'capex' && item.columnKey === pinColumn) pinCapex = true;
      // One entry per state that changes, in the transaction of the write.
      const state = { budget_year: year, scope: item.scope, columnKey: item.columnKey };
      await writeAuditLog(mg, {
        table: 'freeze_states',
        recordId: changed.id,
        action: changed.created ? 'create' : 'update',
        before: changed.created ? null : auditedState(state, false),
        after: auditedState(state, true),
        userId: userId ?? null,
      });
    }

    if (pinOpex) {
      await this.attachFxRates('opex', year, tenantId, mg);
    }
    if (pinCapex) {
      await this.attachFxRates('capex', year, tenantId, mg);
    }

    return this.getYearState(year, opts);
  }

  async unfreeze(year: number, targets: FreezeTarget[], userId?: string | null, opts?: { manager?: EntityManager }) {
    if (!Number.isInteger(year)) throw new BadRequestException('Year is required');
    if (!Array.isArray(targets) || targets.length === 0) throw new BadRequestException('No targets provided');
    const mg = this.manager(opts);
    const tenantId = await this.requireTenantId(mg);
    const pinColumn = await this.fxPinColumn(mg, tenantId);
    const toProcess = this.resolveTargets(targets);
    let unpinOpex = false;
    let unpinCapex = false;

    const now = new Date();
    for (const item of toProcess) {
      const changed = await this.setFrozen(mg, { tenantId, year, ...item }, false, now, userId ?? null);
      // An open state, stored or not, stays as it is and writes no entry.
      if (!changed) continue;
      if (item.scope === 'opex' && item.columnKey === pinColumn) unpinOpex = true;
      if (item.scope === 'capex' && item.columnKey === pinColumn) unpinCapex = true;
      const state = { budget_year: year, scope: item.scope, columnKey: item.columnKey };
      await writeAuditLog(mg, {
        table: 'freeze_states',
        recordId: changed.id,
        action: 'update',
        before: auditedState(state, true),
        after: auditedState(state, false),
        userId: userId ?? null,
      });
    }

    if (unpinOpex) {
      await this.detachFxRates('opex', year, tenantId, mg);
    }
    if (unpinCapex) {
      await this.detachFxRates('capex', year, tenantId, mg);
    }

    return this.getYearState(year, opts);
  }

  async getYearState(year: number, opts?: { manager?: EntityManager }) {
    const mg = this.manager(opts);
    const repo = mg.getRepository(FreezeState);
    const entries = await repo.find({ where: { tenant_id: await this.requireTenantId(mg), budget_year: year } as any });
    return entries;
  }

  async isFrozen(params: { scope: FreezeScope; column?: FreezeColumn | null; year: number }, opts?: { manager?: EntityManager }) {
    const { scope, column, year } = params;
    if (!Number.isInteger(year)) throw new BadRequestException('year is required');
    const columnKey = this.normalizeColumn(scope, column ?? undefined);
    const mg = this.manager(opts);
    const repo = mg.getRepository(FreezeState);
    const found = await repo.findOne({
      where: {
        tenant_id: await this.requireTenantId(mg),
        budget_year: year,
        scope,
        columnKey,
        is_frozen: true,
      } as any,
    });
    return !!found;
  }

  async assertNotFrozen(params: { scope: FreezeScope; column?: FreezeColumn | null; year: number; action?: string }, opts?: { manager?: EntityManager }) {
    const frozen = await this.isFrozen(params, opts);
    if (!frozen) return;
    const column = String(params.column ?? '').toLowerCase();
    const names = isColumn(column) ? await this.columnNames(column, this.manager(opts)) : null;
    const columnLabel = names?.label ?? 'data';
    const what = `${params.scope.toUpperCase()} ${columnLabel} for ${params.year} is frozen`;
    const message = params.action ? `${params.action} not allowed: ${what}` : what;
    const actionKey = params.action ? FROZEN_ACTION_KEYS[params.action] : undefined;
    // `message` and `params.column` stay the English sentence and name API clients already match.
    // `code` and `variant` (the scope) are what the interface translates (`errors:DATA_FROZEN` and
    // `_ACTION`), naming the column by `columnKey`, or by `columnName` the workspace gave it, and
    // the action by `actionKey`, in the person's language.
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: params.action ? 'DATA_FROZEN_ACTION' : 'DATA_FROZEN',
      message,
      variant: params.scope,
      params: {
        scope: params.scope.toUpperCase(),
        column: columnLabel,
        year: params.year,
        ...(names ? { columnKey: column, ...(names.given ? { columnName: names.given } : {}) } : {}),
        ...(params.action ? { action: params.action } : {}),
        ...(actionKey ? { actionKey } : {}),
      },
    });
  }

  /** The tenant's name for a column, else its English product name; and the name the tenant gave it, if any. */
  private async columnNames(column: FreezeColumn, manager: EntityManager): Promise<{ label: string; given: string | null }> {
    const settings = await readBudgetColumns(manager, await this.requireTenantId(manager));
    const measure = FREEZE_COLUMN_MEASURE[column];
    return { label: budgetColumnName(settings, measure), given: settings.labels[measure]?.trim() || null };
  }

  /** Display names for freeze actors. Blank names are omitted. The id is never replaced. */
  userNames(ids: Array<string | null | undefined>, opts?: { manager?: EntityManager }) {
    return lookupUserNames(ids, this.manager(opts));
  }

  summarize(year: number, entries: FreezeState[]) {
    const summary = {
      year,
      scopes: {
        opex: {
          budget: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          revision: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          forecast: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          actual: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          landing: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
        },
        capex: {
          budget: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          revision: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          forecast: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          actual: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
          landing: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
        },
        companies: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
        departments: { frozen: false, frozenAt: null as Date | null, frozenBy: null as string | null },
      },
    };

    const apply = (slot: { frozen: boolean; frozenAt: Date | null; frozenBy: string | null }, entry: FreezeState) => {
      slot.frozen = true;
      slot.frozenAt = entry.frozen_at ?? null;
      slot.frozenBy = entry.frozen_by ?? null;
    };

    for (const entry of entries) {
      if (!entry.is_frozen) continue;
      if (entry.scope === 'opex' || entry.scope === 'capex') {
        const key = entry.columnKey as FreezeColumn;
        if (isColumn(key)) {
          apply(summary.scopes[entry.scope][key], entry);
        }
      } else if (entry.scope === 'companies') {
        apply(summary.scopes.companies, entry);
      } else if (entry.scope === 'departments') {
        apply(summary.scopes.departments, entry);
      }
    }

    return summary;
  }
}
