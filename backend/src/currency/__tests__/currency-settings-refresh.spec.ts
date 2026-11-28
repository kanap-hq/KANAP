import * as assert from 'node:assert/strict';
import { CurrencySettings, settingsRefreshScope } from '../currency-settings.service';

// Which rates a settings save fetches: every year in use for a new reporting currency, the current
// year when a currency enters the set {reporting, defaults, allowed}, nothing otherwise.

const BASE: CurrencySettings = {
  reportingCurrency: 'EUR',
  defaultSpendCurrency: 'EUR',
  defaultCapexCurrency: 'USD',
  allowedCurrencies: ['EUR', 'GBP', 'USD'],
};

const cases: Array<[string, Partial<CurrencySettings>, ReturnType<typeof settingsRefreshScope>]> = [
  ['the reporting currency changed', { reportingCurrency: 'CHF', allowedCurrencies: ['EUR', 'GBP', 'USD', 'CHF'] }, 'all-years'],
  ['a currency entered the allowed list', { allowedCurrencies: ['EUR', 'GBP', 'USD', 'SEK'] }, 'current-year'],
  ['a new default currency', { defaultCapexCurrency: 'SEK', allowedCurrencies: ['EUR', 'GBP', 'USD', 'SEK'] }, 'current-year'],
  ['a default moved to a currency already allowed', { defaultSpendCurrency: 'GBP' }, 'none'],
  ['a currency left the allowed list', { allowedCurrencies: ['EUR', 'USD'] }, 'none'],
  ['nothing changed', {}, 'none'],
  ['the allowed list cleared', { allowedCurrencies: null }, 'none'],
];

for (const [name, change, expected] of cases) {
  assert.equal(settingsRefreshScope(BASE, { ...BASE, ...change }), expected, name);
  console.log(`ok - ${name}: ${expected}`);
}

// From every currency allowed to a list: the currencies of the list come in.
assert.equal(
  settingsRefreshScope({ ...BASE, allowedCurrencies: null }, { ...BASE, allowedCurrencies: ['EUR', 'USD', 'NOK'] }),
  'current-year',
);
assert.equal(
  settingsRefreshScope({ ...BASE, allowedCurrencies: null }, { ...BASE, allowedCurrencies: ['EUR', 'USD'] }),
  'none',
  'a list of the reporting and default currencies brings nothing in',
);
console.log('ok - a list set on every currency allowed fetches only for the currencies it brings in');
console.log('currency-settings-refresh.spec: ok');
