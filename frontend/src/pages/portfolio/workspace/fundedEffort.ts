import type { CostShare } from './costsTypes';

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
  remaining_delta_days: number | null;
  before_pct: number;
  after_pct: number | null;
  logged_days: number;
};

export type AnnualFunding = {
  year: number; funded: number | null; planned: number; actual: number; amount: number;
  options: { available: number; planned: number | null; actual: number | null } | null;
};

export type FundedEffortPreview = {
  annual: AnnualFunding[];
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

export function parseTargetDays(text: string): number | undefined {
  const value = text.trim();
  return /^\d{1,8}([.,]\d{1,2})?$/.test(value) ? Number(value.replace(',', '.')) : undefined;
}
