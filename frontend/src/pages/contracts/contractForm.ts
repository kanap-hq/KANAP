import { marksOf, readTypedNumber } from '../../i18n/typedNumber';
import type { StatusValue } from '../../constants/status';
import type { CompanyOption } from '../../components/fields/CompanySelect';
import type { SupplierOption } from '../../components/fields/SupplierSelect';

/** A contract as `GET /contracts/:id` returns it. */
export type ContractDetail = {
  id: string;
  /** CTR-n once written. */
  item_number?: number | null;
  name: string;
  status: string;
  disabled_at: string | null;
  company_id: string;
  supplier_id: string;
  owner_user_id: string | null;
  start_date: string;
  duration_months: number;
  auto_renewal: boolean;
  notice_period_months: number;
  yearly_amount_at_signature: string | number;
  currency: string;
  billing_frequency: BillingFrequency;
  notes: string | null;
  created_at: string;
  updated_at: string;
  supplier_name?: string | null;
  /** The supplier as its picker shows it, reference included. */
  supplier_option?: SupplierOption | null;
  company_name?: string | null;
  /** The company as its picker shows it, reference included. */
  company_option?: CompanyOption | null;
  owner_name?: string | null;
  /** The contract's place in the cost centre tree (a group or a centre), when it has one. */
  cost_center_id?: string | null;
  cost_center_name?: string | null;
  /** False for a limited person whose access does not let them modify it; absent without a data access. */
  editable?: boolean;
  /** A limited person opened it through one of its lines: its documents stay closed, counted here. */
  closed_documents_count?: number;
  term_index?: number;
  current_term_end?: string;
  next_cancellation_deadline?: string | null;
  /** The tenant's decision window in days (`backend/src/contracts/contract-settings.service.ts`). */
  decision_window_days?: number;
  links?: Array<{ id: string; description: string | null; url: string }>;
  attachments?: ContractAttachment[];
};

export type ContractAttachment = { id: string; original_filename: string; size?: number | null; uploaded_at?: string };

export const BILLING_FREQUENCIES = ['annual', 'quarterly', 'monthly', 'other'] as const;
export type BillingFrequency = (typeof BILLING_FREQUENCIES)[number];

/** The fields a page edit sends (`PATCH /contracts/:id`). */
export type ContractPatch = Partial<{
  name: string;
  supplier_id: string;
  company_id: string;
  cost_center_id: string | null;
  owner_user_id: string | null;
  start_date: string;
  duration_months: number;
  notice_period_months: number;
  auto_renewal: boolean;
  yearly_amount_at_signature: number;
  currency: string;
  billing_frequency: BillingFrequency;
  status: StatusValue;
  disabled_at: string | null;
  notes: string | null;
}>;

/** A whole number of months typed in a field, nine digits at most; null when it is not one. The API refuses what is past its limit and says why. */
export function parseMonths(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,9}$/.test(trimmed)) return null;
  return Number(trimmed);
}

/**
 * An amount of 0 or more typed in a field, with at most two decimals, read with the marks of the
 * language (`readTypedNumber`). Null when it is not an amount.
 */
export function parseAmount(text: string, locale: string): number | null {
  const typed = readTypedNumber(text, marksOf(locale), 2);
  if (typed.kind !== 'number' || !/^\d+(\.\d{0,2})?$/.test(typed.value)) return null;
  return Math.round(Number(typed.value) * 100) / 100;
}

export function formatAmount(value: number | string | null | undefined, locale: string): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '';
  // Whole amounts without decimals, the others with both (12,500.50).
  const decimals = Number.isInteger(n) ? 0 : 2;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: 2 }).format(n);
}
