export type BudgetListContextSnapshot = {
  sort: string;
  q: string;
  filters: string;
  /**
   * Status scope of the list the user navigated from. The grid holds it in local state,
   * so without persisting it here the item page cannot tell prev/next which scope to walk
   * and the item page falls back to the endpoint default (enabled only).
   */
  statusScope?: string;
  /**
   * Filters too long for a URL, saved as a list context: `filters` is then empty and this id
   * stands for them (lib/listContext.ts).
   */
  ctx?: string;
};

const STORAGE_KEY = 'budget-list-context';

function isBudgetListContextSnapshot(value: any): value is BudgetListContextSnapshot {
  return value && typeof value === 'object'
    && typeof value.sort === 'string'
    && typeof value.q === 'string'
    && typeof value.filters === 'string'
    // Optional: snapshots written before this field existed stay valid.
    && (value.statusScope === undefined || typeof value.statusScope === 'string')
    && (value.ctx === undefined || typeof value.ctx === 'string');
}

export function readStoredBudgetListContext(): BudgetListContextSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isBudgetListContextSnapshot(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredBudgetListContext(snapshot: BudgetListContextSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors (quota, disabled storage, etc.)
  }
}

/** Sent to an open budget list when the records it was searched on are gone. */
export const BUDGET_LIST_RESET = 'kanap:budget-list-reset';

/** Forgets the search and filters of the budget list, stored or on screen: the open list keeps them in its address and would store them again. */
export function resetBudgetList(): void {
  clearStoredBudgetListContext();
  window.dispatchEvent(new Event(BUDGET_LIST_RESET));
}

/** Forgets the stored list context: it belongs to the user signed in (`clearUserClientState`). */
export function clearStoredBudgetListContext(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors (disabled storage, etc.)
  }
}
