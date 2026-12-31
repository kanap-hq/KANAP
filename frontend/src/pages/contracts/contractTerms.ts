/**
 * Contract terms, as the details form shows them while the user edits the dates.
 *
 * Copy of the rule in `backend/src/contracts/contract-terms.ts` (`computeContractTerms`), which
 * the API applies everywhere else: successive terms of `duration_months` months from the start
 * date, only the first one without tacit renewal nor end of validity, none starting after the
 * end of validity (a contract without renewal runs in terms up to its end of validity); the
 * cancellation deadline of a term is its end minus the notice. Adding or removing months keeps
 * the day of the month, brought back to the month's last day when it does not exist
 * (PostgreSQL's `date + interval 'N months'`). Change both together: `contractTerms.test.ts`
 * holds the same cases as the backend parity spec.
 */

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The longest duration and notice the terms are computed for (`CONTRACT_MONTHS_MAX` of the API). */
export const CONTRACT_MONTHS_MAX = 12_000;

/** The days a term's dates stay between, as in the API. */
const FIRST_DAY = '0001-01-01';
const LAST_DAY = '9999-12-31';

export type ContractTermsInput = {
  start_date: string;
  duration_months?: number | null;
  notice_period_months?: number | null;
  auto_renewal?: boolean | null;
  disabled_at?: string | null;
};

export type ContractTerms = {
  term_index: number;
  renewed: boolean;
  current_term_end: string;
  next_cancellation_deadline: string | null;
  cancellation_deadline: string;
};

function parseYmd(ymd: string): [number, number, number] {
  const match = YMD.exec(ymd);
  if (!match) throw new Error(`Invalid calendar date: ${ymd}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Midnight UTC of a day; `Date.UTC` would read a year below 100 as one of the 1900s. */
function utcDay(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function utcYmd(date: Date): string {
  const year = date.getUTCFullYear();
  if (year < 1) return FIRST_DAY;
  return year > 9999 ? LAST_DAY : date.toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number): number {
  return utcDay(year, month + 1, 0).getUTCDate();
}

/** `ymd` plus `months` months (negative to go back), the day brought back to the month's last day. */
export function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = parseYmd(ymd);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  if (year < 1) return FIRST_DAY;
  if (year > 9999) return LAST_DAY;
  const month = total - year * 12 + 1;
  const day = Math.min(d, daysInMonth(year, month));
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** `ymd` plus `days` calendar days. */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = parseYmd(ymd);
  return utcYmd(utcDay(y, m, d + days));
}

/** Today's UTC calendar day, as the API reads it. */
export function utcTodayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function endOfValidityYmd(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : utcYmd(date);
}

export function wholeMonths(value: number | null | undefined): number {
  const n = Math.trunc(Number(value ?? 0));
  return n > 0 ? Math.min(n, CONTRACT_MONTHS_MAX) : 0;
}

const monthIndexOf = (ymd: string): number => {
  const [y, m] = parseYmd(ymd);
  return y * 12 + m;
};

/** The terms of a contract as of `todayYmd`; null while the start date is not a valid day. */
export function computeContractTerms(input: ContractTermsInput, todayYmd: string): ContractTerms | null {
  if (!YMD.test(input.start_date || '') || !YMD.test(todayYmd)) return null;
  const start = input.start_date;
  const duration = wholeMonths(input.duration_months);
  const notice = wholeMonths(input.notice_period_months);
  const validUntil = endOfValidityYmd(input.disabled_at);
  // The terms run on with tacit renewal, or without it up to an end of validity (the API's rule).
  const runs = duration > 0 && (Boolean(input.auto_renewal) || validUntil !== null);

  const termStart = (k: number) => addMonthsYmd(start, k * duration);
  const termEnd = (k: number) => addDaysYmd(termStart(k + 1), -1);
  const deadline = (k: number) => addMonthsYmd(termEnd(k), -notice);
  /** The term that contains `day`: whole months since the start over the duration, minus one when that term starts later in the month. */
  const termAt = (day: string) => {
    const k = Math.floor(Math.max(monthIndexOf(day) - monthIndexOf(start), 0) / duration);
    return k > 0 && termStart(k) > day ? k - 1 : k;
  };
  /** The first term whose deadline is `day` or later: the first one that can reach its month, or one of the two after it. */
  const nextDeadlineTerm = (day: string) => {
    let k = Math.max(0, Math.ceil((monthIndexOf(day) - monthIndexOf(start) + notice) / duration) - 1);
    for (const last = k + 2; k < last && deadline(k) < day; ) k += 1;
    return k;
  };

  const lastTerm = !runs ? 0 : validUntil === null ? Infinity : termAt(validUntil);
  const termIndex = !runs ? 0 : Math.min(termAt(todayYmd), lastTerm);

  // Deadlines grow with the term: only the first one on or after today can be the next one.
  const candidateTerm = runs ? nextDeadlineTerm(todayYmd) : 0;
  const candidate = deadline(candidateTerm);
  const next = candidateTerm <= lastTerm && candidate >= todayYmd && (validUntil === null || candidate <= validUntil) ? candidate : null;

  return {
    term_index: termIndex,
    renewed: termIndex > 0,
    current_term_end: termEnd(termIndex),
    next_cancellation_deadline: next,
    cancellation_deadline: next ?? deadline(Number.isFinite(lastTerm) ? lastTerm : termIndex),
  };
}
