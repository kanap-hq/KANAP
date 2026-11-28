import * as assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { FreezeService } from '../freeze.service';

// Forecast is a freezable budget column like the others.

const TENANT = 'tenant-1';

function createService(budgetColumns: unknown = null) {
  const rows: any[] = [];
  const audit: any[] = [];
  const repo = {
    findOne: async ({ where }: any) =>
      rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null,
    find: async () => rows,
    create: (partial: any) => ({ ...partial }),
    save: async (row: any) => {
      if (!rows.includes(row)) rows.push(row);
      return row;
    },
    update: async (where: any, patch: any) => {
      for (const row of rows) if (Object.entries(where).every(([k, v]) => row[k] === v)) Object.assign(row, patch);
    },
    // The audit entries of the freezes (`writeAuditLog` inserts through the manager).
    insert: async (row: any) => {
      audit.push(row);
      return { identifiers: [{ id: `audit-${audit.length}` }] };
    },
  };
  // One tenant in the mocked session, no stored settings (Budget is the default column),
  // and no FX rate set: a Budget freeze refreshes FX but pins nothing.
  // The freeze writes are conditional statements: changed only when not already as asked.
  const writeState = (sql: string, params: any[]) => {
    const [tenant_id, budget_year, scope, columnKey, at, user] = params;
    const row = rows.find((r) => r.tenant_id === tenant_id && r.budget_year === budget_year && r.scope === scope && r.columnKey === columnKey);
    if (/^\s*INSERT INTO freeze_states/.test(sql)) {
      if (row) return [];
      const created = { id: `state-${rows.length + 1}`, tenant_id, budget_year, scope, columnKey, is_frozen: true, frozen_at: at, frozen_by: user };
      rows.push(created);
      return [{ id: created.id }];
    }
    const frozen = sql.includes('SET is_frozen = true');
    if (!row || row.is_frozen === frozen) return [];
    Object.assign(row, frozen
      ? { is_frozen: true, frozen_at: at, frozen_by: user, unfrozen_at: null, unfrozen_by: null }
      : { is_frozen: false, unfrozen_at: at, unfrozen_by: user });
    return [{ id: row.id }];
  };
  const manager = {
    getRepository: () => repo,
    query: async (sql: string, params: any[] = []) => {
      if (sql.includes('current_setting')) return [{ tenant_id: TENANT }];
      if (sql.includes('budget_columns')) return budgetColumns ? [{ value: budgetColumns }] : [];
      if (sql.includes('freeze_states')) return writeState(sql, params);
      return [];
    },
  };
  const service = new FreezeService(
    repo as any,
    { refreshTenant: async () => undefined } as any,
    { getLatestRateSet: async () => null } as any,
    { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any,
  );
  return { service, rows, audit, opts: { manager: manager as any } };
}

function testSummarizeHasForecast() {
  const { service } = createService();
  const at = new Date('2026-03-01T00:00:00Z');
  const summary = service.summarize(2026, [
    { scope: 'opex', columnKey: 'forecast', is_frozen: true, frozen_at: at, frozen_by: 'user-1' } as any,
    { scope: 'capex', columnKey: 'forecast', is_frozen: false } as any,
  ]);
  assert.deepEqual(summary.scopes.opex.forecast, { frozen: true, frozenAt: at, frozenBy: 'user-1' });
  assert.deepEqual(summary.scopes.capex.forecast, { frozen: false, frozenAt: null, frozenBy: null });
  assert.deepEqual(Object.keys(summary.scopes.opex), ['budget', 'revision', 'forecast', 'actual', 'landing']);
  assert.deepEqual(Object.keys(summary.scopes.capex), ['budget', 'revision', 'forecast', 'actual', 'landing']);
}

function testNormalizeColumnAcceptsForecast() {
  const { service } = createService();
  const normalize = (service as any).normalizeColumn.bind(service);
  assert.equal(normalize('opex', 'forecast'), 'forecast');
  assert.equal(normalize('capex', 'FORECAST'), 'forecast');
  assert.throws(() => normalize('opex', 'constructor'), BadRequestException);
  assert.throws(() => normalize('opex', 'bogus'), BadRequestException);
}

async function testFreezeAllColumnsIncludesForecast() {
  const { service, rows, opts } = createService();
  await service.freeze(2026, [{ scope: 'capex' }], 'user-1', opts);
  assert.deepEqual(rows.map((r) => r.columnKey).sort(), ['actual', 'budget', 'forecast', 'landing', 'revision']);
  assert.ok(rows.every((r) => r.is_frozen && r.scope === 'capex' && r.budget_year === 2026 && r.tenant_id === TENANT));
}

async function testFreezeStatesAreReadForTheSessionTenant() {
  const { service, rows, opts } = createService();
  rows.push({ tenant_id: 'other-tenant', budget_year: 2026, scope: 'opex', columnKey: 'budget', is_frozen: true });
  assert.equal(await service.isFrozen({ scope: 'opex', column: 'budget', year: 2026 }, opts), false, 'another tenant\'s freeze is not read');
  const noTenant = { manager: { getRepository: () => ({}), query: async () => [] } as any };
  await assert.rejects(() => service.isFrozen({ scope: 'opex', column: 'budget', year: 2026 }, noTenant), /tenant context/);
}

async function testFrozenForecastIsRefusedWithAReadableMessage() {
  const { service, opts } = createService();
  await service.freeze(2026, [{ scope: 'opex', columns: ['forecast'] }], 'user-1', opts);
  assert.equal(await service.isFrozen({ scope: 'opex', column: 'forecast', year: 2026 }, opts), true);
  assert.equal(await service.isFrozen({ scope: 'opex', column: 'budget', year: 2026 }, opts), false);
  await assert.rejects(
    () => service.assertNotFrozen({ scope: 'opex', column: 'forecast', year: 2026 }, opts),
    (err: any) => {
      const body = typeof err.getResponse === 'function' ? err.getResponse() : {};
      return err instanceof ForbiddenException
        && err.message === 'OPEX Forecast for 2026 is frozen'
        && body.code === 'DATA_FROZEN'
        && body.variant === 'opex'
        && body.params?.column === 'Forecast'
        && body.params?.columnKey === 'forecast'
        && !('columnName' in body.params)
        && body.params?.year === 2026;
    },
  );
  await assert.rejects(
    () => service.assertNotFrozen({ scope: 'opex', column: 'forecast', year: 2026, action: 'Copy' }, opts),
    (err: any) => {
      const body = typeof err.getResponse === 'function' ? err.getResponse() : {};
      return err.message === 'Copy not allowed: OPEX Forecast for 2026 is frozen'
        && body.code === 'DATA_FROZEN_ACTION'
        && body.variant === 'opex'
        && body.params?.action === 'Copy'
        && body.params?.actionKey === 'copy';
    },
  );
  await service.freeze(2028, [{ scope: 'companies' }], 'user-1', opts);
  await assert.rejects(
    () => service.assertNotFrozen({ scope: 'companies', year: 2028 }, opts),
    (err: any) => {
      const body = typeof err.getResponse === 'function' ? err.getResponse() : {};
      return err.message === 'COMPANIES data for 2028 is frozen'
        && body.code === 'DATA_FROZEN'
        && body.variant === 'companies'
        && body.params?.year === 2028
        && !('columnKey' in body.params);
    },
  );
  await service.assertNotFrozen({ scope: 'opex', column: 'forecast', year: 2027 }, opts);
}

async function testRefusalNamesTheColumnTheWorkspaceGaveIt() {
  const { service, opts } = createService({ labels: { committed: 'Révision T2' } });
  await service.freeze(2026, [{ scope: 'capex', columns: ['revision', 'actual'] }], 'user-1', opts);
  const bodyOf = async (params: any) => {
    try {
      await service.assertNotFrozen(params, opts);
    } catch (err: any) {
      return err.getResponse();
    }
    throw new Error('not refused');
  };
  const named = await bodyOf({ scope: 'capex', column: 'revision', year: 2026, action: 'Clear' });
  assert.equal(named.message, 'Clear not allowed: CAPEX Révision T2 for 2026 is frozen');
  assert.deepEqual(named.params, { scope: 'CAPEX', column: 'Révision T2', year: 2026, columnKey: 'revision', columnName: 'Révision T2', action: 'Clear', actionKey: 'clear' });
  const product = await bodyOf({ scope: 'capex', column: 'actual', year: 2026 });
  assert.deepEqual(product.params, { scope: 'CAPEX', column: 'Actuals', year: 2026, columnKey: 'actual' });
}

async function testOnlyAChangedStateIsAudited() {
  // Not the default column (Budget): an unfreeze of it would unpin the year's rates.
  const { service, audit, opts } = createService();
  await service.freeze(2026, [{ scope: 'opex', columns: ['revision'] }, { scope: 'capex', columns: ['revision'] }], 'user-1', opts);
  assert.equal(audit.length, 2, 'freezing both natures writes two entries');
  await service.freeze(2026, [{ scope: 'opex', columns: ['revision'] }], 'user-1', opts);
  assert.equal(audit.length, 2, 'freezing a frozen state again writes none');
  await service.unfreeze(2026, [{ scope: 'opex', columns: ['revision', 'forecast'] }], 'user-1', opts);
  assert.equal(audit.length, 3, 'only the frozen state opened is written');
  assert.equal(audit[2].table_name, 'freeze_states');
  assert.deepEqual(audit[2].before_json, { budget_year: 2026, scope: 'opex', column: 'revision', is_frozen: true });
  assert.deepEqual(audit[2].after_json, { budget_year: 2026, scope: 'opex', column: 'revision', is_frozen: false });
  assert.equal(audit[2].user_id, 'user-1');
}

async function testFreezingAFrozenStateKeepsItsAuthorAndDate() {
  const { service, rows, opts } = createService();
  await service.freeze(2026, [{ scope: 'companies' }], 'user-a', opts);
  const [state] = rows;
  const { frozen_by, frozen_at } = state;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await service.freeze(2026, [{ scope: 'companies' }], 'user-b', opts);
  assert.equal(state.frozen_by, frozen_by, 'the author of the first freeze stays');
  assert.equal(state.frozen_at, frozen_at, 'the date of the first freeze stays');
  await service.unfreeze(2026, [{ scope: 'companies' }], 'user-a', opts);
  const { unfrozen_by, unfrozen_at } = state;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await service.unfreeze(2026, [{ scope: 'companies' }], 'user-b', opts);
  assert.equal(state.unfrozen_by, unfrozen_by, 'the author of the first unfreeze stays');
  assert.equal(state.unfrozen_at, unfrozen_at, 'the date of the first unfreeze stays');
}

async function main() {
  testSummarizeHasForecast();
  testNormalizeColumnAcceptsForecast();
  await testFreezeAllColumnsIncludesForecast();
  await testFrozenForecastIsRefusedWithAReadableMessage();
  await testFreezeStatesAreReadForTheSessionTenant();
  await testRefusalNamesTheColumnTheWorkspaceGaveIt();
  await testOnlyAChangedStateIsAudited();
  await testFreezingAFrozenStateKeepsItsAuthorAndDate();
  console.log('freeze.service.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
