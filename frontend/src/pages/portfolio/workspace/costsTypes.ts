/**
 * `GET /portfolio/{projects|requests}/:id/costs` (`doc/api-reference.md`, "Costs"): the cost of the
 * time, the budget lines with their share, the costs entered by hand. Every amount is in whole units
 * of the reporting currency.
 */
export type Figures = { year: number; estimate: number; actual: number; at_completion: number };
export type Days = { year: number; estimate_days: number; actual_days: number; at_completion_days: number };
export type YearAmount = { year: number; amount: number };

export type CostPerson = {
  user_id: string;
  first_name: string;
  last_name: string;
  /** Null for a person with time on the record but no contributor page. */
  contributor_id: string | null;
  contributor_ref?: string;
  daily_rate: number | null;
  /** `line`: the row of a budget line chosen for the covered person (its price of the current year, else of the nearest). */
  rate_origin: 'line' | 'contributor' | 'employment_type' | 'none';
  /** A budget line linked to the project covers the person: their time adds no estimate. */
  covered?: true;
  /** Only lines outside the reader's data access cover them. */
  covered_by_hidden?: true;
  /** The years with planned or logged work while the row chosen for them is not on the line: the next rate applies. */
  rate_row_missing_years?: number[];
  /**
   * `day_rate`, `day_rate_origin`: the rate the year is valued at and where it comes from (the tab
   * shows the year looked at); `fx_missing`: valued at a row of a line without an exchange rate (not counted).
   */
  years: Array<Figures & Days & { day_rate?: number | null; day_rate_origin?: CostPerson['rate_origin']; fx_missing?: true }>;
};
export type CostEffortLine = { category: 'it' | 'business'; days: number; amount: number; daily_rate: number | null };
export type CostBlock = { employment_type_id: string | null; years: Figures[]; people?: CostPerson[]; efforts?: CostEffortLine[] };

/** A share of a line for a year: a percentage or an amount, the last value entered; null: the whole line. */
export type CostShare = { pct: number } | { amount: number };

export type CostLineYear = {
  year: number;
  /** The line's amount on the column read; null without a version that year or without a rate. */
  line_amount: number | null;
  /** The share the year counts with, entered for it or carried over. */
  share: CostShare | null;
  /** The earlier year the percentage is carried over from; absent when the year has its own share, or none. */
  share_from?: number;
  pct: number | null;
  amount: number;
  fx_missing?: true;
  /** What the line counts in the totals once the members it covers are valued on their own; absent: its whole part. */
  counted?: Counted;
};

/** The part of a line counted in the totals, for the estimate and for the cost at completion. */
export type Counted = { estimate: number; at_completion: number };

export type CostLine = {
  id: string;
  item_number: number | null;
  nature: 'opex' | 'capex';
  product_name: string;
  /** Null without a right on the budget. */
  supplier_name: string | null;
  /** `budget_file`: the line names the project in the budget file, and counts whole. */
  source: 'link' | 'budget_file';
  category_id: string | null;
  years: CostLineYear[];
  /** Detailed view, on a project's link: the team members the line covers. */
  covered_user_ids?: string[];
  /** For a member of the costs (who may save the link's dialog), on a project's link: the row chosen for each covered member, by user id. */
  covered_rate_rows?: Record<string, { row_key: string; label: string }>;
  /** For a member of the costs, on a project's link: the rows priced per day a member may be valued at (current year, else the nearest). */
  day_rates?: CostDayRate[];
};

/** A row priced per day of a line: its key, its place, its label, its year and its price per day (reporting currency). */
export type CostDayRate = { row_key: string; position: number; label: string; year: number; daily_rate: number | null };

export type CostItem = { id: string; label: string; category_id: string | null; years: YearAmount[] };

export type RecordCosts = {
  view: 'reader' | 'detailed';
  currency: string;
  years: number[];
  employment_types: Array<{ id: string; name: string; is_system: boolean }>;
  blocks: CostBlock[];
  /** Time, lines and entered costs. */
  totals: Figures[];
  unvalued: Days[];
  unassigned?: Days[];
  budget_column: { key: string; label: string };
  nature_dimension: { id: string; name: string | null; values: Array<{ id: string; name: string; status: string }> } | null;
  lines: CostLine[];
  hidden_lines: { count: number; years: Array<YearAmount & { counted?: Counted }>; fx_missing: boolean } | null;
  items: CostItem[];
  /** By origin (the budget lines, what they count; the entered costs), then cost nature. `amount`: the estimate; `at_completion` when it differs. */
  natures: Array<{ origin: 'lines' | 'items'; category_id: string | null; years: Array<YearAmount & { at_completion?: number }> }>;
  /** The time alone (the blocks' sum). */
  time_totals: Figures[];
  /** Detailed view, on a project: whom a line may cover. */
  team?: Array<{ user_id: string; first_name: string; last_name: string; employment_type_id: string | null }>;
  /** A project's budget; a request has none. */
  budget?: ProjectBudget;
};

/** `first`: the first move to In progress; `manual`: frozen by hand; `redone`: frozen again. */
export type CostBaselineKind = 'first' | 'manual' | 'redone';

/** One cause of the variance: a block of today's cost at completion against itself in the budget. */
export type CostCause = {
  change: 'changed' | 'appeared' | 'disappeared';
  budget: number;
  at_completion: number;
  /** At completion less budget. */
  amount: number;
} & (
  | { kind: 'time'; employment_type_id: string | null; employment_type_name: string | null }
  /** `gone`: deleted since the budget was frozen, without a name. */
  | { kind: 'person'; user_id: string; first_name: string | null; last_name: string | null; gone?: true; employment_type_id: string | null }
  | { kind: 'line'; line_id: string; item_number: number | null; nature: 'opex' | 'capex'; product_name: string }
  | { kind: 'hidden_lines'; count: number }
  | { kind: 'item'; item_id: string; label: string }
);

/** The budget of a project: the latest photo of its costs, and today's variance against it. */
export type ProjectBudget =
  | { state: 'not_frozen'; can_freeze: boolean }
  | {
    state: 'frozen';
    can_redo: boolean;
    /** What the budget could not count: a missing exchange rate, days without a daily cost. Null: complete. */
    incomplete: { fx_missing: boolean; unrated_days: number } | null;
    /** The reporting currency is no longer the photo's: no variance. */
    currency_changed: boolean;
    /** The fields of the photo the tab shows (the answer also holds its detail). */
    baseline: { kind: CostBaselineKind; taken_at: string; taken_by: string | null; currency: string; total: number };
    variance: { budget: number; at_completion: number; amount: number; pct: number | null; causes: CostCause[] } | null;
  };

export const COSTS_QUERY_KEY = ['portfolio-costs'] as const;

export const personName = (person: { first_name: string; last_name: string }) => `${person.first_name} ${person.last_name}`.trim();
