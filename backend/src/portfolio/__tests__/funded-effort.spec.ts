import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { RoundInput } from '../../spend/round-inputs.util';
import { allocateEffort, fundingYear, FundingMember } from '../funded-effort';

function calculation(unit: 'people' | 'days', days: string | null, quantity = '2'): RoundInput {
  const row = {
    label: 'Consultant', quantity_unit: unit, quantity, unit_price: '880', price_basis: 'per_day',
    frequency: unit === 'days' ? 'once' : 'per_month', days_per_month: days,
    period_start: '2026-01-01', period_end: '2026-03-31', working_day_profile_id: 'fr',
  };
  return {
    method: 'computed', lines: [{ ...row, row_key: 'kept' }],
    last_calculation: { kind: 'computed', lines: [{ ...row, active_months: [1, 2, 3], day_counts: ['19', '21', '20', ...Array(9).fill('18')] }] },
  } as unknown as RoundInput;
}
const once = calculation('days', null, '10');
const full = calculation('people', null);
const part = calculation('people', '4.5');
const read = (input: RoundInput) => fundingYear(2026, null, input, 'kept', true, false);
assert.deepEqual(read(once).months.map(m => m.purchased_days), [3.333333, 3.333333, 3.333334]);
assert.equal(read(once).funded_days, 10);
assert.deepEqual(read(full).months.map(m => m.purchased_days), [38, 42, 40]);
assert.deepEqual(read(part).months.map(m => m.purchased_days), [9, 9, 9]);
assert.equal(fundingYear(2026, { amount: 5280 }, full, null, true, false).funded_days, 6);
assert.equal(fundingYear(2026, { amount: 20000 }, once, null, true, false).funded_days, 10);
assert.equal(fundingYear(2026, { amount: 5280 }, once, null, false, false).reason, 'currency');
assert.equal(fundingYear(2026, { pct: 10 }, full, null, false, false).funded_days, 12);
assert.equal(fundingYear(2026, { pct: 0 }, undefined, null, false, false).funded_days, 0);
assert.equal(fundingYear(2026, null, full, 'removed', true, false).reason, 'row_changed');
assert.equal(fundingYear(2026, null, full, null, true, true).reason, 'shared');
assert.equal(read({ ...full, method: 'manual' }).reason, 'indicative');
assert.equal(read({ ...full, lines: [...full.lines, ...part.lines] }).reason, 'multiple_rows');
assert.equal(read({ ...full, lines: [{ ...full.lines[0], price_basis: 'per_month' }] }).reason, 'no_days');
assert.equal(read({ ...full, lines: [{ ...full.lines[0], quantity: '3' }] }).reason, 'row_changed');

function members(): FundingMember[] {
  return [9, 12, 9].map((days, i) => ({
    name: ['Jan', 'Sophie', 'Luca'][i], user_id: String(i), before_days: days,
    before_pct: days * 100 / 30, logged_days: 3, after_pct: null, after_days: null, remaining_delta_days: null,
  }));
}
const team = members();
assert.deepEqual(allocateEffort(30, team, '0', 14, false), { after: 35, rounded: true, blockers: [] });
assert.deepEqual(team.map(m => m.after_days), [14, 11.9, 9.1]);
assert.deepEqual(team.map(m => m.after_pct), [40, 34, 26]);
assert.deepEqual(allocateEffort(30, members(), '0', 2, false).blockers, ['below_logged']);
assert.ok(allocateEffort(30, members(), '0', 3000, false).blockers.includes('member_lost'));
const near = members();
near[1].logged_days = 12;
assert.ok(allocateEffort(30, near, '0', 14, false).blockers.includes('below_logged'), 'rounding must also respect others’ logged time');
const tied = members();
allocateEffort(30, tied, '1', 6, false);
assert.deepEqual(tied.map(m => m.after_pct), [38, 25, 37]);
const reversed = members().reverse();
allocateEffort(30, reversed, '1', 6, false);
assert.deepEqual(reversed.map(m => m.after_pct), [37, 25, 38]);
console.log('funded-effort.spec: ok');
