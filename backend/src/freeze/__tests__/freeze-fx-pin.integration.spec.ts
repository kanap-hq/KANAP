import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { FreezeService } from '../freeze.service';
import {
  assert,
  inRolledBackTransaction,
  runSpecs,
  seedLine,
  seedTenant,
  setBudgetColumns,
} from '../../spend/__tests__/round-inputs.fixtures';

// Freezing the tenant's default column pins the year's FX rate set on the
// versions of that year and scope; unfreezing it unpins. Other columns do not.

const YEAR = 2031;

/** The rate set pinned on a version (both natures' versions live in spend_versions since lot Z1). */
async function pinnedRateSet(runner: QueryRunner, versionId: string): Promise<string | null> {
  const [row] = await runner.query(`SELECT fx_rate_set_id FROM spend_versions WHERE id = $1`, [versionId]);
  return row.fx_rate_set_id;
}

async function testDefaultColumnPinsFx() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'fx-pin');
    await setBudgetColumns(runner, tenantId, { default_column: 'committed' });
    const opex = await seedLine(runner, 'opex', tenantId, YEAR);
    const capex = await seedLine(runner, 'capex', tenantId, YEAR);
    const [{ id: rateSetId }] = await runner.query(
      `INSERT INTO currency_rate_sets (tenant_id, fiscal_year, base_currency, rates) VALUES ($1, $2, 'EUR', '{}'::jsonb) RETURNING id`,
      [tenantId, YEAR],
    );
    const refreshed: number[] = [];
    let latestRateSetId = rateSetId;
    const freeze = new FreezeService(
      undefined as any,
      { refreshTenant: async (_tenant: string, year: number) => { refreshed.push(year); } } as any,
      { getLatestRateSet: async () => ({ id: latestRateSetId }) } as any,
      { getSettings: async () => ({ reportingCurrency: 'EUR' }) } as any,
    );
    const opts = { manager: runner.manager };

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['budget'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), null, 'Budget is not the default column: no pin');
    assert.deepEqual(refreshed, []);

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), rateSetId, 'freezing the default column pins the rate set');
    assert.equal(await pinnedRateSet(runner, capex.versionId), null, 'only the frozen scope is pinned');
    assert.deepEqual(refreshed, [YEAR]);

    await freeze.unfreeze(YEAR, [{ scope: 'opex', columns: ['budget'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), rateSetId, 'unfreezing another column keeps the pin');
    await freeze.unfreeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), null, 'unfreezing the default column unpins');

    // Freezing every column includes the default one. Both natures share spend_versions since lot
    // Z1: a CAPEX freeze pins the CAPEX versions only, and its unfreeze unpins them only.
    await freeze.freeze(YEAR, [{ scope: 'capex' }], null, opts);
    assert.equal(await pinnedRateSet(runner, capex.versionId), rateSetId);
    assert.equal(await pinnedRateSet(runner, opex.versionId), null, 'a CAPEX freeze leaves the OPEX versions of the year unpinned');

    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), rateSetId, 'the OPEX default column pinned again');
    await freeze.unfreeze(YEAR, [{ scope: 'capex' }], null, opts);
    assert.equal(await pinnedRateSet(runner, capex.versionId), null, 'the CAPEX unfreeze unpins the CAPEX versions');
    assert.equal(await pinnedRateSet(runner, opex.versionId), rateSetId, 'and keeps the pin of the OPEX versions');

    // Freezing the frozen default column again changes nothing: the rates pinned at the first
    // freeze stay, even once newer rates exist. Unfreezing an open column unpins nothing.
    const [{ id: newerRateSetId }] = await runner.query(
      `INSERT INTO currency_rate_sets (tenant_id, fiscal_year, base_currency, rates) VALUES ($1, $2, 'USD', '{}'::jsonb) RETURNING id`,
      [tenantId, YEAR],
    );
    latestRateSetId = newerRateSetId;
    const refreshes = refreshed.length;
    await freeze.freeze(YEAR, [{ scope: 'opex', columns: ['revision'] }], null, opts);
    assert.equal(await pinnedRateSet(runner, opex.versionId), rateSetId, 'a freeze of the frozen default column keeps the first pin');
    assert.equal(refreshed.length, refreshes, 'and refreshes no rate');
    await runner.query(`UPDATE spend_versions SET fx_rate_set_id = $2 WHERE id = $1`, [capex.versionId, rateSetId]);
    await freeze.unfreeze(YEAR, [{ scope: 'capex' }], null, opts);
    assert.equal(await pinnedRateSet(runner, capex.versionId), rateSetId, 'an unfreeze of open columns unpins nothing');
  });
}

void runSpecs('freeze-fx-pin.integration.spec', [
  ['testDefaultColumnPinsFx', testDefaultColumnPinsFx],
]);

// `dataSource` is imported so the CI runner schedules this spec on the database lane.
void dataSource;
