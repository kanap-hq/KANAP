import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { Tenant } from '../../tenants/tenant.entity';
import { CurrencyController } from '../currency.controller';
import { CurrencyRateSet } from '../currency-rate-set.entity';
import { CurrencySettingsService } from '../currency-settings.service';
import { FxIngestionService } from '../fx-ingestion.service';
import { ManualRatesService } from '../manual-rates.service';

// One default currency: the one every new budget line and contract receives. A workspace whose
// metadata still holds the former CAPEX default reads the OPEX one alone; the next save of its
// currency settings removes the former key, which no longer locks a currency in the allowed list
// nor brings it into the rate refresh. A body that still names it is ignored, as any unknown field.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file in its serial database lane.

async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Currency single default', 'active', $3::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [
        tenantId,
        `currency-default-${tenantId.slice(0, 8)}`,
        JSON.stringify({
          reporting_currency: 'EUR',
          default_spend_currency: 'GBP',
          default_capex_currency: 'CHF',
          allowed_currencies: ['EUR', 'GBP', 'CHF'],
        }),
      ],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);

    const audits: Array<{ before: any; after: any }> = [];
    const audit = { log: async (entry: any) => { audits.push({ before: entry.before, after: entry.after }); } };
    const settings = new CurrencySettingsService(dataSource.getRepository(Tenant), audit as any);
    const queued: number[][] = [];
    const ingestion = {
      holdForRateSnapshot: async () => undefined,
      queueManualRefresh: async (_tenantId: string, years: number[]) => { queued.push(years); return 'queued'; },
    };
    const controller = new CurrencyController(settings, ingestion as any, {} as any, dataSource.getRepository(CurrencyRateSet));
    const req = { tenant: { id: tenantId }, user: { sub: null }, queryRunner: runner };
    const stored = async () => (await runner.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]))[0].metadata;
    const fx = new FxIngestionService(
      dataSource.getRepository(CurrencyRateSet),
      dataSource.getRepository(Tenant),
      settings,
      {} as any,
      {} as any,
    );
    const manualRates = new ManualRatesService(settings, {} as any, {} as any, audit as any);

    const read = await controller.getSettings(req);
    assert.deepEqual(read, { reportingCurrency: 'EUR', defaultSpendCurrency: 'GBP', allowedCurrencies: ['EUR', 'GBP', 'CHF'] });
    console.log('ok - GET gives one default currency, the former OPEX one');

    const ignored = await controller.updateSettings({ defaultCapexCurrency: 'SEK' }, req);
    assert.equal('defaultCapexCurrency' in ignored, false);
    assert.equal(ignored.defaultSpendCurrency, 'GBP');
    assert.deepEqual(ignored.allowedCurrencies, ['EUR', 'GBP', 'CHF'], 'the former field brings no currency in');
    assert.deepEqual(ignored.refreshYears, []);
    assert.deepEqual(queued, []);
    assert.equal(audits.length, 0, 'nothing changed: no audit entry');
    console.log('ok - a body naming the former CAPEX default is ignored');

    const saved = await controller.updateSettings({ allowedCurrencies: ['EUR'] }, req);
    assert.deepEqual(saved.allowedCurrencies, ['EUR', 'GBP'], 'the reporting and default currencies stay allowed, the former CAPEX one does not');
    const metadata = await stored();
    assert.equal('default_capex_currency' in metadata, false, 'the save removes the former key');
    assert.equal(metadata.default_spend_currency, 'GBP');
    assert.equal(audits.length, 1);
    assert.equal('defaultCapexCurrency' in audits[0].before, false);
    assert.equal('defaultCapexCurrency' in audits[0].after, false);
    console.log('ok - a save removes the former key; the audit entry carries one default currency');

    // The former CAPEX default, still stored, is not a currency in use either.
    await runner.query(`UPDATE tenants SET metadata = metadata || '{"default_capex_currency":"CHF"}'::jsonb WHERE id = $1`, [tenantId]);
    const context = await (fx as any).buildTenantContext(tenantId, runner.manager);
    assert.equal(context.currencies.includes('CHF'), false, 'the rate refresh leaves the former CAPEX default out');
    assert.deepEqual([...context.currencies].sort(), ['EUR', 'GBP']);
    const inUse = await manualRates.currenciesInUse(tenantId, runner.manager);
    assert.equal(inUse.currencies.has('CHF'), false, 'the missing rates leave the former CAPEX default out');
    console.log('ok - the former CAPEX default is neither fetched nor listed among the currencies in use');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('currency-single-default.integration.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
