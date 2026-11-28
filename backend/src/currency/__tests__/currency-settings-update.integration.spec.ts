import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { Tenant } from '../../tenants/tenant.entity';
import { CurrencyController } from '../currency.controller';
import { CurrencyRateSet } from '../currency-rate-set.entity';
import { CurrencySettingsService } from '../currency-settings.service';

// PATCH /currency/settings on the real settings service: an empty list or null clears the allowed
// currencies, an absent list leaves them; the rate refresh is queued only when a currency comes in
// (or the reporting currency changes), and one audit entry is written per save that changes
// something. The rate ingestion is a stub that records what it is asked.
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
       VALUES ($1, $2, 'Currency update', 'active', $3::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [
        tenantId,
        `currency-update-${tenantId.slice(0, 8)}`,
        JSON.stringify({ reporting_currency: 'EUR', default_spend_currency: 'EUR', default_capex_currency: 'EUR', allowed_currencies: ['EUR', 'GBP'] }),
      ],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);

    const audits: Array<{ before: any; after: any }> = [];
    const audit = { log: async (entry: any) => { audits.push({ before: entry.before, after: entry.after }); } };
    const settings = new CurrencySettingsService(dataSource.getRepository(Tenant), audit as any);
    const queued: number[][] = [];
    let holds = 0;
    const ingestion = {
      holdForRateSnapshot: async () => { holds += 1; },
      queueManualRefresh: async (_tenantId: string, years: number[]) => { queued.push(years); return 'queued'; },
    };
    const controller = new CurrencyController(settings, ingestion as any, {} as any, dataSource.getRepository(CurrencyRateSet));
    const req = { tenant: { id: tenantId }, user: { sub: null }, queryRunner: runner };
    const stored = async () => (await runner.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]))[0].metadata;
    const reset = () => { queued.length = 0; audits.length = 0; holds = 0; };

    let saved = await controller.updateSettings({ allowedCurrencies: [] }, req);
    assert.equal(saved.allowedCurrencies, null, 'an empty list allows every currency');
    assert.equal('allowed_currencies' in (await stored()), false);
    assert.deepEqual(saved.refreshYears, []);
    assert.deepEqual(queued, [], 'no currency came in: nothing queued');
    assert.equal(holds, 0);
    assert.equal(audits.length, 1);
    assert.deepEqual(audits[0].before.allowedCurrencies, ['EUR', 'GBP']);
    assert.equal(audits[0].after.allowedCurrencies, null);
    console.log('ok - an empty list clears the allowed currencies, queues nothing and writes one audit entry');

    await runner.query(`UPDATE tenants SET metadata = metadata || '{"allowed_currencies":["EUR","GBP"]}'::jsonb WHERE id = $1`, [tenantId]);
    reset();
    saved = await controller.updateSettings({ allowedCurrencies: null }, req);
    assert.equal(saved.allowedCurrencies, null, 'null allows every currency');
    assert.equal('allowed_currencies' in (await stored()), false);
    assert.deepEqual(queued, []);
    console.log('ok - null clears the allowed currencies');

    await runner.query(`UPDATE tenants SET metadata = metadata || '{"allowed_currencies":["EUR","GBP"]}'::jsonb WHERE id = $1`, [tenantId]);
    reset();
    saved = await controller.updateSettings({ defaultCapexCurrency: 'EUR' }, req);
    assert.deepEqual(saved.allowedCurrencies, ['EUR', 'GBP'], 'an absent list is left as it is');
    assert.deepEqual(saved.refreshYears, []);
    assert.deepEqual(queued, []);
    assert.equal(holds, 0);
    assert.equal(audits.length, 0, 'a save that changes nothing writes no audit entry');
    console.log('ok - a save without a change leaves the list, queues nothing and writes no audit entry');

    reset();
    saved = await controller.updateSettings({ defaultSpendCurrency: 'SEK' }, req);
    assert.deepEqual(saved.allowedCurrencies, ['EUR', 'GBP', 'SEK'], 'a default is always allowed');
    assert.deepEqual(saved.refreshYears, [new Date().getFullYear()]);
    assert.deepEqual(queued, [[new Date().getFullYear()]], 'a currency came in: the current year is queued');
    assert.equal(holds, 1);
    console.log('ok - a new currency queues the current year');

    reset();
    saved = await controller.updateSettings({ allowedCurrencies: ['EUR', 'SEK'] }, req);
    assert.deepEqual(saved.allowedCurrencies, ['EUR', 'SEK']);
    assert.deepEqual(queued, [], 'a currency left the list: nothing to fetch');
    console.log('ok - removing an allowed currency queues nothing');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('currency-settings-update.integration.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
