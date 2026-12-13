import { Decimal } from '../common/decimal';
import { sameLines, splitDays } from '../spend/costing.util';
import type { RoundInput } from '../spend/round-inputs.util';
import type { CostShare } from './portfolio-costs.service';

export type EffortType = 'it' | 'business';
export type FundingReason = 'no_days' | 'indicative' | 'multiple_rows' | 'row_changed' | 'currency' | 'shared';
export type FundingWarning = 'partial' | 'default_share' | 'multiple_lines' | 'shared' | 'outside_period' | 'rounding' | 'manual';
export type FundingBlocker = 'target_required' | 'below_logged' | 'member_lost' | 'invalid_allocation' | 'no_change' | 'read_only' | 'stale';

export type FundingYear = {
  year: number;
  row_key: string | null;
  label: string | null;
  basis: 'once' | 'full_time' | 'days_per_month' | null;
  purchased_days: number | null;
  funded_days: number | null;
  share: CostShare | null;
  months: { month: number; purchased_days: number; funded_days: number }[];
  reason: FundingReason | null;
};

export type FundingMember = {
  user_id: string;
  name: string;
  before_days: number;
  after_days: number | null;
  before_pct: number;
  after_pct: number | null;
  /** Positive means more work left for planning, negative means less. */
  remaining_delta_days: number | null;
  logged_days: number;
};

export type FundedEffortPreview = {
  revision: string;
  applied: boolean;
  can_apply: boolean;
  effort_type: EffortType;
  effort_types: EffortType[];
  mode: 'auto' | 'manual';
  planned_days: number;
  logged_days: number;
  funded_days: number | null;
  target_days: number | null;
  before_days: number;
  after_days: number | null;
  members: FundingMember[];
  years: FundingYear[];
  other_projects: { id: string; item_number: number; name: string; years: { year: number; share: CostShare | null }[] }[];
  warnings: FundingWarning[];
  blockers: FundingBlocker[];
};

const precise = (days: number) => Number(days.toFixed(8));

/** Only an active calculation can supply days. Its stored calendar survives later edits. */
export function fundingYear(
  year: number, share: CostShare | null, input: RoundInput | undefined,
  expectedKey: string | null, sameCurrency: boolean, shared: boolean,
): FundingYear {
  const result: FundingYear = {
    year, share, row_key: null, label: null, basis: null, reason: null,
    months: [], purchased_days: null, funded_days: null,
  };
  const zero = share && ('pct' in share ? share.pct : share.amount) === 0;
  const missing = (reason: FundingReason): FundingYear => zero
    ? { ...result, funded_days: 0 }
    : { ...result, reason };
  if (!input?.lines.length) return missing('no_days');
  const calculation = input.last_calculation;
  if (input.method !== 'computed' || calculation?.kind !== 'computed') return missing('indicative');
  if (input.lines.length !== 1) return missing('multiple_rows');
  const row = input.lines[0];
  if (row.price_basis !== 'per_day' || Number(row.unit_price) <= 0) return missing('no_days');
  if ((expectedKey && row.row_key !== expectedKey) || !sameLines(input.lines, calculation.lines)) return missing('row_changed');
  const { active_months: months, day_counts: counts } = calculation.lines[0];
  if (!months.length || counts?.length !== 12 || Number(row.quantity) <= 0) return missing('no_days');

  result.row_key = row.row_key;
  result.label = row.label;
  result.basis = row.quantity_unit === 'days' ? 'once' : row.days_per_month == null ? 'full_time' : 'days_per_month';
  const quantity = Decimal.from(row.quantity);
  const once = row.quantity_unit === 'days' ? splitDays(quantity, months) : null;
  const bought = months.map(month => Number((once ? once[month - 1]
    : quantity.mul(row.days_per_month ?? counts[month - 1])).toString()));
  const total = precise(bought.reduce((sum, d) => sum + d, 0));
  if (!(total > 0)) return missing('no_days');
  result.purchased_days = total;
  if (shared) return missing('shared');
  if (share && 'amount' in share && !sameCurrency) return missing('currency');
  const days = !share ? total : 'pct' in share ? total * share.pct / 100 : share.amount / Number(row.unit_price);
  const funded = precise(Math.min(total, days));
  result.funded_days = funded;
  result.months = months.map((month, i) => ({
    month, purchased_days: bought[i], funded_days: precise(bought[i] * funded / total),
  }));
  return result;
}

/** Integer percentage points by largest remainder. Keep the unrounded days until the total is stored. */
export function allocateEffort(
  before: number, members: FundingMember[], userId: string, target: number | null, replay: boolean,
): { after: number | null; rounded: boolean; blockers: FundingBlocker[] } {
  if (target == null) return { after: null, rounded: false, blockers: ['target_required'] };
  const person = members.find((m) => m.user_id === userId)!;
  // Totals use hundredths, a person's exact share uses ten-thousandths.
  const intended = members.map((m) => Math.round((m === person ? target : m.before_days) * 10000));
  const sum = intended.reduce((a, b) => a + b, 0);
  const after = Math.round(sum / 100) / 100;
  const blockers = new Set<FundingBlocker>();
  if (target < person.logged_days) blockers.add('below_logged');
  if (replay || target === person.before_days) {
    for (const m of members) {
      m.after_days = m.before_days;
      m.after_pct = m.before_pct;
    }
    return { after: before, rounded: replay && target !== person.before_days, blockers: [...blockers, 'no_change'] };
  }
  if (after > 99999999.99 || !sum) return { after: null, rounded: false, blockers: ['invalid_allocation'] };
  const points = intended.map((days) => Math.floor(days * 100 / sum));
  const remaining = 100 - points.reduce((a, b) => a + b, 0);
  const order = intended.map((days, i) => ({ i, remainder: days * 100 % sum }))
    .sort((a, b) => b.remainder - a.remainder || members[a.i].user_id.localeCompare(members[b.i].user_id));
  for (const { i } of order.slice(0, remaining)) points[i]++;
  let rounded = false;
  members.forEach((m, i) => {
    m.after_pct = points[i];
    m.after_days = precise(after * points[i] / 100);
    if (m.after_days !== intended[i] / 10000) rounded = true;
    if ((m === person || m.after_days < m.before_days) && m.after_days < m.logged_days) blockers.add('below_logged');
    if (!points[i] && (m === person ? target > 0 : m.before_pct > 0)) blockers.add('member_lost');
  });
  if (before === after && members.every((m) => m.before_pct === m.after_pct)) blockers.add('no_change');
  return { after, rounded, blockers: [...blockers] };
}
